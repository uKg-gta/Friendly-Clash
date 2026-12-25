-- Phase 18: Additive Truth or Dare (2-10P, Round Robin) support across live circle rooms
-- and room invitations. Competitive match tables, result writer, existing rows, and RLS policies
-- remain completely untouched.

-- 1. Allow 'truth_or_dare' in public.live_rooms & private.fc_sync_live_room (capped at 10 players)
alter table public.live_rooms
  drop constraint if exists live_rooms_game_check,
  add constraint live_rooms_game_check check (
    game in (
      'ludo',
      'uno',
      'carrom',
      'conversation_cards',
      'scribble',
      'guess_the_person',
      'darts',
      'truth_or_dare'
    )
  );

create or replace function private.fc_sync_live_room(
  p_room_code text,
  p_ruleset text default 'classic',
  p_visibility text default 'friends',
  p_phase text default 'lobby',
  p_player_count integer default 1,
  p_max_players integer default 4,
  p_allow_spectators boolean default true,
  p_game text default 'ludo'
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_existing_host uuid;
  v_game text := coalesce(p_game, 'ludo');
  v_cap integer;
begin
  if v_uid is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;
  if p_room_code is null or p_room_code !~ '^[0-9a-z]{10}$' then
    raise exception 'Invalid room code.' using errcode = '22023';
  end if;
  if v_game not in (
    'ludo',
    'uno',
    'carrom',
    'conversation_cards',
    'scribble',
    'guess_the_person',
    'darts',
    'truth_or_dare'
  ) then
    raise exception 'Invalid game.' using errcode = '22023';
  end if;
  if p_ruleset not in (
    'classic', 'quick_clash', 'freestyle', 'group_discussion', 'round_robin', 'indian_mix',
    '301', '501', 'high_score'
  ) then
    raise exception 'Invalid ruleset.' using errcode = '22023';
  end if;
  if p_visibility not in ('friends', 'invite_only') then
    raise exception 'Invalid visibility.' using errcode = '22023';
  end if;
  if p_phase not in ('lobby', 'playing', 'finished') then
    raise exception 'Invalid phase.' using errcode = '22023';
  end if;

  v_cap := case
    when v_game in ('uno', 'conversation_cards', 'scribble', 'truth_or_dare') then 10
    when v_game in ('guess_the_person', 'darts') then 2
    else 4
  end;
  if p_player_count < 0 or p_player_count > v_cap or p_max_players < 2 or p_max_players > v_cap then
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
    v_game,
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
    set game = excluded.game,
        ruleset = excluded.ruleset,
        visibility = excluded.visibility,
        phase = excluded.phase,
        player_count = excluded.player_count,
        max_players = excluded.max_players,
        allow_spectators = excluded.allow_spectators,
        updated_at = now(),
        expires_at = now() + interval '4 hours';
end;
$$;

-- 2. Allow 'truth_or_dare' in public.room_invitations & private.fc_send_room_invitation
alter table public.room_invitations
  drop constraint if exists room_invitations_game_check,
  add constraint room_invitations_game_check check (
    game in (
      'ludo',
      'uno',
      'carrom',
      'conversation_cards',
      'scribble',
      'guess_the_person',
      'darts',
      'truth_or_dare'
    )
  );

create or replace function private.fc_send_room_invitation(
  p_recipient_id uuid,
  p_room_code text,
  p_ruleset text default 'classic',
  p_game text default 'ludo'
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_game text := coalesce(p_game, 'ludo');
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
  if v_game not in (
    'ludo',
    'uno',
    'carrom',
    'conversation_cards',
    'scribble',
    'guess_the_person',
    'darts',
    'truth_or_dare'
  ) then
    raise exception 'Invalid game.' using errcode = '22023';
  end if;
  if p_ruleset not in (
    'classic', 'quick_clash', 'freestyle', 'group_discussion', 'round_robin', 'indian_mix',
    '301', '501', 'high_score'
  ) then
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
    v_game,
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
