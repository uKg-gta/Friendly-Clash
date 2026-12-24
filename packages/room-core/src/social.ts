import type { RoomSocialChatMessage, RoomSocialInteraction, RoomSocialState, RoomSocialStickerId } from './types.js';

export const SOCIAL_CHAT_HISTORY_LIMIT = 50;
const CHAT_WINDOW_MS = 10_000;
const REACTION_WINDOW_MS = 10_000;
const INTERACTION_WINDOW_MS = 10_000;
const NUDGE_COOLDOWN_MS = 15_000;

export const ALLOWED_REACTIONS = [
  '👍',
  '❤️',
  '😂',
  '😮',
  '😢',
  '🔥',
  '👏',
  '🎉',
  '🤔',
  '😎',
  '😡',
  '🙏',
  '💯',
  '👀',
  '🙌',
  '😴',
  '🥳',
  '😭',
  '🤝',
  '💪',
  '⭐',
  '😜',
  '🤦',
  '💀',
] as const;

export const ALLOWED_STICKERS: readonly RoomSocialStickerId[] = [
  'oh_nice',
  'are_yaar',
  'jaldi_karo',
  'bach_gaya',
  'badla_lunga',
  'maza_aa_gaya',
  'sach_bolo',
  'gg_respect',
] as const;

export type SocialRuleCode =
  | 'SOCIAL_CLOSED'
  | 'INVALID_CHAT'
  | 'CHAT_TOO_LONG'
  | 'INVALID_REACTION'
  | 'INVALID_STICKER'
  | 'INVALID_INTERACTION'
  | 'RATE_LIMITED';

export class SocialRuleError extends Error {
  readonly code: SocialRuleCode;
  readonly retryAfterMs?: number;
  constructor(code: SocialRuleCode, message: string, retryAfterMs?: number) {
    super(message);
    this.name = 'SocialRuleError';
    this.code = code;
    this.retryAfterMs = retryAfterMs;
  }
}

export function createSocialState(): RoomSocialState {
  return {
    lifecycle: 'active',
    chatHistory: [],
    nextChatId: 1,
    chatRateWindows: {},
    reactionRateWindows: {},
    interactionRateWindows: {},
    nudgeCooldowns: {},
    privacyByUser: {},
  };
}

export function markSocialLifecycle(state: RoomSocialState, lifecycle: RoomSocialState['lifecycle']): RoomSocialState {
  return { ...state, lifecycle };
}

export function cleanSocialState(lifecycle: 'cleaned' | 'abandoned'): RoomSocialState {
  return { ...createSocialState(), lifecycle };
}

export function setSocialPrivacy(
  state: RoomSocialState,
  userId: string,
  verified: boolean,
  blockedUserIds: readonly string[],
  updatedAt: number = Date.now(),
  pending = false,
  allowPendingOverwrite = false,
): RoomSocialState {
  const current = state.privacyByUser[userId];
  if ((current?.pending && !pending && !allowPendingOverwrite) || (current && updatedAt < current.updatedAt))
    return state;
  return {
    ...state,
    privacyByUser: {
      ...state.privacyByUser,
      [userId]: {
        verified,
        blockedUserIds: verified ? [...blockedUserIds] : [],
        updatedAt,
        pending,
      },
    },
  };
}

export function isSocialDeliveryAllowed(
  state: RoomSocialState,
  senderId: string,
  recipientId: string,
  mutedSenderIds: readonly string[] = [],
): boolean {
  if (state.lifecycle !== 'active') return false;
  const senderPrivacy = state.privacyByUser[senderId];
  const recipientPrivacy = state.privacyByUser[recipientId];
  if (!senderPrivacy?.verified || !recipientPrivacy?.verified) return false;
  if (senderId !== recipientId) {
    if (senderPrivacy.blockedUserIds.includes(recipientId) || recipientPrivacy.blockedUserIds.includes(senderId))
      return false;
    if (mutedSenderIds.includes(senderId)) return false;
  }
  return true;
}

function requireActive(state: RoomSocialState): void {
  if (state.lifecycle !== 'active')
    throw new SocialRuleError('SOCIAL_CLOSED', 'Social features are closed for this match.');
}

function consumeWindow(
  windows: Readonly<Record<string, readonly number[]>>,
  key: string,
  now: number,
  windowMs: number,
  limit: number,
): Readonly<Record<string, readonly number[]>> {
  const retained = (windows[key] ?? []).filter((timestamp) => timestamp > now - windowMs);
  if (retained.length >= limit) {
    throw new SocialRuleError(
      'RATE_LIMITED',
      'You are sending social messages too quickly. Please slow down.',
      Math.max(1, retained[0]! + windowMs - now),
    );
  }
  return { ...windows, [key]: [...retained, now] };
}

