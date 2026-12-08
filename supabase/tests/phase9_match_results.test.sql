begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(25);

insert into auth.users (id, aud, role, email, raw_app_meta_data, raw_user_meta_data) values
('50000000-0000-4000-8000-000000000001','authenticated','authenticated','phase9-a@example.invalid','{"provider":"google","providers":["google"]}','{}'),
('50000000-0000-4000-8000-000000000002','authenticated','authenticated','phase9-b@example.invalid','{"provider":"google","providers":["google"]}','{}'),
('50000000-0000-4000-8000-000000000003','authenticated','authenticated','phase9-c@example.invalid','{"provider":"google","providers":["google"]}','{}');

insert into public.profiles (id, username, display_name) values
('50000000-0000-4000-8000-000000000001','phase9_user_a','Phase Nine User A'),
('50000000-0000-4000-8000-000000000002','phase9_user_b','Phase Nine User B'),
('50000000-0000-4000-8000-000000000003','phase9_user_c','Phase Nine User C');

set local role service_role;

select lives_ok($$
  select public.fc_record_match_result('{
    "matchId":"60000000-0000-4000-8000-000000000001",
    "game":"ludo","roomCode":"room000001",
    "startedAt":"2026-12-01T10:00:00Z","endedAt":"2026-12-01T10:05:00Z",
    "status":"finished","resultSummary":{"winnerId":"50000000-0000-4000-8000-000000000001","reason":"game_won"},
    "players":[
      {"userId":"50000000-0000-4000-8000-000000000001","seat":1,"colour":"red","placement":1,"won":true,"stats":{"rolls":12,"sixes":2,"captures":1}},
      {"userId":"50000000-0000-4000-8000-000000000002","seat":2,"colour":"green","placement":2,"won":false,"stats":{"rolls":10,"sixes":1,"captures":0}}
    ]
  }'::jsonb)
$$, 'server can record a valid finished match');

select lives_ok($$
  select public.fc_record_match_result('{
    "matchId":"60000000-0000-4000-8000-000000000001",
    "game":"ludo","roomCode":"room000001",
    "startedAt":"2026-12-01T10:00:00Z","endedAt":"2026-12-01T10:05:00Z",
    "status":"finished","resultSummary":{"winnerId":"50000000-0000-4000-8000-000000000001","reason":"game_won"},
    "players":[
      {"userId":"50000000-0000-4000-8000-000000000001","seat":1,"colour":"red","placement":1,"won":true,"stats":{"rolls":12,"sixes":2,"captures":1}},
      {"userId":"50000000-0000-4000-8000-000000000002","seat":2,"colour":"green","placement":2,"won":false,"stats":{"rolls":10,"sixes":1,"captures":0}}
    ]
  }'::jsonb)
$$, 'identical result retry is idempotent');

select is((select count(*)::integer from public.matches where id='60000000-0000-4000-8000-000000000001'),1,'duplicate retry does not create a second match');
select is((select count(*)::integer from public.match_players where match_id='60000000-0000-4000-8000-000000000001'),2,'duplicate retry does not duplicate participant rows');

select throws_ok($$
  select public.fc_record_match_result('{
    "matchId":"60000000-0000-4000-8000-000000000001",
    "game":"ludo","roomCode":"room000001",
    "startedAt":"2026-12-01T10:00:00Z","endedAt":"2026-12-01T10:05:00Z",
    "status":"finished","resultSummary":{"winnerId":"50000000-0000-4000-8000-000000000001","reason":"game_won"},
    "players":[
      {"userId":"50000000-0000-4000-8000-000000000001","seat":1,"colour":"red","placement":1,"won":true,"stats":{"rolls":13,"sixes":2,"captures":1}},
      {"userId":"50000000-0000-4000-8000-000000000002","seat":2,"colour":"green","placement":2,"won":false,"stats":{"rolls":10,"sixes":1,"captures":0}}
    ]
  }'::jsonb)
$$, '23505', null, 'a reused match identifier cannot be overwritten by a different result');

select throws_ok($$
  select public.fc_record_match_result('{
    "matchId":"60000000-0000-4000-8000-000000000009",
    "game":"ludo","roomCode":"room000009",
    "startedAt":"2026-12-01T10:00:00Z","endedAt":"2026-12-01T10:05:00Z",
    "status":"finished","resultSummary":{"winnerId":"50000000-0000-4000-8000-000000000003","reason":"forged"},
    "players":[
      {"userId":"50000000-0000-4000-8000-000000000001","seat":1,"colour":"red","placement":1,"won":true,"stats":{"rolls":1,"sixes":0,"captures":0}},
      {"userId":"50000000-0000-4000-8000-000000000002","seat":2,"colour":"green","placement":2,"won":false,"stats":{"rolls":1,"sixes":0,"captures":0}}
    ]
  }'::jsonb)
$$, '22023', null, 'winner must be one of the seated participants');

select lives_ok($$
  select public.fc_record_match_result('{
    "matchId":"60000000-0000-4000-8000-000000000002",
    "game":"ludo","roomCode":"room000002",
    "startedAt":"2026-12-02T10:00:00Z","endedAt":"2026-12-02T10:05:00Z",
    "status":"finished","resultSummary":{"winnerId":"50000000-0000-4000-8000-000000000002","reason":"game_won"},
    "players":[
      {"userId":"50000000-0000-4000-8000-000000000001","seat":1,"colour":"red","placement":2,"won":false,"stats":{"rolls":9,"sixes":1,"captures":0}},
      {"userId":"50000000-0000-4000-8000-000000000002","seat":2,"colour":"green","placement":1,"won":true,"stats":{"rolls":11,"sixes":2,"captures":1}}
    ]
  }'::jsonb)
$$, 'second finished match for streak calculation');

