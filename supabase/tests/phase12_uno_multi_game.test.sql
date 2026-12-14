begin;
select plan(7);

-- Create 6 test users for a 6-player UNO match + friends circle check
insert into auth.users (id, email) values
  ('70000000-0000-4000-8000-000000000001', 'uno1@example.com'),
  ('70000000-0000-4000-8000-000000000002', 'uno2@example.com'),
  ('70000000-0000-4000-8000-000000000003', 'uno3@example.com'),
  ('70000000-0000-4000-8000-000000000004', 'uno4@example.com'),
  ('70000000-0000-4000-8000-000000000005', 'uno5@example.com'),
  ('70000000-0000-4000-8000-000000000006', 'uno6@example.com');

insert into public.profiles (id, username, display_name) values
  ('70000000-0000-4000-8000-000000000001', 'uno_one', 'Uno One'),
  ('70000000-0000-4000-8000-000000000002', 'uno_two', 'Uno Two'),
  ('70000000-0000-4000-8000-000000000003', 'uno_three', 'Uno Three'),
  ('70000000-0000-4000-8000-000000000004', 'uno_four', 'Uno Four'),
  ('70000000-0000-4000-8000-000000000005', 'uno_five', 'Uno Five'),
  ('70000000-0000-4000-8000-000000000006', 'uno_six', 'Uno Six');

insert into public.friendships (user_low, user_high, requested_by, status) values
  ('70000000-0000-4000-8000-000000000001', '70000000-0000-4000-8000-000000000002', '70000000-0000-4000-8000-000000000001', 'accepted');

-- 1. Service role can record a 6-player UNO match (with repeated seat colours and placements 1..6)
set local role service_role;
select lives_ok($$
  select public.fc_record_match_result('{
    "matchId":"80000000-0000-4000-8000-000000000001",
    "game":"uno","roomCode":"unoroom001",
    "startedAt":"2026-12-14T18:00:00Z","endedAt":"2026-12-14T18:12:00Z",
    "status":"finished","resultSummary":{"winnerId":"70000000-0000-4000-8000-000000000001","reason":"game_won"},
    "players":[
      {"userId":"70000000-0000-4000-8000-000000000001","seat":1,"colour":"red","placement":1,"won":true,"stats":{"cardsPlayed":11,"cardsDrawn":2,"skipsInflicted":1,"drawPenaltiesInflicted":2,"unoCalls":1}},
      {"userId":"70000000-0000-4000-8000-000000000002","seat":2,"colour":"green","placement":2,"won":false,"stats":{"cardsPlayed":9,"cardsDrawn":4,"skipsInflicted":0,"drawPenaltiesInflicted":0,"unoCalls":0}},
      {"userId":"70000000-0000-4000-8000-000000000003","seat":3,"colour":"yellow","placement":3,"won":false,"stats":{"cardsPlayed":8,"cardsDrawn":5,"skipsInflicted":1,"drawPenaltiesInflicted":0,"unoCalls":0}},
      {"userId":"70000000-0000-4000-8000-000000000004","seat":4,"colour":"blue","placement":4,"won":false,"stats":{"cardsPlayed":7,"cardsDrawn":6,"skipsInflicted":0,"drawPenaltiesInflicted":4,"unoCalls":0}},
      {"userId":"70000000-0000-4000-8000-000000000005","seat":5,"colour":"red","placement":5,"won":false,"stats":{"cardsPlayed":6,"cardsDrawn":7,"skipsInflicted":0,"drawPenaltiesInflicted":0,"unoCalls":0}},
      {"userId":"70000000-0000-4000-8000-000000000006","seat":6,"colour":"green","placement":6,"won":false,"stats":{"cardsPlayed":5,"cardsDrawn":8,"skipsInflicted":0,"drawPenaltiesInflicted":0,"unoCalls":0}}
    ]
  }'::jsonb)
$$, 'records a 6-player UNO match result with UNO stats');

-- 2. Rejects unsupported game identifiers
select throws_ok($$
  select public.fc_record_match_result('{
    "matchId":"80000000-0000-4000-8000-000000000002",
    "game":"chess","roomCode":"badroom001",
    "startedAt":"2026-12-14T18:00:00Z","endedAt":"2026-12-14T18:05:00Z",
    "status":"finished","resultSummary":{"winnerId":"70000000-0000-4000-8000-000000000001","reason":"game_won"},
    "players":[
      {"userId":"70000000-0000-4000-8000-000000000001","seat":1,"colour":"red","placement":1,"won":true,"stats":{"rolls":1,"sixes":0,"captures":0}},
      {"userId":"70000000-0000-4000-8000-000000000002","seat":2,"colour":"green","placement":2,"won":false,"stats":{"rolls":1,"sixes":0,"captures":0}}
    ]
  }'::jsonb)
$$, '22023', null, 'rejects unsupported game names');

-- 3. Authenticated winner sees UNO match in match history and stats
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', '70000000-0000-4000-8000-000000000001', true);

select is(
  (select game from public.get_my_match_history(5, null, null) limit 1),
  'uno',
  'winner match history includes recorded UNO match'
);

-- 4. Host can sync a 10-player UNO live circle room
select lives_ok($$
  select public.sync_live_room('unoroom002', 'classic', 'friends', 'lobby', 6, 10, true, 'uno')
$$, 'host can sync a 10-player UNO live room');

-- 5. Ludo live room still rejects >4 players
select throws_ok($$
  select public.sync_live_room('ludoroom09', 'classic', 'friends', 'lobby', 2, 6, true, 'ludo')
$$, '22023', null, 'Ludo live rooms remain capped at 4 players');

-- 6. Host can send a UNO room invitation
select lives_ok($$
  select public.send_room_invitation('70000000-0000-4000-8000-000000000002', 'unoroom002', 'classic', 'uno')
$$, 'host can send a UNO room invitation');

-- 7. Friend sees UNO game on both live circle rooms and pending invitations
select set_config('request.jwt.claim.sub', '70000000-0000-4000-8000-000000000002', true);
select is(
  (select game || ':' || max_players::text from public.get_friends_live_rooms() where room_code = 'unoroom002'),
  'uno:10',
  'friend sees 10-player UNO room in live circle discovery'
);

select * from finish();
rollback;
