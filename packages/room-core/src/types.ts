import type {
  CarromEvent,
  CarromPublicView,
  CarromRuleset,
  CarromState,
  ConversationCardsEvent,
  ConversationCardsPublicView,
  ConversationCardsRuleset,
  ConversationCardsState,
  ConversationIntensityFilter,
  ConversationPackId,
  DartsEvent,
  DartsPublicView,
  DartsRuleset,
  DartsState,
  GuessThePersonEvent,
  GuessThePersonPublicView,
  GuessThePersonRuleset,
  GuessThePersonState,
  LudoEvent,
  LudoPlayerColor,
  LudoPublicView,
  LudoRuleset,
  LudoState,
  PenFightEvent,
  PenFightPublicView,
  PenFightRuleset,
  PenFightSkin,
  PenFightState,
  ScribbleEvent,
  ScribblePublicView,
  ScribbleRuleset,
  ScribbleState,
  ScribbleStroke,
  TruthOrDareEvent,
  TruthOrDareIntensity,
  TruthOrDareIntensityFilter,
  TruthOrDarePromptType,
  TruthOrDarePublicView,
  TruthOrDareRuleset,
  TruthOrDareState,
  UnoColor,
  UnoEvent,
  UnoPublicView,
  UnoState,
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

export type GameId =
  | 'ludo'
  | 'uno'
  | 'carrom'
  | 'conversation_cards'
  | 'scribble'
  | 'guess_the_person'
  | 'darts'
  | 'truth_or_dare'
  | 'pen_fight';
export const GAME_IDS: readonly GameId[] = [
  'ludo',
  'uno',
  'carrom',
  'conversation_cards',
  'scribble',
  'guess_the_person',
  'darts',
  'truth_or_dare',
  'pen_fight',
] as const;

export type RoomRuleset =
  | LudoRuleset
  | CarromRuleset
  | ConversationCardsRuleset
  | ScribbleRuleset
  | GuessThePersonRuleset
  | DartsRuleset
  | TruthOrDareRuleset
  | PenFightRuleset;

export interface PlayerIdentity {
  readonly userId: string;
  readonly username: string;
  readonly displayName: string;
}

export interface LobbyPlayer extends PlayerIdentity {
  readonly color: LudoPlayerColor;
  readonly ready: boolean;
  readonly connected: boolean;
}

export type RoomPhase = 'lobby' | 'playing' | 'finished';
export type PlayerLimit = 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10;
export type TurnTimerSeconds = 0 | 30 | 45 | 60 | 90;

export type RoomGameState =
  | LudoState
  | UnoState
  | CarromState
  | ConversationCardsState
  | ScribbleState
  | GuessThePersonState
  | DartsState
  | TruthOrDareState
  | PenFightState;
export type RoomGameEvent =
  | LudoEvent
  | UnoEvent
  | CarromEvent
  | ConversationCardsEvent
  | ScribbleEvent
  | GuessThePersonEvent
  | DartsEvent
  | TruthOrDareEvent
  | PenFightEvent;
export type RoomPublicView =
  | LudoPublicView
  | UnoPublicView
  | CarromPublicView
  | ConversationCardsPublicView
  | ScribblePublicView
  | GuessThePersonPublicView
  | DartsPublicView
  | TruthOrDarePublicView
  | PenFightPublicView;

export type RoomGameAction =
  | { readonly type: 'roll' }
  | { readonly type: 'move_token'; readonly tokenIndex: number }
  | { readonly type: 'play_card'; readonly cardId: string; readonly chosenColor?: UnoColor }
  | { readonly type: 'draw_card' }
  | { readonly type: 'pass_turn' }
  | { readonly type: 'shoot'; readonly strikerPos: number; readonly angle: number; readonly power: number }
  | { readonly type: 'next_card'; readonly expectedCardId?: string; readonly force?: boolean }
  | { readonly type: 'skip_card'; readonly expectedCardId?: string }
  | {
      readonly type: 'submit_answer';
      readonly text: string;
      readonly expectedCardId?: string;
      readonly expectedPromptId?: string;
    }
  | { readonly type: 'mark_spoken'; readonly expectedCardId?: string; readonly expectedPromptId?: string }
  | { readonly type: 'set_blind_reveal'; readonly enabled: boolean }
  | {
      readonly type: 'change_pack';
      readonly packId: ConversationPackId;
      readonly intensity?: ConversationIntensityFilter;
    }
  | { readonly type: 'end_session' }
  | { readonly type: 'choose_word'; readonly wordIndex: number }
  | { readonly type: 'draw_stroke'; readonly stroke: ScribbleStroke }
  | { readonly type: 'undo_stroke' }
  | { readonly type: 'clear_canvas' }
  | { readonly type: 'submit_guess'; readonly text: string }
  | { readonly type: 'advance_turn' }
  | { readonly type: 'select_secret'; readonly characterId: string }
  | { readonly type: 'ask_question'; readonly text: string }
  | { readonly type: 'answer_question'; readonly answer: 'yes' | 'no' }
  | { readonly type: 'toggle_flip'; readonly characterId: string }
  | { readonly type: 'guess_person'; readonly characterId: string }
  | { readonly type: 'throw_dart'; readonly aimX: number; readonly aimY: number; readonly accuracy: number }
  | { readonly type: 'choose_prompt_type'; readonly promptType: TruthOrDarePromptType }
  | { readonly type: 'pass_prompt'; readonly expectedPromptId?: string }
  | { readonly type: 'confirm_completed'; readonly expectedPromptId?: string; readonly force?: boolean }
  | {
      readonly type: 'add_custom_prompt';
      readonly promptType: TruthOrDarePromptType;
      readonly intensity: TruthOrDareIntensity;
      readonly text: string;
    }
  | { readonly type: 'set_tod_intensity'; readonly intensity: TruthOrDareIntensityFilter }
  | {
      readonly type: 'flick_pen';
      readonly contactOffset: number;
      readonly angle: number;
      readonly power: number;
    }
  | { readonly type: 'select_pen_skin'; readonly skin: PenFightSkin };

export type RoomSocialInteraction = 'wave' | 'nudge' | 'cheer' | 'taunt';

export type RoomSocialStickerId =
  | 'oh_nice'
  | 'are_yaar'
  | 'jaldi_karo'
  | 'bach_gaya'
  | 'badla_lunga'
  | 'maza_aa_gaya'
  | 'sach_bolo'
  | 'gg_respect';

export interface RoomSocialChatMessage {
  readonly id: number;
  readonly senderId: string;
  readonly senderName: string;
  readonly text: string;
  readonly sentAt: number;
}

export interface RoomSocialPrivacyState {
  readonly verified: boolean;
  readonly blockedUserIds: readonly string[];
  readonly updatedAt: number;
  readonly pending: boolean;
}

export interface RoomSocialState {
  readonly lifecycle: 'active' | 'terminal' | 'cleaned' | 'abandoned';
  readonly chatHistory: readonly RoomSocialChatMessage[];
  readonly nextChatId: number;
  readonly chatRateWindows: Readonly<Record<string, readonly number[]>>;
  readonly reactionRateWindows: Readonly<Record<string, readonly number[]>>;
  readonly interactionRateWindows: Readonly<Record<string, readonly number[]>>;
  readonly nudgeCooldowns: Readonly<Record<string, number>>;
  readonly privacyByUser: Readonly<Record<string, RoomSocialPrivacyState>>;
}

export interface RoomSnapshot {
  readonly matchId: string;
  readonly gameId?: GameId;
  readonly startedAt: number | null;
  readonly endedAt: number | null;
  readonly resultReason?: 'game_won' | 'turn_timeout_or_auto_play';
  readonly roomCode: string;
  readonly hostUserId: string;
  readonly phase: RoomPhase;
  readonly players: readonly LobbyPlayer[];
  readonly maxPlayers: PlayerLimit;
  readonly turnTimerSeconds: TurnTimerSeconds;
  readonly ruleset: RoomRuleset;
  readonly allowSpectators: boolean;
  readonly packId?: ConversationPackId;
  readonly intensity?: ConversationIntensityFilter;
  readonly todIntensity?: TruthOrDareIntensityFilter;
  readonly gameState: RoomGameState | null;
  readonly offlineUntil: Readonly<Record<string, number>>;
  readonly turnDeadlineAt: number | null;
  readonly social?: RoomSocialState;
}

export interface LobbyView {
  readonly gameId?: GameId;
  readonly roomCode: string;
  readonly hostUserId: string | null;
  readonly phase: RoomPhase;
  readonly players: readonly LobbyPlayer[];
  readonly maxPlayers: PlayerLimit;
  readonly turnTimerSeconds: TurnTimerSeconds;
  readonly ruleset: RoomRuleset;
  readonly allowSpectators: boolean;
  readonly packId?: ConversationPackId;
  readonly intensity?: ConversationIntensityFilter;
  readonly todIntensity?: TruthOrDareIntensityFilter;
}

export interface RoomAlarmResult {
  readonly snapshot: RoomSnapshot;
  readonly changed: boolean;
  readonly timedOutPlayerId: string | null;
  readonly events: readonly RoomGameEvent[];
}

export type RoomRuleCode =
  | 'ROOM_ALREADY_EXISTS'
  | 'RECONNECT_EXPIRED'
  | 'PLAYER_ALREADY_CONNECTED'
  | 'MATCH_ALREADY_STARTED'
  | 'ROOM_FULL'
  | 'NOT_IN_LOBBY'
  | 'NOT_ROOM_PLAYER'
  | 'NOT_ROOM_HOST'
  | 'NOT_ENOUGH_PLAYERS'
  | 'PLAYERS_NOT_READY'
  | 'INVALID_ROOM_OPTIONS'
  | 'SPECTATORS_DISABLED'
  | 'MATCH_NOT_STARTED';

export class RoomRuleError extends Error {
  readonly code: RoomRuleCode;

  constructor(code: RoomRuleCode, message: string) {
    super(message);
    this.name = 'RoomRuleError';
    this.code = code;
  }
}
