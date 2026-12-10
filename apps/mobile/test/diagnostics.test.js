import assert from 'node:assert/strict';
import test from 'node:test';
import { MAX_SECURE_STORE_BYTES, fitRecordWithinByteLimit, utf8ByteLength } from '../src/lib/diagnostics-format.js';

const encoder = new globalThis.TextEncoder();

function assertWithinUtf8Limit(serialized, maxBytes = MAX_SECURE_STORE_BYTES) {
  const actualBytes = encoder.encode(serialized).byteLength;
  assert.equal(utf8ByteLength(serialized), actualBytes);
  assert.ok(actualBytes <= maxBytes, `Expected <= ${maxBytes} UTF-8 bytes, got ${actualBytes}`);
  const parsed = JSON.parse(serialized);
  assert.equal(typeof parsed.message, 'string');
  assert.equal(typeof parsed.timestamp, 'string');
  assert.equal(typeof parsed.isFatal, 'boolean');
  assert.ok(parsed.stack === null || typeof parsed.stack === 'string');
  return parsed;
}

test('normal ASCII error is preserved intact and remains valid JSON within UTF-8 limit', () => {
  const serialized = fitRecordWithinByteLimit({
    message: 'TypeError: Cannot read properties of undefined (reading "display_name")',
    stack: 'at FriendsScreen (FriendsScreen.tsx:42:18)\nat renderWithHooks (ReactNativeRenderer.js:100:12)',
    timestamp: '2026-12-10T01:00:00.000Z',
    isFatal: true,
  });

  const parsed = assertWithinUtf8Limit(serialized);
  assert.equal(parsed.message, 'TypeError: Cannot read properties of undefined (reading "display_name")');
  assert.match(parsed.stack, /FriendsScreen\.tsx:42:18/);
  assert.equal(parsed.isFatal, true);
});

test('multi-byte Unicode error stays within UTF-8 byte limit without splitting surrogate pairs', () => {
  const emojiMessage = '🔥🚨 '.repeat(120) + 'कृपया पुनः प्रयास करें 漢字テスト';
  const unicodeStack = 'at プレイヤー画面 (友達🔥.tsx:12)\n'.repeat(120);
  const serialized = fitRecordWithinByteLimit({
    message: emojiMessage,
    stack: unicodeStack,
    timestamp: '2026-12-10T01:00:00.000Z',
    isFatal: false,
  });

  const parsed = assertWithinUtf8Limit(serialized);
  // Ensure no unpaired UTF-16 surrogates exist after truncation.
  assert.equal(/[\uD800-\uDFFF]/.test(parsed.message.replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g, '')), false);
  if (parsed.stack) {
    assert.equal(/[\uD800-\uDFFF]/.test(parsed.stack.replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g, '')), false);
  }
  assert.ok(parsed.message.length > 0);
});

test('very long stack trace is truncated while preserving error message and leading stack frames', () => {
  const longStack = Array.from(
    { length: 200 },
    (_, i) => `    at frame_${i} (src/features/rooms/LudoScene3D.tsx:${i + 1}:5)`,
  ).join('\n');
  const serialized = fitRecordWithinByteLimit({
    message: 'WebGL context lost during token animation',
    stack: longStack,
    timestamp: '2026-12-10T01:00:00.000Z',
    isFatal: true,
  });

  const parsed = assertWithinUtf8Limit(serialized);
  assert.equal(parsed.message, 'WebGL context lost during token animation');
  assert.ok(parsed.stack !== null && parsed.stack.includes('frame_0'));
  assert.ok(parsed.stack.endsWith('…'));
});

test('oversized serialized record with heavy JSON escaping stays strictly under UTF-8 byte limit', () => {
  // Quotes, backslashes, and control characters expand significantly when JSON-escaped.
  const escapedMessage = '"\\\n\u0000🔥'.repeat(300);
  const escapedStack = '"\\\n\t🚀'.repeat(400);
  const serialized = fitRecordWithinByteLimit(
    {
      message: escapedMessage,
      stack: escapedStack,
      timestamp: '2026-12-10T01:00:00.000Z',
      isFatal: true,
    },
    300,
  );

  const parsed = assertWithinUtf8Limit(serialized, 300);
  assert.equal(parsed.isFatal, true);
  assert.ok(parsed.message.length > 0);
});

test('utf8ByteLength matches TextEncoder byte length across ASCII and multi-byte strings', () => {
  const samples = ['', 'hello', 'café', 'नमस्ते', '漢字', '🎲🔥🏆', 'mixed "quotes" \\ slash \n 🚀'];
  for (const sample of samples) {
    assert.equal(utf8ByteLength(sample), encoder.encode(sample).byteLength);
  }
});
