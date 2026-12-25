import { exports } from 'cloudflare:workers';
import { evictDurableObject, runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test';
import type { RoomSnapshot } from '@friendly-clash/room-core';
import { verifyResultRequest } from '../../../supabase/functions/record-match-result/signature.ts';
import { signAdminRequest } from '../src/result-signature.ts';
import { afterEach, describe, expect, it, vi } from 'vitest';

type DurableRoomStub = Parameters<typeof evictDurableObject>[0];
type TestWorkerExports = { LudoRoom: { getByName(name: string): DurableRoomStub } };
type ResultDeliveryPlan = number | { status: number; retryAfter?: string; body?: string } | { networkError: string };

type TestRoomInternals = {
  initialized: Promise<void>;
  snapshot: RoomSnapshot | null;
  commit(next: RoomSnapshot): void;
  abandonRoom(state: RoomSnapshot): Promise<void>;
  cleanupFinishedRoom(): Promise<void>;
  ensureMatchResult(state: RoomSnapshot, status: 'finished' | 'abandoned', reason: string, endedAt: number): void;
  flushPendingResults(): Promise<void>;
  listDeadLetterResults(): Promise<
    {
      matchId: string;
      attempts: number;
      lastStatus: number | null;
      failureKind: 'permanent_http_error' | 'retry_exhausted';
      errorSummary: string;
      failedAt: number;
    }[]
  >;
  requeueDeadLetterResults(matchId?: string): Promise<number>;
};

const resultDeliveryStatuses: ResultDeliveryPlan[] = [];
const receivedResults: {
  body: string;
  timestamp: string;
  requestId: string;
  idempotencyKey: string;
  signature: string;
}[] = [];
const testExports = exports as unknown as TestWorkerExports;

type RoomEnvelope = {
  type: string;
  payload?: unknown;
  role?: 'player' | 'spectator';
  roomCode?: string;
};

function waitForMessage(socket: WebSocket, type: string): Promise<RoomEnvelope> {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      socket.removeEventListener('message', listener);
      reject(new Error(`Timed out waiting for room message: ${type}`));
    }, 5_000);
    const listener = (event: MessageEvent) => {
      let envelope: RoomEnvelope;
      try {
        envelope = JSON.parse(String(event.data)) as RoomEnvelope;
      } catch {
        return;
      }
      if (envelope.type !== type) return;
      clearTimeout(timeout);
      socket.removeEventListener('message', listener);
      resolve(envelope);
    };
    socket.addEventListener('message', listener);
  });
}

function bearerHeaders(token: string): Record<string, string> {
  return { ['Author' + 'ization']: 'Bear' + 'er ' + token };
}

async function connectPlayer(roomCode: string, token: string): Promise<WebSocket> {
  const response = await exports.default.fetch(`https://friendly-clash.test/api/rooms/${roomCode}/connect`, {
    headers: { Upgrade: 'websocket', ...bearerHeaders(token) },
  });
  expect(response.status).toBe(101);
  const socket = (response as Response & { webSocket?: WebSocket }).webSocket;
  if (!socket) throw new Error('Expected the room Worker to return a WebSocket.');
  const authenticated = waitForMessage(socket, 'authenticated');
  const lobby = waitForMessage(socket, 'lobby_state');
  const history = waitForMessage(socket, 'chat_history');
  socket.accept();
  await Promise.all([authenticated, lobby, history]);
  return socket;
}

function expectNoMessage(socket: WebSocket, type: string, durationMs = 150): Promise<void> {
  return new Promise((resolve, reject) => {
    const listener = (event: MessageEvent) => {
      try {
        const envelope = JSON.parse(String(event.data)) as RoomEnvelope;
        if (envelope.type === type) {
          clearTimeout(timeout);
          socket.removeEventListener('message', listener);
          reject(new Error(`Unexpected room message: ${type}`));
        }
      } catch {
        // Ignore non-JSON frames.
      }
    };
    const timeout = setTimeout(() => {
      socket.removeEventListener('message', listener);
      resolve();
    }, durationMs);
    socket.addEventListener('message', listener);
  });
}

async function createStartedRoom(): Promise<{ roomCode: string; host: WebSocket; guest: WebSocket }> {
  const created = await exports.default.fetch('https://friendly-clash.test/api/rooms', {
    method: 'POST',
    headers: bearerHeaders('host-token'),
  });
  const { roomCode } = (await created.json()) as { roomCode: string };
  const host = await connectPlayer(roomCode, 'host-token');
  const hostAfterGuest = waitForMessage(host, 'lobby_state');
  const guest = await connectPlayer(roomCode, 'guest-token');
  await hostAfterGuest;
  const hostReady = waitForMessage(host, 'lobby_state');
  const guestReady = waitForMessage(guest, 'lobby_state');
  host.send(JSON.stringify({ type: 'ready', ready: true }));
  await Promise.all([hostReady, guestReady]);
  const hostReadyAgain = waitForMessage(host, 'lobby_state');
  const guestReadyAgain = waitForMessage(guest, 'lobby_state');
  guest.send(JSON.stringify({ type: 'ready', ready: true }));
  await Promise.all([hostReadyAgain, guestReadyAgain]);
  const started = waitForMessage(host, 'game_started');
  const initialGame = waitForMessage(host, 'game_state');
  host.send(JSON.stringify({ type: 'start' }));
  await Promise.all([started, initialGame]);
  return { roomCode, host, guest };
}

function mockSupabaseUsers(): void {
  const blockLists = new Map<string, string[]>();
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const request = input instanceof Request ? input : new Request(input, init);
    const url = new URL(request.url);
    const authorization = request.headers.get('Authorization') ?? '';
    const bearer = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
    const suffix =
      bearer === 'host-token'
        ? 'host'
        : bearer === 'guest-token'
          ? 'guest'
          : bearer.replace(/[^a-z0-9]/gi, '_').toLowerCase();
    const user = {
      id:
        bearer === 'block-host-token'
          ? '11111111-1111-4111-8111-111111111111'
          : bearer === 'block-guest-token'
            ? '22222222-2222-4222-8222-222222222222'
            : 'test-' + suffix + '-user',
      username: 'test_' + suffix,
      display_name: 'Test ' + suffix,
    };

    if (url.pathname === '/functions/v1/record-match-result') {
      const body = await request.text();
      receivedResults.push({
        body,
        timestamp: request.headers.get('x-fc-timestamp') ?? '',
        requestId: request.headers.get('x-fc-request-id') ?? '',
        idempotencyKey: request.headers.get('Idempotency-Key') ?? '',
        signature: request.headers.get('x-fc-signature') ?? '',
      });
      const nextPlan = resultDeliveryStatuses.shift() ?? 200;
      if (typeof nextPlan === 'object' && 'networkError' in nextPlan) {
        throw new Error(nextPlan.networkError);
      }
      const status = typeof nextPlan === 'number' ? nextPlan : nextPlan.status;
      const headers = new Headers();
      if (typeof nextPlan === 'object' && nextPlan.retryAfter) {
        headers.set('Retry-After', nextPlan.retryAfter);
      }
      return status >= 200 && status < 300
        ? Response.json({ accepted: true, matchId: request.headers.get('x-fc-request-id') })
        : new Response(typeof nextPlan === 'object' && nextPlan.body ? nextPlan.body : 'Result-writer failure', {
            status,
            headers,
          });
    }
    if (url.pathname === '/auth/v1/user') {
      return Response.json({ id: user.id });
    }
    if (url.pathname === '/rest/v1/profiles') {
      return Response.json([{ username: user.username, display_name: user.display_name }]);
    }
    if (url.pathname === '/rest/v1/rpc/get_my_block_list') {
      if (bearer === 'privacy-fail-token') return new Response('Privacy lookup unavailable', { status: 503 });
      if (bearer === 'privacy-malformed-token') return Response.json(['not-a-uuid']);
      return Response.json(blockLists.get(bearer) ?? []);
    }
    if (url.pathname === '/rest/v1/rpc/block_user' || url.pathname === '/rest/v1/rpc/unblock_user') {
      const body = (await request.json()) as { p_target_user_id?: string };
      if (typeof body.p_target_user_id !== 'string') return new Response('Invalid RPC input', { status: 400 });
      const current = blockLists.get(bearer) ?? [];
      blockLists.set(
        bearer,
        url.pathname.endsWith('/block_user')
          ? [...new Set([...current, body.p_target_user_id])]
          : current.filter((id) => id !== body.p_target_user_id),
      );
      return Response.json(null);
    }
    return new Response('Unexpected test request.', { status: 404 });
  });
}

