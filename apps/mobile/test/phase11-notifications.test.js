import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import process from 'node:process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildRoomDeepLink,
  buildRoomShareMessage,
  extractRoomCodeFromNotificationData,
  isValidExpoPushToken,
  normalizeRoomCode,
  parseRoomDeepLink,
  shouldDeliverNotification,
} from '../src/lib/notifications-helper.js';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);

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

test('Phase 11 notification payload extractor reads roomCode or deep-link url', () => {
  assert.equal(extractRoomCodeFromNotificationData({ roomCode: 'AB12CD34EF' }), 'ab12cd34ef');
  assert.equal(extractRoomCodeFromNotificationData({ url: 'friendlyclash://room/99887766aa' }), '99887766aa');
  assert.equal(
    extractRoomCodeFromNotificationData({ roomCode: 'invalid', url: 'friendlyclash://room/ab12cd34ef' }),
    'ab12cd34ef',
  );
  assert.equal(extractRoomCodeFromNotificationData({ type: 'room_invite' }), null);
  assert.equal(extractRoomCodeFromNotificationData(null), null);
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

test('Phase 11 app.json wires expo-notifications and conditional Google Services plugin', () => {
  const appConfig = JSON.parse(readFileSync(resolve(here, '../app.json'), 'utf8'));
  const plugins = appConfig.expo.plugins ?? [];
  const hasNotificationsPlugin = plugins.some(
    (entry) => entry === 'expo-notifications' || (Array.isArray(entry) && entry[0] === 'expo-notifications'),
  );
  assert.equal(hasNotificationsPlugin, true);
  assert.equal(plugins.includes('./plugins/withOptionalGoogleServices.cjs'), true);
});

test('withOptionalGoogleServices attaches googleServicesFile only when present or provided via env', () => {
  const withOptionalGoogleServices = require('../plugins/withOptionalGoogleServices.cjs');
  const tempRoot = mkdtempSync(join(tmpdir(), 'fc-gs-test-'));
  const prevEnv = process.env.GOOGLE_SERVICES_JSON;
  try {
    delete process.env.GOOGLE_SERVICES_JSON;
    const withoutFile = withOptionalGoogleServices({ _internal: { projectRoot: tempRoot }, android: {} });
    assert.equal(withoutFile.android.googleServicesFile, undefined);

    process.env.GOOGLE_SERVICES_JSON = JSON.stringify({ project_info: { project_id: 'friendly-clash-test' } });
    const withEnv = withOptionalGoogleServices({ _internal: { projectRoot: tempRoot }, android: {} });
    assert.equal(withEnv.android.googleServicesFile, './google-services.json');

    delete process.env.GOOGLE_SERVICES_JSON;
    writeFileSync(join(tempRoot, 'google-services.json'), JSON.stringify({ project_info: { project_id: 'disk' } }));
    const withDiskFile = withOptionalGoogleServices({ _internal: { projectRoot: tempRoot }, android: {} });
    assert.equal(withDiskFile.android.googleServicesFile, './google-services.json');
  } finally {
    if (prevEnv === undefined) delete process.env.GOOGLE_SERVICES_JSON;
    else process.env.GOOGLE_SERVICES_JSON = prevEnv;
    rmSync(tempRoot, { recursive: true, force: true });
  }
});
