import test from 'node:test';
import assert from 'node:assert/strict';
import { createGameController } from '../apps/web/ludo/scripts/controller/game-controller.js';
import { getLogicalCoords } from '../apps/web/ludo/scripts/config/board.js';

function makeState(steps) {
  return {
    mode: 'classic',
    activePlayerIndices: [0, 1, 2, 3],
    turnCursor: 0,
    tokens: steps.map((player, pIdx) => player.map((value, tokenIdx) => {
      const pos = getLogicalCoords(pIdx, tokenIdx, value);
      return { steps: value, renderX: pos.x, renderY: pos.y, renderZ: 0, scale: 1 };
    })),
    phase: 'awaiting_roll',
    diceValue: 6,
    consecutiveSixes: 0,
    legalTokenIndices: [],
    keyboardSelectedTokenIndex: null,
    stats: { rolls: 0, captures: 0, sixes: 0 },
    effects: [],
    diceAnim: { active: false, displayFace: 6 },
    tokenAnim: null
  };
}

const yard = () => Array.from({ length: 4 }, () => [-1, -1, -1, -1]);

function withDocument(run) {
  const original = globalThis.document;
  globalThis.document = {
    getElementById() {
      return { classList: { toggle() {} } };
    }
  };
  try { run(); }
  finally {
    if (original === undefined) delete globalThis.document;
    else globalThis.document = original;
  }
}

function makeHarness(steps) {
  const state = makeState(steps);
  let arcDone = null;
  let waypointsDone = null;
  let captureDone = null;
  const resetTokens = () => {
    state.tokens = yard().map((player, pIdx) => player.map((value, tokenIdx) => {
      const pos = getLogicalCoords(pIdx, tokenIdx, value);
      return { steps: value, renderX: pos.x, renderY: pos.y, renderZ: 0, scale: 1 };
    }));
  };
  const controller = createGameController({
    state,
    currentPlayerIndex: () => state.activePlayerIndices[state.turnCursor],
    initTokens: resetTokens,
    sound: {
      playDiceTumble() {}, playEntryPop() {}, playHop() {}, playCapture() {},
      playHomeSparkle() {}, playForfeit() {}, playVictory() {}
    },
    clearEventLog() {}, logGameEvent() {}, updateUI() {}, drawDice() {},
    setControlsEnabled() {}, showToast() {}, triggerAvatarReaction() {},
    animateSingleArc(_p, _t, _from, _to, _duration, _peak, done) { arcDone = done; },
    animateWaypoints(_p, _t, _waypoints, done) { waypointsDone = done; },
    animateCapturedTokensHome(_items, done) { captureDone = done; },
    spawnHomeSparkle() {}, spawnCaptureImpact() {}, spawnVictoryConfetti() {}
  });
  return {
    state, controller,
    get arcDone() { return arcDone; },
    get waypointsDone() { return waypointsDone; },
    get captureDone() { return captureDone; },
    finishWaypoints() { const done = waypointsDone; waypointsDone = null; assert.ok(done); done(); }
  };
}

test('reset during dice animation invalidates its delayed roll callback', () => withDocument(() => {
  const h = makeHarness(yard());
  h.controller.requestRoll(6);
  const staleDiceCompletion = h.state.diceAnim.onComplete;
  assert.equal(h.state.diceAnim.active, true);

  h.controller.resetGame('classic');
  staleDiceCompletion();

  assert.equal(h.state.phase, 'awaiting_roll');
  assert.equal(h.state.turnCursor, 0);
  assert.deepEqual(h.state.legalTokenIndices, []);
  assert.equal(h.state.tokens[0][0].steps, -1);
  assert.equal(h.state.diceAnim.active, false);
}));

test('reset during yard-entry arc invalidates the animation completion', () => withDocument(() => {
  const h = makeHarness(yard());
  h.state.phase = 'awaiting_move';
  h.state.diceValue = 6;
  h.state.legalTokenIndices = [0];
  h.controller.executeMove(0, 0);
  const staleCompletion = h.arcDone;
  assert.equal(typeof staleCompletion, 'function');

  h.controller.resetGame('classic');
  staleCompletion();

  assert.equal(h.state.tokens[0][0].steps, -1);
  assert.equal(h.state.phase, 'awaiting_roll');
  assert.equal(h.state.turnCursor, 0);
}));

