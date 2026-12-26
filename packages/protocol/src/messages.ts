import type {
  CarromEvent,
  CarromPublicView,
  ConversationCardsEvent,
  ConversationCardsPublicView,
  ConversationIntensityFilter,
  ConversationPackId,
  DartsEvent,
  DartsPublicView,
  GuessThePersonEvent,
  GuessThePersonPublicView,
  LudoEvent,
  LudoPublicView,
  PenFightEvent,
  PenFightPublicView,
  PenFightSkin,
  ScribbleEvent,
  ScribblePublicView,
  TruthOrDareEvent,
  TruthOrDareIntensity,
  TruthOrDareIntensityFilter,
  TruthOrDarePromptType,
  TruthOrDarePublicView,
  UnoColor,
  UnoEvent,
  UnoPublicView,
} from '@friendly-clash/game-core';
export type {
  CarromRuleset,
  ConversationCardsRuleset,
  ConversationIntensityFilter,
  ConversationPackId,
  DartsRuleset,
  GuessThePersonRuleset,
  LudoRuleset,
  PenFightRuleset,
  PenFightSkin,
  ScribbleRuleset,
  ScribbleStroke,
  TruthOrDareIntensity,
  TruthOrDareIntensityFilter,
  TruthOrDarePromptType,
  TruthOrDareRuleset,
  UnoColor,
} from '@friendly-clash/game-core';
import type {
  LobbyView,
  PlayerLimit,
  RoomGameAction,
  RoomGameEvent,
  RoomPublicView,
  RoomRuleset,
  RoomSocialChatMessage,
  RoomSocialInteraction,
  RoomSocialStickerId,
} from '@friendly-clash/room-core';
export type {
  GameId,
  LobbyView,
  LobbyPlayer,
  PlayerLimit,
  RoomGameAction,
  RoomGameEvent,
  RoomPublicView,
  RoomRuleset,
  RoomSocialChatMessage,
  RoomSocialInteraction,
  RoomSocialStickerId,
} from '@friendly-clash/room-core';

const UNO_COLORS_SET = new Set<string>(['red', 'yellow', 'green', 'blue']);
const ROOM_RULESETS_SET = new Set<string>([
  'classic',
  'quick_clash',
  'freestyle',
  'group_discussion',
  'round_robin',
  'indian_mix',
  '301',
  '501',
  'high_score',
  'best_of_3',
  'best_of_5',
]);
const PEN_FIGHT_SKINS_SET = new Set<string>(['ballpoint', 'gel', 'fountain', 'heavy_metal']);
const CONVERSATION_PACKS_SET = new Set<string>([
  'deep_talks',
  'getting_to_know',
  'friendship',
  'relationships',
  'would_you_rather',
  'midnight_talks',
]);
const CONVERSATION_INTENSITIES_SET = new Set<string>(['all', 'light', 'medium', 'deep']);
const TOD_INTENSITIES_SET = new Set<string>(['light', 'medium', 'spicy']);
const TOD_INTENSITY_FILTERS_SET = new Set<string>(['all', 'light', 'medium', 'spicy']);
const TOD_PROMPT_TYPES_SET = new Set<string>(['truth', 'dare']);

export type ClientMessage =
  | { readonly type: 'sync' }
  | { readonly type: 'ready'; readonly ready: boolean }
  | {
      readonly type: 'set_options';
      readonly maxPlayers: PlayerLimit;
      readonly turnTimerSeconds: 0 | 30 | 45 | 60 | 90;
      readonly ruleset?: RoomRuleset;
      readonly allowSpectators?: boolean;
      readonly packId?: ConversationPackId;
      readonly intensity?: ConversationIntensityFilter;
      readonly todIntensity?: TruthOrDareIntensityFilter;
    }
  | { readonly type: 'start' }
  | {
      readonly type: 'game_action';
      readonly action: RoomGameAction;
    }
  | { readonly type: 'leave_room' }
  | { readonly type: 'send_chat'; readonly text: string }
  | { readonly type: 'send_reaction'; readonly emoji: string }
  | { readonly type: 'send_sticker'; readonly stickerId: string }
  | { readonly type: 'send_interaction'; readonly interaction: RoomSocialInteraction; readonly targetPlayerId: string }
  | { readonly type: 'set_mute'; readonly targetUserId: string; readonly muted: boolean };

export type ServerMessage =
  | { readonly type: 'authenticated'; readonly roomCode: string; readonly role: 'player' | 'spectator' }
  | { readonly type: 'lobby_state'; readonly payload: LobbyView }
  | { readonly type: 'game_state'; readonly payload: RoomPublicView }
  | { readonly type: 'game_started'; readonly payload: { readonly roomCode: string } }
  | { readonly type: 'game_events'; readonly payload: { readonly events: readonly RoomGameEvent[] } }
  | {
      readonly type: 'turn_timer';
      readonly payload: {
        readonly enabled: boolean;
        readonly playerId: string | null;
        readonly expiresAt: number | null;
      };
    }
  | { readonly type: 'turn_timed_out'; readonly payload: { readonly playerId: string } }
  | { readonly type: 'chat_history'; readonly payload: { readonly messages: readonly RoomSocialChatMessage[] } }
  | { readonly type: 'chat_message'; readonly payload: { readonly message: RoomSocialChatMessage } }
  | {
      readonly type: 'reaction';
      readonly payload: {
        readonly senderId: string;
        readonly senderName: string;
        readonly emoji: string;
        readonly sentAt: number;
      };
    }
  | {
      readonly type: 'sticker';
      readonly payload: {
        readonly senderId: string;
        readonly senderName: string;
        readonly stickerId: RoomSocialStickerId;
        readonly sentAt: number;
      };
    }
  | {
      readonly type: 'interaction';
      readonly payload: {
        readonly senderId: string;
        readonly senderName: string;
        readonly interaction: RoomSocialInteraction;
        readonly targetPlayerId: string;
        readonly sentAt: number;
      };
    }
  | { readonly type: 'social_closed'; readonly payload: { readonly reason: 'match_finished' } }
  | {
      readonly type: 'room_closed';
      readonly payload: {
        readonly reason: 'finished_expired' | 'room_abandoned';
        readonly roomCode: string;
        readonly message: string;
      };
    }
  | {
      readonly type: 'room_error';
      readonly payload: { readonly code: string; readonly message: string; readonly retryAfterMs?: number };
    };

