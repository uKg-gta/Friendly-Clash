import test from 'node:test';
import assert from 'node:assert/strict';
import { getLudoSpectatorView, ludoGame } from '@friendly-clash/game-core';
import { parseClientMessage, parseLudoGameView } from '../dist/index.js';

test('accepts every supported client message shape', () => {
  const messages = [
    { type: 'sync' },
    { type: 'ready', ready: true },
    { type: 'set_options', maxPlayers: 4, turnTimerSeconds: 60 },
    { type: 'set_options', maxPlayers: 2, turnTimerSeconds: 30, ruleset: 'quick_clash', allowSpectators: false },
    { type: 'start' },
    { type: 'game_action', action: { type: 'roll' } },
    { type: 'game_action', action: { type: 'move_token', tokenIndex: 3 } },
    { type: 'leave_room' },
    { type: 'send_chat', text: 'Hello friends' },
    { type: 'send_reaction', emoji: '👏' },
    { type: 'send_sticker', stickerId: 'oh_nice' },
    { type: 'send_interaction', interaction: 'wave', targetPlayerId: 'player-2' },
    { type: 'set_mute', targetUserId: 'player-2', muted: true },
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
    { type: 'set_options', maxPlayers: 11, turnTimerSeconds: 60 },
    { type: 'set_options', maxPlayers: 2, turnTimerSeconds: 15 },
    { type: 'set_options', maxPlayers: Number.NaN, turnTimerSeconds: 30 },
    { type: 'set_options', maxPlayers: 2.5, turnTimerSeconds: 30 },
    { type: 'set_options', maxPlayers: 4, turnTimerSeconds: 60, ruleset: 'blitz' },
    { type: 'set_options', maxPlayers: 4, turnTimerSeconds: 60, allowSpectators: 'no' },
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

function createInitialLudoState() {
  return ludoGame.createInitialState({
    players: [
      { id: 'player-1', color: 'red' },
      { id: 'player-2', color: 'green' },
    ],
  });
}

test('accepts the real Ludo public view generated for a seated player', () => {
  const view = ludoGame.getPublicView(createInitialLudoState(), 'player-1');
  const parsed = parseLudoGameView(view);

  assert.equal(parsed.ok, true, parsed.ok ? undefined : parsed.message);
  if (parsed.ok) {
    assert.equal(parsed.value.viewerPlayerId, 'player-1');
    assert.equal(parsed.value.players.length, 2);
  }
});

test('accepts spectator views with a null or omitted viewerPlayerId', () => {
  const spectatorView = getLudoSpectatorView(createInitialLudoState(), 'spectator-1');
  const { viewerPlayerId: _viewerPlayerId, ...withoutViewerPlayerId } = spectatorView;
  const compatibleViews = [{ ...spectatorView, viewerPlayerId: null }, withoutViewerPlayerId];

  for (const view of compatibleViews) {
    const parsed = parseLudoGameView(view);
    assert.equal(parsed.ok, true, parsed.ok ? undefined : parsed.message);
  }
});

test('accepts a finished Ludo public view generated from terminal game state', () => {
  const initial = createInitialLudoState();
  const finishedState = {
    ...initial,
    tokens: [
      [56, 56, 56, 56],
      [-1, -1, -1, -1],
    ],
    phase: 'finished',
    winnerId: 'player-1',
  };
  const finishedView = ludoGame.getPublicView(finishedState, 'player-1');
  const parsed = parseLudoGameView(finishedView);

  assert.equal(parsed.ok, true, parsed.ok ? undefined : parsed.message);
  if (parsed.ok) {
    assert.equal(parsed.value.phase, 'finished');
    assert.equal(parsed.value.winnerId, 'player-1');
  }
});

test('rejects malformed social intents at the protocol boundary', () => {
  for (const message of [
    { type: 'send_chat' },
    { type: 'send_chat', text: 42 },
    { type: 'send_reaction', emoji: 1 },
    { type: 'send_sticker', stickerId: '' },
    { type: 'send_sticker', stickerId: 1 },
    { type: 'send_interaction', interaction: 'dance', targetPlayerId: 'player-2' },
    { type: 'send_interaction', interaction: 'wave', targetPlayerId: '' },
    { type: 'set_mute', targetUserId: 'player-2', muted: 'yes' },
  ])
    assert.equal(parseClientMessage(message), null);
});
