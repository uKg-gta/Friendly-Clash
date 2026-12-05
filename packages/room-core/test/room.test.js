import test from 'node:test';
import assert from 'node:assert/strict';
import { RECONNECT_GRACE_MS, applyRoomAction, createRoomSnapshot, disconnectRoomPlayer, getPlayerGameView, joinRoom, leaveRoomPlayer, processRoomDeadlines, restoreRoomSnapshot, serializeRoomSnapshot, setPlayerReady, setRoomOptions, startRoom } from '../dist/index.js';
const host = { userId: 'host', username: 'host', displayName: 'Host' };
const guest = { userId: 'guest', username: 'guest', displayName: 'Guest' };
const rng = () => 0.2;
function startedRoom() {
  let state = createRoomSnapshot('abcdefghij', host);
  state = joinRoom(state, host, 1, false); state = joinRoom(state, guest, 2, false);
  state = setPlayerReady(state, 'host', true); state = setPlayerReady(state, 'guest', true);
  return startRoom(state, 'host', rng, 10);
}
test('room lifecycle enforces host, readiness, options and four-seat cap', () => {
  let state = createRoomSnapshot('abcdefghij', host);
  state = joinRoom(state, host, 1, false); state = joinRoom(state, guest, 2, false);
  assert.throws(() => setRoomOptions(state, 'guest', 4, 60), { code: 'HOST_ONLY' });
  assert.throws(() => startRoom(state, 'host', rng, 3), { code: 'PLAYERS_NOT_READY' });
  state = setPlayerReady(state, 'host', true); state = setPlayerReady(state, 'guest', true);
  state = setRoomOptions(state, 'host', 2, 30);
  assert.equal(state.maxPlayers, 2);
  assert.throws(() => joinRoom(state, { userId: 'third', username: 'third', displayName: 'Third' }, 4, false), { code: 'ROOM_FULL' });
  assert.equal(startRoom(state, 'host', rng, 5).phase, 'playing');
});
test('player views are scoped to the authenticated player', () => {
  const state = startedRoom(); const hostView = getPlayerGameView(state, 'host'); const guestView = getPlayerGameView(state, 'guest');
  assert.equal(hostView.viewerPlayerId, 'host'); assert.equal(guestView.viewerPlayerId, 'guest');
  assert.throws(() => getPlayerGameView(state, 'intruder'), { code: 'NOT_IN_ROOM' });
  assert.equal('offlineUntil' in hostView, false); assert.equal('roomCode' in hostView, false);
});
test('reconnect is allowed within grace and rejected after expiry', () => {
  const disconnected = disconnectRoomPlayer(startedRoom(), 'guest', 100);
  assert.equal(disconnected.offlineUntil.guest, 100 + RECONNECT_GRACE_MS);
  assert.equal(joinRoom(disconnected, guest, 101, false).players.find((p) => p.userId === 'guest').connected, true);
  assert.throws(() => joinRoom(disconnected, guest, 100 + RECONNECT_GRACE_MS + 1, false), { code: 'RECONNECT_EXPIRED' });
});
test('lobby departure transfers host; in-match departure retains the seat', () => {
  let lobby = createRoomSnapshot('abcdefghij', host); lobby = joinRoom(lobby, host, 1, false); lobby = joinRoom(lobby, guest, 2, false);
  const afterLeave = leaveRoomPlayer(lobby, 'host', 3);
  assert.equal(afterLeave.hostUserId, 'guest'); assert.deepEqual(afterLeave.players.map((p) => p.userId), ['guest']);
  const liveLeave = leaveRoomPlayer(startedRoom(), 'guest', 50);
  assert.equal(liveLeave.players.length, 2); assert.equal(liveLeave.players.find((p) => p.userId === 'guest').connected, false);
});
test('turn deadline expires through deterministic server autoplay', () => {
  const state = startedRoom(); const expired = processRoomDeadlines(state, state.turnDeadlineAt + 1, rng);
  assert.equal(expired.changed, true); assert.ok(expired.state.turnDeadlineAt > state.turnDeadlineAt); assert.equal(expired.timedOutPlayerId, 'host');
});
test('authoritative snapshot round-trips through durable serialization', () => {
  const state = startedRoom(); assert.deepEqual(restoreRoomSnapshot(serializeRoomSnapshot(state)), state);
});
test('only the active player can submit a legal game action', () => {
  assert.throws(() => applyRoomAction(startedRoom(), 'guest', { type: 'roll' }, rng, 20), { code: 'NOT_YOUR_TURN' });
});
