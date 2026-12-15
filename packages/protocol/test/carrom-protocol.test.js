import test from 'node:test';
import assert from 'node:assert/strict';
import { carromGame } from '@friendly-clash/game-core';
import { parseCarromGameView, parseClientMessage } from '../dist/index.js';

test('parseClientMessage accepts Carrom shoot actions and freestyle ruleset, rejecting invalid payloads', () => {
  const validShoot = parseClientMessage({
    type: 'game_action',
    action: { type: 'shoot', strikerPos: 0.25, angle: -1.57, power: 0.8 },
  });
  assert.deepEqual(validShoot, {
    type: 'game_action',
    action: { type: 'shoot', strikerPos: 0.25, angle: -1.57, power: 0.8 },
  });

  assert.equal(
    parseClientMessage({
      type: 'game_action',
      action: { type: 'shoot', strikerPos: 1.5, angle: 0, power: 0.5 },
    }),
    null,
  );
  assert.equal(
    parseClientMessage({
      type: 'game_action',
      action: { type: 'shoot', strikerPos: 0, angle: 0, power: 0 },
    }),
    null,
  );

  const validOptions = parseClientMessage({
    type: 'set_options',
    maxPlayers: 4,
    turnTimerSeconds: 60,
    ruleset: 'freestyle',
  });
  assert.deepEqual(validOptions, {
    type: 'set_options',
    maxPlayers: 4,
    turnTimerSeconds: 60,
    ruleset: 'freestyle',
  });
});

test('parseCarromGameView validates CarromPublicView and rejects malformed snapshots', () => {
  const state = carromGame.createInitialState({
    players: [{ id: 'p1' }, { id: 'p2' }],
    ruleset: 'classic',
  });
  const view = carromGame.getPublicView(state, 'p1');

  const parsed = parseCarromGameView(view);
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    assert.equal(parsed.value.gameId, 'carrom');
    assert.equal(parsed.value.pieces.length, 19);
  }

  const invalid = parseCarromGameView({ gameId: 'ludo' });
  assert.equal(invalid.ok, false);
});
