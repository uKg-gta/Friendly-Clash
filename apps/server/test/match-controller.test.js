import assert from 'node:assert/strict';
import test from 'node:test';
import { LudoMatchController, RoomRuleError } from '../dist/rooms/match-controller.js';
const player = (userId) => ({ userId, username: userId, displayName: userId.toUpperCase() });
function createReadyMatch(rng = () => 0.5) {
  const controller = new LudoMatchController(rng);
  controller.addPlayer(player('player-1'));
  controller.addPlayer(player('player-2'));
  controller.setReady('player-1', true);
  controller.setReady('player-2', true);
  return controller;
}
test('room creation assigns a host and distinct player colors', () => {
  const c = new LudoMatchController(() => 0.5);
  assert.equal(c.addPlayer(player('p1')).color, 'red');
  assert.equal(c.addPlayer(player('p2')).color, 'green');
  assert.equal(c.getLobbySnapshot('ROOM').hostUserId, 'p1');
});
test('a second live connection for the same account is rejected', () => {
  const c = new LudoMatchController(() => 0.5);
  c.addPlayer(player('p1'));
  assert.throws(
    () => c.addPlayer(player('p1')),
    (e) => e instanceof RoomRuleError && e.code === 'PLAYER_ALREADY_CONNECTED',
  );
});
test('a disconnected player reconnects into the same seat', () => {
  const c = new LudoMatchController(() => 0.5);
  const first = c.addPlayer(player('p1'));
  c.setConnected('p1', false);
  const reconnected = c.addPlayer(player('p1'));
  assert.equal(reconnected.color, first.color);
  assert.equal(reconnected.connected, true);
  assert.equal(c.getLobbySnapshot('ROOM').players.length, 1);
});
test('lobby host departure transfers host and safely reuses the vacant color', () => {
  const c = new LudoMatchController(() => 0.5);
  c.addPlayer(player('p1'));
  const p2 = c.addPlayer(player('p2'));
  c.removePlayer('p1');
  const p3 = c.addPlayer(player('p3'));
  assert.equal(c.getLobbySnapshot('ROOM').hostUserId, 'p2');
  assert.equal(p3.color, 'red');
  assert.notEqual(p2.color, p3.color);
});
test('room options are host-only and validate player count and timer', () => {
  const c = new LudoMatchController(() => 0.5);
  c.addPlayer(player('p1'));
  c.addPlayer(player('p2'));
  assert.throws(
    () => c.updateOptions('p2', { maxPlayers: 3, turnTimerSeconds: 60 }),
    (e) => e.code === 'HOST_ONLY',
  );
  assert.throws(
    () => c.updateOptions('p1', { maxPlayers: 1, turnTimerSeconds: 60 }),
    (e) => e.code === 'INVALID_PLAYER_LIMIT',
  );
  assert.throws(
    () => c.updateOptions('p1', { maxPlayers: 3, turnTimerSeconds: 15 }),
    (e) => e.code === 'INVALID_TURN_TIMER',
  );
  c.updateOptions('p1', { maxPlayers: 3, turnTimerSeconds: 30 });
  assert.equal(c.getLobbySnapshot('ROOM').maxPlayers, 3);
});
test('start requires at least two players and every player ready', () => {
  const c = new LudoMatchController(() => 0.5);
  c.addPlayer(player('p1'));
  assert.throws(
    () => c.start('p1'),
    (e) => e.code === 'NOT_ENOUGH_PLAYERS',
  );
  c.addPlayer(player('p2'));
  c.setReady('p1', true);
  assert.throws(
    () => c.start('p1'),
    (e) => e.code === 'PLAYERS_NOT_READY',
  );
  c.setReady('p2', true);
  c.start('p1');
  assert.equal(c.getPhase(), 'playing');
  assert.equal(c.getCurrentPlayerId(), 'p1');
});
test('server controller binds actions to authenticated player and active turn', () => {
  const c = createReadyMatch(() => 0.5);
  c.start('player-1');
  assert.throws(
    () => c.applyAction('player-2', { type: 'roll' }),
    (e) => e.code === 'NOT_YOUR_TURN',
  );
  c.applyAction('player-1', { type: 'roll' });
  assert.equal(c.getCurrentPlayerId(), 'player-2');
});
test('only active player public view contains legal-token choices', () => {
  const c = createReadyMatch(() => 0.999999);
  c.start('player-1');
  c.applyAction('player-1', { type: 'roll' });
  assert.deepEqual(c.getGameView('player-1')?.legalTokenIndices, [0, 1, 2, 3]);
  assert.deepEqual(c.getGameView('player-2')?.legalTokenIndices, []);
});
test('timeout autoplay resolves a missed turn server-side', () => {
  const c = createReadyMatch(() => 0.4);
  c.start('player-1');
  const events = c.autoPlayCurrentTurn();
  assert.ok(events.some((event) => event.type === 'dice_rolled'));
  assert.equal(c.getCurrentPlayerId(), 'player-2');
});
test('room size is capped at four players', () => {
  const c = new LudoMatchController(() => 0.5);
  for (let i = 1; i <= 4; i += 1) c.addPlayer(player(`p${i}`));
  assert.throws(
    () => c.addPlayer(player('p5')),
    (e) => e.code === 'ROOM_FULL',
  );
});
