export type UnoColor = 'red' | 'yellow' | 'green' | 'blue';

export const UNO_COLORS: readonly UnoColor[] = ['red', 'yellow', 'green', 'blue'] as const;

export type UnoCardColor = UnoColor | 'wild';

export type UnoNumberValue = '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9';

export type UnoActionValue = 'skip' | 'reverse' | 'draw_two';

export type UnoWildValue = 'wild' | 'wild_draw_four';

export type UnoCardValue = UnoNumberValue | UnoActionValue | UnoWildValue;

export interface UnoCard {
  readonly id: string;
  readonly color: UnoCardColor;
  readonly value: UnoCardValue;
}

export type UnoDirection = 1 | -1;

export type UnoPhase = 'awaiting_play' | 'awaiting_drawn_decision' | 'finished';

export type UnoPendingDrawTier = 'draw_two' | 'wild_draw_four';

export interface UnoPendingDraw {
  readonly count: number;
  readonly tier: UnoPendingDrawTier;
}

export interface UnoPlayer {
  readonly id: string;
}

export interface UnoOptions {
  readonly players: readonly UnoPlayer[];
  /** Injected random source returning values in [0, 1) for initial deck shuffle. */
  readonly rng: () => number;
}

export interface UnoPlayerStats {
  readonly cardsPlayed: number;
  readonly cardsDrawn: number;
  readonly skipsInflicted: number;
  readonly drawPenaltiesInflicted: number;
  readonly unoCalls: number;
}

export interface UnoState {
  readonly players: readonly UnoPlayer[];
  /** Private per-player hands, parallel to `players`. Never broadcast directly. */
  readonly hands: readonly (readonly UnoCard[])[];
  /** Face-down draw pile; index 0 is the next card to draw. */
  readonly drawPile: readonly UnoCard[];
  /** Face-up discard pile; the last element is the top discard card. */
  readonly discardPile: readonly UnoCard[];
  readonly activeColor: UnoColor;
  readonly direction: UnoDirection;
  readonly currentPlayerIndex: number;
  readonly phase: UnoPhase;
  readonly pendingDraw: UnoPendingDraw | null;
  /** Set only during `awaiting_drawn_decision` to identify the single playable drawn card. */
  readonly drawnCardId: string | null;
  readonly stats: readonly UnoPlayerStats[];
  readonly winnerId: string | null;
}

export type UnoAction =
  | {
      readonly type: 'play_card';
      readonly playerId: string;
      readonly cardId: string;
      readonly chosenColor?: UnoColor;
    }
  | {
      readonly type: 'draw_card';
      readonly playerId: string;
    }
  | {
      readonly type: 'pass_turn';
      readonly playerId: string;
    };

export type UnoEvent =
  | {
      readonly type: 'card_played';
      readonly playerId: string;
      readonly card: UnoCard;
      readonly chosenColor?: UnoColor;
    }
  | {
      readonly type: 'cards_drawn';
      readonly playerId: string;
      readonly count: number;
      readonly reason: 'voluntary' | 'penalty';
    }
  | {
      readonly type: 'turn_passed';
      readonly playerId: string;
    }
  | {
      readonly type: 'player_skipped';
      readonly skippedPlayerId: string;
      readonly byPlayerId: string;
    }
  | {
      readonly type: 'direction_reversed';
      readonly direction: UnoDirection;
      readonly actedAsSkip: boolean;
    }
  | {
      readonly type: 'deck_reshuffled';
      readonly cardCount: number;
    }
  | {
      readonly type: 'uno_shouted';
      readonly playerId: string;
    }
  | {
      readonly type: 'turn_changed';
      readonly fromPlayerId: string;
      readonly toPlayerId: string;
    }
  | {
      readonly type: 'game_won';
      readonly playerId: string;
    };

export interface UnoPublicPlayerView {
  readonly id: string;
  readonly cardCount: number;
  readonly hasUno: boolean;
  readonly stats: UnoPlayerStats;
}

export interface UnoPublicView {
  readonly gameId: 'uno';
  /** Null in spectator payloads that do not identify a seated viewer. */
  readonly viewerPlayerId: string | null;
  readonly players: readonly UnoPublicPlayerView[];
  /** Contains only the viewer's own cards; always empty for spectators. */
  readonly viewerHand: readonly UnoCard[];
  /** Legal card IDs for the active player; empty for non-active viewers and spectators. */
  readonly legalCardIds: readonly string[];
  readonly canDraw: boolean;
  readonly canPass: boolean;
  /** Visible only to the active player while deciding whether to play or pass a drawn card. */
  readonly drawnCardId: string | null;
  readonly topDiscard: UnoCard;
  readonly discardCount: number;
  readonly drawPileCount: number;
  readonly activeColor: UnoColor;
  readonly direction: UnoDirection;
  readonly currentPlayerId: string;
  readonly phase: UnoPhase;
  readonly pendingDraw: UnoPendingDraw | null;
  readonly winnerId: string | null;
}

export interface UnoStanding {
  readonly playerId: string;
  readonly cardsRemaining: number;
  readonly handPoints: number;
}

export interface UnoResult {
  readonly winnerId: string;
  readonly standings: readonly UnoStanding[];
  readonly stats: readonly ({ readonly playerId: string } & UnoPlayerStats)[];
}

export type UnoErrorCode =
  | 'INVALID_PLAYERS'
  | 'UNKNOWN_PLAYER'
  | 'NOT_YOUR_TURN'
  | 'GAME_FINISHED'
  | 'INVALID_ACTION'
  | 'INVALID_COLOR'
  | 'INVALID_RANDOM_SOURCE';

export class UnoRuleError extends Error {
  readonly code: UnoErrorCode;

  constructor(code: UnoErrorCode, message: string) {
    super(message);
    this.name = 'UnoRuleError';
    this.code = code;
  }
}