export type ServerMessageType = ServerMessage['type'];
export type ServerMessageOf<T extends ServerMessageType> = Extract<ServerMessage, { readonly type: T }>;
export type ServerPayload<T extends ServerMessageType> =
  ServerMessageOf<T> extends { readonly payload: infer P } ? P : undefined;

function isPlayerLimit(value: unknown): value is PlayerLimit {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 2 && value <= 10;
}

/** Parse untrusted JSON input at the transport edge into a validated client intent. */
export function parseClientMessage(value: unknown): ClientMessage | null {
  if (!isRecord(value) || typeof value.type !== 'string') return null;

  switch (value.type) {
    case 'sync':
    case 'start':
    case 'leave_room':
      return { type: value.type };
    case 'ready':
      return typeof value.ready === 'boolean' ? { type: 'ready', ready: value.ready } : null;
    case 'set_options':
      if (
        isPlayerLimit(value.maxPlayers) &&
        (value.turnTimerSeconds === 0 ||
          value.turnTimerSeconds === 30 ||
          value.turnTimerSeconds === 45 ||
          value.turnTimerSeconds === 60 ||
          value.turnTimerSeconds === 90) &&
        (value.ruleset === undefined || (typeof value.ruleset === 'string' && ROOM_RULESETS_SET.has(value.ruleset))) &&
        (value.allowSpectators === undefined || typeof value.allowSpectators === 'boolean') &&
        (value.packId === undefined ||
          (typeof value.packId === 'string' && CONVERSATION_PACKS_SET.has(value.packId))) &&
        (value.intensity === undefined ||
          (typeof value.intensity === 'string' && CONVERSATION_INTENSITIES_SET.has(value.intensity))) &&
        (value.todIntensity === undefined ||
          (typeof value.todIntensity === 'string' && TOD_INTENSITY_FILTERS_SET.has(value.todIntensity)))
      ) {
        return {
          type: 'set_options',
          maxPlayers: value.maxPlayers,
          turnTimerSeconds: value.turnTimerSeconds,
          ...(value.ruleset !== undefined ? { ruleset: value.ruleset as RoomRuleset } : {}),
          ...(value.allowSpectators !== undefined ? { allowSpectators: value.allowSpectators } : {}),
          ...(value.packId !== undefined ? { packId: value.packId as ConversationPackId } : {}),
          ...(value.intensity !== undefined ? { intensity: value.intensity as ConversationIntensityFilter } : {}),
          ...(value.todIntensity !== undefined
            ? { todIntensity: value.todIntensity as TruthOrDareIntensityFilter }
            : {}),
        };
      }
      return null;
    case 'send_chat':
      return typeof value.text === 'string' ? { type: 'send_chat', text: value.text } : null;
    case 'send_reaction':
      return typeof value.emoji === 'string' ? { type: 'send_reaction', emoji: value.emoji } : null;
    case 'send_sticker':
      return typeof value.stickerId === 'string' && value.stickerId.length > 0
        ? { type: 'send_sticker', stickerId: value.stickerId }
        : null;
    case 'send_interaction':
      if (
        (value.interaction === 'wave' ||
          value.interaction === 'nudge' ||
          value.interaction === 'cheer' ||
          value.interaction === 'taunt') &&
        typeof value.targetPlayerId === 'string' &&
        value.targetPlayerId.length > 0
      )
        return { type: 'send_interaction', interaction: value.interaction, targetPlayerId: value.targetPlayerId };
      return null;
    case 'set_mute':
      return typeof value.targetUserId === 'string' && value.targetUserId.length > 0 && typeof value.muted === 'boolean'
        ? { type: 'set_mute', targetUserId: value.targetUserId, muted: value.muted }
        : null;
    case 'game_action':
      if (!isRecord(value.action)) return null;
      if (value.action.type === 'roll' && Object.keys(value.action).length === 1) {
        return { type: 'game_action', action: { type: 'roll' } };
      }
      if (
        value.action.type === 'move_token' &&
        typeof value.action.tokenIndex === 'number' &&
        Number.isSafeInteger(value.action.tokenIndex) &&
        value.action.tokenIndex >= 0 &&
        value.action.tokenIndex < 4
      ) {
        return {
          type: 'game_action',
          action: { type: 'move_token', tokenIndex: value.action.tokenIndex },
        };
      }
      if (value.action.type === 'draw_card' && Object.keys(value.action).length === 1) {
        return { type: 'game_action', action: { type: 'draw_card' } };
      }
      if (value.action.type === 'pass_turn' && Object.keys(value.action).length === 1) {
        return { type: 'game_action', action: { type: 'pass_turn' } };
      }
      if (
        value.action.type === 'play_card' &&
        typeof value.action.cardId === 'string' &&
        value.action.cardId.length > 0 &&
        value.action.cardId.length <= 64
      ) {
        const chosenColor = value.action.chosenColor;
        if (chosenColor !== undefined && (typeof chosenColor !== 'string' || !UNO_COLORS_SET.has(chosenColor))) {
          return null;
        }
        return {
          type: 'game_action',
          action:
            chosenColor !== undefined
              ? { type: 'play_card', cardId: value.action.cardId, chosenColor: chosenColor as UnoColor }
              : { type: 'play_card', cardId: value.action.cardId },
        };
      }
      if (
        value.action.type === 'shoot' &&
        typeof value.action.strikerPos === 'number' &&
        Number.isFinite(value.action.strikerPos) &&
        value.action.strikerPos >= -1 &&
        value.action.strikerPos <= 1 &&
        typeof value.action.angle === 'number' &&
        Number.isFinite(value.action.angle) &&
        typeof value.action.power === 'number' &&
        Number.isFinite(value.action.power) &&
        value.action.power > 0 &&
        value.action.power <= 1
      ) {
        return {
          type: 'game_action',
          action: {
            type: 'shoot',
            strikerPos: value.action.strikerPos,
            angle: value.action.angle,
            power: value.action.power,
          },
        };
      }
      if (value.action.type === 'next_card' || value.action.type === 'skip_card') {
        const expectedCardId = value.action.expectedCardId;
        if (
          expectedCardId !== undefined &&
          (typeof expectedCardId !== 'string' || expectedCardId.length === 0 || expectedCardId.length > 64)
        ) {
          return null;
        }
        if (value.action.type === 'next_card') {
          const force = value.action.force;
          if (force !== undefined && typeof force !== 'boolean') return null;
          return {
            type: 'game_action',
            action: {
              type: 'next_card',
              ...(expectedCardId !== undefined ? { expectedCardId } : {}),
              ...(force !== undefined ? { force } : {}),
            },
          };
        }
        return {
          type: 'game_action',
          action: expectedCardId !== undefined ? { type: 'skip_card', expectedCardId } : { type: 'skip_card' },
        };
      }
      if (value.action.type === 'submit_answer' && typeof value.action.text === 'string') {
        const trimmed = value.action.text.trim();
        if (trimmed.length === 0 || trimmed.length > 280) return null;
        const expectedCardId = value.action.expectedCardId;
        if (
          expectedCardId !== undefined &&
          (typeof expectedCardId !== 'string' || expectedCardId.length === 0 || expectedCardId.length > 64)
        ) {
          return null;
        }
        const expectedPromptId = value.action.expectedPromptId;
        if (
          expectedPromptId !== undefined &&
          (typeof expectedPromptId !== 'string' || expectedPromptId.length === 0 || expectedPromptId.length > 64)
        ) {
          return null;
        }
        return {
          type: 'game_action',
          action: {
            type: 'submit_answer',
            text: trimmed,
            ...(expectedCardId !== undefined ? { expectedCardId } : {}),
            ...(expectedPromptId !== undefined ? { expectedPromptId } : {}),
          },
        };
      }
      if (value.action.type === 'mark_spoken') {
        const expectedCardId = value.action.expectedCardId;
        if (
          expectedCardId !== undefined &&
          (typeof expectedCardId !== 'string' || expectedCardId.length === 0 || expectedCardId.length > 64)
        ) {
          return null;
        }
        const expectedPromptId = value.action.expectedPromptId;
        if (
          expectedPromptId !== undefined &&
          (typeof expectedPromptId !== 'string' || expectedPromptId.length === 0 || expectedPromptId.length > 64)
        ) {
          return null;
        }
        return {
          type: 'game_action',
          action: {
            type: 'mark_spoken',
            ...(expectedCardId !== undefined ? { expectedCardId } : {}),
            ...(expectedPromptId !== undefined ? { expectedPromptId } : {}),
          },
        };
      }
      if (value.action.type === 'set_blind_reveal' && typeof value.action.enabled === 'boolean') {
        return {
          type: 'game_action',
          action: { type: 'set_blind_reveal', enabled: value.action.enabled },
        };
      }
      if (
        value.action.type === 'change_pack' &&
        typeof value.action.packId === 'string' &&
        CONVERSATION_PACKS_SET.has(value.action.packId)
      ) {
        const intensity = value.action.intensity;
        if (
          intensity !== undefined &&
          (typeof intensity !== 'string' || !CONVERSATION_INTENSITIES_SET.has(intensity))
        ) {
          return null;
        }
        return {
          type: 'game_action',
          action:
            intensity !== undefined
              ? {
                  type: 'change_pack',
                  packId: value.action.packId as ConversationPackId,
                  intensity: intensity as ConversationIntensityFilter,
                }
              : { type: 'change_pack', packId: value.action.packId as ConversationPackId },
        };
      }
      if (value.action.type === 'end_session' && Object.keys(value.action).length === 1) {
        return { type: 'game_action', action: { type: 'end_session' } };
      }
      if (
        value.action.type === 'choose_word' &&
        typeof value.action.wordIndex === 'number' &&
        Number.isSafeInteger(value.action.wordIndex) &&
        value.action.wordIndex >= 0 &&
        value.action.wordIndex <= 2
      ) {
        return { type: 'game_action', action: { type: 'choose_word', wordIndex: value.action.wordIndex } };
      }
      if (value.action.type === 'draw_stroke' && isRecord(value.action.stroke)) {
        const stroke = value.action.stroke;
        if (
          typeof stroke.id === 'string' &&
          stroke.id.trim().length > 0 &&
          stroke.id.length <= 64 &&
          typeof stroke.color === 'string' &&
          /^#[0-9a-fA-F]{6}$/.test(stroke.color) &&
          typeof stroke.width === 'number' &&
          Number.isFinite(stroke.width) &&
          stroke.width >= 2 &&
          stroke.width <= 24 &&
          Array.isArray(stroke.points) &&
          stroke.points.length > 0 &&
          stroke.points.length <= 120 &&
          stroke.points.every(
            (pt) =>
              Array.isArray(pt) &&
              pt.length === 2 &&
              typeof pt[0] === 'number' &&
              typeof pt[1] === 'number' &&
              Number.isFinite(pt[0]) &&
              Number.isFinite(pt[1]),
          )
        ) {
          return {
            type: 'game_action',
            action: {
              type: 'draw_stroke',
              stroke: {
                id: stroke.id.trim(),
                color: stroke.color.toLowerCase(),
                width: stroke.width,
                points: stroke.points.map((pt) => [pt[0] as number, pt[1] as number] as const),
              },
            },
          };
        }
        return null;
      }
      if (value.action.type === 'undo_stroke' && Object.keys(value.action).length === 1) {
        return { type: 'game_action', action: { type: 'undo_stroke' } };
      }
      if (value.action.type === 'clear_canvas' && Object.keys(value.action).length === 1) {
        return { type: 'game_action', action: { type: 'clear_canvas' } };
      }
      if (value.action.type === 'submit_guess' && typeof value.action.text === 'string') {
        const trimmed = value.action.text.trim();
        if (trimmed.length === 0 || trimmed.length > 48) return null;
        return { type: 'game_action', action: { type: 'submit_guess', text: trimmed } };
      }
      if (value.action.type === 'advance_turn' && Object.keys(value.action).length === 1) {
        return { type: 'game_action', action: { type: 'advance_turn' } };
      }
      if (
        (value.action.type === 'select_secret' ||
          value.action.type === 'toggle_flip' ||
          value.action.type === 'guess_person') &&
        typeof value.action.characterId === 'string' &&
        value.action.characterId.trim().length > 0 &&
        value.action.characterId.length <= 32
      ) {
        return {
          type: 'game_action',
          action: { type: value.action.type, characterId: value.action.characterId.trim() },
        };
      }
      if (value.action.type === 'ask_question' && typeof value.action.text === 'string') {
        const trimmed = value.action.text.trim();
        if (trimmed.length === 0 || trimmed.length > 120) return null;
        return { type: 'game_action', action: { type: 'ask_question', text: trimmed } };
      }
      if (value.action.type === 'answer_question' && (value.action.answer === 'yes' || value.action.answer === 'no')) {
        return { type: 'game_action', action: { type: 'answer_question', answer: value.action.answer } };
      }
      if (
        value.action.type === 'throw_dart' &&
        typeof value.action.aimX === 'number' &&
        Number.isFinite(value.action.aimX) &&
        value.action.aimX >= -1.2 &&
        value.action.aimX <= 1.2 &&
        typeof value.action.aimY === 'number' &&
        Number.isFinite(value.action.aimY) &&
        value.action.aimY >= -1.2 &&
        value.action.aimY <= 1.2 &&
        typeof value.action.accuracy === 'number' &&
        Number.isFinite(value.action.accuracy) &&
        value.action.accuracy >= 0 &&
        value.action.accuracy <= 1
      ) {
        return {
          type: 'game_action',
          action: {
            type: 'throw_dart',
            aimX: value.action.aimX,
            aimY: value.action.aimY,
            accuracy: value.action.accuracy,
          },
        };
      }
      if (
        value.action.type === 'choose_prompt_type' &&
        typeof value.action.promptType === 'string' &&
        TOD_PROMPT_TYPES_SET.has(value.action.promptType) &&
        Object.keys(value.action).length === 2
      ) {
        return {
          type: 'game_action',
          action: { type: 'choose_prompt_type', promptType: value.action.promptType as TruthOrDarePromptType },
        };
      }
      if (value.action.type === 'pass_prompt') {
        const expectedPromptId = value.action.expectedPromptId;
        if (
          expectedPromptId !== undefined &&
          (typeof expectedPromptId !== 'string' || expectedPromptId.length === 0 || expectedPromptId.length > 64)
        ) {
          return null;
        }
        return {
          type: 'game_action',
          action: expectedPromptId !== undefined ? { type: 'pass_prompt', expectedPromptId } : { type: 'pass_prompt' },
        };
      }
      if (value.action.type === 'confirm_completed') {
        const expectedPromptId = value.action.expectedPromptId;
        if (
          expectedPromptId !== undefined &&
          (typeof expectedPromptId !== 'string' || expectedPromptId.length === 0 || expectedPromptId.length > 64)
        ) {
          return null;
        }
        const force = value.action.force;
        if (force !== undefined && typeof force !== 'boolean') return null;
        return {
          type: 'game_action',
          action: {
            type: 'confirm_completed',
            ...(expectedPromptId !== undefined ? { expectedPromptId } : {}),
            ...(force !== undefined ? { force } : {}),
          },
        };
      }
      if (
        value.action.type === 'add_custom_prompt' &&
        typeof value.action.promptType === 'string' &&
        TOD_PROMPT_TYPES_SET.has(value.action.promptType) &&
        typeof value.action.intensity === 'string' &&
        TOD_INTENSITIES_SET.has(value.action.intensity) &&
        typeof value.action.text === 'string'
      ) {
        const rawText = value.action.text;
        let hasControl = false;
        for (let i = 0; i < rawText.length; i += 1) {
          const code = rawText.charCodeAt(i);
          if (code < 0x20 || code === 0x7f) {
            hasControl = true;
            break;
          }
        }
        const normalized = rawText.replace(/\s+/g, ' ').trim();
        if (hasControl || normalized.length < 8 || normalized.length > 200) return null;
        return {
          type: 'game_action',
          action: {
            type: 'add_custom_prompt',
            promptType: value.action.promptType as TruthOrDarePromptType,
            intensity: value.action.intensity as TruthOrDareIntensity,
            text: normalized,
          },
        };
      }
      if (
        value.action.type === 'set_tod_intensity' &&
        typeof value.action.intensity === 'string' &&
        TOD_INTENSITY_FILTERS_SET.has(value.action.intensity) &&
        Object.keys(value.action).length === 2
      ) {
        return {
          type: 'game_action',
          action: { type: 'set_tod_intensity', intensity: value.action.intensity as TruthOrDareIntensityFilter },
        };
      }
      if (
        value.action.type === 'flick_pen' &&
        typeof value.action.contactOffset === 'number' &&
        Number.isFinite(value.action.contactOffset) &&
        value.action.contactOffset >= -1 &&
        value.action.contactOffset <= 1 &&
        typeof value.action.angle === 'number' &&
        Number.isFinite(value.action.angle) &&
        typeof value.action.power === 'number' &&
        Number.isFinite(value.action.power) &&
        value.action.power >= 0.1 &&
        value.action.power <= 1
      ) {
        return {
          type: 'game_action',
          action: {
            type: 'flick_pen',
            contactOffset: value.action.contactOffset,
            angle: value.action.angle,
            power: value.action.power,
          },
        };
      }
      if (
        value.action.type === 'select_pen_skin' &&
        typeof value.action.skin === 'string' &&
        PEN_FIGHT_SKINS_SET.has(value.action.skin) &&
        Object.keys(value.action).length === 2
      ) {
        return {
          type: 'game_action',
          action: { type: 'select_pen_skin', skin: value.action.skin as PenFightSkin },
        };
      }
      return null;
    default:
      return null;
  }
}