test('reset during waypoint movement invalidates the animation completion', () => withDocument(() => {
  const steps = yard();
  steps[0][0] = 2;
  const h = makeHarness(steps);
  h.state.phase = 'awaiting_move';
  h.state.diceValue = 2;
  h.state.legalTokenIndices = [0];
  h.controller.executeMove(0, 0);
  const staleCompletion = h.waypointsDone;
  assert.equal(typeof staleCompletion, 'function');

  h.controller.resetGame('classic');
  staleCompletion();

  assert.equal(h.state.tokens[0][0].steps, -1);
  assert.equal(h.state.phase, 'awaiting_roll');
  assert.equal(h.state.turnCursor, 0);
}));

test('reset during capture-return animation invalidates the turn completion', () => withDocument(() => {
  const steps = yard();
  steps[0][0] = 3;
  steps[2][0] = 32;
  const h = makeHarness(steps);
  h.state.phase = 'awaiting_move';
  h.state.diceValue = 3;
  h.state.legalTokenIndices = [0];
  h.controller.executeMove(0, 0);
  h.finishWaypoints();
  const staleCompletion = h.captureDone;
  assert.equal(typeof staleCompletion, 'function');

  h.controller.resetGame('classic');
  staleCompletion();

  assert.equal(h.state.tokens[0][0].steps, -1);
  assert.equal(h.state.tokens[2][0].steps, -1);
  assert.equal(h.state.stats.captures, 0);
  assert.equal(h.state.phase, 'awaiting_roll');
  assert.equal(h.state.turnCursor, 0);
}));


test('showcases start from isolated token, turn, statistics, and effects state', () => withDocument(() => {
  const initial = yard();
  initial[1][2] = 17;
  initial[3][3] = 51;
  const h = makeHarness(initial);
  h.state.stats = { rolls: 8, captures: 4, sixes: 3 };
  h.state.effects = [{ type: 'ring', startTime: 0, duration: 1000 }];
  h.state.tokenAnim = { type: 'hop' };

  h.controller.runShowcase('capture');

  assert.deepEqual(h.state.tokens[0].map(token => token.steps), [3, -1, -1, -1]);
  assert.deepEqual(h.state.tokens[2].map(token => token.steps), [32, -1, -1, -1]);
  assert.deepEqual(h.state.tokens[1].map(token => token.steps), [-1, -1, -1, -1]);
  assert.deepEqual(h.state.tokens[3].map(token => token.steps), [-1, -1, -1, -1]);
  assert.deepEqual(h.state.stats, { rolls: 1, captures: 0, sixes: 0 });
  assert.deepEqual(h.state.effects, []);
  assert.equal(h.state.tokenAnim, null);
  assert.equal(h.state.phase, 'rolling');

  const staleRollCompletion = h.state.diceAnim.onComplete;
  h.controller.runShowcase('entry');
  staleRollCompletion();

  assert.equal(h.state.tokens[0][0].steps, -1);
  assert.deepEqual(h.state.tokens.slice(1).flat().map(token => token.steps), Array(12).fill(-1));
  assert.deepEqual(h.state.stats, { rolls: 1, captures: 0, sixes: 1 });
  assert.equal(h.state.diceAnim.targetValue, 6);
  assert.equal(h.state.phase, 'rolling');
}));

test('starting a new showcase cancels pending demo timers and clears prior visual effects', () => withDocument(() => {
  const originalSetTimeout = globalThis.setTimeout;
  const originalClearTimeout = globalThis.clearTimeout;
  const scheduled = [];
  const cleared = [];
  globalThis.setTimeout = (callback, delay) => {
    const id = scheduled.length + 1;
    scheduled.push({ id, callback, delay });
    return id;
  };
  globalThis.clearTimeout = id => cleared.push(id);

  try {
    const h = makeHarness(yard());
    h.controller.runShowcase('entry');
    h.state.diceAnim.onComplete();
    const demoTimer = scheduled.find(item => item.delay === 260);
    assert.ok(demoTimer);

    h.state.effects.push({ type: 'sparkle', startTime: 0, duration: 1000 });
    h.controller.runShowcase('move');

    assert.ok(cleared.includes(demoTimer.id));
    assert.deepEqual(h.state.effects, []);
    assert.equal(h.state.tokens[0][0].steps, 2);
    assert.equal(h.state.phase, 'rolling');
  } finally {
    globalThis.setTimeout = originalSetTimeout;
    globalThis.clearTimeout = originalClearTimeout;
  }
}));
