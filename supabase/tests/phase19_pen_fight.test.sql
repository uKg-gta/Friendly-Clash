begin;
select plan(7);

-- Create test users for Phase 19 (Pen Fight)
insert into auth.users (id, email) values
  ('94000000-0000-4000-8000-000000000001', 'phase19_one@example.com'),
  ('94000000-0000-4000-8000-000000000002', 'phase19_two@example.com'),
  ('94000000-0000-4000-8000-000000000003', 'phase19_three@example.com');

insert into public.profiles (id, username, display_name) values
  ('94000000-0000-4000-8000-000000000001', 'phase19_one', 'Phase 19 One'),
  ('94000000-0000-4000-8000-000000000002', 'phase19_two', 'Phase 19 Two'),
  ('94000000-0000-4000-8000-000000000003', 'phase19_three', 'Phase 19 Three');

insert into public.friendships (user_low, user_high, requested_by, status) values
  ('94000000-0000-4000-8000-000000000001', '94000000-0000-4000-8000-000000000002', '94000000-0000-4000-8000-000000000001', 'accepted');

-- 1. Service role can record a 2-player Pen Fight Best of 3 match result
set local role service_role;
select lives_ok($$
  select public.fc_record_match_result('{
    "matchId":"d1000000-0000-4000-8000-000000000001",
    "game":"pen_fight","roomCode":"penf000001",
    "startedAt":"2026-12-26T16:00:00Z","endedAt":"2026-12-26T16:05:00Z",
    "status":"finished","resultSummary":{"winnerId":"94000000-0000-4000-8000-000000000001","reason":"game_won","ruleset":"best_of_3"},
    "players":[
      {"userId":"94000000-0000-4000-8000-000000000001","seat":1,"colour":"red","placement":1,"won":true,"stats":{"flicks":6,"knockoffs":2,"selfFalls":0,"roundsWon":2}},
      {"userId":"94000000-0000-4000-8000-000000000002","seat":2,"colour":"green","placement":2,"won":false,"stats":{"flicks":5,"knockoffs":1,"selfFalls":1,"roundsWon":1}}
    ]
  }'::jsonb)
$$, 'records a 2-player Pen Fight Best of 3 match result');

-- 2. Service role can record a 3-player Pen Fight Best of 5 match result
select lives_ok($$
  select public.fc_record_match_result('{
    "matchId":"d1000000-0000-4000-8000-000000000002",
    "game":"pen_fight","roomCode":"penf000002",
    "startedAt":"2026-12-26T16:10:00Z","endedAt":"2026-12-26T16:18:00Z",
    "status":"finished","resultSummary":{"winnerId":"94000000-0000-4000-8000-000000000002","reason":"game_won","ruleset":"best_of_5"},
    "players":[
      {"userId":"94000000-0000-4000-8000-000000000001","seat":1,"colour":"red","placement":2,"won":false,"stats":{"flicks":8,"knockoffs":2,"selfFalls":1,"roundsWon":1}},
      {"userId":"94000000-0000-4000-8000-000000000002","seat":2,"colour":"green","placement":1,"won":true,"stats":{"flicks":9,"knockoffs":5,"selfFalls":0,"roundsWon":3}},
      {"userId":"94000000-0000-4000-8000-000000000003","seat":3,"colour":"yellow","placement":3,"won":false,"stats":{"flicks":7,"knockoffs":1,"selfFalls":2,"roundsWon":0}}
    ]
  }'::jsonb)
$$, 'records a 3-player Pen Fight Best of 5 match result');

-- 3. Rejects negative Pen Fight stats
select throws_ok($$
  select public.fc_record_match_result('{
    "matchId":"d1000000-0000-4000-8000-000000000003",
    "game":"pen_fight","roomCode":"penf000003",
    "startedAt":"2026-12-26T16:20:00Z","endedAt":"2026-12-26T16:24:00Z",
    "status":"finished","resultSummary":{"winnerId":"94000000-0000-4000-8000-000000000001","reason":"game_won","ruleset":"best_of_3"},
    "players":[
      {"userId":"94000000-0000-4000-8000-000000000001","seat":1,"colour":"red","placement":1,"won":true,"stats":{"flicks":-1,"knockoffs":2,"selfFalls":0,"roundsWon":2}},
      {"userId":"94000000-0000-4000-8000-000000000002","seat":2,"colour":"green","placement":2,"won":false,"stats":{"flicks":4,"knockoffs":0,"selfFalls":1,"roundsWon":0}}
    ]
  }'::jsonb)
$$, '22023', null, 'rejects negative Pen Fight stats');

-- 4. Authenticated host can sync a 4-player Pen Fight Best of 5 live room
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', '94000000-0000-4000-8000-000000000001', true);

select lives_ok($$
  select public.sync_live_room('penf000004', 'best_of_5', 'friends', 'lobby', 1, 4, true, 'pen_fight')
$$, 'host can sync a 4-player Pen Fight Best of 5 live room');

-- 5. Pen Fight live room rejects >4 players
select throws_ok($$
  select public.sync_live_room('penf000005', 'best_of_3', 'friends', 'lobby', 2, 5, true, 'pen_fight')
$$, '22023', null, 'Pen Fight live rooms remain capped at 4 players');

-- 6. Host can send a Pen Fight Best of 5 room invitation
select lives_ok($$
  select public.send_room_invitation('94000000-0000-4000-8000-000000000002', 'penf000004', 'best_of_5', 'pen_fight')
$$, 'host can send a Pen Fight Best of 5 room invitation');

-- 7. Friend sees Pen Fight Best of 5 room in live circle discovery
select set_config('request.jwt.claim.sub', '94000000-0000-4000-8000-000000000002', true);
select is(
  (select game || ':' || ruleset || ':' || max_players::text from public.get_friends_live_rooms() where room_code = 'penf000004'),
  'pen_fight:best_of_5:4',
  'friend sees Pen Fight Best of 5 room in live circle discovery'
);

select * from finish();
rollback;
