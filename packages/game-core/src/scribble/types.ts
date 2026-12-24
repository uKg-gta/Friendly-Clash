import type { RandomSource } from '../types.js';

export type ScribbleRuleset = 'classic' | 'indian_mix';
export const SCRIBBLE_RULESETS: readonly ScribbleRuleset[] = ['classic', 'indian_mix'] as const;
export const DEFAULT_SCRIBBLE_RULESET: ScribbleRuleset = 'classic';

export const SCRIBBLE_MIN_PLAYERS = 2;
export const SCRIBBLE_MAX_PLAYERS = 10;

export const SCRIBBLE_MAX_POINTS_PER_STROKE = 120;
export const SCRIBBLE_MAX_STROKES_PER_TURN = 80;
export const SCRIBBLE_MAX_GUESS_LENGTH = 64;
export const SCRIBBLE_MAX_GUESS_LOG = 40;
export const SCRIBBLE_MIN_BRUSH_WIDTH = 2;
export const SCRIBBLE_MAX_BRUSH_WIDTH = 24;

export const SCRIBBLE_PALETTE: readonly string[] = [
  '#111827',
  '#ffffff',
  '#ef4444',
  '#f97316',
  '#facc15',
  '#22c55e',
  '#06b6d4',
  '#3b82f6',
  '#8b5cf6',
  '#ec4899',
  '#92400e',
  '#9ca3af',
] as const;

export type ScribbleDifficulty = 'easy' | 'medium' | 'hard';
export type ScribbleWordPack = 'classic' | 'indian';

export interface ScribbleWordEntry {
  readonly word: string;
  readonly difficulty: ScribbleDifficulty;
  readonly category: string;
  readonly pack: ScribbleWordPack;
}

export type ScribblePhase = 'choosing_word' | 'drawing' | 'round_summary' | 'finished';

export type ScribbleStrokePoint = readonly [number, number];

export interface ScribbleStroke {
  readonly id: string;
  readonly color: string;
  readonly width: number;
  readonly points: readonly ScribbleStrokePoint[];
}

export type ScribbleGuessStatus = 'wrong' | 'close' | 'correct';

export interface ScribbleGuessEntry {
  readonly id: number;
  readonly playerId: string;
  readonly text: string;
  readonly status: ScribbleGuessStatus;
  readonly pointsAwarded?: number;
}

export interface ScribblePlayer {
  readonly id: string;
  readonly score: number;
  readonly hasGuessed: boolean;
  readonly roundPoints: number;
}

export interface ScribblePlayerStats {
  readonly playerId: string;
  readonly pointsScored: number;
  readonly correctGuesses: number;
  readonly wordsDrawn: number;
  readonly fastGuesses: number;
}

export interface ScribblePublicPlayerView {
  readonly id: string;
  readonly score: number;
  readonly hasGuessed: boolean;
  readonly roundPoints: number;
  readonly isDrawer: boolean;
}

export interface ScribbleStanding {
  readonly playerId: string;
  readonly placement: number;
  readonly score: number;
  readonly correctGuesses: number;
}

export type ScribbleTurnEndReason = 'all_guessed' | 'timeout' | 'drawer_skipped';

export interface ScribbleOptions {
  readonly players: readonly { readonly id: string }[];
  readonly ruleset?: ScribbleRuleset;
  readonly totalRounds?: number;
  readonly rng?: RandomSource;
}

export interface ScribbleState {
  readonly ruleset: ScribbleRuleset;
  readonly players: readonly ScribblePlayer[];
  readonly stats: readonly Omit<ScribblePlayerStats, 'playerId'>[];
  readonly currentPlayerIndex: number;
  readonly roundNumber: number;
  readonly totalRounds: number;
  readonly turnNumber: number;
  readonly phase: ScribblePhase;
  readonly wordChoices: readonly string[];
  readonly secretWord: string | null;
  readonly revealedIndices: readonly number[];
  readonly hintRevealOrder: readonly number[];
  readonly hintStep: number;
  readonly strokes: readonly ScribbleStroke[];
  readonly guesses: readonly ScribbleGuessEntry[];
  readonly nextGuessId: number;
  readonly usedWords: readonly string[];
  readonly turnEndReason: ScribbleTurnEndReason | null;
  readonly winnerId: string | null;
}

