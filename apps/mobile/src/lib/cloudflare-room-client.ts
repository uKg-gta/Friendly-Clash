import type { VoiceTokenPayload } from './voice-chat-controller';
import type { ClientMessage, ServerMessageType, ServerPayload } from '@friendly-clash/protocol';

type LeaveCallback = () => void;

const RECONNECT_GRACE_MS = 120_000;
const HTTP_TIMEOUT_MS = 12_000;
const WS_CONNECT_TIMEOUT_MS = 12_000;
const WS_BACKGROUND_RECONNECT_TIMEOUT_MS = 4_500;

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs = HTTP_TIMEOUT_MS): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new Error('The room server took too long to respond. Check your connection and try again.', {
        cause: error,
      });
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

async function readJsonSafe<T extends Record<string, unknown>>(response: Response): Promise<T> {
  const text = await response.text();
  if (!text) return {} as T;
  try {
    const parsed: unknown = JSON.parse(text);
    return typeof parsed === 'object' && parsed !== null ? (parsed as T) : ({} as T);
  } catch {
    return {} as T;
  }
}

export class CloudflareRoom {
  readonly roomId: string;
  private currentRole: 'player' | 'spectator' = 'player';
  private readonly requestedSpectator: boolean;
  get role(): 'player' | 'spectator' {
    return this.currentRole;
  }
  get reconnectionToken(): string {
    return this.currentRole === 'spectator' ? `spectator:${this.roomId}` : this.roomId;
  }
  private socket: WebSocket | null = null;
  private readonly messageListeners = new Map<string, Set<(payload: unknown) => void>>();
  private readonly dropListeners = new Set<LeaveCallback>();
  private readonly reconnectListeners = new Set<LeaveCallback>();
  private readonly leaveListeners = new Set<LeaveCallback>();
  private intentionalLeave = false;
  private hasConnected = false;
  private reconnecting = false;
  private reconnectAttempts = 0;
  private reconnectStartedAt = 0;
  readonly ready: Promise<void>;

  constructor(
    private readonly serverUrl: string,
    roomCode: string,
    private readonly accessToken: () => string,
    requestedSpectator = false,
    connectTimeoutMs = WS_CONNECT_TIMEOUT_MS,
  ) {
    this.roomId = roomCode;
    this.requestedSpectator = requestedSpectator;
    this.ready = this.connect(false, connectTimeoutMs);
  }

  onMessage<T extends ServerMessageType>(type: T, callback: (payload: ServerPayload<T>) => void): void {
    const listeners = this.messageListeners.get(type) ?? new Set<(payload: unknown) => void>();
    listeners.add(callback as (payload: unknown) => void);
    this.messageListeners.set(type, listeners);
  }

  onDrop(callback: LeaveCallback): void {
    this.dropListeners.add(callback);
  }

  onReconnect(callback: LeaveCallback): void {
    this.reconnectListeners.add(callback);
  }

  onLeave(callback: LeaveCallback): void {
    this.leaveListeners.add(callback);
  }

