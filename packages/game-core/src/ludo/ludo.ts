import type { GameModule, GameTransition, RandomSource } from '../types.js';
import { getTrackIndex, isSafeTrackIndex, LUDO_PLAYER_COLORS } from './board.js';
import type { LudoPlayerColor } from './board.js';
export type { LudoPlayerColor } from './board.js';

export interface LudoPlayer {
  readonly id: string;
  readonly color: LudoPlayerColor;
}

export type LudoRuleset = 'classic' | 'quick_clash';

export const LUDO_RULESETS: readonly LudoRuleset[] = ['classic', 'quick_clash'] as const;

export function getTokensToWin(ruleset: LudoRuleset = 'classic'): number {
  return ruleset === 'quick_clash' ? 2 : 4;
}

export interface LudoOptions {
  readonly players: readonly LudoPlayer[];
  readonly ruleset?: LudoRuleset;
}

export type LudoPhase = 'awaiting_roll' | 'awaiting_move' | 'finished';

export interface LudoPlayerStats {
  readonly rolls: number;
  readonly sixes: number;
  readonly captures: number;
}

export interface LudoState {
  readonly ruleset?: LudoRuleset;
  readonly players: readonly LudoPlayer[];
  /** One four-token array per player. A token position is -1 (yard) through 56 (home). */
  readonly tokens: readonly (readonly number[])[];
  readonly stats: readonly LudoPlayerStats[];
  readonly currentPlayerIndex: number;
  readonly phase: LudoPhase;
  readonly diceValue: number | null;
  readonly legalTokenIndices: readonly number[];
  readonly consecutiveSixes: number;
  readonly winnerId: string | null;
}

export type LudoAction =
  | { readonly type: 'roll'; readonly playerId: string }
  | { readonly type: 'move_token'; readonly playerId: string; readonly tokenIndex: number };

export type LudoEvent =
  | { readonly type: 'dice_rolled'; readonly playerId: string; readonly value: number }
  | { readonly type: 'turn_forfeited'; readonly playerId: string; readonly reason: 'three_sixes' }
  | { readonly type: 'no_legal_move'; readonly playerId: string; readonly roll: number }
  | {
      readonly type: 'token_moved';
      readonly playerId: string;
      readonly tokenIndex: number;
      readonly fromSteps: number;
      readonly toSteps: number;
    }
  | {
      readonly type: 'token_captured';
      readonly playerId: string;
      readonly tokenIndex: number;
      readonly capturedPlayerId: string;
      readonly capturedTokenIndex: number;
    }
  | { readonly type: 'extra_turn'; readonly playerId: string; readonly reason: 'six' | 'capture' | 'home' }
  | { readonly type: 'turn_changed'; readonly fromPlayerId: string; readonly toPlayerId: string }
  | { readonly type: 'game_won'; readonly playerId: string };

export interface LudoPublicView {
  readonly gameId: 'ludo';
  readonly ruleset?: LudoRuleset;
  /** Absent/null in spectator payloads that do not identify a seated viewer. */
  readonly viewerPlayerId?: string | null;
  readonly players: readonly {
    readonly id: string;
    readonly color: LudoPlayerColor;
    readonly tokens: readonly number[];
    readonly stats: LudoPlayerStats;
  }[];
  readonly currentPlayerId: string;
  readonly phase: LudoPhase;
  readonly diceValue: number | null;
  /** Only the active player's view includes the currently legal token choices. */
  readonly legalTokenIndices: readonly number[];
  readonly consecutiveSixes: number;
  readonly winnerId: string | null;
}

export interface LudoResult {
  readonly winnerId: string;
  readonly stats: readonly {
    readonly playerId: string;
    readonly rolls: number;
    readonly sixes: number;
    readonly captures: number;
  }[];
}

export type LudoErrorCode =
  | 'INVALID_PLAYERS'
  | 'UNKNOWN_PLAYER'
  | 'NOT_YOUR_TURN'
  | 'GAME_FINISHED'
  | 'INVALID_ACTION'
  | 'INVALID_RANDOM_SOURCE';

export class LudoRuleError extends Error {
  readonly code: LudoErrorCode;

  constructor(code: LudoErrorCode, message: string) {
    super(message);
    this.name = 'LudoRuleError';
    this.code = code;
  }
}

const TOKEN_COUNT = 4;
const MIN_PLAYERS = 2;
const MAX_PLAYERS = 4;

function copyStats(stats: LudoPlayerStats): LudoPlayerStats {
  return { rolls: stats.rolls, sixes: stats.sixes, captures: stats.captures };
}

function currentPlayer(state: LudoState): LudoPlayer {
  const player = state.players[state.currentPlayerIndex];
  if (!player) {
    throw new LudoRuleError('INVALID_ACTION', 'The current player index is invalid.');
  }
  return player;
}

