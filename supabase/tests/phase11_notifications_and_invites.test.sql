begin;
select plan(12);

-- Seed two test users
insert into auth.users (id, email)
values
  ('aaaaaaaa-1111-4111-8111-111111111111', 'alice-p11@test.local'),
  ('bbbbbbbb-2222-4222-8222-222222222222', 'bob-p11@test.local')
on conflict (id) do nothing;

insert into public.profiles (id, username, display_name)
values
  ('aaaaaaaa-1111-4111-8111-111111111111', 'alice_p11', 'Alice P11'),
  ('bbbbbbbb-2222-4222-8222-222222222222', 'bob_p11', 'Bob P11')
on conflict (id) do nothing;

-- Authenticate as Alice
select set_config('role', 'authenticated', true);
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-1111-4111-8111-111111111111","role":"authenticated"}', true);

-- 1-3. Default notification preferences (turn_alerts ON, room_invite_alerts ON, friend_online_alerts optional OFF)
select is(
  (select turn_alerts from public.get_my_notification_preferences()),
  true,
  'turn_alerts defaults to true'
);
select is(
  (select room_invite_alerts from public.get_my_notification_preferences()),
  true,
  'room_invite_alerts defaults to true'
);
select is(
  (select friend_online_alerts from public.get_my_notification_preferences()),
  false,
  'friend_online_alerts is optional and defaults to false'
);

-- 4-6. Opt-out and opt-in updates persist cleanly
select is(
  (select turn_alerts from public.update_my_notification_preferences(p_turn_alerts => false)),
  false,
  'user can opt out of turn_alerts'
);
select is(
  (select room_invite_alerts from public.update_my_notification_preferences(p_room_invite_alerts => false)),
  false,
  'user can opt out of room_invite_alerts'
);
select is(
  (select friend_online_alerts from public.update_my_notification_preferences(p_friend_online_alerts => true)),
  true,
  'user can opt in to optional friend_online_alerts'
);

-- 7. Push token format validation rejects malformed tokens
select throws_ok(
  $$select public.register_push_token('not-a-valid-token', 'android', 'Pixel')$$,
  '22023',
  'Invalid Expo push token format.',
  'register_push_token rejects malformed tokens'
);

-- 8. Valid Expo push token registration succeeds
select isnt(
  public.register_push_token('ExponentPushToken[abc123XYZ_device1]', 'android', 'Android Phone'),
  null,
  'register_push_token stores valid Expo push token'
);

-- 9. Alice sees her own registered token
select is(
  (select count(*)::integer from public.push_tokens where expo_push_token = 'ExponentPushToken[abc123XYZ_device1]'),
  1,
  'owner can read their own push token'
);

-- 10. RLS isolation: Bob cannot read Alice's push token
select set_config('request.jwt.claims', '{"sub":"bbbbbbbb-2222-4222-8222-222222222222","role":"authenticated"}', true);
select is(
  (select count(*)::integer from public.push_tokens where expo_push_token = 'ExponentPushToken[abc123XYZ_device1]'),
  0,
  'other users cannot read another user push tokens via RLS'
);

-- 11. Bob cannot unregister Alice's push token
select is(
  public.unregister_push_token('ExponentPushToken[abc123XYZ_device1]'),
  false,
  'other users cannot unregister another user push token'
);

-- 12. Alice can unregister her own push token
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-1111-4111-8111-111111111111","role":"authenticated"}', true);
select is(
  public.unregister_push_token('ExponentPushToken[abc123XYZ_device1]'),
  true,
  'owner can unregister their own push token'
);

select * from finish();
rollback;
