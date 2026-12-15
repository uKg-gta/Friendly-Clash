begin;
select plan(8);

-- Create 4 test users for 2P and 4P Carrom matches + friends circle checks
insert into auth.users (id, email) values
  ('71000000-0000-4000-8000-000000000001', 'carrom1@example.com'),
  ('71000000-0000-4000-8000-000000000002', 'carrom2@example.com'),
  ('71000000-0000-4000-8000-000000000003', 'carrom3@example.com'),
  ('71000000-0000-4000-8000-000000000004', 'carrom4@example.com');

insert into public.profiles (id, username, display_name) values
  ('71000000-0000-4000-8000-000000000001', 'carrom_one', 'Carrom One'),
  ('71000000-0000-4000-8000-000000000002', 'carrom_two', 'Carrom Two'),
  ('71000000-0000-4000-8000-000000000003', 'carrom_three', 'Carrom Three'),
  ('71000000-0000-4000-8000-000000000004', 'carrom_four', 'Carrom Four');

insert into public.friendships (user_low, user_high, requested_by, status) values
  ('71000000-0000-4000-8000-000000000001', '71000000-0000-4000-8000-000000000002', '71000000-0000-4000-8000-000000000001', 'accepted');

-- 1. Service role can record a 2-player Classic Carrom match
set local role service_role;
select lives_ok($$
  select public.fc_record_match_result('{
    "matchId":"81000000-0000-4000-8000-000000000001",
    "game":"carrom","roomCode":"carrom0001",
    "startedAt":"2026-12-15T12:00:00Z","endedAt":"2026-12-15T12:14:00Z",
    "status":"finished","resultSummary":{"winnerId":"71000000-0000-4000-8000-000000000001","reason":"game_won","ruleset":"classic"},
    "players":[
      {"userId":"71000000-0000-4000-8000-000000000001","seat":1,"colour":"red","placement":1,"won":true,"stats":{"shotsTaken":14,"coinsPocketed":9,"queenCovered":1,"fouls":0,"pointsScored":12}},
      {"userId":"71000000-0000-4000-8000-000000000002","seat":2,"colour":"green","placement":2,"won":false,"stats":{"shotsTaken":13,"coinsPocketed":6,"queenCovered":0,"fouls":1,"pointsScored":6}}
    ]
  }'::jsonb)
$$, 'records a 2-player Classic Carrom match result');

-- 2. Service role can record a 4-player (2v2 team) Freestyle Carrom match where both winning teammates have placement 1
select lives_ok($$
  select public.fc_record_match_result('{
    "matchId":"81000000-0000-4000-8000-000000000002",
    "game":"carrom","roomCode":"carrom0002",
    "startedAt":"2026-12-15T12:20:00Z","endedAt":"2026-12-15T12:35:00Z",
    "status":"finished","resultSummary":{"winnerId":"71000000-0000-4000-8000-000000000001","reason":"game_won","ruleset":"freestyle"},
    "players":[
      {"userId":"71000000-0000-4000-8000-000000000001","seat":1,"colour":"red","placement":1,"won":true,"stats":{"shotsTaken":9,"coinsPocketed":6,"queenCovered":1,"fouls":0,"pointsScored":17}},
      {"userId":"71000000-0000-4000-8000-000000000002","seat":2,"colour":"green","placement":2,"won":false,"stats":{"shotsTaken":8,"coinsPocketed":4,"queenCovered":0,"fouls":0,"pointsScored":8}},
      {"userId":"71000000-0000-4000-8000-000000000003","seat":3,"colour":"yellow","placement":1,"won":true,"stats":{"shotsTaken":8,"coinsPocketed":5,"queenCovered":0,"fouls":0,"pointsScored":12}},
      {"userId":"71000000-0000-4000-8000-000000000004","seat":4,"colour":"blue","placement":2,"won":false,"stats":{"shotsTaken":7,"coinsPocketed":3,"queenCovered":0,"fouls":1,"pointsScored":6}}
    ]
  }'::jsonb)
$$, 'records a 4-player 2v2 Freestyle Carrom match result');

-- 3. Rejects invalid 3-player Carrom match
select throws_ok($$
  select public.fc_record_match_result('{
    "matchId":"81000000-0000-4000-8000-000000000003",
    "game":"carrom","roomCode":"carrom0003",
    "startedAt":"2026-12-15T12:40:00Z","endedAt":"2026-12-15T12:45:00Z",
    "status":"finished","resultSummary":{"winnerId":"71000000-0000-4000-8000-000000000001","reason":"game_won","ruleset":"classic"},
    "players":[
      {"userId":"71000000-0000-4000-8000-000000000001","seat":1,"colour":"red","placement":1,"won":true,"stats":{"shotsTaken":5,"coinsPocketed":3,"queenCovered":0,"fouls":0,"pointsScored":3}},
      {"userId":"71000000-0000-4000-8000-000000000002","seat":2,"colour":"green","placement":2,"won":false,"stats":{"shotsTaken":5,"coinsPocketed":2,"queenCovered":0,"fouls":0,"pointsScored":2}},
      {"userId":"71000000-0000-4000-8000-000000000003","seat":3,"colour":"yellow","placement":3,"won":false,"stats":{"shotsTaken":4,"coinsPocketed":1,"queenCovered":0,"fouls":0,"pointsScored":1}}
    ]
  }'::jsonb)
$$, '22023', null, 'rejects 3-player Carrom match results');

-- 4. Authenticated winner sees Carrom match in match history
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', '71000000-0000-4000-8000-000000000001', true);

select is(
  (select game from public.get_my_match_history(5, null, null) limit 1),
  'carrom',
  'winner match history includes recorded Carrom match'
);

-- 5. Host can sync a Freestyle Carrom live circle room
select lives_ok($$
  select public.sync_live_room('carrom0004', 'freestyle', 'friends', 'lobby', 2, 4, true, 'carrom')
$$, 'host can sync a Freestyle Carrom live room');

-- 6. Carrom live room rejects >4 players
select throws_ok($$
  select public.sync_live_room('carrom0005', 'classic', 'friends', 'lobby', 2, 6, true, 'carrom')
$$, '22023', null, 'Carrom live rooms remain capped at 4 players');

-- 7. Host can send a Freestyle Carrom room invitation
select lives_ok($$
  select public.send_room_invitation('71000000-0000-4000-8000-000000000002', 'carrom0004', 'freestyle', 'carrom')
$$, 'host can send a Freestyle Carrom room invitation');

-- 8. Friend sees Carrom game and freestyle ruleset in live circle discovery
select set_config('request.jwt.claim.sub', '71000000-0000-4000-8000-000000000002', true);
select is(
  (select game || ':' || ruleset || ':' || max_players::text from public.get_friends_live_rooms() where room_code = 'carrom0004'),
  'carrom:freestyle:4',
  'friend sees Freestyle Carrom room in live circle discovery'
);

select * from finish();
rollback;
