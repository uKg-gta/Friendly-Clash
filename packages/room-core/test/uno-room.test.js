import test from 'node:test';
import assert from 'node:assert/strict';
import {
  RoomRuleError,
  applyPlayerAction,
  applyRoomAlarm,
  buildMatchResultPayload,
  connectPlayer,
  createRoomSnapshot,
  getLobbyView,
  getPlayerPublicView,
  getSpectatorPublicView,
  setPlayerReady,
  setRoomOptions,
  startMatch,
} from '../dist/index.js';

function makeSeededRng(seed = 77) {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function identity(n) {
  return { userId: `user-${n}`, username: `u${n}`, displayName: `Player ${n}` };
}

test('UNO rooms support up to 10 players while Ludo rooms stay capped at 4', () => {
  assert.throws(
    () => createRoomSnapshot({ roomCode: 'ludo000001', host: identity(1), gameId: 'ludo', maxPlayers: 6 }),
    (err) => err instanceof RoomRuleError && err.code === 'INVALID_ROOM_OPTIONS',
  );

  let room = createRoomSnapshot({ roomCode: 'uno0000001', host: identity(1), gameId: 'uno', maxPlayers: 8 });
  assert.equal(getLobbyView(room).gameId, 'uno');
  assert.equal(getLobbyView(room).maxPlayers, 8);

  room = connectPlayer(room, identity(1), 1_000, false);
  for (let i = 2; i <= 8; i += 1) {
    room = connectPlayer(room, identity(i), 1_000, false);
  }
  assert.equal(room.players.length, 8);

  room = setRoomOptions(room, 'user-1', 10, 45, { allowSpectators: true });
  assert.equal(room.maxPlayers, 10);
});

test('UNO room lifecycle isolates per-player hands, rejects Ludo actions, and builds UNO results', () => {
  const rng = makeSeededRng(123);
  let room = createRoomSnapshot({
    roomCode: 'uno0000002',
    matchId: '11111111-1111-4111-8111-111111111111',
    host: identity(1),
    gameId: 'uno',
    maxPlayers: 4,
    turnTimerSeconds: 30,
  });

  for (let i = 1; i <= 3; i += 1) {
    room = connectPlayer(room, identity(i), 1_000, false);
    room = setPlayerReady(room, `user-${i}`, true);
  }

  room = startMatch(room, 'user-1', 2_000, rng);
  assert.equal(room.phase, 'playing');
  assert.equal(room.turnDeadlineAt, 32_000);

  // Per-player view isolation: each player sees only their own hand; spectator sees none
  const p1View = getPlayerPublicView(room, 'user-1');
  const p2View = getPlayerPublicView(room, 'user-2');
  const specView = getSpectatorPublicView(room, 'spectator-1');

  assert.equal(p1View.gameId, 'uno');
  assert.equal(p1View.viewerHand.length, 7);
  assert.equal(p2View.viewerHand.length, 7);
  assert.equal(specView.viewerHand.length, 0);
  assert.equal(specView.viewerPlayerId, null);

  const p1Json = JSON.stringify(p1View);
  for (const hidden of p2View.viewerHand) {
    assert.equal(p1Json.includes(hidden.id), false);
  }

  // Ludo actions are rejected in an UNO room
  assert.throws(() => applyPlayerAction(room, 'user-1', { type: 'roll' }, 3_000, rng));

  // Turn timeout auto-plays cleanly and advances the turn
  const alarm = applyRoomAlarm(room, 35_000, rng);
  assert.equal(alarm.changed, true);
  assert.equal(alarm.timedOutPlayerId, 'user-1');
  assert.notEqual(getPlayerPublicView(alarm.snapshot, 'user-2').currentPlayerId, 'user-1');

  // Play through to completion and verify MatchResultPayload
  let current = alarm.snapshot;
  let guard = 0;
  while (current.phase === 'playing' && guard < 1_000) {
    const view = getPlayerPublicView(current, current.gameState.players[current.gameState.currentPlayerIndex].id);
    const activeId = view.currentPlayerId;
    let action;
    if (view.legalCardIds.length > 0) {
      const cardId = view.legalCardIds[0];
      const card = view.viewerHand.find((c) => c.id === cardId);
      action =
        card.color === 'wild' ? { type: 'play_card', cardId, chosenColor: 'red' } : { type: 'play_card', cardId };
    } else if (view.canPass) {
      action = { type: 'pass_turn' };
    } else {
      action = { type: 'draw_card' };
    }
    current = applyPlayerAction(current, activeId, action, 40_000 + guard * 1_000, rng).snapshot;
    guard += 1;
  }

  assert.equal(current.phase, 'finished');
  const payload = buildMatchResultPayload(current, 'finished', current.endedAt, 'game_won');
  assert.ok(payload);
  assert.equal(payload.game, 'uno');
  assert.ok(payload.resultSummary.winnerId);
  assert.equal(payload.players.filter((p) => p.won).length, 1);
  assert.equal(payload.players.find((p) => p.won).placement, 1);
});