select lives_ok($$
  select public.fc_record_match_result('{
    "matchId":"60000000-0000-4000-8000-000000000003",
    "game":"ludo","roomCode":"room000003",
    "startedAt":"2026-12-03T10:00:00Z","endedAt":"2026-12-03T10:05:00Z",
    "status":"finished","resultSummary":{"winnerId":"50000000-0000-4000-8000-000000000001","reason":"game_won"},
    "players":[
      {"userId":"50000000-0000-4000-8000-000000000001","seat":1,"colour":"red","placement":1,"won":true,"stats":{"rolls":14,"sixes":3,"captures":2}},
      {"userId":"50000000-0000-4000-8000-000000000003","seat":2,"colour":"green","placement":2,"won":false,"stats":{"rolls":8,"sixes":1,"captures":0}}
    ]
  }'::jsonb)
$$, 'later win is recorded');

select lives_ok($$
  select public.fc_record_match_result('{
    "matchId":"60000000-0000-4000-8000-000000000004",
    "game":"ludo","roomCode":"room000004",
    "startedAt":"2026-12-04T10:00:00Z","endedAt":"2026-12-04T10:05:00Z",
    "status":"abandoned","resultSummary":{"winnerId":null,"reason":"all_players_expired"},
    "players":[
      {"userId":"50000000-0000-4000-8000-000000000001","seat":1,"colour":"red","placement":null,"won":false,"stats":{"rolls":6,"sixes":1,"captures":0}},
      {"userId":"50000000-0000-4000-8000-000000000003","seat":2,"colour":"green","placement":null,"won":false,"stats":{"rolls":5,"sixes":0,"captures":0}}
    ]
  }'::jsonb)
$$, 'abandoned match is stored without a winner');

select lives_ok($$
  select public.fc_record_match_result('{
    "matchId":"60000000-0000-4000-8000-000000000005",
    "game":"ludo","roomCode":"room000005",
    "startedAt":null,"endedAt":"2026-12-05T10:05:00Z",
    "status":"abandoned","resultSummary":{"winnerId":null,"reason":"legacy_live_match"},
    "players":[
      {"userId":"50000000-0000-4000-8000-000000000001","seat":1,"colour":"red","placement":null,"won":false,"stats":{"rolls":4,"sixes":1,"captures":0}},
      {"userId":"50000000-0000-4000-8000-000000000003","seat":2,"colour":"green","placement":null,"won":false,"stats":{"rolls":3,"sixes":0,"captures":0}}
    ]
  }'::jsonb)
$$, 'legacy started match can be recorded without an invented start timestamp');

reset role;
insert into public.friendships (user_low,user_high,requested_by,status) values
('50000000-0000-4000-8000-000000000001','50000000-0000-4000-8000-000000000002','50000000-0000-4000-8000-000000000001','accepted'),
('50000000-0000-4000-8000-000000000001','50000000-0000-4000-8000-000000000003','50000000-0000-4000-8000-000000000001','accepted');
insert into public.user_blocks (blocker_id,blocked_id) values
('50000000-0000-4000-8000-000000000002','50000000-0000-4000-8000-000000000001');

set local role authenticated;
select set_config('request.jwt.claim.sub','50000000-0000-4000-8000-000000000001',true);

select is((select played from public.get_my_match_stats()),5::bigint,'played includes legacy started matches with unknown start timestamps');
select is((select won from public.get_my_match_stats()),2::bigint,'won counts only authoritative finished wins');
select is((select win_rate from public.get_my_match_stats()),66.67::numeric,'win rate uses finished matches only');
select is((select current_streak from public.get_my_match_stats()),1,'current streak uses newest finished results and ignores abandoned matches');
select is((select best_streak from public.get_my_match_stats()),1,'best streak is computed from finished results');
select is((select count(*)::integer from public.get_my_match_history(10,null,null)),5,'history includes legacy matches with unknown start timestamps');
select is((select count(*)::integer from public.get_friends_leaderboard(10) where user_id='50000000-0000-4000-8000-000000000002'),0,'leaderboard excludes a blocked accepted friend');
select is((select count(*)::integer from public.get_friends_leaderboard(10) where user_id='50000000-0000-4000-8000-000000000003'),1,'leaderboard includes an accepted unblocked friend');

select throws_ok($$insert into public.matches (id,game,room_code,started_at,ended_at,status,result_summary,idempotency_hash) values ('60000000-0000-4000-8000-000000000010','ludo','room000010',now(),now(),'finished','{}','00000000000000000000000000000000')$$,'42501',null,'authenticated clients cannot insert matches');
select throws_ok($$update public.matches set status='abandoned' where id='60000000-0000-4000-8000-000000000001'$$,'42501',null,'authenticated clients cannot update matches');
select throws_ok($$delete from public.matches where id='60000000-0000-4000-8000-000000000001'$$,'42501',null,'authenticated clients cannot delete matches');
select throws_ok($$insert into public.match_players (match_id,user_id,seat,colour,won) values ('60000000-0000-4000-8000-000000000001','50000000-0000-4000-8000-000000000003',3,'yellow',false)$$,'42501',null,'authenticated clients cannot insert participant rows');
select throws_ok($$select public.fc_record_match_result('{}'::jsonb)$$,'42501',null,'authenticated clients cannot invoke the privileged result writer');
select is((select count(*)::integer from public.matches where id='60000000-0000-4000-8000-000000000001'),1,'participant can read their own match');

select set_config('request.jwt.claim.sub','50000000-0000-4000-8000-000000000003',true);
select is((select count(*)::integer from public.matches where id='60000000-0000-4000-8000-000000000001'),0,'non-participant cannot read another match');
select * from finish();
rollback;
