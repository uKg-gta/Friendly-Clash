begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(8);
insert into auth.users (id,aud,role,email,raw_app_meta_data,raw_user_meta_data) values
('10000000-0000-4000-8000-000000000001','authenticated','authenticated','phase4-user-a@example.invalid','{"provider":"google","providers":["google"]}','{}'),
('10000000-0000-4000-8000-000000000002','authenticated','authenticated','phase4-user-b@example.invalid','{"provider":"google","providers":["google"]}','{}');
insert into public.profiles (id,username,display_name) values
('10000000-0000-4000-8000-000000000001','phase4_user_a','Phase Four User A'),
('10000000-0000-4000-8000-000000000002','phase4_user_b','Phase Four User B');
set local role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',true);
select is((select count(*)::integer from public.profiles),1,'user A sees only their own profile');
select is((select username from public.profiles limit 1),'phase4_user_a','user A sees their own username');
select throws_ok($$insert into public.profiles (id,username,display_name) values ('10000000-0000-4000-8000-000000000002','forged_user','Forged User')$$,'42501',null,'user A cannot create a profile for user B');
update public.profiles set display_name='User A Updated' where id='10000000-0000-4000-8000-000000000001';
select is((select display_name from public.profiles limit 1),'User A Updated','user A can update their own profile');
select is((select count(*)::integer from public.profiles where id='10000000-0000-4000-8000-000000000002'),0,'user A cannot read user B profile');
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000002',true);
select is((select count(*)::integer from public.profiles),1,'user B sees only their own profile');
update public.profiles set display_name='User B Updated' where id='10000000-0000-4000-8000-000000000002';
select is((select display_name from public.profiles limit 1),'User B Updated','user B can update their own profile');
select throws_ok($$insert into public.profiles (id,username,display_name) values ('10000000-0000-4000-8000-000000000001','forged_user_b','Forged User B')$$,'42501',null,'user B cannot create a profile for user A');
select * from finish();
rollback;