function utf8ByteLength(value: string): number {
  let bytes = 0;
  for (const character of value) {
    const codePoint = character.codePointAt(0)!;
    bytes += codePoint <= 0x7f ? 1 : codePoint <= 0x7ff ? 2 : codePoint <= 0xffff ? 3 : 4;
  }
  return bytes;
}

export function recordChatMessage(
  state: RoomSocialState,
  input: { readonly senderId: string; readonly senderName: string; readonly text: string; readonly now: number },
): { readonly state: RoomSocialState; readonly message: RoomSocialChatMessage } {
  requireActive(state);
  if (typeof input.text !== 'string') throw new SocialRuleError('INVALID_CHAT', 'Enter a chat message.');
  const text = input.text.trim();
  if (!text) throw new SocialRuleError('INVALID_CHAT', 'Chat messages cannot be empty.');
  // eslint-disable-next-line no-control-regex -- reject C0/C1 control characters in untrusted chat input
  if (/[\u0000-\u001F\u007F-\u009F\u200B\u200C\u200E\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/u.test(text))
    throw new SocialRuleError(
      'INVALID_CHAT',
      'Chat messages cannot contain control, bidirectional-formatting, or zero-width characters.',
    );
  if (Array.from(text).length > 200 || utf8ByteLength(text) > 800) {
    throw new SocialRuleError('CHAT_TOO_LONG', 'Chat messages must be at most 200 characters and 800 bytes.');
  }
  const message: RoomSocialChatMessage = {
    id: state.nextChatId,
    senderId: input.senderId,
    senderName: input.senderName,
    text,
    sentAt: input.now,
  };
  return {
    state: {
      ...state,
      chatRateWindows: consumeWindow(state.chatRateWindows, input.senderId, input.now, CHAT_WINDOW_MS, 5),
      nextChatId: state.nextChatId + 1,
      chatHistory: [...state.chatHistory, message].slice(-SOCIAL_CHAT_HISTORY_LIMIT),
    },
    message,
  };
}

export function recordReaction(
  state: RoomSocialState,
  input: { readonly senderId: string; readonly emoji: string; readonly now: number },
): RoomSocialState {
  requireActive(state);
  if (!(ALLOWED_REACTIONS as readonly string[]).includes(input.emoji))
    throw new SocialRuleError('INVALID_REACTION', 'Choose an approved reaction.');
  return {
    ...state,
    reactionRateWindows: consumeWindow(state.reactionRateWindows, input.senderId, input.now, REACTION_WINDOW_MS, 10),
  };
}

export function recordSticker(
  state: RoomSocialState,
  input: { readonly senderId: string; readonly stickerId: string; readonly now: number },
): RoomSocialState {
  requireActive(state);
  if (!(ALLOWED_STICKERS as readonly string[]).includes(input.stickerId))
    throw new SocialRuleError('INVALID_STICKER', 'Choose an approved sticker.');
  return {
    ...state,
    reactionRateWindows: consumeWindow(state.reactionRateWindows, input.senderId, input.now, REACTION_WINDOW_MS, 10),
  };
}

export function recordInteraction(
  state: RoomSocialState,
  input: {
    readonly senderId: string;
    readonly targetPlayerId: string;
    readonly interaction: RoomSocialInteraction;
    readonly now: number;
  },
): RoomSocialState {
  requireActive(state);
  if (!['wave', 'nudge', 'cheer', 'taunt'].includes(input.interaction))
    throw new SocialRuleError('INVALID_INTERACTION', 'Choose a supported player interaction.');
  const interactionRateWindows = consumeWindow(
    state.interactionRateWindows,
    input.senderId,
    input.now,
    INTERACTION_WINDOW_MS,
    5,
  );
  let nudgeCooldowns = state.nudgeCooldowns;
  if (input.interaction === 'nudge') {
    const nextAllowedAt = nudgeCooldowns[input.targetPlayerId] ?? 0;
    if (nextAllowedAt > input.now)
      throw new SocialRuleError(
        'RATE_LIMITED',
        'This player was nudged recently. Try again later.',
        nextAllowedAt - input.now,
      );
    nudgeCooldowns = { ...nudgeCooldowns, [input.targetPlayerId]: input.now + NUDGE_COOLDOWN_MS };
  }
  return { ...state, interactionRateWindows, nudgeCooldowns };
}