export type LudoGameViewShape = {
  readonly rootType: string;
  readonly rootKeys: readonly string[];
  readonly players: string;
  readonly tokens: readonly string[] | string;
  readonly diceValue: string;
  readonly legalTokenIndices: string;
  readonly viewerPlayerId: string;
};

export type LudoGameViewParseResult =
  | { readonly ok: true; readonly value: LudoPublicView; readonly shape: LudoGameViewShape }
  | {
      readonly ok: false;
      readonly message: string;
      readonly issues: readonly string[];
      readonly shape: LudoGameViewShape;
    };

/** Validate the untrusted personalized game view before any scene/UI code reads it. */
export function parseLudoGameView(value: unknown): LudoGameViewParseResult {
  const record = isRecord(value) ? value : null;
  const issues: string[] = [];
  const hasField = (field: string) => Boolean(record && Object.prototype.hasOwnProperty.call(record, field));

  if (!record) {
    issues.push('game view must be a JSON object');
  } else {
    if (!hasField('players')) issues.push('players: missing field');
    else if (!Array.isArray(record.players)) issues.push('players: expected an array');
    else {
      record.players.forEach((player, playerIndex) => {
        if (!isRecord(player)) {
          issues.push(`players[${playerIndex}]: expected an object`);
          return;
        }
        if (!Object.prototype.hasOwnProperty.call(player, 'tokens')) {
          issues.push(`players[${playerIndex}].tokens: missing field`);
        } else if (!Array.isArray(player.tokens)) {
          issues.push(`players[${playerIndex}].tokens: expected an array`);
        } else if (!player.tokens.every((token) => typeof token === 'number' && Number.isSafeInteger(token))) {
          issues.push(`players[${playerIndex}].tokens: expected integer token positions`);
        }
        if (typeof player.id !== 'string') issues.push(`players[${playerIndex}].id: expected a string`);
      });
    }

    if (!hasField('diceValue')) issues.push('diceValue: missing field');
    else if (
      record.diceValue !== null &&
      (typeof record.diceValue !== 'number' ||
        !Number.isInteger(record.diceValue) ||
        record.diceValue < 1 ||
        record.diceValue > 6)
    )
      issues.push('diceValue: expected null or an integer from 1 to 6');

    if (!hasField('legalTokenIndices')) issues.push('legalTokenIndices: missing field');
    else if (
      !Array.isArray(record.legalTokenIndices) ||
      !record.legalTokenIndices.every((index) => Number.isSafeInteger(index) && index >= 0 && index < 4)
    )
      issues.push('legalTokenIndices: expected an array of token indices from 0 to 3');

    // Spectator snapshots may omit this player-only identity or explicitly set it to null.
    if (hasField('viewerPlayerId') && record.viewerPlayerId !== null && typeof record.viewerPlayerId !== 'string') {
      issues.push('viewerPlayerId: expected a string or null');
    }

    if (hasField('ruleset') && record.ruleset !== 'classic' && record.ruleset !== 'quick_clash') {
      issues.push('ruleset: expected classic or quick_clash');
    }
    if (typeof record.currentPlayerId !== 'string') issues.push('currentPlayerId: expected a string');
    if (typeof record.phase !== 'string') issues.push('phase: expected a string');
  }

  const shape = {
    rootType: Array.isArray(value) ? 'array' : value === null ? 'null' : typeof value,
    rootKeys: record ? Object.keys(record).sort() : [],
    players: record && Array.isArray(record.players) ? `array(${record.players.length})` : typeof record?.players,
    tokens:
      record && Array.isArray(record.players)
        ? record.players.map((player) =>
            isRecord(player) ? (Array.isArray(player.tokens) ? 'array' : typeof player.tokens) : 'invalid-player',
          )
        : 'unavailable',
    diceValue: record && hasField('diceValue') ? String(record.diceValue) : 'missing',
    legalTokenIndices:
      record && hasField('legalTokenIndices')
        ? Array.isArray(record.legalTokenIndices)
          ? 'array'
          : typeof record.legalTokenIndices
        : 'missing',
    viewerPlayerId: record && hasField('viewerPlayerId') ? typeof record.viewerPlayerId : 'missing',
  };

  if (issues.length > 0) {
    const message = `Invalid game view: ${issues.join('; ')}`;
    return { ok: false, message, issues, shape };
  }
  return { ok: true, value: value as LudoPublicView, shape };
}

