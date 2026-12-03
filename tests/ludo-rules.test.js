import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { computeLegalMoves } from '../apps/web/ludo/scripts/engine/rules.js';
import { TRACK, PLAYERS, getLogicalCoords, getTrackIndex, SAFE_TRACK_INDICES } from '../apps/web/ludo/scripts/config/board.js';
import { createGameController } from '../apps/web/ludo/scripts/controller/game-controller.js';
import { createAnimations } from '../apps/web/ludo/scripts/animations/animations.js';

function makeState(steps, activePlayerIndices = [0, 1, 2, 3]) {
  return {
    mode: activePlayerIndices.length === 2 ? 'duo' : 'classic',
    activePlayerIndices,
    turnCursor: 0,
    tokens: steps.map(player => player.map(value => ({
      steps: value,
      renderX: 0,
      renderY: 0,
      renderZ: 0,
      scale: 1
    }))),
    phase: 'awaiting_roll',
    diceValue: 6,
    consecutiveSixes: 0,
    legalTokenIndices: [],
    stats: { rolls: 0, captures: 0, sixes: 0 },
    effects: [],
    diceAnim: { active: false, displayFace: 6 }
  };
}

function makeHarness(steps, activePlayerIndices, random = Math.random) {
  const state = makeState(steps, activePlayerIndices);
  let moveDone = null;
  let entryDone = null;
  let captured = [];
  const currentPlayerIndex = () => state.activePlayerIndices[state.turnCursor];
  const sound = {
    playDiceTumble() {}, playForfeit() {}, playEntryPop() {}, playHop() {},
    playCapture() {}, playHomeSparkle() {}, playVictory() {}
  };
  let captureDone = null;
  const controller = createGameController({
    state, currentPlayerIndex,
    initTokens() {
      state.tokens = allInYard().map((player, pIdx) => player.map((value, tokenIdx) => {
        const pos = getLogicalCoords(pIdx, tokenIdx, value);
        return { steps: value, renderX: pos.x, renderY: pos.y, renderZ: 0, scale: 1 };
      }));
    },
    sound, random,
    clearEventLog() {}, logGameEvent() {}, updateUI() {}, drawDice() {},
    setControlsEnabled() {}, showToast() {}, triggerAvatarReaction() {},
    animateSingleArc(_p, _t, _from, _to, _duration, _peak, done) { entryDone = done; },
    animateWaypoints(_p, _t, _waypoints, done) { moveDone = done; },
    animateCapturedTokensHome(items, done) {
      captured = items;
      captureDone = done;
    },
    spawnHomeSparkle() {}, spawnCaptureImpact() {}, spawnVictoryConfetti() {}
  });
  return {
    state, controller, currentPlayerIndex,
    finishMoveAnimation() { assert.ok(moveDone); const done = moveDone; moveDone = null; done(); },
    finishEntryAnimation() { assert.ok(entryDone); const done = entryDone; entryDone = null; done(); },
    finishCaptureAnimation() {
      assert.ok(captureDone);
      const done = captureDone;
      captureDone = null;
      done();
    },
    get captured() { return captured; }
  };
}

const allInYard = () => [
  [-1, -1, -1, -1], [-1, -1, -1, -1],
  [-1, -1, -1, -1], [-1, -1, -1, -1]
];

test('tokens in the yard can only enter on a six', () => {
  const state = makeState(allInYard());
  assert.deepEqual(computeLegalMoves(state, 0, 5), []);
  assert.deepEqual(computeLegalMoves(state, 0, 6), [0, 1, 2, 3]);
});

test('a token finishes only on an exact roll to step 56', () => {
  const state = makeState([[55, 54, 0, -1], [-1, -1, -1, -1], [-1, -1, -1, -1], [-1, -1, -1, -1]]);
  assert.deepEqual(computeLegalMoves(state, 0, 1), [0, 1, 2]);
  assert.deepEqual(computeLegalMoves(state, 0, 2), [1, 2]);
});

