import {
  LUDO_PLAYER_COLORS,
  LudoRuleError,
  ludoGame,
  type LudoEvent,
  type LudoPublicView,
  type LudoState,
  type RandomSource,
} from '@friendly-clash/game-core';
import type {
  ClientLudoAction,
  LobbyPlayer,
  PlayerIdentity,
  PlayerLimit,
  RoomPhase,
  TurnTimerSeconds,
} from '@friendly-clash/protocol';

export const RECONNECT_GRACE_MS = 120_000;
export interface RoomSnapshot {
  readonly roomCode: string;
  readonly hostUserId: string;
  readonly phase: RoomPhase;
  readonly players: readonly LobbyPlayer[];
  readonly maxPlayers: PlayerLimit;
  readonly turnTimerSeconds: TurnTimerSeconds;
  readonly gameState: LudoState | null;
  readonly offlineUntil: Readonly<Record<string, number>>;
  readonly turnDeadlineAt: number | null;
}
export class RoomRuleError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'RoomRuleError';
  }
}
function currentPlayerId(state: LudoState | null): string | null {
  return state?.players[state.currentPlayerIndex]?.id ?? null;
}
function requirePlayer(state: RoomSnapshot, userId: string): LobbyPlayer {
  const player = state.players.find((item) => item.userId === userId);
  if (!player) throw new RoomRuleError('NOT_IN_ROOM', 'You are not a player in this room.');
  return player;
}
function requireLobby(state: RoomSnapshot): void {
  if (state.phase !== 'lobby') throw new RoomRuleError('NOT_IN_LOBBY', 'This action is only available in the lobby.');
}
function requireHost(state: RoomSnapshot, userId: string): void {
  requirePlayer(state, userId);
  if (state.hostUserId !== userId)
    throw new RoomRuleError('HOST_ONLY', 'Only the room host can change room options or start the match.');
}
export function createRoomSnapshot(roomCode: string, host: PlayerIdentity): RoomSnapshot {
  return {
    roomCode,
    hostUserId: host.userId,
    phase: 'lobby',
    players: [{ ...host, color: LUDO_PLAYER_COLORS[0], ready: false, connected: false }],
    maxPlayers: 4,
    turnTimerSeconds: 60,
    gameState: null,
    offlineUntil: {},
    turnDeadlineAt: null,
  };
}
function removeLobbyPlayer(state: RoomSnapshot, userId: string): RoomSnapshot {
  const players = state.players.filter((player) => player.userId !== userId);
  const hostUserId = state.hostUserId === userId ? (players[0]?.userId ?? '') : state.hostUserId;
  const offlineUntil = { ...state.offlineUntil };
  delete offlineUntil[userId];
  return { ...state, players, hostUserId, offlineUntil };
}
export function joinRoom(
  initial: RoomSnapshot,
  identity: PlayerIdentity,
  now: number,
  hasActiveSession: boolean,
): RoomSnapshot {
  let state = initial;
  const current = state.players.find((player) => player.userId === identity.userId);
  const deadline = state.offlineUntil[identity.userId] ?? 0;
  const expired = Boolean(current && deadline > 0 && deadline <= now);
  if (expired && state.phase === 'lobby') state = removeLobbyPlayer(state, identity.userId);
  else if (expired && current)
    throw new RoomRuleError('RECONNECT_EXPIRED', 'Your room reconnection window has expired.');
  const existing = state.players.find((player) => player.userId === identity.userId);
  if (existing) {
    if (existing.connected && hasActiveSession)
      throw new RoomRuleError('PLAYER_ALREADY_CONNECTED', 'This account is already connected to the room.');
    return {
      ...state,
      players: state.players.map((player) =>
        player.userId === identity.userId ? { ...player, connected: true } : player,
      ),
      offlineUntil: Object.fromEntries(Object.entries(state.offlineUntil).filter(([id]) => id !== identity.userId)),
    };
  }
  if (state.phase !== 'lobby') throw new RoomRuleError('MATCH_ALREADY_STARTED', 'This match has already started.');
  if (state.players.length >= state.maxPlayers) throw new RoomRuleError('ROOM_FULL', 'This room has no free seats.');
  const color = LUDO_PLAYER_COLORS.find((candidate) => !state.players.some((player) => player.color === candidate));
  if (!color) throw new RoomRuleError('ROOM_FULL', 'This room has no free seats.');
  return {
    ...state,
    hostUserId: state.hostUserId || identity.userId,
    players: [...state.players, { ...identity, color, ready: false, connected: true }],
  };
}
export function disconnectRoomPlayer(state: RoomSnapshot, userId: string, now: number): RoomSnapshot {
  if (!state.players.some((player) => player.userId === userId)) return state;
  return {
    ...state,
    players: state.players.map((player) => (player.userId === userId ? { ...player, connected: false } : player)),
    offlineUntil: { ...state.offlineUntil, [userId]: now + RECONNECT_GRACE_MS },
  };
}
export function leaveRoomPlayer(state: RoomSnapshot, userId: string, now: number): RoomSnapshot {
  return state.phase === 'lobby' ? removeLobbyPlayer(state, userId) : disconnectRoomPlayer(state, userId, now);
}
export function setPlayerReady(state: RoomSnapshot, userId: string, ready: boolean): RoomSnapshot {
  requireLobby(state);
  requirePlayer(state, userId);
  if (typeof ready !== 'boolean') throw new RoomRuleError('INVALID_READY_STATE', 'Ready state must be true or false.');
  return {
    ...state,
    players: state.players.map((player) => (player.userId === userId ? { ...player, ready } : player)),
  };
}
export function setRoomOptions(
  state: RoomSnapshot,
  userId: string,
  maxPlayers: number,
  turnTimerSeconds: number,
): RoomSnapshot {
  requireLobby(state);
  requireHost(state, userId);
  if (![2, 3, 4].includes(maxPlayers) || maxPlayers < state.players.length)
    throw new RoomRuleError('INVALID_PLAYER_LIMIT', 'Choose a room size from 2–4 that fits current players.');
  if (![0, 30, 45, 60, 90].includes(turnTimerSeconds))
    throw new RoomRuleError('INVALID_TURN_TIMER', 'Choose a turn timer of 0, 30, 45, 60 or 90 seconds.');
  return { ...state, maxPlayers: maxPlayers as PlayerLimit, turnTimerSeconds: turnTimerSeconds as TurnTimerSeconds };
}
export function withTurnDeadline(state: RoomSnapshot, now: number): RoomSnapshot {
  const playerId = currentPlayerId(state.gameState);
  if (state.phase !== 'playing' || state.turnTimerSeconds === 0 || !playerId) return { ...state, turnDeadlineAt: null };
  return { ...state, turnDeadlineAt: now + state.turnTimerSeconds * 1_000 };
}
export function startRoom(state: RoomSnapshot, userId: string, now: number): RoomSnapshot {
  requireLobby(state);
  requireHost(state, userId);
  if (state.players.length < 2)
    throw new RoomRuleError('NOT_ENOUGH_PLAYERS', 'Classic Ludo needs at least two players.');
  if (state.players.some((player) => !player.ready || !player.connected))
    throw new RoomRuleError('PLAYERS_NOT_READY', 'Every connected player must be ready before the host can start.');
  const gameState = ludoGame.createInitialState({
    players: state.players.map((player) => ({ id: player.userId, color: player.color })),
  });
  return withTurnDeadline({ ...state, phase: 'playing', gameState }, now);
}
export function applyRoomAction(
  state: RoomSnapshot,
  userId: string,
  action: ClientLudoAction,
  rng: RandomSource,
  now: number,
): { readonly state: RoomSnapshot; readonly events: readonly LudoEvent[] } {
  if (!state.gameState || state.phase !== 'playing')
    throw new RoomRuleError('MATCH_NOT_STARTED', 'The Ludo match has not been started.');
  requirePlayer(state, userId);
  const previousPlayerId = currentPlayerId(state.gameState);
  const previousPhase = state.gameState.phase;
  try {
    const transition = ludoGame.applyAction(
      state.gameState,
      action.type === 'roll'
        ? { type: 'roll', playerId: userId }
        : { type: 'move_token', playerId: userId, tokenIndex: action.tokenIndex },
      rng,
    );
    const phase = ludoGame.isFinished(transition.state) ? 'finished' : 'playing';
    let next: RoomSnapshot = { ...state, gameState: transition.state, phase };
    if (
      currentPlayerId(transition.state) !== previousPlayerId ||
      previousPhase === 'awaiting_move' ||
      transition.events.some((event) => event.type === 'extra_turn') ||
      phase === 'finished'
    )
      next = withTurnDeadline(next, now);
    return { state: next, events: transition.events };
  } catch (error) {
    if (error instanceof LudoRuleError) throw new RoomRuleError(error.code, error.message);
    throw error;
  }
}
export function autoPlayRoomTurn(
  state: RoomSnapshot,
  rng: RandomSource,
  now: number,
): { readonly state: RoomSnapshot; readonly events: readonly LudoEvent[]; readonly timedOutPlayerId: string | null } {
  if (!state.gameState || state.phase !== 'playing') return { state, events: [], timedOutPlayerId: null };
  const initialPlayerId = currentPlayerId(state.gameState);
  if (!initialPlayerId) return { state, events: [], timedOutPlayerId: null };
  const events: LudoEvent[] = [];
  let gameState = state.gameState;
  let phase: RoomPhase = state.phase;
  for (let attempt = 0; attempt < 8; attempt += 1) {
    if (phase !== 'playing' || currentPlayerId(gameState) !== initialPlayerId) break;
    const actions = ludoGame.getLegalActions(gameState, initialPlayerId);
    if (actions.length === 0) break;
    const sample = rng();
    if (!Number.isFinite(sample) || sample < 0 || sample >= 1)
      throw new RoomRuleError('INVALID_RANDOM_SOURCE', 'The server random source returned an invalid value.');
    const transition = ludoGame.applyAction(gameState, actions[Math.floor(sample * actions.length)]!, rng);
    gameState = transition.state;
    events.push(...transition.events);
    if (ludoGame.isFinished(gameState)) {
      phase = 'finished';
      break;
    }
  }
  return { state: withTurnDeadline({ ...state, gameState, phase }, now), events, timedOutPlayerId: initialPlayerId };
}
export function processRoomDeadlines(
  initial: RoomSnapshot,
  now: number,
  rng: RandomSource,
): {
  readonly state: RoomSnapshot;
  readonly events: readonly LudoEvent[];
  readonly timedOutPlayerId: string | null;
  readonly changed: boolean;
} {
  let state = { ...initial, offlineUntil: { ...initial.offlineUntil } };
  let changed = false;
  for (const [userId, deadline] of Object.entries(state.offlineUntil)) {
    if (deadline > now) continue;
    if (state.phase === 'lobby') {
      state = removeLobbyPlayer(state, userId);
      changed = true;
    }
    // During a match the expired timestamp remains as a tombstone to prevent rejoining with an old room code.
  }
  if (state.phase === 'playing' && state.turnDeadlineAt !== null && state.turnDeadlineAt <= now) {
    const result = autoPlayRoomTurn(state, rng, now);
    return { state: result.state, events: result.events, timedOutPlayerId: result.timedOutPlayerId, changed: true };
  }
  return { state, events: [], timedOutPlayerId: null, changed };
}
export function getPlayerGameView(state: RoomSnapshot, userId: string): LudoPublicView | null {
  if (!state.gameState) return null;
  requirePlayer(state, userId);
  return ludoGame.getPublicView(state.gameState, userId);
}
export function serializeRoomSnapshot(state: RoomSnapshot): string {
  return JSON.stringify(state);
}
export function restoreRoomSnapshot(value: string): RoomSnapshot {
  const parsed: unknown = JSON.parse(value);
  if (
    typeof parsed !== 'object' ||
    parsed === null ||
    !('roomCode' in parsed) ||
    typeof parsed.roomCode !== 'string' ||
    !('players' in parsed) ||
    !Array.isArray(parsed.players) ||
    !('offlineUntil' in parsed) ||
    typeof parsed.offlineUntil !== 'object' ||
    parsed.offlineUntil === null
  ) {
    throw new RoomRuleError('INVALID_SNAPSHOT', 'Stored room state is invalid.');
  }
  return parsed as RoomSnapshot;
}
