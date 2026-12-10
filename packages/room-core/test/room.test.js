import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyPlayerAction,
  applyRoomAlarm,
  connectPlayer,
  createRoomSnapshot,
  disconnectPlayer,
  getLobbyView,
  getSpectatorPublicView,
  getNextAlarmAt,
  leavePlayer,
  setPlayerReady,
  setRoomOptions,
  startMatch,
} from '../dist/index.js';

const identity = (userId) => ({ userId, username: userId, displayName: userId });
const seedRandom = () => 0.2;

function connectedRoom(count = 2) {
  let room = createRoomSnapshot({ roomCode: 'room000001', host: identity('p1') });
  room = connectPlayer(room, identity('p1'), 10, false);
  for (let index = 2; index <= count; index += 1) {
    room = connectPlayer(room, identity(`p${index}`), 10, false);
  }
  return room;
}

function readyRoom(count = 2) {
  let room = connectedRoom(count);
  for (const player of room.players) room = setPlayerReady(room, player.userId, true);
  return room;
}

test('creates a detached lobby snapshot and exposes a minimal lobby view', () => {
  const room = createRoomSnapshot({ roomCode: 'room000001', host: identity('p1') });
  assert.equal(room.phase, 'lobby');
  assert.equal(room.players[0].connected, false);
  assert.equal(room.maxPlayers, 4);
  assert.equal(getLobbyView(room).players.length, 1);
  assert.notEqual(getLobbyView(room).players, room.players);
});

test('supports a four-player room and rejects a fifth player', () => {
  const room = connectedRoom(4);
  assert.equal(room.players.length, 4);
  assert.deepEqual(
    room.players.map((player) => player.color),
    ['red', 'green', 'yellow', 'blue'],
  );
  assert.throws(() => connectPlayer(room, identity('p5'), 20, false), { code: 'ROOM_FULL' });
});

test('only the host can set valid room options', () => {
  const room = connectedRoom(2);
  assert.throws(() => setRoomOptions(room, 'p2', 4, 30), { code: 'NOT_ROOM_HOST' });
  assert.throws(() => setRoomOptions(room, 'p1', 4, 15), { code: 'INVALID_ROOM_OPTIONS' });
  assert.throws(() => setRoomOptions(room, 'p1', 1, 30), { code: 'INVALID_ROOM_OPTIONS' });
  const configured = setRoomOptions(room, 'p1', 4, 0);
  assert.equal(configured.maxPlayers, 4);
  assert.equal(configured.turnTimerSeconds, 0);
});

test('requires every connected player to be ready before start', () => {
  let room = connectedRoom(2);
  assert.throws(() => startMatch(room, 'p1', 100), { code: 'PLAYERS_NOT_READY' });
  room = setPlayerReady(room, 'p1', true);
  assert.throws(() => startMatch(room, 'p1', 100), { code: 'PLAYERS_NOT_READY' });
  room = setPlayerReady(room, 'p2', true);
  room = startMatch(room, 'p1', 100);
  assert.equal(room.phase, 'playing');
  assert.equal(room.turnDeadlineAt, 60_100);
});

test('host departure from lobby transfers the host seat', () => {
  const room = connectedRoom(3);
  const next = leavePlayer(room, 'p1', 200);
  assert.equal(next.hostUserId, 'p2');
  assert.deepEqual(
    next.players.map((player) => player.userId),
    ['p2', 'p3'],
  );
  assert.equal(next.offlineUntil.p1, undefined);
});

test('disconnect and reconnect inside the grace window restores the existing seat', () => {
  let room = connectedRoom(2);
  room = disconnectPlayer(room, 'p2', 1_000, false);
  assert.equal(room.offlineUntil.p2, 121_000);
  assert.equal(room.players.find((player) => player.userId === 'p2').connected, false);
  const restored = connectPlayer(room, identity('p2'), 30_000, false);
  assert.equal(restored.players.length, 2);
  assert.equal(restored.players.find((player) => player.userId === 'p2').connected, true);
  assert.equal(restored.offlineUntil.p2, undefined);
});

test('expired lobby reconnect releases the stale seat before joining again', () => {
  let room = connectedRoom(2);
  room = disconnectPlayer(room, 'p2', 1_000, false);
  const restored = connectPlayer(room, identity('p2'), 121_000, false);
  assert.equal(restored.players.length, 2);
  assert.equal(restored.players[1].userId, 'p2');
  assert.equal(restored.players[1].connected, true);
});

