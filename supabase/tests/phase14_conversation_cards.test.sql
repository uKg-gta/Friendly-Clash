begin;
select plan(6);

-- Create 2 test users for Conversation Cards live circle & room invitation checks
insert into auth.users (id, email) values
  ('72000000-0000-4000-8000-000000000001', 'convo1@example.com'),
  ('72000000-0000-4000-8000-000000000002', 'convo2@example.com');

insert into public.profiles (id, username, display_name) values
  ('72000000-0000-4000-8000-000000000001', 'convo_one', 'Convo One'),
  ('72000000-0000-4000-8000-000000000002', 'convo_two', 'Convo Two');

insert into public.friendships (user_low, user_high, requested_by, status) values
  ('72000000-0000-4000-8000-000000000001', '72000000-0000-4000-8000-000000000002', '72000000-0000-4000-8000-000000000001', 'accepted');

-- 1. Competitive match result writer still rejects conversation_cards (non-competitive social game)
set local role service_role;
select throws_ok($$
  select public.fc_record_match_result('{
    "matchId":"82000000-0000-4000-8000-000000000001",
    "game":"conversation_cards","roomCode":"convo00001",
    "startedAt":"2026-12-24T12:00:00Z","endedAt":"2026-12-24T12:15:00Z",
    "status":"finished","resultSummary":{"winnerId":"72000000-0000-4000-8000-000000000001"},
    "players":[
      {"userId":"72000000-0000-4000-8000-000000000001","seat":1,"colour":"red","placement":1,"won":true,"stats":{}},
      {"userId":"72000000-0000-4000-8000-000000000002","seat":2,"colour":"green","placement":2,"won":false,"stats":{}}
    ]
  }'::jsonb)
$$, '22023', null, 'competitive match result writer rejects conversation_cards');

-- 2. Host can sync a Group Discussion Conversation Cards live room up to 10 players
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', '72000000-0000-4000-8000-000000000001', true);

select lives_ok($$
  select public.sync_live_room('convo00001', 'group_discussion', 'friends', 'lobby', 2, 10, false, 'conversation_cards')
$$, 'host can sync a 10-player Group Discussion Conversation Cards live room');

-- 3. Host can sync a Round Robin Conversation Cards live room
select lives_ok($$
  select public.sync_live_room('convo00002', 'round_robin', 'friends', 'playing', 4, 8, false, 'conversation_cards')
$$, 'host can sync a Round Robin Conversation Cards live room');

-- 4. Conversation Cards live room rejects >10 players
select throws_ok($$
  select public.sync_live_room('convo00003', 'group_discussion', 'friends', 'lobby', 2, 12, false, 'conversation_cards')
$$, '22023', null, 'Conversation Cards live rooms remain capped at 10 players');

-- 5. Host can send a Conversation Cards room invitation
select lives_ok($$
  select public.send_room_invitation('72000000-0000-4000-8000-000000000002', 'convo00001', 'round_robin', 'conversation_cards')
$$, 'host can send a Round Robin Conversation Cards room invitation');

-- 6. Friend sees Conversation Cards game and ruleset in live circle discovery
select set_config('request.jwt.claim.sub', '72000000-0000-4000-8000-000000000002', true);
select is(
  (select game || ':' || ruleset || ':' || max_players::text from public.get_friends_live_rooms() where room_code = 'convo00001'),
  'conversation_cards:group_discussion:10',
  'friend sees Conversation Cards room in live circle discovery'
);

select * from finish();
rollback;
