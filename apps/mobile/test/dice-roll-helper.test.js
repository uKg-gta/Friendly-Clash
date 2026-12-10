import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import {
  extractDiceRollFromEvents,
  formatDiceStatusBanner,
  getCentralDieDisplay,
  getDockDieValue,
} from '../src/features/rooms/diceRollHelper.js';

const here = dirname(fileURLToPath(import.meta.url));
const readRoomSource = (name) => readFileSync(resolve(here, '../src/features/rooms', name), 'utf8');

test('extractDiceRollFromEvents captures no-legal-move rolls even when turn advances immediately', () => {
  const roll = extractDiceRollFromEvents(
    [
      { type: 'dice_rolled', playerId: 'p1', value: 5 },
      { type: 'no_legal_move', playerId: 'p1', roll: 5 },
      { type: 'turn_changed', fromPlayerId: 'p1', toPlayerId: 'p2' },
    ],
    7,
  );
  assert.deepEqual(roll, {
    sequence: 7,
    playerId: 'p1',
    value: 5,
    noLegalMove: true,
    threeSixes: false,
  });
});

test('extractDiceRollFromEvents captures three-sixes turn forfeit rolls', () => {
  const roll = extractDiceRollFromEvents(
    [
      { type: 'dice_rolled', playerId: 'p2', value: 6 },
      { type: 'turn_forfeited', playerId: 'p2', reason: 'three_sixes' },
      { type: 'turn_changed', fromPlayerId: 'p2', toPlayerId: 'p1' },
    ],
    12,
  );
  assert.deepEqual(roll, {
    sequence: 12,
    playerId: 'p2',
    value: 6,
    noLegalMove: false,
    threeSixes: true,
  });
});

test('extractDiceRollFromEvents returns null for non-dice event batches', () => {
  assert.equal(extractDiceRollFromEvents([{ type: 'token_moved', playerId: 'p1', tokenIndex: 0 }], 3), null);
});

test('getCentralDieDisplay keeps rolled value visible to all players when game.diceValue is null', () => {
  const lastDiceRoll = { sequence: 4, playerId: 'p1', value: 5, noLegalMove: true, threeSixes: false };
  assert.deepEqual(getCentralDieDisplay({ diceValue: null, currentPlayerId: 'p2', lastDiceRoll }), {
    value: 5,
    playerId: 'p1',
    sequence: 4,
  });
});

test('getDockDieValue shows rolled number on roller dock during reveal window and clears after', () => {
  const lastDiceRoll = { sequence: 4, playerId: 'p1', value: 5, noLegalMove: true, threeSixes: false };
  assert.equal(
    getDockDieValue({
      playerId: 'p1',
      currentPlayerId: 'p2',
      phase: 'awaiting_roll',
      diceValue: null,
      lastDiceRoll,
      rollRevealActive: true,
    }),
    5,
  );
  assert.equal(
    getDockDieValue({
      playerId: 'p1',
      currentPlayerId: 'p2',
      phase: 'awaiting_roll',
      diceValue: null,
      lastDiceRoll,
      rollRevealActive: false,
    }),
    null,
  );
});

test('formatDiceStatusBanner announces no-legal-move rolls for both roller and opponent', () => {
  const lastDiceRoll = { sequence: 4, playerId: 'p1', value: 5, noLegalMove: true, threeSixes: false };
  assert.equal(
    formatDiceStatusBanner({
      phase: 'awaiting_roll',
      currentPlayerId: 'p2',
      currentPlayerName: 'Opponent',
      currentUserId: 'p1',
      diceValue: null,
      lastDiceRoll,
      lastRollerName: 'You',
      rollRevealActive: true,
      rollPending: false,
    }),
    'You rolled 5 — no legal move.',
  );
  assert.equal(
    formatDiceStatusBanner({
      phase: 'awaiting_roll',
      currentPlayerId: 'p2',
      currentPlayerName: 'Opponent',
      currentUserId: 'p2',
      diceValue: null,
      lastDiceRoll,
      lastRollerName: 'Umang',
      rollRevealActive: true,
      rollPending: false,
    }),
    'Umang rolled 5 — no legal move.',
  );
});

test('LudoGameScreen removes duplicate top-right settings icon and Open Text Chat button from voice sheet', () => {
  const screen = readRoomSource('LudoGameScreen.tsx');
  assert.doesNotMatch(screen, /accessibilityLabel="Open game settings"/);
  assert.doesNotMatch(screen, /OPEN TEXT CHAT/);
  assert.match(screen, /statusBarTranslucent/);
  assert.match(screen, /⋯/);
});
