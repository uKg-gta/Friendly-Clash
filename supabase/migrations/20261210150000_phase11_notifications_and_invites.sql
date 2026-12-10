-- Phase 11: Notifications and Invitations
-- Extends notification_preferences with turn_alerts and optional friend_online_alerts (default false),
-- and adds owner-scoped push_tokens storage + RPCs for Expo Push delivery.

-- 1. Extend public.notification_preferences with Phase 11 alert columns
alter table public.notification_preferences
  add column if not exists turn_alerts boolean not null default true,
  add column if not exists friend_online_alerts boolean not null default false;

-- 2. Push tokens table (strict owner-only RLS)
create table if not exists public.push_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  expo_push_token text not null unique check (
    char_length(expo_push_token) between 16 and 255
    and expo_push_token ~ '^(ExponentPushToken|ExpoPushToken)\[[A-Za-z0-9_.\-:]+\]$'
  ),
  platform text not null default 'android' check (platform in ('android', 'ios', 'web')),
  device_name text null check (device_name is null or char_length(device_name) <= 120),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_push_tokens_user_id on public.push_tokens(user_id);

alter table public.push_tokens enable row level security;

drop policy if exists "Users read own push tokens" on public.push_tokens;
create policy "Users read own push tokens"
  on public.push_tokens
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Users insert own push tokens" on public.push_tokens;
create policy "Users insert own push tokens"
  on public.push_tokens
  for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users update own push tokens" on public.push_tokens;
create policy "Users update own push tokens"
  on public.push_tokens
  for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users delete own push tokens" on public.push_tokens;
create policy "Users delete own push tokens"
  on public.push_tokens
  for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- 3. Replace notification preference RPCs with Phase 11 fields (backward-compatible defaults)
drop function if exists public.get_my_notification_preferences();
drop function if exists private.fc_get_my_notification_preferences();
drop function if exists public.update_my_notification_preferences(boolean, boolean, boolean);
drop function if exists private.fc_update_my_notification_preferences(boolean, boolean, boolean);

create or replace function private.fc_get_my_notification_preferences()
returns table (
  room_invite_alerts boolean,
  uno_launch_notify boolean,
  friend_request_alerts boolean,
  turn_alerts boolean,
  friend_online_alerts boolean,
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
    coalesce(np.turn_alerts, true),
    coalesce(np.friend_online_alerts, false),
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
  turn_alerts boolean,
  friend_online_alerts boolean,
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
  p_friend_request_alerts boolean default null,
  p_turn_alerts boolean default null,
  p_friend_online_alerts boolean default null
)
returns table (
  room_invite_alerts boolean,
  uno_launch_notify boolean,
  friend_request_alerts boolean,
  turn_alerts boolean,
  friend_online_alerts boolean,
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
    turn_alerts,
    friend_online_alerts,
    updated_at
  )
  values (
    v_uid,
    coalesce(p_room_invite_alerts, true),
    coalesce(p_uno_launch_notify, false),
    coalesce(p_friend_request_alerts, true),
    coalesce(p_turn_alerts, true),
    coalesce(p_friend_online_alerts, false),
    now()
  )
  on conflict (user_id) do update
    set room_invite_alerts = coalesce(p_room_invite_alerts, public.notification_preferences.room_invite_alerts),
        uno_launch_notify = coalesce(p_uno_launch_notify, public.notification_preferences.uno_launch_notify),
        friend_request_alerts = coalesce(p_friend_request_alerts, public.notification_preferences.friend_request_alerts),
        turn_alerts = coalesce(p_turn_alerts, public.notification_preferences.turn_alerts),
        friend_online_alerts = coalesce(p_friend_online_alerts, public.notification_preferences.friend_online_alerts),
        updated_at = now();

  return query
  select
    np.room_invite_alerts,
    np.uno_launch_notify,
    np.friend_request_alerts,
    np.turn_alerts,
    np.friend_online_alerts,
    np.updated_at
  from public.notification_preferences np
  where np.user_id = v_uid;
end;
$$;

