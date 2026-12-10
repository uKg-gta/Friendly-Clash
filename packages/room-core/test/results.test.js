import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMatchResultPayload,
  connectPlayer,
  createRoomSnapshot,
  setPlayerReady,
  startMatch,
} from '../dist/index.js';

const identity = (userId) => ({ userId, username: userId, displayName: userId });

function startedRoom() {
  let snapshot = createRoomSnapshot({
    roomCode: 'room000001',
    matchId: '00000000-0000-4000-8000-000000000001',
    host: identity('player-a'),
  });
  snapshot = connectPlayer(snapshot, identity('player-a'), 100, false);
  snapshot = connectPlayer(snapshot, identity('player-b'), 100, false);
  snapshot = setPlayerReady(snapshot, 'player-a', true);
  snapshot = setPlayerReady(snapshot, 'player-b', true);
  return startMatch(snapshot, 'player-a', 1_000);
}

test('finished result payload comes from the authoritative game state and room seats', () => {
  const started = startedRoom();
  const gameState = {
    ...started.gameState,
    phase: 'finished',
    winnerId: 'player-a',
    stats: [
      { rolls: 15, sixes: 2, captures: 1 },
      { rolls: 12, sixes: 1, captures: 0 },
    ],
  };
  const finished = { ...started, phase: 'finished', gameState, endedAt: 90_000 };
  const payload = buildMatchResultPayload(finished, 'finished', 90_000, 'game_won');
  assert.equal(payload.matchId, '00000000-0000-4000-8000-000000000001');
  assert.equal(payload.startedAt, new Date(1_000).toISOString());
  assert.equal(payload.endedAt, new Date(90_000).toISOString());
  assert.equal(payload.resultSummary.winnerId, 'player-a');
  assert.deepEqual(
    payload.players.map((player) => [player.userId, player.seat, player.placement, player.won]),
    [
      ['player-a', 1, 1, true],
      ['player-b', 2, 2, false],
    ],
  );
  assert.deepEqual(payload.players[0].stats, { rolls: 15, sixes: 2, captures: 1 });
});

test('abandoned started match preserves player stats but does not award wins or placements', () => {
  const started = startedRoom();
  const payload = buildMatchResultPayload(started, 'abandoned', 120_000, 'all_players_expired');
  assert.equal(payload.status, 'abandoned');
  assert.deepEqual(payload.resultSummary, { winnerId: null, reason: 'all_players_expired', ruleset: 'classic' });
  assert.ok(payload.players.every((player) => player.won === false && player.placement === null));
});

test('empty lobbies are ignored while migrated legacy matches retain results without inventing a start time', () => {
  const lobby = createRoomSnapshot({ roomCode: 'room000001', host: identity('player-a') });
  assert.equal(buildMatchResultPayload(lobby, 'abandoned', 5_000, 'empty_lobby'), null);

  const legacy = {
    ...startedRoom(),
    matchId: '00000000-0000-4000-8000-000000000002',
    startedAt: null,
  };
  const payload = buildMatchResultPayload(legacy, 'abandoned', 120_000, 'all_players_expired');
  assert.equal(payload.startedAt, null);
  assert.equal(payload.status, 'abandoned');

  const unMigrated = { ...legacy, matchId: undefined };
  assert.equal(buildMatchResultPayload(unMigrated, 'abandoned', 120_000, 'all_players_expired'), null);
});

test('quick_clash match result records ruleset in resultSummary', () => {
  let snapshot = createRoomSnapshot({
    roomCode: 'room000009',
    matchId: '00000000-0000-4000-8000-000000000009',
    host: identity('player-a'),
    ruleset: 'quick_clash',
  });
  snapshot = connectPlayer(snapshot, identity('player-a'), 100, false);
  snapshot = connectPlayer(snapshot, identity('player-b'), 100, false);
  snapshot = setPlayerReady(snapshot, 'player-a', true);
  snapshot = setPlayerReady(snapshot, 'player-b', true);
  snapshot = startMatch(snapshot, 'player-a', 1_000);
  const finished = {
    ...snapshot,
    phase: 'finished',
    endedAt: 40_000,
    gameState: { ...snapshot.gameState, phase: 'finished', winnerId: 'player-a' },
  };
  const payload = buildMatchResultPayload(finished, 'finished', 40_000, 'game_won');
  assert.equal(payload.resultSummary.ruleset, 'quick_clash');
});
