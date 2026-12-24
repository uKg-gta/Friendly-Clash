begin;
select plan(7);

-- Create test users for Scribble competitive results + live circle rooms + invitations
insert into auth.users (id, email) values
  ('91000000-0000-4000-8000-000000000001', 'scribble1@example.com'),
  ('91000000-0000-4000-8000-000000000002', 'scribble2@example.com'),
  ('91000000-0000-4000-8000-000000000003', 'scribble3@example.com');

insert into public.profiles (id, username, display_name) values
  ('91000000-0000-4000-8000-000000000001', 'scribble_one', 'Scribble One'),
  ('91000000-0000-4000-8000-000000000002', 'scribble_two', 'Scribble Two'),
  ('91000000-0000-4000-8000-000000000003', 'scribble_three', 'Scribble Three');

insert into public.friendships (user_low, user_high, requested_by, status) values
  ('91000000-0000-4000-8000-000000000001', '91000000-0000-4000-8000-000000000002', '91000000-0000-4000-8000-000000000001', 'accepted');

-- 1. Service role can record a 3-player Indian Mix Scribble match result
set local role service_role;
select lives_ok($$
  select public.fc_record_match_result('{
    "matchId":"a1000000-0000-4000-8000-000000000001",
    "game":"scribble","roomCode":"scrib00001",
    "startedAt":"2026-12-24T19:00:00Z","endedAt":"2026-12-24T19:12:00Z",
    "status":"finished","resultSummary":{"winnerId":"91000000-0000-4000-8000-000000000001","reason":"match_finished","ruleset":"indian_mix"},
    "players":[
      {"userId":"91000000-0000-4000-8000-000000000001","seat":1,"colour":"red","placement":1,"won":true,"stats":{"pointsScored":640,"correctGuesses":3,"wordsDrawn":2,"fastGuesses":2}},
      {"userId":"91000000-0000-4000-8000-000000000002","seat":2,"colour":"green","placement":2,"won":false,"stats":{"pointsScored":420,"correctGuesses":2,"wordsDrawn":2,"fastGuesses":1}},
      {"userId":"91000000-0000-4000-8000-000000000003","seat":3,"colour":"yellow","placement":3,"won":false,"stats":{"pointsScored":210,"correctGuesses":1,"wordsDrawn":2,"fastGuesses":0}}
    ]
  }'::jsonb)
$$, 'records a 3-player Indian Mix Scribble match result');

-- 2. Rejects invalid Scribble stats (negative pointsScored)
select throws_ok($$
  select public.fc_record_match_result('{
    "matchId":"a1000000-0000-4000-8000-000000000002",
    "game":"scribble","roomCode":"scrib00002",
    "startedAt":"2026-12-24T19:15:00Z","endedAt":"2026-12-24T19:20:00Z",
    "status":"finished","resultSummary":{"winnerId":"91000000-0000-4000-8000-000000000001","reason":"match_finished","ruleset":"classic"},
    "players":[
      {"userId":"91000000-0000-4000-8000-000000000001","seat":1,"colour":"red","placement":1,"won":true,"stats":{"pointsScored":-10,"correctGuesses":1,"wordsDrawn":1,"fastGuesses":0}},
      {"userId":"91000000-0000-4000-8000-000000000002","seat":2,"colour":"green","placement":2,"won":false,"stats":{"pointsScored":0,"correctGuesses":0,"wordsDrawn":1,"fastGuesses":0}}
    ]
  }'::jsonb)
$$, '22023', null, 'rejects negative Scribble stats');

-- 3. Authenticated winner sees Scribble match in match history
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', '91000000-0000-4000-8000-000000000001', true);

select is(
  (select game from public.get_my_match_history(5, null, null) limit 1),
  'scribble',
  'winner match history includes recorded Scribble match'
);

-- 4. Host can sync an Indian Mix Scribble live circle room up to 10 players
select lives_ok($$
  select public.sync_live_room('scrib00003', 'indian_mix', 'friends', 'lobby', 3, 10, true, 'scribble')
$$, 'host can sync a 10-player Indian Mix Scribble live room');

-- 5. Scribble live room rejects >10 players
select throws_ok($$
  select public.sync_live_room('scrib00004', 'classic', 'friends', 'lobby', 2, 11, true, 'scribble')
$$, '22023', null, 'Scribble live rooms remain capped at 10 players');

-- 6. Host can send an Indian Mix Scribble room invitation
select lives_ok($$
  select public.send_room_invitation('91000000-0000-4000-8000-000000000002', 'scrib00003', 'indian_mix', 'scribble')
$$, 'host can send an Indian Mix Scribble room invitation');

-- 7. Friend sees Scribble game and indian_mix ruleset in live circle discovery
select set_config('request.jwt.claim.sub', '91000000-0000-4000-8000-000000000002', true);
select is(
  (select game || ':' || ruleset || ':' || max_players::text from public.get_friends_live_rooms() where room_code = 'scrib00003'),
  'scribble:indian_mix:10',
  'friend sees Indian Mix Scribble room in live circle discovery'
);

select * from finish();
rollback;
