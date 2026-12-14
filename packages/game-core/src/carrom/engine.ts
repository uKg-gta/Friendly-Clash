import type { GameModule, GameTransition } from '../types.js';
import {
  CARROM_MAX_POWER,
  CARROM_MIN_POWER,
  createInitialCarromPieces,
  findCenterReturnSpot,
  isValidStrikerPosition,
  simulateCarromShot,
} from './physics.js';
import type {
  CarromAction,
  CarromErrorCode,
  CarromEvent,
  CarromOptions,
  CarromPiece,
  CarromPlayerStats,
  CarromPublicView,
  CarromQueenState,
  CarromResult,
  CarromRuleset,
  CarromState,
  CarromTeam,
} from './types.js';

export const CARROM_FREESTYLE_DEFAULT_TARGET = 120;
export const CARROM_WHITE_POINTS = 10;
export const CARROM_BLACK_POINTS = 20;
export const CARROM_QUEEN_POINTS = 50;
export const CARROM_FOUL_POINTS = 10;

export class CarromRuleError extends Error {
  readonly code: CarromErrorCode;

  constructor(code: CarromErrorCode, message: string) {
    super(message);
    this.name = 'CarromRuleError';
    this.code = code;
  }
}

export function getCarromTeamForSeat(seat: number): CarromTeam {
  return (seat % 2) as CarromTeam;
}

export function getCarromAssignedColor(ruleset: CarromRuleset, team: CarromTeam): 'white' | 'black' | 'any' {
  if (ruleset === 'freestyle') return 'any';
  return team === 0 ? 'white' : 'black';
}

function createEmptyStats(): CarromPlayerStats {
  return {
    shotsTaken: 0,
    coinsPocketed: 0,
    queenCovered: 0,
    fouls: 0,
    pointsScored: 0,
  };
}

function countRemainingByType(pieces: readonly CarromPiece[], type: 'white' | 'black'): number {
  let count = 0;
  for (const piece of pieces) {
    if (piece.type === type) count += 1;
  }
  return count;
}

function findNextReturnedCoinId(pieces: readonly CarromPiece[], type: 'white' | 'black'): string | null {
  const existing = new Set(pieces.map((piece) => piece.id));
  const prefix = type === 'white' ? 'w' : 'b';
  for (let i = 1; i <= 9; i += 1) {
    const candidate = `${prefix}${i}`;
    if (!existing.has(candidate)) return candidate;
  }
  return null;
}

function createPublicView(state: CarromState, viewerId: string | null): CarromPublicView {
  const viewerSeat = viewerId ? state.players.findIndex((player) => player.id === viewerId) : -1;
  return {
    gameId: 'carrom',
    ruleset: state.ruleset,
    targetScore: state.targetScore,
    viewerId,
    viewerSeat: viewerSeat >= 0 ? viewerSeat : null,
    players: state.players.map((player, seat) => {
      const team = getCarromTeamForSeat(seat);
      return {
        id: player.id,
        seat,
        team,
        assignedColor: getCarromAssignedColor(state.ruleset, team),
        score: state.teamScores[team],
        stats: state.stats[seat]!,
      };
    }),
    pieces: state.pieces,
    pocketedCounts: {
      white: state.pocketedCounts[0],
      black: state.pocketedCounts[1],
    },
    teamScores: state.teamScores,
    queenState: state.queenState,
    currentPlayerIndex: state.currentPlayerIndex,
    turnNumber: state.turnNumber,
    phase: state.phase,
    lastShot: state.lastShot,
    winnerTeam: state.winnerTeam,
    winnerId: state.winnerId,
  };
}

export function getCarromSpectatorView(state: CarromState): CarromPublicView {
  return createPublicView(state, null);
}

export const carromGame: GameModule<
  CarromOptions,
  CarromState,
  CarromAction,
  CarromPublicView,
  CarromResult,
  CarromEvent