test('expired in-match reconnect is rejected even before an alarm has run', () => {
  let room = readyRoom(2);
  room = startMatch(room, 'p1', 100);
  room = disconnectPlayer(room, 'p2', 1_000, false);
  assert.throws(() => connectPlayer(room, identity('p2'), 121_000, false), { code: 'RECONNECT_EXPIRED' });
});

test('duplicate active session is rejected, but a hibernated attachment can be restored', () => {
  const room = connectedRoom(2);
  assert.throws(() => connectPlayer(room, identity('p2'), 20, true), { code: 'PLAYER_ALREADY_CONNECTED' });
  assert.equal(connectPlayer(room, identity('p2'), 20, false).players.length, 2);
});

test('alarm removes expired lobby members but preserves an in-match expiry tombstone', () => {
  let lobby = connectedRoom(2);
  lobby = disconnectPlayer(lobby, 'p2', 10, false);
  const cleared = applyRoomAlarm(lobby, 120_010, seedRandom);
  assert.equal(cleared.changed, true);
  assert.deepEqual(
    cleared.snapshot.players.map((player) => player.userId),
    ['p1'],
  );
  assert.equal(cleared.snapshot.offlineUntil.p2, undefined);

  let playing = readyRoom(2);
  playing = startMatch(playing, 'p1', 100);
  playing = disconnectPlayer(playing, 'p2', 10, false);
  const preserved = applyRoomAlarm(playing, 120_010, seedRandom);
  assert.equal(preserved.snapshot.players.length, 2);
  assert.equal(preserved.snapshot.offlineUntil.p2, 120_010);
});

test('turn alarm auto-plays the current turn, records events and advances deadline', () => {
  let room = readyRoom(2);
  room = startMatch(room, 'p1', 100);
  const currentPlayer = room.gameState.players[room.gameState.currentPlayerIndex].id;
  const result = applyRoomAlarm(room, room.turnDeadlineAt, seedRandom);
  assert.equal(result.changed, true);
  assert.equal(result.timedOutPlayerId, currentPlayer);
  assert.ok(result.snapshot.gameState);
  assert.ok(result.snapshot.turnDeadlineAt === null || result.snapshot.turnDeadlineAt > room.turnDeadlineAt);
});

test('game actions use injected randomness and return immutable transitions', () => {
  let room = readyRoom(2);
  room = startMatch(room, 'p1', 100);
  const before = room.gameState;
  const currentPlayerId = room.gameState.players[room.gameState.currentPlayerIndex].id;
  const applied = applyPlayerAction(room, currentPlayerId, { type: 'roll' }, 200, seedRandom);
  assert.notEqual(applied.snapshot, room);
  assert.equal(room.gameState, before);
  assert.equal(applied.events[0].type, 'dice_rolled');
});

test('alarm scheduling returns the earliest future deadline or null', () => {
  let room = readyRoom(2);
  room = startMatch(room, 'p1', 100);
  room = disconnectPlayer(room, 'p2', 200, false);
  assert.equal(getNextAlarmAt(room, 200), 60_100);
  assert.equal(getNextAlarmAt({ ...room, turnDeadlineAt: null }, 121_000), null);
});

test('spectators receive a public read-only view and cannot take a seat or act', () => {
  let room = readyRoom(2);
  room = startMatch(room, 'p1', 100);
  const playerId = room.gameState.players[room.gameState.currentPlayerIndex].id;
  const rolled = applyPlayerAction(room, playerId, { type: 'roll' }, 200, () => 0.99);
  const view = getSpectatorPublicView(rolled.snapshot, 'spectator-1');

  assert.equal(view.viewerPlayerId, 'spectator-1');
  assert.equal(view.players.length, 2);
  assert.deepEqual(view.legalTokenIndices, []);
  assert.equal(rolled.snapshot.players.length, 2);
  assert.throws(() => applyPlayerAction(rolled.snapshot, 'spectator-1', { type: 'roll' }, 300, seedRandom), {
    code: 'NOT_ROOM_PLAYER',
  });
});

test('host can configure quick_clash ruleset and allowSpectators in lobby and startMatch propagates ruleset', () => {
  let room = readyRoom(2);
  assert.equal(getLobbyView(room).ruleset, 'classic');
  assert.equal(getLobbyView(room).allowSpectators, true);

  room = setRoomOptions(room, 'p1', 2, 45, { ruleset: 'quick_clash', allowSpectators: false });
  assert.equal(getLobbyView(room).ruleset, 'quick_clash');
  assert.equal(getLobbyView(room).allowSpectators, false);

  const started = startMatch(room, 'p1', 100);
  assert.equal(started.gameState.ruleset, 'quick_clash');
});
