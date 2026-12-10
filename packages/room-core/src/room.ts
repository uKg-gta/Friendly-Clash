import {
  LUDO_PLAYER_COLORS,
  LUDO_RULESETS,
  LudoRuleError,
  getLudoSpectatorView,
  ludoGame,
  type LudoAction,
  type LudoEvent,
  type LudoRuleset,
  type LudoState,
  type RandomSource,
} from '@friendly-clash/game-core';
import type {
  LobbyPlayer,
  LobbyView,
  PlayerIdentity,
  PlayerLimit,
  RoomAlarmResult,
  RoomSnapshot,
  TurnTimerSeconds,
} from './types.js';
import { RoomRuleError } from './types.js';
import { createSocialState } from './social.js';

export const DEFAULT_RECONNECT_GRACE_MS = 120_000;
export const DEFAULT_MAX_PLAYERS: PlayerLimit = 4;
export const DEFAULT_TURN_TIMER_SECONDS: TurnTimerSeconds = 60;
export const DEFAULT_RULESET: LudoRuleset = 'classic';
export const DEFAULT_ALLOW_SPECTATORS = true;

const PLAYER_LIMITS = [2, 3, 4] as const;
const TURN_TIMER_OPTIONS = [0, 30, 45, 60, 90] as const;

export function createRoomSnapshot(input: {
  readonly roomCode: string;
  readonly host: PlayerIdentity;
  readonly matchId?: string;
  readonly maxPlayers?: PlayerLimit;
  readonly turnTimerSeconds?: TurnTimerSeconds;
  readonly ruleset?: LudoRuleset;
  readonly allowSpectators?: boolean;
}): RoomSnapshot {
  const maxPlayers = input.maxPlayers ?? DEFAULT_MAX_PLAYERS;
  const turnTimerSeconds = input.turnTimerSeconds ?? DEFAULT_TURN_TIMER_SECONDS;
  const ruleset = input.ruleset ?? DEFAULT_RULESET;
  const allowSpectators = input.allowSpectators ?? DEFAULT_ALLOW_SPECTATORS;
  if (
    !PLAYER_LIMITS.includes(maxPlayers) ||
    !TURN_TIMER_OPTIONS.includes(turnTimerSeconds) ||
    !LUDO_RULESETS.includes(ruleset) ||
    typeof allowSpectators !== 'boolean'
  ) {
    throw new RoomRuleError('INVALID_ROOM_OPTIONS', 'Choose valid room options.');
  }
  const host: LobbyPlayer = {
    ...input.host,
    color: LUDO_PLAYER_COLORS[0],
    ready: false,
    connected: false,
  };

  return {
    matchId: input.matchId ?? '00000000-0000-4000-8000-000000000000',
    startedAt: null,
    endedAt: null,
    roomCode: input.roomCode,
    hostUserId: input.host.userId,
    phase: 'lobby',
    players: [host],
    maxPlayers,
    turnTimerSeconds,
    ruleset,
    allowSpectators,
    gameState: null,
    offlineUntil: {},
    turnDeadlineAt: null,
    social: createSocialState(),
  };
}

export function getLobbyView(snapshot: RoomSnapshot): LobbyView {
  return {
    roomCode: snapshot.roomCode,
    hostUserId: snapshot.hostUserId || null,
    phase: snapshot.phase,
    players: snapshot.players.map((player) => ({ ...player })),
    maxPlayers: snapshot.maxPlayers,
    turnTimerSeconds: snapshot.turnTimerSeconds,
    ruleset: snapshot.ruleset ?? DEFAULT_RULESET,
    allowSpectators: snapshot.allowSpectators ?? DEFAULT_ALLOW_SPECTATORS,
  };
}

export function getCurrentPlayerId(state: LudoState | null): string | null {
  if (!state) return null;
  return state.players[state.currentPlayerIndex]?.id ?? null;
}

export function getPlayerPublicView(snapshot: RoomSnapshot, userId: string) {
  if (!snapshot.gameState) return null;
  return ludoGame.getPublicView(snapshot.gameState, userId);
}