test('finished tokens cannot move again', () => {
  const state = makeState([[56, 10, -1, -1], [-1, -1, -1, -1], [-1, -1, -1, -1], [-1, -1, -1, -1]]);
  assert.deepEqual(computeLegalMoves(state, 0, 6), [1, 2, 3]);
});

test('logical token progress is committed before the visual movement finishes', () => {
  const h = makeHarness([[2, -1, -1, -1], ...allInYard().slice(1)]);
  h.state.phase = 'awaiting_move';
  h.state.diceValue = 3;
  h.state.legalTokenIndices = [0];

  h.controller.executeMove(0, 0);

  assert.equal(h.state.tokens[0][0].steps, 5);
  assert.equal(h.state.phase, 'animating');
  assert.equal(h.state.turnCursor, 0);
});

test('rolling a six grants an extra turn after a legal move', () => {
  const h = makeHarness([[0, -1, -1, -1], [-1, -1, -1, -1], [-1, -1, -1, -1], [-1, -1, -1, -1]]);
  h.state.phase = 'awaiting_move';
  h.state.diceValue = 6;
  h.state.legalTokenIndices = [0];
  h.controller.executeMove(0, 0);
  h.finishMoveAnimation();
  assert.equal(h.state.tokens[0][0].steps, 6);
  assert.equal(h.state.turnCursor, 0);
  assert.equal(h.state.phase, 'awaiting_roll');
});

test('a six with no legal move still grants the extra turn', () => {
  const h = makeHarness([[56, 56, 56, 56], [-1, -1, -1, -1], [-1, -1, -1, -1], [-1, -1, -1, -1]]);
  h.controller.handleRollResolved(0, 6, null);
  assert.equal(h.state.phase, 'awaiting_roll');
  assert.equal(h.state.turnCursor, 0);
});

test('the third consecutive six forfeits the turn without moving a token', async () => {
  const h = makeHarness(allInYard());
  h.state.consecutiveSixes = 2;
  h.controller.handleRollResolved(0, 6, null);
  assert.equal(h.state.tokens[0][0].steps, -1);
  await new Promise(resolve => setTimeout(resolve, 1000));
  assert.equal(h.state.turnCursor, 1);
  assert.equal(h.state.consecutiveSixes, 0);
  assert.equal(h.state.tokens[0][0].steps, -1);
});

test('a non-six resets the consecutive-six counter', () => {
  const h = makeHarness([[0, -1, -1, -1], [-1, -1, -1, -1], [-1, -1, -1, -1], [-1, -1, -1, -1]]);
  h.state.consecutiveSixes = 2;
  h.controller.handleRollResolved(0, 2, null);
  assert.equal(h.state.consecutiveSixes, 0);
});

test('reset cancels pending delayed turn advances from no-move and three-six rolls', () => {
  const originalSetTimeout = globalThis.setTimeout;
  const originalClearTimeout = globalThis.clearTimeout;
  const originalDocument = globalThis.document;
  const scheduled = [];
  const cleared = [];
  globalThis.setTimeout = (callback, delay) => {
    const id = scheduled.length + 1;
    scheduled.push({ id, callback, delay });
    return id;
  };
  globalThis.clearTimeout = id => cleared.push(id);
  globalThis.document = {
    getElementById() {
      return { classList: { remove() {}, toggle() {} } };
    }
  };

  try {
    const h = makeHarness([[56, 56, 56, 56], [-1, -1, -1, -1], [-1, -1, -1, -1], [-1, -1, -1, -1]]);
    h.controller.handleRollResolved(0, 2, null);
    assert.equal(scheduled.at(-1).delay, 650);
    h.controller.resetGame('classic');
    assert.ok(cleared.includes(scheduled.at(-1).id));
    assert.equal(h.state.turnCursor, 0);
    assert.equal(h.state.phase, 'awaiting_roll');

    h.state.consecutiveSixes = 2;
    h.controller.handleRollResolved(0, 6, null);
    assert.equal(scheduled.at(-1).delay, 950);
    h.controller.resetGame('duo');
    assert.ok(cleared.includes(scheduled.at(-1).id));
    assert.equal(h.state.turnCursor, 0);
    assert.equal(h.state.phase, 'awaiting_roll');
  } finally {
    globalThis.setTimeout = originalSetTimeout;
    globalThis.clearTimeout = originalClearTimeout;
    if (originalDocument === undefined) delete globalThis.document;
    else globalThis.document = originalDocument;
  }
});

