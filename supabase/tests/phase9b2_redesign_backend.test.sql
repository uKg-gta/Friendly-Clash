begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(17);

-- Seed three users: A, B (friends), C (mutual friend of A and B), and D (stranger)
insert into auth.users (id, aud, role, email, raw_app_meta_data, raw_user_meta_data) values
  ('9b200000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'p9b2-a@example.invalid', '{"provider":"google","providers":["google"]}', '{}'),
  ('9b200000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'p9b2-b@example.invalid', '{"provider":"google","providers":["google"]}', '{}'),
  ('9b200000-0000-4000-8000-000000000003', 'authenticated', 'authenticated', 'p9b2-c@example.invalid', '{"provider":"google","providers":["google"]}', '{}'),
  ('9b200000-0000-4000-8000-000000000004', 'authenticated', 'authenticated', 'p9b2-d@example.invalid', '{"provider":"google","providers":["google"]}', '{}');

insert into public.profiles (id, username, display_name, is_verified) values
  ('9b200000-0000-4000-8000-000000000001', 'p9b2_user_a', 'User A', true),
  ('9b200000-0000-4000-8000-000000000002', 'p9b2_user_b', 'User B', false),
  ('9b200000-0000-4000-8000-000000000003', 'p9b2_user_c', 'User C', false),
  ('9b200000-0000-4000-8000-000000000004', 'p9b2_user_d', 'User D', false);

-- Establish accepted friendships: A-B, A-C, B-C, plus pending request D -> A
insert into public.friendships (user_low, user_high, requested_by, status) values
  ('9b200000-0000-4000-8000-000000000001', '9b200000-0000-4000-8000-000000000002', '9b200000-0000-4000-8000-000000000001', 'accepted'),
  ('9b200000-0000-4000-8000-000000000001', '9b200000-0000-4000-8000-000000000003', '9b200000-0000-4000-8000-000000000001', 'accepted'),
  ('9b200000-0000-4000-8000-000000000002', '9b200000-0000-4000-8000-000000000003', '9b200000-0000-4000-8000-000000000002', 'accepted'),
  ('9b200000-0000-4000-8000-000000000001', '9b200000-0000-4000-8000-000000000004', '9b200000-0000-4000-8000-000000000004', 'pending');

-- Act as User B
set local role authenticated;
select set_config('request.jwt.claim.sub', '9b200000-0000-4000-8000-000000000002', true);

-- 0. Client can still update allowed profile fields
select lives_ok(
  $$update public.profiles set display_name = 'User B Updated' where id = '9b200000-0000-4000-8000-000000000002'$$,
  'authenticated user can still update own display_name'
);

-- 1. Client cannot self-verify
select throws_ok(
  $$update public.profiles set is_verified = true where id = '9b200000-0000-4000-8000-000000000002'$$,
  '42501',
  null,
  'authenticated user cannot self-grant is_verified'
);

-- 2. Avatar preset validation
select is(public.set_my_avatar_preset('crown'), 'crown', 'valid avatar preset is saved');
select throws_ok(
  $$select public.set_my_avatar_preset('not_a_preset')$$,
  '22023',
  null,
  'invalid avatar preset is rejected'
);

-- 3. Activity & privacy
select public.touch_my_activity('in_lobby');
select is((select activity_status from public.profiles where id = '9b200000-0000-4000-8000-000000000002'), 'in_lobby', 'touch_my_activity updates caller status');

-- 4. Live room sync (friends vs invite_only)
select public.sync_live_room('room9b2001', 'quick_clash', 'friends', 'lobby', 1, 4, true);
select public.sync_live_room('room9b2002', 'classic', 'invite_only', 'lobby', 1, 2, false);

-- 5. Notification preferences
select is(
  (select uno_launch_notify from public.update_my_notification_preferences(false, true, true)),
  true,
  'notification preferences upsert persists caller choices'
);

-- Switch to User A
select set_config('request.jwt.claim.sub', '9b200000-0000-4000-8000-000000000001', true);

-- 6. Pending friend request count
select is(public.get_pending_friend_request_count(), 1, 'user A sees 1 incoming pending friend request');

-- 7. Friend social details: B has 1 mutual friend (C), activity visible, preset crown
select is(
  (select mutual_friends_count from public.get_friend_social_details() where friend_id = '9b200000-0000-4000-8000-000000000002'),
  1,
  'user A sees 1 mutual friend with user B'
);
select is(
  (select activity_status from public.get_friend_social_details() where friend_id = '9b200000-0000-4000-8000-000000000002'),
  'in_lobby',
  'user A sees user B activity when share_activity is true'
);

-- 8. Live circle rooms: A sees B's friends-visible room only (not invite_only)
select is(
  (select count(*)::integer from public.get_friends_live_rooms()),
  1,
  'user A sees only friends-visible live rooms from accepted friends'
);
select is(
  (select ruleset from public.get_friends_live_rooms() limit 1),
  'quick_clash',
  'live room returns quick_clash ruleset'
);

-- 9. Room invitation: A invites B (friend) -> succeeds; A invites D (non-friend) -> rejected
select lives_ok(
  $$select public.send_room_invitation('9b200000-0000-4000-8000-000000000002', 'room9b2009', 'quick_clash')$$,
  'user A can invite accepted friend B to a room'
);
select throws_ok(
  $$select public.send_room_invitation('9b200000-0000-4000-8000-000000000004', 'room9b2009', 'classic')$$,
  '42501',
  null,
  'user A cannot invite non-friend D to a room'
);

-- Switch to User B to test privacy toggle and invitation acceptance
select set_config('request.jwt.claim.sub', '9b200000-0000-4000-8000-000000000002', true);
select public.set_my_privacy_settings(false);
select is(
  (select room_code from public.get_my_room_invitations() limit 1),
  'room9b2009',
  'user B receives pending room invitation from user A'
);
select is(
  public.respond_room_invitation((select id from public.get_my_room_invitations() limit 1), true),
  'room9b2009',
  'user B can accept room invitation and receive room_code'
);

-- Switch back to User A: B disabled share_activity so B's activity_status must now be null
select set_config('request.jwt.claim.sub', '9b200000-0000-4000-8000-000000000001', true);
select is(
  (select activity_status from public.get_friend_social_details() where friend_id = '9b200000-0000-4000-8000-000000000002'),
  null,
  'activity_status is hidden when friend disables share_activity'
);

-- Switch to User D (stranger): cannot see B's live room
select set_config('request.jwt.claim.sub', '9b200000-0000-4000-8000-000000000004', true);
select is(
  (select count(*)::integer from public.get_friends_live_rooms()),
  0,
  'stranger D cannot see friends-only live rooms'
);

select * from finish();
rollback;
