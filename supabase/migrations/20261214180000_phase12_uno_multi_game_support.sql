-- Phase 12: Multi-game UNO support across match results, live circle rooms, and room invitations.

-- 1. Allow 'uno' in public.matches and 2..10 seats/placements in public.match_players
alter table public.matches
  drop constraint if exists matches_game_check,
  add constraint matches_game_check check (game in ('ludo', 'uno'));

alter table public.match_players
  drop constraint if exists match_players_seat_check,
  add constraint match_players_seat_check check (seat between 1 and 10),
  drop constraint if exists match_players_placement_check,
  add constraint match_players_placement_check check (placement is null or placement between 1 and 10),
  drop constraint if exists match_players_match_id_colour_key;

-- 2. Update authoritative match result writer to validate both Ludo (2-4 players) and UNO (2-10 players)
create or replace function public.fc_record_match_result(p_payload jsonb)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_match_id uuid;
  v_game text;
  v_room_code text;
  v_started_at timestamptz;
  v_ended_at timestamptz;
  v_status text;
  v_summary jsonb;
  v_players jsonb;
  v_player_count integer;
  v_distinct_users integer;
  v_distinct_seats integer;
  v_distinct_colours integer;
  v_winner_id uuid;
  v_player jsonb;
  v_player_user_id uuid;
  v_player_seat integer;
  v_player_won boolean;
  v_player_placement smallint;
  v_existing_hash text;
  v_payload_hash text;
  v_inserted_id uuid;
begin
  if current_user <> 'service_role' then
    raise exception 'Only the server result writer may record a match.' using errcode = '42501';
  end if;

  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    raise exception 'Invalid match result payload.' using errcode = '22023';
  end if;

  v_match_id := (p_payload ->> 'matchId')::uuid;
  v_game := p_payload ->> 'game';
  v_room_code := p_payload ->> 'roomCode';
  v_started_at := (p_payload ->> 'startedAt')::timestamptz;
  v_ended_at := (p_payload ->> 'endedAt')::timestamptz;
  v_status := p_payload ->> 'status';
  v_summary := coalesce(p_payload -> 'resultSummary', '{}'::jsonb);
  v_players := p_payload -> 'players';

  if v_game is null
     or v_game not in ('ludo', 'uno')
     or v_room_code is null
     or v_room_code !~ '^[0-9a-z]{10}$'
     or v_ended_at is null
     or v_ended_at < v_started_at
     or v_status is null
     or v_status not in ('finished', 'abandoned')
     or jsonb_typeof(v_players) is distinct from 'array'
     or jsonb_typeof(v_summary) is distinct from 'object' then
    raise exception 'Invalid match result fields.' using errcode = '22023';
  end if;

  v_player_count := jsonb_array_length(v_players);
  if v_game = 'ludo' and (v_player_count < 2 or v_player_count > 4) then
    raise exception 'A Ludo result must contain two to four seated players.' using errcode = '22023';
  elsif v_game = 'uno' and (v_player_count < 2 or v_player_count > 10) then
    raise exception 'A UNO result must contain two to ten seated players.' using errcode = '22023';
  end if;

  select
    count(distinct item ->> 'userId'),
    count(distinct item ->> 'seat'),
    count(distinct item ->> 'colour')
  into v_distinct_users, v_distinct_seats, v_distinct_colours
  from jsonb_array_elements(v_players) as entries(item);

  if v_distinct_users <> v_player_count
     or v_distinct_seats <> v_player_count
     or (v_game = 'ludo' and v_distinct_colours <> v_player_count) then
    raise exception 'Match participants, seats, and colours must be unique.' using errcode = '22023';
  end if;

  if v_status = 'finished' then
    v_winner_id := (v_summary ->> 'winnerId')::uuid;
    if v_winner_id is null then
      raise exception 'A finished match must identify its winner.' using errcode = '22023';
    end if;
  elsif v_summary ? 'winnerId' and v_summary -> 'winnerId' <> 'null'::jsonb then
    raise exception 'An abandoned match cannot have a winner.' using errcode = '22023';
  end if;

  for v_player in select value from jsonb_array_elements(v_players)
  loop
    v_player_user_id := (v_player ->> 'userId')::uuid;
    v_player_seat := (v_player ->> 'seat')::integer;
    v_player_won := coalesce((v_player ->> 'won')::boolean, false);
    v_player_placement := (v_player ->> 'placement')::smallint;

    if v_player_user_id is null
       or v_player_seat is null
       or (v_game = 'ludo' and (v_player_seat < 1 or v_player_seat > 4))
       or (v_game = 'uno' and (v_player_seat < 1 or v_player_seat > 10))
       or v_player ->> 'colour' is null
       or v_player ->> 'colour' not in ('red', 'green', 'yellow', 'blue')
       or jsonb_typeof(v_player -> 'stats') <> 'object' then
      raise exception 'Invalid participant seat, colour, or stats.' using errcode = '22023';
    end if;

    if v_game = 'ludo' then
      if coalesce((v_player -> 'stats' ->> 'rolls')::integer, -1) < 0
         or coalesce((v_player -> 'stats' ->> 'sixes')::integer, -1) < 0
         or coalesce((v_player -> 'stats' ->> 'captures')::integer, -1) < 0 then
        raise exception 'Invalid participant seat, colour, or stats.' using errcode = '22023';
      end if;
    else
      if coalesce((v_player -> 'stats' ->> 'cardsPlayed')::integer, -1) < 0
         or coalesce((v_player -> 'stats' ->> 'cardsDrawn')::integer, -1) < 0
         or coalesce((v_player -> 'stats' ->> 'skipsInflicted')::integer, -1) < 0
         or coalesce((v_player -> 'stats' ->> 'drawPenaltiesInflicted')::integer, -1) < 0
         or coalesce((v_player -> 'stats' ->> 'unoCalls')::integer, -1) < 0 then
        raise exception 'Invalid participant seat, colour, or stats.' using errcode = '22023';
      end if;
    end if;

    if v_status = 'finished' then
      if v_player_won is distinct from (v_player_user_id = v_winner_id)
         or (v_player_user_id = v_winner_id and v_player_placement is distinct from 1)
         or (v_game = 'ludo' and v_player_user_id <> v_winner_id and v_player_placement is distinct from 2)
         or (v_game = 'uno' and v_player_user_id <> v_winner_id and (v_player_placement is null or v_player_placement < 2 or v_player_placement > v_player_count)) then
        raise exception 'Finished match placements must agree with the seated winner.' using errcode = '22023';
      end if;
    elsif v_player_won or v_player_placement is not null then
      raise exception 'Abandoned matches cannot award wins or placements.' using errcode = '22023';
    end if;
  end loop;

  if v_status = 'finished' and not exists (
    select 1
    from jsonb_array_elements(v_players) as entries(item)
    where (item ->> 'userId')::uuid = v_winner_id
  ) then
    raise exception 'The winner must be a participant in this match.' using errcode = '22023';
  end if;

  v_payload_hash := md5(p_payload::text);

  insert into public.matches (
    id, game, room_code, started_at, ended_at, status, result_summary, idempotency_hash
  )
  values (
    v_match_id, v_game, v_room_code, v_started_at, v_ended_at, v_status, v_summary, v_payload_hash
  )
  on conflict (id) do nothing
  returning id into v_inserted_id;

  if v_inserted_id is null then
    select m.idempotency_hash
    into v_existing_hash
    from public.matches m
    where m.id = v_match_id;

    if v_existing_hash is distinct from v_payload_hash then
      raise exception 'This match identifier was already recorded with a different result.' using errcode = '23505';
    end if;
    return v_match_id;
  end if;

  insert into public.match_players (match_id, user_id, seat, colour, placement, won, stats)
  select
    v_match_id,
    (item ->> 'userId')::uuid,
    (item ->> 'seat')::smallint,
    item ->> 'colour',
    (item ->> 'placement')::smallint,
    coalesce((item ->> 'won')::boolean, false),
    item -> 'stats'
  from jsonb_array_elements(v_players) as entries(item);

  return v_match_id;
