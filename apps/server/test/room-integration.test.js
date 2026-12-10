import assert from 'node:assert/strict';
import test from 'node:test';
import { createServer as createTcpServer } from 'node:net';
import { Client } from '@colyseus/sdk';
import { createGameServer } from '../dist/app.js';

const identities = new Map([
  ['test-token-a', { userId: 'user-a', username: 'player_a', displayName: 'Player A' }],
  ['test-token-b', { userId: 'user-b', username: 'player_b', displayName: 'Player B' }],
]);

async function getFreePort() {
  const probe = createTcpServer();
  return await new Promise((resolve, reject) => {
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address();
      if (!address || typeof address === 'string') {
        probe.close();
        reject(new Error('Could not allocate a local test port.'));
        return;
      }
      const { port } = address;
      probe.close((error) => (error ? reject(error) : resolve(port)));
    });
  });
}

function waitForMessage(room, type, timeoutMs = 5_000) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error(`Timed out waiting for ${type}.`)), timeoutMs);
    room.onMessage(type, (payload) => {
      clearTimeout(timeout);
      resolve(payload);
    });
  });
}

test('two authenticated clients join a private room and only receive their own legal actions', async (t) => {
  const port = await getFreePort();
  const server = createGameServer(
    async (token) => identities.get(token) ?? null,
    () => 0.999999,
  );
  const rooms = [];
  await server.listen(port, '127.0.0.1');

  const clientA = new Client(`http://127.0.0.1:${port}`);
  const clientB = new Client(`http://127.0.0.1:${port}`);
  clientA.auth.token = 'test-token-a';
  clientB.auth.token = 'test-token-b';

  t.after(async () => {
    await Promise.allSettled(rooms.map((room) => room.leave()));
    await server.gracefullyShutdown(false);
  });

  const health = await fetch(`http://127.0.0.1:${port}/health`);
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), {
    status: 'ok',
    service: 'friendly-clash-game-server',
  });

  const roomA = await clientA.create('ludo');
  rooms.push(roomA);
  const roomB = await clientB.joinById(roomA.roomId);
  rooms.push(roomB);

  const lobbyA = waitForMessage(roomA, 'lobby_state');
  roomA.send('sync');
  const firstSnapshot = await lobbyA;
  assert.equal(firstSnapshot.hostUserId, 'user-a');
  assert.equal(firstSnapshot.players.length, 2);

  const lobbyB = waitForMessage(roomB, 'lobby_state');
  roomB.send('sync');
  const secondSnapshot = await lobbyB;
  assert.equal(secondSnapshot.players.length, 2);
  assert.equal(secondSnapshot.players.find((player) => player.userId === 'user-b').connected, true);

  const nonHostError = waitForMessage(roomB, 'room_error');
  roomB.send('set_options', { maxPlayers: 3, turnTimerSeconds: 30 });
  assert.equal((await nonHostError).code, 'HOST_ONLY');

  const readyA = waitForMessage(roomA, 'lobby_state');
  roomA.send('ready', { ready: true });
  await readyA;
  const readyB = waitForMessage(roomB, 'lobby_state');
  roomB.send('ready', { ready: true });
  await readyB;

  const startedA = waitForMessage(roomA, 'game_started');
  const startedB = waitForMessage(roomB, 'game_started');
  const stateA = waitForMessage(roomA, 'game_state');
  const stateB = waitForMessage(roomB, 'game_state');
  roomA.send('start');
  const [, , hostView, guestView] = await Promise.all([startedA, startedB, stateA, stateB]);
  assert.equal(hostView.currentPlayerId, 'user-a');
  assert.deepEqual(hostView.legalTokenIndices, []);
  assert.deepEqual(guestView.legalTokenIndices, []);

  const afterRollA = waitForMessage(roomA, 'game_state');
  const afterRollB = waitForMessage(roomB, 'game_state');
  roomA.send('game_action', { type: 'roll' });
  const [activeView, spectatorView] = await Promise.all([afterRollA, afterRollB]);
  assert.equal(activeView.currentPlayerId, 'user-a');
  assert.deepEqual(activeView.legalTokenIndices, [0, 1, 2, 3]);
  assert.deepEqual(spectatorView.legalTokenIndices, []);

  const forgedTurnError = waitForMessage(roomB, 'room_error');
  roomB.send('game_action', { type: 'roll', playerId: 'user-a', diceValue: 6 });
  assert.equal((await forgedTurnError).code, 'NOT_YOUR_TURN');

  // Exercise the same manual-rejoin flow used after an app process restart.
  const oldReconnectionToken = roomB.reconnectionToken;
  roomB.reconnection.enabled = false;
  const droppedLobby = waitForMessage(roomA, 'lobby_state');
  await roomB.leave(false);
  const droppedSnapshot = await droppedLobby;
  assert.equal(droppedSnapshot.players.find((player) => player.userId === 'user-b').connected, false);

  const rejoinedRoom = await clientB.reconnect(oldReconnectionToken);
  rooms.push(rejoinedRoom);
  assert.equal(rejoinedRoom.roomId, roomA.roomId);
  assert.notEqual(rejoinedRoom.reconnectionToken, oldReconnectionToken);

  const restoredLobby = waitForMessage(rejoinedRoom, 'lobby_state');
  rejoinedRoom.send('sync');
  const restoredSnapshot = await restoredLobby;
  const restoredPlayer = restoredSnapshot.players.find((player) => player.userId === 'user-b');
  assert.equal(restoredPlayer.connected, true);
  assert.equal(restoredPlayer.color, droppedSnapshot.players.find((player) => player.userId === 'user-b').color);
});