function nextPlayerIndex(state: LudoState): number {
  return (state.currentPlayerIndex + 1) % state.players.length;
}

function withNextTurn(state: LudoState): LudoState {
  const nextIndex = nextPlayerIndex(state);
  return {
    ...state,
    currentPlayerIndex: nextIndex,
    phase: 'awaiting_roll',
    diceValue: null,
    legalTokenIndices: [],
    consecutiveSixes: 0,
  };
}

function getLegalTokenIndices(state: LudoState, playerIndex: number, roll: number): number[] {
  const playerTokens = state.tokens[playerIndex] ?? [];
  const legal: number[] = [];

  for (let tokenIndex = 0; tokenIndex < TOKEN_COUNT; tokenIndex += 1) {
    const steps = playerTokens[tokenIndex];
    if (steps === -1 && roll === 6) {
      legal.push(tokenIndex);
    } else if (steps !== undefined && steps >= 0 && steps < 56 && steps + roll <= 56) {
      legal.push(tokenIndex);
    }
  }

  return legal;
}

interface CapturedToken {
  readonly playerIndex: number;
  readonly tokenIndex: number;
  readonly playerId: string;
}

interface MovePlan {
  readonly fromSteps: number;
  readonly toSteps: number;
  readonly capturedTokens: readonly CapturedToken[];
  readonly wouldWin: boolean;
}

function planMove(state: LudoState, playerIndex: number, tokenIndex: number, roll: number): MovePlan {
  const player = state.players[playerIndex];
  const playerTokens = state.tokens[playerIndex];
  const fromSteps = playerTokens?.[tokenIndex];
  if (!player || fromSteps === undefined) {
    throw new LudoRuleError('INVALID_ACTION', 'The selected token does not exist.');
  }

  const toSteps = fromSteps === -1 ? 0 : fromSteps + roll;
  const destinationTrackIndex = getTrackIndex(player.color, toSteps);
  const capturedTokens: CapturedToken[] = [];

  if (destinationTrackIndex !== null && !isSafeTrackIndex(destinationTrackIndex)) {
    state.players.forEach((otherPlayer, otherPlayerIndex) => {
      if (otherPlayerIndex === playerIndex) {
        return;
      }
      (state.tokens[otherPlayerIndex] ?? []).forEach((otherSteps, otherTokenIndex) => {
        if (getTrackIndex(otherPlayer.color, otherSteps) === destinationTrackIndex) {
          capturedTokens.push({
            playerIndex: otherPlayerIndex,
            tokenIndex: otherTokenIndex,
            playerId: otherPlayer.id,
          });
        }
      });
    });
  }

  const tokensNeeded = getTokensToWin(state.ruleset ?? 'classic');
  const finishedTokens = playerTokens.reduce(
    (count, steps, index) => count + ((index === tokenIndex ? toSteps : steps) === 56 ? 1 : 0),
    0,
  );
  const wouldWin = finishedTokens >= tokensNeeded;

  return { fromSteps, toSteps, capturedTokens, wouldWin };
}

function assertPlayerCanAct(state: LudoState, playerId: string): number {
  if (state.phase === 'finished' || state.winnerId !== null) {
    throw new LudoRuleError('GAME_FINISHED', 'The match has already finished.');
  }
  const playerIndex = state.players.findIndex((player) => player.id === playerId);
  if (playerIndex === -1) {
    throw new LudoRuleError('UNKNOWN_PLAYER', 'Player ' + playerId + ' is not in this match.');
  }
  if (playerIndex !== state.currentPlayerIndex) {
    throw new LudoRuleError('NOT_YOUR_TURN', 'Only the current player may act.');
  }
  return playerIndex;
}

function rollDice(rng: RandomSource): number {
  const sample = rng();
  if (!Number.isFinite(sample) || sample < 0 || sample >= 1) {
    throw new LudoRuleError('INVALID_RANDOM_SOURCE', 'The random source must return a value in [0, 1).');
  }
  return Math.floor(sample * 6) + 1;
}

