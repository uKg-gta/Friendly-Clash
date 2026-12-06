import { DurableObject } from 'cloudflare:workers';
import {
  applyPlayerAction,
  applyRoomAlarm,
  connectPlayer,
  createRoomSnapshot,
  disconnectPlayer,
  getCurrentPlayerId,
  getLobbyView,
  getNextAlarmAt,
  getPlayerPublicView,
  getSpectatorPublicView,
  isRoomRuleError,
  getLudoRuleError,
  leavePlayer,
  setPlayerReady,
  setRoomOptions,
  startMatch,
  type PlayerIdentity,
  type RoomSnapshot,
} from '@friendly-clash/room-core';
import { parseClientMessage, type ServerMessage } from '@friendly-clash/protocol';

const RECONNECT_GRACE_MS = 120_000;
const MAX_MESSAGE_BYTES = 8_192;
const MAX_MESSAGES_PER_SECOND = 12;

type SessionAttachment = {
  userId: string;
  left?: boolean;
  replaced?: boolean;
  windowStartedAt: number;
  messageCount: number;
  spectator?: boolean;
};

function secureRandom(): number {
  const values = new Uint32Array(1);
  crypto.getRandomValues(values);
  return values[0]! / 0x1_0000_0000;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function errorCode(error: unknown): string {
  if (isRoomRuleError(error)) return error.code;
  if (getLudoRuleError(error)) return error.code;
  return 'ROOM_ACTION_FAILED';
}

function socketCloseCode(code: string): number {
  switch (code) {
    case 'ROOM_FULL':
      return 4429;
    case 'RECONNECT_EXPIRED':
      return 4408;
    case 'PLAYER_ALREADY_CONNECTED':
    case 'MATCH_ALREADY_STARTED':
      return 4409;
    case 'ROOM_NOT_FOUND':
      return 4404;
    default:
      return 4400;
  }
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
    this.commit(createRoomSnapshot(input));
    await this.scheduleNextAlarm();
  }

  override async fetch(request: Request): Promise<Response> {
    await this.initialized;
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('Expected a WebSocket upgrade.', { status: 426 });
    }

    const requestedSpectator = new URL(request.url).searchParams.get('spectator') === '1';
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
      ) {
        return new Response('Invalid room identity.', { status: 401 });
      }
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
    await this.authenticateSocket(server, attachment, identity, requestedSpectator);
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

    const messageBytes =
      typeof message === 'string' ? new TextEncoder().encode(message).byteLength : message.byteLength;
    if (messageBytes > MAX_MESSAGE_BYTES) {
      this.sendError(socket, 'MESSAGE_TOO_LARGE', 'The message is too large.');
      return;
    }

    let raw: string;
    try {
      raw = typeof message === 'string' ? message : new TextDecoder('utf-8', { fatal: true }).decode(message);
    } catch {
      this.sendError(socket, 'INVALID_MESSAGE', 'Send a valid UTF-8 room message.');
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
      const state = this.snapshot;
      switch (command.type) {
        case 'sync':
          this.sendLobby(socket);
          this.sendGameState(socket, attachment.userId);
          return;
        case 'ready':
          this.commit(setPlayerReady(state, attachment.userId, command.ready));
          this.publishLobby();
          return;
        case 'set_options':
          this.commit(setRoomOptions(state, attachment.userId, command.maxPlayers, command.turnTimerSeconds));
          this.publishLobby();
          return;
        case 'start': {
          const next = startMatch(state, attachment.userId, Date.now());
          this.commit(next);
          this.broadcast({ type: 'game_started', payload: { roomCode: next.roomCode } });
          this.publishLobby();
          this.publishGameStates();
          this.publishTurnTimer(next);
          await this.scheduleNextAlarm();
          return;
        }
        case 'game_action': {
          const transition = applyPlayerAction(state, attachment.userId, command.action, Date.now(), secureRandom);
          this.commit(transition.snapshot);
          this.broadcast({ type: 'game_events', payload: { events: transition.events } });
          this.publishGameStates();
          this.publishTurnTimer(transition.snapshot);
          await this.scheduleNextAlarm();
          return;
        }
        case 'leave_room':
          await this.leaveSocket(socket, attachment);
          return;
      }
    } catch (error) {
      this.sendError(
        socket,
        errorCode(error),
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
    const next = disconnectPlayer(this.snapshot, attachment.userId, Date.now(), anotherSession, RECONNECT_GRACE_MS);
    if (next === this.snapshot) return;
    this.commit(next);
    this.publishLobby();
    await this.scheduleNextAlarm();
  }

  override async alarm(): Promise<void> {
    await this.initialized;
    if (!this.snapshot) return;

    const result = applyRoomAlarm(this.snapshot, Date.now(), secureRandom);
    if (result.timedOutPlayerId && result.events.length > 0) {
      this.broadcast({ type: 'turn_timed_out', payload: { playerId: result.timedOutPlayerId } });
      this.broadcast({ type: 'game_events', payload: { events: result.events } });
    }

    if (result.changed) {
      this.commit(result.snapshot);
      this.publishLobby();
      this.publishGameStates();
      if (result.snapshot.phase === 'finished') this.broadcastTurnTimerDisabled();
      else this.publishTurnTimer(result.snapshot);
    }
    await this.scheduleNextAlarm();
  }

  private async authenticateSocket(
    socket: WebSocket,
    attachment: SessionAttachment,
    identity: PlayerIdentity,
    requestedSpectator: boolean,
  ): Promise<void> {
    const state = this.snapshot;
    if (!state) {
      this.rejectSocket(socket, attachment, 'ROOM_NOT_FOUND', 'This room is no longer available.');
      return;
    }

    const hasActiveSocket = [...this.sessions.entries()].some(
      ([otherSocket, otherAttachment]) => otherSocket !== socket && otherAttachment.userId === identity.userId,
    );

    try {
      const alreadySeated = state.players.some((player) => player.userId === identity.userId);
      const spectator = !alreadySeated && (requestedSpectator || state.phase !== 'lobby');
      const next = spectator ? state : connectPlayer(state, identity, Date.now(), hasActiveSocket);
      attachment.left = false;
      attachment.replaced = false;
      attachment.spectator = spectator;
      socket.serializeAttachment(attachment);
      this.sessions.set(socket, attachment);
      if (!spectator) {
        this.commit(next);
        this.publishLobby();
        await this.scheduleNextAlarm();
      }
      this.send(socket, { type: 'authenticated', roomCode: next.roomCode, role: spectator ? 'spectator' : 'player' });
      if (spectator) this.sendLobby(socket);
      this.sendGameState(socket, identity.userId);
      this.sendTurnTimer(socket, next);
    } catch (error) {
      this.rejectSocket(
        socket,
        attachment,
        errorCode(error),
        error instanceof Error ? error.message : 'Could not join room.',
      );
    }
  }

  private rejectSocket(socket: WebSocket, attachment: SessionAttachment, code: string, message: string): void {
    attachment.left = true;
    socket.serializeAttachment(attachment);
    this.sendError(socket, code, message);
    socket.close(socketCloseCode(code), code);
  }

  private async leaveSocket(socket: WebSocket, attachment: SessionAttachment): Promise<void> {
    if (!this.snapshot) return;
    attachment.left = true;
    socket.serializeAttachment(attachment);
    this.sessions.delete(socket);
    const next = leavePlayer(this.snapshot, attachment.userId, Date.now(), RECONNECT_GRACE_MS);
    this.commit(next);
    this.publishLobby();
    await this.scheduleNextAlarm();
    socket.close(1000, 'Left room');
  }

  private async scheduleNextAlarm(): Promise<void> {
    if (!this.snapshot) return;
    const nextAlarmAt = getNextAlarmAt(this.snapshot, Date.now());
    if (nextAlarmAt === null) {
      await this.ctx.storage.deleteAlarm();
      return;
    }
    await this.ctx.storage.setAlarm(nextAlarmAt);
  }

  private sendLobby(socket: WebSocket): void {
    if (this.snapshot) this.send(socket, { type: 'lobby_state', payload: getLobbyView(this.snapshot) });
  }

  private publishLobby(): void {
    if (this.snapshot) this.broadcast({ type: 'lobby_state', payload: getLobbyView(this.snapshot) });
  }

  private sendGameState(socket: WebSocket, userId: string): void {
    if (!this.snapshot?.gameState) return;
    const isPlayer = this.snapshot.players.some((player) => player.userId === userId);
    const view = isPlayer
      ? getPlayerPublicView(this.snapshot, userId)
      : getSpectatorPublicView(this.snapshot, userId);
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
        playerId: enabled ? getCurrentPlayerId(state.gameState) : null,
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
        playerId: enabled ? getCurrentPlayerId(state.gameState) : null,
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
