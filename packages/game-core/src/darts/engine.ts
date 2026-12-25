import type { GameModule, GameTransition, RandomSource } from '../types.js';
import {
  DARTS_HIGH_SCORE_ROUNDS,
  DARTS_MAX_RECENT_THROWS,
  DARTS_PER_TURN,
  DARTS_RADII,
  DARTS_RULESETS,
  DARTS_WEDGE_ORDER,
  DEFAULT_DARTS_RULESET,
  DartsRuleError,
  type DartsAction,
  type DartsEvent,
  type DartsHitResult,
  type DartsOptions,
  type DartsPlayer,
  type DartsPlayerStats,
  type DartsPublicView,
  type DartsResult,
  type DartsRuleset,
  type DartsStanding,
  type DartsState,
  type DartsThrowRecord,
} from './types.js';

const defaultRng: RandomSource = () => 0.5;
const TWO_PI = Math.PI * 2;
const WEDGE_ANGLE = TWO_PI / DARTS_WEDGE_ORDER.length;

function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

export function isDartsRuleset(value: unknown): value is DartsRuleset {
  return typeof value === 'string' && (DARTS_RULESETS as readonly string[]).includes(value);
}

export function getDartsStartingScore(ruleset: DartsRuleset): number {
  if (ruleset === '501') return 501;
  if (ruleset === '301') return 301;
  return 0;
}

/**
 * Score normalized dartboard coordinates where (0, 0) is the bullseye center,
 * +X is right, -Y is straight up (wedge 20), and radius 1.0 is the outer edge of the double ring.
 */
export function scoreDartCoordinates(x: number, y: number): DartsHitResult {
  const r = Math.hypot(x, y);
  if (r <= DARTS_RADII.bullseye) {
    return { segment: 50, multiplier: 2, ring: 'bullseye', points: 50, label: 'BULL' };
  }
  if (r <= DARTS_RADII.outerBull) {
    return { segment: 25, multiplier: 1, ring: 'outer_bull', points: 25, label: '25' };
  }
  if (r > DARTS_RADII.double) {
    return { segment: 0, multiplier: 0, ring: 'miss', points: 0, label: 'MISS' };
  }

  let angle = Math.atan2(x, -y);
  if (angle < 0) angle += TWO_PI;
  const shifted = (angle + WEDGE_ANGLE / 2) % TWO_PI;
  const wedgeIndex = Math.floor(shifted / WEDGE_ANGLE) % DARTS_WEDGE_ORDER.length;
  const segment = DARTS_WEDGE_ORDER[wedgeIndex]!;

  if (r <= DARTS_RADII.singleInner) {
    return { segment, multiplier: 1, ring: 'single_inner', points: segment, label: `S${segment}` };
  }
  if (r <= DARTS_RADII.triple) {
    return { segment, multiplier: 3, ring: 'triple', points: segment * 3, label: `T${segment}` };
  }
  if (r <= DARTS_RADII.singleOuter) {
    return { segment, multiplier: 1, ring: 'single_outer', points: segment, label: `S${segment}` };
  }
  return { segment, multiplier: 2, ring: 'double', points: segment * 2, label: `D${segment}` };
}

function resolveLandingCoordinates(
  aimX: number,
  aimY: number,
  accuracy: number,
  rng: RandomSource,
): { readonly landX: number; readonly landY: number } {
  const clampedAccuracy = Math.max(0, Math.min(1, accuracy));
  const maxSpread = 0.015 + (1 - clampedAccuracy) * 0.28;
  const theta = rng() * TWO_PI;
  const distance = Math.sqrt(Math.max(0, Math.min(1, rng()))) * maxSpread;
  return {
    landX: round4(aimX + Math.cos(theta) * distance),
    landY: round4(aimY + Math.sin(theta) * distance),
  };
}