export type UnoGameViewParseResult =
  | { readonly ok: true; readonly value: UnoPublicView }
  | { readonly ok: false; readonly message: string; readonly issues: readonly string[] };

/** Validate an untrusted UNO game view payload before rendering in the client. */
export function parseUnoGameView(value: unknown): UnoGameViewParseResult {
  const record = isRecord(value) ? value : null;
  const issues: string[] = [];

  if (!record) {
    issues.push('game view must be a JSON object');
  } else {
    if (record.gameId !== 'uno') issues.push('gameId: expected "uno"');
    if (!Array.isArray(record.players)) {
      issues.push('players: expected an array');
    } else {
      record.players.forEach((player, idx) => {
        if (!isRecord(player)) {
          issues.push(`players[${idx}]: expected an object`);
          return;
        }
        if (typeof player.id !== 'string') issues.push(`players[${idx}].id: expected a string`);
        if (typeof player.cardCount !== 'number' || !Number.isSafeInteger(player.cardCount) || player.cardCount < 0) {
          issues.push(`players[${idx}].cardCount: expected a non-negative integer`);
        }
      });
    }
    if (!Array.isArray(record.viewerHand)) issues.push('viewerHand: expected an array');
    if (!Array.isArray(record.legalCardIds)) issues.push('legalCardIds: expected an array');
    if (!isRecord(record.topDiscard) || typeof record.topDiscard.id !== 'string') {
      issues.push('topDiscard: expected a valid card object');
    }
    if (typeof record.activeColor !== 'string' || !UNO_COLORS_SET.has(record.activeColor)) {
      issues.push('activeColor: expected red, yellow, green, or blue');
    }
    if (record.direction !== 1 && record.direction !== -1) {
      issues.push('direction: expected 1 or -1');
    }
    if (typeof record.currentPlayerId !== 'string') issues.push('currentPlayerId: expected a string');
    if (typeof record.phase !== 'string') issues.push('phase: expected a string');
    if (record.viewerPlayerId !== null && typeof record.viewerPlayerId !== 'string') {
      issues.push('viewerPlayerId: expected a string or null');
    }
  }

  if (issues.length > 0) {
    return { ok: false, message: `Invalid UNO game view: ${issues.join('; ')}`, issues };
  }
  return { ok: true, value: value as UnoPublicView };
}

