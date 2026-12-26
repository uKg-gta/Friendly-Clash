import type { GameModule, GameTransition } from '../types.js';
import { simulatePenFightFlick } from './physics.js';
import {
  DEFAULT_PEN_FIGHT_RULESET,
  PEN_FIGHT_MAX_PLAYERS,
  PEN_FIGHT_MIN_PLAYERS,
  PEN_FIGHT_RULESETS,
  PEN_FIGHT_SKINS,
  PenFightRuleError,
  type PenFightAction,
  type PenFightEvent,
  type PenFightOptions,
  type PenFightPenState,
  type PenFightPlayer,
  type PenFightPlayerStats,
  type PenFightPublicView,
  type PenFightResult,
  type PenFightRuleset,
  type PenFightSkin,
  type PenFightStanding,
  type PenFightState,
} from './types.js';

const DEFAULT_SKINS_BY_SEAT: readonly PenFightSkin[] = ['ballpoint', 'gel', 'fountain', 'heavy_metal'];

export function isPenFightRuleset(value: unknown): value is PenFightRuleset {
  return typeof value === 'string' && (PEN_FIGHT_RULESETS as readonly string[]).includes(value);
}

export function isPenFightSkin(value: unknown): value is PenFightSkin {
  return typeof value === 'string' && (PEN_FIGHT_SKINS as readonly string[]).includes(value);
}

export function getPenFightTargetWins(ruleset: PenFightRuleset): number {
  return ruleset === 'best_of_5' ? 3 : 2;
}

export function createInitialDeskPens(players: readonly PenFightPlayer[]): readonly PenFightPenState[] {
  const count = players.length;
  const presets: readonly { readonly x: number; readonly y: number; readonly angle: number }[] =
    count === 2
      ? [
          { x: -0.52, y: 0, angle: Math.PI / 2 },
          { x: 0.52, y: 0, angle: -Math.PI / 2 },
        ]
      : count === 3
        ? [
            { x: -0.52, y: 0.28, angle: -Math.PI / 6 },
            { x: 0.52, y: 0.28, angle: (-5 * Math.PI) / 6 },
            { x: 0, y: -0.34, angle: Math.PI / 2 },
          ]
        : [
            { x: -0.54, y: -0.28, angle: Math.PI / 4 },
            { x: 0.54, y: -0.28, angle: (3 * Math.PI) / 4 },
            { x: 0.54, y: 0.28, angle: (-3 * Math.PI) / 4 },
            { x: -0.54, y: 0.28, angle: -Math.PI / 4 },
          ];

  return players.map((player, index) => {
    const spawn = presets[index] ?? { x: 0, y: 0, angle: 0 };
    return {
      playerId: player.id,
      skin: player.skin,
      x: spawn.x,
      y: spawn.y,
      angle: spawn.angle,
      vx: 0,
      vy: 0,
      omega: 0,
      onDesk: true,
      fellAtStep: null,
    };
  });
}

function findNextOnDeskPlayerIndex(
  players: readonly PenFightPlayer[],
  pens: readonly PenFightPenState[],
  fromIndex: number,
): number {
  const n = players.length;
  for (let offset = 1; offset <= n; offset += 1) {
    const candidate = (fromIndex + offset) % n;
    const playerId = players[candidate]!.id;
    const pen = pens.find((item) => item.playerId === playerId);
    if (pen?.onDesk) return candidate;
  }
  return (fromIndex + 1) % n;
}

function buildPublicView(state: PenFightState): PenFightPublicView {
  const currentPlayerId = state.players[state.currentPlayerIndex]?.id ?? state.players[0]!.id;
  return {
    gameId: 'pen_fight',
    ruleset: state.ruleset,
    targetWins: state.targetWins,
    phase: state.phase,
    roundNumber: state.roundNumber,
    turnNumber: state.turnNumber,
    players: state.players,
    currentPlayerId,
    pens: state.pens,
    lastFlick: state.lastFlick,
    lastRoundWinnerId: state.lastRoundWinnerId,
    winnerId: state.winnerId,
    stats: state.stats,
  };
}