function buildPublicView(state: DartsState, viewerPlayerId: string | null): DartsPublicView {
  const viewer = viewerPlayerId ? (state.players.find((player) => player.id === viewerPlayerId) ?? null) : null;
  const currentPlayer = state.players[state.currentPlayerIndex]!;
  return {
    gameId: 'darts',
    ruleset: state.ruleset,
    phase: state.phase,
    players: state.players.map((player, index) => ({
      id: player.id,
      score: player.score,
      dartsThrown: player.dartsThrown,
      totalPoints: state.stats[index]?.totalPoints ?? 0,
      highestTurn: state.stats[index]?.highestTurn ?? 0,
    })),
    currentPlayerIndex: state.currentPlayerIndex,
    currentPlayerId: currentPlayer.id,
    viewerPlayerId: viewer ? viewer.id : null,
    round: state.round,
    maxRounds: state.maxRounds,
    dartsLeftInTurn: state.dartsLeftInTurn,
    turnStartScore: currentPlayer.turnStartScore,
    currentTurnThrows: state.currentTurnThrows.map((entry) => ({ ...entry })),
    lastThrow: state.recentThrows.length > 0 ? { ...state.recentThrows[state.recentThrows.length - 1]! } : null,
    recentThrows: state.recentThrows.map((entry) => ({ ...entry })),
    winnerId: state.winnerId,
    isTie: state.isTie,
  };
}

export function getDartsSpectatorView(state: DartsState): DartsPublicView {
  return buildPublicView(state, null);
}

function buildStandings(state: DartsState): readonly DartsStanding[] {
  const isCountdown = state.ruleset !== 'high_score';
  const sorted = [...state.players].sort((a, b) => (isCountdown ? a.score - b.score : b.score - a.score));
  const tied = sorted.length === 2 && sorted[0]!.score === sorted[1]!.score;
  return sorted.map((player, idx) => ({
    playerId: player.id,
    placement: tied ? 1 : idx + 1,
    score: player.score,
    won: !tied && idx === 0,
  }));
}