function applyRoll(state: LudoState, playerIndex: number, rng: RandomSource): GameTransition<LudoState, LudoEvent> {
  if (state.phase !== 'awaiting_roll') {
    throw new LudoRuleError('INVALID_ACTION', 'A dice roll is not legal in the current phase.');
  }

  const player = currentPlayer(state);
  const roll = rollDice(rng);
  const previousStats = state.stats[playerIndex];
  const updatedStats = state.stats.map(copyStats);
  updatedStats[playerIndex] = {
    rolls: (previousStats?.rolls ?? 0) + 1,
    sixes: (previousStats?.sixes ?? 0) + (roll === 6 ? 1 : 0),
    captures: previousStats?.captures ?? 0,
  };
  const events: LudoEvent[] = [{ type: 'dice_rolled', playerId: player.id, value: roll }];
  const consecutiveSixes = roll === 6 ? state.consecutiveSixes + 1 : 0;

  if (consecutiveSixes >= 3) {
    const nextState = withNextTurn({ ...state, stats: updatedStats });
    events.push({ type: 'turn_forfeited', playerId: player.id, reason: 'three_sixes' });
    events.push({
      type: 'turn_changed',
      fromPlayerId: player.id,
      toPlayerId: nextState.players[nextState.currentPlayerIndex]!.id,
    });
    return { state: nextState, events };
  }

  const legalTokenIndices = getLegalTokenIndices(state, playerIndex, roll);
  if (legalTokenIndices.length === 0) {
    events.push({ type: 'no_legal_move', playerId: player.id, roll });
    if (roll === 6) {
      events.push({ type: 'extra_turn', playerId: player.id, reason: 'six' });
      return {
        state: {
          ...state,
          stats: updatedStats,
          phase: 'awaiting_roll',
          diceValue: null,
          legalTokenIndices: [],
          consecutiveSixes,
        },
        events,
      };
    }

    const nextState = withNextTurn({ ...state, stats: updatedStats });
    events.push({
      type: 'turn_changed',
      fromPlayerId: player.id,
      toPlayerId: nextState.players[nextState.currentPlayerIndex]!.id,
    });
    return { state: nextState, events };
  }

  return {
    state: {
      ...state,
      stats: updatedStats,
      phase: 'awaiting_move',
      diceValue: roll,
      legalTokenIndices,
      consecutiveSixes,
    },
    events,
  };
}

function applyTokenMove(
  state: LudoState,
  playerIndex: number,
  tokenIndex: number,
): GameTransition<LudoState, LudoEvent> {
  if (state.phase !== 'awaiting_move' || state.diceValue === null) {
    throw new LudoRuleError('INVALID_ACTION', 'A token cannot move before a valid roll.');
  }
  if (!state.legalTokenIndices.includes(tokenIndex)) {
    throw new LudoRuleError('INVALID_ACTION', 'The selected token is not a legal move.');
  }

  const player = state.players[playerIndex]!;
  const roll = state.diceValue;
  const plan = planMove(state, playerIndex, tokenIndex, roll);
  const tokens = state.tokens.map((playerTokens) => [...playerTokens]);
  tokens[playerIndex]![tokenIndex] = plan.toSteps;
  plan.capturedTokens.forEach((captured) => {
    tokens[captured.playerIndex]![captured.tokenIndex] = -1;
  });

  const stats = state.stats.map(copyStats);
  const playerStats = stats[playerIndex]!;
  stats[playerIndex] = {
    ...playerStats,
    captures: playerStats.captures + plan.capturedTokens.length,
  };

  const events: LudoEvent[] = [
    {
      type: 'token_moved',
      playerId: player.id,
      tokenIndex,
      fromSteps: plan.fromSteps,
      toSteps: plan.toSteps,
    },
  ];
  plan.capturedTokens.forEach((captured) => {
    events.push({
      type: 'token_captured',
      playerId: player.id,
      tokenIndex,
      capturedPlayerId: captured.playerId,
      capturedTokenIndex: captured.tokenIndex,
    });
  });

  const movedState: LudoState = {
    ...state,
    tokens,
    stats,
    phase: 'awaiting_roll',
    diceValue: null,
    legalTokenIndices: [],
  };

  if (plan.wouldWin) {
    const finishedState: LudoState = {
      ...movedState,
      phase: 'finished',
      winnerId: player.id,
    };
    events.push({ type: 'game_won', playerId: player.id });
    return { state: finishedState, events };
  }

  const reachedHome = plan.toSteps === 56;
  if (roll === 6 || plan.capturedTokens.length > 0 || reachedHome) {
    events.push({
      type: 'extra_turn',
      playerId: player.id,
      reason: plan.capturedTokens.length > 0 ? 'capture' : reachedHome ? 'home' : 'six',
    });
    return { state: movedState, events };
  }

  const nextState = withNextTurn(movedState);
  events.push({
    type: 'turn_changed',
    fromPlayerId: player.id,
    toPlayerId: nextState.players[nextState.currentPlayerIndex]!.id,
  });
  return { state: nextState, events };
}