/** Public match snapshot for a non-player; legal actions are always empty. */
export function getSpectatorPublicView(snapshot: RoomSnapshot, userId: string) {
  if (!snapshot.gameState) return null;
  return getLudoSpectatorView(snapshot.gameState, userId);
}

function requireLobby(snapshot: RoomSnapshot): void {
  if (snapshot.phase !== 'lobby') {
    throw new RoomRuleError('NOT_IN_LOBBY', 'This action is only available in the lobby.');
  }
}

function requirePlayer(snapshot: RoomSnapshot, userId: string): LobbyPlayer {
  const player = snapshot.players.find((item) => item.userId === userId);
  if (!player) {
    throw new RoomRuleError('NOT_ROOM_PLAYER', 'You are not a player in this room.');
  }
  return player;
}

function requireHost(snapshot: RoomSnapshot, userId: string): void {
  requirePlayer(snapshot, userId);
  if (snapshot.hostUserId !== userId) {
    throw new RoomRuleError('NOT_ROOM_HOST', 'Only the room host can change room options or start the match.');
  }
}

function removeLobbyPlayer(snapshot: RoomSnapshot, userId: string): RoomSnapshot {
  const players = snapshot.players.filter((player) => player.userId !== userId);
  const hostUserId = snapshot.hostUserId === userId ? (players[0]?.userId ?? '') : snapshot.hostUserId;
  const offlineUntil = { ...snapshot.offlineUntil };
  delete offlineUntil[userId];

  return { ...snapshot, players, hostUserId, offlineUntil };
}

function withTurnDeadline(snapshot: RoomSnapshot, now: number): RoomSnapshot {
  const playerId = getCurrentPlayerId(snapshot.gameState);
  if (snapshot.phase !== 'playing' || snapshot.turnTimerSeconds === 0 || !playerId) {
    return { ...snapshot, turnDeadlineAt: null };
  }
  return { ...snapshot, turnDeadlineAt: now + snapshot.turnTimerSeconds * 1_000 };
}

/** Connect or restore a player. Active socket detection is supplied by the transport adapter. */
export function connectPlayer(
  snapshot: RoomSnapshot,
  identity: PlayerIdentity,
  now: number,
  hasActiveSocket: boolean,
): RoomSnapshot {
  let next = snapshot;
  const current = next.players.find((player) => player.userId === identity.userId);
  const offlineDeadline = next.offlineUntil[identity.userId];
  const expired = current && typeof offlineDeadline === 'number' && offlineDeadline > 0 && offlineDeadline <= now;

  if (expired && current) {
    if (next.phase === 'lobby') {
      next = removeLobbyPlayer(next, identity.userId);
    } else {
      throw new RoomRuleError('RECONNECT_EXPIRED', 'Your room reconnection window has expired.');
    }
  }

  const existing = next.players.find((player) => player.userId === identity.userId);
  if (existing) {
    if (existing.connected && hasActiveSocket) {
      throw new RoomRuleError('PLAYER_ALREADY_CONNECTED', 'This account is already connected to the room.');
    }
    return {
      ...next,
      players: next.players.map((player) =>
        player.userId === identity.userId ? { ...player, connected: true } : player,
      ),
      offlineUntil: Object.fromEntries(Object.entries(next.offlineUntil).filter(([id]) => id !== identity.userId)),
    };
  }

  if (next.phase !== 'lobby') {
    throw new RoomRuleError('MATCH_ALREADY_STARTED', 'This match has already started.');
  }
  if (next.players.length >= next.maxPlayers) {
    throw new RoomRuleError('ROOM_FULL', 'This room has no free seats.');
  }

  const color = LUDO_PLAYER_COLORS.find((candidate) => !next.players.some((player) => player.color === candidate));
  if (!color) {
    throw new RoomRuleError('ROOM_FULL', 'This room has no free seats.');
  }

  return {
    ...next,
    hostUserId: next.hostUserId || identity.userId,
    players: [...next.players, { ...identity, color, ready: false, connected: true }],
  };
}

