-- Phase 9: authoritative match results, private history, and friend aggregates.
create table public.matches (
  id uuid primary key,
  game text not null check (game = 'ludo'),
  room_code text not null check (room_code ~ '^[0-9a-z]{10}$'),
  started_at timestamptz,
  ended_at timestamptz not null,
  status text not null check (status in ('finished', 'abandoned')),
  result_summary jsonb not null default '{}'::jsonb,
  idempotency_hash text not null check (idempotency_hash ~ '^[0-9a-f]{32}$'),
  created_at timestamptz not null default now(),
  constraint matches_time_order check (ended_at >= started_at)
);

create table public.match_players (
  match_id uuid not null references public.matches(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  seat smallint not null check (seat between 1 and 4),
  colour text not null check (colour in ('red', 'green', 'yellow', 'blue')),
  placement smallint check (placement is null or placement between 1 and 4),
  won boolean not null default false,
  stats jsonb not null default '{}'::jsonb check (jsonb_typeof(stats) = 'object'),
  primary key (match_id, user_id),
  unique (match_id, seat),
  unique (match_id, colour)
);

create index match_players_user_match_idx
  on public.match_players (user_id, match_id);

create index matches_history_idx
  on public.matches (ended_at desc, id desc);

alter table public.matches enable row level security;
alter table public.match_players enable row level security;

revoke all on table public.matches, public.match_players from anon, authenticated;
grant select on table public.matches, public.match_players to authenticated;
grant select, insert, update, delete on table public.matches, public.match_players to service_role;

create policy "players can read their own matches"
on public.matches
for select
to authenticated
using (
  exists (
    select 1
    from public.match_players mp
    where mp.match_id = matches.id
      and mp.user_id = (select auth.uid())
  )
);

create policy "players can read their own match rows"
on public.match_players
for select
to authenticated
using (user_id = (select auth.uid()));

-- This is an invoker function: table grants restrict writes to service_role only.
-- It validates the complete signed payload, then inserts match + all players atomically.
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

  if v_game is distinct from 'ludo'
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
  if v_player_count < 2 or v_player_count > 4 then
    raise exception 'A Ludo result must contain two to four seated players.' using errcode = '22023';
  end if;

  select
    count(distinct item ->> 'userId'),
    count(distinct item ->> 'seat'),
    count(distinct item ->> 'colour')
  into v_distinct_users, v_distinct_seats, v_distinct_colours
  from jsonb_array_elements(v_players) as entries(item);

  if v_distinct_users <> v_player_count
     or v_distinct_seats <> v_player_count
     or v_distinct_colours <> v_player_count then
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
    v_player_won := coalesce((v_player ->> 'won')::boolean, false);
    v_player_placement := (v_player ->> 'placement')::smallint;

    if v_player_user_id is null
       or v_player ->> 'seat' is null
       or v_player ->> 'seat' not in ('1', '2', '3', '4')
       or v_player ->> 'colour' is null
       or v_player ->> 'colour' not in ('red', 'green', 'yellow', 'blue')
       or jsonb_typeof(v_player -> 'stats') <> 'object'
       or coalesce((v_player -> 'stats' ->> 'rolls')::integer, -1) < 0
       or coalesce((v_player -> 'stats' ->> 'sixes')::integer, -1) < 0
       or coalesce((v_player -> 'stats' ->> 'captures')::integer, -1) < 0 then
      raise exception 'Invalid participant seat, colour, or stats.' using errcode = '22023';
    end if;

    if v_status = 'finished' then
      if v_player_won is distinct from (v_player_user_id = v_winner_id)
         or (v_player_user_id = v_winner_id and v_player_placement is distinct from 1)
         or (v_player_user_id <> v_winner_id and v_player_placement is distinct from 2) then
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

create or replace function private.fc_compute_player_match_stats(p_user_id uuid)
returns table (
  played bigint,
  won bigint,
  win_rate numeric,
  current_streak integer,
  best_streak integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_played bigint;
  v_won bigint;
  v_finished bigint;
  v_current integer := 0;
  v_best integer := 0;
  v_run integer := 0;
  v_current_open boolean := true;
  v_row record;
begin
  select count(*) into v_played
  from public.match_players mp
  join public.matches m on m.id = mp.match_id
  -- Every persisted match has seated players; empty lobbies never reach this table.
  -- Legacy live rooms may not have a trustworthy start timestamp after an upgrade.
  where mp.user_id = p_user_id;

  select
    count(*) filter (where m.status = 'finished'),
    count(*) filter (where m.status = 'finished' and mp.won)
  into v_finished, v_won
  from public.match_players mp
  join public.matches m on m.id = mp.match_id
  where mp.user_id = p_user_id;

  for v_row in
    select mp.won
    from public.match_players mp
    join public.matches m on m.id = mp.match_id
    where mp.user_id = p_user_id
      and m.status = 'finished'
    order by m.ended_at desc, m.id desc
  loop
    if v_current_open then
      if v_row.won then
        v_current := v_current + 1;
      else
        v_current_open := false;
      end if;
    end if;

    if v_row.won then
      v_run := v_run + 1;
      v_best := greatest(v_best, v_run);
    else
      v_run := 0;
    end if;
  end loop;

  return query
  select
    coalesce(v_played, 0),
    coalesce(v_won, 0),
    case when coalesce(v_finished, 0) = 0 then 0::numeric
      else round((v_won::numeric * 100.0) / v_finished, 2)
    end,
    v_current,
    v_best;
end;
$$;

revoke all on function private.fc_compute_player_match_stats(uuid) from public, anon, authenticated;

create or replace function public.get_my_match_stats()
returns table (
  played bigint,
  won bigint,
  win_rate numeric,
  current_streak integer,
  best_streak integer
)
language sql
stable
security definer
set search_path = ''
as $$
  select *
  from private.fc_compute_player_match_stats((select auth.uid()))
$$;

revoke all on function public.get_my_match_stats() from public, anon;
grant execute on function public.get_my_match_stats() to authenticated;

create or replace function public.get_my_match_history(
  p_limit integer default 20,
  p_before_ended_at timestamptz default null,
  p_before_match_id uuid default null
)
returns table (
  match_id uuid,
  game text,
  room_code text,
  started_at timestamptz,
  ended_at timestamptz,
  status text,
  result_summary jsonb,
  seat smallint,
  colour text,
  placement smallint,
  won boolean,
  stats jsonb
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    raise exception 'You must be signed in.' using errcode = '28000';
  end if;
  if p_limit is null or p_limit < 1 or p_limit > 50
     or ((p_before_ended_at is null) <> (p_before_match_id is null)) then
    raise exception 'Invalid match history page request.' using errcode = '22023';
  end if;

  return query
  select
    m.id, m.game, m.room_code, m.started_at, m.ended_at, m.status, m.result_summary,
    mp.seat, mp.colour, mp.placement, mp.won, mp.stats
  from public.matches m
  join public.match_players mp on mp.match_id = m.id
  where mp.user_id = (select auth.uid())
    and (
      p_before_ended_at is null
      or (m.ended_at, m.id) < (p_before_ended_at, p_before_match_id)
    )
  order by m.ended_at desc, m.id desc
  limit p_limit;
end;
$$;

revoke all on function public.get_my_match_history(integer, timestamptz, uuid) from public, anon;
grant execute on function public.get_my_match_history(integer, timestamptz, uuid) to authenticated;

create or replace function public.get_friends_leaderboard(p_limit integer default 20)
returns table (
  user_id uuid,
  username text,
  display_name text,
  avatar_path text,
  played bigint,
  won bigint,
  win_rate numeric,
  current_streak integer,
  best_streak integer
)
language sql
stable
security definer
set search_path = ''
as $$
  with accepted_friends as (
    select case when f.user_low = (select auth.uid()) then f.user_high else f.user_low end as friend_id
    from public.friendships f
    where f.status = 'accepted'
      and ((f.user_low = (select auth.uid())) or (f.user_high = (select auth.uid())))
      and not exists (
        select 1
        from public.user_blocks b
        where (b.blocker_id = (select auth.uid()) and b.blocked_id = case when f.user_low = (select auth.uid()) then f.user_high else f.user_low end)
           or (b.blocker_id = case when f.user_low = (select auth.uid()) then f.user_high else f.user_low end and b.blocked_id = (select auth.uid()))
      )
  )
  select
    p.id,
    p.username,
    p.display_name,
    p.avatar_path,
    stats.played,
    stats.won,
    stats.win_rate,
    stats.current_streak,
    stats.best_streak
  from accepted_friends af
  join public.profiles p on p.id = af.friend_id
  cross join lateral private.fc_compute_player_match_stats(af.friend_id) stats
  order by stats.won desc, stats.win_rate desc, stats.played desc, p.username asc
  limit least(greatest(coalesce(p_limit, 20), 1), 20)
$$;

revoke all on function public.get_friends_leaderboard(integer) from public, anon;
grant execute on function public.get_friends_leaderboard(integer) to authenticated;
