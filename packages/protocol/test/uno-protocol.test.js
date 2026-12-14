import test from 'node:test';
import assert from 'node:assert/strict';
import { parseClientMessage, parseUnoGameView } from '../dist/index.js';

test('parseClientMessage validates UNO game actions and 2-10 player options', () => {
  assert.deepEqual(parseClientMessage({ type: 'game_action', action: { type: 'draw_card' } }), {
    type: 'game_action',
    action: { type: 'draw_card' },
  });
  assert.deepEqual(parseClientMessage({ type: 'game_action', action: { type: 'pass_turn' } }), {
    type: 'game_action',
    action: { type: 'pass_turn' },
  });
  assert.deepEqual(parseClientMessage({ type: 'game_action', action: { type: 'play_card', cardId: 'red-5-0' } }), {
    type: 'game_action',
    action: { type: 'play_card', cardId: 'red-5-0' },
  });
  assert.deepEqual(
    parseClientMessage({
      type: 'game_action',
      action: { type: 'play_card', cardId: 'wild-0', chosenColor: 'blue' },
    }),
    {
      type: 'game_action',
      action: { type: 'play_card', cardId: 'wild-0', chosenColor: 'blue' },
    },
  );

  // Invalid wild color or empty cardId rejected
  assert.equal(
    parseClientMessage({ type: 'game_action', action: { type: 'play_card', cardId: 'wild-0', chosenColor: 'purple' } }),
    null,
  );
  assert.equal(parseClientMessage({ type: 'game_action', action: { type: 'play_card', cardId: '' } }), null);

  // Up to 10 players allowed in protocol; 11 rejected
  assert.deepEqual(parseClientMessage({ type: 'set_options', maxPlayers: 10, turnTimerSeconds: 45 }), {
    type: 'set_options',
    maxPlayers: 10,
    turnTimerSeconds: 45,
  });
  assert.equal(parseClientMessage({ type: 'set_options', maxPlayers: 11, turnTimerSeconds: 45 }), null);
});

test('parseUnoGameView accepts valid UNO payloads and rejects malformed ones', () => {
  const valid = {
    gameId: 'uno',
    viewerPlayerId: 'user-1',
    players: [
      { id: 'user-1', cardCount: 7, hasUno: false, stats: {} },
      { id: 'user-2', cardCount: 7, hasUno: false, stats: {} },
    ],
    viewerHand: [{ id: 'red-5-0', color: 'red', value: '5' }],
    legalCardIds: ['red-5-0'],
    canDraw: true,
    canPass: false,
    drawnCardId: null,
    topDiscard: { id: 'red-2-0', color: 'red', value: '2' },
    discardCount: 1,
    drawPileCount: 93,
    activeColor: 'red',
    direction: 1,
    currentPlayerId: 'user-1',
    phase: 'awaiting_play',
    pendingDraw: null,
    winnerId: null,
  };

  assert.equal(parseUnoGameView(valid).ok, true);
  assert.equal(parseUnoGameView({ ...valid, viewerPlayerId: null, viewerHand: [] }).ok, true);
  assert.equal(parseUnoGameView({ ...valid, gameId: 'ludo' }).ok, false);
  assert.equal(parseUnoGameView({ ...valid, activeColor: 'orange' }).ok, false);
  assert.equal(parseUnoGameView({ ...valid, direction: 2 }).ok, false);
});
