import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyPlayerAction,
  applyRoomAlarm,
  buildMatchResultPayload,
  connectPlayer,
  createRoomSnapshot,
  getSpectatorPublicView,
  setPlayerReady,
  startMatch,
} from '../dist/index.js';

const HOST = { userId: 'u1', username: 'host', displayName: 'Host' };
const GUEST = { userId: 'u2', username: 'guest', displayName: 'Guest' };
const THIRD = { userId: 'u3', username: 'third', displayName: 'Third' };
const ZERO_RNG = () => 0;

test('Pen Fight room lifecycle: 2P best_of_3 lobby, skin selection, timeout nudge, and match result', () => {
  let room = createRoomSnapshot({
    roomCode: 'penrm1234',
    matchId: '33333333-3333-4333-8333-333333333333',
    host: HOST,
    gameId: 'pen_fight',
    maxPlayers: 3,
    ruleset: 'best_of_3',
    turnTimerSeconds: 30,
  });
  assert.equal(room.maxPlayers, 3);
  assert.equal(room.ruleset, 'best_of_3');

  room = connectPlayer(room, HOST, 1_000, false);
  room = connectPlayer(room, GUEST, 1_100, false);
  room = setPlayerReady(room, HOST.userId, true);
  room = setPlayerReady(room, GUEST.userId, true);
  room = startMatch(room, HOST.userId, 2_000, ZERO_RNG);
  assert.equal(room.phase, 'playing');

  // Cosmetic skin change does not consume turn or reset deadline
  const initialDeadline = room.turnDeadlineAt;
  const skinRes = applyPlayerAction(
    room,
    GUEST.userId,
    { type: 'select_pen_skin', skin: 'heavy_metal' },
    2_500,
    ZERO_RNG,
  );
  room = skinRes.snapshot;
  assert.equal(room.turnDeadlineAt, initialDeadline);
  assert.equal(skinRes.events[0]?.type, 'pen_skin_selected');

  // Spectator view works cleanly
  const spectatorView = getSpectatorPublicView(room, 'spec1');
  assert.equal(spectatorView?.gameId, 'pen_fight');

  // Timeout triggers safe nudge toward desk center and advances turn
  const alarmResult = applyRoomAlarm(room, (room.turnDeadlineAt ?? 0) + 100, ZERO_RNG);
  room = alarmResult.snapshot;
  assert.equal(alarmResult.changed, true);
  assert.equal(alarmResult.timedOutPlayerId, HOST.userId);
  assert.equal(room.gameState?.gameId, 'pen_fight');

  // Drive guest to self-fall twice to finish best_of_3 cleanly and verify competitive result payload
  let guard = 0;
  while (room.phase === 'playing' && guard < 12) {
    guard += 1;
    const state = room.gameState;
    if (!state || state.gameId !== 'pen_fight') break;
    const activeId = state.players[state.currentPlayerIndex]?.id;
    const activePen = state.pens.find((pen) => pen.playerId === activeId);
    if (!activeId || !activePen) break;
    if (activeId === HOST.userId) {
      // Host nudges safely toward center
      room = applyPlayerAction(
        room,
        HOST.userId,
        {
          type: 'flick_pen',
          contactOffset: 0,
          angle: Math.atan2(-activePen.y, -activePen.x),
          power: 0.12,
        },
        40_000 + guard * 1_000,
        ZERO_RNG,
      ).snapshot;
    } else {
      // Guest flicks straight off the right edge
      room = applyPlayerAction(
        room,
        GUEST.userId,
        { type: 'flick_pen', contactOffset: 0, angle: 0, power: 1 },
        40_000 + guard * 1_000,
        ZERO_RNG,
      ).snapshot;
    }
  }

  assert.equal(room.phase, 'finished');
  const payload = buildMatchResultPayload(room, 'finished', 60_000, 'game_won');
  assert.equal(payload?.game, 'pen_fight');
  assert.equal(payload?.resultSummary.winnerId, HOST.userId);
  assert.equal(payload?.resultSummary.ruleset, 'best_of_3');
  assert.equal(payload?.players[0]?.won, true);
  assert.equal(payload?.players[0]?.stats.roundsWon, 2);
});

test('Pen Fight supports 3-player rooms cleanly', () => {
  let room = createRoomSnapshot({
    roomCode: 'pen3p1234',
    matchId: '44444444-4444-4444-8444-444444444444',
    host: HOST,
    gameId: 'pen_fight',
    maxPlayers: 3,
    ruleset: 'best_of_5',
  });
  room = connectPlayer(room, HOST, 1_000, false);
  room = connectPlayer(room, GUEST, 1_100, false);
  room = connectPlayer(room, THIRD, 1_200, false);
  room = setPlayerReady(room, HOST.userId, true);
  room = setPlayerReady(room, GUEST.userId, true);
  room = setPlayerReady(room, THIRD.userId, true);
  room = startMatch(room, HOST.userId, 2_000, ZERO_RNG);
  assert.equal(room.phase, 'playing');
  assert.equal(room.gameState?.gameId, 'pen_fight');
  if (room.gameState?.gameId === 'pen_fight') {
    assert.equal(room.gameState.targetWins, 3);
    assert.equal(room.gameState.pens.length, 3);
  }
});
