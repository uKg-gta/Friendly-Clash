import test from 'node:test';
import assert from 'node:assert/strict';
import { bindInteractions } from '../apps/web/ludo/scripts/ui/interactions.js';

class FakeElement {
  constructor(dataset = {}) {
    this.dataset = dataset;
    this.listeners = new Map();
    this.className = '';
    this.textContent = '';
    this.value = '75';
    this.disabled = false;
    this.attributes = {};
    this.classList = {
      values: new Set(),
      toggle: (name, force) => {
        const enabled = force === undefined ? !this.classList.values.has(name) : force;
        if (enabled) this.classList.values.add(name);
        else this.classList.values.delete(name);
        return enabled;
      },
      contains: name => this.classList.values.has(name),
      add: name => this.classList.values.add(name),
      remove: name => this.classList.values.delete(name)
    };
    this.style = { setProperty() {} };
  }
  addEventListener(type, callback) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(callback);
  }
  removeEventListener(type, callback) {
    this.listeners.set(type, (this.listeners.get(type) || []).filter(fn => fn !== callback));
  }
  dispatch(type, event = {}) {
    const e = { target: this, currentTarget: this, preventDefault() { this.defaultPrevented = true; }, ...event };
    for (const callback of this.listeners.get(type) || []) callback(e);
    return e;
  }
  setAttribute(name, value) { this.attributes[name] = value; }
  getBoundingClientRect() { return { left: 0, top: 0 }; }
}

function makeHarness(overrides = {}) {
  const ids = [
    'diceBtn', 'modeClassicBtn', 'modeDuoBtn', 'resetGameBtn',
    'gridOverlayBtn', 'soundToggleBtn', 'volumeSlider', 'volumeVal',
    'fontSelect', 'perspectiveSlider', 'perspectiveVal', 'rematchBtn',
    'closeModalBtn', 'victoryModal'
  ];
  const elements = Object.fromEntries(ids.map(id => [id, new FakeElement()]));
  const demos = ['entry', 'move', 'capture'].map(demo => new FakeElement({ demo }));
  const document = {
    getElementById(id) {
      if (!elements[id]) throw new Error('Unexpected element lookup: ' + id);
      return elements[id];
    },
    querySelectorAll(selector) {
      return selector === '.showcase-btn' ? demos : [];
    },
    documentElement: { style: { setProperty() {} } }
  };
  const windowListeners = new Map();
  const window = {
    addEventListener(type, callback) {
      if (!windowListeners.has(type)) windowListeners.set(type, []);
      windowListeners.get(type).push(callback);
    },
    dispatch(type, event = {}) {
      const e = { preventDefault() { this.defaultPrevented = true; }, ...event };
      for (const callback of windowListeners.get(type) || []) callback(e);
      return e;
    }
  };
  const originalDocument = globalThis.document;
  const originalWindow = globalThis.window;
  globalThis.document = document;
  globalThis.window = window;

  const state = {
    phase: 'awaiting_roll', mode: 'classic', showLogicalGrid: false,
    legalTokenIndices: [], keyboardSelectedTokenIndex: null,
    activePlayerIndices: [0, 1, 2, 3], turnCursor: 0,
    tokens: Array.from({ length: 4 }, () => [
      { renderX: 10, renderY: 10 }, { renderX: 20, renderY: 20 },
      { renderX: 30, renderY: 30 }, { renderX: 40, renderY: 40 }
    ])
  };
  const calls = { moves: [], rolls: 0, resets: [], demos: [], toasts: [], closed: 0 };
  const sound = { enabled: true, volume: 0.75 };
  bindInteractions({
    state, sound,
    currentPlayerIndex: () => state.activePlayerIndices[state.turnCursor],
    executeMove: (...args) => calls.moves.push(args),
    requestRoll: () => {
      calls.rolls += 1;
      if (state.phase === 'awaiting_roll') state.phase = 'rolling';
    },
    resetGame: mode => {
      calls.resets.push(mode);
      state.mode = mode;
      state.phase = 'awaiting_roll';
      state.legalTokenIndices = [];
    },
    runShowcase: kind => calls.demos.push(kind),
    boardCanvas: elements.boardCanvas = new FakeElement(),
    project: x => ({ x: x * 10, y: x * 10 }),
    unproject: (x, y) => ({ lx: x / 10, ly: y / 10 }),
    getBoardMetrics: () => ({ baseSize: 500 }),
    showToast: message => calls.toasts.push(message),
    boardKeyboardStatus: new FakeElement(),
    closeVictoryModal: () => { calls.closed += 1; }
  });

  return {
    state, elements, demos, calls, sound, window,
    restore() {
      if (originalDocument === undefined) delete globalThis.document;
      else globalThis.document = originalDocument;
      if (originalWindow === undefined) delete globalThis.window;
      else globalThis.window = originalWindow;
    }
  };
}

