import type { PlayerIdentity } from './types.js';
import { authenticateSupabaseToken } from './auth.js';
import type { DeadLetterResultRecord } from './result-outbox.js';
import { parseAdminRequestHeaders, verifyAdminRequest } from './result-signature.js';
import { createLiveKitAccessToken, parseLiveKitConfig, type LiveKitEnvLike } from './livekit-token.js';

type ConversationPackId =
  | 'deep_talks'
  | 'getting_to_know'
  | 'friendship'
  | 'relationships'
  | 'would_you_rather'
  | 'midnight_talks';
type ConversationIntensityFilter = 'all' | 'light' | 'medium' | 'deep';
type TruthOrDareIntensityFilter = 'all' | 'light' | 'medium' | 'spicy';

const CONVERSATION_PACKS = new Set<string>([
  'deep_talks',
  'getting_to_know',
  'friendship',
  'relationships',
  'would_you_rather',
  'midnight_talks',
]);
const CONVERSATION_INTENSITIES = new Set<string>(['all', 'light', 'medium', 'deep']);
const TOD_INTENSITIES = new Set<string>(['all', 'light', 'medium', 'spicy']);

type RoomInitOptions = {
  roomCode: string;
  matchId: string;
  host: PlayerIdentity;
  gameId?:
    | 'ludo'
    | 'uno'
    | 'carrom'
    | 'conversation_cards'
    | 'scribble'
    | 'guess_the_person'
    | 'darts'
    | 'truth_or_dare'
    | 'pen_fight';
  maxPlayers?: 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10;
  turnTimerSeconds?: 0 | 30 | 45 | 60 | 90;
  ruleset?:
    | 'classic'
    | 'quick_clash'
    | 'freestyle'
    | 'group_discussion'
    | 'round_robin'
    | 'indian_mix'
    | '301'
    | '501'
    | 'high_score'
    | 'best_of_3'
    | 'best_of_5';
  allowSpectators?: boolean;
  packId?: ConversationPackId;
  intensity?: ConversationIntensityFilter;
  todIntensity?: TruthOrDareIntensityFilter;
};

type RoomStub = {
  initialize(input: RoomInitOptions): Promise<void>;
  getVoiceParticipant(
    userId: string,
  ): Promise<{ userId: string; displayName: string; role: 'player' | 'spectator' } | null>;
  isActiveParticipantPair(input: { userId: string; targetUserId: string }): Promise<boolean>;
  preparePrivacyChange(input: { userId: string; targetUserId: string }): Promise<number>;
  applyPrivacyBlockList(input: {
    userId: string;
    targetUserId: string;
    blockedUserIds: string[];
    updatedAt: number;
    privacyRevision: number;
  }): Promise<void>;
  consumeAdminRequestId(requestId: string, expiresAt: number): Promise<boolean>;
  listDeadLetterResults(): Promise<DeadLetterResultRecord[]>;
  requeueDeadLetterResults(matchId?: string): Promise<number>;
  fetch(request: Request): Promise<Response>;
};
type RequestContext = ExecutionContext & {
  exports: { LudoRoom: { getByName(name: string): RoomStub } };
};

const ROOM_CODE_LENGTH = 10;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_BLOCK_LIST_SIZE = 100;
const MAX_ADMIN_BODY_BYTES = 1_024;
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

async function readBoundedBody(
  request: Request,
  maxBytes: number,
): Promise<{ ok: true; rawBody: string } | { ok: false; status: 400 | 413; error: string }> {
  const contentLengthHeader = request.headers.get('Content-Length');
  if (contentLengthHeader !== null) {
    const trimmed = contentLengthHeader.trim();
    if (!/^\d+$/.test(trimmed)) {
      return { ok: false, status: 400, error: 'Invalid Content-Length header.' };
    }
    if (Number(trimmed) > maxBytes) {
      return { ok: false, status: 413, error: 'Request body exceeds the maximum allowed size.' };
    }
  }

  if (!request.body) {
    return { ok: true, rawBody: '' };
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel();
        return { ok: false, status: 413, error: 'Request body exceeds the maximum allowed size.' };
      }
      chunks.push(value);
    }
  } catch {
    return { ok: false, status: 400, error: 'Could not read request body.' };
  }

  const combined = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }

  try {
    return { ok: true, rawBody: new TextDecoder('utf-8', { fatal: true }).decode(combined) };
  } catch {
    return { ok: false, status: 400, error: 'Request body must be valid UTF-8.' };
  }
}