export function disconnectPlayer(
  snapshot: RoomSnapshot,
  userId: string,
  now: number,
  anotherSocketConnected: boolean,
  reconnectGraceMs = DEFAULT_RECONNECT_GRACE_MS,
): RoomSnapshot {
  if (anotherSocketConnected || !snapshot.players.some((player) => player.userId === userId)) return snapshot;
  return {
    ...snapshot,
    players: snapshot.players.map((player) => (player.userId === userId ? { ...player, connected: false } : player)),
    offlineUntil: { ...snapshot.offlineUntil, [userId]: now + reconnectGraceMs },
  };
}

export function setPlayerReady(snapshot: RoomSnapshot, userId: string, ready: boolean): RoomSnapshot {
  requireLobby(snapshot);
  requirePlayer(snapshot, userId);
  return {
    ...snapshot,
    players: snapshot.players.map((player) => (player.userId === userId ? { ...player, ready } : player)),
  };
}

export function setRoomOptions(
  snapshot: RoomSnapshot,
  userId: string,
  maxPlayers: number,
  turnTimerSeconds: number,
  options?: { readonly ruleset?: LudoRuleset; readonly allowSpectators?: boolean },
): RoomSnapshot {
  requireLobby(snapshot);
  requireHost(snapshot, userId);

  const nextRuleset = options?.ruleset ?? snapshot.ruleset ?? DEFAULT_RULESET;
  const nextAllowSpectators = options?.allowSpectators ?? snapshot.allowSpectators ?? DEFAULT_ALLOW_SPECTATORS;

  if (
    !PLAYER_LIMITS.includes(maxPlayers as PlayerLimit) ||
    maxPlayers < snapshot.players.length ||
    !TURN_TIMER_OPTIONS.includes(turnTimerSeconds as TurnTimerSeconds) ||
    !LUDO_RULESETS.includes(nextRuleset) ||
    typeof nextAllowSpectators !== 'boolean'
  ) {
    throw new RoomRuleError(
      'INVALID_ROOM_OPTIONS',
      'Choose a valid player limit, turn timer, ruleset, and spectator setting.',
    );
  }

  return {
    ...snapshot,
    maxPlayers: maxPlayers as PlayerLimit,
    turnTimerSeconds: turnTimerSeconds as TurnTimerSeconds,
    ruleset: nextRuleset,
    allowSpectators: nextAllowSpectators,
  };
}

export function startMatch(snapshot: RoomSnapshot, userId: string, now: number): RoomSnapshot {
  requireLobby(snapshot);
  requireHost(snapshot, userId);

  if (snapshot.players.length < 2) {
    throw new RoomRuleError('NOT_ENOUGH_PLAYERS', 'Classic Ludo needs at least two players.');
  }
  if (snapshot.players.some((player) => !player.ready || !player.connected)) {
    throw new RoomRuleError('PLAYERS_NOT_READY', 'Every connected player must be ready before the host can start.');
  }

  const gameState = ludoGame.createInitialState({
    players: snapshot.players.map((player) => ({ id: player.userId, color: player.color })),
    ruleset: snapshot.ruleset ?? DEFAULT_RULESET,
  });
  return withTurnDeadline({ ...snapshot, phase: 'playing', gameState, startedAt: now, endedAt: null }, now);
}

export function applyPlayerAction(
  snapshot: RoomSnapshot,
  userId: string,
  action: { readonly type: 'roll' } | { readonly type: 'move_token'; readonly tokenIndex: number },
  now: number,
  rng: RandomSource,
): { readonly snapshot: RoomSnapshot; readonly events: readonly LudoEvent[] } {
  const state = snapshot.gameState;
  if (!state || snapshot.phase !== 'playing') {
    throw new RoomRuleError('MATCH_NOT_STARTED', 'The Ludo match has not started.');
  }
  requirePlayer(snapshot, userId);

  const previousPlayerId = getCurrentPlayerId(state);
  const previousPhase = state.phase;
  const transition = ludoGame.applyAction(
    state,
    action.type === 'roll'
      ? { type: 'roll', playerId: userId }
      : { type: 'move_token', playerId: userId, tokenIndex: action.tokenIndex },
    rng,
  );
  const finished = ludoGame.isFinished(transition.state);
  let next: RoomSnapshot = {
    ...snapshot,
    gameState: transition.state,
    phase: finished ? 'finished' : 'playing',
    endedAt: finished ? now : snapshot.endedAt,
  };

  const shouldResetTimer =
    getCurrentPlayerId(transition.state) !== previousPlayerId ||
    previousPhase === 'awaiting_move' ||
    transition.events.some((event) => event.type === 'extra_turn');
  if (shouldResetTimer || finished) next = withTurnDeadline(next, now);

  return { snapshot: next, events: transition.events };
}

