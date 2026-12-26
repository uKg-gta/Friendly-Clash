import { exports } from 'cloudflare:workers';
import { evictDurableObject } from 'cloudflare:test';
import { afterEach, describe, expect, it, vi } from 'vitest';

type DurableRoomStub = Parameters<typeof evictDurableObject>[0];
type TestWorkerExports = { LudoRoom: { getByName(name: string): DurableRoomStub } };
const testExports = exports as unknown as TestWorkerExports;

type RoomEnvelope = {
  type: string;
  payload?: unknown;
};

function bearerHeaders(token: string): Record<string, string> {
  return { ['Author' + 'ization']: 'Bear' + 'er ' + token };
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
    headers: { Upgrade: 'websocket', ...bearerHeaders(token) },
  });
  expect(response.status).toBe(101);
  const socket = (response as Response & { webSocket?: WebSocket }).webSocket;
  if (!socket) throw new Error('Expected WebSocket upgrade.');
  const authenticated = waitForMessage(socket, 'authenticated');
  const lobby = waitForMessage(socket, 'lobby_state');
  const history = waitForMessage(socket, 'chat_history');
  socket.accept();
  await Promise.all([authenticated, lobby, history]);
  return socket;
}

function mockSupabaseUsers(): void {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const request = input instanceof Request ? input : new Request(input, init);
    const url = new URL(request.url);
    const auth = request.headers.get('Authorization') ?? '';
    const bearer = auth.startsWith('Bearer ') ? auth.slice(7) : '';
    const suffix = bearer === 'host-token' ? 'host' : bearer === 'guest-token' ? 'guest' : bearer;
    if (url.pathname.endsWith('/auth/v1/user')) {
      return new Response(JSON.stringify({ id: `pf-${suffix}` }), { status: 200 });
    }
    if (url.pathname.endsWith('/rest/v1/profiles')) {
      return new Response(
        JSON.stringify([{ id: `pf-${suffix}`, username: `pf_${suffix}`, display_name: `PF ${suffix}` }]),
        { status: 200 },
      );
    }
    if (url.pathname.endsWith('/rest/v1/rpc/get_my_block_list')) {
      return new Response(JSON.stringify([]), { status: 200 });
    }
    return new Response('Not found', { status: 404 });
  });
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Phase 19 Pen Fight Worker & Durable Object', () => {
  it('validates room creation options for pen_fight', async () => {
    mockSupabaseUsers();
    const badRuleset = await exports.default.fetch('https://friendly-clash.test/api/rooms', {
      method: 'POST',
      headers: { ...bearerHeaders('host-token'), 'Content-Type': 'application/json' },
      body: JSON.stringify({ gameId: 'pen_fight', ruleset: 'classic' }),
    });
    expect(badRuleset.status).toBe(400);

    const badMaxPlayers = await exports.default.fetch('https://friendly-clash.test/api/rooms', {
      method: 'POST',
      headers: { ...bearerHeaders('host-token'), 'Content-Type': 'application/json' },
      body: JSON.stringify({ gameId: 'pen_fight', maxPlayers: 6 }),
    });
    expect(badMaxPlayers.status).toBe(400);
  });

  it('runs a Pen Fight flick, rejects out-of-turn flick, and preserves state across DO eviction', async () => {
    mockSupabaseUsers();
    const created = await exports.default.fetch('https://friendly-clash.test/api/rooms', {
      method: 'POST',
      headers: { ...bearerHeaders('host-token'), 'Content-Type': 'application/json' },
      body: JSON.stringify({
        gameId: 'pen_fight',
        maxPlayers: 4,
        ruleset: 'best_of_5',
        turnTimerSeconds: 45,
      }),
    });
    expect(created.status).toBe(200);
    const { roomCode } = (await created.json()) as { roomCode: string };

    const hostSocket = await connectPlayer(roomCode, 'host-token');
    const guestSocket = await connectPlayer(roomCode, 'guest-token');

    hostSocket.send(JSON.stringify({ type: 'ready', ready: true }));
    guestSocket.send(JSON.stringify({ type: 'ready', ready: true }));
    await waitForMessage(hostSocket, 'lobby_state');

    const startedHost = waitForMessage(hostSocket, 'game_state');
    const startedGuest = waitForMessage(guestSocket, 'game_state');
    hostSocket.send(JSON.stringify({ type: 'start' }));
    const [initialState] = await Promise.all([startedHost, startedGuest]);
    expect((initialState.payload as { gameId: string; ruleset: string }).gameId).toBe('pen_fight');
    expect((initialState.payload as { ruleset: string }).ruleset).toBe('best_of_5');

    // Out-of-turn flick by guest is rejected with NOT_YOUR_TURN
    const errorPromise = waitForMessage(guestSocket, 'room_error');
    guestSocket.send(
      JSON.stringify({
        type: 'game_action',
        action: { type: 'flick_pen', contactOffset: 0, angle: 0, power: 0.5 },
      }),
    );
    const errorMsg = await errorPromise;
    expect((errorMsg.payload as { code: string }).code).toBe('NOT_YOUR_TURN');

    // Host flicks pen
    const afterFlickPromise = waitForMessage(hostSocket, 'game_state');
    hostSocket.send(
      JSON.stringify({
        type: 'game_action',
        action: { type: 'flick_pen', contactOffset: 0.5, angle: 0, power: 0.4 },
      }),
    );
    const afterFlick = await afterFlickPromise;
    const payloadAfter = afterFlick.payload as { turnNumber: number; lastFlick: { flickedBy: string } | null };
    expect(payloadAfter.turnNumber).toBe(2);
    expect(payloadAfter.lastFlick?.flickedBy).toBe('pf-host');

    hostSocket.close();
    guestSocket.close();

    // Evict DO and reconnect to verify best_of_5 ruleset & turn state survive hibernation
    await evictDurableObject(testExports.LudoRoom.getByName(roomCode));
    const reconnected = await connectPlayer(roomCode, 'host-token');
    const syncedPromise = waitForMessage(reconnected, 'game_state');
    reconnected.send(JSON.stringify({ type: 'sync' }));
    const synced = await syncedPromise;
    const syncedPayload = synced.payload as { ruleset: string; turnNumber: number };
    expect(syncedPayload.ruleset).toBe('best_of_5');
    expect(syncedPayload.turnNumber).toBe(2);
    reconnected.close();
  });
});
