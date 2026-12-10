const ADMIN_SIGNATURE_MAX_SKEW_SECONDS = 300;
const HEX_SHA256_PATTERN = /^[0-9a-f]{64}$/i;

export type ParsedAdminHeaders = {
  timestamp: string;
  requestId: string;
  signatureHex: string;
  expiresAt: number;
};

/** Create the HMAC-SHA256 signature used by the Supabase result webhook. */
export async function signResultRequest(
  secret: string,
  timestamp: string,
  requestId: string,
  rawBody: string,
): Promise<string> {
  if (typeof secret !== 'string' || secret.length < 32)
    throw new Error('The result signing secret must contain at least 32 characters.');
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signature = await crypto.subtle.sign(
    'HMAC',
    key,
    new TextEncoder().encode(`${timestamp}.${requestId}.${rawBody}`),
  );
  return Array.from(new Uint8Array(signature), (value) => value.toString(16).padStart(2, '0')).join('');
}

/** Create an HMAC-SHA256 signature for an operator admin request to the Worker. */
export async function signAdminRequest(
  secret: string,
  timestamp: string,
  requestId: string,
  method: string,
  pathname: string,
  rawBody: string,
): Promise<string> {
  return signResultRequest(secret, timestamp, requestId, `${method.toUpperCase()}.${pathname}.${rawBody}`);
}

/** Validate operator auth headers and timestamp window before reading the request body. */
export function parseAdminRequestHeaders(
  secret: string | undefined,
  request: Request,
  nowMs = Date.now(),
): ParsedAdminHeaders | null {
  if (typeof secret !== 'string' || secret.length < 32) return null;
  const timestamp = request.headers.get('x-fc-timestamp')?.trim() ?? '';
  const requestId = request.headers.get('x-fc-request-id')?.trim() ?? '';
  const signatureHex = request.headers.get('x-fc-signature')?.trim() ?? '';

  if (!/^\d+$/.test(timestamp) || requestId.length === 0 || requestId.length > 128) return null;
  if (!HEX_SHA256_PATTERN.test(signatureHex)) return null;

  const parsedTimestamp = Number(timestamp);
  const nowSeconds = Math.floor(nowMs / 1000);
  if (!Number.isFinite(parsedTimestamp) || Math.abs(nowSeconds - parsedTimestamp) > ADMIN_SIGNATURE_MAX_SKEW_SECONDS) {
    return null;
  }

  return {
    timestamp,
    requestId,
    signatureHex,
    expiresAt: (parsedTimestamp + ADMIN_SIGNATURE_MAX_SKEW_SECONDS) * 1000,
  };
}

/** Verify an HMAC-SHA256 signed operator admin request with a bounded replay window. */
export async function verifyAdminRequest(
  secret: string | undefined,
  request: Request,
  pathname: string,
  rawBody: string,
  nowMs = Date.now(),
): Promise<ParsedAdminHeaders | null> {
  const parsed = parseAdminRequestHeaders(secret, request, nowMs);
  if (!parsed || typeof secret !== 'string') return null;

  const signatureBytes = new Uint8Array(32);
  for (let i = 0; i < 32; i += 1) {
    signatureBytes[i] = Number.parseInt(parsed.signatureHex.slice(i * 2, i * 2 + 2), 16);
  }

  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['verify'],
  );
  const payload = `${parsed.timestamp}.${parsed.requestId}.${request.method.toUpperCase()}.${pathname}.${rawBody}`;
  const valid = await crypto.subtle.verify('HMAC', key, signatureBytes, new TextEncoder().encode(payload));
  return valid ? parsed : null;
}
