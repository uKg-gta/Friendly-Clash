export const PEN_FIGHT_RULESETS = ['best_of_3', 'best_of_5'] as const;
export type PenFightRuleset = (typeof PEN_FIGHT_RULESETS)[number];
export const DEFAULT_PEN_FIGHT_RULESET: PenFightRuleset = 'best_of_3';

export const PEN_FIGHT_SKINS = ['ballpoint', 'gel', 'fountain', 'heavy_metal'] as const;
export type PenFightSkin = (typeof PEN_FIGHT_SKINS)[number];

export const PEN_FIGHT_MIN_PLAYERS = 2;
export const PEN_FIGHT_MAX_PLAYERS = 4;

export const PEN_FIGHT_DESK = {
  halfWidth: 1,
  halfHeight: 0.65,
} as const;

export const PEN_FIGHT_PEN = {
  halfLength: 0.22,
  radius: 0.036,
  mass: 1,
  inertia: 0.017,
} as const;

export interface PenFightPlayerInput {
  readonly id: string;
  readonly skin?: PenFightSkin;
}

export interface PenFightOptions {
  readonly players: readonly PenFightPlayerInput[];
  readonly ruleset?: PenFightRuleset;
}

export interface PenFightPenState {
  readonly playerId: string;
  readonly skin: PenFightSkin;
  readonly x: number;
  readonly y: number;
  readonly angle: number;
  readonly vx: number;
  readonly vy: number;
  readonly omega: number;
  readonly onDesk: boolean;
  readonly fellAtStep: number | null;
}

export interface PenFightReplayPen {
  readonly playerId: string;
  readonly x: number;
  readonly y: number;
  readonly angle: number;
  readonly onDesk: boolean;
}

export interface PenFightReplayFrame {
  readonly step: number;
  readonly pens: readonly PenFightReplayPen[];
}

export interface PenFightFlickSummary {
  readonly sequence: number;
  readonly flickedBy: string;
  readonly contactOffset: number;
  readonly angle: number;
  readonly power: number;
  readonly collisions: number;
  readonly knockedOffIds: readonly string[];
  readonly frames: readonly PenFightReplayFrame[];
}

export interface PenFightPlayerStats {
  readonly playerId: string;
  readonly flicks: number;
  readonly knockoffs: number;
  readonly selfFalls: number;
  readonly roundsWon: number;
}

export type PenFightPhase = 'playing' | 'finished';

export interface PenFightPlayer {
  readonly id: string;
  readonly seat: number;
  readonly skin: PenFightSkin;
  readonly roundWins: number;
}

export interface PenFightState {
  readonly gameId: 'pen_fight';
  readonly ruleset: PenFightRuleset;
  readonly targetWins: number;
  readonly phase: PenFightPhase;
  readonly roundNumber: number;
  readonly turnNumber: number;
  readonly players: readonly PenFightPlayer[];
  readonly currentPlayerIndex: number;
  readonly roundStarterIndex: number;
  readonly pens: readonly PenFightPenState[];
  readonly lastFlick: PenFightFlickSummary | null;
  readonly lastRoundWinnerId: string | null;
  readonly winnerId: string | null;
  readonly stats: readonly PenFightPlayerStats[];
}

export interface PenFightPublicView {
  readonly gameId: 'pen_fight';
  readonly ruleset: PenFightRuleset;
  readonly targetWins: number;
  readonly phase: PenFightPhase;
  readonly roundNumber: number;
  readonly turnNumber: number;
  readonly players: readonly PenFightPlayer[];
  readonly currentPlayerId: string;
  readonly pens: readonly PenFightPenState[];
  readonly lastFlick: PenFightFlickSummary | null;
  readonly lastRoundWinnerId: string | null;
  readonly winnerId: string | null;
  readonly stats: readonly PenFightPlayerStats[];
}

export interface PenFightStanding {
  readonly playerId: string;
  readonly placement: number;
  readonly roundWins: number;
  readonly knockoffs: number;
  readonly flicks: number;
}

export interface PenFightResult {
  readonly winnerId: string | null;
  readonly ruleset: PenFightRuleset;
  readonly standings: readonly PenFightStanding[];
  readonly stats: readonly PenFightPlayerStats[];
}

export type PenFightAction =
  | {
      readonly type: 'flick_pen';
      readonly playerId: string;
      readonly contactOffset: number;
      readonly angle: number;
      readonly power: number;
    }
  | {
      readonly type: 'select_pen_skin';
      readonly playerId: string;
      readonly skin: PenFightSkin;
    };

export type PenFightEvent =
  | {
      readonly type: 'pen_flicked';
      readonly playerId: string;
      readonly contactOffset: number;
      readonly angle: number;
      readonly power: number;
      readonly collisions: number;
    }
  | { readonly type: 'pen_collided'; readonly count: number }
  | { readonly type: 'pen_knocked_off'; readonly playerId: string; readonly byPlayerId: string }
  | { readonly type: 'pen_skin_selected'; readonly playerId: string; readonly skin: PenFightSkin }
  | { readonly type: 'round_won'; readonly roundNumber: number; readonly winnerId: string }
  | { readonly type: 'round_draw'; readonly roundNumber: number }
  | { readonly type: 'match_finished'; readonly winnerId: string };

export type PenFightErrorCode =
  | 'INVALID_PLAYER_COUNT'
  | 'DUPLICATE_PLAYER'
  | 'GAME_FINISHED'
  | 'NOT_YOUR_TURN'
  | 'INVALID_FLICK'
  | 'INVALID_SKIN'
  | 'PEN_OFF_DESK'
  | 'PLAYER_NOT_FOUND';

export class PenFightRuleError extends Error {
  readonly code: PenFightErrorCode;

  constructor(code: PenFightErrorCode, message: string) {
    super(message);
    this.name = 'PenFightRuleError';
    this.code = code;
  }
}
