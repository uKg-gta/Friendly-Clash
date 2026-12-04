type MessageCallback<T = unknown> = (payload: T) => void;
type LeaveCallback = () => void;
type SocketEnvelope = { type: string; payload?: unknown; roomCode?: string };

const RECONNECT_GRACE_MS = 120_000;

function messagePayload(value: unknown): { code?: string; message?: string } {
  if (typeof value !== "object" || value === null) return {};
  const record = value as Record<string, unknown>;
  return {
    code: typeof record.code === "string" ? record.code : undefined,
    message: typeof record.message === "string" ? record.message : undefined,
  };
}

export class CloudflareRoom {
  readonly roomId: string;
  readonly reconnectionToken: string;
  private socket: WebSocket | null = null;
  private readonly messageListeners = new Map<string, Set<MessageCallback>>();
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
  ) {
    this.roomId = roomCode;
    this.reconnectionToken = roomCode;
    this.ready = this.connect(false);
  }

  onMessage<T = unknown>(type: string, callback: MessageCallback<T>): void {
    const listeners = this.messageListeners.get(type) ?? new Set<MessageCallback>();
    listeners.add(callback as MessageCallback);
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

  send(type: string, payload?: unknown): void {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) return;
    const fields =
      typeof payload === "object" && payload !== null ? (payload as Record<string, unknown>) : {};
    const message =
      type === "game_action" ? { type, action: fields } : { type, ...fields };
    this.socket.send(JSON.stringify(message));
  }

  async leave(): Promise<void> {
    this.intentionalLeave = true;
    this.reconnecting = false;
    if (this.socket?.readyState === WebSocket.OPEN) {
      try {
        this.socket.send(JSON.stringify({ type: "leave_room" }));
      } catch {
        // Closing the transport is still sufficient for a disconnect.
      }
      this.socket.close(1000, "Left room");
    }
    this.socket = null;
    this.notify(this.leaveListeners);
  }

  private connect(isReconnect: boolean): Promise<void> {
    return new Promise((resolve, reject) => {
      if (this.intentionalLeave) {
        reject(new Error("This room has been left."));
        return;
      }

      const endpoint = this.serverUrl.replace(/\/$/, "");
      const webSocketBase = endpoint.replace(/^https:/i, "wss:").replace(/^http:/i, "ws:");
      const WebSocketWithHeaders = WebSocket as unknown as new (
        url: string,
        protocols?: string | string[],
        options?: { headers: Record<string, string> },
      ) => WebSocket;
      const socket = new WebSocketWithHeaders(
        `${webSocketBase}/api/rooms/${encodeURIComponent(this.roomId)}/connect`,
        [],
        { headers: { Authorization: `Bearer ${this.accessToken()}` } },
      );
      this.socket = socket;
      let settled = false;

      socket.onopen = () => {};

      socket.onmessage = (event) => {
        let envelope: SocketEnvelope;
        try {
          envelope = JSON.parse(String(event.data)) as SocketEnvelope;
        } catch {
          return;
        }

        if (envelope.type === "authenticated") {
          settled = true;
          this.hasConnected = true;
          this.reconnectAttempts = 0;
          resolve();
          if (isReconnect) this.notify(this.reconnectListeners);
          return;
        }

        if (envelope.type === "room_error" && !this.hasConnected && !settled) {
          settled = true;
          const detail = messagePayload(envelope.payload);
          reject(new Error(detail.message ?? "Could not join the room."));
          return;
        }

        const listeners = this.messageListeners.get(envelope.type);
        if (listeners) {
          for (const listener of listeners) listener(envelope.payload);
        }

        if (envelope.type === "room_error" && this.hasConnected) {
          const { code } = messagePayload(envelope.payload);
          if (
            code === "RECONNECT_EXPIRED" ||
            code === "ROOM_NOT_FOUND" ||
            code === "MATCH_ALREADY_STARTED" ||
            code === "AUTH_FAILED" ||
            code === "PLAYER_ALREADY_CONNECTED"
          ) {
            this.intentionalLeave = true;
            this.reconnecting = false;
            if (!settled) {
              settled = true;
              reject(new Error(messagePayload(envelope.payload).message ?? "The room session has ended."));
            }
            const activeSocket = this.socket;
            this.socket = null;
            activeSocket?.close(1000, "Room session ended");
            this.notify(this.leaveListeners);
          }
        }
      };

      socket.onerror = () => {
        if (!settled) {
          settled = true;
          reject(new Error("Could not connect to the Friendly Clash room server."));
        }
      };

      socket.onclose = () => {
        if (this.socket !== socket) return;
        this.socket = null;

        if (!settled) {
          settled = true;
          reject(new Error("The room server closed the connection before authentication."));
        }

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
        await this.connect(true);
        await new Promise<void>((resolve) => setTimeout(resolve, 1_000));
        if (this.socket?.readyState === WebSocket.OPEN) {
          this.reconnecting = false;
          return;
        }
      } catch {
        // Retry with capped exponential backoff while the server's reconnect window remains open.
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
  readonly auth: { token: string } = { token: "" };

  constructor(private readonly serverUrl: string) {}

  async create(gameType: string): Promise<CloudflareRoom> {
    if (gameType !== "ludo") throw new Error("Only Ludo rooms are currently supported.");
    const response = await fetch(`${this.serverUrl.replace(/\/$/, "")}/api/rooms`, {
      method: "POST",
      headers: { Authorization: `Bearer ${this.auth.token}` },
    });
    const result = (await response.json()) as { roomCode?: string; error?: string };
    if (!response.ok || !result.roomCode) throw new Error(result.error ?? "Could not create a private room.");
    const room = new CloudflareRoom(this.serverUrl, result.roomCode, () => this.auth.token);
    await room.ready;
    return room;
  }

  async joinById(roomCode: string): Promise<CloudflareRoom> {
    return this.connect(roomCode.trim().toLowerCase());
  }

  async reconnect(roomCode: string): Promise<CloudflareRoom> {
    return this.connect(roomCode.trim().toLowerCase());
  }

  private async connect(roomCode: string): Promise<CloudflareRoom> {
    if (!/^[0-9a-z]{10}$/.test(roomCode)) throw new Error("That room code is invalid.");
    if (!this.auth.token) throw new Error("Sign in before joining a private room.");
    const room = new CloudflareRoom(this.serverUrl, roomCode, () => this.auth.token);
    await room.ready;
    return room;
  }
}