export type CarromGameViewParseResult =
  | { readonly ok: true; readonly value: CarromPublicView }
  | { readonly ok: false; readonly message: string; readonly issues: readonly string[] };

/** Validate an untrusted Carrom game view payload before rendering in the client. */
export function parseCarromGameView(value: unknown): CarromGameViewParseResult {
  const record = isRecord(value) ? value : null;
  const issues: string[] = [];

  if (!record) {
    issues.push('game view must be a JSON object');
  } else {
    if (record.gameId !== 'carrom') issues.push('gameId: expected "carrom"');
    if (record.ruleset !== 'classic' && record.ruleset !== 'freestyle') {
      issues.push('ruleset: expected classic or freestyle');
    }
    if (!Array.isArray(record.players) || (record.players.length !== 2 && record.players.length !== 4)) {
      issues.push('players: expected an array of 2 or 4 players');
    } else {
      record.players.forEach((player, idx) => {
        if (!isRecord(player)) {
          issues.push(`players[${idx}]: expected an object`);
          return;
        }
        if (typeof player.id !== 'string') issues.push(`players[${idx}].id: expected a string`);
      });
    }
    if (!Array.isArray(record.pieces)) {
      issues.push('pieces: expected an array');
    } else {
      record.pieces.forEach((piece, idx) => {
        if (
          !isRecord(piece) ||
          typeof piece.id !== 'string' ||
          typeof piece.x !== 'number' ||
          typeof piece.y !== 'number'
        ) {
          issues.push(`pieces[${idx}]: expected a valid piece object`);
        }
      });
    }
    if (!isRecord(record.queenState) || typeof record.queenState.status !== 'string') {
      issues.push('queenState: expected a valid queen state');
    }
    if (typeof record.currentPlayerIndex !== 'number' || !Number.isSafeInteger(record.currentPlayerIndex)) {
      issues.push('currentPlayerIndex: expected an integer');
    }
    if (record.phase !== 'awaiting_shot' && record.phase !== 'finished') {
      issues.push('phase: expected awaiting_shot or finished');
    }
  }

  if (issues.length > 0) {
    return { ok: false, message: `Invalid Carrom game view: ${issues.join('; ')}`, issues };
  }
  return { ok: true, value: value as CarromPublicView };
}

