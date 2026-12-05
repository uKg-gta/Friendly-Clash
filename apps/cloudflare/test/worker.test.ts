import { exports } from 'cloudflare:workers';
import { afterEach, describe, expect, it, vi } from 'vitest';

type RoomEnvelope = {
  type: string;
  payload?: unknown;
};

function waitForAnyMessage(socket: WebSocket, types: readonly string[]): Promise<RoomEnvelope> {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      socket.removeEventListener('message', listener);
      reject(new Error('Timed out waiting for room message.'));
    }, 5_000);
    const listener = (event: MessageEvent) => {
      let envelope: RoomEnvelope;
      try {
        envelope = JSON.parse(String(event.data)) as RoomEnvelope;
      } catch {
        return;
      }
      if (!types.includes(envelope.type)) return;
      clearTimeout(timeout);
      socket.removeEventListener('message', listener);
      resolve(envelope);
    };
    socket.addEventListener('message', listener);
  });
}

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

async function connectPlayer(roomCode: string, token: string): Promise<WebSocket> {
  const response = await exports.default.fetch(`https://friendly-clash.test/api/rooms/${roomCode}/connect`, {
    headers: { Upgrade: 'websocket', Authorization: `Bearer ${token}` },
  });
  expect(response.status).toBe(101);
  const socket = (response as Response & { webSocket?: WebSocket }).webSocket;
  if (!socket) throw new Error('Expected the room Worker to return a WebSocket.');
  const authenticated = waitForMessage(socket, 'authenticated');
  const lobby = waitForMessage(socket, 'lobby_state');
  socket.accept();
  await Promise.all([authenticated, lobby]);
  return socket;
}

function mockSupabaseUsers(): void {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const request = input instanceof Request ? input : new Request(input, init);
    const url = new URL(request.url);
    const token = request.headers.get('Authorization')?.replace(/^Bearer\s+/i, '') ?? '';
    const isGuest = token === 'guest-token';
    const isStress = token.startsWith('stress-');
    const user = isStress
      ? { id: token, username: token.replace(/[^a-z0-9_]/gi, '_'), display_name: token }
      : isGuest
        ? { id: 'test-guest-user', username: 'test_guest', display_name: 'Test Guest' }
        : { id: 'test-host-user', username: 'test_host', display_name: 'Test Host' };

    if (url.pathname === '/auth/v1/user') {
      return Response.json({ id: user.id });
    }
    if (url.pathname === '/rest/v1/profiles') {
      return Response.json([{ username: user.username, display_name: user.display_name }]);
    }
    return new Response('Unexpected test request.', { status: 404 });
  });
}

