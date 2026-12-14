export type CarromRuleset = 'classic' | 'freestyle';

export const CARROM_RULESETS: readonly CarromRuleset[] = ['classic', 'freestyle'] as const;

export type CarromPieceType = 'white' | 'black' | 'queen';

export type CarromTeam = 0 | 1;

export type CarromPhase = 'awaiting_shot' | 'finished';

export interface CarromPiece {
  readonly id: string;
  readonly type: CarromPieceType;
  readonly x: number;
  readonly y: number;
}

export type CarromQueenState =
  | { readonly status: 'on_board' }
  | { readonly status: 'pending_cover'; readonly holderTeam: CarromTeam; readonly holderPlayerId: string }
  | { readonly status: 'covered'; readonly holderTeam: CarromTeam; readonly holderPlayerId: string };

export interface CarromPlayer {
  readonly id: string;
}

export interface CarromOptions {
  readonly players: readonly CarromPlayer[];
  readonly ruleset?: CarromRuleset;
  readonly targetScore?: number;
}

export interface CarromPlayerStats {
  readonly shotsTaken: number;
  readonly coinsPocketed: number;
  readonly queenCovered: number;
  readonly fouls: number;
  readonly pointsScored: number;
}

export interface CarromShotReplay {
  readonly turnNumber: number;
  readonly shooterId: string;
  readonly seat: number;
  readonly strikerPos: number;
  readonly angle: number;
  readonly power: number;
  readonly piecesBeforeShot: readonly CarromPiece[];
  readonly pocketedPieceIds: readonly string[];
  readonly strikerPocketed: boolean;
}

export interface CarromState {
  readonly ruleset: CarromRuleset;
  readonly targetScore: number;
  readonly players: readonly CarromPlayer[];
  readonly pieces: readonly CarromPiece[];
  readonly pocketedCounts: readonly [number, number]; // [whitePocketed, blackPocketed]
  readonly teamScores: readonly [number, number];
  readonly queenState: CarromQueenState;
  readonly currentPlayerIndex: number;
  readonly turnNumber: number;
  readonly phase: CarromPhase;
  readonly stats: readonly CarromPlayerStats[];
  readonly lastShot: CarromShotReplay | null;
  readonly winnerTeam: CarromTeam | null;
  readonly winnerId: string | null;
}

export interface CarromShootAction {
  readonly type: 'shoot';
  readonly playerId: string;
  /** Normalized baseline position in [-1, 1]. */
  readonly strikerPos: number;
  /** Shot direction in canonical board radians (-PI..PI). */
  readonly angle: number;
  /** Shot power in [0.08, 1]. */
  readonly power: number;
}

export type CarromAction = CarromShootAction;

export type CarromEvent =
  | {
      readonly type: 'shot_taken';
      readonly playerId: string;
      readonly seat: number;
      readonly strikerPos: number;
      readonly angle: number;
      readonly power: number;
      readonly pocketedPieceIds: readonly string[];
      readonly strikerPocketed: boolean;
      readonly extraTurn: boolean;
    }
  | {
      readonly type: 'queen_pocketed';
      readonly playerId: string;
      readonly team: CarromTeam;
      readonly coveredImmediately: boolean;
    }
  | {
      readonly type: 'queen_covered';
      readonly playerId: string;
      readonly team: CarromTeam;
    }
  | {
      readonly type: 'queen_returned';
      readonly reason: 'uncovered' | 'foul';
    }
  | {
      readonly type: 'foul_committed';
      readonly playerId: string;
      readonly team: CarromTeam;
      readonly penalty: 'coin_returned' | 'points_deducted' | 'turn_lost';
    }
  | {
      readonly type: 'game_won';
      readonly winnerId: string;
      readonly winnerTeam: CarromTeam;
      readonly reason: 'coins_cleared' | 'target_score' | 'board_cleared';
    };

export interface CarromPublicPlayerView {
  readonly id: string;
  readonly seat: number;
  readonly team: CarromTeam;
  readonly assignedColor: 'white' | 'black' | 'any';
  readonly score: number;
  readonly stats: CarromPlayerStats;
}

export interface CarromPublicView {
  readonly gameId: 'carrom';
  readonly ruleset: CarromRuleset;
  readonly targetScore: number;
  readonly viewerId: string | null;
  readonly viewerSeat: number | null;
  readonly players: readonly CarromPublicPlayerView[];
  readonly pieces: readonly CarromPiece[];
  readonly pocketedCounts: { readonly white: number; readonly black: number };
  readonly teamScores: readonly [number, number];
  readonly queenState: CarromQueenState;
  readonly currentPlayerIndex: number;
  readonly turnNumber: number;
  readonly phase: CarromPhase;
  readonly lastShot: CarromShotReplay | null;
  readonly winnerTeam: CarromTeam | null;
  readonly winnerId: string | null;
}

export interface CarromStanding {
  readonly playerId: string;
  readonly team: CarromTeam;
  readonly placement: number;
  readonly score: number;
}

export interface CarromResult {
  readonly winnerId: string;
  readonly winnerTeam: CarromTeam;
  readonly ruleset: CarromRuleset;
  readonly standings: readonly CarromStanding[];
}

export type CarromErrorCode =
  | 'INVALID_PLAYER_COUNT'
  | 'DUPLICATE_PLAYER'
  | 'GAME_FINISHED'
  | 'NOT_YOUR_TURN'
  | 'INVALID_SHOT_PARAMETERS'
  | 'STRIKER_OVERLAP';