export type ConversationCardsGameViewParseResult =
  | { readonly ok: true; readonly value: ConversationCardsPublicView }
  | { readonly ok: false; readonly message: string; readonly issues: readonly string[] };

/** Validate an untrusted Conversation Cards game view payload before rendering in the client. */
export function parseConversationCardsGameView(value: unknown): ConversationCardsGameViewParseResult {
  const record = isRecord(value) ? value : null;
  const issues: string[] = [];

  if (!record) {
    issues.push('game view must be a JSON object');
  } else {
    if (record.gameId !== 'conversation_cards') issues.push('gameId: expected "conversation_cards"');
    if (record.ruleset !== 'group_discussion' && record.ruleset !== 'round_robin') {
      issues.push('ruleset: expected group_discussion or round_robin');
    }
    if (typeof record.packId !== 'string' || !CONVERSATION_PACKS_SET.has(record.packId)) {
      issues.push('packId: expected a valid conversation pack');
    }
    if (typeof record.intensity !== 'string' || !CONVERSATION_INTENSITIES_SET.has(record.intensity)) {
      issues.push('intensity: expected a valid intensity filter');
    }
    if (!Array.isArray(record.players) || record.players.length < 2 || record.players.length > 10) {
      issues.push('players: expected an array of 2 to 10 players');
    } else {
      record.players.forEach((player, idx) => {
        if (!isRecord(player) || typeof player.id !== 'string') {
          issues.push(`players[${idx}]: expected a valid player object`);
        }
      });
    }
    if (record.currentCard !== null) {
      if (
        !isRecord(record.currentCard) ||
        typeof record.currentCard.id !== 'string' ||
        typeof record.currentCard.prompt !== 'string'
      ) {
        issues.push('currentCard: expected null or a valid card object');
      }
    }
    if (record.phase !== 'discussing' && record.phase !== 'finished') {
      issues.push('phase: expected discussing or finished');
    }
  }

  if (issues.length > 0) {
    return { ok: false, message: `Invalid Conversation Cards game view: ${issues.join('; ')}`, issues };
  }
  return { ok: true, value: value as ConversationCardsPublicView };
}

