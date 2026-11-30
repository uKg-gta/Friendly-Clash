import test from "node:test";
import assert from "node:assert/strict";
import { bindBoardKeyboardControls } from "../apps/web/ludo/scripts/ui/keyboard-controls.js";
import { createVictoryModalControls } from "../apps/web/ludo/scripts/ui/victory-modal.js";

function createEventTarget() {
  const listeners = new Map();
  return {
    attributes: {},
    addEventListener(type, callback) {
      const callbacks = listeners.get(type) || [];
      callbacks.push(callback);
      listeners.set(type, callbacks);
    },
    removeEventListener(type, callback) {
      listeners.set(type, (listeners.get(type) || []).filter((item) => item !== callback));
    },
    dispatch(type, event) {
      for (const callback of listeners.get(type) || []) callback(event);
    },
    setAttribute(name, value) { this.attributes[name] = value; }
  };
}

test("board keyboard controls cycle legal tokens and execute the selected token", () => {
  const boardCanvas = createEventTarget();
  const state = { phase: "awaiting_move", legalTokenIndices: [1, 3, 2] };
  const moves = [];
  const announcements = [];
  bindBoardKeyboardControls({
    boardCanvas,
    state,
    currentPlayerIndex: () => 2,
    executeMove: (...args) => moves.push(args),
    announce: (message) => announcements.push(message)
  });

  assert.equal(boardCanvas.tabIndex, 0);
  assert.equal(boardCanvas.attributes.role, "group");

  const press = (key) => {
    let prevented = false;
    boardCanvas.dispatch("keydown", {
      key,
      preventDefault() { prevented = true; }
    });
    return prevented;
  };

  assert.equal(press("ArrowRight"), true);
  assert.equal(state.keyboardSelectedTokenIndex, 3);
  assert.match(announcements.at(-1), /Token 4 of 4 selected/);
  assert.equal(press("ArrowLeft"), true);
  assert.match(announcements.at(-1), /Token 2 of 4 selected/);
  assert.equal(press("Enter"), true);
  assert.equal(state.keyboardSelectedTokenIndex, null);
  assert.deepEqual(moves, [[2, 1]]);
});

test("board keyboard controls ignore keys when a token cannot be moved", () => {
  const boardCanvas = createEventTarget();
  const state = { phase: "awaiting_roll", legalTokenIndices: [] };
  let moved = false;
  bindBoardKeyboardControls({
    boardCanvas,
    state,
    currentPlayerIndex: () => 0,
    executeMove: () => { moved = true; },
    announce: () => {}
  });
  let prevented = false;
  boardCanvas.dispatch("keydown", { key: "Enter", preventDefault() { prevented = true; } });
  assert.equal(prevented, false);
  assert.equal(moved, false);
});

test("victory modal traps keyboard focus, closes on Escape, and restores focus", () => {
  const modalListeners = new Map();
  const focused = [];
  const previous = { focus: () => focused.push("previous") };
  const first = { disabled: false, focus: () => focused.push("first") };
  const last = { disabled: false, focus: () => focused.push("last") };
  let activeElement = previous;
  const modal = {
    tabIndex: 0,
    ownerDocument: { get activeElement() { return activeElement; } },
    classList: {
      value: false,
      contains() { return this.value; },
      add() { this.value = true; },
      remove() { this.value = false; }
    },
    addEventListener(type, callback) { modalListeners.set(type, callback); },
    removeEventListener(type) { modalListeners.delete(type); },
    querySelectorAll() { return [first, last]; },
    contains(element) { return element === first || element === last; },
    focus() { focused.push("modal"); }
  };
  const controls = createVictoryModalControls({ modal, initialFocus: first });
  controls.open();
  activeElement = first;
  assert.equal(modal.classList.contains("open"), true);
  assert.equal(focused.at(-1), "first");

  let prevented = false;
  modalListeners.get("keydown")({
    key: "Tab",
    shiftKey: true,
    preventDefault() { prevented = true; }
  });
  assert.equal(prevented, true);
  assert.equal(focused.at(-1), "last");

  modalListeners.get("keydown")({
    key: "Escape",
    preventDefault() {}
  });
  assert.equal(modal.classList.contains("open"), false);
  assert.equal(focused.at(-1), "previous");
});