test('a capture on a non-safe main-track square sends the opposing token to the yard', () => {
  const h = makeHarness([[3, -1, -1, -1], [-1, -1, -1, -1], [32, -1, -1, -1], [-1, -1, -1, -1]]);
  h.state.phase = 'awaiting_move';
  h.state.diceValue = 3;
  h.state.legalTokenIndices = [0];
  h.controller.executeMove(0, 0);
  assert.equal(h.state.tokens[0][0].steps, 6);
  assert.equal(h.state.tokens[2][0].steps, -1);
  assert.equal(h.state.stats.captures, 1);
  assert.equal(h.captured.length, 0);
  h.finishMoveAnimation();
  assert.equal(h.captured.length, 1);
  h.finishCaptureAnimation();
  assert.equal(h.state.tokens[2][0].steps, -1);
  assert.equal(h.state.stats.captures, 1);
  assert.equal(h.state.turnCursor, 0);
  assert.equal(h.state.phase, 'awaiting_roll');
});

test('all eight safe squares never capture', () => {
  for (const safeIndex of [...SAFE_TRACK_INDICES]) {
    const mover = safeIndex === 0 ? 1 : 0;
    const opponent = mover === 0 ? 1 : 0;
    const fromSteps = (safeIndex - PLAYERS[mover].startIndex - 1 + 52) % 52;
    const opponentSteps = (safeIndex - PLAYERS[opponent].startIndex + 52) % 52;
    const steps = allInYard();
    steps[mover][0] = fromSteps;
    steps[opponent][0] = opponentSteps;
    const h = makeHarness(steps);
    h.state.phase = 'awaiting_move';
    h.state.diceValue = 1;
    h.state.legalTokenIndices = [0];
    h.controller.executeMove(mover, 0);
    h.finishMoveAnimation();
    assert.equal(h.captured.length, 0, `safe square ${safeIndex} must not capture`);
    assert.equal(h.state.tokens[opponent][0].steps, opponentSteps);
    assert.equal(h.state.stats.captures, 0);
  }
});

test('multi-capture returns every eligible opposing token but grants only one extra turn', () => {
  const h = makeHarness([[3, -1, -1, -1], [-1, -1, -1, -1], [32, -1, -1, -1], [-1, 19, -1, -1]]);
  h.state.phase = 'awaiting_move';
  h.state.diceValue = 3;
  h.state.legalTokenIndices = [0];
  h.controller.executeMove(0, 0);
  h.finishMoveAnimation();
  assert.equal(h.captured.length, 2);
  h.finishCaptureAnimation();
  assert.equal(h.state.tokens[2][0].steps, -1);
  assert.equal(h.state.tokens[3][1].steps, -1);
  assert.equal(h.state.stats.captures, 2);
  assert.equal(h.state.turnCursor, 0);
  assert.equal(h.state.phase, 'awaiting_roll');
});

test('tokens on every home-path step and at step 56 cannot be captured', () => {
  const h = makeHarness([[3, -1, -1, -1], [-1, -1, -1, -1], [32, 51, 55, -1], [52, 53, 54, 56]]);
  h.state.phase = 'awaiting_move';
  h.state.diceValue = 3;
  h.state.legalTokenIndices = [0];
  h.controller.executeMove(0, 0);
  h.finishMoveAnimation();
  assert.deepEqual(h.captured, [{ pIdx: 2, tokenIdx: 0 }]);
  h.finishCaptureAnimation();
  assert.equal(h.state.tokens[2][1].steps, 51);
  assert.equal(h.state.tokens[2][2].steps, 55);
  assert.deepEqual(h.state.tokens[3].map(token => token.steps), [52, 53, 54, 56]);
});

