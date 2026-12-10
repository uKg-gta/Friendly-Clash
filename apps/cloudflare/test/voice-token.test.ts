import { exports } from 'cloudflare:workers';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseLiveKitConfig, verifyLiveKitTokenSignature } from '../src/livekit-token.js';

const HOST_USER = {
  id: '11111111-1111-4111-8111-111111111111',
  username: 'host_voice',
  display_name: 'Host Voice',
};
const GUEST_USER = {
  id: '22222222-2222-4222-8222-222222222222',
  username: 'guest_voice',
  display_name: 'Guest Voice',
};

function bearerHeaders(token: string): Record<string, string> {
  return { Authorization: `Bearer ${token}` };
}

function mockSupabaseUsers(): void {
  const usersByToken: Record<string, typeof HOST_USER> = {
    'Bearer host-token': HOST_USER,
    'Bearer guest-token': GUEST_USER,
  };
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    const auth = headers.get('Authorization') ?? '';
    const user = usersByToken[auth];
    if (!user) return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 });
    if (url.includes('/auth/v1/user')) {
      return new Response(JSON.stringify({ id: user.id }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url.includes('/rest/v1/profiles')) {
      return new Response(
        JSON.stringify([{ id: user.id, username: user.username, display_name: user.display_name, avatar_path: null }]),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (url.includes('/rest/v1/rpc/get_my_block_list')) {
      return new Response(JSON.stringify([]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return new Response('Not found', { status: 404 });
  });
}

function waitForMessage(socket: WebSocket, type: string): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Timed out waiting for ${type}`)), 4_000);
    const handler = (event: MessageEvent) => {
      const parsed = JSON.parse(String(event.data)) as Record<string, unknown>;
      if (parsed.type === type) {
        clearTimeout(timer);
        socket.removeEventListener('message', handler);
        resolve(parsed);
      }
    };
    socket.addEventListener('message', handler);
  });
}

describe('Phase 10 LiveKit voice token endpoint', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('issues server-only LiveKit voice tokens to active participants and enforces auth and spectator roles', async () => {
    expect(parseLiveKitConfig({})).toBeNull();
    expect(
      parseLiveKitConfig({
        LIVEKIT_URL: 'ftp://bad',
        LIVEKIT_API_KEY: 'key',
        LIVEKIT_API_SECRET: '12345678901234567890',
      }),
    ).toBeNull();
    expect(
      parseLiveKitConfig({ LIVEKIT_URL: 'wss://lk.test', LIVEKIT_API_KEY: 'key', LIVEKIT_API_SECRET: 'short' }),
    ).toBeNull();

    mockSupabaseUsers();

    const createResp = await exports.default.fetch('https://friendly-clash.test/api/rooms', {
      method: 'POST',
      headers: { ...bearerHeaders('host-token'), 'Content-Type': 'application/json' },
      body: JSON.stringify({ maxPlayers: 2, allowSpectators: true }),
    });
    expect(createResp.status).toBe(200);
    const { roomCode } = (await createResp.json()) as { roomCode: string };

    // 1. Unauthenticated -> 401
    const unauthResp = await exports.default.fetch(`https://friendly-clash.test/api/rooms/${roomCode}/voice-token`, {
      method: 'POST',
    });
    expect(unauthResp.status).toBe(401);

    // 2. Authenticated non-participant -> 403
    const nonMemberResp = await exports.default.fetch(`https://friendly-clash.test/api/rooms/${roomCode}/voice-token`, {
      method: 'POST',
      headers: bearerHeaders('guest-token'),
    });
    expect(nonMemberResp.status).toBe(403);

    // Connect host (player) and guest (spectator)
    const hostResp = await exports.default.fetch(`https://friendly-clash.test/api/rooms/${roomCode}/connect`, {
      headers: { Upgrade: 'websocket', ...bearerHeaders('host-token') },
    });
    expect(hostResp.status).toBe(101);
    const host = (hostResp as Response & { webSocket?: WebSocket }).webSocket!;
    const hostAuth = waitForMessage(host, 'authenticated');
    host.accept();
    await hostAuth;

    const specResp = await exports.default.fetch(
      `https://friendly-clash.test/api/rooms/${roomCode}/connect?spectator=1`,
      { headers: { Upgrade: 'websocket', ...bearerHeaders('guest-token') } },
    );
    expect(specResp.status).toBe(101);
    const spec = (specResp as Response & { webSocket?: WebSocket }).webSocket!;
    const specAuth = waitForMessage(spec, 'authenticated');
    spec.accept();
    await specAuth;

    // 3. Seated player -> canPublish: true
    const playerTokenResp = await exports.default.fetch(
      `https://friendly-clash.test/api/rooms/${roomCode}/voice-token`,
      { method: 'POST', headers: bearerHeaders('host-token') },
    );
    expect(playerTokenResp.status).toBe(200);
    const playerVoice = (await playerTokenResp.json()) as {
      url: string;
      token: string;
      roomName: string;
      identity: string;
      role: string;
      canPublish: boolean;
    };
    expect(playerVoice.url).toBe('wss://friendly-clash.livekit.test');
    expect(playerVoice.roomName).toBe(`fc-room-${roomCode}`);
    expect(playerVoice.role).toBe('player');
    expect(playerVoice.canPublish).toBe(true);

    const verifiedPlayer = await verifyLiveKitTokenSignature(
      playerVoice.token,
      'friendly-clash-test-livekit-api-secret-32-bytes',
    );
    expect(verifiedPlayer.valid).toBe(true);
    expect(verifiedPlayer.payload?.iss).toBe('APIfriendlyclashtest');
    expect(verifiedPlayer.payload?.sub).toBe(HOST_USER.id);
    expect((verifiedPlayer.payload?.video as { canPublish?: boolean })?.canPublish).toBe(true);

    // 4. Spectator -> canPublish: false, canSubscribe: true
    const specTokenResp = await exports.default.fetch(`https://friendly-clash.test/api/rooms/${roomCode}/voice-token`, {
      method: 'POST',
      headers: bearerHeaders('guest-token'),
    });
    expect(specTokenResp.status).toBe(200);
    const specVoice = (await specTokenResp.json()) as { role: string; canPublish: boolean; token: string };
    expect(specVoice.role).toBe('spectator');
    expect(specVoice.canPublish).toBe(false);

    const verifiedSpec = await verifyLiveKitTokenSignature(
      specVoice.token,
      'friendly-clash-test-livekit-api-secret-32-bytes',
    );
    expect(verifiedSpec.valid).toBe(true);
    expect((verifiedSpec.payload?.video as { canPublish?: boolean; canSubscribe?: boolean })?.canPublish).toBe(false);
    expect((verifiedSpec.payload?.video as { canSubscribe?: boolean })?.canSubscribe).toBe(true);

    spec.close(1000, 'Test complete');
    host.close(1000, 'Test complete');
  });
});
