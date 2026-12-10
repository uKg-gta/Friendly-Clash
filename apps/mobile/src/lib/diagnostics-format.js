export const MAX_SECURE_STORE_BYTES = 1900;
const MAX_MESSAGE_CODE_POINTS = 320;
const MAX_STACK_CODE_POINTS = 1200;
const MAX_TIMESTAMP_CODE_POINTS = 64;

const sharedEncoder = typeof globalThis.TextEncoder !== 'undefined' ? new globalThis.TextEncoder() : null;

export function utf8ByteLength(value) {
  const input = String(value);
  if (sharedEncoder) return sharedEncoder.encode(input).byteLength;

  let bytes = 0;
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    if (code <= 0x7f) {
      bytes += 1;
    } else if (code <= 0x7ff) {
      bytes += 2;
    } else if (code >= 0xd800 && code <= 0xdbff) {
      const next = i + 1 < input.length ? input.charCodeAt(i + 1) : 0;
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4;
        i += 1;
      } else {
        bytes += 3;
      }
    } else {
      bytes += 3;
    }
  }
  return bytes;
}

function truncateCodePoints(codePoints, maxCodePoints) {
  if (codePoints.length <= maxCodePoints) return codePoints.join('');
  if (maxCodePoints <= 0) return '';
  if (maxCodePoints === 1) return '…';
  return `${codePoints.slice(0, maxCodePoints - 1).join('')}…`;
}

function fitStringFieldByBytes(codePoints, maxBytes, serializeWith) {
  const full = codePoints.join('');
  if (utf8ByteLength(serializeWith(full)) <= maxBytes) return full;

  let low = 0;
  let high = codePoints.length;
  let best = '';
  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    const candidate = truncateCodePoints(codePoints, mid);
    if (utf8ByteLength(serializeWith(candidate)) <= maxBytes) {
      best = candidate;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  return best;
}

export function fitRecordWithinByteLimit(record, maxBytes = MAX_SECURE_STORE_BYTES) {
  const timestampPoints = Array.from(String(record.timestamp ?? ''));
  const timestamp = truncateCodePoints(timestampPoints, MAX_TIMESTAMP_CODE_POINTS);
  const isFatal = record.isFatal === true;

  const messagePoints = Array.from(String(record.message ?? ''));
  let message = truncateCodePoints(messagePoints, MAX_MESSAGE_CODE_POINTS);

  const rawStack = typeof record.stack === 'string' && record.stack.length > 0 ? record.stack : null;
  const stackPoints = rawStack ? Array.from(rawStack) : [];
  let stack = rawStack ? truncateCodePoints(stackPoints, MAX_STACK_CODE_POINTS) : null;

  let serialized = JSON.stringify({ message, stack, timestamp, isFatal });
  if (utf8ByteLength(serialized) <= maxBytes) return serialized;

  if (stack !== null) {
    const fittedStack = fitStringFieldByBytes(Array.from(stack), maxBytes, (candidate) =>
      JSON.stringify({ message, stack: candidate, timestamp, isFatal }),
    );
    stack = fittedStack.length > 1 ? fittedStack : null;
    serialized = JSON.stringify({ message, stack, timestamp, isFatal });
    if (utf8ByteLength(serialized) <= maxBytes) return serialized;
  }

  stack = null;
  message = fitStringFieldByBytes(Array.from(message), maxBytes, (candidate) =>
    JSON.stringify({ message: candidate, stack: null, timestamp, isFatal }),
  );
  serialized = JSON.stringify({ message, stack, timestamp, isFatal });
  return serialized;
}