  send(message: ClientMessage): boolean {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) return false;
    try {
      this.socket.send(JSON.stringify(message));
      return true;
    } catch {
      return false;
    }
  }

  async requestVoiceToken(): Promise<VoiceTokenPayload> {
    const response = await fetchWithTimeout(
      `${this.serverUrl.replace(/\/$/, '')}/api/rooms/${encodeURIComponent(this.roomId)}/voice-token`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${this.accessToken()}` },
      },
    );
    const result = await readJsonSafe<Partial<VoiceTokenPayload> & { error?: string; code?: string }>(response);
    if (!response.ok || typeof result.token !== 'string' || typeof result.url !== 'string') {
      const error = new Error(
        result.error ?? `Voice chat is unavailable right now (HTTP ${response.status}). Text chat remains available.`,
      ) as Error & { code?: string };
      error.code = result.code ?? (response.status === 503 ? 'VOICE_NOT_CONFIGURED' : 'VOICE_UNAVAILABLE');
      throw error;
    }
    return {
      url: result.url,
      token: result.token,
      roomName: typeof result.roomName === 'string' ? result.roomName : `fc-room-${this.roomId}`,
      identity: typeof result.identity === 'string' ? result.identity : '',
      displayName: typeof result.displayName === 'string' ? result.displayName : 'Player',
      role: result.role === 'spectator' ? 'spectator' : 'player',
      canPublish: Boolean(result.canPublish),
      expiresAt: typeof result.expiresAt === 'string' ? result.expiresAt : '',
    };
  }

  async isBlockedUser(targetUserId: string): Promise<boolean> {
    const response = await fetchWithTimeout(
      `${this.serverUrl.replace(/\/$/, '')}/api/rooms/${encodeURIComponent(this.roomId)}/block?targetUserId=${encodeURIComponent(targetUserId)}`,
      { headers: { Authorization: `Bearer ${this.accessToken()}` } },
    );
    const result = await readJsonSafe<{ blocked?: boolean; error?: string }>(response);
    if (!response.ok || typeof result.blocked !== 'boolean') {
      throw new Error(result.error ?? `Could not verify this block setting (HTTP ${response.status}).`);
    }
    return result.blocked;
  }

  async setBlockedUser(targetUserId: string, blocked: boolean): Promise<void> {
    const response = await fetchWithTimeout(
      `${this.serverUrl.replace(/\/$/, '')}/api/rooms/${encodeURIComponent(this.roomId)}/block`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.accessToken()}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ targetUserId, blocked }),
      },
    );
    const result = await readJsonSafe<{ error?: string }>(response);
    if (!response.ok) throw new Error(result.error ?? `Could not update this block setting (HTTP ${response.status}).`);
  }

  async leave(): Promise<void> {
    this.intentionalLeave = true;
    this.reconnecting = false;
    const activeSocket = this.socket;
    this.socket = null;
    if (activeSocket) {
      if (activeSocket.readyState === WebSocket.OPEN) {
        try {
          activeSocket.send(JSON.stringify({ type: 'leave_room' } satisfies ClientMessage));
        } catch {
          // Closing the transport is still sufficient for a disconnect.
        }
      }
      if (activeSocket.readyState === WebSocket.OPEN || activeSocket.readyState === WebSocket.CONNECTING) {
        try {
          activeSocket.close(1000, 'Left room');
        } catch {
          // Ignore close errors on partially initialized sockets.
        }
      }
    }
    this.notify(this.leaveListeners);
  }

  private connect(isReconnect: boolean, connectTimeoutMs = WS_CONNECT_TIMEOUT_MS): Promise<void> {
    return new Promise((resolve, reject) => {
      if (this.intentionalLeave) {
        reject(new Error('This room has been left.'));
        return;
      }

      const endpoint = this.serverUrl.replace(/\/$/, '');
      const webSocketBase = endpoint.replace(/^https:/i, 'wss:').replace(/^http:/i, 'ws:');
      const WebSocketWithHeaders = WebSocket as unknown as new (
        url: string,
        protocols?: string | string[],
        options?: { headers: Record<string, string> },
      ) => WebSocket;
      const socket = new WebSocketWithHeaders(
        `${webSocketBase}/api/rooms/${encodeURIComponent(this.roomId)}/connect${this.requestedSpectator ? '?spectator=1' : ''}`,
        [],
        { headers: { Authorization: 'Bearer ' + this.accessToken() } },
      );
      this.socket = socket;
      let settled = false;

      const handshakeTimer = setTimeout(() => {
        if (settled) return;
        settled = true;
        if (this.socket === socket) {
          this.socket = null;
        }
        try {
          socket.close(1000, 'Connection timeout');
        } catch {
          // Ignore close errors on timed-out sockets.
        }
        reject(new Error('Connecting to the room timed out. Please try again.'));
      }, connectTimeoutMs);

      const finishResolve = () => {
        if (settled) return;
        settled = true;
        clearTimeout(handshakeTimer);
        resolve();
      };

      const finishReject = (error: Error) => {
        if (settled) return;
        settled = true;
        clearTimeout(handshakeTimer);
        reject(error);
      };

      socket.onmessage = (event) => {
        let envelope: { type: string; payload?: unknown };
        try {
          envelope = JSON.parse(String(event.data)) as { type: string; payload?: unknown };
        } catch {
          return;
        }

        if (envelope.type === 'authenticated') {
          this.currentRole =
            (envelope as { role?: 'player' | 'spectator' }).role === 'spectator' ? 'spectator' : 'player';
          this.hasConnected = true;
          this.reconnectAttempts = 0;
          finishResolve();
          if (isReconnect) this.notify(this.reconnectListeners);
          return;
        }

        if (envelope.type === 'room_error' && !this.hasConnected && !settled) {
          const payload =
            typeof envelope.payload === 'object' && envelope.payload !== null
              ? (envelope.payload as { message?: unknown })
              : {};
          finishReject(new Error(typeof payload.message === 'string' ? payload.message : 'Could not join the room.'));
          return;
        }

        const listeners = this.messageListeners.get(envelope.type);
        if (listeners) {
          for (const listener of listeners) listener(envelope.payload);
        }

        if (envelope.type === 'room_closed') {
          const payload =
            typeof envelope.payload === 'object' && envelope.payload !== null
              ? (envelope.payload as { message?: unknown })
              : {};
          this.intentionalLeave = true;
          this.reconnecting = false;
          finishReject(new Error(typeof payload.message === 'string' ? payload.message : 'This room has closed.'));
          const activeSocket = this.socket;
          this.socket = null;
          try {
            activeSocket?.close(1000, 'Room closed');
          } catch {
            // Ignore close errors if the server already closed the socket.
          }
          this.notify(this.leaveListeners);
          return;
        }

        if (envelope.type === 'room_error' && this.hasConnected) {
          const payload =
            typeof envelope.payload === 'object' && envelope.payload !== null
              ? (envelope.payload as { code?: unknown; message?: unknown })
              : {};
          const code = typeof payload.code === 'string' ? payload.code : '';
          if (
            code === 'RECONNECT_EXPIRED' ||
            code === 'ROOM_NOT_FOUND' ||
            code === 'ROOM_EXPIRED' ||
            code === 'MATCH_ALREADY_STARTED' ||
            code === 'AUTH_FAILED' ||
            code === 'PLAYER_ALREADY_CONNECTED'
          ) {
            this.intentionalLeave = true;
            this.reconnecting = false;
            finishReject(
              new Error(typeof payload.message === 'string' ? payload.message : 'The room session has ended.'),
            );
            const activeSocket = this.socket;
            this.socket = null;
            activeSocket?.close(1000, 'Room session ended');
            this.notify(this.leaveListeners);
          }
        }
      };

      socket.onerror = () => {
        finishReject(new Error('Could not connect to the Friendly Clash room server.'));
      };

      socket.onclose = () => {
        if (this.socket !== socket) return;
        this.socket = null;

        finishReject(new Error('The room server closed the connection before authentication.'));

        if (this.intentionalLeave) {
          this.notify(this.leaveListeners);
          return;
        }

        if (!this.hasConnected) return;
        if (isReconnect && this.reconnecting) return;
        this.notify(this.dropListeners);
        this.beginReconnect();
      };
    });
  }

  private beginReconnect(): void {
    if (this.reconnecting || this.intentionalLeave) return;
    this.reconnecting = true;
    this.reconnectStartedAt = Date.now();
    this.reconnectAttempts = 0;
    void this.retryReconnect();
  }

  private async retryReconnect(): Promise<void> {
    while (!this.intentionalLeave && Date.now() - this.reconnectStartedAt < RECONNECT_GRACE_MS) {
      const waitMs = Math.min(1_000 * 2 ** Math.min(this.reconnectAttempts, 3), 8_000);
      await new Promise<void>((resolve) => setTimeout(resolve, waitMs));
      if (this.intentionalLeave) break;
      this.reconnectAttempts += 1;
      try {
        await this.connect(true, WS_CONNECT_TIMEOUT_MS);
        await new Promise<void>((resolve) => setTimeout(resolve, 1_000));
        if (this.socket?.readyState === WebSocket.OPEN) {
          this.reconnecting = false;
          return;
        }
      } catch {
        // Retry with capped exponential backoff while the server reconnect window remains open.
      }
    }
    this.reconnecting = false;
    if (!this.intentionalLeave) this.notify(this.leaveListeners);
  }

  private notify(listeners: Set<LeaveCallback>): void {
    for (const listener of listeners) listener();
  }
}

export class CloudflareClient {
  readonly auth: { token: string } = { token: '' };

  constructor(private readonly serverUrl: string) {}

  async create(
    gameType:
      | 'ludo'
      | 'uno'
      | 'carrom'
      | 'conversation_cards'
      | 'scribble'
      | 'guess_the_person'
      | 'darts'
      | 'truth_or_dare'
      | 'pen_fight'
      | string,
    options?: {
      maxPlayers?: 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10;
      turnTimerSeconds?: 0 | 30 | 45 | 60 | 90;
      ruleset?:
        | 'classic'
        | 'quick_clash'
        | 'freestyle'
        | 'group_discussion'
        | 'round_robin'
        | 'indian_mix'
        | '301'
        | '501'
        | 'high_score'
        | 'best_of_3'
        | 'best_of_5';
      allowSpectators?: boolean;
      packId?:
        | 'deep_talks'
        | 'getting_to_know'
        | 'friendship'
        | 'relationships'
        | 'would_you_rather'
        | 'midnight_talks';
      intensity?: 'all' | 'light' | 'medium' | 'deep';
      todIntensity?: 'all' | 'light' | 'medium' | 'spicy';
    },
  ): Promise<CloudflareRoom> {
    const isUnsupportedBase =
      gameType !== 'ludo' && gameType !== 'uno' && gameType !== 'carrom' && gameType !== 'conversation_cards';
    if (
      isUnsupportedBase &&
      gameType !== 'scribble' &&
      gameType !== 'guess_the_person' &&
      gameType !== 'darts' &&
      gameType !== 'truth_or_dare' &&
      gameType !== 'pen_fight'
    ) {
      throw new Error(
        'Only Ludo, UNO, Carrom, Conversation Cards, Scribble, Guess the Person, Darts, Truth or Dare, and Pen Fight rooms are currently supported.',
      );
    }
    const payload = { gameId: gameType, ...(options ?? {}) };
    const response = await fetchWithTimeout(`${this.serverUrl.replace(/\/$/, '')}/api/rooms`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + this.auth.token,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });
    const result = await readJsonSafe<{ roomCode?: string; error?: string }>(response);
    if (!response.ok || !result.roomCode) {
      throw new Error(result.error ?? `Could not create a private room (HTTP ${response.status}).`);
    }
    const room = new CloudflareRoom(
      this.serverUrl,
      result.roomCode,
      () => this.auth.token,
      false,
      WS_CONNECT_TIMEOUT_MS,
    );
    await room.ready;
    return room;
  }

  async joinById(roomCode: string): Promise<CloudflareRoom> {
    return this.connect(roomCode.trim().toLowerCase(), false, WS_CONNECT_TIMEOUT_MS);
  }

  async joinAsSpectator(roomCode: string): Promise<CloudflareRoom> {
    return this.connect(roomCode.trim().toLowerCase(), true, WS_CONNECT_TIMEOUT_MS);
  }

  async reconnect(token: string): Promise<CloudflareRoom> {
    const spectator = token.startsWith('spectator:');
    const roomCode = spectator ? token.slice('spectator:'.length) : token;
    return this.connect(roomCode.trim().toLowerCase(), spectator, WS_BACKGROUND_RECONNECT_TIMEOUT_MS);
  }

  private async connect(
    roomCode: string,
    spectator = false,
    connectTimeoutMs = WS_CONNECT_TIMEOUT_MS,
  ): Promise<CloudflareRoom> {
    if (!/^[0-9a-z]{10}$/.test(roomCode)) throw new Error('That room code is invalid.');
    if (!this.auth.token) throw new Error('Sign in before joining a private room.');
    const room = new CloudflareRoom(this.serverUrl, roomCode, () => this.auth.token, spectator, connectTimeoutMs);
    await room.ready;
    return room;
  }
}
