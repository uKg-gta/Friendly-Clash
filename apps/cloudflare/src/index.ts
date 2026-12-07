import type { PlayerIdentity } from './types.js';
import { authenticateSupabaseToken } from './auth.js';

type RoomStub = {
  initialize(input: { roomCode: string; host: PlayerIdentity }): Promise<void>;
  fetch(request: Request): Promise<Response>;
};
type RequestContext = ExecutionContext & {
  exports: { LudoRoom: { getByName(name: string): RoomStub } };
};

const ROOM_CODE_LENGTH = 10;
const ROOM_CODE_ALPHABET = '0123456789abcdefghjkmnpqrstvwxyz';

function json(data: unknown, status = 200): Response {
  return new Response(status === 204 ? null : JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    },
  });
}

function createRoomCode(): string {
  const bytes = new Uint8Array(ROOM_CODE_LENGTH);
  crypto.getRandomValues(bytes);
  return [...bytes].map((byte) => ROOM_CODE_ALPHABET[byte % ROOM_CODE_ALPHABET.length]).join('');
}

function bearerToken(request: Request): string {
  const value = request.headers.get('Authorization') ?? '';
  const match = /^Bearer\s+(.+)$/i.exec(value);
  return match?.[1]?.trim() ?? '';
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const context = ctx as RequestContext;

    if (request.method === 'OPTIONS') return json({}, 204);
    if (url.pathname === '/health' && request.method === 'GET') {
      const gitCommitSha = (env as Env & { GIT_COMMIT_SHA?: string }).GIT_COMMIT_SHA ?? 'unknown';
      return json({
        status: 'ok',
        service: 'friendly-clash-cloudflare-rooms',
        provider: 'cloudflare-durable-objects',
        version: gitCommitSha,
        gitCommitSha,
      });
    }

    if (url.pathname === '/api/rooms' && request.method === 'POST') {
      const identity = await authenticateSupabaseToken(env, bearerToken(request));
      if (!identity) return json({ error: 'Sign in with a valid Friendly Clash account before creating a room.' }, 401);

      const roomCode = createRoomCode();
      const room = context.exports.LudoRoom.getByName(roomCode);
      await room.initialize({ roomCode, host: identity });
      return json({ roomCode });
    }

    const connectMatch = /^\/api\/rooms\/([0-9a-z]{10})\/connect$/.exec(url.pathname);
    if (connectMatch && request.method === 'GET') {
      if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
        return json({ error: 'A WebSocket upgrade is required.' }, 426);
      }
      const identity = await authenticateSupabaseToken(env, bearerToken(request));
      if (!identity) {
        return json({ error: 'Sign in with a valid Friendly Clash account before joining a room.' }, 401);
      }
      const room = context.exports.LudoRoom.getByName(connectMatch[1]!);
      const headers = new Headers(request.headers);
      headers.delete('Authorization');
      headers.set('X-FC-Identity', JSON.stringify(identity));
      return room.fetch(new Request(request, { headers }));
    }

    return json({ error: 'Not found.' }, 404);
  },
} satisfies ExportedHandler<Env>;

export { LudoRoom } from './ludo-room.js';