export type ScribbleAction =
  | { readonly type: 'choose_word'; readonly playerId: string; readonly wordIndex: number }
  | { readonly type: 'draw_stroke'; readonly playerId: string; readonly stroke: ScribbleStroke }
  | { readonly type: 'undo_stroke'; readonly playerId: string }
  | { readonly type: 'clear_canvas'; readonly playerId: string }
  | {
      readonly type: 'submit_guess';
      readonly playerId: string;
      readonly text: string;
      readonly timeRemainingRatio?: number;
    }
  | { readonly type: 'reveal_hint' }
  | { readonly type: 'end_turn'; readonly reason: 'timeout' | 'drawer_skipped' }
  | { readonly type: 'advance_turn'; readonly playerId?: string };

export type ScribbleEvent =
  | { readonly type: 'word_chosen'; readonly drawerId: string; readonly wordLength: readonly number[] }
  | { readonly type: 'stroke_added'; readonly drawerId: string; readonly strokeId: string }
  | { readonly type: 'stroke_undone'; readonly drawerId: string }
  | { readonly type: 'canvas_cleared'; readonly drawerId: string }
  | { readonly type: 'guess_submitted'; readonly playerId: string; readonly status: 'wrong' | 'close' }
  | {
      readonly type: 'word_guessed';
      readonly playerId: string;
      readonly pointsAwarded: number;
      readonly drawerBonus: number;
      readonly isFirstGuesser: boolean;
    }
  | { readonly type: 'hint_revealed'; readonly hintStep: number }
  | {
      readonly type: 'turn_ended';
      readonly drawerId: string;
      readonly word: string;
      readonly reason: ScribbleTurnEndReason;
    }
  | {
      readonly type: 'turn_started';
      readonly drawerId: string;
      readonly roundNumber: number;
      readonly turnNumber: number;
    }
  | { readonly type: 'match_finished'; readonly winnerId: string };

export interface ScribblePublicView {
  readonly gameId: 'scribble';
  readonly ruleset: ScribbleRuleset;
  readonly phase: ScribblePhase;
  readonly roundNumber: number;
  readonly totalRounds: number;
  readonly turnNumber: number;
  readonly currentPlayerId: string;
  readonly currentPlayerIndex: number;
  readonly viewerPlayerId: string | null;
  readonly isViewerDrawer: boolean;
  readonly players: readonly ScribblePublicPlayerView[];
  readonly wordChoices: readonly string[];
  readonly secretWord: string | null;
  readonly maskedWord: string | null;
  readonly wordLengthHint: readonly number[];
  readonly hintStep: number;
  readonly strokes: readonly ScribbleStroke[];
  readonly guesses: readonly ScribbleGuessEntry[];
  readonly turnEndReason: ScribbleTurnEndReason | null;
  readonly winnerId: string | null;
  readonly standings: readonly ScribbleStanding[];
}

export interface ScribbleResult {
  readonly winnerId: string;
  readonly standings: readonly ScribbleStanding[];
  readonly stats: readonly ScribblePlayerStats[];
}

export type ScribbleErrorCode =
  | 'INVALID_PLAYER_COUNT'
  | 'DUPLICATE_PLAYER'
  | 'MATCH_FINISHED'
  | 'INVALID_PHASE'
  | 'NOT_DRAWER'
  | 'DRAWER_CANNOT_GUESS'
  | 'ALREADY_GUESSED'
  | 'INVALID_WORD_CHOICE'
  | 'INVALID_STROKE'
  | 'STROKE_LIMIT_REACHED'
  | 'INVALID_GUESS'
  | 'NOT_ALLOWED';

export class ScribbleRuleError extends Error {
  readonly code: ScribbleErrorCode;

  constructor(code: ScribbleErrorCode, message: string) {
    super(message);
    this.name = 'ScribbleRuleError';
    this.code = code;
  }
}
