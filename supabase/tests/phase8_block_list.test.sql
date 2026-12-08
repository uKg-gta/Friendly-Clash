begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(6);

insert into auth.users (id,aud,role,email,raw_app_meta_data,raw_user_meta_data) values
('80000000-0000-4000-8000-000000000001','authenticated','authenticated','phase8-a@example.invalid','{"provider":"google","providers":["google"]}','{}'),
('80000000-0000-4000-8000-000000000002','authenticated','authenticated','phase8-b@example.invalid','{"provider":"google","providers":["google"]}','{}'),
('80000000-0000-4000-8000-000000000003','authenticated','authenticated','phase8-c@example.invalid','{"provider":"google","providers":["google"]}','{}');

insert into public.profiles (id,username,display_name) values
('80000000-0000-4000-8000-000000000001','phase8_user_a','Phase Eight User A'),
('80000000-0000-4000-8000-000000000002','phase8_user_b','Phase Eight User B'),
('80000000-0000-4000-8000-000000000003','phase8_user_c','Phase Eight User C');

set local role authenticated;
select set_config('request.jwt.claim.sub','80000000-0000-4000-8000-000000000001',true);
select lives_ok($$select public.block_user('80000000-0000-4000-8000-000000000002')$$,'user A can block user B');
select is(public.get_my_block_list(), array['80000000-0000-4000-8000-000000000002'::uuid], 'RPC returns only the caller own block list');
select set_config('request.jwt.claim.sub','80000000-0000-4000-8000-000000000003',true);
select is(public.get_my_block_list(), '{}'::uuid[], 'another authenticated user cannot see user A block list');
select ok(not has_function_privilege('anon','public.get_my_block_list()','EXECUTE'),'anon cannot execute the public block-list RPC');
select ok(not has_function_privilege('anon','private.fc_get_my_block_list()','EXECUTE'),'anon cannot execute the private block-list helper');
select ok(not has_table_privilege('authenticated','public.user_blocks','SELECT'),'authenticated users cannot read the block table directly');

select * from finish();
rollback;