test('capture-return animation resets every captured token and completes exactly once', () => {
  const state = makeState([[-1, -1, -1, -1], [-1, -1, -1, -1], [32, 33, -1, -1], [-1, -1, -1, -1]]);
  const sound = { playHop() {} };
  const animations = createAnimations({ state, sound, getLogicalCoords, PLAYERS });
  let completions = 0;
  state.tokens[2][0].steps = -1;
  state.tokens[2][1].steps = -1;
  animations.animateCapturedTokensHome([
    { pIdx: 2, tokenIdx: 0 },
    { pIdx: 2, tokenIdx: 1 }
  ], () => { completions += 1; });

  assert.equal(state.tokens[2][0].steps, -1);
  assert.equal(state.tokens[2][1].steps, -1);
  assert.doesNotThrow(() => state.tokenAnim.done());
  assert.equal(state.tokens[2][0].steps, -1);
  assert.equal(state.tokens[2][1].steps, -1);
  for (const tokenIdx of [0, 1]) {
    const expected = getLogicalCoords(2, tokenIdx, -1);
    const token = state.tokens[2][tokenIdx];
    assert.equal(token.renderX, expected.x);
    assert.equal(token.renderY, expected.y);
    assert.equal(token.renderZ, 0);
    assert.equal(token.scale, 1);
  }
  assert.equal(completions, 1);
});

test('a player wins when all four tokens reach step 56', () => {
  const h = makeHarness([[54, 56, 56, 56], [-1, -1, -1, -1], [-1, -1, -1, -1], [-1, -1, -1, -1]]);
  const originalSetTimeout = globalThis.setTimeout;
  globalThis.setTimeout = () => 1;
  try {
    h.state.phase = 'awaiting_move';
    h.state.diceValue = 2;
    h.state.legalTokenIndices = [0];
    h.controller.executeMove(0, 0);
    h.finishMoveAnimation();
    assert.deepEqual(h.state.tokens[0].map(token => token.steps), [56, 56, 56, 56]);
    assert.equal(h.state.phase, 'victory');
  } finally {
    globalThis.setTimeout = originalSetTimeout;
  }
});

test('turn order follows activePlayerIndices and turnCursor in Classic and Duo', () => {
  const classic = makeHarness(allInYard(), [0, 1, 2, 3]);
  assert.equal(classic.currentPlayerIndex(), 0);
  classic.controller.advanceTurn();
  assert.equal(classic.currentPlayerIndex(), 1);
  classic.controller.advanceTurn();
  assert.equal(classic.currentPlayerIndex(), 2);
  classic.controller.advanceTurn();
  assert.equal(classic.currentPlayerIndex(), 3);
  classic.controller.advanceTurn();
  assert.equal(classic.currentPlayerIndex(), 0);

  const duo = makeHarness(allInYard(), [0, 2]);
  assert.equal(duo.currentPlayerIndex(), 0);
  duo.controller.advanceTurn();
  assert.equal(duo.currentPlayerIndex(), 2);
  duo.controller.advanceTurn();
  assert.equal(duo.currentPlayerIndex(), 0);
});

test('reaching home does not independently grant an extra turn', () => {
  const h = makeHarness(allInYard());
  h.controller.finishMoveResolution(0, 3, false);
  assert.equal(h.state.turnCursor, 1);
  assert.equal(h.state.phase, 'awaiting_roll');
});