function autoPlayCurrentTurn(
  snapshot: RoomSnapshot,
  rng: RandomSource,
): { readonly snapshot: RoomSnapshot; readonly events: readonly LudoEvent[] } {
  const state = snapshot.gameState;
  if (!state) return { snapshot, events: [] };
  const initialPlayerId = getCurrentPlayerId(state);
  if (!initialPlayerId) return { snapshot, events: [] };

  const events: LudoEvent[] = [];
  let gameState = state;
  let phase = snapshot.phase;

  for (let attempt = 0; attempt < 8; attempt += 1) {
    if (phase !== 'playing' || getCurrentPlayerId(gameState) !== initialPlayerId) break;
    const actions: readonly LudoAction[] = ludoGame.getLegalActions(gameState, initialPlayerId);
    if (actions.length === 0) break;
    const selected = actions[Math.floor(rng() * actions.length)]!;
    const transition = ludoGame.applyAction(gameState, selected, rng);
    gameState = transition.state;
    events.push(...transition.events);
    if (ludoGame.isFinished(gameState)) {
      phase = 'finished';
      break;
    }
  }

  return { snapshot: { ...snapshot, gameState, phase }, events };
}

/** Apply durable offline and turn deadlines without reading a clock or touching storage. */
export function applyRoomAlarm(snapshot: RoomSnapshot, now: number, rng: RandomSource): RoomAlarmResult {
  let next: RoomSnapshot = { ...snapshot, offlineUntil: { ...snapshot.offlineUntil } };
  let changed = false;

  for (const [userId, deadline] of Object.entries(next.offlineUntil)) {
    if (deadline > now) continue;
    if (next.phase === 'lobby') {
      next = removeLobbyPlayer(next, userId);
      changed = true;
    }
    // In a match the expired deadline remains as a tombstone, blocking late rejoin.
  }

  let timedOutPlayerId: string | null = null;
  let events: readonly LudoEvent[] = [];
  if (next.phase === 'playing' && next.turnDeadlineAt !== null && next.turnDeadlineAt <= now) {
    timedOutPlayerId = getCurrentPlayerId(next.gameState);
    const timeout = autoPlayCurrentTurn(next, rng);
    next = withTurnDeadline(timeout.snapshot, now);
    if (next.phase === 'finished') next = { ...next, endedAt: now };
    events = timeout.events;
    changed = true;
  }

  return { snapshot: next, changed, timedOutPlayerId, events };
}

export function leavePlayer(
  snapshot: RoomSnapshot,
  userId: string,
  now: number,
  reconnectGraceMs = DEFAULT_RECONNECT_GRACE_MS,
): RoomSnapshot {
  if (!snapshot.players.some((player) => player.userId === userId)) return snapshot;
  if (snapshot.phase === 'lobby') return removeLobbyPlayer(snapshot, userId);
  return disconnectPlayer(snapshot, userId, now, false, reconnectGraceMs);
}

export function getNextAlarmAt(snapshot: RoomSnapshot, now: number): number | null {
  const deadlines = [snapshot.turnDeadlineAt, ...Object.values(snapshot.offlineUntil)].filter(
    (value): value is number => typeof value === 'number' && value > now,
  );
  return deadlines.length > 0 ? Math.min(...deadlines) : null;
}

export function isRoomRuleError(error: unknown): error is RoomRuleError {
  return error instanceof RoomRuleError;
}

export function getLudoRuleError(error: unknown): error is LudoRuleError {
  return error instanceof LudoRuleError;
}
