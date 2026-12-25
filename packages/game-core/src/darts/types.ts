export const DARTS_RULESETS = ['301', '501', 'high_score'] as const;
export type DartsRuleset = (typeof DARTS_RULESETS)[number];
export const DEFAULT_DARTS_RULESET: DartsRuleset = '301';

export const DARTS_WEDGE_ORDER = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5] as const;

export const DARTS_PER_TURN = 3;
export const DARTS_HIGH_SCORE_ROUNDS = 3;
export const DARTS_MAX_RECENT_THROWS = 12;

export const DARTS_RADII = {
  bullseye: 0.06,
  outerBull: 0.14,
  singleInner: 0.56,
  triple: 0.64,
  singleOuter: 0.92,
  double: 1.0,
} as const;

export type DartsRing = 'bullseye' | 'outer_bull' | 'single_inner' | 'triple' | 'single_outer' | 'double' | 'miss';
export type DartsPhase = 'playing' | 'finished';

export interface DartsHitResult {
  readonly segment: number;
  readonly multiplier: 0 | 1 | 2 | 3;
  readonly ring: DartsRing;
  readonly points: number;
  readonly label: string;
}

export interface DartsThrowRecord extends DartsHitResult {
  readonly id: number;
  readonly playerId: string;
  readonly round: number;
  readonly dartNumber: 1 | 2 | 3;
  readonly aimX: number;
  readonly aimY: number;
  readonly landX: number;
  readonly landY: number;
  readonly accuracy: number;
  readonly busted: boolean;
}

export interface DartsPlayer {
  readonly id: string;
  readonly score: number;
  readonly dartsThrown: number;
  readonly turnStartScore: number;
}

export interface DartsPlayerStats {
  readonly playerId: string;
  readonly dartsThrown: number;
  readonly totalPoints: number;
  readonly bullseyes: number;
  readonly triples: number;
  readonly doubles: number;
  readonly busts: number;
  readonly highestTurn: number;
}

export interface DartsState {
  readonly gameId: 'darts';
  readonly ruleset: DartsRuleset;
  readonly phase: DartsPhase;
  readonly players: readonly DartsPlayer[];
  readonly currentPlayerIndex: number;
  readonly round: number;
  readonly maxRounds: number | null;
  readonly dartsLeftInTurn: number;
  readonly currentTurnThrows: readonly DartsThrowRecord[];
  readonly recentThrows: readonly DartsThrowRecord[];
  readonly nextThrowId: number;
  readonly winnerId: string | null;
  readonly isTie: boolean;
  readonly stats: readonly DartsPlayerStats[];
}

export interface DartsOptions {
  readonly players: readonly { readonly id: string }[];
  readonly ruleset?: DartsRuleset;
}

export type DartsAction = {
  readonly type: 'throw_dart';
  readonly playerId: string;
  readonly aimX: number;
  readonly aimY: number;
  readonly accuracy: number;
};

export type DartsEvent =
  | { readonly type: 'dart_thrown'; readonly throwRecord: DartsThrowRecord; readonly remainingScore: number }
  | { readonly type: 'turn_busted'; readonly playerId: string; readonly restoredScore: number }
  | {
      readonly type: 'turn_ended';
      readonly playerId: string;
      readonly turnTotal: number;
      readonly nextPlayerId: string;
    }
  | {
      readonly type: 'game_finished';
      readonly winnerId: string | null;
      readonly isTie: boolean;
      readonly finalScores: readonly { readonly playerId: string; readonly score: number }[];
    };

export interface DartsPublicPlayerView {
  readonly id: string;
  readonly score: number;
  readonly dartsThrown: number;
  readonly totalPoints: number;
  readonly highestTurn: number;
}

export interface DartsPublicView {
  readonly gameId: 'darts';
  readonly ruleset: DartsRuleset;
  readonly phase: DartsPhase;
  readonly players: readonly DartsPublicPlayerView[];
  readonly currentPlayerIndex: number;
  readonly currentPlayerId: string;
  readonly viewerPlayerId: string | null;
  readonly round: number;
  readonly maxRounds: number | null;
  readonly dartsLeftInTurn: number;
  readonly turnStartScore: number;
  readonly currentTurnThrows: readonly DartsThrowRecord[];
  readonly lastThrow: DartsThrowRecord | null;
  readonly recentThrows: readonly DartsThrowRecord[];
  readonly winnerId: string | null;
  readonly isTie: boolean;
}

export interface DartsStanding {
  readonly playerId: string;
  readonly placement: number;
  readonly score: number;
  readonly won: boolean;
}

export interface DartsResult {
  readonly winnerId: string | null;
  readonly isTie: boolean;
  readonly standings: readonly DartsStanding[];
  readonly stats: readonly DartsPlayerStats[];
}

export type DartsErrorCode =
  | 'INVALID_PLAYER_COUNT'
  | 'DUPLICATE_PLAYER'
  | 'INVALID_RULESET'
  | 'MATCH_FINISHED'
  | 'NOT_A_PLAYER'
  | 'NOT_YOUR_TURN'
  | 'INVALID_THROW_PARAMETERS';

export class DartsRuleError extends Error {
  readonly code: DartsErrorCode;

  constructor(code: DartsErrorCode, message: string) {
    super(message);
    this.name = 'DartsRuleError';
    this.code = code;
  }
}