test('board track contains 52 cells and track lookup rejects steps outside 0..50', () => {
  assert.equal(TRACK.length, 52);
  for (let player = 0; player < 4; player += 1) {
    assert.equal(getTrackIndex(player, -1), -1);
    assert.equal(getTrackIndex(player, 51), -1);
    assert.equal(getTrackIndex(player, 56), -1);
    for (let step = 0; step <= 50; step += 1) {
      assert.ok(getTrackIndex(player, step) >= 0 && getTrackIndex(player, step) < 52);
    }
  }
  assert.deepEqual([...SAFE_TRACK_INDICES].sort((a, b) => a - b), [0, 8, 13, 21, 26, 34, 39, 47]);
});

test('logical coordinates cover yard, track, home path and finish for every player/token', () => {
  for (let player = 0; player < 4; player += 1) {
    for (let token = 0; token < 4; token += 1) {
      for (let step = -1; step <= 56; step += 1) {
        const point = getLogicalCoords(player, token, step);
        assert.ok(Number.isFinite(point.x) && Number.isFinite(point.y), `invalid coordinates: player ${player}, token ${token}, step ${step}`);
      }
    }
    for (let offset = 0; offset < 5; offset += 1) {
      const point = getLogicalCoords(player, 0, 51 + offset);
      assert.deepEqual(point, {
        x: PLAYERS[player].homePath[offset][0] + 0.5,
        y: PLAYERS[player].homePath[offset][1] + 0.5
      });
    }
  }
});

test('pure roll resolution covers legal moves, no-move extra turns and third-six forfeits', async () => {
  const { resolveRoll } = await import('../apps/web/ludo/scripts/engine/rules.js');
  const yard = makeState(allInYard());
  assert.deepEqual(resolveRoll(yard, 0, 5), { consecutiveSixes: 0, forfeited: false, legalTokenIndices: [], noLegalMove: true, grantsExtraTurn: false });
  assert.deepEqual(resolveRoll(yard, 0, 6), { consecutiveSixes: 1, forfeited: false, legalTokenIndices: [0, 1, 2, 3], noLegalMove: false, grantsExtraTurn: false });
  yard.consecutiveSixes = 2;
  assert.deepEqual(resolveRoll(yard, 0, 6), { consecutiveSixes: 3, forfeited: true, legalTokenIndices: [], noLegalMove: false, grantsExtraTurn: false });
  const allFinished = makeState([[56, 56, 56, 56], ...allInYard().slice(1)]);
  assert.equal(resolveRoll(allFinished, 0, 6).grantsExtraTurn, true);
});

test('pure move planning identifies entry, exact home arrival and victory without mutating state', async () => {
  const { planMove } = await import('../apps/web/ludo/scripts/engine/rules.js');
  const entryState = makeState(allInYard());
  const entry = planMove(entryState, 0, 0, 6);
  assert.equal(entry.enteredFromYard, true);
  assert.equal(entry.toSteps, 0);
  assert.deepEqual(entry.capturedTokens, []);
  assert.equal(entryState.tokens[0][0].steps, -1);
  const homeState = makeState([[56, 56, 56, 54], ...allInYard().slice(1)]);
  const home = planMove(homeState, 0, 3, 2);
  assert.equal(home.reachedHome, true);
  assert.equal(home.wouldWin, true);
  assert.equal(home.toSteps, 56);
  assert.deepEqual(home.capturedTokens, []);
  assert.equal(homeState.tokens[0][3].steps, 54);
});

test('pure move planning detects every opposing token on a non-safe destination', async () => {
  const { planMove } = await import('../apps/web/ludo/scripts/engine/rules.js');
  const state = makeState([[3, -1, -1, -1], [-1, -1, -1, -1], [32, -1, -1, -1], [-1, 19, -1, -1]]);
  const plan = planMove(state, 0, 0, 3);
  assert.deepEqual(plan.capturedTokens, [{ pIdx: 2, tokenIdx: 0 }, { pIdx: 3, tokenIdx: 1 }]);
  assert.equal(plan.didCapture, true);
  assert.equal(state.tokens[0][0].steps, 3);
});