function createRoomCode(): string {
  const bytes = new Uint8Array(ROOM_CODE_LENGTH);
  crypto.getRandomValues(bytes);
  return [...bytes].map((byte) => ROOM_CODE_ALPHABET[byte % ROOM_CODE_ALPHABET.length]).join('');
}

const SUPABASE_RPC_TIMEOUT_MS = 5_000;

async function fetchSupabaseWithTimeout(url: string, init: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SUPABASE_RPC_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function fetchMyBlockList(
  env: Env,
  accessToken: string,
): Promise<{ blockedUserIds: string[]; requestedAt: number } | null> {
  if (!accessToken.trim()) return null;
  const requestedAt = Date.now();
  const baseUrl = env.SUPABASE_URL.replace(/\/$/, '');
  try {
    const response = await fetchSupabaseWithTimeout(`${baseUrl}/rest/v1/rpc/get_my_block_list`, {
      method: 'POST',
      headers: {
        apikey: env.SUPABASE_PUBLISHABLE_KEY,
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: '{}',
    });
    if (!response.ok) return null;
    const value: unknown = await response.json();
    if (
      !Array.isArray(value) ||
      value.length > MAX_BLOCK_LIST_SIZE ||
      !value.every((item) => typeof item === 'string' && UUID_PATTERN.test(item)) ||
      new Set(value).size !== value.length
    )
      return null;
    return { blockedUserIds: value, requestedAt };
  } catch {
    return null;
  }
}

async function mutateBlockList(
  env: Env,
  accessToken: string,
  targetUserId: string,
  blocked: boolean,
): Promise<boolean> {
  const baseUrl = env.SUPABASE_URL.replace(/\/$/, '');
  try {
    const response = await fetchSupabaseWithTimeout(
      `${baseUrl}/rest/v1/rpc/${blocked ? 'block_user' : 'unblock_user'}`,
      {
        method: 'POST',
        headers: {
          apikey: env.SUPABASE_PUBLISHABLE_KEY,
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ p_target_user_id: targetUserId }),
      },
    );
    return response.ok;
  } catch {
    return false;
  }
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

      const bodyResult = await readBoundedBody(request, MAX_ADMIN_BODY_BYTES);
      if (!bodyResult.ok) {
        return json({ error: bodyResult.error }, bodyResult.status);
      }
      let gameId:
        | 'ludo'
        | 'uno'
        | 'carrom'
        | 'conversation_cards'
        | 'scribble'
        | 'guess_the_person'
        | 'darts'
        | 'truth_or_dare'
        | 'pen_fight'
        | undefined;
      let maxPlayers: 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | undefined;
      let turnTimerSeconds: 0 | 30 | 45 | 60 | 90 | undefined;
      let ruleset:
        | 'classic'
        | 'quick_clash'
        | 'freestyle'
        | 'group_discussion'
        | 'round_robin'
        | 'indian_mix'
        | '301'
        | '501'
        | 'high_score'
        | 'best_of_3'
        | 'best_of_5'
        | undefined;
      let allowSpectators: boolean | undefined;
      let packId: ConversationPackId | undefined;
      let intensity: ConversationIntensityFilter | undefined;
      let todIntensity: TruthOrDareIntensityFilter | undefined;
      if (bodyResult.rawBody.trim().length > 0) {
        let parsed: unknown;
        try {
          parsed = JSON.parse(bodyResult.rawBody);
        } catch {
          return json({ error: 'Send a valid JSON payload.' }, 400);
        }
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          return json({ error: 'Send a valid JSON object.' }, 400);
        }
        const input = parsed as Record<string, unknown>;
        const requestedGame = input.game ?? input.gameId;
        if (requestedGame !== undefined) {
          if (
            requestedGame !== 'ludo' &&
            requestedGame !== 'uno' &&
            requestedGame !== 'carrom' &&
            requestedGame !== 'conversation_cards' &&
            requestedGame !== 'scribble' &&
            requestedGame !== 'guess_the_person' &&
            requestedGame !== 'darts' &&
            requestedGame !== 'truth_or_dare' &&
            requestedGame !== 'pen_fight'
          ) {
            return json(
              {
                error:
                  'Choose a supported game (ludo, uno, carrom, conversation_cards, scribble, guess_the_person, darts, truth_or_dare, or pen_fight).',
              },
              400,
            );
          }
          gameId = requestedGame;
        }
        const effectiveGame = gameId ?? 'ludo';
        if (input.maxPlayers !== undefined) {
          const isTwoPlayerOnly = effectiveGame === 'guess_the_person' || effectiveGame === 'darts';
          const isTenPlayer =
            effectiveGame === 'uno' ||
            effectiveGame === 'conversation_cards' ||
            effectiveGame === 'scribble' ||
            effectiveGame === 'truth_or_dare';
          const maxAllowed = isTwoPlayerOnly ? 2 : isTenPlayer ? 10 : 4;
          const invalidCarromCount = effectiveGame === 'carrom' && input.maxPlayers !== 2 && input.maxPlayers !== 4;
          if (
            typeof input.maxPlayers !== 'number' ||
            !Number.isSafeInteger(input.maxPlayers) ||
            input.maxPlayers < 2 ||
            input.maxPlayers > maxAllowed ||
            invalidCarromCount
          ) {
            return json(
              {
                error: isTwoPlayerOnly
                  ? 'This game supports 2 players only.'
                  : isTenPlayer
                    ? 'Choose a player limit between 2 and 10.'
                    : effectiveGame === 'carrom'
                      ? 'Choose a player limit of 2 or 4 for Carrom.'
                      : 'Choose a player limit of 2, 3, or 4.',
              },
              400,
            );
          }
          maxPlayers = input.maxPlayers as 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10;
        }
        if (input.turnTimerSeconds !== undefined) {
          if (
            input.turnTimerSeconds !== 0 &&
            input.turnTimerSeconds !== 30 &&
            input.turnTimerSeconds !== 45 &&
            input.turnTimerSeconds !== 60 &&
            input.turnTimerSeconds !== 90
          ) {
            return json({ error: 'Choose a valid turn timer option.' }, 400);
          }
          turnTimerSeconds = input.turnTimerSeconds;
        }
        if (input.ruleset !== undefined) {
          const validRuleset =
            effectiveGame === 'carrom'
              ? input.ruleset === 'classic' || input.ruleset === 'freestyle'
              : effectiveGame === 'conversation_cards'
                ? input.ruleset === 'group_discussion' || input.ruleset === 'round_robin'
                : effectiveGame === 'truth_or_dare'
                  ? input.ruleset === 'round_robin'
                  : effectiveGame === 'scribble'
                    ? input.ruleset === 'classic' || input.ruleset === 'indian_mix'
                    : effectiveGame === 'guess_the_person'
                      ? input.ruleset === 'classic'
                      : effectiveGame === 'darts'
                        ? input.ruleset === '301' || input.ruleset === '501' || input.ruleset === 'high_score'
                        : effectiveGame === 'pen_fight'
                          ? input.ruleset === 'best_of_3' || input.ruleset === 'best_of_5'
                          : input.ruleset === 'classic' || input.ruleset === 'quick_clash';
          if (!validRuleset) {
            return json(
              {
                error:
                  effectiveGame === 'carrom'
                    ? 'Choose classic or freestyle ruleset for Carrom.'
                    : effectiveGame === 'conversation_cards'
                      ? 'Choose group_discussion or round_robin mode for Conversation Cards.'
                      : effectiveGame === 'truth_or_dare'
                        ? 'Choose round_robin mode for Truth or Dare.'
                        : effectiveGame === 'scribble'
                          ? 'Choose classic or indian_mix word pack for Scribble.'
                          : effectiveGame === 'guess_the_person'
                            ? 'Choose classic ruleset for Guess the Person.'
                            : effectiveGame === 'darts'
                              ? 'Choose 301, 501, or high_score ruleset for Darts.'
                              : effectiveGame === 'pen_fight'
                                ? 'Choose best_of_3 or best_of_5 ruleset for Pen Fight.'
                                : 'Choose classic or quick_clash ruleset.',
              },
              400,
            );
          }
          ruleset = input.ruleset as
            | 'classic'
            | 'quick_clash'
            | 'freestyle'
            | 'group_discussion'
            | 'round_robin'
            | 'indian_mix'
            | '301'
            | '501'
            | 'high_score'
            | 'best_of_3'
            | 'best_of_5';
        }
        if (input.allowSpectators !== undefined) {
          if (typeof input.allowSpectators !== 'boolean') {
            return json({ error: 'allowSpectators must be true or false.' }, 400);
          }
          allowSpectators = input.allowSpectators;
        }
        if (input.packId !== undefined) {
          if (typeof input.packId !== 'string' || !CONVERSATION_PACKS.has(input.packId)) {
            return json({ error: 'Choose a valid conversation pack.' }, 400);
          }
          packId = input.packId as ConversationPackId;
        }
        if (input.intensity !== undefined) {
          if (typeof input.intensity !== 'string' || !CONVERSATION_INTENSITIES.has(input.intensity)) {
            return json({ error: 'Choose a valid intensity filter.' }, 400);
          }
          intensity = input.intensity as ConversationIntensityFilter;
        }
        if (input.todIntensity !== undefined) {
          if (typeof input.todIntensity !== 'string' || !TOD_INTENSITIES.has(input.todIntensity)) {
            return json({ error: 'Choose a valid Truth or Dare intensity filter.' }, 400);
          }
          todIntensity = input.todIntensity as TruthOrDareIntensityFilter;
        }
      }

      const roomCode = createRoomCode();
      const matchId = crypto.randomUUID();
      const room = context.exports.LudoRoom.getByName(roomCode);
      await room.initialize({
        roomCode,
        matchId,
        host: identity,
        ...(gameId !== undefined ? { gameId } : {}),
        ...(maxPlayers !== undefined ? { maxPlayers } : {}),
        ...(turnTimerSeconds !== undefined ? { turnTimerSeconds } : {}),
        ...(ruleset !== undefined ? { ruleset } : {}),
        ...(allowSpectators !== undefined ? { allowSpectators } : {}),
        ...(packId !== undefined ? { packId } : {}),
        ...(intensity !== undefined ? { intensity } : {}),
        ...(todIntensity !== undefined ? { todIntensity } : {}),
      });
      return json({ roomCode });
    }

    const connectMatch = /^\/api\/rooms\/([0-9a-z]{10})\/connect$/.exec(url.pathname);
    if (connectMatch && request.method === 'GET') {
      if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
        return json({ error: 'A WebSocket upgrade is required.' }, 426);
      }
      const accessToken = bearerToken(request);
      const [identity, blockList] = await Promise.all([
        authenticateSupabaseToken(env, accessToken),
        fetchMyBlockList(env, accessToken),
      ]);
      if (!identity) {
        return json({ error: 'Sign in with a valid Friendly Clash account before joining a room.' }, 401);
      }
      const room = context.exports.LudoRoom.getByName(connectMatch[1]!);
      const headers = new Headers(request.headers);
      headers.delete('Authorization');
      headers.delete('X-FC-Identity');
      headers.delete('X-FC-Block-List');
      headers.delete('X-FC-Block-List-Fetched-At');
      headers.set('X-FC-Identity', JSON.stringify(identity));
      if (blockList !== null) {
        headers.set('X-FC-Block-List', JSON.stringify(blockList.blockedUserIds));
        headers.set('X-FC-Block-List-Fetched-At', String(blockList.requestedAt));
      }
      return room.fetch(new Request(request, { headers }));
    }

    const voiceTokenMatch = /^\/api\/rooms\/([0-9a-z]{10})\/voice-token$/.exec(url.pathname);
    if (voiceTokenMatch && request.method === 'POST') {
      const identity = await authenticateSupabaseToken(env, bearerToken(request));
      if (!identity) {
        return json({ error: 'Sign in with a valid Friendly Clash account before joining voice chat.' }, 401);
      }
      const roomCode = voiceTokenMatch[1]!;
      const room = context.exports.LudoRoom.getByName(roomCode);
      const participant = await room.getVoiceParticipant(identity.userId);
      if (!participant) {
        return json({ error: 'Join the room before requesting a voice chat token.' }, 403);
      }
      const liveKitConfig = parseLiveKitConfig(env as Env & LiveKitEnvLike);
      if (!liveKitConfig) {
        return json(
          {
            error: 'Voice chat is not configured on this server yet. Text chat remains available.',
            code: 'VOICE_NOT_CONFIGURED',
          },
          503,
        );
      }
      const voiceToken = await createLiveKitAccessToken(liveKitConfig, {
        roomCode,
        userId: participant.userId,
        displayName: participant.displayName,
        role: participant.role,
      });
      return json(voiceToken);
    }

    const deadLetterListMatch = /^\/api\/rooms\/([0-9a-z]{10})\/dead-letter-results$/.exec(url.pathname);
    if (deadLetterListMatch && request.method === 'GET') {
      const auth = await verifyAdminRequest(env.ROOM_ADMIN_HMAC_SECRET, request, url.pathname, '');
      if (!auth) return json({ error: 'Unauthorized.' }, 401);
      const roomCode = deadLetterListMatch[1]!;
      const room = context.exports.LudoRoom.getByName(roomCode);
      if (!(await room.consumeAdminRequestId(auth.requestId, auth.expiresAt))) {
        return json({ error: 'Unauthorized.' }, 401);
      }
      const records = await room.listDeadLetterResults();
      return json({ roomCode, records });
    }

    const deadLetterRequeueMatch = /^\/api\/rooms\/([0-9a-z]{10})\/dead-letter-results\/requeue$/.exec(url.pathname);
    if (deadLetterRequeueMatch && request.method === 'POST') {
      if (!parseAdminRequestHeaders(env.ROOM_ADMIN_HMAC_SECRET, request)) {
        return json({ error: 'Unauthorized.' }, 401);
      }
      const bodyResult = await readBoundedBody(request, MAX_ADMIN_BODY_BYTES);
      if (!bodyResult.ok) {
        return json({ error: bodyResult.error }, bodyResult.status);
      }
      const rawBody = bodyResult.rawBody;
      const auth = await verifyAdminRequest(env.ROOM_ADMIN_HMAC_SECRET, request, url.pathname, rawBody);
      if (!auth) return json({ error: 'Unauthorized.' }, 401);

      const roomCode = deadLetterRequeueMatch[1]!;
      const room = context.exports.LudoRoom.getByName(roomCode);
      if (!(await room.consumeAdminRequestId(auth.requestId, auth.expiresAt))) {
        return json({ error: 'Unauthorized.' }, 401);
      }

      let matchId: string | undefined;
      if (rawBody.trim().length > 0) {
        let parsed: unknown;
        try {
          parsed = JSON.parse(rawBody);
        } catch {
          return json({ error: 'Send a valid JSON payload.' }, 400);
        }
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          return json({ error: 'Send a valid JSON object.' }, 400);
        }
        const candidate = (parsed as { matchId?: unknown }).matchId;
        if (candidate !== undefined) {
          if (typeof candidate !== 'string' || !UUID_PATTERN.test(candidate)) {
            return json({ error: 'Provide a valid matchId UUID.' }, 400);
          }
          matchId = candidate;
        }
      }
      const requeued = await room.requeueDeadLetterResults(matchId);
      return json({ roomCode, requeued });
    }

    const blockMatch = /^\/api\/rooms\/([0-9a-z]{10})\/block$/.exec(url.pathname);
    if (blockMatch && request.method === 'GET') {
      const accessToken = bearerToken(request);
      const identity = await authenticateSupabaseToken(env, accessToken);
      if (!identity) return json({ error: 'Sign in with a valid Friendly Clash account before checking blocks.' }, 401);
      const targetUserId = url.searchParams.get('targetUserId') ?? '';
      if (!UUID_PATTERN.test(targetUserId) || targetUserId === identity.userId) {
        return json({ error: 'Choose another room participant.' }, 400);
      }
      const room = context.exports.LudoRoom.getByName(blockMatch[1]!);
      if (!(await room.isActiveParticipantPair({ userId: identity.userId, targetUserId }))) {
        return json({ error: 'Both accounts must be connected participants in this room.' }, 409);
      }
      const blockList = await fetchMyBlockList(env, accessToken);
      if (blockList === null) return json({ error: 'Your privacy settings could not be verified.' }, 503);
      return json({ blocked: blockList.blockedUserIds.includes(targetUserId) });
    }

    if (blockMatch && request.method === 'POST') {
      const accessToken = bearerToken(request);
      const identity = await authenticateSupabaseToken(env, accessToken);
      if (!identity) return json({ error: 'Sign in with a valid Friendly Clash account before changing blocks.' }, 401);
      let body: unknown;
      try {
        body = await request.json();
      } catch {
        return json({ error: 'Send a valid privacy action.' }, 400);
      }
      if (!body || typeof body !== 'object' || Array.isArray(body))
        return json({ error: 'Send a valid privacy action.' }, 400);
      const input = body as { targetUserId?: unknown; blocked?: unknown };
      if (
        typeof input.targetUserId !== 'string' ||
        !UUID_PATTERN.test(input.targetUserId) ||
        input.targetUserId === identity.userId ||
        typeof input.blocked !== 'boolean'
      ) {
        return json({ error: 'Choose another room participant and a valid block state.' }, 400);
      }
      const room = context.exports.LudoRoom.getByName(blockMatch[1]!);
      let privacyRevision: number;
      try {
        privacyRevision = await room.preparePrivacyChange({
          userId: identity.userId,
          targetUserId: input.targetUserId,
        });
      } catch (error) {
        return json(
          { error: error instanceof Error ? error.message : 'Privacy action is unavailable in this room.' },
          409,
        );
      }
      const mutated = await mutateBlockList(env, accessToken, input.targetUserId, input.blocked);
      if (!mutated) {
        const restoredList = await fetchMyBlockList(env, accessToken);
        if (restoredList !== null) {
          try {
            await room.applyPrivacyBlockList({
              userId: identity.userId,
              targetUserId: input.targetUserId,
              blockedUserIds: restoredList.blockedUserIds,
              updatedAt: restoredList.requestedAt,
              privacyRevision,
            });
          } catch {
            /* remain fail-closed */
          }
        }
        return json(
          { error: 'The privacy change could not be saved. Social delivery stays disabled until privacy is verified.' },
          502,
        );
      }
      const refreshedList = await fetchMyBlockList(env, accessToken);
      if (refreshedList === null) {
        return json(
          {
            error:
              'Block change saved, but privacy could not be refreshed. Social delivery remains disabled until verification succeeds.',
          },
          503,
        );
      }
      try {
        await room.applyPrivacyBlockList({
          userId: identity.userId,
          targetUserId: input.targetUserId,
          blockedUserIds: refreshedList.blockedUserIds,
          updatedAt: refreshedList.requestedAt,
          privacyRevision,
        });
      } catch (error) {
        return json(
          {
            error:
              error instanceof Error
                ? error.message
                : 'Block change saved but the room participant state changed. Rejoin to refresh privacy.',
          },
          409,
        );
      }
      return json({ success: true });
    }

    return json({ error: 'Not found.' }, 404);
  },
} satisfies ExportedHandler<Env>;

export { LudoRoom } from './ludo-room.js';
