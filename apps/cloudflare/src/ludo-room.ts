import { DurableObject } from 'cloudflare:workers';
import {
  LUDO_PLAYER_COLORS,
  LudoRuleError,
  ludoGame,
  type LudoEvent,
  type LudoPublicView,
  type LudoState,
} from '@friendly-clash/game-core';
import type { ClientMessage, LobbyPlayer, PlayerIdentity, RoomSnapshot, ServerMessage } from './types.js';

const RECONNECT_GRACE_MS = 120_000;
const MAX_MESSAGE_BYTES = 8_192;
const MAX_MESSAGES_PER_SECOND = 12;

type SessionAttachment = {
  userId: string;
  left?: boolean;
  replaced?: boolean;
  windowStartedAt: number;
  messageCount: number;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function secureRandom(): number {
  const values = new Uint32Array(1);
  crypto.getRandomValues(values);
  return values[0]! / 0x1_0000_0000;
}

function parseClientMessage(value: unknown): ClientMessage | null {
  if (!isRecord(value) || typeof value.type !== 'string') return null;
  if (value.type === 'sync') return { type: 'sync' };
  if (value.type === 'ready' && typeof value.ready === 'boolean') return { type: 'ready', ready: value.ready };
  if (
    value.type === 'set_options' &&
    typeof value.maxPlayers === 'number' &&
    typeof value.turnTimerSeconds === 'number'
  ) {
    return { type: 'set_options', maxPlayers: value.maxPlayers, turnTimerSeconds: value.turnTimerSeconds };
  }
  if (value.type === 'start') return { type: 'start' };
  if (
    value.type === 'game_action' &&
    isRecord(value.action) &&
    (value.action.type === 'roll' ||
      (value.action.type === 'move_token' &&
        typeof value.action.tokenIndex === 'number' &&
        Number.isInteger(value.action.tokenIndex)))
  ) {
    return {
      type: 'game_action',
      action:
        value.action.type === 'roll'
          ? { type: 'roll' }
          : { type: 'move_token', tokenIndex: value.action.tokenIndex as number },
    };
  }
  if (value.type === 'leave_room') return { type: 'leave_room' };
  return null;
}

function lobbyView(snapshot: RoomSnapshot) {
  return {
    roomCode: snapshot.roomCode,
    hostUserId: snapshot.hostUserId,
    phase: snapshot.phase,
    players: snapshot.players.map((player) => ({ ...player })),
    maxPlayers: snapshot.maxPlayers,
    turnTimerSeconds: snapshot.turnTimerSeconds,
  };
}

function currentPlayerId(state: LudoState | null): string | null {
  if (!state) return null;
  return state.players[state.currentPlayerIndex]?.id ?? null;
}

export class LudoRoom extends DurableObject<Env> {
  private snapshot: RoomSnapshot | null = null;
  private readonly sessions = new Map<WebSocket, SessionAttachment>();
  private readonly initialized: Promise<void>;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.initialized = this.ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(
        'CREATE TABLE IF NOT EXISTS room_state (id INTEGER PRIMARY KEY CHECK (id = 1), data TEXT NOT NULL)',
      );
      const rows = this.ctx.storage.sql.exec<{ data: string }>('SELECT data FROM room_state WHERE id = 1').toArray();
      if (rows[0]) this.snapshot = JSON.parse(rows[0].data) as RoomSnapshot;
      for (const socket of this.ctx.getWebSockets()) {
        const attachment = socket.deserializeAttachment() as SessionAttachment | null;
        if (attachment) this.sessions.set(socket, attachment);
      }
      await this.scheduleNextAlarm();
    });
  }

  async initialize(input: { roomCode: string; host: PlayerIdentity }): Promise<void> {
    await this.initialized;
    if (this.snapshot) throw new Error('This room code is already in use.');
    const host: LobbyPlayer = {
      ...input.host,
      color: LUDO_PLAYER_COLORS[0],
      ready: false,
      connected: false,
    };
    const initial: RoomSnapshot = {
      roomCode: input.roomCode,
      hostUserId: input.host.userId,
      phase: 'lobby',
      players: [host],
      maxPlayers: 4,
      turnTimerSeconds: 60,
      gameState: null,
      offlineUntil: {},
      turnDeadlineAt: null,
    };
    this.commit(initial);
    await this.scheduleNextAlarm();
  }

  override async fetch(request: Request): Promise<Response> {
    await this.initialized;
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('Expected a WebSocket upgrade.', { status: 426 });
    }
    const identityValue = request.headers.get('X-FC-Identity');
    if (!identityValue) return new Response('Authentication required.', { status: 401 });
    let identity: PlayerIdentity;
    try {
      const parsed = JSON.parse(identityValue) as unknown;
      if (
        !isRecord(parsed) ||
        typeof parsed.userId !== 'string' ||
        typeof parsed.username !== 'string' ||
        typeof parsed.displayName !== 'string'
      )
        return new Response('Invalid room identity.', { status: 401 });
      identity = {
        userId: parsed.userId,
        username: parsed.username,
        displayName: parsed.displayName,
      };
    } catch {
      return new Response('Invalid room identity.', { status: 401 });
    }
    if (!this.snapshot) return new Response('Room not found.', { status: 404 });

    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    const attachment: SessionAttachment = {
      userId: identity.userId,
      windowStartedAt: Date.now(),
      messageCount: 0,
    };
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment(attachment);
    this.sessions.set(server, attachment);
    await this.authenticateSocket(server, attachment, identity);
    return new Response(null, { status: 101, webSocket: client });
  }

  override async webSocketMessage(socket: WebSocket, message: string | ArrayBuffer): Promise<void> {
    await this.initialized;
    const attachment = this.sessions.get(socket) ?? (socket.deserializeAttachment() as SessionAttachment | null);
    if (!attachment || !this.snapshot) {
      this.sendError(socket, 'ROOM_NOT_FOUND', 'This room is no longer available.');
      socket.close(4404, 'Room not found');
      return;
    }
    if (this.rateLimited(socket, attachment)) return;

    const raw = typeof message === 'string' ? message : new TextDecoder().decode(message);
    if (raw.length > MAX_MESSAGE_BYTES) {
      this.sendError(socket, 'MESSAGE_TOO_LARGE', 'The message is too large.');
      return;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw) as unknown;
    } catch {
      this.sendError(socket, 'INVALID_MESSAGE', 'Send a valid room message.');
      return;
    }
    const command = parseClientMessage(parsed);
    if (!command) {
      this.sendError(socket, 'INVALID_MESSAGE', 'Send a supported room message.');
      return;
    }

    try {
      switch (command.type) {
        case 'sync':
          this.sendLobby(socket);
          this.sendGameState(socket, attachment.userId);
          return;
        case 'ready':
          this.setReady(attachment.userId, command.ready);
          return;
        case 'set_options':
          this.setOptions(attachment.userId, command.maxPlayers, command.turnTimerSeconds);
          return;
        case 'start':
          this.startMatch(attachment.userId);
          return;
        case 'game_action':
          await this.applyPlayerAction(attachment.userId, command.action);
          return;
        case 'leave_room':
          await this.leavePlayer(socket, attachment);
          return;
        default:
          return;
      }
    } catch (error) {
      this.sendError(
        socket,
        error instanceof LudoRuleError ? error.code : 'ROOM_ACTION_FAILED',
        error instanceof Error ? error.message : 'The room action could not be completed.',
      );
    }
  }

  override async webSocketClose(socket: WebSocket, code: number, reason: string, wasClean: boolean): Promise<void> {
    void wasClean;
    try {
      if (code >= 1000 && code < 5000 && ![1004, 1005, 1006, 1015].includes(code)) {
        socket.close(code, reason);
      } else {
        socket.close();
      }
    } catch {
      // The peer may already have closed the transport.
    }
    await this.initialized;
    const attachment = this.sessions.get(socket) ?? (socket.deserializeAttachment() as SessionAttachment | null);
    this.sessions.delete(socket);
    if (!attachment?.userId || attachment.left || attachment.replaced || !this.snapshot) return;

    const anotherSession = [...this.sessions.entries()].some(
      ([otherSocket, otherAttachment]) => otherSocket !== socket && otherAttachment.userId === attachment.userId,
    );
    if (anotherSession) return;

    const player = this.snapshot.players.find((item) => item.userId === attachment.userId);
    if (!player) return;
    const offlineUntil = { ...this.snapshot.offlineUntil, [attachment.userId]: Date.now() + RECONNECT_GRACE_MS };
    const next: RoomSnapshot = {
      ...this.snapshot,
      players: this.snapshot.players.map((item) =>
        item.userId === attachment.userId ? { ...item, connected: false } : item,
      ),
      offlineUntil,
    };
    this.commit(next);
    this.publishLobby();
    await this.scheduleNextAlarm();
  }

  override async alarm(): Promise<void> {
    await this.initialized;
    if (!this.snapshot) return;
    const now = Date.now();
    let next: RoomSnapshot = { ...this.snapshot, offlineUntil: { ...this.snapshot.offlineUntil } };
    let changed = false;

    for (const [userId, deadline] of Object.entries(next.offlineUntil)) {
      if (deadline > now) continue;
      if (next.phase === 'lobby') {
        next = this.removeLobbyPlayer(next, userId);
        changed = true;
      }
      // During a match, retain the expired timestamp as a durable tombstone.
      // It prevents an old room code from bypassing the 120-second rejoin window.
    }

    if (next.phase === 'playing' && next.turnDeadlineAt !== null && next.turnDeadlineAt <= now) {
      const expectedPlayerId = currentPlayerId(next.gameState);
      const timeoutResult = this.autoPlayCurrentTurn(next);
      next = timeoutResult.state;
      if (timeoutResult.events.length > 0 && next.gameState) {
        this.broadcast({ type: 'turn_timed_out', payload: { playerId: expectedPlayerId ?? '' } });
        this.broadcast({ type: 'game_events', payload: { events: timeoutResult.events } });
      }
      next = this.withTurnDeadline(next, now);
      changed = true;
    }

    if (changed) {
      this.commit(next);
      this.publishLobby();
      this.publishGameStates();
      if (next.phase === 'finished') this.broadcastTurnTimerDisabled();
      else this.publishTurnTimer(next);
    }
    await this.scheduleNextAlarm();
  }

  private async authenticateSocket(
    socket: WebSocket,
    attachment: SessionAttachment,
    identity: PlayerIdentity,
  ): Promise<void> {
    if (!this.snapshot) {
      this.sendError(socket, 'ROOM_NOT_FOUND', 'This room is no longer available.');
      socket.close(4404, 'Room not found');
      return;
    }

    const now = Date.now();
    const current = this.snapshot.players.find((player) => player.userId === identity.userId);
    const expired =
      current &&
      (this.snapshot.offlineUntil[identity.userId] ?? 0) > 0 &&
      this.snapshot.offlineUntil[identity.userId]! <= now;

    if (expired && this.snapshot.phase === 'lobby') {
      this.commit(this.removeLobbyPlayer(this.snapshot, identity.userId));
    } else if (expired && current) {
      attachment.left = true;
      socket.serializeAttachment(attachment);
      this.sendError(socket, 'RECONNECT_EXPIRED', 'Your room reconnection window has expired.');
      socket.close(4408, 'Reconnection expired');
      return;
    }

    const existing = this.snapshot.players.find((player) => player.userId === identity.userId);
    let next = this.snapshot;
    if (existing) {
      const activeSocket = [...this.sessions.entries()].find(
        ([oldSocket, oldAttachment]) => oldSocket !== socket && oldAttachment.userId === identity.userId,
      )?.[0];
      if (existing.connected && activeSocket) {
        this.sendError(socket, 'PLAYER_ALREADY_CONNECTED', 'This account is already connected to the room.');
        socket.close(4409, 'Player already connected');
        return;
      }
      next = {
        ...next,
        players: next.players.map((player) =>
          player.userId === identity.userId ? { ...player, connected: true } : player,
        ),
        offlineUntil: Object.fromEntries(Object.entries(next.offlineUntil).filter(([id]) => id !== identity.userId)),
      };
    } else {
      if (next.phase !== 'lobby') {
        this.sendError(socket, 'MATCH_ALREADY_STARTED', 'This match has already started.');
        socket.close(4409, 'Match already started');
        return;
      }
      if (next.players.length >= next.maxPlayers) {
        this.sendError(socket, 'ROOM_FULL', 'This room has no free seats.');
        socket.close(4429, 'Room full');
        return;
      }
      const color = LUDO_PLAYER_COLORS.find((candidate) => !next.players.some((player) => player.color === candidate));
      if (!color) {
        this.sendError(socket, 'ROOM_FULL', 'This room has no free seats.');
        socket.close(4429, 'Room full');
        return;
      }
      next = {
        ...next,
        hostUserId: next.hostUserId || identity.userId,
        players: [...next.players, { ...identity, color, ready: false, connected: true }],
      };
    }

    attachment.userId = identity.userId;
    attachment.left = false;
    attachment.replaced = false;
    socket.serializeAttachment(attachment);
    this.sessions.set(socket, attachment);
    this.commit(next);
    this.send(socket, { type: 'authenticated', roomCode: next.roomCode });
    this.publishLobby();
    this.sendGameState(socket, identity.userId);
    this.sendTurnTimer(socket, next);
    await this.scheduleNextAlarm();
  }

  private setReady(userId: string, ready: boolean): void {
    const state = this.requireLobby();
    this.requirePlayer(state, userId);
    this.commit({
      ...state,
      players: state.players.map((player) => (player.userId === userId ? { ...player, ready } : player)),
    });
    this.publishLobby();
  }

  private setOptions(userId: string, maxPlayers: number, turnTimerSeconds: number): void {
    const state = this.requireLobby();
    this.requireHost(state, userId);
    if (![2, 3, 4].includes(maxPlayers) || maxPlayers < state.players.length) {
      throw new Error('Choose a room size from 2–4 that fits current players.');
    }
    if (![0, 30, 45, 60, 90].includes(turnTimerSeconds)) {
      throw new Error('Choose a turn timer of 0, 30, 45, 60 or 90 seconds.');
    }
    this.commit({
      ...state,
      maxPlayers: maxPlayers as 2 | 3 | 4,
      turnTimerSeconds: turnTimerSeconds as 0 | 30 | 45 | 60 | 90,
    });
    this.publishLobby();
  }

  private startMatch(userId: string): void {
    const state = this.requireLobby();
    this.requireHost(state, userId);
    if (state.players.length < 2) throw new Error('Classic Ludo needs at least two players.');
    if (state.players.some((player) => !player.ready || !player.connected)) {
      throw new Error('Every connected player must be ready before the host can start.');
    }
    const gameState = ludoGame.createInitialState({
      players: state.players.map((player) => ({ id: player.userId, color: player.color })),
    });
    const next = this.withTurnDeadline({ ...state, phase: 'playing', gameState }, Date.now());
    this.commit(next);
    this.broadcast({ type: 'game_started', payload: { roomCode: state.roomCode } });
    this.publishLobby();
    this.publishGameStates();
    this.publishTurnTimer(next);
  }

  private async applyPlayerAction(
    userId: string,
    action: { type: 'roll' } | { type: 'move_token'; tokenIndex: number },
  ): Promise<void> {
    const state = this.snapshot;
    if (!state?.gameState || state.phase !== 'playing') throw new Error('The Ludo match has not started.');
    this.requirePlayer(state, userId);
    const previousPlayerId = currentPlayerId(state.gameState);
    const previousPhase = state.gameState.phase;
    const transition = ludoGame.applyAction(
      state.gameState,
      action.type === 'roll'
        ? { type: 'roll', playerId: userId }
        : { type: 'move_token', playerId: userId, tokenIndex: action.tokenIndex },
      secureRandom,
    );
    const finished = ludoGame.isFinished(transition.state);
    let next: RoomSnapshot = {
      ...state,
      gameState: transition.state,
      phase: finished ? 'finished' : 'playing',
    };
    const shouldResetTimer =
      currentPlayerId(transition.state) !== previousPlayerId ||
      previousPhase === 'awaiting_move' ||
      transition.events.some((event) => event.type === 'extra_turn');
    if (shouldResetTimer || finished) next = this.withTurnDeadline(next, Date.now());
    this.commit(next);
    this.broadcast({ type: 'game_events', payload: { events: transition.events } });
    this.publishGameStates();
    this.publishTurnTimer(next);
    await this.scheduleNextAlarm();
  }

  private autoPlayCurrentTurn(state: RoomSnapshot): { state: RoomSnapshot; events: LudoEvent[] } {
    if (!state.gameState) return { state, events: [] };
    const initialPlayerId = currentPlayerId(state.gameState);
    if (!initialPlayerId) return { state, events: [] };
    const events: LudoEvent[] = [];
    let gameState = state.gameState;
    let phase = state.phase;
    for (let attempt = 0; attempt < 8; attempt += 1) {
      if (phase !== 'playing' || currentPlayerId(gameState) !== initialPlayerId) break;
      const actions = ludoGame.getLegalActions(gameState, initialPlayerId);
      if (actions.length === 0) break;
      const selected = actions[Math.floor(secureRandom() * actions.length)]!;
      const transition = ludoGame.applyAction(gameState, selected, secureRandom);
      gameState = transition.state;
      events.push(...transition.events);
      if (ludoGame.isFinished(gameState)) {
        phase = 'finished';
        break;
      }
    }
    return { state: { ...state, gameState, phase }, events };
  }

  private async leavePlayer(socket: WebSocket, attachment: SessionAttachment): Promise<void> {
    const userId = attachment.userId;
    if (!userId || !this.snapshot) return;
    attachment.left = true;
    socket.serializeAttachment(attachment);
    this.sessions.delete(socket);
    let next: RoomSnapshot;
    if (this.snapshot.phase === 'lobby') next = this.removeLobbyPlayer(this.snapshot, userId);
    else {
      next = {
        ...this.snapshot,
        players: this.snapshot.players.map((player) =>
          player.userId === userId ? { ...player, connected: false } : player,
        ),
        offlineUntil: { ...this.snapshot.offlineUntil, [userId]: Date.now() + RECONNECT_GRACE_MS },
      };
    }
    this.commit(next);
    this.publishLobby();
    await this.scheduleNextAlarm();
    socket.close(1000, 'Left room');
  }

  private removeLobbyPlayer(state: RoomSnapshot, userId: string): RoomSnapshot {
    const players = state.players.filter((player) => player.userId !== userId);
    const hostUserId = state.hostUserId === userId ? (players[0]?.userId ?? '') : state.hostUserId;
    const offlineUntil = { ...state.offlineUntil };
    delete offlineUntil[userId];
    return { ...state, players, hostUserId, offlineUntil };
  }

  private withTurnDeadline(state: RoomSnapshot, now: number): RoomSnapshot {
    const playerId = currentPlayerId(state.gameState);
    if (state.phase !== 'playing' || state.turnTimerSeconds === 0 || !playerId) {
      return { ...state, turnDeadlineAt: null };
    }
    return { ...state, turnDeadlineAt: now + state.turnTimerSeconds * 1_000 };
  }

  private async scheduleNextAlarm(): Promise<void> {
    if (!this.snapshot) return;
    const deadlines = [this.snapshot.turnDeadlineAt, ...Object.values(this.snapshot.offlineUntil)].filter(
      (value): value is number => typeof value === 'number' && value > Date.now(),
    );
    if (deadlines.length === 0) {
      await this.ctx.storage.deleteAlarm();
      return;
    }
    await this.ctx.storage.setAlarm(Math.min(...deadlines));
  }

  private requireLobby(): RoomSnapshot {
    const state = this.snapshot;
    if (!state || state.phase !== 'lobby') throw new Error('This action is only available in the lobby.');
    return state;
  }

  private requirePlayer(state: RoomSnapshot, userId: string): LobbyPlayer {
    const player = state.players.find((item) => item.userId === userId);
    if (!player) throw new Error('You are not a player in this room.');
    return player;
  }

  private requireHost(state: RoomSnapshot, userId: string): void {
    this.requirePlayer(state, userId);
    if (state.hostUserId !== userId) throw new Error('Only the room host can change room options or start the match.');
  }

  private sendLobby(socket: WebSocket): void {
    if (this.snapshot) this.send(socket, { type: 'lobby_state', payload: lobbyView(this.snapshot) });
  }

  private publishLobby(): void {
    if (this.snapshot) this.broadcast({ type: 'lobby_state', payload: lobbyView(this.snapshot) });
  }

  private sendGameState(socket: WebSocket, userId: string): void {
    const state = this.snapshot;
    if (!state?.gameState) return;
    const view: LudoPublicView = ludoGame.getPublicView(state.gameState, userId);
    this.send(socket, { type: 'game_state', payload: view });
  }

  private publishGameStates(): void {
    for (const [socket, attachment] of this.sessions.entries()) {
      if (attachment.userId) this.sendGameState(socket, attachment.userId);
    }
  }

  private sendTurnTimer(socket: WebSocket, state: RoomSnapshot): void {
    const enabled = state.turnDeadlineAt !== null && state.phase === 'playing';
    this.send(socket, {
      type: 'turn_timer',
      payload: {
        enabled,
        playerId: enabled ? currentPlayerId(state.gameState) : null,
        expiresAt: enabled ? state.turnDeadlineAt : null,
      },
    });
  }

  private publishTurnTimer(state: RoomSnapshot): void {
    const enabled = state.turnDeadlineAt !== null && state.phase === 'playing';
    this.broadcast({
      type: 'turn_timer',
      payload: {
        enabled,
        playerId: enabled ? currentPlayerId(state.gameState) : null,
        expiresAt: enabled ? state.turnDeadlineAt : null,
      },
    });
  }

  private broadcastTurnTimerDisabled(): void {
    this.broadcast({ type: 'turn_timer', payload: { enabled: false, playerId: null, expiresAt: null } });
  }

  private broadcast(message: ServerMessage): void {
    for (const [socket, attachment] of this.sessions.entries()) {
      if (attachment.userId) this.send(socket, message);
    }
  }

  private send(socket: WebSocket, message: ServerMessage): void {
    try {
      socket.send(JSON.stringify(message));
    } catch {
      // A stale socket will be removed by the close/error lifecycle callback.
    }
  }

  private sendError(socket: WebSocket, code: string, message: string): void {
    this.send(socket, { type: 'room_error', payload: { code, message } });
  }

  private rateLimited(socket: WebSocket, attachment: SessionAttachment): boolean {
    const now = Date.now();
    if (now - attachment.windowStartedAt >= 1_000) {
      attachment.windowStartedAt = now;
      attachment.messageCount = 0;
    }
    attachment.messageCount += 1;
    socket.serializeAttachment(attachment);
    if (attachment.messageCount <= MAX_MESSAGES_PER_SECOND) return false;
    this.sendError(socket, 'RATE_LIMITED', 'Too many messages. Slow down.');
    return true;
  }

  private commit(next: RoomSnapshot): void {
    this.ctx.storage.sql.exec(
      'INSERT INTO room_state (id, data) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data',
      JSON.stringify(next),
    );
    this.snapshot = next;
  }
}