test('pure turn resolution preserves six/capture bonus and no home-arrival bonus', async () => {
  const { resolveMoveTurn, getNextTurnCursor } = await import('../apps/web/ludo/scripts/engine/rules.js');
  assert.deepEqual(resolveMoveTurn(6, false), { extraTurn: true, reason: 'rolled a 6' });
  assert.deepEqual(resolveMoveTurn(3, true), { extraTurn: true, reason: 'capture bonus' });
  assert.deepEqual(resolveMoveTurn(3, false), { extraTurn: false, reason: null });
  assert.equal(getNextTurnCursor([0, 2], 0), 1);
  assert.equal(getNextTurnCursor([0, 2], 1), 0);
});

test('Ludo interface describes local gameplay without implying server authority', async () => {
  const html = await readFile(new URL('../apps/web/ludo/index.html', import.meta.url), 'utf8');
  const ui = await readFile(new URL('../apps/web/ludo/scripts/ui/game-ui.js', import.meta.url), 'utf8');
  const controller = await readFile(new URL('../apps/web/ludo/scripts/controller/game-controller.js', import.meta.url), 'utf8');
  assert.match(html, /Dice Roll/);
  assert.match(html, /Local Game Log/);
  assert.match(html, /Local Demo/);
  assert.match(html, /id="gameStateBadge"/);
  assert.doesNotMatch(html, /Authoritative|Simulated Server|Server Ready/i);
  assert.doesNotMatch(ui, /server-confirmed|Server Ready/i);
  assert.doesNotMatch(controller, /requestServerRoll|handleServerRollConfirmed|executeAuthoritativeMove|Server confirmed/i);
});


test('dice rolls use the injected random source for deterministic outcomes', () => {
  const originalDocument = globalThis.document;
  globalThis.document = {
    getElementById(id) {
      if (id === 'gameStateBadge') return { textContent: '' };
      return { classList: { toggle() {} } };
    }
  };
  try {
    const h = makeHarness(allInYard(), undefined, () => 0.999);
    h.controller.requestRoll();
    assert.equal(h.state.diceAnim.targetValue, 6);
    assert.equal(h.state.stats.rolls, 1);
    assert.equal(h.state.stats.sixes, 1);
  } finally {
    if (originalDocument === undefined) delete globalThis.document;
    else globalThis.document = originalDocument;
  }
});

test('a move animation callback from before reset cannot mutate the new game', () => {
  const originalDocument = globalThis.document;
  globalThis.document = {
    getElementById() {
      return { classList: { toggle() {} } };
    }
  };
  try {
    const h = makeHarness([[3, -1, -1, -1], ...allInYard().slice(1)]);
    h.state.phase = 'awaiting_move';
    h.state.diceValue = 2;
    h.state.legalTokenIndices = [0];
    h.controller.executeMove(0, 0);
    const finishStaleAnimation = h.finishMoveAnimation;
    h.controller.resetGame('classic');
    finishStaleAnimation();
    assert.equal(h.state.tokens[0][0].steps, 3);
    assert.equal(h.state.turnCursor, 0);
    assert.equal(h.state.phase, 'awaiting_roll');
  } finally {
    if (originalDocument === undefined) delete globalThis.document;
    else globalThis.document = originalDocument;
  }
});

test('controller applies an exact non-six roll to reach home', () => {
  const h = makeHarness([[53, -1, -1, -1], ...allInYard().slice(1)]);
  h.state.phase = 'awaiting_move';
  h.state.diceValue = 3;
  h.state.legalTokenIndices = [0];
  h.controller.executeMove(0, 0);
  h.finishMoveAnimation();
  assert.equal(h.state.tokens[0][0].steps, 56);
  assert.equal(h.state.phase, 'awaiting_roll');
  assert.equal(h.state.turnCursor, 1);
});