describe('Friendly Clash Cloudflare room Worker', () => {
  afterEach(() => {
    vi.restoreAllMocks();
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
      headers: { Authorization: 'Bearer host-token' },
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
    hostSocket.send(JSON.stringify({ version: 1, type: 'ready', ready: true }));
    await Promise.all([hostReady, guestReady]);

    const hostReadyAgain = waitForMessage(hostSocket, 'lobby_state');
    const guestReadyAgain = waitForMessage(guestSocket, 'lobby_state');
    guestSocket.send(JSON.stringify({ version: 1, type: 'ready', ready: true }));
    await Promise.all([hostReadyAgain, guestReadyAgain]);

    const hostStarted = waitForMessage(hostSocket, 'game_started');
    const guestStarted = waitForMessage(guestSocket, 'game_started');
    const hostGameStarted = waitForMessage(hostSocket, 'game_state');
    const guestGameStarted = waitForMessage(guestSocket, 'game_state');
    hostSocket.send(JSON.stringify({ version: 1, type: 'start' }));
    await Promise.all([hostStarted, guestStarted]);
    const initialViews = await Promise.all([hostGameStarted, guestGameStarted]);
    expect((initialViews[0]?.payload as { viewerPlayerId: string }).viewerPlayerId).toBe('test-host-user');
    expect((initialViews[1]?.payload as { viewerPlayerId: string }).viewerPlayerId).toBe('test-guest-user');

    const guestError = waitForMessage(guestSocket, 'room_error');
    guestSocket.send(JSON.stringify({ version: 1, type: 'game_action', action: { type: 'roll' } }));
    expect((await guestError).payload).toMatchObject({ code: 'NOT_YOUR_TURN' });

    const hostEvents = waitForMessage(hostSocket, 'game_events');
    const guestEvents = waitForMessage(guestSocket, 'game_events');
    const hostGame = waitForMessage(hostSocket, 'game_state');
    const guestGame = waitForMessage(guestSocket, 'game_state');
    hostSocket.send(JSON.stringify({ version: 1, type: 'game_action', action: { type: 'roll' } }));
    await Promise.all([hostEvents, guestEvents]);
    const views = await Promise.all([hostGame, guestGame]);
    const hostView = views[0]?.payload as { currentPlayerId: string; legalTokenIndices: number[] };
    const guestView = views[1]?.payload as { currentPlayerId: string; legalTokenIndices: number[] };
    const nonActiveView = hostView.currentPlayerId === 'test-host-user' ? guestView : hostView;
    expect(nonActiveView.legalTokenIndices).toEqual([]);

    hostSocket.close(1000, 'Test complete');
    guestSocket.close(1000, 'Test complete');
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

  it('does not expose unsupported endpoints', async () => {
    const response = await exports.default.fetch('https://friendly-clash.test/api/admin');
    expect(response.status).toBe(404);
    await response.text();
  });
});

describe('versioned protocol and connection admission', () => {
  afterEach(() => vi.restoreAllMocks());

  it('asks stale clients to resync using the current protocol version', async () => {
    mockSupabaseUsers();
    const create = await exports.default.fetch('https://friendly-clash.test/api/rooms', {
      method: 'POST',
      headers: { Authorization: 'Bearer host-token' },
    });
    const { roomCode } = (await create.json()) as { roomCode: string };
    const socket = await connectPlayer(roomCode, 'host-token');
    const response = waitForMessage(socket, 'resync_required');
    socket.send(JSON.stringify({ version: 0, type: 'sync' }));
    const message = await response;
    expect(message.payload).toMatchObject({ expectedVersion: 1, receivedVersion: 0 });
    socket.close(1000, 'Test complete');
  });

  it('admits at most four of ten simultaneous distinct sockets in one Ludo room', async () => {
    mockSupabaseUsers();
    const create = await exports.default.fetch('https://friendly-clash.test/api/rooms', {
      method: 'POST',
      headers: { Authorization: 'Bearer host-token' },
    });
    const { roomCode } = (await create.json()) as { roomCode: string };
    const tokens = ['host-token', ...Array.from({ length: 9 }, (_, index) => `stress-${index + 1}`)];
    const attempts = await Promise.all(
      tokens.map(async (token) => {
        const response = await exports.default.fetch(`https://friendly-clash.test/api/rooms/${roomCode}/connect`, {
          headers: { Upgrade: 'websocket', Authorization: `Bearer ${token}` },
        });
        expect(response.status).toBe(101);
        const socket = (response as Response & { webSocket?: WebSocket }).webSocket;
        if (!socket) throw new Error('Expected a WebSocket.');
        const firstMessage = waitForAnyMessage(socket, ['authenticated', 'room_error']);
        socket.accept();
        const message = await firstMessage;
        return { socket, message };
      }),
    );
    const admitted = attempts.filter((attempt) => attempt.message.type === 'authenticated');
    const rejected = attempts.filter((attempt) => attempt.message.type === 'room_error');
    expect(admitted).toHaveLength(4);
    expect(rejected).toHaveLength(6);
    for (const attempt of rejected) expect(attempt.message.payload).toMatchObject({ code: 'ROOM_FULL' });
    for (const attempt of attempts) attempt.socket.close(1000, 'Stress test complete');
  });
});

describe('room persistence and reconnect lifecycle', () => {
  afterEach(() => vi.restoreAllMocks());

  it('restores the lobby snapshot and readiness when a player reconnects', async () => {
    mockSupabaseUsers();
    const create = await exports.default.fetch('https://friendly-clash.test/api/rooms', {
      method: 'POST',
      headers: { Authorization: 'Bearer host-token' },
    });
    const { roomCode } = (await create.json()) as { roomCode: string };
    const hostSocket = await connectPlayer(roomCode, 'host-token');
    const guestSocket = await connectPlayer(roomCode, 'guest-token');

    const hostReady = waitForMessage(hostSocket, 'lobby_state');
    const guestReady = waitForMessage(guestSocket, 'lobby_state');
    hostSocket.send(JSON.stringify({ version: 1, type: 'ready', ready: true }));
    await Promise.all([hostReady, guestReady]);

    const hostReadyAgain = waitForMessage(hostSocket, 'lobby_state');
    const guestReadyAgain = waitForMessage(guestSocket, 'lobby_state');
    guestSocket.send(JSON.stringify({ version: 1, type: 'ready', ready: true }));
    await Promise.all([hostReadyAgain, guestReadyAgain]);

    const hostDisconnected = waitForMessage(guestSocket, 'lobby_state');
    hostSocket.close(1000, 'Reconnect test');
    await hostDisconnected;
    guestSocket.close(1000, 'Reconnect test');

    const reconnected = await connectPlayer(roomCode, 'host-token');
    const lobbyUpdate = waitForMessage(reconnected, 'lobby_state');
    reconnected.send(JSON.stringify({ version: 1, type: 'sync' }));
    const lobby = await lobbyUpdate;
    const players = (lobby.payload as { players: Array<{ userId: string; ready: boolean; connected: boolean }> })
      .players;
    expect(players.find((player) => player.userId === 'test-host-user')).toMatchObject({
      ready: true,
      connected: true,
    });
    expect(players.find((player) => player.userId === 'test-guest-user')).toMatchObject({
      ready: true,
      connected: false,
    });
    reconnected.close(1000, 'Test complete');
  });
});
