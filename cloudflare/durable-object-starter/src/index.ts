import { DurableObject } from "cloudflare:workers";
import {
  LUDO_PLAYER_COLORS,
  LudoRuleError,
  ludoGame,
  type LudoEvent,
  type LudoPlayerColor,
  type LudoPublicView,
  type LudoState,
  type RandomSource,
} from "../../../packages/game-core/src/index.js";

export interface Env {
  LUDO_ROOMS: DurableObjectNamespace<LudoRoom>;
  SUPABASE_URL: string;
  SUPABASE_PUBLISHABLE_KEY: string;
}

interface PlayerIdentity {
  userId: string;
  username: string;
  displayName: string;
}

interface RoomPlayer extends PlayerIdentity {
  color: LudoPlayerColor;
  ready: boolean;
  connected: boolean;
  disconnectedAt: number | null;
  reconnectionToken: string;
  activeConnectionId: string | null;
}

type RoomPhase = "lobby" | "playing" | "finished";
type PlayerLimit = 2 | 3 | 4;
type TurnTimerSeconds = 0 | 30 | 45 | 60 | 90;

interface RoomState {
  roomCode: string;
  hostUserId: string | null;
  phase: RoomPhase;
  players: RoomPlayer[];
  maxPlayers: PlayerLimit;
  turnTimerSeconds: TurnTimerSeconds;
  gameState: LudoState | null;
  turnExpiresAt: number | null;
}

interface LobbySnapshot {
  roomCode: string;
  hostUserId: string | null;
  phase: RoomPhase;
  players: Array<Omit<RoomPlayer, "reconnectionToken" | "activeConnectionId" | "disconnectedAt">>;
  maxPlayers: PlayerLimit;
  turnTimerSeconds: TurnTimerSeconds;
}

interface SocketAttachment {
  userId: string;
  connectionId: string;
  rateWindowStartedAt: number;
  messageCount: number;
}

class RoomActionError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "RoomActionError";
  }
}

const RECONNECT_GRACE_MS = 120_000;
const ROOM_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const PLAYER_LIMITS = [2, 3, 4];
const TURN_TIMER_OPTIONS = [0, 30, 45, 60, 90];

const secureRandom: RandomSource = () => {
  const sample = new Uint32Array(1);
  crypto.getRandomValues(sample);
  return sample[0]! / 0x1_0000_0000;
};

function randomRoomCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return Array.from(bytes, (value) => ROOM_CODE_ALPHABET[value % ROOM_CODE_ALPHABET.length]).join("");
}

function randomReconnectionToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, (value) => value.toString(16).padStart(2, "0")).join("");
}

function currentPlayerId(gameState: LudoState | null): string | null {
  if (!gameState) return null;
  return gameState.players[gameState.currentPlayerIndex]?.id ?? null;
}

function jsonResponse(
  request: Request,
  body: unknown,
  status = 200,
): Response {
  const origin = request.headers.get("Origin") ?? "*";
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "access-control-allow-origin": origin,
      "access-control-allow-methods": "GET, POST, OPTIONS",
      "access-control-allow-headers": "Authorization, Content-Type",
      "vary": "Origin",
    },
  });
}

function decodeBase64Url(value: string): string | null {
  try {
    const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
    const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
    const binary = atob(padded);
    const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  } catch {
    return null;
  }
}

function readProtocols(request: Request): string[] {
  return (request.headers.get("Sec-WebSocket-Protocol") ?? "")
    .split(",")
    .map((protocol) => protocol.trim())
    .filter(Boolean);
}