describe('Friendly Clash Cloudflare room Worker', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    resultDeliveryStatuses.length = 0;
    receivedResults.length = 0;
  });

  it('exposes a lightweight health endpoint', async () => {
    const response = await exports.default.fetch('https://friendly-clash.test/health');
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      status: 'ok',
      service: 'friendly-clash-cloudflare-rooms',
      provider: 'cloudflare-durable-objects',
    });
  });

  it('rejects unauthenticated room creation before creating a Durable Object', async () => {
    const response = await exports.default.fetch('https://friendly-clash.test/api/rooms', {
      method: 'POST',
    });
    expect(response.status).toBe(401);
  });

  it('runs an authenticated two-player Ludo room through the Durable Object', async () => {
    mockSupabaseUsers();

    const createResponse = await exports.default.fetch('https://friendly-clash.test/api/rooms', {
      method: 'POST',
      headers: bearerHeaders('host-token'),
    });
    expect(createResponse.status).toBe(200);
    const result = (await createResponse.json()) as { roomCode: string };
    expect(result.roomCode).toMatch(/^[0-9a-z]{10}$/);

    const hostSocket = await connectPlayer(result.roomCode, 'host-token');
    const hostLobbyAfterGuest = waitForMessage(hostSocket, 'lobby_state');
    const guestSocket = await connectPlayer(result.roomCode, 'guest-token');
    await hostLobbyAfterGuest;

    const hostReady = waitForMessage(hostSocket, 'lobby_state');
    const guestReady = waitForMessage(guestSocket, 'lobby_state');
    hostSocket.send(JSON.stringify({ type: 'ready', ready: true }));
    await Promise.all([hostReady, guestReady]);

    const hostReadyAgain = waitForMessage(hostSocket, 'lobby_state');
    const guestReadyAgain = waitForMessage(guestSocket, 'lobby_state');
    guestSocket.send(JSON.stringify({ type: 'ready', ready: true }));
    await Promise.all([hostReadyAgain, guestReadyAgain]);

    const hostStarted = waitForMessage(hostSocket, 'game_started');
    const guestStarted = waitForMessage(guestSocket, 'game_started');
    const hostGameStarted = waitForMessage(hostSocket, 'game_state');
    const guestGameStarted = waitForMessage(guestSocket, 'game_state');
    hostSocket.send(JSON.stringify({ type: 'start' }));
    await Promise.all([hostStarted, guestStarted]);
    const initialViews = await Promise.all([hostGameStarted, guestGameStarted]);
    expect((initialViews[0]?.payload as { viewerPlayerId: string }).viewerPlayerId).toBe('test-host-user');
    expect((initialViews[1]?.payload as { viewerPlayerId: string }).viewerPlayerId).toBe('test-guest-user');

    const guestError = waitForMessage(guestSocket, 'room_error');
    guestSocket.send(JSON.stringify({ type: 'game_action', action: { type: 'roll' } }));
    expect((await guestError).payload).toMatchObject({ code: 'NOT_YOUR_TURN' });

    const hostEvents = waitForMessage(hostSocket, 'game_events');
    const guestEvents = waitForMessage(guestSocket, 'game_events');
    const hostGame = waitForMessage(hostSocket, 'game_state');
    const guestGame = waitForMessage(guestSocket, 'game_state');
    hostSocket.send(JSON.stringify({ type: 'game_action', action: { type: 'roll' } }));
    await Promise.all([hostEvents, guestEvents]);
    const views = await Promise.all([hostGame, guestGame]);
    const hostView = views[0]?.payload as { currentPlayerId: string; legalTokenIndices: number[] };
    const guestView = views[1]?.payload as { currentPlayerId: string; legalTokenIndices: number[] };
    const nonActiveView = hostView.currentPlayerId === 'test-host-user' ? guestView : hostView;
    expect(nonActiveView.legalTokenIndices).toEqual([]);

    hostSocket.close(1000, 'Test complete');
    guestSocket.close(1000, 'Test complete');
  });

  it('supports authenticated read-only spectators without consuming player seats', async () => {
    mockSupabaseUsers();
    const createResponse = await exports.default.fetch('https://friendly-clash.test/api/rooms', {
      method: 'POST',
      headers: bearerHeaders('host-token'),
    });
    const result = (await createResponse.json()) as { roomCode: string };
    const host = await connectPlayer(result.roomCode, 'host-token');
    const hostAfterGuest = waitForMessage(host, 'lobby_state');
    const guest = await connectPlayer(result.roomCode, 'guest-token');
    await hostAfterGuest;

    const hostReady = waitForMessage(host, 'lobby_state');
    const guestReady = waitForMessage(guest, 'lobby_state');
    host.send(JSON.stringify({ type: 'ready', ready: true }));
    await Promise.all([hostReady, guestReady]);

    const hostReadyAgain = waitForMessage(host, 'lobby_state');
    const guestReadyAgain = waitForMessage(guest, 'lobby_state');
    guest.send(JSON.stringify({ type: 'ready', ready: true }));
    await Promise.all([hostReadyAgain, guestReadyAgain]);

    const started = waitForMessage(host, 'game_started');
    const initialGame = waitForMessage(host, 'game_state');
    host.send(JSON.stringify({ type: 'start' }));
    await Promise.all([started, initialGame]);

    const response = await exports.default.fetch(
      `https://friendly-clash.test/api/rooms/${result.roomCode}/connect?spectator=1`,
      { headers: { Upgrade: 'websocket', ...bearerHeaders('spectator-token') } },
    );
    expect(response.status).toBe(101);
    const spectator = (response as Response & { webSocket?: WebSocket }).webSocket;
    if (!spectator) throw new Error('Expected a spectator WebSocket.');
    const authenticated = waitForMessage(spectator, 'authenticated');
    const lobby = waitForMessage(spectator, 'lobby_state');
    const game = waitForMessage(spectator, 'game_state');
    spectator.accept();
    const [authEnvelope, lobbyEnvelope, gameEnvelope] = await Promise.all([authenticated, lobby, game]);
    expect(authEnvelope.role).toBe('spectator');
    expect((lobbyEnvelope.payload as { players: unknown[] }).players).toHaveLength(2);
    expect(gameEnvelope.payload).toMatchObject({
      viewerPlayerId: 'test-spectator_token-user',
      legalTokenIndices: [],
    });

    const rejected = waitForMessage(spectator, 'room_error');
    spectator.send(JSON.stringify({ type: 'game_action', action: { type: 'roll' } }));
    expect((await rejected).payload).toMatchObject({ code: 'NOT_ROOM_PLAYER' });

    host.close(1000, 'Test complete');
    guest.close(1000, 'Test complete');
    spectator.close(1000, 'Test complete');
  });

  it('requires authentication before routing a WebSocket to a Durable Object', async () => {
    const response = await exports.default.fetch('https://friendly-clash.test/api/rooms/0123456789/connect', {
      headers: { Upgrade: 'websocket' },
    });
    expect(response.status).toBe(401);
    await response.text();
  });

  it('requires a WebSocket upgrade for a room connection', async () => {
    const response = await exports.default.fetch('https://friendly-clash.test/api/rooms/0123456789/connect');
    expect(response.status).toBe(426);
    await response.text();
  });

  it('supports four connected players with unique Ludo colors', async () => {
    mockSupabaseUsers();
    const createResponse = await exports.default.fetch('https://friendly-clash.test/api/rooms', {
      method: 'POST',
      headers: bearerHeaders('host-token'),
    });
    const result = (await createResponse.json()) as { roomCode: string };
    const host = await connectPlayer(result.roomCode, 'host-token');
    const guest = await connectPlayer(result.roomCode, 'guest-token');
    const third = await connectPlayer(result.roomCode, 'player-three-token');
    const fourth = await connectPlayer(result.roomCode, 'player-four-token');

    const lobbyUpdate = waitForMessage(host, 'lobby_state');
    host.send(JSON.stringify({ type: 'sync' }));
    const lobby = (await lobbyUpdate).payload as {
      players: { userId: string; color: string }[];
      maxPlayers: number;
    };
    expect(lobby.players).toHaveLength(4);
    expect(new Set(lobby.players.map((player) => player.color)).size).toBe(4);
    expect(lobby.maxPlayers).toBe(4);

    host.close(1000, 'Test complete');
    guest.close(1000, 'Test complete');
    third.close(1000, 'Test complete');
    fourth.close(1000, 'Test complete');
  });

  it('rejects malformed client intents at the WebSocket boundary', async () => {
    mockSupabaseUsers();
    const createResponse = await exports.default.fetch('https://friendly-clash.test/api/rooms', {
      method: 'POST',
      headers: bearerHeaders('host-token'),
    });
    const result = (await createResponse.json()) as { roomCode: string };
    const host = await connectPlayer(result.roomCode, 'host-token');

    const invalid = waitForMessage(host, 'room_error');
    host.send(JSON.stringify({ type: 'game_action', action: { type: 'move_token', tokenIndex: 4 } }));
    expect((await invalid).payload).toMatchObject({ code: 'INVALID_MESSAGE' });
    host.close(1000, 'Test complete');
  });

  it('does not expose unsupported endpoints', async () => {
    const response = await exports.default.fetch('https://friendly-clash.test/api/admin');
    expect(response.status).toBe(404);
    await response.text();
  });

  it('rejects missing and malformed internal identities before accepting room sockets', async () => {
    mockSupabaseUsers();
    const createResponse = await exports.default.fetch('https://friendly-clash.test/api/rooms', {
      method: 'POST',
      headers: bearerHeaders('host-token'),
    });
    const result = (await createResponse.json()) as { roomCode: string };
    const room = testExports.LudoRoom.getByName(result.roomCode);

    const missing = await room.fetch(
      new Request(`https://friendly-clash.test/api/rooms/${result.roomCode}/connect`, {
        headers: { Upgrade: 'websocket' },
      }),
    );
    expect(missing.status).toBe(401);

    const malformed = await room.fetch(
      new Request(`https://friendly-clash.test/api/rooms/${result.roomCode}/connect`, {
        headers: { Upgrade: 'websocket', 'X-FC-Identity': '{not-json' },
      }),
    );
    expect(malformed.status).toBe(401);

    const incomplete = await room.fetch(
      new Request(`https://friendly-clash.test/api/rooms/${result.roomCode}/connect`, {
        headers: {
          Upgrade: 'websocket',
          'X-FC-Identity': JSON.stringify({ userId: 'only-user-id' }),
        },
      }),
    );
    expect(incomplete.status).toBe(401);
  });

  it('rejects oversized UTF-8 payloads by their encoded byte length', async () => {
    mockSupabaseUsers();
    const createResponse = await exports.default.fetch('https://friendly-clash.test/api/rooms', {
      method: 'POST',
      headers: bearerHeaders('host-token'),
    });
    const result = (await createResponse.json()) as { roomCode: string };
    const host = await connectPlayer(result.roomCode, 'host-token');

    const tooLarge = waitForMessage(host, 'room_error');
    host.send('💥'.repeat(2_049));
    expect((await tooLarge).payload).toMatchObject({ code: 'MESSAGE_TOO_LARGE' });

    host.close(1000, 'Test complete');
  });

  it('rate-limits bursts of client messages on one room socket', async () => {
    mockSupabaseUsers();
    const createResponse = await exports.default.fetch('https://friendly-clash.test/api/rooms', {
      method: 'POST',
      headers: bearerHeaders('host-token'),
    });
    const result = (await createResponse.json()) as { roomCode: string };
    const host = await connectPlayer(result.roomCode, 'host-token');

    const limited = waitForMessage(host, 'room_error');
    for (let index = 0; index < 13; index += 1) {
      host.send(JSON.stringify({ type: 'sync' }));
    }
    expect((await limited).payload).toMatchObject({ code: 'RATE_LIMITED' });

    host.close(1000, 'Test complete');
  });

  it('reconnects a disconnected player over a new authenticated WebSocket without duplicating the seat', async () => {
    mockSupabaseUsers();
    const createResponse = await exports.default.fetch('https://friendly-clash.test/api/rooms', {
      method: 'POST',
      headers: bearerHeaders('host-token'),
    });
    const result = (await createResponse.json()) as { roomCode: string };
    const host = await connectPlayer(result.roomCode, 'host-token');
    const hostAfterGuest = waitForMessage(host, 'lobby_state');
    const guest = await connectPlayer(result.roomCode, 'guest-token');
    await hostAfterGuest;

    const disconnectedLobby = waitForMessage(host, 'lobby_state');
    guest.close(4000, 'Simulated network interruption');
    const disconnected = (await disconnectedLobby).payload as {
      players: { userId: string; connected: boolean }[];
    };
    expect(disconnected.players).toHaveLength(2);
    expect(disconnected.players.find((player) => player.userId === 'test-guest-user')?.connected).toBe(false);

    const reconnectedLobby = waitForMessage(host, 'lobby_state');
    const guestReconnected = await connectPlayer(result.roomCode, 'guest-token');
    const reconnected = (await reconnectedLobby).payload as {
      players: { userId: string; connected: boolean }[];
    };
    expect(reconnected.players).toHaveLength(2);
    expect(reconnected.players.find((player) => player.userId === 'test-guest-user')?.connected).toBe(true);

    host.close(1000, 'Test complete');
    guestReconnected.close(1000, 'Test complete');
  });

  it('restores persisted match state and hibernated WebSockets after Durable Object eviction', async () => {
    mockSupabaseUsers();
    const createResponse = await exports.default.fetch('https://friendly-clash.test/api/rooms', {
      method: 'POST',
      headers: bearerHeaders('host-token'),
    });
    const result = (await createResponse.json()) as { roomCode: string };
    const host = await connectPlayer(result.roomCode, 'host-token');
    const hostAfterGuest = waitForMessage(host, 'lobby_state');
    const guest = await connectPlayer(result.roomCode, 'guest-token');
    await hostAfterGuest;

    const hostReady = waitForMessage(host, 'lobby_state');
    const guestReady = waitForMessage(guest, 'lobby_state');
    host.send(JSON.stringify({ type: 'ready', ready: true }));
    await Promise.all([hostReady, guestReady]);

    const hostReadyAgain = waitForMessage(host, 'lobby_state');
    const guestReadyAgain = waitForMessage(guest, 'lobby_state');
    guest.send(JSON.stringify({ type: 'ready', ready: true }));
    await Promise.all([hostReadyAgain, guestReadyAgain]);

    const started = waitForMessage(host, 'game_started');
    const initialGame = waitForMessage(host, 'game_state');
    host.send(JSON.stringify({ type: 'start' }));
    await Promise.all([started, initialGame]);

    await evictDurableObject(testExports.LudoRoom.getByName(result.roomCode));

    const restoredLobby = waitForMessage(host, 'lobby_state');
    const restoredGame = waitForMessage(host, 'game_state');
    host.send(JSON.stringify({ type: 'sync' }));
    const [lobbyEnvelope, gameEnvelope] = await Promise.all([restoredLobby, restoredGame]);
    const lobby = lobbyEnvelope.payload as {
      phase: string;
      players: { userId: string; connected: boolean }[];
    };
    expect(lobby.phase).toBe('playing');
    expect(lobby.players).toHaveLength(2);
    expect(lobby.players.every((player) => player.connected)).toBe(true);
    expect(gameEnvelope.payload).toMatchObject({ viewerPlayerId: 'test-host-user' });

    const restoredGuestGame = waitForMessage(guest, 'game_state');
    guest.send(JSON.stringify({ type: 'sync' }));
    expect(await restoredGuestGame).toMatchObject({
      payload: { viewerPlayerId: 'test-guest-user' },
    });

    host.close(1000, 'Test complete');
    guest.close(1000, 'Test complete');
  });

  it('delivers chat with history and reactions to verified participants while rejecting spectator chat', async () => {
    mockSupabaseUsers();
    const createResponse = await exports.default.fetch('https://friendly-clash.test/api/rooms', {
      method: 'POST',
      headers: bearerHeaders('host-token'),
    });
    const result = (await createResponse.json()) as { roomCode: string };
    const host = await connectPlayer(result.roomCode, 'host-token');
    const hostAfterGuest = waitForMessage(host, 'lobby_state');
    const guest = await connectPlayer(result.roomCode, 'guest-token');
    await hostAfterGuest;
    const hostAfterThird = waitForMessage(host, 'lobby_state');
    const third = await connectPlayer(result.roomCode, 'player-three-token');
    await hostAfterThird;

    const spectatorResponse = await exports.default.fetch(
      `https://friendly-clash.test/api/rooms/${result.roomCode}/connect?spectator=1`,
      { headers: { Upgrade: 'websocket', ...bearerHeaders('spectator-token') } },
    );
    expect(spectatorResponse.status).toBe(101);
    const spectator = (spectatorResponse as Response & { webSocket?: WebSocket }).webSocket;
    if (!spectator) throw new Error('Expected a spectator WebSocket.');
    const spectatorAuth = waitForMessage(spectator, 'authenticated');
    const spectatorHistory = waitForMessage(spectator, 'chat_history');
    spectator.accept();
    await spectatorAuth;
    expect((await spectatorHistory).payload).toMatchObject({ messages: [] });

    const hostChat = waitForMessage(host, 'chat_message');
    const guestChat = waitForMessage(guest, 'chat_message');
    const thirdChat = waitForMessage(third, 'chat_message');
    const spectatorChat = waitForMessage(spectator, 'chat_message');
    host.send(JSON.stringify({ type: 'send_chat', text: 'Hello room' }));
    for (const envelope of await Promise.all([hostChat, guestChat, thirdChat, spectatorChat])) {
      expect((envelope.payload as { message: { text: string } }).message.text).toBe('Hello room');
    }

    const spectatorReaction = waitForMessage(host, 'reaction');
    spectator.send(JSON.stringify({ type: 'send_reaction', emoji: '👏' }));
    expect((await spectatorReaction).payload).toMatchObject({ senderName: 'Test spectator_token' });

    const replay = waitForMessage(host, 'chat_history');
    host.send(JSON.stringify({ type: 'sync' }));
    expect((await replay).payload).toMatchObject({ messages: [{ text: 'Hello room' }] });

    const guestInteraction = waitForMessage(guest, 'interaction');
    const noSenderInteraction = expectNoMessage(host, 'interaction');
    const noThirdInteraction = expectNoMessage(third, 'interaction');
    const noSpectatorInteraction = expectNoMessage(spectator, 'interaction');
    host.send(JSON.stringify({ type: 'send_interaction', interaction: 'wave', targetPlayerId: 'test-guest-user' }));
    expect((await guestInteraction).payload).toMatchObject({ targetPlayerId: 'test-guest-user', interaction: 'wave' });
    await Promise.all([noSenderInteraction, noThirdInteraction, noSpectatorInteraction]);

    const denied = waitForMessage(spectator, 'room_error');
    spectator.send(JSON.stringify({ type: 'send_chat', text: 'I should not be able to chat' }));
    expect((await denied).payload).toMatchObject({ code: 'PERMISSION_DENIED' });

    const spectatorInteractionDenied = waitForMessage(spectator, 'room_error');
    spectator.send(
      JSON.stringify({ type: 'send_interaction', interaction: 'wave', targetPlayerId: 'test-guest-user' }),
    );
    expect((await spectatorInteractionDenied).payload).toMatchObject({ code: 'PERMISSION_DENIED' });

    host.close(1000, 'Test complete');
    guest.close(1000, 'Test complete');
    third.close(1000, 'Test complete');
    spectator.close(1000, 'Test complete');
  });

  it('reads and updates only the caller block state through authenticated room privacy routes', async () => {
    mockSupabaseUsers();
    const createResponse = await exports.default.fetch('https://friendly-clash.test/api/rooms', {
      method: 'POST',
      headers: bearerHeaders('block-host-token'),
    });
    const result = (await createResponse.json()) as { roomCode: string };
    const host = await connectPlayer(result.roomCode, 'block-host-token');
    const hostAfterGuest = waitForMessage(host, 'lobby_state');
    const guest = await connectPlayer(result.roomCode, 'block-guest-token');
    await hostAfterGuest;
    const secondGuestResponse = await exports.default.fetch(
      `https://friendly-clash.test/api/rooms/${result.roomCode}/connect?spectator=1`,
      { headers: { Upgrade: 'websocket', ...bearerHeaders('block-guest-token') } },
    );
    expect(secondGuestResponse.status).toBe(101);
    const guestSecond = (secondGuestResponse as Response & { webSocket?: WebSocket }).webSocket;
    if (!guestSecond) throw new Error('Expected the secondary account WebSocket.');
    const guestSecondAuth = waitForMessage(guestSecond, 'authenticated');
    const guestSecondHistory = waitForMessage(guestSecond, 'chat_history');
    guestSecond.accept();
    expect((await guestSecondAuth).role).toBe('spectator');
    await guestSecondHistory;

    const endpoint = `https://friendly-clash.test/api/rooms/${result.roomCode}/block?targetUserId=22222222-2222-4222-8222-222222222222`;
    const initial = await exports.default.fetch(endpoint, { headers: bearerHeaders('block-host-token') });
    await expect(initial.json()).resolves.toEqual({ blocked: false });

    const blocked = await exports.default.fetch(endpoint, {
      method: 'POST',
      headers: { ...bearerHeaders('block-host-token'), 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetUserId: '22222222-2222-4222-8222-222222222222', blocked: true }),
    });
    expect(blocked.status).toBe(200);
    const afterBlock = await exports.default.fetch(endpoint, { headers: bearerHeaders('block-host-token') });
    await expect(afterBlock.json()).resolves.toEqual({ blocked: true });

    const hostOwnMessage = waitForMessage(host, 'chat_message');
    const blockedGuestMessage = expectNoMessage(guest, 'chat_message');
    const blockedSecondGuestMessage = expectNoMessage(guestSecond, 'chat_message');
    host.send(JSON.stringify({ type: 'send_chat', text: 'This must stay private from the blocked account.' }));
    await hostOwnMessage;
    await Promise.all([blockedGuestMessage, blockedSecondGuestMessage]);

    const unblocked = await exports.default.fetch(endpoint, {
      method: 'POST',
      headers: { ...bearerHeaders('block-host-token'), 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetUserId: '22222222-2222-4222-8222-222222222222', blocked: false }),
    });
    expect(unblocked.status).toBe(200);
    const afterUnblock = await exports.default.fetch(endpoint, { headers: bearerHeaders('block-host-token') });
    await expect(afterUnblock.json()).resolves.toEqual({ blocked: false });

    const unblockedGuestMessage = waitForMessage(guest, 'chat_message');
    const unblockedSecondGuestMessage = waitForMessage(guestSecond, 'chat_message');
    host.send(JSON.stringify({ type: 'send_chat', text: 'Delivery resumes after unblock.' }));
    expect((await unblockedGuestMessage).payload).toMatchObject({
      message: { text: 'Delivery resumes after unblock.' },
    });
    expect((await unblockedSecondGuestMessage).payload).toMatchObject({
      message: { text: 'Delivery resumes after unblock.' },
    });

    host.close(1000, 'Test complete');
    guest.close(1000, 'Test complete');
    guestSecond.close(1000, 'Test complete');
  });

  it('fails closed for social delivery when a participant block-list lookup is unavailable', async () => {
    mockSupabaseUsers();
    const createResponse = await exports.default.fetch('https://friendly-clash.test/api/rooms', {
      method: 'POST',
      headers: bearerHeaders('host-token'),
    });
    const result = (await createResponse.json()) as { roomCode: string };
    const host = await connectPlayer(result.roomCode, 'host-token');
    const hostAfterGuest = waitForMessage(host, 'lobby_state');
    const guest = await connectPlayer(result.roomCode, 'privacy-fail-token');
    await hostAfterGuest;

    const guestDenied = waitForMessage(guest, 'room_error');
    const hostNoGuestChat = expectNoMessage(host, 'chat_message');
    guest.send(JSON.stringify({ type: 'send_chat', text: 'Must fail closed' }));
    expect((await guestDenied).payload).toMatchObject({ code: 'SOCIAL_CLOSED' });
    await hostNoGuestChat;

    const hostOwnChat = waitForMessage(host, 'chat_message');
    const guestNoHostChat = expectNoMessage(guest, 'chat_message');
    host.send(JSON.stringify({ type: 'send_chat', text: 'Only verified participants receive this' }));
    await hostOwnChat;
    await guestNoHostChat;

    host.close(1000, 'Test complete');
    guest.close(1000, 'Test complete');
  });

  it('preserves per-viewer mute attachments across Durable Object hibernation', async () => {
    mockSupabaseUsers();
    const createResponse = await exports.default.fetch('https://friendly-clash.test/api/rooms', {
      method: 'POST',
      headers: bearerHeaders('host-token'),
    });
    const result = (await createResponse.json()) as { roomCode: string };
    const host = await connectPlayer(result.roomCode, 'host-token');
    const hostAfterGuest = waitForMessage(host, 'lobby_state');
    const guest = await connectPlayer(result.roomCode, 'guest-token');
    await hostAfterGuest;

    host.send(JSON.stringify({ type: 'set_mute', targetUserId: 'test-guest-user', muted: true }));
    await evictDurableObject(testExports.LudoRoom.getByName(result.roomCode));

    const guestOwnMessage = waitForMessage(guest, 'chat_message');
    const hostMutedMessage = expectNoMessage(host, 'chat_message');
    guest.send(JSON.stringify({ type: 'send_chat', text: 'Muted after hibernation' }));
    await guestOwnMessage;
    await hostMutedMessage;

    host.send(JSON.stringify({ type: 'set_mute', targetUserId: 'test-guest-user', muted: false }));
    const hostUnmutedMessage = waitForMessage(host, 'chat_message');
    guest.send(JSON.stringify({ type: 'send_chat', text: 'Unmuted after hibernation' }));
    expect((await hostUnmutedMessage).payload).toMatchObject({ message: { text: 'Unmuted after hibernation' } });

    host.close(1000, 'Test complete');
    guest.close(1000, 'Test complete');
  });

  it('deletes a lobby room after its last player explicitly leaves', async () => {
    mockSupabaseUsers();
    const created = await exports.default.fetch('https://friendly-clash.test/api/rooms', {
      method: 'POST',
      headers: bearerHeaders('host-token'),
    });
    const { roomCode } = (await created.json()) as { roomCode: string };
    const host = await connectPlayer(roomCode, 'host-token');
    const closed = new Promise<void>((resolve) => host.addEventListener('close', () => resolve(), { once: true }));
    host.send(JSON.stringify({ type: 'leave_room' }));
    await closed;
    await new Promise((resolve) => setTimeout(resolve, 25));
    const response = await exports.default.fetch(`https://friendly-clash.test/api/rooms/${roomCode}/connect`, {
      headers: { Upgrade: 'websocket', ...bearerHeaders('host-token') },
    });
    expect(response.status).toBe(404);
    await response.text();
  });

  it('preserves chat history and sender rate-limit state across Durable Object eviction', async () => {
    mockSupabaseUsers();
    const created = await exports.default.fetch('https://friendly-clash.test/api/rooms', {
      method: 'POST',
      headers: bearerHeaders('host-token'),
    });
    const { roomCode } = (await created.json()) as { roomCode: string };
    const host = await connectPlayer(roomCode, 'host-token');
    const hostAfterGuest = waitForMessage(host, 'lobby_state');
    const guest = await connectPlayer(roomCode, 'guest-token');
    await hostAfterGuest;
    const hostHistory = waitForMessage(host, 'chat_history');
    host.send(JSON.stringify({ type: 'sync' }));
    await hostHistory;
    const guestHistory = waitForMessage(guest, 'chat_history');
    guest.send(JSON.stringify({ type: 'sync' }));
    await guestHistory;

    for (let index = 0; index < 5; index += 1) {
      const delivered = waitForMessage(host, 'chat_message');
      host.send(JSON.stringify({ type: 'send_chat', text: `hibernation-${index}` }));
      await delivered;
    }
    await evictDurableObject(testExports.LudoRoom.getByName(roomCode));

    const replay = waitForMessage(host, 'chat_history');
    host.send(JSON.stringify({ type: 'sync' }));
    expect((await replay).payload).toMatchObject({
      messages: [
        { text: 'hibernation-0' },
        { text: 'hibernation-1' },
        { text: 'hibernation-2' },
        { text: 'hibernation-3' },
        { text: 'hibernation-4' },
      ],
    });
    const limited = waitForMessage(host, 'room_error');
    host.send(JSON.stringify({ type: 'send_chat', text: 'sixth after eviction' }));
    expect((await limited).payload).toMatchObject({ code: 'RATE_LIMITED' });
    host.close(1000, 'Test complete');
    guest.close(1000, 'Test complete');
  });

  it('rejects malformed Supabase privacy payloads and fails closed for chat delivery', async () => {
    mockSupabaseUsers();
    const created = await exports.default.fetch('https://friendly-clash.test/api/rooms', {
      method: 'POST',
      headers: bearerHeaders('host-token'),
    });
    const { roomCode } = (await created.json()) as { roomCode: string };
    const host = await connectPlayer(roomCode, 'host-token');
    const hostAfterGuest = waitForMessage(host, 'lobby_state');
    const malformed = await connectPlayer(roomCode, 'privacy-malformed-token');
    await hostAfterGuest;
    const denied = waitForMessage(malformed, 'room_error');
    const noDelivery = expectNoMessage(host, 'chat_message');
    malformed.send(JSON.stringify({ type: 'send_chat', text: 'Malformed privacy must fail closed' }));
    expect((await denied).payload).toMatchObject({ code: 'SOCIAL_CLOSED' });
    await noDelivery;
    host.close(1000, 'Test complete');
    malformed.close(1000, 'Test complete');
  });

  it('cleans chat and closes social features after a normal terminal game action', async () => {
    mockSupabaseUsers();
    const { roomCode, host, guest } = await createStartedRoom();
    const delivered = waitForMessage(host, 'chat_message');
    host.send(JSON.stringify({ type: 'send_chat', text: 'before the winning move' }));
    await delivered;
    const stub = testExports.LudoRoom.getByName(roomCode);
    await runInDurableObject(stub, (instance) => {
      const room = instance as unknown as TestRoomInternals;
      const state = room.snapshot;
      if (!state?.gameState || !('tokens' in state.gameState)) throw new Error('Expected a started match snapshot.');
      const gameState = {
        ...state.gameState,
        tokens: state.gameState.tokens.map((tokens, index) => (index === 0 ? [56, 56, 56, 55] : tokens)),
        phase: 'awaiting_move' as const,
        diceValue: 1,
        legalTokenIndices: [3],
      };
      room.commit({ ...state, gameState });
    });
    const hostClosed = waitForMessage(host, 'social_closed');
    const guestClosed = waitForMessage(guest, 'social_closed');
    host.send(JSON.stringify({ type: 'game_action', action: { type: 'move_token', tokenIndex: 3 } }));
    await Promise.all([hostClosed, guestClosed]);
    const persisted = await runInDurableObject(stub, async (instance) => {
      const room = instance as unknown as TestRoomInternals;
      await room.initialized;
      return room.snapshot?.social;
    });
    expect(persisted).toMatchObject({ lifecycle: 'cleaned', chatHistory: [] });
    host.close(1000, 'Test complete');
    guest.close(1000, 'Test complete');
  });

  it('cleans social state when a turn-timeout alarm completes the match', async () => {
    mockSupabaseUsers();
    const { roomCode, host, guest } = await createStartedRoom();
    const delivered = waitForMessage(host, 'chat_message');
    host.send(JSON.stringify({ type: 'send_chat', text: 'before timeout wins' }));
    await delivered;
    const stub = testExports.LudoRoom.getByName(roomCode);
    await runInDurableObject(stub, async (instance, state) => {
      const room = instance as unknown as TestRoomInternals;
      const snapshot = room.snapshot;
      if (!snapshot?.gameState || !('tokens' in snapshot.gameState))
        throw new Error('Expected a started match snapshot.');
      const gameState = {
        ...snapshot.gameState,
        tokens: snapshot.gameState.tokens.map((tokens, index) => (index === 0 ? [56, 56, 56, 55] : tokens)),
        phase: 'awaiting_move' as const,
        diceValue: 1,
        legalTokenIndices: [3],
      };
      room.commit({ ...snapshot, gameState, turnDeadlineAt: Date.now() - 1 });
      await state.storage.setAlarm(Date.now() - 1);
    });
    const hostClosed = waitForMessage(host, 'social_closed');
    const guestClosed = waitForMessage(guest, 'social_closed');
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    await Promise.all([hostClosed, guestClosed]);
    const persisted = await runInDurableObject(stub, async (instance) => {
      const room = instance as unknown as TestRoomInternals;
      await room.initialized;
      return room.snapshot?.social;
    });
    expect(persisted).toMatchObject({ lifecycle: 'cleaned', chatHistory: [] });
    host.close(1000, 'Test complete');
    guest.close(1000, 'Test complete');
  });

  it('preserves the finished match result reason across eviction and room cleanup', async () => {
    mockSupabaseUsers();
    resultDeliveryStatuses.push(200, 200, 200);
    const { roomCode, host, guest } = await createStartedRoom();
    const stub = testExports.LudoRoom.getByName(roomCode);
    const originalTime = Date.now();

    try {
      await runInDurableObject(stub, async (instance, state) => {
        const room = instance as unknown as TestRoomInternals;
        await room.initialized;
        const snapshot = room.snapshot;
        if (!snapshot?.gameState || !('tokens' in snapshot.gameState)) throw new Error('Expected a started Ludo game.');
        const gameState = {
          ...snapshot.gameState,
          tokens: snapshot.gameState.tokens.map((tokens, index) => (index === 0 ? [56, 56, 56, 55] : tokens)),
          phase: 'awaiting_move' as const,
          diceValue: 1,
          legalTokenIndices: [3],
        };
        room.commit({ ...snapshot, gameState, turnDeadlineAt: originalTime - 1 });
        await state.storage.setAlarm(originalTime - 1);
      });

      // The alarm completion path records the result with its timeout/auto-play reason.
      expect(await runDurableObjectAlarm(stub)).toBe(true);
      expect(receivedResults).toHaveLength(1);
      const originalPayload = receivedResults[0]!.body;
      expect(JSON.parse(originalPayload).resultSummary.reason).toBe('turn_timeout_or_auto_play');

      // Durable Object restoration must preserve that exact result payload.
      await evictDurableObject(stub);
      const restoredReason = await runInDurableObject(stub, async (instance) => {
        const room = instance as unknown as TestRoomInternals;
        await room.initialized;
        return room.snapshot?.resultReason;
      });
      expect(restoredReason).toBe('turn_timeout_or_auto_play');
      expect(receivedResults).toHaveLength(2);
      expect(receivedResults[1]?.body).toBe(originalPayload);

      // Expiry cleanup may retry the result, but it must keep the original reason and hash.
      vi.setSystemTime(originalTime + 600_001);
      await runInDurableObject(stub, async (instance) => {
        const room = instance as unknown as TestRoomInternals;
        await room.initialized;
        await room.cleanupFinishedRoom();
        await room.flushPendingResults();
        expect(room.snapshot).toBeNull();
      });
      expect(receivedResults).toHaveLength(3);
      expect(receivedResults[2]?.body).toBe(originalPayload);

      const deadLetters = await runInDurableObject(stub, async (instance) => {
        const room = instance as unknown as TestRoomInternals;
        await room.initialized;
        return room.listDeadLetterResults();
      });
      expect(deadLetters).toHaveLength(0);
    } finally {
      vi.setSystemTime(originalTime);
      host.close(1000, 'Test complete');
      guest.close(1000, 'Test complete');
    }
  });

  it('restores a terminal marker after eviction and completes social cleanup', async () => {
    mockSupabaseUsers();
    const created = await exports.default.fetch('https://friendly-clash.test/api/rooms', {
      method: 'POST',
      headers: bearerHeaders('host-token'),
    });
    const { roomCode } = (await created.json()) as { roomCode: string };
    const host = await connectPlayer(roomCode, 'host-token');
    const stub = testExports.LudoRoom.getByName(roomCode);
    await runInDurableObject(stub, (instance) => {
      const room = instance as unknown as TestRoomInternals;
      if (!room.snapshot) throw new Error('Expected a room snapshot.');
      room.commit({ ...room.snapshot, social: { ...room.snapshot.social!, lifecycle: 'terminal' } });
    });
    await evictDurableObject(stub);
    const restored = await runInDurableObject(stub, async (instance) => {
      const room = instance as unknown as TestRoomInternals;
      await room.initialized;
      return room.snapshot?.social;
    });
    expect(restored).toMatchObject({ lifecycle: 'cleaned', chatHistory: [] });
    host.close(1000, 'Test complete');
  });

  it('restores an abandoned marker after eviction and deletes the room state', async () => {
    mockSupabaseUsers();
    const created = await exports.default.fetch('https://friendly-clash.test/api/rooms', {
      method: 'POST',
      headers: bearerHeaders('host-token'),
    });
    const { roomCode } = (await created.json()) as { roomCode: string };
    const host = await connectPlayer(roomCode, 'host-token');
    const stub = testExports.LudoRoom.getByName(roomCode);
    await runInDurableObject(stub, (instance) => {
      const room = instance as unknown as TestRoomInternals;
      if (!room.snapshot) throw new Error('Expected a room snapshot.');
      room.commit({ ...room.snapshot, social: { ...room.snapshot.social!, lifecycle: 'abandoned' } });
    });
    await evictDurableObject(stub);
    const restored = await runInDurableObject(stub, async (instance) => {
      const room = instance as unknown as TestRoomInternals;
      await room.initialized;
      return room.snapshot;
    });
    expect(restored).toBeNull();
    const response = await exports.default.fetch(`https://friendly-clash.test/api/rooms/${roomCode}/connect`, {
      headers: { Upgrade: 'websocket', ...bearerHeaders('host-token') },
    });
    expect(response.status).toBe(404);
    host.close(1000, 'Test complete');
  });

  it('abandons a match when every player reconnect deadline expires', async () => {
    mockSupabaseUsers();
    const { roomCode, host, guest } = await createStartedRoom();
    const originalTime = Date.now();
    host.close(1000, 'Disconnected');
    guest.close(1000, 'Disconnected');
    await new Promise((resolve) => setTimeout(resolve, 50));
    const stub = testExports.LudoRoom.getByName(roomCode);
    try {
      vi.setSystemTime(originalTime + 120_001);
      expect(await runDurableObjectAlarm(stub)).toBe(true);
      const snapshot = await runInDurableObject(stub, async (instance) => {
        const room = instance as unknown as TestRoomInternals;
        await room.initialized;
        return room.snapshot;
      });
      expect(snapshot).toBeNull();
    } finally {
      vi.setSystemTime(originalTime);
    }
  });
  it('migrates a pre-Phase-9 active snapshot and records the result without inventing its start time', async () => {
    mockSupabaseUsers();
    const { roomCode, host, guest } = await createStartedRoom();
    const stub = testExports.LudoRoom.getByName(roomCode);

    await runInDurableObject(stub, (instance) => {
      const room = instance as unknown as TestRoomInternals;
      if (!room.snapshot) throw new Error('Expected a started match snapshot.');
      const legacySnapshot = {
        ...room.snapshot,
        matchId: undefined,
        startedAt: undefined,
        endedAt: undefined,
      } as unknown as RoomSnapshot;
      room.commit(legacySnapshot);
    });
    await evictDurableObject(stub);

    await runInDurableObject(stub, async (instance) => {
      const room = instance as unknown as TestRoomInternals;
      await room.initialized;
      const migrated = room.snapshot;
      expect(migrated?.matchId).toMatch(/^[0-9a-f-]{36}$/i);
      expect(migrated?.startedAt).toBeNull();
      if (!migrated) throw new Error('Expected the legacy room to be restored.');
      await room.abandonRoom(migrated);
    });

    expect(receivedResults).toHaveLength(1);
    const payload = JSON.parse(receivedResults[0]!.body) as {
      startedAt: string | null;
      status: string;
      resultSummary: { reason: string };
    };
    expect(payload.startedAt).toBeNull();
    expect(payload.status).toBe('abandoned');
    expect(payload.resultSummary.reason).toBe('all_players_expired');
    host.close(1000, 'Test complete');
    guest.close(1000, 'Test complete');
  });

  it('persists an abandoned match result and retries delivery after the room snapshot is deleted', async () => {
    mockSupabaseUsers();
    resultDeliveryStatuses.push(503, 200);
    const { roomCode, host, guest } = await createStartedRoom();
    const stub = testExports.LudoRoom.getByName(roomCode);
    const originalTime = Date.now();

    await runInDurableObject(stub, async (instance) => {
      const room = instance as unknown as TestRoomInternals;
      await room.initialized;
      if (!room.snapshot) throw new Error('Expected a started match snapshot.');
      await room.abandonRoom(room.snapshot);
      expect(room.snapshot).toBeNull();
    });

    expect(receivedResults).toHaveLength(1);
    const firstAttempt = receivedResults[0]!;
    const payload = JSON.parse(firstAttempt.body) as {
      matchId: string;
      status: string;
      resultSummary: { winnerId: string | null };
      players: { won: boolean; placement: number | null }[];
    };
    expect(payload.status).toBe('abandoned');
    expect(payload.resultSummary.winnerId).toBeNull();
    expect(payload.players.every((player) => !player.won && player.placement === null)).toBe(true);
    expect(
      await verifyResultRequest(
        'friendly-clash-test-results-hmac-secret-32-bytes-min',
        firstAttempt.timestamp,
        firstAttempt.requestId,
        firstAttempt.body,
        firstAttempt.signature,
      ),
    ).toBe(true);

    try {
      vi.setSystemTime(originalTime + 5_000);
      expect(await runDurableObjectAlarm(stub)).toBe(true);
      expect(receivedResults).toHaveLength(2);
      expect(receivedResults[1]?.requestId).toBe(payload.matchId);
      const pendingRows = await runInDurableObject(stub, async (instance) => {
        const room = instance as unknown as { ctx: DurableObjectState };
        return (
          room.ctx.storage.sql.exec<{ count: number }>('SELECT COUNT(*) AS count FROM result_outbox').toArray()[0]
            ?.count ?? -1
        );
      });
      expect(pendingRows).toBe(0);
    } finally {
      vi.setSystemTime(originalTime);
      host.close(1000, 'Test complete');
      guest.close(1000, 'Test complete');
    }
  });

  it('records a finished match from the room result snapshot exactly once', async () => {
    mockSupabaseUsers();
    const { roomCode, host, guest } = await createStartedRoom();
    const stub = testExports.LudoRoom.getByName(roomCode);
    await runInDurableObject(stub, async (instance) => {
      const room = instance as unknown as TestRoomInternals;
      await room.initialized;
      if (!room.snapshot?.gameState) throw new Error('Expected a started Ludo game.');
      const winnerId = room.snapshot.players[0]!.userId;
      const finishedState = {
        ...room.snapshot.gameState,
        phase: 'finished' as const,
        winnerId,
      };
      const finishedSnapshot = {
        ...room.snapshot,
        phase: 'finished' as const,
        endedAt: Date.now(),
        gameState: finishedState,
      };
      room.commit(finishedSnapshot);
      room.ensureMatchResult(finishedSnapshot, 'finished', 'game_won', finishedSnapshot.endedAt!);
      room.ensureMatchResult(finishedSnapshot, 'finished', 'game_won', finishedSnapshot.endedAt!);
      await room.flushPendingResults();
    });
    expect(receivedResults).toHaveLength(1);
    const payload = JSON.parse(receivedResults[0]!.body) as {
      status: string;
      resultSummary: { winnerId: string };
      players: { userId: string; won: boolean; placement: number | null }[];
    };
    expect(payload.status).toBe('finished');
    expect(payload.resultSummary.winnerId).toBe(payload.players.find((player) => player.won)?.userId);
    expect(payload.players.filter((player) => player.won)).toHaveLength(1);
    host.close(1000, 'Test complete');
    guest.close(1000, 'Test complete');
  });

  it('retries temporary network, HTTP 500, and HTTP 429 failures without losing match results', async () => {
    mockSupabaseUsers();
    resultDeliveryStatuses.push({ networkError: 'ECONNRESET' }, 500, { status: 429, retryAfter: '120' }, 200);
    const { roomCode, host, guest } = await createStartedRoom();
    const stub = testExports.LudoRoom.getByName(roomCode);
    const originalTime = Date.now();

    await runInDurableObject(stub, async (instance) => {
      const room = instance as unknown as TestRoomInternals;
      await room.initialized;
      if (!room.snapshot) throw new Error('Expected a started match snapshot.');
      await room.abandonRoom(room.snapshot);
    });
    expect(receivedResults).toHaveLength(1);

    try {
      // Attempt 2: HTTP 500 after initial network failure backoff
      vi.setSystemTime(originalTime + 5_000);
      expect(await runDurableObjectAlarm(stub)).toBe(true);
      expect(receivedResults).toHaveLength(2);

      // Attempt 3: HTTP 429 with Retry-After: 120
      vi.setSystemTime(originalTime + 15_000);
      expect(await runDurableObjectAlarm(stub)).toBe(true);
      expect(receivedResults).toHaveLength(3);

      // Before Retry-After elapses, next_attempt_at must be >= 120s in the future
      const nextAttemptAt = await runInDurableObject(stub, async (instance) => {
        const room = instance as unknown as { ctx: DurableObjectState };
        return (
          room.ctx.storage.sql
            .exec<{ next_attempt_at: number }>('SELECT next_attempt_at FROM result_outbox')
            .toArray()[0]?.next_attempt_at ?? 0
        );
      });
      expect(nextAttemptAt).toBeGreaterThanOrEqual(originalTime + 15_000 + 120_000);

      // Attempt 4: succeeds after Retry-After elapses with stable idempotency key
      vi.setSystemTime(nextAttemptAt + 1_000);
      expect(await runDurableObjectAlarm(stub)).toBe(true);
      expect(receivedResults).toHaveLength(4);
      expect(receivedResults[3]?.idempotencyKey).toBe(receivedResults[0]?.requestId);
      expect(receivedResults[3]?.requestId).toBe(receivedResults[0]?.requestId);
    } finally {
      vi.setSystemTime(originalTime);
      host.close(1000, 'Test complete');
      guest.close(1000, 'Test complete');
    }
  });

  it('preserves permanent HTTP 4xx failures in dead-letter storage across eviction and supports recovery', async () => {
    mockSupabaseUsers();
    resultDeliveryStatuses.push({ status: 401, body: 'Invalid signature' }, 200);
    const { roomCode, host, guest } = await createStartedRoom();
    const stub = testExports.LudoRoom.getByName(roomCode);

    await runInDurableObject(stub, async (instance) => {
      const room = instance as unknown as TestRoomInternals;
      await room.initialized;
      if (!room.snapshot) throw new Error('Expected a started match snapshot.');
      await room.abandonRoom(room.snapshot);
    });

    // Evict Durable Object to simulate server restart
    await evictDurableObject(stub);

    const deadLetters = await runInDurableObject(stub, async (instance) => {
      const room = instance as unknown as TestRoomInternals;
      return room.listDeadLetterResults();
    });
    expect(deadLetters).toHaveLength(1);
    expect(deadLetters[0]?.failureKind).toBe('permanent_http_error');
    expect(deadLetters[0]?.lastStatus).toBe(401);

    // Recover from dead-letter queue
    const requeued = await runInDurableObject(stub, async (instance) => {
      const room = instance as unknown as TestRoomInternals;
      return room.requeueDeadLetterResults(deadLetters[0]!.matchId);
    });
    expect(requeued).toBe(1);
    expect(receivedResults).toHaveLength(2);
    expect(receivedResults[1]?.requestId).toBe(deadLetters[0]?.matchId);

    const remainingDeadLetters = await runInDurableObject(stub, async (instance) => {
      const room = instance as unknown as TestRoomInternals;
      return room.listDeadLetterResults();
    });
    expect(remainingDeadLetters).toHaveLength(0);
    host.close(1000, 'Test complete');
    guest.close(1000, 'Test complete');
  });

  it('moves retry-exhausted results to dead-letter storage instead of deleting them', async () => {
    mockSupabaseUsers();
    for (let i = 0; i < 10; i += 1) resultDeliveryStatuses.push(503);
    const { roomCode, host, guest } = await createStartedRoom();
    const stub = testExports.LudoRoom.getByName(roomCode);
    const originalTime = Date.now();

    try {
      await runInDurableObject(stub, async (instance) => {
        const room = instance as unknown as TestRoomInternals;
        await room.initialized;
        if (!room.snapshot) throw new Error('Expected a started match snapshot.');
        await room.abandonRoom(room.snapshot);
      });

      let cursor = originalTime;
      for (let attempt = 2; attempt <= 10; attempt += 1) {
        cursor += 4_000_000;
        vi.setSystemTime(cursor);
        await runDurableObjectAlarm(stub);
      }

      const deadLetters = await runInDurableObject(stub, async (instance) => {
        const room = instance as unknown as TestRoomInternals;
        return room.listDeadLetterResults();
      });
      expect(deadLetters).toHaveLength(1);
      expect(deadLetters[0]?.failureKind).toBe('retry_exhausted');
      expect(deadLetters[0]?.attempts).toBe(10);
    } finally {
      vi.setSystemTime(originalTime);
      host.close(1000, 'Test complete');
      guest.close(1000, 'Test complete');
    }
  });

  it('notifies and closes players and spectators on finished-room expiry while preserving results', async () => {
    mockSupabaseUsers();
    resultDeliveryStatuses.push(503, 200);
    const { roomCode, host, guest } = await createStartedRoom();
    const spectatorResponse = await exports.default.fetch(
      `https://friendly-clash.test/api/rooms/${roomCode}/connect?spectator=1`,
      { headers: { Upgrade: 'websocket', ...bearerHeaders('spectator-token') } },
    );
    expect(spectatorResponse.status).toBe(101);
    const spectator = (spectatorResponse as Response & { webSocket?: WebSocket }).webSocket!;
    spectator.accept();
    await waitForMessage(spectator, 'authenticated');

    const stub = testExports.LudoRoom.getByName(roomCode);
    const originalTime = Date.now();

    await runInDurableObject(stub, async (instance) => {
      const room = instance as unknown as TestRoomInternals;
      await room.initialized;
      if (!room.snapshot?.gameState) throw new Error('Expected a started match.');
      const winnerId = room.snapshot.players[0]!.userId;
      const finishedSnapshot: RoomSnapshot = {
        ...room.snapshot,
        phase: 'finished',
        endedAt: originalTime,
        gameState: { ...room.snapshot.gameState, phase: 'finished', winnerId },
        social: { ...room.snapshot.social!, lifecycle: 'cleaned' },
      };
      room.commit(finishedSnapshot);
      room.ensureMatchResult(finishedSnapshot, 'finished', 'game_won', originalTime);
      await room.flushPendingResults();
    });

    const hostClosedMsg = waitForMessage(host, 'room_closed');
    const guestClosedMsg = waitForMessage(guest, 'room_closed');
    const spectatorClosedMsg = waitForMessage(spectator, 'room_closed');
    const hostCloseEvent = new Promise<CloseEvent>((resolve) =>
      host.addEventListener('close', resolve, { once: true }),
    );
    const guestCloseEvent = new Promise<CloseEvent>((resolve) =>
      guest.addEventListener('close', resolve, { once: true }),
    );
    const spectatorCloseEvent = new Promise<CloseEvent>((resolve) =>
      spectator.addEventListener('close', resolve, { once: true }),
    );

    try {
      vi.setSystemTime(originalTime + 600_001);
      expect(await runDurableObjectAlarm(stub)).toBe(true);

      const [hMsg, gMsg, sMsg] = await Promise.all([hostClosedMsg, guestClosedMsg, spectatorClosedMsg]);
      expect((hMsg.payload as { reason: string }).reason).toBe('finished_expired');
      expect((gMsg.payload as { reason: string }).reason).toBe('finished_expired');
      expect((sMsg.payload as { reason: string }).reason).toBe('finished_expired');

      await Promise.all([hostCloseEvent, guestCloseEvent, spectatorCloseEvent]);

      // Repeated cleanup must be idempotent and never corrupt outbox or throw.
      await runInDurableObject(stub, async (instance) => {
        const room = instance as unknown as TestRoomInternals & { ctx: DurableObjectState };
        await room.cleanupFinishedRoom();
        expect(room.snapshot).toBeNull();
        const outboxCount =
          room.ctx.storage.sql.exec<{ count: number }>('SELECT COUNT(*) AS count FROM result_outbox').toArray()[0]
            ?.count ?? 0;
        expect(outboxCount).toBe(0); // Flushed on alarm with 200
      });

      // Reconnecting after expiration is rejected with 404.
      const afterExpiry = await exports.default.fetch(`https://friendly-clash.test/api/rooms/${roomCode}/connect`, {
        headers: { Upgrade: 'websocket', ...bearerHeaders('host-token') },
      });
      expect(afterExpiry.status).toBe(404);
    } finally {
      vi.setSystemTime(originalTime);
    }
  });
  it('exposes HMAC-authenticated operator routes with key separation, replay protection, and body limits', async () => {
    mockSupabaseUsers();
    resultDeliveryStatuses.push({ status: 401, body: 'Invalid signature' }, 200);
    const { roomCode, host, guest } = await createStartedRoom();
    const stub = testExports.LudoRoom.getByName(roomCode);
    const resultsSecret = 'friendly-clash-test-results-hmac-secret-32-bytes-min';
    const adminSecret = 'friendly-clash-test-room-admin-hmac-secret-32-bytes-min';

    await runInDurableObject(stub, async (instance) => {
      const room = instance as unknown as TestRoomInternals;
      await room.initialized;
      if (!room.snapshot) throw new Error('Expected a started match snapshot.');
      await room.abandonRoom(room.snapshot);
    });
    await evictDurableObject(stub);

    const listPath = `/api/rooms/${roomCode}/dead-letter-results`;
    const requeuePath = `/api/rooms/${roomCode}/dead-letter-results/requeue`;

    // Unauthenticated requests are rejected with 401 before reading body.
    const unauthList = await exports.default.fetch(`https://friendly-clash.test${listPath}`);
    expect(unauthList.status).toBe(401);
    const unauthRequeue = await exports.default.fetch(`https://friendly-clash.test${requeuePath}`, {
      method: 'POST',
      body: 'x'.repeat(2_048),
    });
    expect(unauthRequeue.status).toBe(401);

    // Key separation: RESULTS_HMAC_SECRET must NOT authorize operator routes.
    const wrongKeyTs = String(Math.floor(Date.now() / 1000));
    const wrongKeyGetSig = await signAdminRequest(resultsSecret, wrongKeyTs, 'req-wrong-get', 'GET', listPath, '');
    const wrongKeyGetResp = await exports.default.fetch(`https://friendly-clash.test${listPath}`, {
      headers: {
        'x-fc-timestamp': wrongKeyTs,
        'x-fc-request-id': 'req-wrong-get',
        'x-fc-signature': wrongKeyGetSig,
      },
    });
    expect(wrongKeyGetResp.status).toBe(401);

    const wrongKeyPostSig = await signAdminRequest(
      resultsSecret,
      wrongKeyTs,
      'req-wrong-post',
      'POST',
      requeuePath,
      '',
    );
    const wrongKeyPostResp = await exports.default.fetch(`https://friendly-clash.test${requeuePath}`, {
      method: 'POST',
      headers: {
        'x-fc-timestamp': wrongKeyTs,
        'x-fc-request-id': 'req-wrong-post',
        'x-fc-signature': wrongKeyPostSig,
      },
    });
    expect(wrongKeyPostResp.status).toBe(401);

    // Expired timestamp is rejected with 401.
    const expiredTs = String(Math.floor(Date.now() / 1000) - 600);
    const expiredSig = await signAdminRequest(adminSecret, expiredTs, 'req-expired', 'GET', listPath, '');
    const expiredResp = await exports.default.fetch(`https://friendly-clash.test${listPath}`, {
      headers: {
        'x-fc-timestamp': expiredTs,
        'x-fc-request-id': 'req-expired',
        'x-fc-signature': expiredSig,
      },
    });
    expect(expiredResp.status).toBe(401);

    // Signed GET with ROOM_ADMIN_HMAC_SECRET lists the dead-lettered match result.
    const listTs = String(Math.floor(Date.now() / 1000));
    const listSig = await signAdminRequest(adminSecret, listTs, 'req-list-1', 'GET', listPath, '');
    const listResp = await exports.default.fetch(`https://friendly-clash.test${listPath}`, {
      headers: {
        'x-fc-timestamp': listTs,
        'x-fc-request-id': 'req-list-1',
        'x-fc-signature': listSig,
      },
    });
    expect(listResp.status).toBe(200);
    const listBody = (await listResp.json()) as {
      roomCode: string;
      records: { matchId: string; failureKind: string; lastStatus: number | null }[];
    };
    expect(listBody.roomCode).toBe(roomCode);
    expect(listBody.records).toHaveLength(1);
    expect(listBody.records[0]?.failureKind).toBe('permanent_http_error');
    expect(listBody.records[0]?.lastStatus).toBe(401);

    // Replaying the exact same signed GET within the 5-minute window is rejected with 401.
    const replayedGetResp = await exports.default.fetch(`https://friendly-clash.test${listPath}`, {
      headers: {
        'x-fc-timestamp': listTs,
        'x-fc-request-id': 'req-list-1',
        'x-fc-signature': listSig,
      },
    });
    expect(replayedGetResp.status).toBe(401);

    // Replaying a GET signature against POST requeue fails with 401.
    const replayResp = await exports.default.fetch(`https://friendly-clash.test${requeuePath}`, {
      method: 'POST',
      headers: {
        'x-fc-timestamp': listTs,
        'x-fc-request-id': 'req-list-1',
        'x-fc-signature': listSig,
      },
    });
    expect(replayResp.status).toBe(401);

    // Oversized POST body (> 1,024 bytes) is rejected with 413 even with valid headers.
    const oversizedBody = JSON.stringify({ matchId: listBody.records[0]!.matchId, padding: 'a'.repeat(1_200) });
    const oversizedTs = String(Math.floor(Date.now() / 1000));
    const oversizedSig = await signAdminRequest(
      adminSecret,
      oversizedTs,
      'req-oversized',
      'POST',
      requeuePath,
      oversizedBody,
    );
    const oversizedResp = await exports.default.fetch(`https://friendly-clash.test${requeuePath}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-fc-timestamp': oversizedTs,
        'x-fc-request-id': 'req-oversized',
        'x-fc-signature': oversizedSig,
      },
      body: oversizedBody,
    });
    expect(oversizedResp.status).toBe(413);

    // Invalid matchId UUID is rejected with 400.
    const badBody = JSON.stringify({ matchId: 'not-a-uuid' });
    const badTs = String(Math.floor(Date.now() / 1000));
    const badSig = await signAdminRequest(adminSecret, badTs, 'req-bad-id', 'POST', requeuePath, badBody);
    const badResp = await exports.default.fetch(`https://friendly-clash.test${requeuePath}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-fc-timestamp': badTs,
        'x-fc-request-id': 'req-bad-id',
        'x-fc-signature': badSig,
      },
      body: badBody,
    });
    expect(badResp.status).toBe(400);

    // Valid signed POST requeues and flushes the dead-lettered result.
    const requeueBody = JSON.stringify({ matchId: listBody.records[0]!.matchId });
    const requeueTs = String(Math.floor(Date.now() / 1000));
    const requeueSig = await signAdminRequest(
      adminSecret,
      requeueTs,
      'req-requeue-1',
      'POST',
      requeuePath,
      requeueBody,
    );
    const requeueResp = await exports.default.fetch(`https://friendly-clash.test${requeuePath}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-fc-timestamp': requeueTs,
        'x-fc-request-id': 'req-requeue-1',
        'x-fc-signature': requeueSig,
      },
      body: requeueBody,
    });
    expect(requeueResp.status).toBe(200);
    await expect(requeueResp.json()).resolves.toEqual({ roomCode, requeued: 1 });
    expect(receivedResults).toHaveLength(2);
    expect(receivedResults[1]?.requestId).toBe(listBody.records[0]?.matchId);

    // Replaying the exact same signed POST within the 5-minute window is rejected with 401.
    const replayedPostResp = await exports.default.fetch(`https://friendly-clash.test${requeuePath}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-fc-timestamp': requeueTs,
        'x-fc-request-id': 'req-requeue-1',
        'x-fc-signature': requeueSig,
      },
      body: requeueBody,
    });
    expect(replayedPostResp.status).toBe(401);

    // Follow-up signed GET confirms dead-letter queue is now empty.
    const verifyTs = String(Math.floor(Date.now() / 1000));
    const verifySig = await signAdminRequest(adminSecret, verifyTs, 'req-list-2', 'GET', listPath, '');
    const verifyResp = await exports.default.fetch(`https://friendly-clash.test${listPath}`, {
      headers: {
        'x-fc-timestamp': verifyTs,
        'x-fc-request-id': 'req-list-2',
        'x-fc-signature': verifySig,
      },
    });
    expect(verifyResp.status).toBe(200);
    await expect(verifyResp.json()).resolves.toEqual({ roomCode, records: [] });

    host.close(1000, 'Test complete');
    guest.close(1000, 'Test complete');
  });

  it('creates rooms with Quick Clash and allowSpectators options, rejects spectators when disabled, and kicks active spectators when host disables them', async () => {
    mockSupabaseUsers();
    const invalidRes = await exports.default.fetch('https://friendly-clash.test/api/rooms', {
      method: 'POST',
      headers: { ...bearerHeaders('host-token'), 'Content-Type': 'application/json' },
      body: JSON.stringify({ ruleset: 'blitz' }),
    });
    expect(invalidRes.status).toBe(400);

    const createRes = await exports.default.fetch('https://friendly-clash.test/api/rooms', {
      method: 'POST',
      headers: { ...bearerHeaders('host-token'), 'Content-Type': 'application/json' },
      body: JSON.stringify({ maxPlayers: 2, turnTimerSeconds: 30, ruleset: 'quick_clash', allowSpectators: false }),
    });
    expect(createRes.status).toBe(200);
    const { roomCode } = (await createRes.json()) as { roomCode: string };

    const hostResp = await exports.default.fetch(`https://friendly-clash.test/api/rooms/${roomCode}/connect`, {
      headers: { Upgrade: 'websocket', ...bearerHeaders('host-token') },
    });
    expect(hostResp.status).toBe(101);
    const host = (hostResp as Response & { webSocket?: WebSocket }).webSocket!;
    const hostLobbyPromise = waitForMessage(host, 'lobby_state');
    host.accept();
    const hostLobby = (await hostLobbyPromise).payload as {
      ruleset: string;
      allowSpectators: boolean;
      maxPlayers: number;
      turnTimerSeconds: number;
    };
    expect(hostLobby.ruleset).toBe('quick_clash');
    expect(hostLobby.allowSpectators).toBe(false);
    expect(hostLobby.maxPlayers).toBe(2);
    expect(hostLobby.turnTimerSeconds).toBe(30);

    // Spectator is rejected with SPECTATORS_DISABLED (4403) while allowSpectators is false.
    const rejectedResp = await exports.default.fetch(
      `https://friendly-clash.test/api/rooms/${roomCode}/connect?spectator=1`,
      { headers: { Upgrade: 'websocket', ...bearerHeaders('guest-token') } },
    );
    expect(rejectedResp.status).toBe(101);
    const rejectedSpec = (rejectedResp as Response & { webSocket?: WebSocket }).webSocket!;
    const specErrPromise = waitForMessage(rejectedSpec, 'room_error');
    const rejectedClosed = new Promise<CloseEvent>((resolve) => {
      rejectedSpec.addEventListener('close', (event) => resolve(event), { once: true });
    });
    rejectedSpec.accept();
    const specErr = (await specErrPromise).payload as { code: string };
    expect(specErr.code).toBe('SPECTATORS_DISABLED');
    const rejectedCloseEvent = await rejectedClosed;
    expect(rejectedCloseEvent.code).toBe(4403);

    // Host enables spectators, spectator connects, then host disables spectators and spectator is disconnected.
    const enabledLobbyPromise = waitForMessage(host, 'lobby_state');
    host.send(
      JSON.stringify({
        type: 'set_options',
        maxPlayers: 2,
        turnTimerSeconds: 30,
        ruleset: 'quick_clash',
        allowSpectators: true,
      }),
    );
    const enabledLobby = (await enabledLobbyPromise).payload as { allowSpectators: boolean };
    expect(enabledLobby.allowSpectators).toBe(true);

    const allowedResp = await exports.default.fetch(
      `https://friendly-clash.test/api/rooms/${roomCode}/connect?spectator=1`,
      { headers: { Upgrade: 'websocket', ...bearerHeaders('guest-token') } },
    );
    expect(allowedResp.status).toBe(101);
    const allowedSpec = (allowedResp as Response & { webSocket?: WebSocket }).webSocket!;
    const authPromise = waitForMessage(allowedSpec, 'authenticated');
    allowedSpec.accept();
    const authMsg = await authPromise;
    expect(authMsg.role).toBe('spectator');

    const kickErrPromise = waitForMessage(allowedSpec, 'room_error');
    const kickClosed = new Promise<CloseEvent>((resolve) => {
      allowedSpec.addEventListener('close', (event) => resolve(event), { once: true });
    });
    host.send(
      JSON.stringify({
        type: 'set_options',
        maxPlayers: 2,
        turnTimerSeconds: 30,
        ruleset: 'quick_clash',
        allowSpectators: false,
      }),
    );
    const kickErr = (await kickErrPromise).payload as { code: string };
    expect(kickErr.code).toBe('SPECTATORS_DISABLED');
    const kickCloseEvent = await kickClosed;
    expect(kickCloseEvent.code).toBe(4403);

    host.close(1000, 'Test complete');
  });

  it('supports Truth or Dare rooms end-to-end with intensity validation, completion, custom prompts, and DO reconnect persistence', async () => {
    mockSupabaseUsers();

    // Rejects invalid intensity ('deep' is Conversation Cards only)
    const badRes = await exports.default.fetch('https://friendly-clash.test/api/rooms', {
      method: 'POST',
      headers: { ...bearerHeaders('host-token'), 'Content-Type': 'application/json' },
      body: JSON.stringify({ gameId: 'truth_or_dare', intensity: 'deep' }),
    });
    expect(badRes.status).toBe(400);

    const createRes = await exports.default.fetch('https://friendly-clash.test/api/rooms', {
      method: 'POST',
      headers: { ...bearerHeaders('host-token'), 'Content-Type': 'application/json' },
      body: JSON.stringify({ gameId: 'truth_or_dare', maxPlayers: 6, intensity: 'spicy' }),
    });
    expect(createRes.status).toBe(200);
    const { roomCode } = (await createRes.json()) as { roomCode: string };

    const hostResp = await exports.default.fetch(`https://friendly-clash.test/api/rooms/${roomCode}/connect`, {
      headers: { Upgrade: 'websocket', ...bearerHeaders('host-token') },
    });
    const host = (hostResp as Response & { webSocket?: WebSocket }).webSocket!;
    const hostLobbyP = waitForMessage(host, 'lobby_state');
    host.accept();
    const hostLobby = (await hostLobbyP).payload as {
      gameId: string;
      maxPlayers: number;
      intensity: string;
      turnTimerSeconds: number;
    };
    expect(hostLobby.gameId).toBe('truth_or_dare');
    expect(hostLobby.maxPlayers).toBe(6);
    expect(hostLobby.intensity).toBe('spicy');
    expect(hostLobby.turnTimerSeconds).toBe(0);

    const guestResp = await exports.default.fetch(`https://friendly-clash.test/api/rooms/${roomCode}/connect`, {
      headers: { Upgrade: 'websocket', ...bearerHeaders('guest-token') },
    });
    const guest = (guestResp as Response & { webSocket?: WebSocket }).webSocket!;
    const guestLobbyP = waitForMessage(guest, 'lobby_state');
    guest.accept();
    await guestLobbyP;

    const hostReadyP = waitForMessage(host, 'lobby_state');
    host.send(JSON.stringify({ type: 'ready', ready: true }));
    await hostReadyP;
    const guestReadyP = waitForMessage(host, 'lobby_state');
    guest.send(JSON.stringify({ type: 'ready', ready: true }));
    await guestReadyP;

    const startedHostP = waitForMessage(host, 'game_state');
    const startedGuestP = waitForMessage(guest, 'game_state');
    host.send(JSON.stringify({ type: 'start' }));
    const hostGame = (await startedHostP).payload as {
      gameId: string;
      phase: string;
      currentPlayerId: string;
      intensity: string;
    };
    await startedGuestP;
    expect(hostGame.gameId).toBe('truth_or_dare');
    expect(hostGame.phase).toBe('choosing_type');
    expect(hostGame.intensity).toBe('spicy');

    // Non-host custom prompt is rejected with NOT_ALLOWED
    const errP = waitForMessage(guest, 'room_error');
    guest.send(
      JSON.stringify({
        type: 'game_action',
        action: {
          type: 'add_custom_prompt',
          promptType: 'truth',
          intensity: 'spicy',
          text: 'What is the boldest karaoke song you would sing right now?',
        },
      }),
    );
    const errPayload = (await errP).payload as { code: string };
    expect(errPayload.code).toBe('NOT_ALLOWED');

    // Host adds custom prompt and chooses truth
    const addedHostP = waitForMessage(host, 'game_state');
    const addedGuestP = waitForMessage(guest, 'game_state');
    host.send(
      JSON.stringify({
        type: 'game_action',
        action: {
          type: 'add_custom_prompt',
          promptType: 'truth',
          intensity: 'spicy',
          text: 'What is the boldest karaoke song you would sing right now?',
        },
      }),
    );
    await Promise.all([addedHostP, addedGuestP]);

    const chosenHostP = waitForMessage(host, 'game_state');
    const chosenGuestP = waitForMessage(guest, 'game_state');
    host.send(JSON.stringify({ type: 'game_action', action: { type: 'choose_prompt_type', choice: 'truth' } }));
    const [chosenHostMsg] = await Promise.all([chosenHostP, chosenGuestP]);
    const chosenView = chosenHostMsg.payload as {
      phase: string;
      currentPrompt: { id: string; prompt: string; isCustom?: boolean };
    };
    expect(chosenView.phase).toBe('responding');
    expect(chosenView.currentPrompt.isCustom).toBe(true);

    // Host submits text answer
    const answeredGuestP = waitForMessage(guest, 'game_state');
    host.send(
      JSON.stringify({
        type: 'game_action',
        action: {
          type: 'submit_answer',
          text: 'Bohemian Rhapsody with full air guitar!',
          expectedPromptId: chosenView.currentPrompt.id,
        },
      }),
    );
    const answeredView = (await answeredGuestP).payload as {
      responseSubmitted: boolean;
      currentAnswer: { text: string | null; hidden: boolean };
    };
    expect(answeredView.responseSubmitted).toBe(true);
    expect(answeredView.currentAnswer.text).toBe('Bohemian Rhapsody with full air guitar!');

    // Guest disconnects and reconnects -> persisted state is restored
    guest.close(1000, 'Reconnect test');
    const reconnectResp = await exports.default.fetch(`https://friendly-clash.test/api/rooms/${roomCode}/connect`, {
      headers: { Upgrade: 'websocket', ...bearerHeaders('guest-token') },
    });
    const guest2 = (reconnectResp as Response & { webSocket?: WebSocket }).webSocket!;
    const restoredP = waitForMessage(guest2, 'game_state');
    guest2.accept();
    const restored = (await restoredP).payload as {
      phase: string;
      currentPrompt: { id: string };
      responseSubmitted: boolean;
    };
    expect(restored.phase).toBe('responding');
    expect(restored.currentPrompt.id).toBe(chosenView.currentPrompt.id);
    expect(restored.responseSubmitted).toBe(true);

    // Guest confirms completion -> turn advances to guest
    const nextTurnP = waitForMessage(host, 'game_state');
    guest2.send(
      JSON.stringify({
        type: 'game_action',
        action: { type: 'confirm_completion', expectedPromptId: chosenView.currentPrompt.id },
      }),
    );
    const nextTurn = (await nextTurnP).payload as {
      phase: string;
      turnsCompleted: number;
      currentPlayerId: string;
    };
    expect(nextTurn.phase).toBe('choosing_type');
    expect(nextTurn.turnsCompleted).toBe(1);
    expect(nextTurn.currentPlayerId).not.toBe(hostGame.currentPlayerId);

    // Host ends session -> no competitive match result emitted
    const endedP = waitForMessage(host, 'game_state');
    host.send(JSON.stringify({ type: 'game_action', action: { type: 'end_session' } }));
    const ended = (await endedP).payload as { phase: string };
    expect(ended.phase).toBe('finished');
    expect(receivedResults).toHaveLength(0);

    host.close(1000, 'Test complete');
    guest2.close(1000, 'Test complete');
  });
});
