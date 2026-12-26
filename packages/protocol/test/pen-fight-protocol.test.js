import assert from 'node:assert/strict';
import test from 'node:test';
import { penFightGame } from '@friendly-clash/game-core';
import { parseClientMessage, parsePenFightGameView } from '../dist/index.js';

test('parseClientMessage accepts Pen Fight actions and rulesets and rejects invalid payloads', () => {
  assert.deepEqual(
    parseClientMessage({ type: 'set_options', maxPlayers: 4, turnTimerSeconds: 45, ruleset: 'best_of_5' }),
    {
      type: 'set_options',
      maxPlayers: 4,
      turnTimerSeconds: 45,
      ruleset: 'best_of_5',
    },
  );
  assert.deepEqual(
    parseClientMessage({
      type: 'game_action',
      action: { type: 'flick_pen', contactOffset: -0.75, angle: 0.4, power: 0.85 },
    }),
    {
      type: 'game_action',
      action: { type: 'flick_pen', contactOffset: -0.75, angle: 0.4, power: 0.85 },
    },
  );
  assert.deepEqual(
    parseClientMessage({
      type: 'game_action',
      action: { type: 'select_pen_skin', skin: 'fountain' },
    }),
    {
      type: 'game_action',
      action: { type: 'select_pen_skin', skin: 'fountain' },
    },
  );

  // Reject out-of-range contactOffset, power, or unknown skin
  assert.equal(
    parseClientMessage({
      type: 'game_action',
      action: { type: 'flick_pen', contactOffset: 1.5, angle: 0, power: 0.5 },
    }),
    null,
  );
  assert.equal(
    parseClientMessage({
      type: 'game_action',
      action: { type: 'flick_pen', contactOffset: 0, angle: 0, power: 0.01 },
    }),
    null,
  );
  assert.equal(
    parseClientMessage({
      type: 'game_action',
      action: { type: 'select_pen_skin', skin: 'laser_pen' },
    }),
    null,
  );
});

test('parsePenFightGameView validates public Pen Fight views', () => {
  const state = penFightGame.createInitialState({
    players: [{ id: 'p1' }, { id: 'p2' }, { id: 'p3' }],
    ruleset: 'best_of_3',
  });
  const view = penFightGame.getPublicView(state, 'p1');
  const parsed = parsePenFightGameView(view);
  assert.equal(parsed.ok, true);
  assert.equal(parsePenFightGameView({ gameId: 'pen_fight' }).ok, false);
});
