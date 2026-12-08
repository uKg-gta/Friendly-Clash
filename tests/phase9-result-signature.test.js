import test from 'node:test';
import assert from 'node:assert/strict';
import { signResultRequest, verifyResultRequest } from '../supabase/functions/record-match-result/signature.ts';

const secret = 'friendly-clash-test-signing-secret-that-is-long-enough';
const body = JSON.stringify({ matchId: '00000000-0000-4000-8000-000000000001', status: 'finished' });

test('accepts a correctly signed result request inside the replay window', async () => {
  const now = 1_800_000_000;
  const timestamp = String(now);
  const requestId = '00000000-0000-4000-8000-000000000001';
  const signature = await signResultRequest(secret, timestamp, requestId, body);
  assert.equal(await verifyResultRequest(secret, timestamp, requestId, body, signature, now), true);
});

test('rejects a body changed after signing', async () => {
  const now = 1_800_000_000;
  const timestamp = String(now);
  const requestId = '00000000-0000-4000-8000-000000000001';
  const signature = await signResultRequest(secret, timestamp, requestId, body);
  assert.equal(await verifyResultRequest(secret, timestamp, requestId, body + ' ', signature, now), false);
});

test('rejects a request outside the five-minute replay window', async () => {
  const timestamp = '1800000000';
  const requestId = '00000000-0000-4000-8000-000000000001';
  const signature = await signResultRequest(secret, timestamp, requestId, body);
  assert.equal(await verifyResultRequest(secret, timestamp, requestId, body, signature, 1_800_000_301), false);
});

test('rejects a request id changed after signing and malformed signatures', async () => {
  const now = 1_800_000_000;
  const timestamp = String(now);
  const requestId = '00000000-0000-4000-8000-000000000001';
  const signature = await signResultRequest(secret, timestamp, requestId, body);
  assert.equal(await verifyResultRequest(secret, timestamp, '00000000-0000-4000-8000-000000000002', body, signature, now), false);
  assert.equal(await verifyResultRequest(secret, timestamp, requestId, body, 'bad-signature', now), false);
});
