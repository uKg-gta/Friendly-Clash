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
      return new Response(JSON.stringify({ id: `tod-${suffix}` }), { status: 200 });
    }
    if (url.pathname.endsWith('/rest/v1/profiles')) {
      return new Response(
        JSON.stringify([{ id: `tod-${suffix}`, username: `tod_${suffix}`, display_name: `ToD ${suffix}` }]),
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

describe('Phase 18 Truth or Dare Worker & Durable Object', () => {
  it('validates room creation options for truth_or_dare', async () => {
    mockSupabaseUsers();
    const badIntensity = await exports.default.fetch('https://friendly-clash.test/api/rooms', {
      method: 'POST',
      headers: { ...bearerHeaders('host-token'), 'Content-Type': 'application/json' },
      body: JSON.stringify({ gameId: 'truth_or_dare', todIntensity: 'deep' }),
    });
    expect(badIntensity.status).toBe(400);

    const badRuleset = await exports.default.fetch('https://friendly-clash.test/api/rooms', {
      method: 'POST',
      headers: { ...bearerHeaders('host-token'), 'Content-Type': 'application/json' },
      body: JSON.stringify({ gameId: 'truth_or_dare', ruleset: 'classic' }),
    });
    expect(badRuleset.status).toBe(400);

    const badMaxPlayers = await exports.default.fetch('https://friendly-clash.test/api/rooms', {
      method: 'POST',
      headers: { ...bearerHeaders('host-token'), 'Content-Type': 'application/json' },
      body: JSON.stringify({ gameId: 'truth_or_dare', maxPlayers: 12 }),
    });
    expect(badMaxPlayers.status).toBe(400);
  });

  it('persists Truth or Dare state across Durable Object eviction and reconnect while enforcing authorization', async () => {
    mockSupabaseUsers();
    const created = await exports.default.fetch('https://friendly-clash.test/api/rooms', {
      method: 'POST',
      headers: { ...bearerHeaders('host-token'), 'Content-Type': 'application/json' },
      body: JSON.stringify({
        gameId: 'truth_or_dare',
        maxPlayers: 4,
        ruleset: 'round_robin',
        todIntensity: 'spicy',
        allowSpectators: false,
      }),
    });
    expect(created.status).toBe(200);
    const { roomCode } = (await created.json()) as { roomCode: string };

    const host = await connectPlayer(roomCode, 'host-token');
    const guestJoined = waitForMessage(host, 'lobby_state');
    const guest = await connectPlayer(roomCode, 'guest-token');
    await guestJoined;

    const r1 = waitForMessage(host, 'lobby_state');
    host.send(JSON.stringify({ type: 'ready', ready: true }));
    await r1;
    const r2 = waitForMessage(host, 'lobby_state');
    guest.send(JSON.stringify({ type: 'ready', ready: true }));
    await r2;

    const started = waitForMessage(host, 'game_started');
    const hostStateMsg = waitForMessage(host, 'game_state');
    host.send(JSON.stringify({ type: 'start' }));
    await Promise.all([started, hostStateMsg]);

    // Non-host custom prompt must be rejected
    const errPromise = waitForMessage(guest, 'room_error');
    guest.send(
      JSON.stringify({
        type: 'game_action',
        action: {
          type: 'add_custom_prompt',
          promptType: 'truth',
          intensity: 'spicy',
          text: 'Unauthorized custom question?',
        },
      }),
    );
    const errMsg = await errPromise;
    expect((errMsg.payload as { code: string }).code).toBe('NOT_ALLOWED');

    // Host chooses Truth and submits text answer
    const drawnMsg = waitForMessage(host, 'game_state');
    host.send(JSON.stringify({ type: 'game_action', action: { type: 'choose_prompt_type', promptType: 'truth' } }));
    const drawnView = (await drawnMsg).payload as { currentPrompt: { id: string } };
    expect(drawnView.currentPrompt.id).toContain('tod_spicy_truth_');

    const answeredMsg = waitForMessage(guest, 'game_state');
    host.send(
      JSON.stringify({
        type: 'game_action',
        action: {
          type: 'submit_answer',
          text: 'Eviction survival test answer',
          expectedPromptId: drawnView.currentPrompt.id,
        },
      }),
    );
    await answeredMsg;

    // Close host socket, evict DO, reconnect host, and verify full state persistence
    host.close(1000, 'simulating drop');
    guest.close(1000, 'simulating drop');
    await evictDurableObject(testExports.LudoRoom.getByName(roomCode));

    const hostReconnected = await connectPlayer(roomCode, 'host-token');
    const syncState = waitForMessage(hostReconnected, 'game_state');
    hostReconnected.send(JSON.stringify({ type: 'sync' }));
    const restored = (await syncState).payload as {
      gameId: string;
      intensity: string;
      currentPrompt: { id: string };
      currentAnswer: { text: string };
    };
    expect(restored.gameId).toBe('truth_or_dare');
    expect(restored.intensity).toBe('spicy');
    expect(restored.currentPrompt.id).toBe(drawnView.currentPrompt.id);
    expect(restored.currentAnswer.text).toBe('Eviction survival test answer');
    hostReconnected.close(1000, 'done');
  });
});
