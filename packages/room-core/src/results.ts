import { ludoGame, unoGame, type LudoRuleset, type UnoPlayerStats } from '@friendly-clash/game-core';
import { isUnoGameState } from './room.js';
import type { GameId, RoomSnapshot } from './types.js';

export type MatchResultStatus = 'finished' | 'abandoned';

export type LudoMatchPlayerStats = { readonly rolls: number; readonly sixes: number; readonly captures: number };

export interface MatchResultPayload {
  readonly matchId: string;
  readonly game: GameId;
  readonly roomCode: string;
  readonly startedAt: string | null;
  readonly endedAt: string;
  readonly status: MatchResultStatus;
  readonly resultSummary: { readonly winnerId: string | null; readonly reason: string; readonly ruleset?: LudoRuleset };
  readonly players: readonly {
    readonly userId: string;
    readonly seat: number;
    readonly colour: string;
    readonly placement: number | null;
    readonly won: boolean;
    readonly stats: LudoMatchPlayerStats | UnoPlayerStats;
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