end;
$$;

revoke all on function public.fc_record_match_result(jsonb) from public, anon, authenticated;
grant execute on function public.fc_record_match_result(jsonb) to service_role;

-- 3. Allow 'uno' and 2..10 players in public.live_rooms & sync_live_room
alter table public.live_rooms
  drop constraint if exists live_rooms_game_check,
  add constraint live_rooms_game_check check (game in ('ludo', 'uno')),
  drop constraint if exists live_rooms_player_count_check,
  add constraint live_rooms_player_count_check check (player_count between 0 and 10),
  drop constraint if exists live_rooms_max_players_check,
  add constraint live_rooms_max_players_check check (max_players between 2 and 10);

drop function if exists public.sync_live_room(text, text, text, text, integer, integer, boolean);
drop function if exists private.fc_sync_live_room(text, text, text, text, integer, integer, boolean);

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
  if v_game not in ('ludo', 'uno') then
    raise exception 'Invalid game.' using errcode = '22023';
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

  v_cap := case when v_game = 'uno' then 10 else 4 end;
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

create or replace function public.sync_live_room(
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
    p_allow_spectators,
    p_game
  );
$$;

revoke all on function private.fc_sync_live_room(text, text, text, text, integer, integer, boolean, text) from public, anon;
grant execute on function private.fc_sync_live_room(text, text, text, text, integer, integer, boolean, text) to authenticated;
revoke all on function public.sync_live_room(text, text, text, text, integer, integer, boolean, text) from public, anon;
grant execute on function public.sync_live_room(text, text, text, text, integer, integer, boolean, text) to authenticated;

-- 4. Allow 'uno' in public.room_invitations & send_room_invitation
alter table public.room_invitations
  drop constraint if exists room_invitations_game_check,
  add constraint room_invitations_game_check check (game in ('ludo', 'uno'));

drop function if exists public.send_room_invitation(uuid, text, text);
drop function if exists private.fc_send_room_invitation(uuid, text, text);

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
  if v_game not in ('ludo', 'uno') then
    raise exception 'Invalid game.' using errcode = '22023';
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

create or replace function public.send_room_invitation(
  p_recipient_id uuid,
  p_room_code text,
  p_ruleset text default 'classic',
  p_game text default 'ludo'
)
returns uuid
language sql
security invoker
set search_path = ''
as $$
  select private.fc_send_room_invitation(p_recipient_id, p_room_code, p_ruleset, p_game);
$$;

revoke all on function private.fc_send_room_invitation(uuid, text, text, text) from public, anon;
grant execute on function private.fc_send_room_invitation(uuid, text, text, text) to authenticated;
revoke all on function public.send_room_invitation(uuid, text, text, text) from public, anon;
grant execute on function public.send_room_invitation(uuid, text, text, text) to authenticated;
