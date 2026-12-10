import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isFriendEffectivelyOnline,
  isRecentlyActive,
  RECENT_ACTIVITY_ONLINE_WINDOW_MS,
} from '../src/lib/presence-helper.js';

test('isRecentlyActive returns true within the online window and false when stale or invalid', () => {
  const now = Date.parse('2026-12-10T10:00:00.000Z');
  assert.equal(isRecentlyActive('2026-12-10T09:59:15.000Z', now), true);
  assert.equal(isRecentlyActive(new Date(now - RECENT_ACTIVITY_ONLINE_WINDOW_MS).toISOString(), now), true);
  assert.equal(isRecentlyActive(new Date(now - RECENT_ACTIVITY_ONLINE_WINDOW_MS - 1_000).toISOString(), now), false);
  assert.equal(isRecentlyActive(new Date(now + 10_000).toISOString(), now), true);
  assert.equal(isRecentlyActive(new Date(now + 60_000).toISOString(), now), false);
  assert.equal(isRecentlyActive(null, now), false);
  assert.equal(isRecentlyActive(undefined, now), false);
  assert.equal(isRecentlyActive('not-a-date', now), false);
});

test('isFriendEffectivelyOnline treats either realtime presence or recent activity as online', () => {
  const now = Date.parse('2026-12-10T10:00:00.000Z');
  assert.equal(isFriendEffectivelyOnline(true, null, now), true);
  assert.equal(isFriendEffectivelyOnline(false, '2026-12-10T09:59:30.000Z', now), true);
  assert.equal(isFriendEffectivelyOnline(false, '2026-12-10T09:50:00.000Z', now), false);
  assert.equal(isFriendEffectivelyOnline(false, undefined, now), false);
});
