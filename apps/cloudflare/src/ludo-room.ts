import { DurableObject } from 'cloudflare:workers';
import { type LudoState } from '@friendly-clash/game-core';
import {
  RoomRuleError,
  applyRoomAction,
  createRoomSnapshot,
  disconnectRoomPlayer,
  getPlayerGameView,
  joinRoom,
  leaveRoomPlayer,
  processRoomDeadlines,
  setPlayerReady,
  setRoomOptions,
  startRoom,
} from '@friendly-clash/room-core';
import { PROTOCOL_VERSION, parseClientMessage, versionServerMessage } from '@friendly-clash/protocol';
import type { PlayerIdentity, RoomSnapshot, ServerMessage } from './types.js';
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
    const initial = createRoomSnapshot(input.roomCode, input.host);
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
    const parsedCommand = parseClientMessage(parsed);
    if (!parsedCommand.ok) {
      if (parsedCommand.reason === 'stale_version') this.send(socket, { type: 'resync_required', payload: { expectedVersion: PROTOCOL_VERSION, receivedVersion: parsedCommand.receivedVersion } });
      else this.sendError(socket, 'INVALID_MESSAGE', 'Send a supported, versioned room message.');
      return;
    }
    const command = parsedCommand.value;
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
        error instanceof RoomRuleError ? error.code : 'ROOM_ACTION_FAILED',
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
    const next = disconnectRoomPlayer(this.snapshot, attachment.userId, Date.now());
    this.commit(next);
    this.publishLobby();
    await this.scheduleNextAlarm();
  }

  override async alarm(): Promise<void> {
    await this.initialized;
    if (!this.snapshot) return;
    const result = processRoomDeadlines(this.snapshot, Date.now(), secureRandom);
    if (result.changed) {
      this.commit(result.state);
      if (result.timedOutPlayerId && result.events.length > 0) {
        this.broadcast({ type: 'turn_timed_out', payload: { playerId: result.timedOutPlayerId } });
        this.broadcast({ type: 'game_events', payload: { events: result.events } });
      }
      this.publishLobby();
      this.publishGameStates();
      if (result.state.phase === 'finished') this.broadcastTurnTimerDisabled();
      else this.publishTurnTimer(result.state);
    }
    await this.scheduleNextAlarm();
  }

  private async authenticateSocket(socket: WebSocket, attachment: SessionAttachment, identity: PlayerIdentity): Promise<void> {
    if (!this.snapshot) {
      this.sendError(socket, 'ROOM_NOT_FOUND', 'This room is no longer available.');
      socket.close(4404, 'Room not found');
      return;
    }
    const hasActiveSession = [...this.sessions.entries()].some(([oldSocket, oldAttachment]) => oldSocket !== socket && oldAttachment.userId === identity.userId);
    let next: RoomSnapshot;
    try { next = joinRoom(this.snapshot, identity, Date.now(), hasActiveSession); }
    catch (error) {
      const code = error instanceof RoomRuleError ? error.code : 'ROOM_ACTION_FAILED';
      const closeCode = code === 'ROOM_FULL' ? 4429 : code === 'RECONNECT_EXPIRED' ? 4408 : 4409;
      this.sendError(socket, code, error instanceof Error ? error.message : 'Could not join this room.');
      socket.close(closeCode, code);
      return;
    }
    attachment.userId = identity.userId; attachment.left = false; attachment.replaced = false;
    socket.serializeAttachment(attachment); this.sessions.set(socket, attachment); this.commit(next);
    this.send(socket, { type: 'authenticated', roomCode: next.roomCode });
    this.publishLobby(); this.sendGameState(socket, identity.userId); this.sendTurnTimer(socket, next);
    await this.scheduleNextAlarm();
  }

  private setReady(userId: string, ready: boolean): void {
    const state = this.snapshot;
    if (!state) throw new RoomRuleError('ROOM_NOT_FOUND', 'This room is no longer available.');
    this.commit(setPlayerReady(state, userId, ready)); this.publishLobby();
  }

  private setOptions(userId: string, maxPlayers: number, turnTimerSeconds: number): void {
    const state = this.snapshot;
    if (!state) throw new RoomRuleError('ROOM_NOT_FOUND', 'This room is no longer available.');
    this.commit(setRoomOptions(state, userId, maxPlayers, turnTimerSeconds)); this.publishLobby();
  }

  private startMatch(userId: string): void {
    const state = this.snapshot;
    if (!state) throw new RoomRuleError('ROOM_NOT_FOUND', 'This room is no longer available.');
    const next = startRoom(state, userId, secureRandom, Date.now());
    this.commit(next); this.broadcast({ type: 'game_started', payload: { roomCode: state.roomCode } });
    this.publishLobby(); this.publishGameStates(); this.publishTurnTimer(next);
  }

  private async applyPlayerAction(userId: string, action: { type: 'roll' } | { type: 'move_token'; tokenIndex: number }): Promise<void> {
    const state = this.snapshot;
    if (!state) throw new RoomRuleError('ROOM_NOT_FOUND', 'This room is no longer available.');
    const transition = applyRoomAction(state, userId, action, secureRandom, Date.now());
    this.commit(transition.state); this.broadcast({ type: 'game_events', payload: { events: transition.events } });
    this.publishGameStates(); this.publishTurnTimer(transition.state); await this.scheduleNextAlarm();
  }

  private async leavePlayer(socket: WebSocket, attachment: SessionAttachment): Promise<void> {
    const userId = attachment.userId;
    if (!userId || !this.snapshot) return;
    attachment.left = true; socket.serializeAttachment(attachment); this.sessions.delete(socket);
    const next = leaveRoomPlayer(this.snapshot, userId, Date.now());
    this.commit(next); this.publishLobby(); await this.scheduleNextAlarm(); socket.close(1000, 'Left room');
  }

  private async scheduleNextAlarm(state: RoomSnapshot, now: number): RoomSnapshot {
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

  private sendLobby(socket: WebSocket): void {
    if (this.snapshot) this.send(socket, { type: 'lobby_state', payload: lobbyView(this.snapshot) });
  }

  private publishLobby(): void {
    if (this.snapshot) this.broadcast({ type: 'lobby_state', payload: lobbyView(this.snapshot) });
  }

  private sendGameState(socket: WebSocket, userId: string): void {
    const state = this.snapshot;
    if (!state?.gameState) return;
    const view = getPlayerGameView(state, userId);
    if (view) this.send(socket, { type: 'game_state', payload: view });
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
      socket.send(JSON.stringify(versionServerMessage(message)));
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