create or replace function public.update_my_notification_preferences(
  p_room_invite_alerts boolean default null,
  p_uno_launch_notify boolean default null,
  p_friend_request_alerts boolean default null,
  p_turn_alerts boolean default null,
  p_friend_online_alerts boolean default null
)
returns table (
  room_invite_alerts boolean,
  uno_launch_notify boolean,
  friend_request_alerts boolean,
  turn_alerts boolean,
  friend_online_alerts boolean,
  updated_at timestamptz
)
language sql
security invoker
set search_path = ''
as $$
  select * from private.fc_update_my_notification_preferences(
    p_room_invite_alerts,
    p_uno_launch_notify,
    p_friend_request_alerts,
    p_turn_alerts,
    p_friend_online_alerts
  );
$$;

-- 4. Push token registration & unregistration RPCs
create or replace function private.fc_register_push_token(
  p_token text,
  p_platform text default 'android',
  p_device_name text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_token text := trim(coalesce(p_token, ''));
  v_platform text := lower(trim(coalesce(p_platform, 'android')));
  v_device text := nullif(left(trim(coalesce(p_device_name, '')), 120), '');
  v_id uuid;
begin
  if v_uid is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  if v_token !~ '^(ExponentPushToken|ExpoPushToken)\[[A-Za-z0-9_.\-:]+\]$' or char_length(v_token) > 255 then
    raise exception 'Invalid Expo push token format.' using errcode = '22023';
  end if;

  if v_platform not in ('android', 'ios', 'web') then
    raise exception 'Unsupported push platform.' using errcode = '22023';
  end if;

  insert into public.push_tokens (user_id, expo_push_token, platform, device_name, updated_at)
  values (v_uid, v_token, v_platform, v_device, now())
  on conflict (expo_push_token) do update
    set user_id = v_uid,
        platform = excluded.platform,
        device_name = excluded.device_name,
        updated_at = now()
  returning id into v_id;

  return v_id;
end;
$$;

create or replace function public.register_push_token(
  p_token text,
  p_platform text default 'android',
  p_device_name text default null
)
returns uuid
language sql
security invoker
set search_path = ''
as $$
  select private.fc_register_push_token(p_token, p_platform, p_device_name);
$$;

create or replace function private.fc_unregister_push_token(p_token text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_deleted integer := 0;
begin
  if v_uid is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  delete from public.push_tokens
  where user_id = v_uid
    and expo_push_token = trim(coalesce(p_token, ''));

  get diagnostics v_deleted = row_count;
  return v_deleted > 0;
end;
$$;

create or replace function public.unregister_push_token(p_token text)
returns boolean
language sql
security invoker
set search_path = ''
as $$
  select private.fc_unregister_push_token(p_token);
$$;

-- 5. Strict execute permissions
revoke all on function private.fc_get_my_notification_preferences() from public, anon;
revoke all on function private.fc_update_my_notification_preferences(boolean, boolean, boolean, boolean, boolean) from public, anon;
revoke all on function private.fc_register_push_token(text, text, text) from public, anon;
revoke all on function private.fc_unregister_push_token(text) from public, anon;

grant execute on function private.fc_get_my_notification_preferences() to authenticated;
grant execute on function private.fc_update_my_notification_preferences(boolean, boolean, boolean, boolean, boolean) to authenticated;
grant execute on function private.fc_register_push_token(text, text, text) to authenticated;
grant execute on function private.fc_unregister_push_token(text) to authenticated;

revoke all on function public.get_my_notification_preferences() from public, anon;
revoke all on function public.update_my_notification_preferences(boolean, boolean, boolean, boolean, boolean) from public, anon;
revoke all on function public.register_push_token(text, text, text) from public, anon;
revoke all on function public.unregister_push_token(text) from public, anon;

grant execute on function public.get_my_notification_preferences() to authenticated;
grant execute on function public.update_my_notification_preferences(boolean, boolean, boolean, boolean, boolean) to authenticated;
grant execute on function public.register_push_token(text, text, text) to authenticated;
grant execute on function public.unregister_push_token(text) to authenticated;
