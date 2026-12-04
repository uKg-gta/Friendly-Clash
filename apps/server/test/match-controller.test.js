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

test('room creation assigns the first player as host and allocates distinct seats', () => {
  const controller = new LudoMatchController(() => 0.5);
  const host = controller.addPlayer(player('player-1'));
  const guest = controller.addPlayer(player('player-2'));

  assert.equal(controller.getLobbySnapshot('ABCD2345').hostUserId, 'player-1');
  assert.equal(host.color, 'red');
  assert.equal(guest.color, 'green');
  assert.notEqual(host.color, guest.color);
});

test('room options are host-only and reject invalid limits and timers', () => {
  const controller = new LudoMatchController(() => 0.5);
  controller.addPlayer(player('player-1'));
  controller.addPlayer(player('player-2'));

  assert.throws(
    () => controller.updateOptions('player-2', { maxPlayers: 3, turnTimerSeconds: 60 }),
    (error) => error instanceof RoomRuleError && error.code === 'HOST_ONLY',
  );
  assert.throws(
    () => controller.updateOptions('player-1', { maxPlayers: 1, turnTimerSeconds: 60 }),
    (error) => error instanceof RoomRuleError && error.code === 'INVALID_PLAYER_LIMIT',
  );
  assert.throws(
    () => controller.updateOptions('player-1', { maxPlayers: 3, turnTimerSeconds: 15 }),
    (error) => error instanceof RoomRuleError && error.code === 'INVALID_TURN_TIMER',
  );
  controller.updateOptions('player-1', { maxPlayers: 3, turnTimerSeconds: 30 });
  assert.equal(controller.getLobbySnapshot('ABCD2345').maxPlayers, 3);
});

test('the host cannot start until two or more players are ready', () => {
  const controller = new LudoMatchController(() => 0.5);
  controller.addPlayer(player('player-1'));
  assert.throws(
    () => controller.start('player-1'),
    (error) => error instanceof RoomRuleError && error.code === 'NOT_ENOUGH_PLAYERS',
  );
  controller.addPlayer(player('player-2'));
  controller.setReady('player-1', true);
  assert.throws(
    () => controller.start('player-1'),
    (error) => error instanceof RoomRuleError && error.code === 'PLAYERS_NOT_READY',
  );
  controller.setReady('player-2', true);
  controller.start('player-1');
  assert.equal(controller.getPhase(), 'playing');
  assert.equal(controller.getCurrentPlayerId(), 'player-1');
});

test('all actions are bound to the authenticated player and the active turn', () => {
  const controller = createReadyMatch(() => 0.5);
  controller.start('player-1');

  assert.throws(
    () => controller.applyAction('player-2', { type: 'roll' }),
    (error) => error instanceof Error && 'code' in error && error.code === 'NOT_YOUR_TURN',
  );
  const events = controller.applyAction('player-1', { type: 'roll' });
  assert.equal(events[0]?.type, 'dice_rolled');
  assert.equal(controller.getGamePhase(), 'awaiting_roll');
  assert.equal(controller.getCurrentPlayerId(), 'player-2');
});

test('timeout autoplay resolves a missed roll on the server and advances the turn', () => {
  const controller = createReadyMatch(() => 0.4);
  controller.start('player-1');

  const events = controller.autoPlayCurrentTurn();

  assert.ok(events.some((event) => event.type === 'dice_rolled'));
  assert.ok(events.some((event) => event.type === 'no_legal_move'));
  assert.equal(controller.getCurrentPlayerId(), 'player-2');
});

test('reconnected players recover their original identity and seat', () => {
  const controller = new LudoMatchController(() => 0.5);
  const first = controller.addPlayer(player('player-1'));
  controller.setConnected('player-1', false);
  const reconnected = controller.addPlayer(player('player-1'));

  assert.equal(reconnected.color, first.color);
  assert.equal(reconnected.connected, true);
  assert.equal(controller.getLobbySnapshot('ROOMCODE').players.length, 1);
});

test('room size is capped at four players', () => {
  const controller = new LudoMatchController(() => 0.5);
  controller.addPlayer(player('player-1'));
  controller.addPlayer(player('player-2'));
  controller.addPlayer(player('player-3'));
  controller.addPlayer(player('player-4'));
  assert.throws(
    () => controller.addPlayer(player('player-5')),
    (error) => error instanceof RoomRuleError && error.code === 'ROOM_FULL',
  );
});
