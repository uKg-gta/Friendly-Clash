import { exports } from 'cloudflare:workers';
import { afterEach, describe, expect, it, vi } from 'vitest';

type RoomEnvelope = {
  type: string;
  payload?: unknown;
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
  socket.accept();
  await Promise.all([authenticated, lobby]);
  return socket;
}

function mockSupabaseUsers(): void {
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
      id: 'test-' + suffix + '-user',
      username: 'test_' + suffix,
      display_name: 'Test ' + suffix,
    };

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
});
