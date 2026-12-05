import test from 'node:test';
import assert from 'node:assert/strict';
import { parseClientMessage } from '../dist/index.js';

test('accepts every supported client message shape', () => {
  const messages = [
    { type: 'sync' },
    { type: 'ready', ready: true },
    { type: 'set_options', maxPlayers: 4, turnTimerSeconds: 60 },
    { type: 'start' },
    { type: 'game_action', action: { type: 'roll' } },
    { type: 'game_action', action: { type: 'move_token', tokenIndex: 3 } },
    { type: 'leave_room' },
  ];
  for (const message of messages) assert.deepEqual(parseClientMessage(message), message);
});

test('rejects primitives, arrays, missing fields and unknown message types', () => {
  for (const value of [null, undefined, false, 0, 'sync', [], {}, { type: 'unknown' }]) {
    assert.equal(parseClientMessage(value), null);
  }
  assert.equal(parseClientMessage({ type: 'ready' }), null);
  assert.equal(parseClientMessage({ type: 'ready', ready: 'yes' }), null);
});

test('rejects unsupported room option values at the protocol boundary', () => {
  for (const message of [
    { type: 'set_options', maxPlayers: 5, turnTimerSeconds: 60 },
    { type: 'set_options', maxPlayers: 2, turnTimerSeconds: 15 },
    { type: 'set_options', maxPlayers: Number.NaN, turnTimerSeconds: 30 },
    { type: 'set_options', maxPlayers: 2.5, turnTimerSeconds: 30 },
  ]) {
    assert.equal(parseClientMessage(message), null);
  }
});

test('rejects malformed game actions and token indexes outside the four token slots', () => {
  for (const action of [
    null,
    {},
    { type: 'roll', tokenIndex: 0 },
    { type: 'move_token', tokenIndex: -1 },
    { type: 'move_token', tokenIndex: 4 },
    { type: 'move_token', tokenIndex: 1.2 },
    { type: 'move_token', tokenIndex: Number.POSITIVE_INFINITY },
  ]) {
    assert.equal(parseClientMessage({ type: 'game_action', action }), null);
  }
});
