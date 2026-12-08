import test from 'node:test';
import assert from 'node:assert/strict';
import { readBoundedBody } from '../supabase/functions/record-match-result/body.ts';

test('reads a request body at the exact configured byte limit', async () => {
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode('1234'));
      controller.close();
    },
  });
  assert.deepEqual(await readBoundedBody(stream, null, 4), { ok: true, body: '1234' });
});

test('rejects a streamed body as soon as it crosses the byte limit', async () => {
  let cancelled = false;
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode('1234'));
      controller.enqueue(new TextEncoder().encode('5'));
    },
    cancel() {
      cancelled = true;
    },
  });
  assert.deepEqual(await readBoundedBody(stream, null, 4), { ok: false, reason: 'too_large' });
  assert.equal(cancelled, true);
});

test('rejects an oversized Content-Length before reading the stream', async () => {
  let pulled = false;
  const stream = new ReadableStream({
    pull(controller) {
      pulled = true;
      controller.enqueue(new TextEncoder().encode('x'));
      controller.close();
    },
  }, { highWaterMark: 0 });
  assert.deepEqual(await readBoundedBody(stream, '32769', 32768), { ok: false, reason: 'too_large' });
  assert.equal(pulled, false);
});

test('rejects malformed lengths and invalid UTF-8', async () => {
  assert.deepEqual(await readBoundedBody(null, '3.5', 10), { ok: false, reason: 'invalid' });
  const invalidUtf8 = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array([0xff]));
      controller.close();
    },
  });
  assert.deepEqual(await readBoundedBody(invalidUtf8, null, 10), { ok: false, reason: 'invalid' });
});
