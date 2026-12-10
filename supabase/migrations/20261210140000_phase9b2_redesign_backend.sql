-- Phase 9B2: Backend for redesigned features
-- Covers:
--  - Verified Player flag (admin-only Option A, blocked from client mutation via trigger)
--  - Avatar presets on profiles
--  - Privacy-gated last seen, activity status, and mutual friends
--  - Live circle rooms (friends-visible rooms)
--  - Room invitations (friends-only, block-aware, rate-limited)
--  - Notification preferences (Room Invite Alerts, UNO launch notify, Friend Request Alerts)
--  - Incoming pending friend request count (Friends tab badge)

-- 1. Profile columns
alter table public.profiles
  add column if not exists avatar_preset text null,
  add column if not exists is_verified boolean not null default false,
  add column if not exists last_seen_at timestamptz null,
  add column if not exists activity_status text null,
  add column if not exists share_activity boolean not null default true;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'profiles_avatar_preset_check'
  ) then
    alter table public.profiles
      add constraint profiles_avatar_preset_check
      check (
        avatar_preset is null
        or avatar_preset in ('crown', 'dice', 'star', 'shield', 'spark', 'flame', 'moon', 'clover')
      );
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'profiles_activity_status_check'
  ) then
    alter table public.profiles
      add constraint profiles_activity_status_check
      check (
        activity_status is null
        or activity_status in ('online', 'in_lobby', 'in_match')
      );
  end if;
end $$;

-- Protect profiles.is_verified so authenticated/anon clients cannot grant or alter it.
create or replace function private.fc_guard_profile_is_verified()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('authenticated', 'anon') then
    if tg_op = 'INSERT' and new.is_verified is distinct from false then
      raise exception 'Only administrators can set verification status.' using errcode = '42501';
    end if;
    if tg_op = 'UPDATE' and new.is_verified is distinct from old.is_verified then
      raise exception 'Only administrators can change verification status.' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_profiles_guard_is_verified on public.profiles;
create trigger trg_profiles_guard_is_verified
  before insert or update on public.profiles
  for each row
  execute function private.fc_guard_profile_is_verified();

-- 2. Live circle rooms table
create table if not exists public.live_rooms (
  room_code text primary key check (room_code ~ '^[0-9a-z]{10}$'),
  host_user_id uuid not null references public.profiles(id) on delete cascade,
  game text not null default 'ludo' check (game in ('ludo')),
  ruleset text not null default 'classic' check (ruleset in ('classic', 'quick_clash')),
  visibility text not null default 'friends' check (visibility in ('friends', 'invite_only')),
  phase text not null default 'lobby' check (phase in ('lobby', 'playing', 'finished')),
  player_count integer not null default 1 check (player_count between 0 and 4),
  max_players integer not null default 4 check (max_players between 2 and 4),
  allow_spectators boolean not null default true,
  updated_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '4 hours')
);

create index if not exists idx_live_rooms_host_user_id
  on public.live_rooms (host_user_id);

create index if not exists idx_live_rooms_active_friends
  on public.live_rooms (visibility, phase, expires_at);

alter table public.live_rooms enable row level security;

-- 3. Room invitations table
create table if not exists public.room_invitations (
  id uuid primary key default gen_random_uuid(),
  room_code text not null check (room_code ~ '^[0-9a-z]{10}$'),
  game text not null default 'ludo' check (game in ('ludo')),
  ruleset text not null default 'classic' check (ruleset in ('classic', 'quick_clash')),
  sender_id uuid not null references public.profiles(id) on delete cascade,
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'expired')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '15 minutes'),
  responded_at timestamptz null,
  constraint room_invitations_distinct_users check (sender_id <> recipient_id)
);

create index if not exists idx_room_invitations_recipient_pending
  on public.room_invitations (recipient_id, status, expires_at);

create index if not exists idx_room_invitations_sender_created
  on public.room_invitations (sender_id, created_at desc);

alter table public.room_invitations enable row level security;

-- 4. Notification preferences table
create table if not exists public.notification_preferences (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  room_invite_alerts boolean not null default true,
  uno_launch_notify boolean not null default false,
  friend_request_alerts boolean not null default true,
  updated_at timestamptz not null default now()
);

alter table public.notification_preferences enable row level security;

