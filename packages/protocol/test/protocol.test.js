import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PROTOCOL_VERSION,
  parseClientMessage,
  parseServerMessage,
  versionClientMessage,
  versionServerMessage,
} from '../dist/index.js';

test('client messages are versioned and runtime validated', () => {
  const valid = versionClientMessage({ type: 'game_action', action: { type: 'move_token', tokenIndex: 3 } });
  assert.equal(parseClientMessage(valid).ok, true);
  assert.deepEqual(
    parseClientMessage({
      version: PROTOCOL_VERSION,
      type: 'game_action',
      action: { type: 'move_token', tokenIndex: 4 },
    }),
    { ok: false, reason: 'invalid' },
  );
  assert.deepEqual(parseClientMessage({ version: PROTOCOL_VERSION - 1, type: 'sync' }), {
    ok: false,
    reason: 'stale_version',
    receivedVersion: PROTOCOL_VERSION - 1,
  });
  assert.deepEqual(parseClientMessage({ type: 'sync' }), { ok: false, reason: 'invalid' });
});

test('server messages validate required payload fields and detect stale versions', () => {
  const valid = versionServerMessage({ type: 'room_error', payload: { code: 'ROOM_FULL', message: 'Room is full.' } });
  assert.equal(parseServerMessage(valid).ok, true);
  assert.deepEqual(parseServerMessage({ version: PROTOCOL_VERSION, type: 'turn_timer', payload: { enabled: true } }), {
    ok: false,
    reason: 'invalid',
  });
  assert.deepEqual(parseServerMessage({ version: PROTOCOL_VERSION + 1, type: 'authenticated', roomCode: 'abc' }), {
    ok: false,
    reason: 'stale_version',
    receivedVersion: PROTOCOL_VERSION + 1,
  });
});

test('server can explicitly request resync after a stale client message', () => {
  const message = versionServerMessage({
    type: 'resync_required',
    payload: { expectedVersion: PROTOCOL_VERSION, receivedVersion: 0 },
  });
  assert.deepEqual(parseServerMessage(message), {
    ok: true,
    value: { type: 'resync_required', payload: { expectedVersion: PROTOCOL_VERSION, receivedVersion: 0 } },
  });
});
