type MessageHandler = (payload: any) => void;
type RoomEventHandler = () => void;

type ErrorBody = {
  error?: {
    code?: string;
    message?: string;
  };
};

function base64UrlEncodeAscii(value: string): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  let output = "";
  for (let index = 0; index < value.length; index += 3) {
    const a = value.charCodeAt(index);
    const hasB = index + 1 < value.length;
    const hasC = index + 2 < value.length;
    const b = hasB ? value.charCodeAt(index + 1) : 0;
    const c = hasC ? value.charCodeAt(index + 2) : 0;
    output += alphabet[a >> 2];
    output += alphabet[((a & 3) << 4) | (b >> 4)];
    output += hasB ? alphabet[((b & 15) << 2) | (c >> 6)] : "=";
    output += hasC ? alphabet[c & 63] : "=";
  }
  return output.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function toWebSocketUrl(baseUrl: string, roomCode: string): string {
  const url = new URL(baseUrl);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  url.pathname = url.pathname.replace(/\/+$/, "") + "/ws/" + encodeURIComponent(roomCode);
  url.search = "";
  url.hash = "";
  return url.toString();
}

function parseServerMessage(data: unknown): { type: string; payload: any } | null {
  if (typeof data !== "string") return null;
  try {
    const message = JSON.parse(data);
    if (message && typeof message.type === "string") {
      return { type: message.type, payload: message.payload };
    }
  } catch {
    // Ignore malformed frames; the server validates every client message.
  }
  return null;
}

export class DurableRoomConnection {
  readonly roomId: string;
  private socket: WebSocket | null = null;
  private resumeToken: string;
  private intentional = false;
  private reconnecting = false;
  private hasConnected = false;
  private reconnectDeadline = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly messageHandlers = new Map<string, Set<MessageHandler>>();
  private readonly pendingMessages = new Map<string, any[]>();
  private readonly dropHandlers = new Set<RoomEventHandler>();
  private readonly reconnectHandlers = new Set<RoomEventHandler>();
  private readonly leaveHandlers = new Set<RoomEventHandler>();
  private readonly closeWaiters = new Set<() => void>();

  private constructor(
    roomCode: string,
    resumeToken: string,
    private readonly baseUrl: string,
    private readonly getAccessToken: () => string,
  ) {
    this.roomId = roomCode;
    this.resumeToken = resumeToken;
  }

  static async connect(
    baseUrl: string,
    roomCode: string,
    getAccessToken: () => string,
    resumeToken = "",
  ): Promise<DurableRoomConnection> {
    const room = new DurableRoomConnection(roomCode, resumeToken, baseUrl, getAccessToken);
    await room.openSocket(false);
    return room;
  }

  get reconnectionToken(): string {
    return this.roomId + "." + this.resumeToken;
  }

  onMessage<T = unknown>(type: string, handler: (payload: T) => void): void {
    const handlers = this.messageHandlers.get(type) ?? new Set<MessageHandler>();
    handlers.add(handler as MessageHandler);
    this.messageHandlers.set(type, handlers);

    const pending = this.pendingMessages.get(type);
    if (pending?.length) {
      this.pendingMessages.delete(type);
      for (const payload of pending) handler(payload);
    }
  }

  onDrop(handler: RoomEventHandler): void {
    this.dropHandlers.add(handler);
  }

  onReconnect(handler: RoomEventHandler): void {
    this.reconnectHandlers.add(handler);
  }

  onLeave(handler: RoomEventHandler): void {
    this.leaveHandlers.add(handler);
  }

