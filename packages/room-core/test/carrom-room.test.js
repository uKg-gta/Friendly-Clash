import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyPlayerAction,
  applyRoomAlarm,
  buildMatchResultPayload,
  connectPlayer,
  createRoomSnapshot,
  getLobbyView,
  getPlayerPublicView,
  getSpectatorPublicView,
  isCarromGameState,
  setPlayerReady,
  setRoomOptions,
  startMatch,
} from '../dist/index.js';

const fixedRng = () => 0.5;
const host = { userId: 'u-host', username: 'host', displayName: 'Host' };
const guest = { userId: 'u-guest', username: 'guest', displayName: 'Guest' };

test('Carrom room supports 2P/4P limits, Classic & Freestyle rulesets, and rejects 3P', () => {
  let snap = createRoomSnapshot({
    roomCode: 'carrom0001',
    matchId: '11111111-1111-4111-8111-111111111111',
    host,
    gameId: 'carrom',
    maxPlayers: 2,
    ruleset: 'freestyle',
  });

  assert.equal(getLobbyView(snap).gameId, 'carrom');
  assert.equal(getLobbyView(snap).ruleset, 'freestyle');

  snap = connectPlayer(snap, host, 1000, false);
  snap = setRoomOptions(snap, host.userId, 4, 60, { ruleset: 'classic' });
  assert.equal(snap.maxPlayers, 4);
  assert.equal(snap.ruleset, 'classic');

  assert.throws(() => setRoomOptions(snap, host.userId, 3, 60), { code: 'INVALID_ROOM_OPTIONS' });
  assert.throws(() => setRoomOptions(snap, host.userId, 2, 60, { ruleset: 'quick_clash' }), {
    code: 'INVALID_ROOM_OPTIONS',
  });
});

test('Carrom room lifecycle: start, shoot, public/spectator views, timeout auto-play, and match result', () => {
  let snap = createRoomSnapshot({
    roomCode: 'carrom0002',
    matchId: '22222222-2222-4222-8222-222222222222',
    host,
    gameId: 'carrom',
    maxPlayers: 2,
    turnTimerSeconds: 30,
    ruleset: 'classic',
  });
  snap = connectPlayer(snap, host, 1000, false);
  snap = connectPlayer(snap, guest, 1000, false);
  snap = setPlayerReady(snap, host.userId, true);
  snap = setPlayerReady(snap, guest.userId, true);
  snap = startMatch(snap, host.userId, 2000, fixedRng);

  assert.equal(snap.phase, 'playing');
  assert.equal(isCarromGameState(snap.gameState), true);

  const p1View = getPlayerPublicView(snap, host.userId);
  assert.equal(p1View?.gameId, 'carrom');
  assert.equal(p1View?.viewerSeat, 0);

  const specView = getSpectatorPublicView(snap, 'u-spec');
  assert.equal(specView?.gameId, 'carrom');
  assert.equal(specView?.viewerId, null);

  // Execute a break shot
  const shot = applyPlayerAction(
    snap,
    host.userId,
    { type: 'shoot', strikerPos: 0, angle: -Math.PI / 2, power: 0.85 },
    3000,
    fixedRng,
  );
  snap = shot.snapshot;
  assert.equal(shot.events[0]?.type, 'shot_taken');
  assert.ok(snap.gameState?.lastShot);

  // Turn timeout auto-plays cleanly and advances turn
  const alarm = applyRoomAlarm(snap, (snap.turnDeadlineAt ?? 0) + 1000, fixedRng);
  assert.equal(alarm.changed, true);
  assert.ok(alarm.timedOutPlayerId);
  assert.ok(alarm.events.some((e) => e.type === 'shot_taken'));

  // Abandoned match result payload includes carrom game and stats
  const abandonedResult = buildMatchResultPayload(alarm.snapshot, 'abandoned', 60_000, 'all_players_expired');
  assert.ok(abandonedResult);
  assert.equal(abandonedResult.game, 'carrom');
  assert.equal(abandonedResult.resultSummary.ruleset, 'classic');
  assert.equal(abandonedResult.players.length, 2);
  assert.ok('shotsTaken' in abandonedResult.players[0].stats);
});