drop policy if exists "Users read own notification preferences" on public.notification_preferences;
create policy "Users read own notification preferences"
  on public.notification_preferences
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Users insert own notification preferences" on public.notification_preferences;
create policy "Users insert own notification preferences"
  on public.notification_preferences
  for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users update own notification preferences" on public.notification_preferences;
create policy "Users update own notification preferences"
  on public.notification_preferences
  for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- 5. Helper: check whether two users are accepted friends and not blocked
create or replace function private.fc_are_unblocked_friends(p_a uuid, p_b uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    p_a is not null
    and p_b is not null
    and p_a <> p_b
    and exists (
      select 1
      from public.friendships f
      where f.status = 'accepted'
        and f.user_low = least(p_a, p_b)
        and f.user_high = greatest(p_a, p_b)
    )
    and not exists (
      select 1
      from public.user_blocks b
      where (b.blocker_id = p_a and b.blocked_id = p_b)
         or (b.blocker_id = p_b and b.blocked_id = p_a)
    );
$$;

-- 6. Activity, privacy, and avatar preset RPCs
create or replace function private.fc_touch_my_activity(p_activity_status text default 'online')
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;
  if p_activity_status is not null and p_activity_status not in ('online', 'in_lobby', 'in_match') then
    raise exception 'Invalid activity status.' using errcode = '22023';
  end if;

  update public.profiles
     set last_seen_at = now(),
         activity_status = p_activity_status
   where id = v_uid;
end;
$$;

create or replace function public.touch_my_activity(p_activity_status text default 'online')
returns void
language sql
security invoker
set search_path = ''
as $$
  select private.fc_touch_my_activity(p_activity_status);
$$;

create or replace function private.fc_set_my_privacy_settings(p_share_activity boolean)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;
  if p_share_activity is null then
    raise exception 'share_activity must be true or false.' using errcode = '22023';
  end if;

  update public.profiles
     set share_activity = p_share_activity
   where id = v_uid;

  return p_share_activity;
end;
$$;

create or replace function public.set_my_privacy_settings(p_share_activity boolean)
returns boolean
language sql
security invoker
set search_path = ''
as $$
  select private.fc_set_my_privacy_settings(p_share_activity);
$$;

create or replace function private.fc_set_my_avatar_preset(p_preset text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;
  if p_preset is not null and p_preset not in ('crown', 'dice', 'star', 'shield', 'spark', 'flame', 'moon', 'clover') then
    raise exception 'Unsupported avatar preset.' using errcode = '22023';
  end if;

  update public.profiles
     set avatar_preset = p_preset
   where id = v_uid;

  return p_preset;
end;
$$;

create or replace function public.set_my_avatar_preset(p_preset text)
returns text
language sql
security invoker
set search_path = ''
as $$
  select private.fc_set_my_avatar_preset(p_preset);
$$;

-- 7. Incoming pending friend request count (Friends tab badge)
create or replace function private.fc_get_pending_friend_request_count()
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::integer
  from public.friendships f
  where f.status = 'pending'
    and (f.user_low = auth.uid() or f.user_high = auth.uid())
    and f.requested_by <> auth.uid()
    and not exists (
      select 1
      from public.user_blocks b
      where (b.blocker_id = auth.uid() and b.blocked_id = f.requested_by)
         or (b.blocker_id = f.requested_by and b.blocked_id = auth.uid())
    );
$$;

create or replace function public.get_pending_friend_request_count()
returns integer
language sql
stable
security invoker
set search_path = ''
as $$
  select private.fc_get_pending_friend_request_count();
$$;

-- 8. Friend social details (mutual friends, privacy-gated last_seen_at / activity_status, is_verified, avatar_preset)
create or replace function private.fc_get_friend_social_details()
returns table (
  friend_id uuid,
  is_verified boolean,
  avatar_preset text,
  last_seen_at timestamptz,
  activity_status text,
  mutual_friends_count integer
)
language sql
stable
security definer
set search_path = ''
as $$
  with my_friends as (
    select
      case when f.user_low = auth.uid() then f.user_high else f.user_low end as fid
    from public.friendships f
    where f.status = 'accepted'
      and (f.user_low = auth.uid() or f.user_high = auth.uid())
      and not exists (
        select 1
        from public.user_blocks b
        where (b.blocker_id = auth.uid() and b.blocked_id = case when f.user_low = auth.uid() then f.user_high else f.user_low end)
           or (b.blocked_id = auth.uid() and b.blocker_id = case when f.user_low = auth.uid() then f.user_high else f.user_low end)
      )
  )
  select
    p.id as friend_id,
    p.is_verified,
    p.avatar_preset,
    case when p.share_activity then p.last_seen_at else null end as last_seen_at,
    case when p.share_activity then p.activity_status else null end as activity_status,
    (
      select count(*)::integer
      from public.friendships f2
      where f2.status = 'accepted'
        and (
          (f2.user_low = p.id and f2.user_high in (select fid from my_friends) and f2.user_high <> p.id)
          or (f2.user_high = p.id and f2.user_low in (select fid from my_friends) and f2.user_low <> p.id)
        )
    ) as mutual_friends_count
  from my_friends mf
  join public.profiles p on p.id = mf.fid;
$$;

create or replace function public.get_friend_social_details()
returns table (
  friend_id uuid,
  is_verified boolean,
  avatar_preset text,
  last_seen_at timestamptz,
  activity_status text,
  mutual_friends_count integer
)
language sql
stable
security invoker
set search_path = ''
as $$
  select * from private.fc_get_friend_social_details();
$$;

-- 9. Live circle rooms RPCs
create or replace function private.fc_sync_live_room(
  p_room_code text,
  p_ruleset text default 'classic',
  p_visibility text default 'friends',
  p_phase text default 'lobby',
  p_player_count integer default 1,
  p_max_players integer default 4,
  p_allow_spectators boolean default true
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_existing_host uuid;
begin
  if v_uid is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;
  if p_room_code is null or p_room_code !~ '^[0-9a-z]{10}$' then
    raise exception 'Invalid room code.' using errcode = '22023';
  end if;
  if p_ruleset not in ('classic', 'quick_clash') then
    raise exception 'Invalid ruleset.' using errcode = '22023';
  end if;
  if p_visibility not in ('friends', 'invite_only') then
    raise exception 'Invalid visibility.' using errcode = '22023';
  end if;
  if p_phase not in ('lobby', 'playing', 'finished') then
    raise exception 'Invalid phase.' using errcode = '22023';
  end if;
  if p_player_count < 0 or p_player_count > 4 or p_max_players < 2 or p_max_players > 4 then
    raise exception 'Invalid player counts.' using errcode = '22023';
  end if;

  select host_user_id into v_existing_host
  from public.live_rooms
  where room_code = p_room_code;

  if v_existing_host is not null and v_existing_host <> v_uid then
    raise exception 'Only the room host can update this live room.' using errcode = '42501';
  end if;

  if p_phase = 'finished' or p_player_count = 0 then
    delete from public.live_rooms where room_code = p_room_code and host_user_id = v_uid;
    return;
  end if;

  insert into public.live_rooms (
    room_code,
    host_user_id,
    game,
    ruleset,
    visibility,
    phase,
    player_count,
    max_players,
    allow_spectators,
    updated_at,
    expires_at
  )
  values (
    p_room_code,
    v_uid,
    'ludo',
    p_ruleset,
    p_visibility,
    p_phase,
    p_player_count,
    p_max_players,
    coalesce(p_allow_spectators, true),
    now(),
    now() + interval '4 hours'
  )
  on conflict (room_code) do update
    set ruleset = excluded.ruleset,
        visibility = excluded.visibility,
        phase = excluded.phase,
        player_count = excluded.player_count,
        max_players = excluded.max_players,
        allow_spectators = excluded.allow_spectators,
        updated_at = now(),
        expires_at = now() + interval '4 hours';
end;
$$;

create or replace function public.sync_live_room(
  p_room_code text,
  p_ruleset text default 'classic',
  p_visibility text default 'friends',
  p_phase text default 'lobby',
  p_player_count integer default 1,
  p_max_players integer default 4,
  p_allow_spectators boolean default true
)
returns void
language sql
security invoker
set search_path = ''
as $$
  select private.fc_sync_live_room(
    p_room_code,
    p_ruleset,
    p_visibility,
    p_phase,
    p_player_count,
    p_max_players,
    p_allow_spectators
  );
$$;

create or replace function private.fc_remove_live_room(p_room_code text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;
  delete from public.live_rooms
   where room_code = p_room_code
     and host_user_id = v_uid;
end;
$$;

create or replace function public.remove_live_room(p_room_code text)
returns void
language sql
security invoker
set search_path = ''
as $$
  select private.fc_remove_live_room(p_room_code);
$$;

create or replace function private.fc_get_friends_live_rooms()
returns table (
  room_code text,
  host_user_id uuid,
  host_username text,
  host_display_name text,
  host_avatar_path text,
  host_avatar_preset text,
  host_is_verified boolean,
  game text,
  ruleset text,
  phase text,
  player_count integer,
  max_players integer,
  allow_spectators boolean,
  updated_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    r.room_code,
    r.host_user_id,
    p.username as host_username,
    p.display_name as host_display_name,
    p.avatar_path as host_avatar_path,
    p.avatar_preset as host_avatar_preset,
    p.is_verified as host_is_verified,
    r.game,
    r.ruleset,
    r.phase,
    r.player_count,
    r.max_players,
    r.allow_spectators,
    r.updated_at
  from public.live_rooms r
  join public.profiles p on p.id = r.host_user_id
  where r.visibility = 'friends'
    and r.phase in ('lobby', 'playing')
    and r.expires_at > now()
    and r.updated_at > now() - interval '30 minutes'
    and private.fc_are_unblocked_friends(auth.uid(), r.host_user_id)
  order by r.updated_at desc
  limit 20;
$$;

create or replace function public.get_friends_live_rooms()
returns table (
  room_code text,
  host_user_id uuid,
  host_username text,
  host_display_name text,
  host_avatar_path text,
  host_avatar_preset text,
  host_is_verified boolean,
  game text,
  ruleset text,
  phase text,
  player_count integer,
  max_players integer,
  allow_spectators boolean,
  updated_at timestamptz
)
language sql
stable
security invoker
set search_path = ''
as $$
  select * from private.fc_get_friends_live_rooms();
$$;

-- 10. Room invitations RPCs
create or replace function private.fc_send_room_invitation(
  p_recipient_id uuid,
  p_room_code text,
  p_ruleset text default 'classic'
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_recent_count integer;
  v_invite_id uuid;
begin
  if v_uid is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;
  if p_recipient_id is null or p_recipient_id = v_uid then
    raise exception 'Choose a friend to invite.' using errcode = '22023';
  end if;
  if p_room_code is null or p_room_code !~ '^[0-9a-z]{10}$' then
    raise exception 'Invalid room code.' using errcode = '22023';
  end if;
  if p_ruleset not in ('classic', 'quick_clash') then
    raise exception 'Invalid ruleset.' using errcode = '22023';
  end if;
  if not private.fc_are_unblocked_friends(v_uid, p_recipient_id) then
    raise exception 'You can only invite accepted friends who have not blocked you.' using errcode = '42501';
  end if;

  select count(*)::integer into v_recent_count
  from public.room_invitations
  where sender_id = v_uid
    and created_at > now() - interval '5 minutes';

  if v_recent_count >= 10 then
    raise exception 'Too many room invitations sent recently. Please wait a few minutes.' using errcode = '54000';
  end if;

  update public.room_invitations
     set status = 'expired'
   where sender_id = v_uid
     and recipient_id = p_recipient_id
     and room_code = p_room_code
     and status = 'pending';

  insert into public.room_invitations (
    room_code,
    game,
    ruleset,
    sender_id,
    recipient_id,
    status,
    expires_at
  )
  values (
    p_room_code,
    'ludo',
    p_ruleset,
    v_uid,
    p_recipient_id,
    'pending',
    now() + interval '15 minutes'
  )
  returning id into v_invite_id;

  return v_invite_id;
end;
$$;

create or replace function public.send_room_invitation(
  p_recipient_id uuid,
  p_room_code text,
  p_ruleset text default 'classic'
)
returns uuid
language sql
security invoker
set search_path = ''
as $$
  select private.fc_send_room_invitation(p_recipient_id, p_room_code, p_ruleset);
$$;

create or replace function private.fc_get_my_room_invitations()
returns table (
  id uuid,
  room_code text,
  game text,
  ruleset text,
  sender_id uuid,
  sender_username text,
  sender_display_name text,
  sender_avatar_path text,
  sender_avatar_preset text,
  sender_is_verified boolean,
  created_at timestamptz,
  expires_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    i.id,
    i.room_code,
    i.game,
    i.ruleset,
    i.sender_id,
    p.username as sender_username,
    p.display_name as sender_display_name,
    p.avatar_path as sender_avatar_path,
    p.avatar_preset as sender_avatar_preset,
    p.is_verified as sender_is_verified,
    i.created_at,
    i.expires_at
  from public.room_invitations i
  join public.profiles p on p.id = i.sender_id
  where i.recipient_id = auth.uid()
    and i.status = 'pending'
    and i.expires_at > now()
    and private.fc_are_unblocked_friends(auth.uid(), i.sender_id)
  order by i.created_at desc
  limit 20;
$$;

create or replace function public.get_my_room_invitations()
returns table (
  id uuid,
  room_code text,
  game text,
  ruleset text,
  sender_id uuid,
  sender_username text,
  sender_display_name text,
  sender_avatar_path text,
  sender_avatar_preset text,
  sender_is_verified boolean,
  created_at timestamptz,
  expires_at timestamptz
)
language sql
stable
security invoker
set search_path = ''
as $$
  select * from private.fc_get_my_room_invitations();
$$;

create or replace function private.fc_respond_room_invitation(
  p_invitation_id uuid,
  p_accept boolean
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_room_code text;
begin
  if v_uid is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;
  if p_invitation_id is null or p_accept is null then
    raise exception 'Provide an invitation ID and response.' using errcode = '22023';
  end if;

  update public.room_invitations
     set status = case when p_accept then 'accepted' else 'declined' end,
         responded_at = now()
   where id = p_invitation_id
     and recipient_id = v_uid
     and status = 'pending'
     and expires_at > now()
  returning room_code into v_room_code;

  if v_room_code is null then
    raise exception 'Invitation not found or has expired.' using errcode = 'P0002';
  end if;

  return v_room_code;
end;
$$;

create or replace function public.respond_room_invitation(
  p_invitation_id uuid,
  p_accept boolean
)
returns text
language sql
security invoker
set search_path = ''
as $$
  select private.fc_respond_room_invitation(p_invitation_id, p_accept);
$$;

-- 11. Notification preferences RPCs
create or replace function private.fc_get_my_notification_preferences()
returns table (
  room_invite_alerts boolean,
  uno_launch_notify boolean,
  friend_request_alerts boolean,
  updated_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  return query
  select
    coalesce(np.room_invite_alerts, true),
    coalesce(np.uno_launch_notify, false),
    coalesce(np.friend_request_alerts, true),
    coalesce(np.updated_at, now())
  from (select 1) as seed
  left join public.notification_preferences np on np.user_id = v_uid;
end;
$$;

create or replace function public.get_my_notification_preferences()
returns table (
  room_invite_alerts boolean,
  uno_launch_notify boolean,
  friend_request_alerts boolean,
  updated_at timestamptz
)
language sql
stable
security invoker
set search_path = ''
as $$
  select * from private.fc_get_my_notification_preferences();
$$;

create or replace function private.fc_update_my_notification_preferences(
  p_room_invite_alerts boolean default null,
  p_uno_launch_notify boolean default null,
  p_friend_request_alerts boolean default null
)
returns table (
  room_invite_alerts boolean,
  uno_launch_notify boolean,
  friend_request_alerts boolean,
  updated_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  insert into public.notification_preferences (
    user_id,
    room_invite_alerts,
    uno_launch_notify,
    friend_request_alerts,
    updated_at
  )
  values (
    v_uid,
    coalesce(p_room_invite_alerts, true),
    coalesce(p_uno_launch_notify, false),
    coalesce(p_friend_request_alerts, true),
    now()
  )
  on conflict (user_id) do update
    set room_invite_alerts = coalesce(p_room_invite_alerts, public.notification_preferences.room_invite_alerts),
        uno_launch_notify = coalesce(p_uno_launch_notify, public.notification_preferences.uno_launch_notify),
        friend_request_alerts = coalesce(p_friend_request_alerts, public.notification_preferences.friend_request_alerts),
        updated_at = now();

  return query
  select
    np.room_invite_alerts,
    np.uno_launch_notify,
    np.friend_request_alerts,
    np.updated_at
  from public.notification_preferences np
  where np.user_id = v_uid;
end;
$$;

create or replace function public.update_my_notification_preferences(
  p_room_invite_alerts boolean default null,
  p_uno_launch_notify boolean default null,
  p_friend_request_alerts boolean default null
)
returns table (
  room_invite_alerts boolean,
  uno_launch_notify boolean,
  friend_request_alerts boolean,
  updated_at timestamptz
)
language sql
security invoker
set search_path = ''
as $$
  select * from private.fc_update_my_notification_preferences(
    p_room_invite_alerts,
    p_uno_launch_notify,
    p_friend_request_alerts
  );
$$;

-- 12. Strict execute permissions
revoke all on function private.fc_guard_profile_is_verified() from public, anon;
revoke all on function private.fc_are_unblocked_friends(uuid, uuid) from public, anon;
revoke all on function private.fc_touch_my_activity(text) from public, anon;
revoke all on function private.fc_set_my_privacy_settings(boolean) from public, anon;
revoke all on function private.fc_set_my_avatar_preset(text) from public, anon;
revoke all on function private.fc_get_pending_friend_request_count() from public, anon;
revoke all on function private.fc_get_friend_social_details() from public, anon;
revoke all on function private.fc_sync_live_room(text, text, text, text, integer, integer, boolean) from public, anon;
revoke all on function private.fc_remove_live_room(text) from public, anon;
revoke all on function private.fc_get_friends_live_rooms() from public, anon;
revoke all on function private.fc_send_room_invitation(uuid, text, text) from public, anon;
revoke all on function private.fc_get_my_room_invitations() from public, anon;
revoke all on function private.fc_respond_room_invitation(uuid, boolean) from public, anon;
revoke all on function private.fc_get_my_notification_preferences() from public, anon;
revoke all on function private.fc_update_my_notification_preferences(boolean, boolean, boolean) from public, anon;

grant execute on function private.fc_touch_my_activity(text) to authenticated;
grant execute on function private.fc_set_my_privacy_settings(boolean) to authenticated;
grant execute on function private.fc_set_my_avatar_preset(text) to authenticated;
grant execute on function private.fc_get_pending_friend_request_count() to authenticated;
grant execute on function private.fc_get_friend_social_details() to authenticated;
grant execute on function private.fc_sync_live_room(text, text, text, text, integer, integer, boolean) to authenticated;
grant execute on function private.fc_remove_live_room(text) to authenticated;
grant execute on function private.fc_get_friends_live_rooms() to authenticated;
grant execute on function private.fc_send_room_invitation(uuid, text, text) to authenticated;
grant execute on function private.fc_get_my_room_invitations() to authenticated;
grant execute on function private.fc_respond_room_invitation(uuid, boolean) to authenticated;
grant execute on function private.fc_get_my_notification_preferences() to authenticated;
grant execute on function private.fc_update_my_notification_preferences(boolean, boolean, boolean) to authenticated;

revoke all on function public.touch_my_activity(text) from public, anon;
revoke all on function public.set_my_privacy_settings(boolean) from public, anon;
revoke all on function public.set_my_avatar_preset(text) from public, anon;
revoke all on function public.get_pending_friend_request_count() from public, anon;
revoke all on function public.get_friend_social_details() from public, anon;
revoke all on function public.sync_live_room(text, text, text, text, integer, integer, boolean) from public, anon;
revoke all on function public.remove_live_room(text) from public, anon;
revoke all on function public.get_friends_live_rooms() from public, anon;
revoke all on function public.send_room_invitation(uuid, text, text) from public, anon;
revoke all on function public.get_my_room_invitations() from public, anon;
revoke all on function public.respond_room_invitation(uuid, boolean) from public, anon;
revoke all on function public.get_my_notification_preferences() from public, anon;
revoke all on function public.update_my_notification_preferences(boolean, boolean, boolean) from public, anon;

grant execute on function public.touch_my_activity(text) to authenticated;
grant execute on function public.set_my_privacy_settings(boolean) to authenticated;
grant execute on function public.set_my_avatar_preset(text) to authenticated;
grant execute on function public.get_pending_friend_request_count() to authenticated;
grant execute on function public.get_friend_social_details() to authenticated;
grant execute on function public.sync_live_room(text, text, text, text, integer, integer, boolean) to authenticated;
grant execute on function public.remove_live_room(text) to authenticated;
grant execute on function public.get_friends_live_rooms() to authenticated;
grant execute on function public.send_room_invitation(uuid, text, text) to authenticated;
grant execute on function public.get_my_room_invitations() to authenticated;
grant execute on function public.respond_room_invitation(uuid, boolean) to authenticated;
grant execute on function public.get_my_notification_preferences() to authenticated;
grant execute on function public.update_my_notification_preferences(boolean, boolean, boolean) to authenticated;