export type ScribbleGameViewParseResult =
  | { readonly ok: true; readonly value: ScribblePublicView }
  | { readonly ok: false; readonly message: string; readonly issues: readonly string[] };

/** Validate an untrusted Scribble game view payload before rendering in the client. */
export function parseScribbleGameView(value: unknown): ScribbleGameViewParseResult {
  const record = isRecord(value) ? value : null;
  const issues: string[] = [];

  if (!record) {
    issues.push('game view must be a JSON object');
  } else {
    if (record.gameId !== 'scribble') issues.push('gameId: expected "scribble"');
    if (record.ruleset !== 'classic' && record.ruleset !== 'indian_mix') {
      issues.push('ruleset: expected classic or indian_mix');
    }
    if (!Array.isArray(record.players) || record.players.length < 2 || record.players.length > 10) {
      issues.push('players: expected an array of 2 to 10 players');
    } else {
      record.players.forEach((player, idx) => {
        if (!isRecord(player) || typeof player.id !== 'string' || typeof player.score !== 'number') {
          issues.push(`players[${idx}]: expected a valid player object`);
        }
      });
    }
    if (!Array.isArray(record.strokes)) issues.push('strokes: expected an array');
    if (!Array.isArray(record.guesses)) issues.push('guesses: expected an array');
    if (!Array.isArray(record.wordChoices)) issues.push('wordChoices: expected an array');
    if (typeof record.currentPlayerId !== 'string') issues.push('currentPlayerId: expected a string');
    if (
      record.phase !== 'choosing_word' &&
      record.phase !== 'drawing' &&
      record.phase !== 'round_summary' &&
      record.phase !== 'finished'
    ) {
      issues.push('phase: expected choosing_word, drawing, round_summary, or finished');
    }
  }

  if (issues.length > 0) {
    return { ok: false, message: `Invalid Scribble game view: ${issues.join('; ')}`, issues };
  }
  return { ok: true, value: value as ScribblePublicView };
}

export type GuessThePersonGameViewParseResult =
  | { readonly ok: true; readonly value: GuessThePersonPublicView }
  | { readonly ok: false; readonly message: string; readonly issues: readonly string[] };

/** Validate an untrusted Guess the Person game view payload before rendering in the client. */
export function parseGuessThePersonGameView(value: unknown): GuessThePersonGameViewParseResult {
  const record = isRecord(value) ? value : null;
  const issues: string[] = [];

  if (!record) {
    issues.push('game view must be a JSON object');
  } else {
    if (record.gameId !== 'guess_the_person') issues.push('gameId: expected "guess_the_person"');
    if (record.ruleset !== 'classic') issues.push('ruleset: expected classic');
    if (!Array.isArray(record.players) || record.players.length !== 2) {
      issues.push('players: expected an array of 2 players');
    } else {
      record.players.forEach((player, idx) => {
        if (!isRecord(player) || typeof player.id !== 'string') {
          issues.push(`players[${idx}]: expected a valid player object`);
        }
      });
    }
    if (!Array.isArray(record.characters) || record.characters.length === 0) {
      issues.push('characters: expected a non-empty array');
    }
    if (!Array.isArray(record.viewerFlippedIds)) issues.push('viewerFlippedIds: expected an array');
    if (!Array.isArray(record.questionLog)) issues.push('questionLog: expected an array');
    if (typeof record.currentPlayerId !== 'string') issues.push('currentPlayerId: expected a string');
    if (record.phase !== 'choosing_secret' && record.phase !== 'playing' && record.phase !== 'finished') {
      issues.push('phase: expected choosing_secret, playing, or finished');
    }
    if (record.turnStage !== 'ask_or_guess' && record.turnStage !== 'answer_question') {
      issues.push('turnStage: expected ask_or_guess or answer_question');
    }
  }

  if (issues.length > 0) {
    return { ok: false, message: `Invalid Guess the Person game view: ${issues.join('; ')}`, issues };
  }
  return { ok: true, value: value as GuessThePersonPublicView };
}

export type DartsGameViewParseResult =
  | { readonly ok: true; readonly value: DartsPublicView }
  | { readonly ok: false; readonly message: string; readonly issues: readonly string[] };

/** Validate an untrusted Darts game view payload before rendering in the client. */
export function parseDartsGameView(value: unknown): DartsGameViewParseResult {
  const record = isRecord(value) ? value : null;
  const issues: string[] = [];

  if (!record) {
    issues.push('game view must be a JSON object');
  } else {
    if (record.gameId !== 'darts') issues.push('gameId: expected "darts"');
    if (record.ruleset !== '301' && record.ruleset !== '501' && record.ruleset !== 'high_score') {
      issues.push('ruleset: expected 301, 501, or high_score');
    }
    if (!Array.isArray(record.players) || record.players.length !== 2) {
      issues.push('players: expected an array of 2 players');
    } else {
      record.players.forEach((player, idx) => {
        if (!isRecord(player) || typeof player.id !== 'string' || typeof player.score !== 'number') {
          issues.push(`players[${idx}]: expected a valid player object`);
        }
      });
    }
    if (!Array.isArray(record.currentTurnThrows)) issues.push('currentTurnThrows: expected an array');
    if (!Array.isArray(record.recentThrows)) issues.push('recentThrows: expected an array');
    if (typeof record.currentPlayerId !== 'string') issues.push('currentPlayerId: expected a string');
    if (record.phase !== 'playing' && record.phase !== 'finished') {
      issues.push('phase: expected playing or finished');
    }
  }

  if (issues.length > 0) {
    return { ok: false, message: `Invalid Darts game view: ${issues.join('; ')}`, issues };
  }
  return { ok: true, value: value as DartsPublicView };
}

export type TruthOrDareGameViewParseResult =
  | { readonly ok: true; readonly value: TruthOrDarePublicView }
  | { readonly ok: false; readonly message: string; readonly issues: readonly string[] };

