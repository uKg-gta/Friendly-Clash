import test from 'node:test';
import assert from 'node:assert/strict';
import { scribbleGame } from '@friendly-clash/game-core';
import { parseClientMessage, parseScribbleGameView } from '../dist/index.js';

test('parseClientMessage parses Scribble options and actions while rejecting malformed payloads', () => {
  assert.deepEqual(
    parseClientMessage({
      type: 'set_options',
      maxPlayers: 8,
      turnTimerSeconds: 60,
      ruleset: 'indian_mix',
      allowSpectators: true,
    }),
    {
      type: 'set_options',
      maxPlayers: 8,
      turnTimerSeconds: 60,
      ruleset: 'indian_mix',
      allowSpectators: true,
    },
  );

  assert.deepEqual(
    parseClientMessage({
      type: 'game_action',
      action: { type: 'choose_word', wordIndex: 2 },
    }),
    {
      type: 'game_action',
      action: { type: 'choose_word', wordIndex: 2 },
    },
  );

  assert.equal(
    parseClientMessage({
      type: 'game_action',
      action: { type: 'choose_word', wordIndex: 3 },
    }),
    null,
  );

  assert.deepEqual(
    parseClientMessage({
      type: 'game_action',
      action: {
        type: 'draw_stroke',
        stroke: {
          id: 'stroke-1',
          color: '#EF4444',
          width: 6,
          points: [
            [0.1, 0.2],
            [0.3, 0.4],
          ],
        },
      },
    }),
    {
      type: 'game_action',
      action: {
        type: 'draw_stroke',
        stroke: {
          id: 'stroke-1',
          color: '#ef4444',
          width: 6,
          points: [
            [0.1, 0.2],
            [0.3, 0.4],
          ],
        },
      },
    },
  );

  assert.equal(
    parseClientMessage({
      type: 'game_action',
      action: {
        type: 'draw_stroke',
        stroke: { id: 'bad', color: 'red', width: 6, points: [[0.1, 0.2]] },
      },
    }),
    null,
  );

  assert.deepEqual(parseClientMessage({ type: 'game_action', action: { type: 'undo_stroke' } }), {
    type: 'game_action',
    action: { type: 'undo_stroke' },
  });
  assert.deepEqual(parseClientMessage({ type: 'game_action', action: { type: 'clear_canvas' } }), {
    type: 'game_action',
    action: { type: 'clear_canvas' },
  });
  assert.deepEqual(parseClientMessage({ type: 'game_action', action: { type: 'advance_turn' } }), {
    type: 'game_action',
    action: { type: 'advance_turn' },
  });
  assert.deepEqual(parseClientMessage({ type: 'game_action', action: { type: 'submit_guess', text: '  samosa  ' } }), {
    type: 'game_action',
    action: { type: 'submit_guess', text: 'samosa' },
  });
  assert.equal(parseClientMessage({ type: 'game_action', action: { type: 'submit_guess', text: '   ' } }), null);
});

test('parseScribbleGameView validates real engine views and rejects invalid shapes', () => {
  const state = scribbleGame.createInitialState({
    players: [{ id: 'p1' }, { id: 'p2' }],
    ruleset: 'indian_mix',
    rng: () => 0.2,
  });
  const view = scribbleGame.getPublicView(state, 'p1');
  const parsed = parseScribbleGameView(view);
  assert.equal(parsed.ok, true);

  const bad = parseScribbleGameView({ ...view, gameId: 'ludo' });
  assert.equal(bad.ok, false);
});
