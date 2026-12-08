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