/** Validate an untrusted Truth or Dare game view payload before rendering in the client. */
export function parseTruthOrDareGameView(value: unknown): TruthOrDareGameViewParseResult {
  const record = isRecord(value) ? value : null;
  const issues: string[] = [];

  if (!record) {
    issues.push('game view must be a JSON object');
  } else {
    if (record.gameId !== 'truth_or_dare') issues.push('gameId: expected "truth_or_dare"');
    if (record.ruleset !== 'round_robin') issues.push('ruleset: expected round_robin');
    if (typeof record.intensity !== 'string' || !TOD_INTENSITY_FILTERS_SET.has(record.intensity)) {
      issues.push('intensity: expected all, light, medium, or spicy');
    }
    if (!Array.isArray(record.players) || record.players.length < 2 || record.players.length > 10) {
      issues.push('players: expected an array of 2 to 10 players');
    } else {
      record.players.forEach((player, idx) => {
        if (
          !isRecord(player) ||
          typeof player.id !== 'string' ||
          typeof player.passTokensRemaining !== 'number' ||
          !Number.isSafeInteger(player.passTokensRemaining) ||
          player.passTokensRemaining < 0 ||
          typeof player.consecutiveTruths !== 'number' ||
          !Number.isSafeInteger(player.consecutiveTruths) ||
          player.consecutiveTruths < 0
        ) {
          issues.push(`players[${idx}]: expected a valid player object`);
        }
      });
    }
    if (record.phase !== 'choosing_type' && record.phase !== 'awaiting_completion' && record.phase !== 'finished') {
      issues.push('phase: expected choosing_type, awaiting_completion, or finished');
    }
    if (typeof record.currentPlayerId !== 'string') issues.push('currentPlayerId: expected a string');
    if (record.currentPrompt !== null) {
      if (
        !isRecord(record.currentPrompt) ||
        typeof record.currentPrompt.id !== 'string' ||
        typeof record.currentPrompt.prompt !== 'string' ||
        !TOD_PROMPT_TYPES_SET.has(String(record.currentPrompt.type)) ||
        !TOD_INTENSITIES_SET.has(String(record.currentPrompt.intensity))
      ) {
        issues.push('currentPrompt: expected null or a valid prompt object');
      }
    }
    if (record.currentAnswer !== null) {
      if (
        !isRecord(record.currentAnswer) ||
        typeof record.currentAnswer.playerId !== 'string' ||
        (record.currentAnswer.mode !== 'text' && record.currentAnswer.mode !== 'voice') ||
        (record.currentAnswer.text !== null && typeof record.currentAnswer.text !== 'string') ||
        typeof record.currentAnswer.hidden !== 'boolean'
      ) {
        issues.push('currentAnswer: expected null or a valid answer object');
      }
    }
    if (!Array.isArray(record.completedConfirmationIds)) {
      issues.push('completedConfirmationIds: expected an array');
    }
    if (
      typeof record.confirmationsRequired !== 'number' ||
      !Number.isSafeInteger(record.confirmationsRequired) ||
      record.confirmationsRequired < 1
    ) {
      issues.push('confirmationsRequired: expected a positive integer');
    }
  }

  if (issues.length > 0) {
    return { ok: false, message: `Invalid Truth or Dare game view: ${issues.join('; ')}`, issues };
  }
  return { ok: true, value: value as TruthOrDarePublicView };
}

export type PenFightGameViewParseResult =
  | { readonly ok: true; readonly value: PenFightPublicView }
  | { readonly ok: false; readonly message: string; readonly issues: readonly string[] };

/** Validate an untrusted Pen Fight game view payload before rendering in the client. */
export function parsePenFightGameView(value: unknown): PenFightGameViewParseResult {
  const record = isRecord(value) ? value : null;
  const issues: string[] = [];

  if (!record) {
    issues.push('game view must be a JSON object');
  } else {
    if (record.gameId !== 'pen_fight') issues.push('gameId: expected "pen_fight"');
    if (record.ruleset !== 'best_of_3' && record.ruleset !== 'best_of_5') {
      issues.push('ruleset: expected best_of_3 or best_of_5');
    }
    if (!Array.isArray(record.players) || record.players.length < 2 || record.players.length > 4) {
      issues.push('players: expected an array of 2 to 4 players');
    } else {
      record.players.forEach((player, idx) => {
        if (
          !isRecord(player) ||
          typeof player.id !== 'string' ||
          typeof player.seat !== 'number' ||
          typeof player.roundWins !== 'number' ||
          typeof player.skin !== 'string' ||
          !PEN_FIGHT_SKINS_SET.has(player.skin)
        ) {
          issues.push(`players[${idx}]: expected a valid player object`);
        }
      });
    }
    if (!Array.isArray(record.pens) || record.pens.length < 2 || record.pens.length > 4) {
      issues.push('pens: expected an array of 2 to 4 pens');
    } else {
      record.pens.forEach((pen, idx) => {
        if (
          !isRecord(pen) ||
          typeof pen.playerId !== 'string' ||
          typeof pen.x !== 'number' ||
          typeof pen.y !== 'number' ||
          typeof pen.angle !== 'number' ||
          typeof pen.onDesk !== 'boolean'
        ) {
          issues.push(`pens[${idx}]: expected a valid pen state`);
        }
      });
    }
    if (typeof record.currentPlayerId !== 'string') issues.push('currentPlayerId: expected a string');
    if (record.phase !== 'playing' && record.phase !== 'finished') {
      issues.push('phase: expected playing or finished');
    }
  }

  if (issues.length > 0) {
    return { ok: false, message: `Invalid Pen Fight game view: ${issues.join('; ')}`, issues };
  }
  return { ok: true, value: value as PenFightPublicView };
}

export type {
  CarromEvent,
  ConversationCardsEvent,
  DartsEvent,
  GuessThePersonEvent,
  LudoEvent,
  PenFightEvent,
  ScribbleEvent,
  TruthOrDareEvent,
  UnoEvent,
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