function createInitialState(options: LudoOptions): LudoState {
  if (!options || !Array.isArray(options.players)) {
    throw new LudoRuleError('INVALID_PLAYERS', 'Provide a players array to start a Ludo match.');
  }
  const players = options.players.map((player) => ({ id: player.id.trim(), color: player.color }));
  if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) {
    throw new LudoRuleError(
      'INVALID_PLAYERS',
      'Classic Ludo requires ' + MIN_PLAYERS + ' to ' + MAX_PLAYERS + ' players.',
    );
  }

  const playerIds = new Set(players.map((player) => player.id));
  const playerColors = new Set(players.map((player) => player.color));
  if (
    players.some((player) => player.id.length === 0 || !LUDO_PLAYER_COLORS.includes(player.color)) ||
    playerIds.size !== players.length ||
    playerColors.size !== players.length
  ) {
    throw new LudoRuleError('INVALID_PLAYERS', 'Player IDs and board colors must be valid and unique.');
  }

  const ruleset = options.ruleset ?? 'classic';
  if (!LUDO_RULESETS.includes(ruleset)) {
    throw new LudoRuleError('INVALID_ACTION', 'Choose a supported Ludo ruleset.');
  }

  return {
    ruleset,
    players,
    tokens: players.map(() => Array<number>(TOKEN_COUNT).fill(-1)),
    stats: players.map(() => ({ rolls: 0, sixes: 0, captures: 0 })),
    currentPlayerIndex: 0,
    phase: 'awaiting_roll',
    diceValue: null,
    legalTokenIndices: [],
    consecutiveSixes: 0,
    winnerId: null,
  };
}

function getLegalActions(state: LudoState, playerId: string): readonly LudoAction[] {
  if (state.phase === 'finished' || state.players[state.currentPlayerIndex]?.id !== playerId) {
    return [];
  }
  if (state.phase === 'awaiting_roll') {
    return [{ type: 'roll', playerId }];
  }
  return state.legalTokenIndices.map((tokenIndex) => ({ type: 'move_token', playerId, tokenIndex }));
}

function applyAction(state: LudoState, action: LudoAction, rng: RandomSource): GameTransition<LudoState, LudoEvent> {
  const playerIndex = assertPlayerCanAct(state, action.playerId);
  if (action.type === 'roll') {
    return applyRoll(state, playerIndex, rng);
  }
  if (action.type === 'move_token') {
    return applyTokenMove(state, playerIndex, action.tokenIndex);
  }
  throw new LudoRuleError('INVALID_ACTION', 'The requested action is not supported.');
}

function getPublicView(state: LudoState, playerId: string): LudoPublicView {
  if (!state.players.some((player) => player.id === playerId)) {
    throw new LudoRuleError('UNKNOWN_PLAYER', 'Player ' + playerId + ' is not in this match.');
  }
  return {
    gameId: 'ludo',
    ruleset: state.ruleset ?? 'classic',
    viewerPlayerId: playerId,
    players: state.players.map((player, index) => ({
      id: player.id,
      color: player.color,
      tokens: [...state.tokens[index]!],
      stats: copyStats(state.stats[index]!),
    })),
    currentPlayerId: currentPlayer(state).id,
    phase: state.phase,
    diceValue: state.diceValue,
    legalTokenIndices: state.players[state.currentPlayerIndex]?.id === playerId ? [...state.legalTokenIndices] : [],
    consecutiveSixes: state.consecutiveSixes,
    winnerId: state.winnerId,
  };
}

function isFinished(state: LudoState): boolean {
  return state.phase === 'finished' && state.winnerId !== null;
}

function getResult(state: LudoState): LudoResult | null {
  if (!isFinished(state)) {
    return null;
  }
  return {
    winnerId: state.winnerId!,
    stats: state.players.map((player, index) => ({
      playerId: player.id,
      rolls: state.stats[index]!.rolls,
      sixes: state.stats[index]!.sixes,
      captures: state.stats[index]!.captures,
    })),
  };
}

export const ludoGame: GameModule<LudoOptions, LudoState, LudoAction, LudoPublicView, LudoResult, LudoEvent> = {
  id: 'ludo',
  minPlayers: MIN_PLAYERS,
  maxPlayers: MAX_PLAYERS,
  createInitialState,
  getLegalActions,
  applyAction,
  getPublicView,
  isFinished,
  getResult,
};

/** A read-only public view for authenticated room spectators; it never grants legal actions. */
export function getLudoSpectatorView(state: LudoState, viewerId: string): LudoPublicView {
  return {
    gameId: 'ludo',
    ruleset: state.ruleset ?? 'classic',
    viewerPlayerId: viewerId,
    players: state.players.map((player, index) => ({
      id: player.id,
      color: player.color,
      tokens: [...state.tokens[index]!],
      stats: copyStats(state.stats[index]!),
    })),
    currentPlayerId: currentPlayer(state).id,
    phase: state.phase,
    diceValue: state.diceValue,
    legalTokenIndices: [],
    consecutiveSixes: state.consecutiveSixes,
    winnerId: state.winnerId,
  };
}
