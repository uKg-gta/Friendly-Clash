import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyPlayerAction,
  applyRoomAlarm,
  buildMatchResultPayload,
  connectPlayer,
  createRoomSnapshot,
  setPlayerReady,
  startMatch,
} from '../dist/index.js';

const HOST = { userId: 'u1', username: 'host', displayName: 'Host' };
const GUEST = { userId: 'u2', username: 'guest', displayName: 'Guest' };
const ZERO_RNG = () => 0;

test('Guess the Person room lifecycle: 2P lobby, secret selection, timeout auto-play, and match result', () => {
  let room = createRoomSnapshot({
    roomCode: 'gtproom123',
    matchId: '11111111-1111-4111-8111-111111111111',
    host: HOST,
    gameId: 'guess_the_person',
    turnTimerSeconds: 30,
  });
  assert.equal(room.maxPlayers, 2);
  assert.equal(room.ruleset, 'classic');

  room = connectPlayer(room, HOST, 1_000, false);
  room = connectPlayer(room, GUEST, 1_100, false);
  room = setPlayerReady(room, HOST.userId, true);
  room = setPlayerReady(room, GUEST.userId, true);
  room = startMatch(room, HOST.userId, 2_000, ZERO_RNG);
  assert.equal(room.phase, 'playing');

  // Host picks secret; guest times out and auto-selects secret
  room = applyPlayerAction(
    room,
    HOST.userId,
    { type: 'select_secret', characterId: 'aarav' },
    3_000,
    ZERO_RNG,
  ).snapshot;
  const alarmResult = applyRoomAlarm(room, (room.turnDeadlineAt ?? 0) + 100, ZERO_RNG);
  room = alarmResult.snapshot;
  assert.equal(alarmResult.changed, true);
  assert.equal(room.gameState?.phase, 'playing');

  // Host guesses 'aarav' (index 0, which ZERO_RNG selected for guest) -> wins!
  room = applyPlayerAction(
    room,
    HOST.userId,
    { type: 'guess_person', characterId: 'aarav' },
    40_000,
    ZERO_RNG,
  ).snapshot;
  assert.equal(room.phase, 'finished');

  const payload = buildMatchResultPayload(room, 'finished', 40_000, 'game_won');
  assert.equal(payload?.game, 'guess_the_person');
  assert.equal(payload?.resultSummary.winnerId, HOST.userId);
  assert.equal(payload?.players[0].won, true);
  assert.equal(payload?.players[0].stats.correctGuess, 1);
});

test('Darts room lifecycle: 2P lobby, 301 default, throw actions, timeout auto-play, and match result', () => {
  let room = createRoomSnapshot({
    roomCode: 'dartsrm123',
    matchId: '22222222-2222-4222-8222-222222222222',
    host: HOST,
    gameId: 'darts',
    ruleset: 'high_score',
    turnTimerSeconds: 30,
  });
  assert.equal(room.maxPlayers, 2);
  assert.equal(room.ruleset, 'high_score');

  room = connectPlayer(room, HOST, 1_000, false);
  room = connectPlayer(room, GUEST, 1_100, false);
  room = setPlayerReady(room, HOST.userId, true);
  room = setPlayerReady(room, GUEST.userId, true);
  room = startMatch(room, HOST.userId, 2_000, ZERO_RNG);

  // Play all 3 rounds using manual throws for Host and timeout auto-play for Guest
  let now = 3_000;
  for (let round = 0; round < 3; round += 1) {
    for (let d = 0; d < 3; d += 1) {
      room = applyPlayerAction(
        room,
        HOST.userId,
        { type: 'throw_dart', aimX: 0, aimY: -0.6, accuracy: 1 },
        now,
        ZERO_RNG,
      ).snapshot;
      now += 1_000;
    }
    const alarmResult = applyRoomAlarm(room, (room.turnDeadlineAt ?? now) + 100, ZERO_RNG);
    room = alarmResult.snapshot;
    now = (room.turnDeadlineAt ?? now) - 10_000;
  }

  assert.equal(room.phase, 'finished');
  const payload = buildMatchResultPayload(room, 'finished', 200_000, 'game_won');
  assert.equal(payload?.game, 'darts');
  assert.equal(payload?.resultSummary.ruleset, 'high_score');
  assert.equal(payload?.resultSummary.winnerId, HOST.userId);
  assert.equal(payload?.players[0].stats.triples, 9);
});
