export type BoundedBodyResult =
  | { readonly ok: true; readonly body: string }
  | { readonly ok: false; readonly reason: 'too_large' | 'invalid' };

/**
 * Read an untrusted request body with a strict byte ceiling.
 * Content-Length is an early rejection hint; the stream limit remains authoritative.
 */
export async function readBoundedBody(
  body: ReadableStream<Uint8Array> | null,
  contentLength: string | null,
  maximumBytes: number,
): Promise<BoundedBodyResult> {
  if (!Number.isSafeInteger(maximumBytes) || maximumBytes < 0) {
    return { ok: false, reason: 'invalid' };
  }

  if (contentLength !== null) {
    if (!/^\\d+$/.test(contentLength)) return { ok: false, reason: 'invalid' };
    const advertisedBytes = Number(contentLength);
    if (!Number.isSafeInteger(advertisedBytes)) return { ok: false, reason: 'invalid' };
    if (advertisedBytes > maximumBytes) return { ok: false, reason: 'too_large' };
  }

  if (body === null) return { ok: true, body: '' };

  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      totalBytes += value.byteLength;
      if (totalBytes > maximumBytes) {
        try {
          await reader.cancel();
        } catch {
          // The request may already be aborted by the platform.
        }
        return { ok: false, reason: 'too_large' };
      }
      chunks.push(value);
    }
  } catch {
    return { ok: false, reason: 'invalid' };
  }

  const bytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  try {
    return { ok: true, body: new TextDecoder('utf-8', { fatal: true }).decode(bytes) };
  } catch {
    return { ok: false, reason: 'invalid' };
  }
}
