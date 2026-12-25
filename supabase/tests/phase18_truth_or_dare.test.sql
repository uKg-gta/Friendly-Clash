begin;
select plan(8);

-- Create 3 test users (2 accepted friends + 1 stranger) for Truth or Dare live circle, invitation, and RLS checks
insert into auth.users (id, email) values
  ('74000000-0000-4000-8000-000000000001', 'tod1@example.com'),
  ('74000000-0000-4000-8000-000000000002', 'tod2@example.com'),
  ('74000000-0000-4000-8000-000000000003', 'tod3@example.com');

insert into public.profiles (id, username, display_name) values
  ('74000000-0000-4000-8000-000000000001', 'tod_one', 'Tod One'),
  ('74000000-0000-4000-8000-000000000002', 'tod_two', 'Tod Two'),
  ('74000000-0000-4000-8000-000000000003', 'tod_stranger', 'Tod Stranger');

insert into public.friendships (user_low, user_high, requested_by, status) values
  ('74000000-0000-4000-8000-000000000001', '74000000-0000-4000-8000-000000000002', '74000000-0000-4000-8000-000000000001', 'accepted');

-- 1. Competitive match result writer still rejects truth_or_dare (non-competitive social game)
set local role service_role;
select throws_ok($$
  select public.fc_record_match_result('{
    "matchId":"84000000-0000-4000-8000-000000000001",
    "game":"truth_or_dare","roomCode":"todrm00001",
    "startedAt":"2026-12-26T12:00:00Z","endedAt":"2026-12-26T12:15:00Z",
    "status":"finished","resultSummary":{"winnerId":"74000000-0000-4000-8000-000000000001"},
    "players":[
      {"userId":"74000000-0000-4000-8000-000000000001","seat":1,"colour":"red","placement":1,"won":true,"stats":{}},
      {"userId":"74000000-0000-4000-8000-000000000002","seat":2,"colour":"green","placement":2,"won":false,"stats":{}}
    ]
  }'::jsonb)
$$, '22023', null, 'competitive match result writer rejects truth_or_dare');

-- 2. Host can sync a Round Robin Truth or Dare live room up to 10 players
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', '74000000-0000-4000-8000-000000000001', true);

select lives_ok($$
  select public.sync_live_room('todrm00001', 'round_robin', 'friends', 'lobby', 2, 10, false, 'truth_or_dare')
$$, 'host can sync a 10-player Round Robin Truth or Dare live room');

-- 3. Truth or Dare live room rejects >10 players
select throws_ok($$
  select public.sync_live_room('todrm00002', 'round_robin', 'friends', 'lobby', 2, 11, false, 'truth_or_dare')
$$, '22023', null, 'Truth or Dare live rooms remain capped at 10 players');

-- 4. Truth or Dare live room rejects <2 max_players
select throws_ok($$
  select public.sync_live_room('todrm00003', 'round_robin', 'friends', 'lobby', 1, 1, false, 'truth_or_dare')
$$, '22023', null, 'Truth or Dare live rooms require at least 2 max_players');

-- 5. Host can send a Truth or Dare room invitation to an accepted friend
select lives_ok($$
  select public.send_room_invitation('74000000-0000-4000-8000-000000000002', 'todrm00001', 'round_robin', 'truth_or_dare')
$$, 'host can send a Truth or Dare room invitation to an accepted friend');

-- 6. Host cannot invite a non-friend stranger (RLS / friendship check intact)
select throws_ok($$
  select public.send_room_invitation('74000000-0000-4000-8000-000000000003', 'todrm00001', 'round_robin', 'truth_or_dare')
$$, '42501', null, 'host cannot invite a non-friend to a Truth or Dare room');

-- 7. Non-host cannot overwrite host's live room
select set_config('request.jwt.claim.sub', '74000000-0000-4000-8000-000000000002', true);
select throws_ok($$
  select public.sync_live_room('todrm00001', 'round_robin', 'friends', 'playing', 2, 10, false, 'truth_or_dare')
$$, '42501', null, 'non-host cannot update another host Truth or Dare live room');

-- 8. Accepted friend sees Truth or Dare room in live circle discovery
select is(
  (select game || ':' || ruleset || ':' || max_players::text from public.get_friends_live_rooms() where room_code = 'todrm00001'),
  'truth_or_dare:round_robin:10',
  'friend sees Truth or Dare room in live circle discovery'
);

select * from finish();
rollback;
