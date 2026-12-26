import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PEN_FIGHT_RULESETS,
  PEN_FIGHT_SKINS,
  PenFightRuleError,
  createInitialDeskPens,
  penFightGame,
  simulatePenFightFlick,
} from '../dist/index.js';

test('Pen Fight center flick drives straight while off-center flick whips with spin', () => {
  const players = [
    { id: 'p1', seat: 1, skin: 'ballpoint', roundWins: 0 },
    { id: 'p2', seat: 2, skin: 'gel', roundWins: 0 },
  ];
  const initialPens = createInitialDeskPens(players);
  const startAngle = initialPens[0].angle;

  // Flick straight along +X from center (contactOffset = 0)
  const straight = simulatePenFightFlick(initialPens, 'p1', 0, 0, 0.35);
  assert.ok(straight.pens[0].x > initialPens[0].x, 'center flick should move pen toward +X');
  assert.ok(Math.abs(straight.pens[0].angle - startAngle) < 0.01, 'center flick should not spin pen');

  // Flick along +X at tip (contactOffset = 0.9) on a vertical pen (angle = PI/2) -> produces torque/spin
  const whipped = simulatePenFightFlick(initialPens, 'p1', 0.9, 0, 0.35);
  assert.ok(Math.abs(whipped.pens[0].angle - startAngle) > 0.25, 'off-center flick should spin pen significantly');

  // Deterministic repeatability
  const repeat = simulatePenFightFlick(initialPens, 'p1', 0.9, 0, 0.35);
  assert.deepEqual(whipped, repeat);
});

test('Pen Fight cosmetic skins have identical physics and do not consume a turn', () => {
  const state = penFightGame.createInitialState({
    players: [{ id: 'p1' }, { id: 'p2' }],
    ruleset: 'best_of_3',
  });
  assert.deepEqual([...PEN_FIGHT_RULESETS], ['best_of_3', 'best_of_5']);
  assert.equal(PEN_FIGHT_SKINS.length, 4);

  const skinTx = penFightGame.applyAction(state, { type: 'select_pen_skin', playerId: 'p1', skin: 'heavy_metal' });
  assert.equal(skinTx.state.players[0].skin, 'heavy_metal');
  assert.equal(skinTx.state.pens[0].skin, 'heavy_metal');
  assert.equal(skinTx.state.currentPlayerIndex, 0);
  assert.equal(skinTx.events[0].type, 'pen_skin_selected');

  // Same flick with ballpoint vs heavy_metal produces identical positions
  const flickA = simulatePenFightFlick(state.pens, 'p1', 0.5, 0, 0.5);
  const flickB = simulatePenFightFlick(skinTx.state.pens, 'p1', 0.5, 0, 0.5);
  assert.equal(flickA.pens[0].x, flickB.pens[0].x);
  assert.equal(flickA.pens[0].y, flickB.pens[0].y);
  assert.equal(flickA.pens[0].angle, flickB.pens[0].angle);
});

test('Pen Fight 2P best_of_3 resolves rounds on knock-off and finishes at 2 round wins', () => {
  let state = penFightGame.createInitialState({
    players: [{ id: 'p1' }, { id: 'p2' }],
    ruleset: 'best_of_3',
  });

  // Round 1: p1 flicks straight left (-X) off the desk so p2 wins round 1
  const r1 = penFightGame.applyAction(state, {
    type: 'flick_pen',
    playerId: 'p1',
    contactOffset: 0,
    angle: Math.PI,
    power: 1,
  });
  state = r1.state;
  assert.equal(state.players[1].roundWins, 1);
  assert.equal(state.roundNumber, 2);
  assert.equal(state.lastRoundWinnerId, 'p2');
  assert.equal(
    state.pens.every((p) => p.onDesk),
    true,
  );

  // Round 2: starter rotates to p2; p2 flicks gently on desk, then p1 flicks off desk so p2 wins match 2-0
  const r2a = penFightGame.applyAction(state, {
    type: 'flick_pen',
    playerId: 'p2',
    contactOffset: 0,
    angle: Math.PI,
    power: 0.15,
  });
  state = r2a.state;
  assert.equal(state.phase, 'playing');

  const r2b = penFightGame.applyAction(state, {
    type: 'flick_pen',
    playerId: 'p1',
    contactOffset: 0,
    angle: Math.PI,
    power: 1,
  });
  state = r2b.state;
  assert.equal(penFightGame.isFinished(state), true);
  assert.equal(state.winnerId, 'p2');
  assert.ok(r2b.events.some((e) => e.type === 'match_finished' && e.winnerId === 'p2'));

  const result = penFightGame.getResult(state);
  assert.equal(result?.winnerId, 'p2');
  assert.equal(result?.standings[0].playerId, 'p2');
  assert.equal(result?.standings[0].placement, 1);
});

test('Pen Fight supports 3P/4P free-for-all and skips eliminated pens within a round', () => {
  let state = penFightGame.createInitialState({
    players: [{ id: 'p1' }, { id: 'p2' }, { id: 'p3' }],
    ruleset: 'best_of_5',
  });
  assert.equal(state.targetWins, 3);

  // p1 flicks straight off the left/bottom edge
  const tx1 = penFightGame.applyAction(state, {
    type: 'flick_pen',
    playerId: 'p1',
    contactOffset: 0,
    angle: Math.PI,
    power: 1,
  });
  state = tx1.state;
  assert.equal(state.pens[0].onDesk, false);
  assert.equal(state.roundNumber, 1);
  assert.equal(state.players[state.currentPlayerIndex].id, 'p2');

  // p2 taps lightly, p3 taps lightly -> turn should skip p1 and return to p2
  state = penFightGame.applyAction(state, {
    type: 'flick_pen',
    playerId: 'p2',
    contactOffset: 0,
    angle: Math.PI,
    power: 0.12,
  }).state;
  assert.equal(state.players[state.currentPlayerIndex].id, 'p3');

  state = penFightGame.applyAction(state, {
    type: 'flick_pen',
    playerId: 'p3',
    contactOffset: 0,
    angle: Math.PI / 2,
    power: 0.12,
  }).state;
  assert.equal(state.players[state.currentPlayerIndex].id, 'p2');
});

test('Pen Fight validates player count, turn ownership, and flick bounds', () => {
  assert.throws(
    () => penFightGame.createInitialState({ players: [{ id: 'p1' }] }),
    (err) => err instanceof PenFightRuleError && err.code === 'INVALID_PLAYER_COUNT',
  );
  const state = penFightGame.createInitialState({ players: [{ id: 'p1' }, { id: 'p2' }] });
  assert.throws(
    () =>
      penFightGame.applyAction(state, {
        type: 'flick_pen',
        playerId: 'p2',
        contactOffset: 0,
        angle: 0,
        power: 0.5,
      }),
    (err) => err instanceof PenFightRuleError && err.code === 'NOT_YOUR_TURN',
  );
  assert.throws(
    () =>
      penFightGame.applyAction(state, {
        type: 'flick_pen',
        playerId: 'p1',
        contactOffset: 1.5,
        angle: 0,
        power: 0.5,
      }),
    (err) => err instanceof PenFightRuleError && err.code === 'INVALID_FLICK',
  );
});
