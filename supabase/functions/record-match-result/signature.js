/** HMAC-SHA256 signing helpers shared by the Worker and Node tests. */
function toHex(bytes) {
  return Array.from(new Uint8Array(bytes), (value) => value.toString(16).padStart(2, '0')).join('');
}

function fromHex(value) {
  if (typeof value !== 'string' || !/^[0-9a-f]{64}$/i.test(value)) return null;
  const bytes = new Uint8Array(32);
  for (let index = 0; index < bytes.length; index += 1) {
    bytes[index] = Number.parseInt(value.slice(index * 2, index * 2 + 2), 16);
  }
  return bytes;
}

function constantTimeEqual(left, right) {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) difference |= left[index] ^ right[index];
  return difference === 0;
}

export function resultSigningMessage(timestamp, requestId, rawBody) {
  return `${timestamp}.${requestId}.${rawBody}`;
}

export async function signResultRequest(secret, timestamp, requestId, rawBody) {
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
    new TextEncoder().encode(resultSigningMessage(timestamp, requestId, rawBody)),
  );
  return toHex(signature);
}

export async function verifyResultRequest(secret, timestamp, requestId, rawBody, signature, nowSeconds = Math.floor(Date.now() / 1000)) {
  if (typeof secret !== 'string' || secret.length < 32) return false;
  if (typeof timestamp !== 'string' || !/^\d{10}$/.test(timestamp)) return false;
  if (Math.abs(nowSeconds - Number(timestamp)) > 300) return false;
  const supplied = fromHex(signature);
  if (!supplied) return false;
  const expected = fromHex(await signResultRequest(secret, timestamp, requestId, rawBody));
  return expected !== null && constantTimeEqual(supplied, expected);
}
