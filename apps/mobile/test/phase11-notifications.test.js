import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRoomDeepLink,
  buildRoomShareMessage,
  isValidExpoPushToken,
  normalizeRoomCode,
  parseRoomDeepLink,
  shouldDeliverNotification,
} from '../src/lib/notifications-helper.js';

test('Phase 11 room deep links build, normalize, and parse valid room codes', () => {
  assert.equal(normalizeRoomCode('  AB12CD34EF  '), 'ab12cd34ef');
  assert.equal(normalizeRoomCode('short'), null);
  assert.equal(normalizeRoomCode('bad_chars!'), null);

  assert.equal(buildRoomDeepLink('AB12CD34EF'), 'friendlyclash://room/ab12cd34ef');
  assert.equal(buildRoomDeepLink('invalid'), null);

  assert.equal(parseRoomDeepLink('friendlyclash://room/AB12CD34EF'), 'ab12cd34ef');
  assert.equal(parseRoomDeepLink('friendlyclash://room/ab12cd34ef?utm=invite'), 'ab12cd34ef');
  assert.equal(parseRoomDeepLink('https://friendlyclash.app/room/99887766aa'), '99887766aa');
  assert.equal(parseRoomDeepLink('friendlyclash://room/../evil'), null);
  assert.equal(parseRoomDeepLink('friendlyclash://settings'), null);
  assert.equal(parseRoomDeepLink(''), null);
});

test('Phase 11 share invite message includes clickable room deep link', () => {
  const msg = buildRoomShareMessage('ab12cd34ef');
  assert.match(msg, /AB12CD34EF/);
  assert.match(msg, /friendlyclash:\/\/room\/ab12cd34ef/);
});

test('Phase 11 notification opt-out rules and optional friend-online default', () => {
  // Defaults when no preferences row exists yet
  assert.equal(shouldDeliverNotification('room_invite', null), true);
  assert.equal(shouldDeliverNotification('turn_alert', null), true);
  assert.equal(shouldDeliverNotification('friend_online', null), false);
  assert.equal(shouldDeliverNotification('uno_launch', null), false);

  // Explicit opt-outs block delivery
  assert.equal(shouldDeliverNotification('room_invite', { room_invite_alerts: false }), false);
  assert.equal(shouldDeliverNotification('turn_alert', { turn_alerts: false }), false);

  // Explicit opt-in enables optional friend-online & UNO launch alerts
  assert.equal(shouldDeliverNotification('friend_online', { friend_online_alerts: true }), true);
  assert.equal(shouldDeliverNotification('uno_launch', { uno_launch_notify: true }), true);
});

test('Phase 11 Expo push token validation rejects malformed tokens', () => {
  assert.equal(isValidExpoPushToken('ExponentPushToken[abcDEF123_-]'), true);
  assert.equal(isValidExpoPushToken('ExpoPushToken[device-token-01]'), true);
  assert.equal(isValidExpoPushToken('fcm-raw-token'), false);
  assert.equal(isValidExpoPushToken('ExponentPushToken[bad space]'), false);
  assert.equal(isValidExpoPushToken(''), false);
});
