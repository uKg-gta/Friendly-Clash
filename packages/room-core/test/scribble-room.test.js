import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SCRIBBLE_CHOOSE_WORD_MS,
  SCRIBBLE_ROUND_SUMMARY_MS,
  applyPlayerAction,
  applyRoomAlarm,
  buildMatchResultPayload,
  connectPlayer,
  createRoomSnapshot,
  getLobbyView,
  getNextAlarmAt,
  getPlayerPublicView,
  getSpectatorPublicView,
  isScribbleGameState,
  setPlayerReady,
  setRoomOptions,
  startMatch,
} from '../dist/index.js';

const fixedRng = () => 0.35;
const host = { userId: 'u-host', username: 'host', displayName: 'Host' };
const guest = { userId: 'u-guest', username: 'guest', displayName: 'Guest' };

test('Scribble room supports 2-10 players and classic / indian_mix rulesets', () => {
  let snap = createRoomSnapshot({
    roomCode: 'scrib00001',
    matchId: '22222222-2222-4222-8222-222222222222',
    host,
    gameId: 'scribble',
    maxPlayers: 8,
    turnTimerSeconds: 60,
    ruleset: 'indian_mix',
  });

  const lobby = getLobbyView(snap);
  assert.equal(lobby.gameId, 'scribble');
  assert.equal(lobby.maxPlayers, 8);
  assert.equal(lobby.ruleset, 'indian_mix');
  assert.equal(lobby.turnTimerSeconds, 60);

  snap = connectPlayer(snap, host, 1_000, false);
  snap = setRoomOptions(snap, host.userId, 10, 45, { ruleset: 'classic', allowSpectators: true });
  assert.equal(snap.maxPlayers, 10);
  assert.equal(snap.turnTimerSeconds, 45);
  assert.equal(snap.ruleset, 'classic');

  assert.throws(() => setRoomOptions(snap, host.userId, 4, 60, { ruleset: 'quick_clash' }), {
    code: 'INVALID_ROOM_OPTIONS',
  });
});

test('Scribble room lifecycle: choose-word timeout, progressive hints, strokes, guess, and summary alarm', () => {
  let snap = createRoomSnapshot({
    roomCode: 'scrib00002',
    matchId: '33333333-3333-4333-8333-333333333333',
    host,
    gameId: 'scribble',
    maxPlayers: 4,
    turnTimerSeconds: 60,
    ruleset: 'indian_mix',
  });

  snap = connectPlayer(snap, host, 1_000, false);
  snap = connectPlayer(snap, guest, 1_100, false);
  snap = setPlayerReady(snap, host.userId, true);
  snap = setPlayerReady(snap, guest.userId, true);
  snap = startMatch(snap, host.userId, 10_000, fixedRng);

  assert.equal(snap.phase, 'playing');
  assert.equal(isScribbleGameState(snap.gameState), true);
  assert.equal(snap.turnDeadlineAt, 10_000 + SCRIBBLE_CHOOSE_WORD_MS);

  // Timeout on choosing_word auto-picks choice 0 and transitions to drawing with 60s timer
  const chooseTimeout = applyRoomAlarm(snap, 10_000 + SCRIBBLE_CHOOSE_WORD_MS, fixedRng);
  assert.equal(chooseTimeout.changed, true);
  assert.equal(chooseTimeout.timedOutPlayerId, host.userId);
  snap = chooseTimeout.snapshot;
  assert.equal(snap.gameState.phase, 'drawing');
  const drawDeadline = 10_000 + SCRIBBLE_CHOOSE_WORD_MS + 60_000;
  assert.equal(snap.turnDeadlineAt, drawDeadline);

  // Next alarm should be the 50% progressive hint reveal (30s before draw deadline)
  const hint1Time = getNextAlarmAt(snap, 10_000 + SCRIBBLE_CHOOSE_WORD_MS + 1_000);
  assert.equal(hint1Time, drawDeadline - 30_000);

  // Drawing a stroke must NOT reset turnDeadlineAt
  const strokeRes = applyPlayerAction(
    snap,
    host.userId,
    {
      type: 'draw_stroke',
      stroke: {
        id: 'st-1',
        color: '#111827',
        width: 5,
        points: [
          [0.1, 0.1],
          [0.4, 0.4],
        ],
      },
    },
    drawDeadline - 55_000,
    fixedRng,
  );
  snap = strokeRes.snapshot;
  assert.equal(snap.turnDeadlineAt, drawDeadline);

  // Trigger progressive hint 1 via alarm
  const hintAlarm = applyRoomAlarm(snap, drawDeadline - 30_000, fixedRng);
  assert.equal(hintAlarm.changed, true);
  assert.equal(hintAlarm.timedOutPlayerId, null);
  assert.equal(hintAlarm.events[0].type, 'hint_revealed');
  snap = hintAlarm.snapshot;
  assert.equal(snap.gameState.hintStep, 1);

  // Spectator view never leaks secretWord during drawing
  const specView = getSpectatorPublicView(snap, 'spec-1');
  assert.equal(specView.secretWord, null);

  // Drawer view has secretWord
  const drawerView = getPlayerPublicView(snap, host.userId);
  assert.ok(drawerView.secretWord);

  // Guest guesses correctly -> moves to round_summary with 6s auto-advance timer
  const guessNow = drawDeadline - 20_000;
  const guessRes = applyPlayerAction(
    snap,
    guest.userId,
    { type: 'submit_guess', text: drawerView.secretWord },
    guessNow,
    fixedRng,
  );
  snap = guessRes.snapshot;
  assert.equal(snap.gameState.phase, 'round_summary');
  assert.equal(snap.turnDeadlineAt, guessNow + SCRIBBLE_ROUND_SUMMARY_MS);

  // Summary alarm advances cleanly without emitting a turn_timed_out player
  const summaryAlarm = applyRoomAlarm(snap, guessNow + SCRIBBLE_ROUND_SUMMARY_MS, fixedRng);
  assert.equal(summaryAlarm.changed, true);
  assert.equal(summaryAlarm.timedOutPlayerId, null);
  snap = summaryAlarm.snapshot;
  assert.equal(snap.gameState.phase, 'choosing_word');
  assert.equal(snap.gameState.currentPlayerIndex, 1);

  // Verify abandoned match result payload builds cleanly for Scribble
  const abandonedPayload = buildMatchResultPayload(snap, 'abandoned', guessNow + 10_000, 'all_players_expired');
  assert.ok(abandonedPayload);
  assert.equal(abandonedPayload.game, 'scribble');
  assert.equal(abandonedPayload.resultSummary.ruleset, 'indian_mix');
  assert.equal(abandonedPayload.players.length, 2);
});