async function authenticatePlayer(
  accessToken: string,
  env: Env,
): Promise<PlayerIdentity | null> {
  if (!accessToken || !env.SUPABASE_URL || !env.SUPABASE_PUBLISHABLE_KEY) return null;

  const baseUrl = env.SUPABASE_URL.replace(/\/+$/, "");
  const headers = {
    apikey: env.SUPABASE_PUBLISHABLE_KEY,
    Authorization: "Bearer " + accessToken,
  };

  const authResponse = await fetch(baseUrl + "/auth/v1/user", { headers });
  if (!authResponse.ok) return null;

  const authUser = (await authResponse.json()) as { id?: unknown };
  if (typeof authUser.id !== "string" || !authUser.id) return null;

  const profileUrl = new URL(baseUrl + "/rest/v1/profiles");
  profileUrl.searchParams.set("id", "eq." + authUser.id);
  profileUrl.searchParams.set("select", "username,display_name");
  profileUrl.searchParams.set("limit", "1");

  const profileResponse = await fetch(profileUrl, { headers });
  if (!profileResponse.ok) return null;

  const profiles = (await profileResponse.json()) as Array<{
    username?: unknown;
    display_name?: unknown;
  }>;
  const profile = profiles[0];
  if (
    !profile ||
    typeof profile.username !== "string" ||
    typeof profile.display_name !== "string"
  ) {
    return null;
  }

  return {
    userId: authUser.id,
    username: profile.username,
    displayName: profile.display_name,
  };
}

