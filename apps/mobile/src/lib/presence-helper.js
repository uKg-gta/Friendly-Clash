/**
 * Pure presence helpers shared by FriendsScreen, HomeScreen, and node:test unit tests.
 */

export const RECENT_ACTIVITY_ONLINE_WINDOW_MS = 90_000;

/**
 * Returns true if the friend's last_seen_at heartbeat is recent enough to consider
 * them online even if Realtime Presence momentarily drops or is reconnecting.
 */
export function isRecentlyActive(lastSeenAt, nowMs = Date.now()) {
  if (typeof lastSeenAt !== 'string' || !lastSeenAt) return false;
  const timestamp = Date.parse(lastSeenAt);
  if (!Number.isFinite(timestamp)) return false;
  const ageMs = nowMs - timestamp;
  return ageMs >= -30_000 && ageMs <= RECENT_ACTIVITY_ONLINE_WINDOW_MS;
}

/**
 * Resolves effective online state from Realtime Presence OR recent activity heartbeat.
 */
export function isFriendEffectivelyOnline(realtimeOnline, lastSeenAt, nowMs = Date.now()) {
  return Boolean(realtimeOnline) || isRecentlyActive(lastSeenAt, nowMs);
}