export const dartsGame: GameModule<DartsOptions, DartsState, DartsAction, DartsPublicView, DartsResult, DartsEvent> = {
  id: 'darts',
  minPlayers: 2,
  maxPlayers: 2,

  createInitialState(options: DartsOptions): DartsState {
    if (options.players.length !== 2) {
      throw new DartsRuleError('INVALID_PLAYER_COUNT', 'Darts requires exactly 2 players.');
    }
    const ids = new Set(options.players.map((player) => player.id));
    if (ids.size !== options.players.length) {
      throw new DartsRuleError('DUPLICATE_PLAYER', 'Players must have unique IDs.');
    }
    const ruleset = options.ruleset ?? DEFAULT_DARTS_RULESET;
    if (!isDartsRuleset(ruleset)) {
      throw new DartsRuleError('INVALID_RULESET', 'Choose 301, 501, or high_score for Darts.');
    }

    const startingScore = getDartsStartingScore(ruleset);
    const players: DartsPlayer[] = options.players.map((player) => ({
      id: player.id,
      score: startingScore,
      dartsThrown: 0,
      turnStartScore: startingScore,
    }));
    const stats: DartsPlayerStats[] = options.players.map((player) => ({
      playerId: player.id,
      dartsThrown: 0,
      totalPoints: 0,
      bullseyes: 0,
      triples: 0,
      doubles: 0,
      busts: 0,
      highestTurn: 0,
    }));

    return {
      gameId: 'darts',
      ruleset,
      phase: 'playing',
      players,
      currentPlayerIndex: 0,
      round: 1,
      maxRounds: ruleset === 'high_score' ? DARTS_HIGH_SCORE_ROUNDS : null,
      dartsLeftInTurn: DARTS_PER_TURN,
      currentTurnThrows: [],
      recentThrows: [],
      nextThrowId: 1,
      winnerId: null,
      isTie: false,
      stats,
    };
  },

  getLegalActions(state: DartsState, playerId: string): readonly DartsAction[] {
    if (state.phase === 'finished') return [];
    const currentPlayer = state.players[state.currentPlayerIndex];
    if (!currentPlayer || currentPlayer.id !== playerId) return [];
    return [{ type: 'throw_dart', playerId, aimX: 0, aimY: 0, accuracy: 0.5 }];
  },

  applyAction(
    state: DartsState,
    action: DartsAction,
    rng: RandomSource = defaultRng,
  ): GameTransition<DartsState, DartsEvent> {
    if (state.phase === 'finished') {
      throw new DartsRuleError('MATCH_FINISHED', 'This Darts match has already finished.');
    }
    const playerIndex = state.players.findIndex((player) => player.id === action.playerId);
    if (playerIndex === -1) {
      throw new DartsRuleError('NOT_A_PLAYER', 'You are not a player in this Darts match.');
    }
    if (playerIndex !== state.currentPlayerIndex) {
      throw new DartsRuleError('NOT_YOUR_TURN', 'Wait for your turn to throw a dart.');
    }
    if (
      !Number.isFinite(action.aimX) ||
      !Number.isFinite(action.aimY) ||
      !Number.isFinite(action.accuracy) ||
      action.aimX < -1.2 ||
      action.aimX > 1.2 ||
      action.aimY < -1.2 ||
      action.aimY > 1.2 ||
      action.accuracy < 0 ||
      action.accuracy > 1
    ) {
      throw new DartsRuleError('INVALID_THROW_PARAMETERS', 'Provide valid dart aim coordinates and accuracy.');
    }

    const player = state.players[playerIndex]!;
    const currentStats = state.stats[playerIndex]!;
    const dartNumber = (DARTS_PER_TURN - state.dartsLeftInTurn + 1) as 1 | 2 | 3;
    const { landX, landY } = resolveLandingCoordinates(action.aimX, action.aimY, action.accuracy, rng);
    const hit = scoreDartCoordinates(landX, landY);
    const isCountdown = state.ruleset !== 'high_score';

    let nextScore = isCountdown ? player.score - hit.points : player.score + hit.points;
    let busted = false;
    if (isCountdown && nextScore < 0) {
      busted = true;
      nextScore = player.turnStartScore;
    }

    const throwRecord: DartsThrowRecord = {
      id: state.nextThrowId,
      playerId: player.id,
      round: state.round,
      dartNumber,
      aimX: round4(action.aimX),
      aimY: round4(action.aimY),
      landX,
      landY,
      accuracy: round4(action.accuracy),
      ...hit,
      busted,
    };

    const nextTurnThrows = [...state.currentTurnThrows, throwRecord];
    const nextRecentThrows = [...state.recentThrows, throwRecord].slice(-DARTS_MAX_RECENT_THROWS);
    const turnPoints = busted ? 0 : nextTurnThrows.reduce((sum, item) => sum + item.points, 0);

    const updatedStats: DartsPlayerStats = {
      ...currentStats,
      dartsThrown: currentStats.dartsThrown + 1,
      totalPoints: currentStats.totalPoints + (busted ? 0 : hit.points),
      bullseyes: currentStats.bullseyes + (hit.ring === 'bullseye' ? 1 : 0),
      triples: currentStats.triples + (hit.ring === 'triple' ? 1 : 0),
      doubles: currentStats.doubles + (hit.ring === 'double' ? 1 : 0),
      busts: currentStats.busts + (busted ? 1 : 0),
      highestTurn: Math.max(currentStats.highestTurn, turnPoints),
    };
    const nextStats = state.stats.map((entry, idx) => (idx === playerIndex ? updatedStats : entry));

    const events: DartsEvent[] = [{ type: 'dart_thrown', throwRecord, remainingScore: nextScore }];

    // Countdown exact checkout win
    if (isCountdown && nextScore === 0) {
      const nextPlayers = state.players.map((entry, idx) =>
        idx === playerIndex ? { ...entry, score: 0, dartsThrown: entry.dartsThrown + 1 } : entry,
      );
      events.push({
        type: 'game_finished',
        winnerId: player.id,
        isTie: false,
        finalScores: nextPlayers.map((entry) => ({ playerId: entry.id, score: entry.score })),
      });
      return {
        state: {
          ...state,
          phase: 'finished',
          players: nextPlayers,
          dartsLeftInTurn: 0,
          currentTurnThrows: nextTurnThrows,
          recentThrows: nextRecentThrows,
          nextThrowId: state.nextThrowId + 1,
          winnerId: player.id,
          isTie: false,
          stats: nextStats,
        },
        events,
      };
    }

    const turnEnds = busted || state.dartsLeftInTurn <= 1;
    if (busted) {
      events.push({ type: 'turn_busted', playerId: player.id, restoredScore: player.turnStartScore });
    }

    if (!turnEnds) {
      const nextPlayers = state.players.map((entry, idx) =>
        idx === playerIndex ? { ...entry, score: nextScore, dartsThrown: entry.dartsThrown + 1 } : entry,
      );
      return {
        state: {
          ...state,
          players: nextPlayers,
          dartsLeftInTurn: state.dartsLeftInTurn - 1,
          currentTurnThrows: nextTurnThrows,
          recentThrows: nextRecentThrows,
          nextThrowId: state.nextThrowId + 1,
          stats: nextStats,
        },
        events,
      };
    }

    // Turn ends: check if high_score match is complete
    const nextPlayerIndex = 1 - state.currentPlayerIndex;
    const isFinalHighScoreTurn =
      state.ruleset === 'high_score' &&
      state.maxRounds !== null &&
      state.currentPlayerIndex === state.players.length - 1 &&
      state.round >= state.maxRounds;

    const nextPlayersBase = state.players.map((entry, idx) =>
      idx === playerIndex ? { ...entry, score: nextScore, dartsThrown: entry.dartsThrown + 1 } : entry,
    );

    if (isFinalHighScoreTurn) {
      const p0 = nextPlayersBase[0]!;
      const p1 = nextPlayersBase[1]!;
      const isTie = p0.score === p1.score;
      const winnerId = isTie ? null : p0.score > p1.score ? p0.id : p1.id;
      events.push({
        type: 'game_finished',
        winnerId,
        isTie,
        finalScores: nextPlayersBase.map((entry) => ({ playerId: entry.id, score: entry.score })),
      });
      return {
        state: {
          ...state,
          phase: 'finished',
          players: nextPlayersBase,
          dartsLeftInTurn: 0,
          currentTurnThrows: nextTurnThrows,
          recentThrows: nextRecentThrows,
          nextThrowId: state.nextThrowId + 1,
          winnerId,
          isTie,
          stats: nextStats,
        },
        events,
      };
    }

    const nextRound = nextPlayerIndex === 0 ? state.round + 1 : state.round;
    const nextPlayers = nextPlayersBase.map((entry, idx) =>
      idx === nextPlayerIndex ? { ...entry, turnStartScore: entry.score } : entry,
    );
    const nextPlayerId = nextPlayers[nextPlayerIndex]!.id;
    events.push({
      type: 'turn_ended',
      playerId: player.id,
      turnTotal: turnPoints,
      nextPlayerId,
    });

    return {
      state: {
        ...state,
        players: nextPlayers,
        currentPlayerIndex: nextPlayerIndex,
        round: nextRound,
        dartsLeftInTurn: DARTS_PER_TURN,
        currentTurnThrows: [],
        recentThrows: nextRecentThrows,
        nextThrowId: state.nextThrowId + 1,
        stats: nextStats,
      },
      events,
    };
  },

  isFinished(state: DartsState): boolean {
    return state.phase === 'finished';
  },

  getPublicView(state: DartsState, viewerId: string): DartsPublicView {
    return buildPublicView(state, viewerId);
  },

  getResult(state: DartsState): DartsResult | null {
    if (state.phase !== 'finished') return null;
    return {
      winnerId: state.winnerId,
      isTie: state.isTie,
      standings: buildStandings(state),
      stats: state.stats.map((item) => ({ ...item })),
    };
  },
};