function bearerToken(request: Request): string | null {
  const value = request.headers.get("Authorization") ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(value.trim());
  return match?.[1] ?? null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export class LudoRoom extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(
        "CREATE TABLE IF NOT EXISTS room_state (id INTEGER PRIMARY KEY CHECK (id = 1), data TEXT NOT NULL)",
      );
    });
  }

  async createRoom(roomCode: string, host: PlayerIdentity): Promise<LobbySnapshot> {
    if (this.readState()) throw new RoomActionError("ROOM_CODE_COLLISION", "That room code is already in use.");

    const state: RoomState = {
      roomCode,
      hostUserId: host.userId,
      phase: "lobby",
      players: [
        {
          ...host,
          color: "red",
          ready: false,
          connected: false,
          disconnectedAt: null,
          reconnectionToken: "",
          activeConnectionId: null,
        },
      ],
      maxPlayers: 4,
      turnTimerSeconds: 60,
      gameState: null,
      turnExpiresAt: null,
    };

    this.writeState(state);
    return this.toLobbySnapshot(state);
  }

  async getLobbySnapshot(): Promise<LobbySnapshot | null> {
    const state = this.readState();
    return state ? this.toLobbySnapshot(state) : null;
  }

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return new Response("Expected a WebSocket upgrade.", { status: 426 });
    }

    const state = this.readState();
    if (!state) return new Response("Room not found.", { status: 404 });

    const identity: PlayerIdentity = {
      userId: request.headers.get("x-fc-user-id") ?? "",
      username: request.headers.get("x-fc-username") ?? "",
      displayName: request.headers.get("x-fc-display-name") ?? "",
    };
    if (!identity.userId || !identity.username || !identity.displayName) {
      return new Response("Room authentication failed.", { status: 401 });
    }

    const resumeToken = request.headers.get("x-fc-resume-token") ?? "";
    let player = state.players.find((candidate) => candidate.userId === identity.userId);

    if (player) {
      if (player.reconnectionToken && player.reconnectionToken !== resumeToken) {
        return new Response("The room reconnection token is invalid.", { status: 401 });
      }
      if (!player.reconnectionToken && resumeToken) {
        return new Response("The room reconnection token is invalid.", { status: 401 });
      }
    } else {
      if (resumeToken) return new Response("The room reconnection token is invalid.", { status: 401 });
      if (state.phase !== "lobby") {
        return new Response("This match has already started.", { status: 409 });
      }
      if (state.players.length >= state.maxPlayers) {
        return new Response("This room is full.", { status: 409 });
      }

      const color = LUDO_PLAYER_COLORS.find(
        (candidate) => !state.players.some((existing) => existing.color === candidate),
      );
      if (!color) return new Response("This room is full.", { status: 409 });

      player = {
        ...identity,
        color,
        ready: false,
        connected: false,
        disconnectedAt: null,
        reconnectionToken: "",
        activeConnectionId: null,
      };
      state.players.push(player);
      if (state.hostUserId === null) state.hostUserId = identity.userId;
    }

    const connectionId = crypto.randomUUID();
    const oldSockets = this.ctx.getWebSockets().filter((socket) => {
      const attachment = socket.deserializeAttachment() as SocketAttachment | null;
      return attachment?.userId === identity.userId;
    });

    player.username = identity.username;
    player.displayName = identity.displayName;
    player.connected = true;
    player.disconnectedAt = null;
    player.activeConnectionId = connectionId;
    if (!player.reconnectionToken) player.reconnectionToken = randomReconnectionToken();
    this.writeState(state);

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair) as [WebSocket, WebSocket];
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({
      userId: identity.userId,
      connectionId,
      rateWindowStartedAt: Date.now(),
      messageCount: 0,
    } satisfies SocketAttachment);

    for (const oldSocket of oldSockets) {
      try {
        oldSocket.close(1012, "Room connection resumed on another client.");
      } catch {
        // The old connection may already have closed.
      }
    }

    this.send(server, "session", {
      roomCode: state.roomCode,
      reconnectionToken: player.reconnectionToken,
    });
    this.publishLobby(state);
    this.publishGameStates(state);

    const protocols = readProtocols(request);
    const responseHeaders = new Headers();
    if (protocols.includes("friendly-clash-v1")) {
      responseHeaders.set("Sec-WebSocket-Protocol", "friendly-clash-v1");
    }

    return new Response(null, {
      status: 101,
      webSocket: client,
      headers: responseHeaders,
    });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const attachment = ws.deserializeAttachment() as SocketAttachment | null;
    if (!attachment?.userId) return;

    const now = Date.now();
    if (now - attachment.rateWindowStartedAt >= 1_000) {
      attachment.rateWindowStartedAt = now;
      attachment.messageCount = 0;
    }
    attachment.messageCount += 1;
    ws.serializeAttachment(attachment);
    if (attachment.messageCount > 12) {
      this.send(ws, "room_error", {
        code: "RATE_LIMITED",
        message: "Please slow down and try again.",
      });
      return;
    }

    if (typeof message === "string" && message.length > 8_192) {
      this.send(ws, "room_error", { code: "MESSAGE_TOO_LARGE", message: "Room messages must be under 8 KB." });
      return;
    }

    if (typeof message !== "string") {
      this.send(ws, "room_error", {
        code: "INVALID_MESSAGE",
        message: "Room messages must be JSON text.",
      });
      return;
    }

    let envelope: unknown;
    try {
      envelope = JSON.parse(message);
    } catch {
      this.send(ws, "room_error", {
        code: "INVALID_MESSAGE",
        message: "Send a valid room message.",
      });
      return;
    }

    if (!isRecord(envelope) || typeof envelope.type !== "string") {
      this.send(ws, "room_error", {
        code: "INVALID_MESSAGE",
        message: "Send a supported room message.",
      });
      return;
    }

    try {
      await this.handleMessage(ws, attachment.userId, envelope.type, envelope.payload);
    } catch (error) {
      const code =
        error instanceof RoomActionError
          ? error.code
          : error instanceof LudoRuleError
            ? error.code
            : "ROOM_ACTION_FAILED";
      this.send(ws, "room_error", {
        code,
        message: error instanceof Error ? error.message : "The room action could not be completed.",
      });
    }
  }

  async webSocketClose(
    ws: WebSocket,
    code: number,
    reason: string,
    _wasClean: boolean,
  ): Promise<void> {
    await this.markDisconnected(ws);
    if (code >= 1000 && code < 5000 && ![1004, 1005, 1006, 1015].includes(code)) {
      ws.close(code, reason);
    } else {
      ws.close();
    }
  }

  async webSocketError(ws: WebSocket, _error: unknown): Promise<void> {
    await this.markDisconnected(ws);
  }

  async alarm(): Promise<void> {
    const state = this.readState();
    if (!state) return;

    const now = Date.now();
    let lobbyChanged = false;

    if (state.phase === "lobby") {
      const previousCount = state.players.length;
      state.players = state.players.filter(
        (player) => player.connected || player.disconnectedAt === null || player.disconnectedAt + RECONNECT_GRACE_MS > now,
      );
      lobbyChanged = state.players.length !== previousCount;
      if (state.hostUserId && !state.players.some((player) => player.userId === state.hostUserId)) {
        state.hostUserId = state.players[0]?.userId ?? null;
      }
    }

    if (state.turnExpiresAt !== null && state.turnExpiresAt <= now && state.gameState && state.phase === "playing") {
      const timedOutPlayerId = currentPlayerId(state.gameState);
      const events = this.autoPlayCurrentTurn(state);
      if (events.length > 0 && timedOutPlayerId) {
        this.broadcast("turn_timed_out", { playerId: timedOutPlayerId });
        this.broadcast("game_events", { events });
        this.broadcastGameStates(state);
      }
      if (state.phase === "finished") {
        state.turnExpiresAt = null;
        this.broadcast("turn_timer", { enabled: false, playerId: null, expiresAt: null });
      } else {
        this.resetTurnTimer(state);
      }
    }

    this.writeState(state);
    if (lobbyChanged) this.publishLobby(state);
    await this.scheduleNextAlarm(state);
  }

  private async handleMessage(
    ws: WebSocket,
    userId: string,
    type: string,
    payload: unknown,
  ): Promise<void> {
    const state = this.readState();
    if (!state) throw new RoomActionError("ROOM_NOT_FOUND", "This room no longer exists.");
    const player = state.players.find((candidate) => candidate.userId === userId);
    if (!player) throw new RoomActionError("NOT_IN_ROOM", "You are not a player in this room.");

    if (type === "sync") {
      this.send(ws, "lobby_state", this.toLobbySnapshot(state));
      if (state.gameState) {
        this.send(ws, "game_state", ludoGame.getPublicView(state.gameState, userId));
      }
      return;
    }

    if (type === "leave") {
      this.leavePlayer(state, player);
      this.writeState(state);
      this.publishLobby(state);
      await this.scheduleNextAlarm(state);
      try {
        ws.close(1000, "Player left the room.");
      } catch {
        // The socket may already be closing.
      }
      return;
    }

    if (type === "ready") {
      this.requireLobby(state);
      if (!isRecord(payload) || typeof payload.ready !== "boolean") {
        throw new RoomActionError("INVALID_READY_STATE", "Ready state must be true or false.");
      }
      player.ready = payload.ready;
      this.writeState(state);
      this.publishLobby(state);
      await this.scheduleNextAlarm(state);
      return;
    }

    if (type === "set_options") {
      this.requireLobby(state);
      this.requireHost(state, userId);
      if (!isRecord(payload)) {
        throw new RoomActionError("INVALID_OPTIONS", "Room options are invalid.");
      }
      const maxPlayers = payload.maxPlayers;
      const turnTimerSeconds = payload.turnTimerSeconds;
      if (
        typeof maxPlayers !== "number" ||
        !Number.isInteger(maxPlayers) ||
        !PLAYER_LIMITS.includes(maxPlayers) ||
        maxPlayers < state.players.length
      ) {
        throw new RoomActionError("INVALID_PLAYER_LIMIT", "Choose a room size from 2–4 that fits current players.");
      }
      if (
        typeof turnTimerSeconds !== "number" ||
        !TURN_TIMER_OPTIONS.includes(turnTimerSeconds)
      ) {
        throw new RoomActionError("INVALID_TURN_TIMER", "Choose a turn timer of 0, 30, 45, 60 or 90 seconds.");
      }
      state.maxPlayers = maxPlayers as PlayerLimit;
      state.turnTimerSeconds = turnTimerSeconds as TurnTimerSeconds;
      this.writeState(state);
      this.publishLobby(state);
      await this.scheduleNextAlarm(state);
      return;
    }

    if (type === "start") {
      this.requireLobby(state);
      this.requireHost(state, userId);
      if (state.players.length < ludoGame.minPlayers) {
        throw new RoomActionError("NOT_ENOUGH_PLAYERS", "Classic Ludo needs at least two players.");
      }
      if (state.players.some((candidate) => !candidate.ready || !candidate.connected)) {
        throw new RoomActionError("PLAYERS_NOT_READY", "Every connected player must be ready before the host can start.");
      }

      state.gameState = ludoGame.createInitialState({
        players: state.players.map((candidate) => ({
          id: candidate.userId,
          color: candidate.color,
        })),
      });
      state.phase = "playing";
      this.resetTurnTimer(state);
      this.writeState(state);
      this.publishLobby(state);
      this.broadcast("game_started", { roomCode: state.roomCode });
      this.publishGameStates(state);
      await this.scheduleNextAlarm(state);
      return;
    }

    if (type === "game_action") {
      if (state.phase !== "playing" || !state.gameState) {
        throw new RoomActionError("MATCH_NOT_STARTED", "The Ludo match has not been started.");
      }
      if (!isRecord(payload) || typeof payload.type !== "string") {
        throw new RoomActionError("INVALID_ACTION", "Send a supported Ludo action.");
      }

      let action: { type: "roll"; playerId: string } | { type: "move_token"; playerId: string; tokenIndex: number };
      if (payload.type === "roll") {
        action = { type: "roll", playerId: userId };
      } else if (
        payload.type === "move_token" &&
        typeof payload.tokenIndex === "number" &&
        Number.isInteger(payload.tokenIndex) &&
        payload.tokenIndex >= 0 &&
        payload.tokenIndex <= 3
      ) {
        action = { type: "move_token", playerId: userId, tokenIndex: payload.tokenIndex };
      } else {
        throw new RoomActionError("INVALID_ACTION", "Send a supported Ludo action.");
      }

      const previousPlayerId = currentPlayerId(state.gameState);
      const previousPhase = state.gameState.phase;
      const transition = ludoGame.applyAction(state.gameState, action, secureRandom);
      state.gameState = transition.state;
      state.phase = ludoGame.isFinished(state.gameState) ? "finished" : "playing";

      this.broadcast("game_events", { events: transition.events });
      this.writeState(state);
      this.broadcastGameStates(state);

      if (state.phase === "finished") {
        state.turnExpiresAt = null;
        this.broadcast("turn_timer", { enabled: false, playerId: null, expiresAt: null });
      } else if (
        currentPlayerId(state.gameState) !== previousPlayerId ||
        previousPhase === "awaiting_move" ||
        transition.events.some((event: LudoEvent) => event.type === "extra_turn")
      ) {
        this.resetTurnTimer(state);
        this.writeState(state);
      }

      await this.scheduleNextAlarm(state);
      return;
    }

    throw new RoomActionError("UNKNOWN_MESSAGE", "That room message is not supported.");
  }

  private leavePlayer(state: RoomState, player: RoomPlayer): void {
    if (state.phase === "lobby") {
      state.players = state.players.filter((candidate) => candidate.userId !== player.userId);
      if (state.hostUserId === player.userId) {
        state.hostUserId = state.players[0]?.userId ?? null;
      }
    } else {
      player.connected = false;
      player.disconnectedAt = Date.now();
      player.activeConnectionId = null;
    }
  }

  private async markDisconnected(ws: WebSocket): Promise<void> {
    const attachment = ws.deserializeAttachment() as SocketAttachment | null;
    if (!attachment?.userId || !attachment.connectionId) return;

    const state = this.readState();
    if (!state) return;
    const player = state.players.find((candidate) => candidate.userId === attachment.userId);
    if (!player || player.activeConnectionId !== attachment.connectionId) return;

    player.connected = false;
    player.disconnectedAt = Date.now();
    player.activeConnectionId = null;
    this.writeState(state);
    this.publishLobby(state);
    await this.scheduleNextAlarm(state);
  }

  private autoPlayCurrentTurn(state: RoomState): readonly LudoEvent[] {
    const initialPlayerId = currentPlayerId(state.gameState);
    if (!state.gameState || !initialPlayerId) return [];

    const events: LudoEvent[] = [];
    for (let attempt = 0; attempt < 8; attempt += 1) {
      if (state.phase !== "playing" || currentPlayerId(state.gameState) !== initialPlayerId) break;
      const legalActions = ludoGame.getLegalActions(state.gameState, initialPlayerId);
      if (legalActions.length === 0) break;

      const actionIndex = Math.floor(secureRandom() * legalActions.length);
      const transition = ludoGame.applyAction(state.gameState, legalActions[actionIndex]!, secureRandom);
      state.gameState = transition.state;
      state.phase = ludoGame.isFinished(state.gameState) ? "finished" : "playing";
      events.push(...transition.events);
      if (state.phase === "finished") break;
    }
    return events;
  }

  private resetTurnTimer(state: RoomState): void {
    const playerId = currentPlayerId(state.gameState);
    if (!playerId || state.turnTimerSeconds === 0 || state.phase !== "playing") {
      state.turnExpiresAt = null;
      this.broadcast("turn_timer", { enabled: false, playerId: null, expiresAt: null });
      return;
    }

    state.turnExpiresAt = Date.now() + state.turnTimerSeconds * 1_000;
    this.broadcast("turn_timer", {
      enabled: true,
      playerId,
      expiresAt: state.turnExpiresAt,
    });
  }

  private async scheduleNextAlarm(state: RoomState): Promise<void> {
    const deadlines: number[] = [];
    if (state.turnExpiresAt !== null) deadlines.push(state.turnExpiresAt);
    if (state.phase === "lobby") {
      for (const player of state.players) {
        if (!player.connected && player.disconnectedAt !== null) {
          deadlines.push(player.disconnectedAt + RECONNECT_GRACE_MS);
        }
      }
    }

    if (deadlines.length === 0) {
      await this.ctx.storage.deleteAlarm();
      return;
    }
    await this.ctx.storage.setAlarm(Math.max(Date.now() + 1, Math.min(...deadlines)));
  }

  private requireLobby(state: RoomState): void {
    if (state.phase !== "lobby") {
      throw new RoomActionError("NOT_IN_LOBBY", "This action is only available in the lobby.");
    }
  }

  private requireHost(state: RoomState, userId: string): void {
    if (state.hostUserId !== userId) {
      throw new RoomActionError("HOST_ONLY", "Only the room host can change room options or start the match.");
    }
  }

  private readState(): RoomState | null {
    const rows = this.ctx.storage.sql
      .exec<{ data: string }>("SELECT data FROM room_state WHERE id = 1")
      .toArray();
    const row = rows[0];
    return row ? (JSON.parse(row.data) as RoomState) : null;
  }

  private writeState(state: RoomState): void {
    this.ctx.storage.sql.exec(
      "INSERT INTO room_state (id, data) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data",
      JSON.stringify(state),
    );
  }

  private toLobbySnapshot(state: RoomState): LobbySnapshot {
    return {
      roomCode: state.roomCode,
      hostUserId: state.hostUserId,
      phase: state.phase,
      players: state.players.map((player) => ({
        userId: player.userId,
        username: player.username,
        displayName: player.displayName,
        color: player.color,
        ready: player.ready,
        connected: player.connected,
      })),
      maxPlayers: state.maxPlayers,
      turnTimerSeconds: state.turnTimerSeconds,
    };
  }

  private publishLobby(state: RoomState): void {
    this.broadcast("lobby_state", this.toLobbySnapshot(state));
  }

  private publishGameStates(state: RoomState): void {
    if (!state.gameState) return;
    for (const socket of this.ctx.getWebSockets()) {
      const attachment = socket.deserializeAttachment() as SocketAttachment | null;
      if (!attachment?.userId) continue;
      const view: LudoPublicView = ludoGame.getPublicView(state.gameState, attachment.userId);
      this.send(socket, "game_state", view);
    }
  }

  private broadcast(type: string, payload: unknown): void {
    for (const socket of this.ctx.getWebSockets()) this.send(socket, type, payload);
  }

  private send(socket: WebSocket, type: string, payload: unknown): void {
    try {
      socket.send(JSON.stringify({ type, payload }));
    } catch {
      // A socket can close between getWebSockets() and send().
    }
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      const origin = request.headers.get("Origin") ?? "*";
      return new Response(null, {
        status: 204,
        headers: {
          "access-control-allow-origin": origin,
          "access-control-allow-methods": "GET, POST, OPTIONS",
          "access-control-allow-headers": "Authorization, Content-Type",
          "vary": "Origin",
        },
      });
    }

    if (url.pathname === "/health" && request.method === "GET") {
      return jsonResponse(request, {
        status: "ok",
        service: "friendly-clash-durable-server",
        backend: "cloudflare-durable-objects",
      });
    }

    if (url.pathname === "/api/rooms" && request.method === "POST") {
      const token = bearerToken(request);
      if (!token) return jsonResponse(request, { error: { code: "UNAUTHENTICATED", message: "Sign in first." } }, 401);

      const identity = await authenticatePlayer(token, env);
      if (!identity) {
        return jsonResponse(
          request,
          { error: { code: "INVALID_SESSION", message: "Your Friendly Clash session is invalid or expired." } },
          401,
        );
      }

      for (let attempt = 0; attempt < 5; attempt += 1) {
        const roomCode = randomRoomCode();
        const room = env.LUDO_ROOMS.getByName(roomCode);
        try {
          await room.createRoom(roomCode, identity);
          return jsonResponse(request, { roomCode }, 201);
        } catch (error) {
          if (!(error instanceof RoomActionError) || error.code !== "ROOM_CODE_COLLISION") throw error;
        }
      }

      return jsonResponse(
        request,
        { error: { code: "ROOM_CREATION_FAILED", message: "Could not allocate a room code. Try again." } },
        503,
      );
    }

    const websocketMatch = /^\/ws\/([A-HJ-NP-Z2-9]{8})$/.exec(url.pathname);
    if (websocketMatch && request.method === "GET") {
      if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
        return new Response("Expected a WebSocket upgrade.", { status: 426 });
      }

      const protocols = readProtocols(request);
      const authProtocol = protocols.find((protocol) => protocol.startsWith("fc-auth."));
      const encodedToken = authProtocol?.slice("fc-auth.".length) ?? "";
      const accessToken = decodeBase64Url(encodedToken);
      if (!accessToken) {
        return new Response("Missing or invalid room authentication.", { status: 401 });
      }

      const identity = await authenticatePlayer(accessToken, env);
      if (!identity) return new Response("Your Friendly Clash session is invalid or expired.", { status: 401 });

      const resumeProtocol = protocols.find((protocol) => protocol.startsWith("fc-resume."));
      const resumeToken = resumeProtocol?.slice("fc-resume.".length) ?? "";
      const headers = new Headers(request.headers);
      headers.set("x-fc-user-id", identity.userId);
      headers.set("x-fc-username", identity.username);
      headers.set("x-fc-display-name", identity.displayName);
      headers.set("x-fc-resume-token", resumeToken);

      const room = env.LUDO_ROOMS.getByName(websocketMatch[1]!);
      return room.fetch(new Request(request, { headers }));
    }

    return jsonResponse(
      request,
      { error: { code: "NOT_FOUND", message: "Friendly Clash endpoint not found." } },
      404,
    );
  },
} satisfies ExportedHandler<Env>;