test('turn timer syncs identical expiresAt across reconnects, transitions, and inactive states', async (t) => {
  const port = await getFreePort();
  const server = createGameServer(
    async (token) => identities.get(token) ?? null,
    () => 0.1, // rolls 1 (no legal moves from yard -> advances turn)
  );
  const rooms = [];
  await server.listen(port, '127.0.0.1');

  const clientA = new Client(`http://127.0.0.1:${port}`);
  const clientB = new Client(`http://127.0.0.1:${port}`);
  clientA.auth.token = 'test-token-a';
  clientB.auth.token = 'test-token-b';

  t.after(async () => {
    await Promise.allSettled(rooms.map((room) => room.leave()));
    await server.gracefullyShutdown(false);
  });

  const roomA = await clientA.create('ludo');
  rooms.push(roomA);
  const roomB = await clientB.joinById(roomA.roomId);
  rooms.push(roomB);

  // Lobby (inactive timer): sync reports enabled: false, expiresAt: null
  const lobbyTimerPromise = waitForMessage(roomA, 'turn_timer');
  roomA.send('sync');
  const lobbyTimer = await lobbyTimerPromise;
  assert.deepEqual(lobbyTimer, { enabled: false, playerId: null, expiresAt: null });

  // Configure 30s turn timer and start match
  const optsLobby = waitForMessage(roomA, 'lobby_state');
  roomA.send('set_options', { maxPlayers: 2, turnTimerSeconds: 30 });
  await optsLobby;

  const readyA = waitForMessage(roomA, 'lobby_state');
  roomA.send('ready', { ready: true });
  await readyA;
  const readyB = waitForMessage(roomB, 'lobby_state');
  roomB.send('ready', { ready: true });
  await readyB;

  const timerA = waitForMessage(roomA, 'turn_timer');
  const timerB = waitForMessage(roomB, 'turn_timer');
  const beforeStart = Date.now();
  roomA.send('start');
  const [initialTimerA, initialTimerB] = await Promise.all([timerA, timerB]);

  assert.equal(initialTimerA.enabled, true);
  assert.equal(initialTimerA.playerId, 'user-a');
  assert.equal(typeof initialTimerA.expiresAt, 'number');
  assert.ok(initialTimerA.expiresAt >= beforeStart + 29_000 && initialTimerA.expiresAt <= beforeStart + 32_000);
  // Both clients receive the exact same authoritative expiry timestamp
  assert.deepEqual(initialTimerB, initialTimerA);

  // Mid-turn disconnect & reconnect must NOT reset expiresAt
  await new Promise((resolve) => setTimeout(resolve, 150));
  const oldToken = roomB.reconnectionToken;
  roomB.reconnection.enabled = false;
  await roomB.leave(false);

  const rejoinedB = await clientB.reconnect(oldToken);
  rooms.push(rejoinedB);
  const syncTimerPromise = waitForMessage(rejoinedB, 'turn_timer');
  rejoinedB.send('sync');
  const syncedTimer = await syncTimerPromise;
  assert.deepEqual(syncedTimer, initialTimerA);

  // Turn transition updates playerId and advances expiresAt
  const nextTimerA = waitForMessage(roomA, 'turn_timer');
  const nextTimerB = waitForMessage(rejoinedB, 'turn_timer');
  roomA.send('game_action', { type: 'roll' });
  const [transitionedA, transitionedB] = await Promise.all([nextTimerA, nextTimerB]);
  assert.equal(transitionedA.enabled, true);
  assert.equal(transitionedA.playerId, 'user-b');
  assert.ok(transitionedA.expiresAt > initialTimerA.expiresAt);
  assert.deepEqual(transitionedB, transitionedA);
});
