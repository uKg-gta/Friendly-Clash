import assert from 'node:assert/strict';
import test from 'node:test';
import { DartsRuleError, dartsGame, scoreDartCoordinates } from '../dist/index.js';

const zeroSpreadRng = () => 0;

test('scoreDartCoordinates scores bullseye, outer bull, triple 20, double 6, single 3, and miss accurately', () => {
  assert.deepEqual(scoreDartCoordinates(0, 0), {
    segment: 50,
    multiplier: 2,
    ring: 'bullseye',
    points: 50,
    label: 'BULL',
  });
  assert.deepEqual(scoreDartCoordinates(0.1, 0), {
    segment: 25,
    multiplier: 1,
    ring: 'outer_bull',
    points: 25,
    label: '25',
  });
  // Straight up (-Y) at triple radius (0.60) is T20
  assert.deepEqual(scoreDartCoordinates(0, -0.6), {
    segment: 20,
    multiplier: 3,
    ring: 'triple',
    points: 60,
    label: 'T20',
  });
  // Straight right (+X) at double radius (0.96) is D6
  assert.deepEqual(scoreDartCoordinates(0.96, 0), {
    segment: 6,
    multiplier: 2,
    ring: 'double',
    points: 12,
    label: 'D6',
  });
  // Straight down (+Y) at single inner (0.35) is S3
  assert.deepEqual(scoreDartCoordinates(0, 0.35), {
    segment: 3,
    multiplier: 1,
    ring: 'single_inner',
    points: 3,
    label: 'S3',
  });
  // Outside board is miss
  assert.deepEqual(scoreDartCoordinates(1.05, 0), {
    segment: 0,
    multiplier: 0,
    ring: 'miss',
    points: 0,
    label: 'MISS',
  });
});

test('Darts 301 Straight-Out handles turn rotation, bust restore, and exact checkout win', () => {
  let state = dartsGame.createInitialState({ players: [{ id: 'p1' }, { id: 'p2' }], ruleset: '301' });
  assert.equal(state.players[0].score, 301);
  assert.equal(state.players[1].score, 301);

  // p1 throws 3 x T20 = 180 -> 121 remaining
  for (let i = 0; i < 3; i += 1) {
    state = dartsGame.applyAction(
      state,
      { type: 'throw_dart', playerId: 'p1', aimX: 0, aimY: -0.6, accuracy: 1 },
      zeroSpreadRng,
    ).state;
  }
  assert.equal(state.players[0].score, 121);
  assert.equal(state.currentPlayerIndex, 1);

  // p2 throws 3 misses -> stays 301, turn returns to p1
  for (let i = 0; i < 3; i += 1) {
    state = dartsGame.applyAction(
      state,
      { type: 'throw_dart', playerId: 'p2', aimX: 1.15, aimY: 0, accuracy: 1 },
      zeroSpreadRng,
    ).state;
  }
  assert.equal(state.players[1].score, 301);
  assert.equal(state.currentPlayerIndex, 0);
  assert.equal(state.round, 2);

  // p1 has 121: throws T20 (60 -> 61), T20 (60 -> 1), T20 (60 -> -59 BUST! Restores to 121)
  state = dartsGame.applyAction(
    state,
    { type: 'throw_dart', playerId: 'p1', aimX: 0, aimY: -0.6, accuracy: 1 },
    zeroSpreadRng,
  ).state;
  state = dartsGame.applyAction(
    state,
    { type: 'throw_dart', playerId: 'p1', aimX: 0, aimY: -0.6, accuracy: 1 },
    zeroSpreadRng,
  ).state;
  assert.equal(state.players[0].score, 1);
  const bustTx = dartsGame.applyAction(
    state,
    { type: 'throw_dart', playerId: 'p1', aimX: 0, aimY: -0.6, accuracy: 1 },
    zeroSpreadRng,
  );
  state = bustTx.state;
  assert.equal(state.players[0].score, 121);
  assert.equal(state.currentPlayerIndex, 1);
  assert.ok(bustTx.events.some((e) => e.type === 'turn_busted'));

  // p2 throws 3 misses again
  for (let i = 0; i < 3; i += 1) {
    state = dartsGame.applyAction(
      state,
      { type: 'throw_dart', playerId: 'p2', aimX: 1.15, aimY: 0, accuracy: 1 },
      zeroSpreadRng,
    ).state;
  }

  // p1 checks out 121: T20 (60 -> 61), BULL (50 -> 11), S11 (11 -> 0 WIN!)
  state = dartsGame.applyAction(
    state,
    { type: 'throw_dart', playerId: 'p1', aimX: 0, aimY: -0.6, accuracy: 1 },
    zeroSpreadRng,
  ).state;
  state = dartsGame.applyAction(
    state,
    { type: 'throw_dart', playerId: 'p1', aimX: 0, aimY: 0, accuracy: 1 },
    zeroSpreadRng,
  ).state;
  assert.equal(state.players[0].score, 11);
  // Straight left (-X) is wedge 11
  const winTx = dartsGame.applyAction(
    state,
    { type: 'throw_dart', playerId: 'p1', aimX: -0.35, aimY: 0, accuracy: 1 },
    zeroSpreadRng,
  );
  state = winTx.state;
  assert.equal(dartsGame.isFinished(state), true);
  assert.equal(state.players[0].score, 0);
  assert.equal(state.winnerId, 'p1');
  assert.equal(dartsGame.getResult(state)?.winnerId, 'p1');
});

test('Darts high_score finishes after 3 rounds (9 darts per player) and crowns higher score', () => {
  let state = dartsGame.createInitialState({ players: [{ id: 'p1' }, { id: 'p2' }], ruleset: 'high_score' });
  assert.equal(state.maxRounds, 3);

  for (let round = 0; round < 3; round += 1) {
    for (let d = 0; d < 3; d += 1) {
      state = dartsGame.applyAction(
        state,
        { type: 'throw_dart', playerId: 'p1', aimX: 0, aimY: 0, accuracy: 1 },
        zeroSpreadRng,
      ).state;
    }
    for (let d = 0; d < 3; d += 1) {
      state = dartsGame.applyAction(
        state,
        { type: 'throw_dart', playerId: 'p2', aimX: 0, aimY: -0.6, accuracy: 1 },
        zeroSpreadRng,
      ).state;
    }
  }

  assert.equal(dartsGame.isFinished(state), true);
  assert.equal(state.players[0].score, 450);
  assert.equal(state.players[1].score, 540);
  assert.equal(state.winnerId, 'p2');
});

test('Darts rejects invalid throw parameters and out-of-turn throws', () => {
  const state = dartsGame.createInitialState({ players: [{ id: 'p1' }, { id: 'p2' }], ruleset: '501' });
  assert.throws(
    () => dartsGame.applyAction(state, { type: 'throw_dart', playerId: 'p2', aimX: 0, aimY: 0, accuracy: 1 }),
    (err) => err instanceof DartsRuleError && err.code === 'NOT_YOUR_TURN',
  );
  assert.throws(
    () => dartsGame.applyAction(state, { type: 'throw_dart', playerId: 'p1', aimX: 2, aimY: 0, accuracy: 1 }),
    (err) => err instanceof DartsRuleError && err.code === 'INVALID_THROW_PARAMETERS',
  );
});
