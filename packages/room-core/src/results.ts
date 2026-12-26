import {
  carromGame,
  dartsGame,
  guessThePersonGame,
  ludoGame,
  penFightGame,
  scribbleGame,
  unoGame,
  type CarromPlayerStats,
  type DartsPlayerStats,
  type GuessThePersonPlayerStats,
  type PenFightPlayerStats,
  type ScribblePlayerStats,
  type UnoPlayerStats,
} from '@friendly-clash/game-core';
import {
  isCarromGameState,
  isConversationCardsGameState,
  isDartsGameState,
  isGuessThePersonGameState,
  isPenFightGameState,
  isScribbleGameState,
  isTruthOrDareGameState,
  isUnoGameState,
} from './room.js';
import type { GameId, RoomRuleset, RoomSnapshot } from './types.js';

export type MatchResultStatus = 'finished' | 'abandoned';

export type LudoMatchPlayerStats = { readonly rolls: number; readonly sixes: number; readonly captures: number };
export type ScribbleMatchPlayerStats = Omit<ScribblePlayerStats, 'playerId'>;
export type GuessThePersonMatchPlayerStats = Omit<GuessThePersonPlayerStats, 'playerId'>;
export type DartsMatchPlayerStats = Omit<DartsPlayerStats, 'playerId'>;
export type PenFightMatchPlayerStats = Omit<PenFightPlayerStats, 'playerId'>;

export interface MatchResultPayload {
  readonly matchId: string;
  readonly game: GameId;
  readonly roomCode: string;
  readonly startedAt: string | null;
  readonly endedAt: string;
  readonly status: MatchResultStatus;
  readonly resultSummary: { readonly winnerId: string | null; readonly reason: string; readonly ruleset?: RoomRuleset };
  readonly players: readonly {
    readonly userId: string;
    readonly seat: number;
    readonly colour: string;
    readonly placement: number | null;
    readonly won: boolean;
    readonly stats:
      | LudoMatchPlayerStats
      | UnoPlayerStats
      | CarromPlayerStats
      | ScribbleMatchPlayerStats
      | GuessThePersonMatchPlayerStats
      | DartsMatchPlayerStats
      | PenFightMatchPlayerStats;
  }[];
}

