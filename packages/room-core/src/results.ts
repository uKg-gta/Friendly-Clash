import { ludoGame, type LudoRuleset } from '@friendly-clash/game-core';
import type { RoomSnapshot } from './types.js';

export type MatchResultStatus = 'finished' | 'abandoned';

export interface MatchResultPayload {
  readonly matchId: string;
  readonly game: 'ludo';
  readonly roomCode: string;
  readonly startedAt: string | null;
  readonly endedAt: string;
  readonly status: MatchResultStatus;
  readonly resultSummary: { readonly winnerId: string | null; readonly reason: string; readonly ruleset: LudoRuleset };
  readonly players: readonly {
    readonly userId: string;
    readonly seat: number;
    readonly colour: string;
    readonly placement: number | null;
    readonly won: boolean;
    readonly stats: { readonly rolls: number; readonly sixes: number; readonly captures: number };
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

  const result = status === 'finished' ? ludoGame.getResult(snapshot.gameState) : null;
  if (status === 'finished' && (!result || snapshot.phase !== 'finished')) return null;
  const winnerId = result?.winnerId ?? null;
  const stats = new Map(
    (
      result?.stats ??
      snapshot.gameState.stats.map((item, index) => ({
        playerId: snapshot.gameState!.players[index]!.id,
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
    resultSummary: { winnerId, reason, ruleset: snapshot.ruleset ?? snapshot.gameState.ruleset ?? 'classic' },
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