> = {
  id: 'carrom',
  minPlayers: 2,
  maxPlayers: 4,

  createInitialState(options: CarromOptions): CarromState {
    if (options.players.length !== 2 && options.players.length !== 4) {
      throw new CarromRuleError('INVALID_PLAYER_COUNT', 'Carrom supports 2 players (1v1) or 4 players (2v2).');
    }
    const ids = new Set<string>();
    for (const player of options.players) {
      if (ids.has(player.id)) {
        throw new CarromRuleError('DUPLICATE_PLAYER', `Duplicate player id: ${player.id}`);
      }
      ids.add(player.id);
    }

    const ruleset: CarromRuleset = options.ruleset === 'freestyle' ? 'freestyle' : 'classic';
    const targetScore =
      typeof options.targetScore === 'number' && Number.isInteger(options.targetScore) && options.targetScore >= 20
        ? options.targetScore
        : CARROM_FREESTYLE_DEFAULT_TARGET;

    return {
      ruleset,
      targetScore,
      players: [...options.players],
      pieces: createInitialCarromPieces(),
      pocketedCounts: [0, 0],
      teamScores: [0, 0],
      queenState: { status: 'on_board' },
      currentPlayerIndex: 0,
      turnNumber: 0,
      phase: 'awaiting_shot',
      stats: options.players.map(() => createEmptyStats()),
      lastShot: null,
      winnerTeam: null,
      winnerId: null,
    };
  },

  getLegalActions(state: CarromState, playerId: string): readonly CarromAction[] {
    if (state.phase === 'finished') return [];
    const current = state.players[state.currentPlayerIndex];
    if (!current || current.id !== playerId) return [];
    // Continuous shot space: return a canonical legal default shot marker.
    const defaultAngle = state.currentPlayerIndex === 0 ? -Math.PI / 2 : Math.PI / 2;
    return [{ type: 'shoot', playerId, strikerPos: 0, angle: defaultAngle, power: 0.6 }];
  },

  applyAction(state: CarromState, action: CarromAction): GameTransition<CarromState, CarromEvent> {
    if (state.phase === 'finished') {
      throw new CarromRuleError('GAME_FINISHED', 'This Carrom match has already finished.');
    }

    const seat = state.currentPlayerIndex;
    const shooter = state.players[seat];
    if (!shooter || shooter.id !== action.playerId) {
      throw new CarromRuleError('NOT_YOUR_TURN', 'It is not your turn to strike.');
    }

    if (
      !Number.isFinite(action.strikerPos) ||
      action.strikerPos < -1 ||
      action.strikerPos > 1 ||
      !Number.isFinite(action.angle) ||
      !Number.isFinite(action.power) ||
      action.power < CARROM_MIN_POWER ||
      action.power > CARROM_MAX_POWER
    ) {
      throw new CarromRuleError('INVALID_SHOT_PARAMETERS', 'Shot parameters are out of range.');
    }

    if (!isValidStrikerPosition(state.pieces, seat, state.players.length, action.strikerPos)) {
      throw new CarromRuleError('STRIKER_OVERLAP', 'Striker cannot overlap a coin on the baseline.');
    }

    const team = getCarromTeamForSeat(seat);
    const ownColor = state.ruleset === 'classic' ? (team === 0 ? 'white' : 'black') : null;
    const piecesBeforeShot = state.pieces;

    const sim = simulateCarromShot({
      pieces: piecesBeforeShot,
      seat,
      playerCount: state.players.length,
      strikerPos: action.strikerPos,
      angle: action.angle,
      power: action.power,
      recordFrames: false,
    });

    const pieceLookup = new Map(piecesBeforeShot.map((piece) => [piece.id, piece]));
    let whitePocketedNow = 0;
    let blackPocketedNow = 0;
    let queenPocketedNow = false;
    for (const id of sim.pocketedPieceIds) {
      const piece = pieceLookup.get(id);
      if (!piece) continue;
      if (piece.type === 'white') whitePocketedNow += 1;
      else if (piece.type === 'black') blackPocketedNow += 1;
      else if (piece.type === 'queen') queenPocketedNow = true;
    }

    const ownCoinsPocketedNow =
      state.ruleset === 'freestyle'
        ? whitePocketedNow + blackPocketedNow
        : ownColor === 'white'
          ? whitePocketedNow
          : blackPocketedNow;

    const nextPieces: CarromPiece[] = [...sim.finalPieces];
    const events: CarromEvent[] = [];
    let nextQueenState: CarromQueenState = state.queenState;
    const nextTeamScores: [number, number] = [state.teamScores[0], state.teamScores[1]];
    let extraTurn = false;
    let foulOccurred = sim.strikerPocketed;
    let pointsDelta = 0;
    let queenCoveredThisShot = false;

    const returnQueenToBoard = (reason: 'uncovered' | 'foul') => {
      if (!nextPieces.some((piece) => piece.id === 'queen')) {
        const spot = findCenterReturnSpot(nextPieces);
        nextPieces.push({ id: 'queen', type: 'queen', x: spot.x, y: spot.y });
      }
      nextQueenState = { status: 'on_board' };
      events.push({ type: 'queen_returned', reason });
    };

    // Handle pending Queen cover from the previous shot
    const wasPendingCoverByShooter =
      state.queenState.status === 'pending_cover' && state.queenState.holderTeam === team;

    if (foulOccurred) {
      if (wasPendingCoverByShooter || queenPocketedNow) {
        returnQueenToBoard('foul');
      }
      if (state.ruleset === 'classic' && ownColor) {
        const returnId = findNextReturnedCoinId(nextPieces, ownColor);
        if (returnId) {
          const spot = findCenterReturnSpot(nextPieces);
          nextPieces.push({ id: returnId, type: ownColor, x: spot.x, y: spot.y });
          events.push({ type: 'foul_committed', playerId: shooter.id, team, penalty: 'coin_returned' });
        } else {
          events.push({ type: 'foul_committed', playerId: shooter.id, team, penalty: 'turn_lost' });
        }
      } else {
        // Freestyle: deduct foul points (floored at 0)
        nextTeamScores[team] = Math.max(0, nextTeamScores[team] - CARROM_FOUL_POINTS);
        events.push({ type: 'foul_committed', playerId: shooter.id, team, penalty: 'points_deducted' });
      }
      extraTurn = false;
    } else {
      // Score freestyle coins pocketed on this shot
      if (state.ruleset === 'freestyle') {
        pointsDelta += whitePocketedNow * CARROM_WHITE_POINTS + blackPocketedNow * CARROM_BLACK_POINTS;
      }

      if (wasPendingCoverByShooter) {
        if (ownCoinsPocketedNow > 0) {
          nextQueenState = { status: 'covered', holderTeam: team, holderPlayerId: shooter.id };
          queenCoveredThisShot = true;
          if (state.ruleset === 'freestyle') pointsDelta += CARROM_QUEEN_POINTS;
          events.push({ type: 'queen_covered', playerId: shooter.id, team });
          extraTurn = true;
        } else {
          returnQueenToBoard('uncovered');
          extraTurn = false;
        }
      } else if (queenPocketedNow) {
        if (ownCoinsPocketedNow > 0) {
          nextQueenState = { status: 'covered', holderTeam: team, holderPlayerId: shooter.id };
          queenCoveredThisShot = true;
          if (state.ruleset === 'freestyle') pointsDelta += CARROM_QUEEN_POINTS;
          events.push({ type: 'queen_pocketed', playerId: shooter.id, team, coveredImmediately: true });
          events.push({ type: 'queen_covered', playerId: shooter.id, team });
          extraTurn = true;
        } else {
          nextQueenState = { status: 'pending_cover', holderTeam: team, holderPlayerId: shooter.id };
          events.push({ type: 'queen_pocketed', playerId: shooter.id, team, coveredImmediately: false });
          extraTurn = true;
        }
      } else if (ownCoinsPocketedNow > 0) {
        extraTurn = true;
      }

      // Classic rule safeguard: cannot clear your final coin while Queen is still on board
      if (state.ruleset === 'classic' && ownColor && nextQueenState.status === 'on_board') {
        if (countRemainingByType(nextPieces, ownColor) === 0) {
          const returnId = findNextReturnedCoinId(nextPieces, ownColor);
          if (returnId) {
            const spot = findCenterReturnSpot(nextPieces);
            nextPieces.push({ id: returnId, type: ownColor, x: spot.x, y: spot.y });
          }
          foulOccurred = true;
          extraTurn = false;
          events.push({ type: 'foul_committed', playerId: shooter.id, team, penalty: 'coin_returned' });
        }
      }
    }

    if (state.ruleset === 'freestyle' && pointsDelta > 0) {
      nextTeamScores[team] += pointsDelta;
    }

    const whiteRemaining = countRemainingByType(nextPieces, 'white');
    const blackRemaining = countRemainingByType(nextPieces, 'black');
    const whitePocketedTotal = 9 - whiteRemaining;
    const blackPocketedTotal = 9 - blackRemaining;

    if (state.ruleset === 'classic') {
      nextTeamScores[0] =
        whitePocketedTotal + (nextQueenState.status === 'covered' && nextQueenState.holderTeam === 0 ? 3 : 0);
      nextTeamScores[1] =
        blackPocketedTotal + (nextQueenState.status === 'covered' && nextQueenState.holderTeam === 1 ? 3 : 0);
    }

    // Check win conditions
    let winnerTeam: CarromTeam | null = null;
    let winReason: 'coins_cleared' | 'target_score' | 'board_cleared' | null = null;

    if (state.ruleset === 'classic') {
      if (whiteRemaining === 0 && nextQueenState.status !== 'on_board') {
        winnerTeam = 0;
        winReason = 'coins_cleared';
      } else if (blackRemaining === 0 && nextQueenState.status !== 'on_board') {
        winnerTeam = 1;
        winReason = 'coins_cleared';
      }
    } else {
      if (nextTeamScores[team] >= state.targetScore) {
        winnerTeam = team;
        winReason = 'target_score';
      } else if (whiteRemaining === 0 && blackRemaining === 0 && nextQueenState.status !== 'on_board') {
        if (nextTeamScores[0] > nextTeamScores[1]) winnerTeam = 0;
        else if (nextTeamScores[1] > nextTeamScores[0]) winnerTeam = 1;
        else if (nextQueenState.status === 'covered') winnerTeam = nextQueenState.holderTeam;
        else winnerTeam = team;
        winReason = 'board_cleared';
      }
    }

    const winnerId = winnerTeam === null ? null : winnerTeam === team ? shooter.id : state.players[winnerTeam]!.id;

    const nextTurnNumber = state.turnNumber + 1;
    const shotEvent: CarromEvent = {
      type: 'shot_taken',
      playerId: shooter.id,
      seat,
      strikerPos: action.strikerPos,
      angle: action.angle,
      power: action.power,
      pocketedPieceIds: sim.pocketedPieceIds,
      strikerPocketed: sim.strikerPocketed,
      extraTurn: winnerTeam === null && extraTurn,
    };

    const orderedEvents: CarromEvent[] = [shotEvent, ...events];
    if (winnerTeam !== null && winnerId !== null && winReason !== null) {
      orderedEvents.push({
        type: 'game_won',
        winnerId,
        winnerTeam,
        reason: winReason,
      });
    }

    const nextStats = state.stats.map((entry, index) => {
      if (index !== seat) return entry;
      return {
        shotsTaken: entry.shotsTaken + 1,
        coinsPocketed: entry.coinsPocketed + ownCoinsPocketedNow,
        queenCovered: entry.queenCovered + (queenCoveredThisShot ? 1 : 0),
        fouls: entry.fouls + (foulOccurred ? 1 : 0),
        pointsScored: entry.pointsScored + pointsDelta,
      };
    });

    const nextPlayerIndex = winnerTeam !== null ? seat : extraTurn ? seat : (seat + 1) % state.players.length;

    const nextState: CarromState = {
      ...state,
      pieces: nextPieces,
      pocketedCounts: [whitePocketedTotal, blackPocketedTotal],
      teamScores: nextTeamScores,
      queenState: nextQueenState,
      currentPlayerIndex: nextPlayerIndex,
      turnNumber: nextTurnNumber,
      phase: winnerTeam !== null ? 'finished' : 'awaiting_shot',
      stats: nextStats,
      lastShot: {
        turnNumber: nextTurnNumber,
        shooterId: shooter.id,
        seat,
        strikerPos: action.strikerPos,
        angle: action.angle,
        power: action.power,
        piecesBeforeShot,
        pocketedPieceIds: sim.pocketedPieceIds,
        strikerPocketed: sim.strikerPocketed,
      },
      winnerTeam,
      winnerId,
    };

    return { state: nextState, events: orderedEvents };
  },

  getPublicView(state: CarromState, playerId: string): CarromPublicView {
    return createPublicView(state, playerId);
  },

  isFinished(state: CarromState): boolean {
    return state.phase === 'finished';
  },

  getResult(state: CarromState): CarromResult | null {
    if (state.phase !== 'finished' || state.winnerTeam === null || state.winnerId === null) return null;
    const winnerTeam = state.winnerTeam;
    const standings = state.players.map((player, seat) => {
      const team = getCarromTeamForSeat(seat);
      return {
        playerId: player.id,
        team,
        placement: team === winnerTeam ? 1 : 2,
        score: state.teamScores[team],
      };
    });
    standings.sort((a, b) => a.placement - b.placement || b.score - a.score);
    return {
      winnerId: state.winnerId,
      winnerTeam,
      ruleset: state.ruleset,
      standings,
    };
  },
};
