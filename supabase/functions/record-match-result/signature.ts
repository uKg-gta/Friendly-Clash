/** HMAC-SHA256 signing and verification shared by the Worker, Edge Function and Node tests. */

function toHex(bytes: ArrayBuffer): string {
  return Array.from(new Uint8Array(bytes), (value) => value.toString(16).padStart(2, '0')).join('');
}

function fromHex(value: string): Uint8Array | null {
  if (!/^[0-9a-f]{64}$/i.test(value)) return null;
  const bytes = new Uint8Array(32);
  for (let index = 0; index < bytes.length; index += 1) {
    bytes[index] = Number.parseInt(value.slice(index * 2, index * 2 + 2), 16);
  }
  return bytes;
}

function constantTimeEqual(left: Uint8Array, right: Uint8Array): boolean {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) difference |= left[index]! ^ right[index]!;
  return difference === 0;
}

export function resultSigningMessage(timestamp: string, requestId: string, rawBody: string): string {
  return `${timestamp}.${requestId}.${rawBody}`;
}

export async function signResultRequest(
  secret: string,
  timestamp: string,
  requestId: string,
  rawBody: string,
): Promise<string> {
  if (typeof secret !== 'string' || secret.length < 32) {
    throw new Error('The result signing secret must contain at least 32 characters.');
  }
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  return toHex(await crypto.subtle.sign(
    'HMAC',
    key,
    new TextEncoder().encode(resultSigningMessage(timestamp, requestId, rawBody)),
  ));
}

export async function verifyResultRequest(
  secret: string,
  timestamp: string,
  requestId: string,
  rawBody: string,
  signature: string,
  nowSeconds = Math.floor(Date.now() / 1000),
): Promise<boolean> {
  if (typeof secret !== 'string' || secret.length < 32) return false;
  if (typeof timestamp !== 'string' || !/^\d{10}$/.test(timestamp)) return false;
  if (!Number.isSafeInteger(nowSeconds) || Math.abs(nowSeconds - Number(timestamp)) > 300) return false;
  if (typeof requestId !== 'string' || !/^[0-9a-f-]{36}$/i.test(requestId)) return false;
  const supplied = fromHex(signature);
  if (!supplied) return false;
  const expected = fromHex(await signResultRequest(secret, timestamp, requestId, rawBody));
  return expected !== null && constantTimeEqual(supplied, expected);
}
