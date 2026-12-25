import test from 'node:test';
import assert from 'node:assert/strict';
import {
  RoomRuleError,
  applyPlayerAction,
  applyRoomAlarm,
  buildMatchResultPayload,
  connectPlayer,
  createRoomSnapshot,
  disconnectPlayer,
  getLobbyView,
  getPlayerPublicView,
  getSpectatorPublicView,
  setPlayerReady,
  setRoomOptions,
  startMatch,
} from '../dist/index.js';

function makeIdentity(index) {
  return {
    userId: `u${index}`,
    username: `player_${index}`,
    displayName: `Player ${index}`,
  };
}

function makeRng() {
  let state = 19;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

test('Truth or Dare room supports up to 10 players, defaults spectators off and no timer, and skips competitive results', () => {
  const rng = makeRng();
  let room = createRoomSnapshot({
    roomCode: 'tod0000001',
    host: makeIdentity(1),
    gameId: 'truth_or_dare',
    maxPlayers: 10,
    todIntensity: 'medium',
  });

  const lobby = getLobbyView(room);
  assert.equal(lobby.gameId, 'truth_or_dare');
  assert.equal(lobby.ruleset, 'round_robin');
  assert.equal(lobby.turnTimerSeconds, 0);
  assert.equal(lobby.allowSpectators, false);
  assert.equal(lobby.todIntensity, 'medium');

  for (let i = 1; i <= 10; i += 1) {
    room = connectPlayer(room, makeIdentity(i), 1_000, false);
    room = setPlayerReady(room, `u${i}`, true);
  }
  assert.equal(room.players.length, 10);

  room = setRoomOptions(room, 'u1', 10, 60, { todIntensity: 'spicy' });
  assert.equal(room.turnTimerSeconds, 0);
  assert.equal(room.todIntensity, 'spicy');

  room = startMatch(room, 'u1', 2_000, rng);
  assert.equal(room.phase, 'playing');
  assert.equal(room.turnDeadlineAt, null);

  // Timeout alarm never auto-skips Truth or Dare
  const alarmResult = applyRoomAlarm(room, 999_999, rng);
  assert.equal(alarmResult.timedOutPlayerId, null);
  assert.equal(alarmResult.snapshot.turnDeadlineAt, null);

  // Draw, answer, verify spectator privacy, disconnect & reconnect
  let step = applyPlayerAction(room, 'u1', { type: 'choose_prompt_type', promptType: 'truth' }, 3_000, rng);
  room = step.snapshot;
  const promptId = room.gameState.currentPrompt.id;
  step = applyPlayerAction(
    room,
    'u1',
    { type: 'submit_answer', text: 'Seated only response', expectedPromptId: promptId },
    3_500,
    rng,
  );
  room = step.snapshot;

  assert.equal(getPlayerPublicView(room, 'u2').currentAnswer.text, 'Seated only response');
  assert.equal(getSpectatorPublicView(room, 'spec-1').currentAnswer.text, null);
  assert.equal(getSpectatorPublicView(room, 'spec-1').currentAnswer.hidden, true);

  room = disconnectPlayer(room, 'u1', 4_000, false);
  assert.equal(room.players[0].connected, false);
  room = connectPlayer(room, makeIdentity(1), 5_000, false);
  assert.equal(room.players[0].connected, true);
  assert.equal(getPlayerPublicView(room, 'u1').currentPrompt.id, promptId);

  // Ending session marks finished and returns null from buildMatchResultPayload
  room = applyPlayerAction(room, 'u1', { type: 'end_session' }, 6_000, rng).snapshot;
  assert.equal(room.phase, 'finished');
  assert.equal(buildMatchResultPayload(room, 'finished', 6_000, 'host_ended'), null);
});

test('Truth or Dare room rejects invalid options and unauthorized actions', () => {
  const room = createRoomSnapshot({
    roomCode: 'tod0000002',
    host: makeIdentity(1),
    gameId: 'truth_or_dare',
  });
  assert.throws(
    () =>
      createRoomSnapshot({ roomCode: 'todbad0001', host: makeIdentity(1), gameId: 'truth_or_dare', maxPlayers: 11 }),
    (err) => err instanceof RoomRuleError && err.code === 'INVALID_ROOM_OPTIONS',
  );
  assert.throws(
    () => setRoomOptions(room, 'u2', 4, 0, { todIntensity: 'spicy' }),
    (err) => err instanceof RoomRuleError,
  );
});
