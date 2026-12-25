import assert from 'node:assert/strict';
import test from 'node:test';

import {
  applyPlayerAction,
  applyRoomAlarm,
  buildMatchResultPayload,
  connectPlayer,
  createRoomSnapshot,
  disconnectPlayer,
  getLobbyView,
  getPlayerPublicView,
  getSpectatorPublicView,
  getTruthOrDareRuleError,
  setPlayerReady,
  setRoomOptions,
  startMatch,
} from '../dist/index.js';

function createRng(seed = 101) {
  let s = seed >>> 0;
  return () => {
    s = (1664525 * s + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

const host = { userId: 'u-host', username: 'host', displayName: 'Host' };
const guest = { userId: 'u-guest', username: 'guest', displayName: 'Guest' };

test('Truth or Dare room creation defaults, options validation, and 10-player capacity', () => {
  const room = createRoomSnapshot({
    roomCode: 'TOD123',
    host,
    gameId: 'truth_or_dare',
  });
  assert.equal(room.gameId, 'truth_or_dare');
  assert.equal(room.maxPlayers, 2);
  assert.equal(room.turnTimerSeconds, 0);
  assert.equal(room.ruleset, 'round_robin');
  assert.equal(room.allowSpectators, false);
  assert.equal(room.intensity, 'all');

  const lobby = getLobbyView(room);
  assert.equal(lobby.gameId, 'truth_or_dare');
  assert.equal(lobby.intensity, 'all');

  // Rejects conversation-only 'deep' intensity
  assert.throws(() =>
    createRoomSnapshot({
      roomCode: 'TODBAD',
      host,
      gameId: 'truth_or_dare',
      intensity: 'deep',
    }),
  );

  // Host can update maxPlayers up to 10 and intensity to spicy
  const updated = setRoomOptions(room, host.userId, 10, 60, {
    ruleset: 'round_robin',
    allowSpectators: true,
    intensity: 'spicy',
  });
  assert.equal(updated.maxPlayers, 10);
  assert.equal(updated.turnTimerSeconds, 0);
  assert.equal(updated.allowSpectators, true);
  assert.equal(updated.intensity, 'spicy');

  // Connect 9 more players (total 10)
  let tenRoom = connectPlayer(updated, host, 1_000, false);
  for (let i = 2; i <= 10; i += 1) {
    tenRoom = connectPlayer(tenRoom, { userId: `u-${i}`, username: `p${i}`, displayName: `Player ${i}` }, 1_000, false);
  }
  assert.equal(tenRoom.players.length, 10);
});

test('Truth or Dare room lifecycle, reconnection, spectator privacy, no auto-skip, and null match result', () => {
  const rng = createRng(77);
  let room = createRoomSnapshot({
    roomCode: 'TOD999',
    host,
    gameId: 'truth_or_dare',
    maxPlayers: 4,
    intensity: 'light',
  });
  room = connectPlayer(room, host, 1_000, false);
  room = connectPlayer(room, guest, 1_000, false);
  room = setPlayerReady(room, host.userId, true);
  room = setPlayerReady(room, guest.userId, true);
  room = startMatch(room, host.userId, 2_000, rng);

  assert.equal(room.phase, 'playing');
  assert.equal(room.turnDeadlineAt, null);

  // Alarm never auto-skips Truth or Dare
  const alarm = applyRoomAlarm(room, 999_999, rng);
  assert.equal(alarm.timedOutPlayerId, null);

  // Host chooses Truth and submits text answer
  let res = applyPlayerAction(room, host.userId, { type: 'choose_prompt_type', choice: 'truth' }, 3_000, rng);
  room = res.snapshot;
  const promptId = getPlayerPublicView(room, host.userId).currentPrompt.id;

  res = applyPlayerAction(
    room,
    host.userId,
    { type: 'submit_answer', text: 'I still sleep with a nightlight.', expectedPromptId: promptId },
    3_500,
    rng,
  );
  room = res.snapshot;

  // Player sees answer; spectator sees hidden=true and text=null
  const guestView = getPlayerPublicView(room, guest.userId);
  assert.equal(guestView.currentAnswer.text, 'I still sleep with a nightlight.');
  const specView = getSpectatorPublicView(room, 'u-spec');
  assert.equal(specView.currentAnswer.hidden, true);
  assert.equal(specView.currentAnswer.text, null);

  // Disconnect and reconnect guest within grace window
  room = disconnectPlayer(room, guest.userId, 4_000, false);
  assert.equal(room.players.find((p) => p.userId === guest.userId).connected, false);
  room = connectPlayer(room, guest, 5_000, false);
  assert.equal(room.players.find((p) => p.userId === guest.userId).connected, true);

  // Guest confirms completion -> advances to guest
  res = applyPlayerAction(room, guest.userId, { type: 'confirm_completion', expectedPromptId: promptId }, 5_500, rng);
  room = res.snapshot;
  assert.equal(getPlayerPublicView(room, guest.userId).currentPlayerId, guest.userId);

  // Non-Truth-or-Dare action throws TruthOrDareRuleError
  assert.throws(
    () => applyPlayerAction(room, guest.userId, { type: 'roll' }, 6_000, rng),
    (err) => Boolean(getTruthOrDareRuleError(err)),
  );

  // Host ends session -> phase becomes finished, match result payload is null (non-competitive)
  res = applyPlayerAction(room, host.userId, { type: 'end_session' }, 7_000, rng);
  room = res.snapshot;
  assert.equal(room.phase, 'finished');
  assert.equal(buildMatchResultPayload(room, 'finished', 7_000, 'host_ended'), null);
});
