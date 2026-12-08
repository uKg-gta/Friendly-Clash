begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(23);

insert into auth.users (id,aud,role,email,raw_app_meta_data,raw_user_meta_data) values
('30000000-0000-4000-8000-000000000001','authenticated','authenticated','phase5-a@example.invalid','{"provider":"google","providers":["google"]}','{}'),
('30000000-0000-4000-8000-000000000002','authenticated','authenticated','phase5-b@example.invalid','{"provider":"google","providers":["google"]}','{}'),
('30000000-0000-4000-8000-000000000003','authenticated','authenticated','phase5-c@example.invalid','{"provider":"google","providers":["google"]}','{}');

insert into public.profiles (id,username,display_name) values
('30000000-0000-4000-8000-000000000001','phase5_user_a','Phase Five User A'),
('30000000-0000-4000-8000-000000000002','phase5_user_b','Phase Five User B'),
('30000000-0000-4000-8000-000000000003','phase5_user_c','Phase Five User C');

select set_config('test.friend_code_b',(select friend_code from public.profiles where id='30000000-0000-4000-8000-000000000002'),true);
set local role authenticated;
select set_config('request.jwt.claim.sub','30000000-0000-4000-8000-000000000001',true);
select is(length(public.get_my_friend_code())::integer,16,'signed-in user can retrieve their own share code');
select throws_ok($$update public.profiles set friend_code = repeat('f',16) where id = auth.uid()$$,'42501',null,'users cannot change their generated friend code');
select throws_ok($$insert into public.profiles (id,username,display_name,friend_code) values (auth.uid(),'phase5_forged','Forged Friend Code','ffffffffffffffff')$$,'42501',null,'users cannot choose a friend code during profile insert');
select is((select count(*)::integer from public.search_friend_profiles('phase5_user_b')),1,'search finds a player by exact username');
select is((select count(*)::integer from public.search_friend_profiles(current_setting('test.friend_code_b'))),1,'search finds a player by share code');
select lives_ok($$select public.send_friend_request('30000000-0000-4000-8000-000000000002')$$,'user A can send a friend request');
select is((select count(*)::integer from public.get_friend_connections() where status='pending' and direction='outgoing'),1,'sender sees an outgoing pending request');
select throws_ok($$insert into public.friendships (user_low,user_high,requested_by,status) values ('30000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000003','30000000-0000-4000-8000-000000000001','accepted')$$,'42501',null,'clients cannot write friendship rows directly');

select set_config('request.jwt.claim.sub','30000000-0000-4000-8000-000000000002',true);
select is((select count(*)::integer from public.get_friend_connections() where status='pending' and direction='incoming'),1,'recipient sees an incoming pending request');
select throws_ok($$select public.respond_friend_request('30000000-0000-4000-8000-000000000002',true)$$,'22023',null,'requester cannot accept their own outgoing request');
select lives_ok($$select public.respond_friend_request('30000000-0000-4000-8000-000000000001',true)$$,'recipient can accept an incoming request');

select set_config('request.jwt.claim.sub','30000000-0000-4000-8000-000000000001',true);
select is((select count(*)::integer from public.get_friend_connections() where status='accepted'),1,'both sides see an accepted friendship');
select is((select count(*)::integer from public.friendships),1,'friendship row is visible only to its participants');

select set_config('request.jwt.claim.sub','30000000-0000-4000-8000-000000000003',true);
select is((select count(*)::integer from public.friendships),0,'unrelated user cannot read another pair friendship');

select set_config('request.jwt.claim.sub','30000000-0000-4000-8000-000000000001',true);
select lives_ok($$select public.block_user('30000000-0000-4000-8000-000000000002')$$,'user A can block user B');
select is((select count(*)::integer from public.get_friend_connections() where status='blocked'),1,'blocker sees the blocked-user entry');
select is((select count(*)::integer from public.search_friend_profiles('phase5_user_b')),0,'blocked user is hidden from search for the blocker');

select set_config('request.jwt.claim.sub','30000000-0000-4000-8000-000000000002',true);
select throws_ok($$select public.send_friend_request('30000000-0000-4000-8000-000000000001')$$,'42501',null,'blocked relationship prevents a new friend request');
select throws_ok($$select * from public.user_blocks$$,'42501',null,'clients cannot read the private block table');

select set_config('request.jwt.claim.sub','30000000-0000-4000-8000-000000000001',true);
select lives_ok($$select public.unblock_user('30000000-0000-4000-8000-000000000002')$$,'blocker can remove their block');
select set_config('request.jwt.claim.sub','30000000-0000-4000-8000-000000000002',true);
select lives_ok($$select public.send_friend_request('30000000-0000-4000-8000-000000000001')$$,'new request is possible after unblock');
select set_config('request.jwt.claim.sub','30000000-0000-4000-8000-000000000001',true);
select lives_ok($$select public.respond_friend_request('30000000-0000-4000-8000-000000000002',false)$$,'recipient can decline an incoming request');

select is((select count(*)::integer from pg_policies where schemaname='realtime' and tablename='messages' and policyname in ('accepted friends can listen to online presence','users can publish only their own online presence')),2,'both friends-only Realtime presence policies are installed');
select * from finish();
rollback;
