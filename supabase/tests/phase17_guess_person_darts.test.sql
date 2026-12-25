begin;
select plan(9);

-- Create test users for Phase 17 (Guess the Person & Darts)
insert into auth.users (id, email) values
  ('92000000-0000-4000-8000-000000000001', 'phase17_one@example.com'),
  ('92000000-0000-4000-8000-000000000002', 'phase17_two@example.com');

insert into public.profiles (id, username, display_name) values
  ('92000000-0000-4000-8000-000000000001', 'phase17_one', 'Phase 17 One'),
  ('92000000-0000-4000-8000-000000000002', 'phase17_two', 'Phase 17 Two');

insert into public.friendships (user_low, user_high, requested_by, status) values
  ('92000000-0000-4000-8000-000000000001', '92000000-0000-4000-8000-000000000002', '92000000-0000-4000-8000-000000000001', 'accepted');

-- 1. Service role can record a 2-player Guess the Person match result
set local role service_role;
select lives_ok($$
  select public.fc_record_match_result('{
    "matchId":"b1000000-0000-4000-8000-000000000001",
    "game":"guess_the_person","roomCode":"gtp0000001",
    "startedAt":"2026-12-25T14:00:00Z","endedAt":"2026-12-25T14:06:00Z",
    "status":"finished","resultSummary":{"winnerId":"92000000-0000-4000-8000-000000000001","reason":"correct_guess","ruleset":"classic"},
    "players":[
      {"userId":"92000000-0000-4000-8000-000000000001","seat":1,"colour":"red","placement":1,"won":true,"stats":{"questionsAsked":4,"questionsAnswered":3,"charactersFlipped":14,"correctGuess":1}},
      {"userId":"92000000-0000-4000-8000-000000000002","seat":2,"colour":"green","placement":2,"won":false,"stats":{"questionsAsked":3,"questionsAnswered":4,"charactersFlipped":11,"correctGuess":0}}
    ]
  }'::jsonb)
$$, 'records a 2-player Guess the Person match result');

-- 2. Service role can record a 2-player Darts 301 match result
select lives_ok($$
  select public.fc_record_match_result('{
    "matchId":"b1000000-0000-4000-8000-000000000002",
    "game":"darts","roomCode":"darts00001",
    "startedAt":"2026-12-25T14:10:00Z","endedAt":"2026-12-25T14:18:00Z",
    "status":"finished","resultSummary":{"winnerId":"92000000-0000-4000-8000-000000000002","reason":"game_finished","ruleset":"301"},
    "players":[
      {"userId":"92000000-0000-4000-8000-000000000001","seat":1,"colour":"red","placement":2,"won":false,"stats":{"dartsThrown":12,"totalPoints":240,"bullseyes":1,"triples":2,"doubles":1,"busts":1,"highestTurn":95}},
      {"userId":"92000000-0000-4000-8000-000000000002","seat":2,"colour":"green","placement":1,"won":true,"stats":{"dartsThrown":12,"totalPoints":301,"bullseyes":2,"triples":3,"doubles":2,"busts":0,"highestTurn":120}}
    ]
  }'::jsonb)
$$, 'records a 2-player Darts 301 match result');

-- 3. Service role can record a tied Darts High Score match result (winnerId: null)
select lives_ok($$
  select public.fc_record_match_result('{
    "matchId":"b1000000-0000-4000-8000-000000000003",
    "game":"darts","roomCode":"darts00002",
    "startedAt":"2026-12-25T14:20:00Z","endedAt":"2026-12-25T14:25:00Z",
    "status":"finished","resultSummary":{"winnerId":null,"reason":"game_finished","ruleset":"high_score","isTie":true},
    "players":[
      {"userId":"92000000-0000-4000-8000-000000000001","seat":1,"colour":"red","placement":1,"won":false,"stats":{"dartsThrown":9,"totalPoints":180,"bullseyes":0,"triples":1,"doubles":1,"busts":0,"highestTurn":70}},
      {"userId":"92000000-0000-4000-8000-000000000002","seat":2,"colour":"green","placement":1,"won":false,"stats":{"dartsThrown":9,"totalPoints":180,"bullseyes":1,"triples":0,"doubles":2,"busts":0,"highestTurn":75}}
    ]
  }'::jsonb)
$$, 'records a tied Darts High Score match result');

-- 4. Rejects negative Darts stats
select throws_ok($$
  select public.fc_record_match_result('{
    "matchId":"b1000000-0000-4000-8000-000000000004",
    "game":"darts","roomCode":"darts00003",
    "startedAt":"2026-12-25T14:30:00Z","endedAt":"2026-12-25T14:35:00Z",
    "status":"finished","resultSummary":{"winnerId":"92000000-0000-4000-8000-000000000001","reason":"game_finished","ruleset":"501"},
    "players":[
      {"userId":"92000000-0000-4000-8000-000000000001","seat":1,"colour":"red","placement":1,"won":true,"stats":{"dartsThrown":-1,"totalPoints":501,"bullseyes":0,"triples":0,"doubles":0,"busts":0,"highestTurn":0}},
      {"userId":"92000000-0000-4000-8000-000000000002","seat":2,"colour":"green","placement":2,"won":false,"stats":{"dartsThrown":9,"totalPoints":120,"bullseyes":0,"triples":0,"doubles":0,"busts":0,"highestTurn":40}}
    ]
  }'::jsonb)
$$, '22023', null, 'rejects negative Darts stats');

-- 5. Authenticated host can sync a 2-player Guess the Person live room
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', '92000000-0000-4000-8000-000000000001', true);

select lives_ok($$
  select public.sync_live_room('gtp0000002', 'classic', 'friends', 'lobby', 1, 2, true, 'guess_the_person')
$$, 'host can sync a 2-player Guess the Person live room');

-- 6. Guess the Person live room rejects >2 players
select throws_ok($$
  select public.sync_live_room('gtp0000003', 'classic', 'friends', 'lobby', 2, 3, true, 'guess_the_person')
$$, '22023', null, 'Guess the Person live rooms remain capped at 2 players');

-- 7. Host can sync a 2-player Darts 501 live room
select lives_ok($$
  select public.sync_live_room('darts00004', '501', 'friends', 'lobby', 1, 2, true, 'darts')
$$, 'host can sync a 2-player Darts 501 live room');

-- 8. Host can send a Darts High Score room invitation
select lives_ok($$
  select public.send_room_invitation('92000000-0000-4000-8000-000000000002', 'darts00004', 'high_score', 'darts')
$$, 'host can send a Darts High Score room invitation');

-- 9. Friend sees Darts 501 room in live circle discovery
select set_config('request.jwt.claim.sub', '92000000-0000-4000-8000-000000000002', true);
select is(
  (select game || ':' || ruleset || ':' || max_players::text from public.get_friends_live_rooms() where room_code = 'darts00004'),
  'darts:501:2',
  'friend sees Darts 501 room in live circle discovery'
);

select * from finish();
rollback;
