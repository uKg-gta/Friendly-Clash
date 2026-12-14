const ROOM_CODE_RE = /^[0-9a-z]{10}$/;
const EXPO_PUSH_TOKEN_RE = /^(ExponentPushToken|ExpoPushToken)\[[A-Za-z0-9_.\-:]+\]$/;

export const PENDING_ROOM_LINK_KEY = 'friendly-clash.pending-room-deep-link';
export const PUSH_TOKEN_STORAGE_KEY = 'friendly-clash.registered-expo-push-token';
export const ANDROID_DEFAULT_CHANNEL_ID = 'default';

/**
 * Normalizes and validates a 10-character lowercase Friendly Clash room code.
 * @param {string | null | undefined} value
 * @returns {string | null}
 */
export function normalizeRoomCode(value) {
  if (typeof value !== 'string') return null;
  const normalized = value.trim().toLowerCase();
  return ROOM_CODE_RE.test(normalized) ? normalized : null;
}

/**
 * Builds a Friendly Clash deep link URL for joining a private room.
 * @param {string | null | undefined} roomCode
 * @returns {string | null}
 */
export function buildRoomDeepLink(roomCode) {
  const normalized = normalizeRoomCode(roomCode);
  return normalized ? `friendlyclash://room/${normalized}` : null;
}

/**
 * Parses a Friendly Clash room deep link (friendlyclash://room/<code> or /room/<code>)
 * and returns a validated 10-character lowercase room code, or null if invalid.
 * @param {string | null | undefined} rawUrl
 * @returns {string | null}
 */
export function parseRoomDeepLink(rawUrl) {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  const directMatch = /^friendlyclash:\/\/room\/([^/?#]+)/i.exec(trimmed);
  if (directMatch) {
    return normalizeRoomCode(decodeURIComponent(directMatch[1]));
  }

  const pathMatch = /(?:^https?:\/\/[^/]+)?\/room\/([^/?#]+)/i.exec(trimmed);
  if (pathMatch) {
    return normalizeRoomCode(decodeURIComponent(pathMatch[1]));
  }

  return null;
}

/**
 * Extracts a validated 10-character room code from a push notification data payload.
 * Supports either `data.roomCode` or a deep link in `data.url`.
 * @param {Record<string, unknown> | null | undefined} data
 * @returns {string | null}
 */
export function extractRoomCodeFromNotificationData(data) {
  if (!data || typeof data !== 'object') return null;
  if (typeof data.roomCode === 'string') {
    const fromCode = normalizeRoomCode(data.roomCode);
    if (fromCode) return fromCode;
  }
  if (typeof data.url === 'string') {
    const fromUrl = parseRoomDeepLink(data.url);
    if (fromUrl) return fromUrl;
  }
  return null;
}

/**
 * Builds the shareable room invite text including both code and deep link.
 * @param {string} roomCode
 * @returns {string}
 */
export function buildRoomShareMessage(roomCode) {
  const normalized = normalizeRoomCode(roomCode);
  if (!normalized) return `Join my Friendly Clash Ludo room: ${roomCode}`;
  return `Join my Friendly Clash Ludo room!\nCode: ${normalized.toUpperCase()}\nDirect link: ${buildRoomDeepLink(normalized)}`;
}

/**
 * Evaluates whether a notification should be delivered given user opt-out preferences.
 * Friend-online notifications are optional and default to false.
 * @param {'room_invite' | 'turn_alert' | 'friend_online' | 'uno_launch'} type
 * @param {{
 *   room_invite_alerts?: boolean;
 *   turn_alerts?: boolean;
 *   friend_online_alerts?: boolean;
 *   uno_launch_notify?: boolean;
 * } | null | undefined} preferences
 * @returns {boolean}
 */
export function shouldDeliverNotification(type, preferences) {
  switch (type) {
    case 'room_invite':
      return preferences?.room_invite_alerts ?? true;
    case 'turn_alert':
      return preferences?.turn_alerts ?? true;
    case 'friend_online':
      return preferences?.friend_online_alerts ?? false;
    case 'uno_launch':
      return preferences?.uno_launch_notify ?? false;
    default:
      return false;
  }
}

/**
 * Validates an Expo Push Token string.
 * @param {string | null | undefined} token
 * @returns {boolean}
 */
export function isValidExpoPushToken(token) {
  if (typeof token !== 'string') return false;
  const trimmed = token.trim();
  return trimmed.length <= 255 && EXPO_PUSH_TOKEN_RE.test(trimmed);
}
