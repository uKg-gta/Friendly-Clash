begin;
select plan(8);

-- Create test users for Phase 18 (Truth or Dare)
insert into auth.users (id, email) values
  ('93000000-0000-4000-8000-000000000001', 'phase18_one@example.com'),
  ('93000000-0000-4000-8000-000000000002', 'phase18_two@example.com');

insert into public.profiles (id, username, display_name) values
  ('93000000-0000-4000-8000-000000000001', 'phase18_one', 'Phase 18 One'),
  ('93000000-0000-4000-8000-000000000002', 'phase18_two', 'Phase 18 Two');

insert into public.friendships (user_low, user_high, requested_by, status) values
  ('93000000-0000-4000-8000-000000000001', '93000000-0000-4000-8000-000000000002', '93000000-0000-4000-8000-000000000001', 'accepted');

-- 1. Competitive match result pipeline continues to reject non-competitive truth_or_dare
set local role service_role;
select throws_ok($$
  select public.fc_record_match_result('{
    "matchId":"c1000000-0000-4000-8000-000000000001",
    "game":"truth_or_dare","roomCode":"tod0000001",
    "startedAt":"2026-12-25T23:00:00Z","endedAt":"2026-12-25T23:10:00Z",
    "status":"finished","resultSummary":{"winnerId":"93000000-0000-4000-8000-000000000001","reason":"session_ended","ruleset":"round_robin"},
    "players":[
      {"userId":"93000000-0000-4000-8000-000000000001","seat":1,"colour":"red","placement":1,"won":true,"stats":{}},
      {"userId":"93000000-0000-4000-8000-000000000002","seat":2,"colour":"green","placement":2,"won":false,"stats":{}}
    ]
  }'::jsonb)
$$, '22023', null, 'competitive match result writer rejects non-competitive truth_or_dare');

-- 2. Authenticated host can sync a 10-player Truth or Dare live room
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', '93000000-0000-4000-8000-000000000001', true);

select lives_ok($$
  select public.sync_live_room('tod0000002', 'round_robin', 'friends', 'lobby', 1, 10, false, 'truth_or_dare')
$$, 'host can sync a 10-player Truth or Dare live room');

-- 3. Truth or Dare live room rejects >10 players
select throws_ok($$
  select public.sync_live_room('tod0000003', 'round_robin', 'friends', 'lobby', 1, 11, false, 'truth_or_dare')
$$, '22023', null, 'Truth or Dare live rooms cap max players at 10');

-- 4. Existing games remain supported in sync_live_room
select lives_ok($$
  select public.sync_live_room('ludo000018', 'classic', 'friends', 'lobby', 1, 4, true, 'ludo')
$$, 'existing Ludo live rooms remain supported');

-- 5. Host can send a Truth or Dare room invitation to accepted friend
select lives_ok($$
  select public.send_room_invitation('93000000-0000-4000-8000-000000000002', 'tod0000002', 'round_robin', 'truth_or_dare')
$$, 'host can send a Truth or Dare room invitation');

-- 6. Friend cannot overwrite host live room (RLS / ownership check)
select set_config('request.jwt.claim.sub', '93000000-0000-4000-8000-000000000002', true);
select throws_ok($$
  select public.sync_live_room('tod0000002', 'round_robin', 'friends', 'playing', 2, 10, false, 'truth_or_dare')
$$, '42501', null, 'non-host cannot overwrite another host Truth or Dare live room');

-- 7. Friend sees Truth or Dare room in live circle discovery
select is(
  (select game || ':' || ruleset || ':' || max_players::text from public.get_friends_live_rooms() where room_code = 'tod0000002'),
  'truth_or_dare:round_robin:10',
  'friend sees Truth or Dare live room in circle discovery'
);

-- 8. Direct insert into public.live_rooms remains denied under RLS
select throws_ok($$
  insert into public.live_rooms (room_code, host_user_id, game, ruleset, visibility, phase, player_count, max_players, allow_spectators, expires_at)
  values ('todbad0018', '93000000-0000-4000-8000-000000000002', 'truth_or_dare', 'round_robin', 'friends', 'lobby', 1, 4, false, now() + interval '1 hour')
$$, '42501', null, 'direct client insert into live_rooms remains blocked by RLS');

select * from finish();
rollback;