/** Build the persisted result only from the server-owned room and game snapshots. */
export function buildMatchResultPayload(
  snapshot: RoomSnapshot,
  status: MatchResultStatus,
  endedAt: number,
  reason: string,
): MatchResultPayload | null {
  const startedAt = snapshot.startedAt;
  if (
    typeof snapshot.matchId !== 'string' ||
    (startedAt !== null && (typeof startedAt !== 'number' || !Number.isFinite(startedAt))) ||
    !snapshot.gameState ||
    snapshot.players.length < 2 ||
    !Number.isFinite(endedAt) ||
    (startedAt !== null && endedAt < startedAt)
  )
    return null;

  // Conversation Cards and Truth or Dare sessions are non-competitive and never enter match results or leaderboards.
  if (isConversationCardsGameState(snapshot.gameState) || isTruthOrDareGameState(snapshot.gameState)) {
    return null;
  }

  if (isGuessThePersonGameState(snapshot.gameState)) {
    const gtpState = snapshot.gameState;
    const result = status === 'finished' ? guessThePersonGame.getResult(gtpState) : null;
    if (status === 'finished' && (!result || snapshot.phase !== 'finished')) return null;
    const winnerId = result?.winnerId ?? null;
    const placementByPlayer = new Map<string, number>(
      (result?.standings ?? []).map((standing) => [standing.playerId, standing.placement]),
    );

    return {
      matchId: snapshot.matchId,
      game: 'guess_the_person',
      roomCode: snapshot.roomCode,
      startedAt: startedAt === null ? null : new Date(startedAt).toISOString(),
      endedAt: new Date(endedAt).toISOString(),
      status,
      resultSummary: { winnerId, reason, ruleset: gtpState.ruleset },
      players: snapshot.players.map((player, index) => {
        const placement = status === 'abandoned' ? null : (placementByPlayer.get(player.userId) ?? index + 1);
        const won = status === 'finished' && player.userId === winnerId;
        const item = gtpState.stats[index];
        return {
          userId: player.userId,
          seat: index + 1,
          colour: player.color,
          placement,
          won,
          stats: {
            questionsAsked: item?.questionsAsked ?? 0,
            questionsAnswered: item?.questionsAnswered ?? 0,
            charactersFlipped: item?.charactersFlipped ?? 0,
            correctGuess: item?.correctGuess ?? 0,
          },
        };
      }),
    };
  }

  if (isPenFightGameState(snapshot.gameState)) {
    const penFightState = snapshot.gameState;
    const result = status === 'finished' ? penFightGame.getResult(penFightState) : null;
    if (status === 'finished' && (!result || snapshot.phase !== 'finished')) return null;
    const winnerId = result?.winnerId ?? null;
    const placementByPlayer = new Map<string, number>(
      (result?.standings ?? []).map((standing) => [standing.playerId, standing.placement]),
    );

    return {
      matchId: snapshot.matchId,
      game: 'pen_fight',
      roomCode: snapshot.roomCode,
      startedAt: startedAt === null ? null : new Date(startedAt).toISOString(),
      endedAt: new Date(endedAt).toISOString(),
      status,
      resultSummary: { winnerId, reason, ruleset: penFightState.ruleset },
      players: snapshot.players.map((player, index) => {
        const placement = status === 'abandoned' ? null : (placementByPlayer.get(player.userId) ?? index + 1);
        const won = status === 'finished' && winnerId !== null && player.userId === winnerId;
        const item = penFightState.stats[index];
        return {
          userId: player.userId,
          seat: index + 1,
          colour: player.color,
          placement,
          won,
          stats: {
            flicks: item?.flicks ?? 0,
            knockoffs: item?.knockoffs ?? 0,
            selfFalls: item?.selfFalls ?? 0,
            roundsWon: item?.roundsWon ?? 0,
          },
        };
      }),
    };
  }

  if (isDartsGameState(snapshot.gameState)) {
    const dartsState = snapshot.gameState;
    const result = status === 'finished' ? dartsGame.getResult(dartsState) : null;
    if (status === 'finished' && (!result || snapshot.phase !== 'finished')) return null;
    const winnerId = result?.winnerId ?? null;
    const placementByPlayer = new Map<string, number>(
      (result?.standings ?? []).map((standing) => [standing.playerId, standing.placement]),
    );

    return {
      matchId: snapshot.matchId,
      game: 'darts',
      roomCode: snapshot.roomCode,
      startedAt: startedAt === null ? null : new Date(startedAt).toISOString(),
      endedAt: new Date(endedAt).toISOString(),
      status,
      resultSummary: { winnerId, reason, ruleset: dartsState.ruleset },
      players: snapshot.players.map((player, index) => {
        const placement = status === 'abandoned' ? null : (placementByPlayer.get(player.userId) ?? index + 1);
        const won = status === 'finished' && winnerId !== null && player.userId === winnerId;
        const item = dartsState.stats[index];
        return {
          userId: player.userId,
          seat: index + 1,
          colour: player.color,
          placement,
          won,
          stats: {
            dartsThrown: item?.dartsThrown ?? 0,
            totalPoints: item?.totalPoints ?? 0,
            bullseyes: item?.bullseyes ?? 0,
            triples: item?.triples ?? 0,
            doubles: item?.doubles ?? 0,
            busts: item?.busts ?? 0,
            highestTurn: item?.highestTurn ?? 0,
          },
        };
      }),
    };
  }

  if (isScribbleGameState(snapshot.gameState)) {
    const scribbleState = snapshot.gameState;
    const result = status === 'finished' ? scribbleGame.getResult(scribbleState) : null;
    if (status === 'finished' && (!result || snapshot.phase !== 'finished')) return null;
    const winnerId = result?.winnerId ?? null;
    const placementByPlayer = new Map<string, number>(
      (result?.standings ?? []).map((standing) => [standing.playerId, standing.placement]),
    );

    return {
      matchId: snapshot.matchId,
      game: 'scribble',
      roomCode: snapshot.roomCode,
      startedAt: startedAt === null ? null : new Date(startedAt).toISOString(),
      endedAt: new Date(endedAt).toISOString(),
      status,
      resultSummary: { winnerId, reason, ruleset: scribbleState.ruleset },
      players: snapshot.players.map((player, index) => {
        const placement = status === 'abandoned' ? null : (placementByPlayer.get(player.userId) ?? index + 1);
        const won = status === 'finished' && player.userId === winnerId;
        const item = scribbleState.stats[index];
        return {
          userId: player.userId,
          seat: index + 1,
          colour: player.color,
          placement,
          won,
          stats: {
            pointsScored: item?.pointsScored ?? 0,
            correctGuesses: item?.correctGuesses ?? 0,
            wordsDrawn: item?.wordsDrawn ?? 0,
            fastGuesses: item?.fastGuesses ?? 0,
          },
        };
      }),
    };
  }

  if (isUnoGameState(snapshot.gameState)) {
    const unoState = snapshot.gameState;
    const result = status === 'finished' ? unoGame.getResult(unoState) : null;
    if (status === 'finished' && (!result || snapshot.phase !== 'finished')) return null;
    const winnerId = result?.winnerId ?? null;
    const placementByPlayer = new Map<string, number>(
      (result?.standings ?? []).map((standing, idx) => [standing.playerId, idx + 1]),
    );
    const statsByPlayer = new Map<string, UnoPlayerStats>(
      (
        result?.stats ??
        unoState.stats.map((item, index) => ({
          playerId: unoState.players[index]!.id,
          ...item,
        }))
      ).map((item) => [item.playerId, item]),
    );

    return {
      matchId: snapshot.matchId,
      game: 'uno',
      roomCode: snapshot.roomCode,
      startedAt: startedAt === null ? null : new Date(startedAt).toISOString(),
      endedAt: new Date(endedAt).toISOString(),
      status,
      resultSummary: { winnerId, reason },
      players: snapshot.players.map((player, index) => {
        const won = status === 'finished' && player.userId === winnerId;
        const item = statsByPlayer.get(player.userId);
        return {
          userId: player.userId,
          seat: index + 1,
          colour: player.color,
          placement: status === 'abandoned' ? null : (placementByPlayer.get(player.userId) ?? index + 1),
          won,
          stats: {
            cardsPlayed: item?.cardsPlayed ?? 0,
            cardsDrawn: item?.cardsDrawn ?? 0,
            skipsInflicted: item?.skipsInflicted ?? 0,
            drawPenaltiesInflicted: item?.drawPenaltiesInflicted ?? 0,
            unoCalls: item?.unoCalls ?? 0,
          },
        };
      }),
    };
  }

  if (isCarromGameState(snapshot.gameState)) {
    const carromState = snapshot.gameState;
    const result = status === 'finished' ? carromGame.getResult(carromState) : null;
    if (status === 'finished' && (!result || snapshot.phase !== 'finished')) return null;
    const winnerId = result?.winnerId ?? null;
    const placementByPlayer = new Map<string, number>(
      (result?.standings ?? []).map((standing) => [standing.playerId, standing.placement]),
    );

    return {
      matchId: snapshot.matchId,
      game: 'carrom',
      roomCode: snapshot.roomCode,
      startedAt: startedAt === null ? null : new Date(startedAt).toISOString(),
      endedAt: new Date(endedAt).toISOString(),
      status,
      resultSummary: { winnerId, reason, ruleset: carromState.ruleset },
      players: snapshot.players.map((player, index) => {
        const placement = status === 'abandoned' ? null : (placementByPlayer.get(player.userId) ?? 2);
        const won = status === 'finished' && placement === 1;
        const item = carromState.stats[index];
        return {
          userId: player.userId,
          seat: index + 1,
          colour: player.color,
          placement,
          won,
          stats: {
            shotsTaken: item?.shotsTaken ?? 0,
            coinsPocketed: item?.coinsPocketed ?? 0,
            queenCovered: item?.queenCovered ?? 0,
            fouls: item?.fouls ?? 0,
            pointsScored: item?.pointsScored ?? 0,
          },
        };
      }),
    };
  }

  const ludoState = snapshot.gameState;
  const result = status === 'finished' ? ludoGame.getResult(ludoState) : null;
  if (status === 'finished' && (!result || snapshot.phase !== 'finished')) return null;
  const winnerId = result?.winnerId ?? null;
  const stats = new Map(
    (
      result?.stats ??
      ludoState.stats.map((item, index) => ({
        playerId: ludoState.players[index]!.id,
        rolls: item.rolls,
        sixes: item.sixes,
        captures: item.captures,
      }))
    ).map((item) => [item.playerId, item]),
  );

  return {
    matchId: snapshot.matchId,
    game: 'ludo',
    roomCode: snapshot.roomCode,
    startedAt: startedAt === null ? null : new Date(startedAt).toISOString(),
    endedAt: new Date(endedAt).toISOString(),
    status,
    resultSummary: { winnerId, reason, ruleset: snapshot.ruleset ?? ludoState.ruleset ?? 'classic' },
    players: snapshot.players.map((player, index) => {
      const won = status === 'finished' && player.userId === winnerId;
      const item = stats.get(player.userId);
      return {
        userId: player.userId,
        seat: index + 1,
        colour: player.color,
        placement: status === 'abandoned' ? null : won ? 1 : 2,
        won,
        stats: {
          rolls: item?.rolls ?? 0,
          sixes: item?.sixes ?? 0,
          captures: item?.captures ?? 0,
        },
      };
    }),
  };
}
