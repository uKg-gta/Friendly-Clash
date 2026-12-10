export type LiveKitConfig = {
  url: string;
  apiKey: string;
  apiSecret: string;
};

export type LiveKitTokenInput = {
  roomCode: string;
  userId: string;
  displayName: string;
  role: 'player' | 'spectator';
  ttlSeconds?: number;
  nowMs?: number;
};

export type LiveKitTokenResult = {
  url: string;
  token: string;
  roomName: string;
  identity: string;
  displayName: string;
  role: 'player' | 'spectator';
  canPublish: boolean;
  expiresAt: string;
};

export type LiveKitEnvLike = {
  LIVEKIT_URL?: string;
  LIVEKIT_API_KEY?: string;
  LIVEKIT_API_SECRET?: string;
};

const DEFAULT_TTL_SECONDS = 3_600;
const MIN_SECRET_LENGTH = 16;

function base64UrlEncodeBytes(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlEncodeJson(value: unknown): string {
  return base64UrlEncodeBytes(new TextEncoder().encode(JSON.stringify(value)));
}

function base64UrlDecodeBytes(value: string): Uint8Array<ArrayBuffer> {
  const padded = value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (value.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function importHmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  );
}

export function parseLiveKitConfig(env: LiveKitEnvLike): LiveKitConfig | null {
  const url = typeof env.LIVEKIT_URL === 'string' ? env.LIVEKIT_URL.trim() : '';
  const apiKey = typeof env.LIVEKIT_API_KEY === 'string' ? env.LIVEKIT_API_KEY.trim() : '';
  const apiSecret = typeof env.LIVEKIT_API_SECRET === 'string' ? env.LIVEKIT_API_SECRET.trim() : '';

  if (!url || !apiKey || apiSecret.length < MIN_SECRET_LENGTH) {
    return null;
  }
  if (!/^wss?:\/\/|^https?:\/\//i.test(url)) {
    return null;
  }
  return { url, apiKey, apiSecret };
}

export async function createLiveKitAccessToken(
  config: LiveKitConfig,
  input: LiveKitTokenInput,
): Promise<LiveKitTokenResult> {
  const nowSec = Math.floor((input.nowMs ?? Date.now()) / 1_000);
  const ttl = Math.max(60, Math.min(input.ttlSeconds ?? DEFAULT_TTL_SECONDS, 7_200));
  const exp = nowSec + ttl;
  const roomName = `fc-room-${input.roomCode.trim().toLowerCase()}`;
  const canPublish = input.role === 'player';

  const header = { alg: 'HS256', typ: 'JWT' };
  const payload = {
    iss: config.apiKey,
    sub: input.userId,
    nbf: nowSec - 5,
    exp,
    jti: crypto.randomUUID(),
    name: input.displayName,
    video: {
      roomJoin: true,
      room: roomName,
      canPublish,
      canSubscribe: true,
      canPublishData: false,
    },
  };

  const signingInput = `${base64UrlEncodeJson(header)}.${base64UrlEncodeJson(payload)}`;
  const key = await importHmacKey(config.apiSecret);
  const signature = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(signingInput));
  const token = `${signingInput}.${base64UrlEncodeBytes(new Uint8Array(signature))}`;

  return {
    url: config.url,
    token,
    roomName,
    identity: input.userId,
    displayName: input.displayName,
    role: input.role,
    canPublish,
    expiresAt: new Date(exp * 1_000).toISOString(),
  };
}

export async function verifyLiveKitTokenSignature(
  token: string,
  apiSecret: string,
): Promise<{ valid: boolean; payload: Record<string, unknown> | null }> {
  const parts = token.split('.');
  if (parts.length !== 3) return { valid: false, payload: null };
  const [headerB64, payloadB64, sigB64] = parts as [string, string, string];
  try {
    const key = await importHmacKey(apiSecret);
    const sigBytes = base64UrlDecodeBytes(sigB64);
    const valid = await crypto.subtle.verify(
      'HMAC',
      key,
      sigBytes,
      new TextEncoder().encode(`${headerB64}.${payloadB64}`),
    );
    const payload = JSON.parse(new TextDecoder().decode(base64UrlDecodeBytes(payloadB64))) as Record<string, unknown>;
    return { valid, payload };
  } catch {
    return { valid: false, payload: null };
  }
}