  send(type: string, payload?: unknown): void {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) return;
    this.socket.send(JSON.stringify({ type, payload }));
  }

  async leave(): Promise<void> {
    this.intentional = true;
    this.reconnecting = false;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;

    const socket = this.socket;
    if (!socket || socket.readyState === WebSocket.CLOSED) {
      this.notifyLeave();
      return;
    }

    if (socket.readyState === WebSocket.OPEN) {
      try {
        socket.send(JSON.stringify({ type: "leave" }));
      } catch {
        // Closing the transport below is sufficient to release the room connection.
      }
    }

    await new Promise<void>((resolve) => {
      const done = () => {
        this.closeWaiters.delete(done);
        resolve();
      };
      this.closeWaiters.add(done);
      try {
        socket.close(1000, "Player left the room.");
      } catch {
        done();
      }
      setTimeout(done, 700);
    });
    this.notifyLeave();
  }

  private async openSocket(isReconnect: boolean): Promise<void> {
    const accessToken = this.getAccessToken();
    if (!accessToken) throw new Error("Sign in again to connect to a room.");

    const protocols = [
      "friendly-clash-v1",
      "fc-auth." + base64UrlEncodeAscii(accessToken),
    ];
    if (this.resumeToken) protocols.push("fc-resume." + this.resumeToken);

    const socket = new WebSocket(toWebSocketUrl(this.baseUrl, this.roomId), protocols);
    this.socket = socket;

    await new Promise<void>((resolve, reject) => {
      let sessionReceived = false;
      let settled = false;
      const timeout = setTimeout(() => {
        if (settled) return;
        settled = true;
        try {
          socket.close();
        } catch {
          // Ignore a socket that already closed.
        }
        reject(new Error("The game server did not finish the room handshake."));
      }, 15_000);

      socket.onmessage = (event) => {
        const message = parseServerMessage(event.data);
        if (!message) return;

        if (message.type === "session" && typeof message.payload?.reconnectionToken === "string") {
          this.resumeToken = message.payload.reconnectionToken;
          if (!sessionReceived) {
            sessionReceived = true;
            this.hasConnected = true;
            if (!settled) {
              settled = true;
              clearTimeout(timeout);
              resolve();
              if (isReconnect) {
                for (const handler of this.reconnectHandlers) handler();
              }
            }
            return;
          }
        }

        this.dispatch(message.type, message.payload);
      };

      socket.onerror = () => {
        if (!settled) {
          settled = true;
          clearTimeout(timeout);
          reject(new Error("Could not connect to the Friendly Clash room server."));
        }
      };

      socket.onclose = (event) => {
        if (!settled) {
          settled = true;
          clearTimeout(timeout);
          reject(new Error(event.reason || "Could not join that Friendly Clash room."));
          return;
        }
        this.handleClose(event.code);
      };
    });
  }

  private dispatch(type: string, payload: unknown): void {
    const handlers = this.messageHandlers.get(type);
    if (handlers?.size) {
      for (const handler of handlers) handler(payload);
      return;
    }
    const pending = this.pendingMessages.get(type) ?? [];
    pending.push(payload);
    this.pendingMessages.set(type, pending.slice(-10));
  }

  private handleClose(code: number): void {
    if (this.intentional) {
      this.notifyLeave();
      return;
    }
    if (!this.hasConnected) return;
    if (code === 1000 || code === 1001) {
      this.notifyLeave();
      return;
    }
    if (this.reconnecting) return;

    for (const handler of this.dropHandlers) handler();
    this.reconnecting = true;
    this.reconnectDeadline = Date.now() + 120_000;
    void this.retryReconnect();
  }

  private async retryReconnect(): Promise<void> {
    while (!this.intentional && Date.now() < this.reconnectDeadline) {
      await new Promise<void>((resolve) => {
        this.reconnectTimer = setTimeout(resolve, 1_500);
      });
      this.reconnectTimer = null;
      if (this.intentional) break;

      try {
        await this.openSocket(true);
        this.reconnecting = false;
        return;
      } catch {
        // Retry until the server's 120-second disconnected-player grace period ends.
      }
    }

    this.reconnecting = false;
    this.intentional = true;
    this.notifyLeave();
  }

  private notifyLeave(): void {
    for (const handler of this.leaveHandlers) handler();
    for (const resolve of this.closeWaiters) resolve();
    this.closeWaiters.clear();
  }
}

export class DurableRoomClient {
  readonly auth = { token: "" };

  constructor(private readonly baseUrl: string) {}

  async create(gameName: string): Promise<DurableRoomConnection> {
    if (gameName !== "ludo") throw new Error("Only Classic Ludo rooms are supported right now.");
    if (!this.auth.token) throw new Error("Sign in before creating a private room.");

    const response = await fetch(this.baseUrl.replace(/\/+$/, "") + "/api/rooms", {
      method: "POST",
      headers: { Authorization: "Bearer " + this.auth.token },
    });
    const body = (await response.json()) as { roomCode?: string; error?: ErrorBody["error"] };
    if (!response.ok || !body.roomCode) {
      throw new Error(body.error?.message ?? "Could not create a private room.");
    }

    return DurableRoomConnection.connect(this.baseUrl, body.roomCode, () => this.auth.token);
  }

  async joinById(roomCode: string): Promise<DurableRoomConnection> {
    return DurableRoomConnection.connect(this.baseUrl, roomCode.trim().toUpperCase(), () => this.auth.token);
  }

  async reconnect(value: string): Promise<DurableRoomConnection> {
    const separator = value.indexOf(".");
    if (separator < 1 || separator === value.length - 1) {
      throw new Error("The saved room session is invalid. Join the room again with its invite code.");
    }
    const roomCode = value.slice(0, separator);
    const resumeToken = value.slice(separator + 1);
    return DurableRoomConnection.connect(this.baseUrl, roomCode, () => this.auth.token, resumeToken);
  }
}