test('mode and reset controls reset the selected room without stale legal moves', () => {
  const h = makeHarness();
  try {
    h.state.phase = 'awaiting_move';
    h.state.legalTokenIndices = [0, 2];
    h.elements.modeDuoBtn.dispatch('click');
    assert.deepEqual(h.calls.resets, ['duo']);
    assert.equal(h.state.phase, 'awaiting_roll');
    assert.deepEqual(h.state.legalTokenIndices, []);

    h.elements.resetGameBtn.dispatch('click');
    h.elements.modeClassicBtn.dispatch('click');
    assert.deepEqual(h.calls.resets, ['duo', 'duo', 'classic']);
  } finally { h.restore(); }
});

test('keyboard focus, arrow navigation, and Enter move the selected active-player token', () => {
  const h = makeHarness();
  try {
    h.state.phase = 'awaiting_move';
    h.state.activePlayerIndices = [0, 2];
    h.state.turnCursor = 1;
    h.state.legalTokenIndices = [1, 3];

    h.elements.boardCanvas.dispatch('focus');
    assert.equal(h.state.keyboardSelectedTokenIndex, 1);
    h.elements.boardCanvas.dispatch('keydown', { key: 'ArrowRight' });
    assert.equal(h.state.keyboardSelectedTokenIndex, 3);
    h.elements.boardCanvas.dispatch('keydown', { key: 'Enter' });

    assert.deepEqual(h.calls.moves, [[2, 3]]);
    assert.equal(h.state.keyboardSelectedTokenIndex, null);
  } finally { h.restore(); }
});

test('pointer selection executes only the nearest highlighted token', () => {
  const h = makeHarness();
  try {
    h.state.phase = 'awaiting_move';
    h.state.legalTokenIndices = [0, 1];
    h.elements.boardCanvas.dispatch('pointerdown', { clientX: 205, clientY: 205 });
    assert.deepEqual(h.calls.moves, [[0, 1]]);

    h.state.phase = 'animating';
    h.elements.boardCanvas.dispatch('pointerdown', { clientX: 105, clientY: 105 });
    assert.deepEqual(h.calls.moves, [[0, 1]]);
  } finally { h.restore(); }
});

test('global Space shortcut rolls once and does not roll again while rolling', () => {
  const h = makeHarness();
  try {
    const first = h.window.dispatch('keydown', { code: 'Space' });
    const second = h.window.dispatch('keydown', { code: 'Space' });
    assert.equal(first.defaultPrevented, true);
    assert.equal(second.defaultPrevented, undefined);
    assert.equal(h.calls.rolls, 1);
  } finally { h.restore(); }
});

test('showcase buttons route their selected demo and sound/grid controls update state', () => {
  const h = makeHarness();
  try {
    h.demos[1].dispatch('click');
    assert.deepEqual(h.calls.demos, ['move']);

    h.elements.gridOverlayBtn.dispatch('click');
    assert.equal(h.state.showLogicalGrid, true);
    assert.equal(h.elements.gridOverlayBtn.classList.contains('active'), true);
    assert.equal(h.calls.toasts.length, 1);

    h.elements.soundToggleBtn.dispatch('click');
    assert.equal(h.sound.enabled, false);
    assert.equal(h.elements.soundToggleBtn.textContent, 'Sound: Off');
  } finally { h.restore(); }
});
