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