export function getPenFightSpectatorView(state: PenFightState): PenFightPublicView {
  return buildPublicView(state);
}

function computeStandings(state: PenFightState): readonly PenFightStanding[] {
  const statsById = new Map(state.stats.map((s) => [s.playerId, s]));
  const sorted = [...state.players].sort((a, b) => {
    if (b.roundWins !== a.roundWins) return b.roundWins - a.roundWins;
    const sa = statsById.get(a.id);
    const sb = statsById.get(b.id);
    if ((sb?.knockoffs ?? 0) !== (sa?.knockoffs ?? 0)) {
      return (sb?.knockoffs ?? 0) - (sa?.knockoffs ?? 0);
    }
    return (sa?.flicks ?? 0) - (sb?.flicks ?? 0);
  });

  return sorted.map((player, index) => {
    const stat = statsById.get(player.id);
    return {
      playerId: player.id,
      placement: index + 1,
      roundWins: player.roundWins,
      knockoffs: stat?.knockoffs ?? 0,
      flicks: stat?.flicks ?? 0,
    };
  });
}

export const penFightGame: GameModule<
  PenFightOptions,
  PenFightState,
  PenFightAction,
  PenFightPublicView,
  PenFightResult,
  PenFightEvent
> = {
  id: 'pen_fight',
  minPlayers: PEN_FIGHT_MIN_PLAYERS,
  maxPlayers: PEN_FIGHT_MAX_PLAYERS,

  createInitialState(options: PenFightOptions): PenFightState {
    if (
      !options ||
      !Array.isArray(options.players) ||
      options.players.length < PEN_FIGHT_MIN_PLAYERS ||
      options.players.length > PEN_FIGHT_MAX_PLAYERS
    ) {
      throw new PenFightRuleError(
        'INVALID_PLAYER_COUNT',
        `Pen Fight requires ${PEN_FIGHT_MIN_PLAYERS} to ${PEN_FIGHT_MAX_PLAYERS} players.`,
      );
    }

    const seen = new Set<string>();
    const players: PenFightPlayer[] = options.players.map((entry, index) => {
      if (!entry.id || seen.has(entry.id)) {
        throw new PenFightRuleError('DUPLICATE_PLAYER', 'Pen Fight players must have unique IDs.');
      }
      seen.add(entry.id);
      const skin = entry.skin && isPenFightSkin(entry.skin) ? entry.skin : DEFAULT_SKINS_BY_SEAT[index % 4]!;
      return {
        id: entry.id,
        seat: index + 1,
        skin,
        roundWins: 0,
      };
    });

    const ruleset: PenFightRuleset = isPenFightRuleset(options.ruleset) ? options.ruleset : DEFAULT_PEN_FIGHT_RULESET;
    const targetWins = getPenFightTargetWins(ruleset);
    const stats: PenFightPlayerStats[] = players.map((player) => ({
      playerId: player.id,
      flicks: 0,
      knockoffs: 0,
      selfFalls: 0,
      roundsWon: 0,
    }));

    return {
      gameId: 'pen_fight',
      ruleset,
      targetWins,
      phase: 'playing',
      roundNumber: 1,
      turnNumber: 1,
      players,
      currentPlayerIndex: 0,
      roundStarterIndex: 0,
      pens: createInitialDeskPens(players),
      lastFlick: null,
      lastRoundWinnerId: null,
      winnerId: null,
      stats,
    };
  },

  getLegalActions(state: PenFightState, playerId: string): readonly PenFightAction[] {
    if (state.phase !== 'playing') return [];
    const activePlayer = state.players[state.currentPlayerIndex];
    if (!activePlayer || activePlayer.id !== playerId) return [];
    const pen = state.pens.find((item) => item.playerId === playerId);
    if (!pen || !pen.onDesk) return [];
    return [{ type: 'flick_pen', playerId, contactOffset: 0, angle: Math.atan2(-pen.y, -pen.x), power: 0.5 }];
  },

  applyAction(state: PenFightState, action: PenFightAction): GameTransition<PenFightState, PenFightEvent> {
    if (state.phase === 'finished') {
      throw new PenFightRuleError('GAME_FINISHED', 'This Pen Fight match has already finished.');
    }

    if (action.type === 'select_pen_skin') {
      if (!isPenFightSkin(action.skin)) {
        throw new PenFightRuleError('INVALID_SKIN', 'Choose a supported pen skin.');
      }
      const playerIndex = state.players.findIndex((p) => p.id === action.playerId);
      if (playerIndex === -1) {
        throw new PenFightRuleError('PLAYER_NOT_FOUND', 'Player is not seated in this Pen Fight match.');
      }
      const nextPlayers = state.players.map((player, index) =>
        index === playerIndex ? { ...player, skin: action.skin } : player,
      );
      const nextPens = state.pens.map((pen) =>
        pen.playerId === action.playerId ? { ...pen, skin: action.skin } : pen,
      );
      return {
        state: {
          ...state,
          players: nextPlayers,
          pens: nextPens,
        },
        events: [{ type: 'pen_skin_selected', playerId: action.playerId, skin: action.skin }],
      };
    }

    const activePlayer = state.players[state.currentPlayerIndex];
    if (!activePlayer || activePlayer.id !== action.playerId) {
      throw new PenFightRuleError('NOT_YOUR_TURN', 'Wait for your turn to flick your pen.');
    }

    if (
      !Number.isFinite(action.contactOffset) ||
      action.contactOffset < -1 ||
      action.contactOffset > 1 ||
      !Number.isFinite(action.angle) ||
      !Number.isFinite(action.power) ||
      action.power < 0.1 ||
      action.power > 1
    ) {
      throw new PenFightRuleError('INVALID_FLICK', 'Flick parameters must be finite and within legal bounds.');
    }

    const activePen = state.pens.find((p) => p.playerId === action.playerId);
    if (!activePen || !activePen.onDesk) {
      throw new PenFightRuleError('PEN_OFF_DESK', 'Your pen is already off the desk this round.');
    }

    const sim = simulatePenFightFlick(state.pens, action.playerId, action.contactOffset, action.angle, action.power);
    const events: PenFightEvent[] = [
      {
        type: 'pen_flicked',
        playerId: action.playerId,
        contactOffset: action.contactOffset,
        angle: action.angle,
        power: action.power,
        collisions: sim.collisions,
      },
    ];
    if (sim.collisions > 0) {
      events.push({ type: 'pen_collided', count: sim.collisions });
    }
    for (const fallenId of sim.knockedOffIds) {
      events.push({ type: 'pen_knocked_off', playerId: fallenId, byPlayerId: action.playerId });
    }

    const opponentKnockoffs = sim.knockedOffIds.filter((id) => id !== action.playerId).length;
    const selfFell = sim.knockedOffIds.includes(action.playerId);

    const nextStats = state.stats.map((item) =>
      item.playerId === action.playerId
        ? {
            ...item,
            flicks: item.flicks + 1,
            knockoffs: item.knockoffs + opponentKnockoffs,
            selfFalls: item.selfFalls + (selfFell ? 1 : 0),
          }
        : item,
    );

    const lastFlick = {
      sequence: (state.lastFlick?.sequence ?? 0) + 1,
      flickedBy: action.playerId,
      contactOffset: action.contactOffset,
      angle: action.angle,
      power: action.power,
      collisions: sim.collisions,
      knockedOffIds: sim.knockedOffIds,
      frames: sim.frames,
    };

    const remainingOnDesk = sim.pens.filter((pen) => pen.onDesk);

    // Round still ongoing
    if (remainingOnDesk.length > 1) {
      const nextPlayerIndex = findNextOnDeskPlayerIndex(state.players, sim.pens, state.currentPlayerIndex);
      return {
        state: {
          ...state,
          turnNumber: state.turnNumber + 1,
          currentPlayerIndex: nextPlayerIndex,
          pens: sim.pens,
          lastFlick,
          stats: nextStats,
        },
        events,
      };
    }

    // Round resolved: either 1 survivor or 0 survivors (simultaneous fall-off)
    let roundWinnerId: string | null = null;
    if (remainingOnDesk.length === 1) {
      roundWinnerId = remainingOnDesk[0]!.playerId;
    } else {
      // Determine last pen to stay on desk by highest fellAtStep
      const fallenThisRound = sim.pens
        .filter((pen) => pen.fellAtStep !== null)
        .sort((a, b) => (b.fellAtStep ?? 0) - (a.fellAtStep ?? 0));
      if (fallenThisRound.length >= 2 && fallenThisRound[0]!.fellAtStep !== fallenThisRound[1]!.fellAtStep) {
        roundWinnerId = fallenThisRound[0]!.playerId;
      }
    }

    if (roundWinnerId === null) {
      // Exact-step simultaneous fall-off -> draw round, reset pens
      events.push({ type: 'round_draw', roundNumber: state.roundNumber });
      const nextStarter = (state.roundStarterIndex + 1) % state.players.length;
      return {
        state: {
          ...state,
          roundNumber: state.roundNumber + 1,
          turnNumber: state.turnNumber + 1,
          roundStarterIndex: nextStarter,
          currentPlayerIndex: nextStarter,
          pens: createInitialDeskPens(state.players),
          lastFlick,
          lastRoundWinnerId: null,
          stats: nextStats,
        },
        events,
      };
    }

    events.push({ type: 'round_won', roundNumber: state.roundNumber, winnerId: roundWinnerId });
    const updatedPlayers = state.players.map((player) =>
      player.id === roundWinnerId ? { ...player, roundWins: player.roundWins + 1 } : player,
    );
    const updatedStats = nextStats.map((item) =>
      item.playerId === roundWinnerId ? { ...item, roundsWon: item.roundsWon + 1 } : item,
    );

    const winningPlayer = updatedPlayers.find((p) => p.id === roundWinnerId)!;
    if (winningPlayer.roundWins >= state.targetWins) {
      events.push({ type: 'match_finished', winnerId: roundWinnerId });
      return {
        state: {
          ...state,
          phase: 'finished',
          turnNumber: state.turnNumber + 1,
          players: updatedPlayers,
          pens: sim.pens,
          lastFlick,
          lastRoundWinnerId: roundWinnerId,
          winnerId: roundWinnerId,
          stats: updatedStats,
        },
        events,
      };
    }

    // Start next round with fresh desk positions and rotating starter
    const nextStarter = (state.roundStarterIndex + 1) % updatedPlayers.length;
    return {
      state: {
        ...state,
        roundNumber: state.roundNumber + 1,
        turnNumber: state.turnNumber + 1,
        players: updatedPlayers,
        roundStarterIndex: nextStarter,
        currentPlayerIndex: nextStarter,
        pens: createInitialDeskPens(updatedPlayers),
        lastFlick,
        lastRoundWinnerId: roundWinnerId,
        stats: updatedStats,
      },
      events,
    };
  },

  getPublicView(state: PenFightState): PenFightPublicView {
    return buildPublicView(state);
  },

  isFinished(state: PenFightState): boolean {
    return state.phase === 'finished';
  },

  getResult(state: PenFightState): PenFightResult | null {
    if (state.phase !== 'finished') return null;
    return {
      winnerId: state.winnerId,
      ruleset: state.ruleset,
      standings: computeStandings(state),
      stats: state.stats,
    };
  },
};
