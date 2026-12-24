import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { URL } from 'node:url';
import { SCRIBBLE_WORD_BANK, getScribbleWordPool } from '@friendly-clash/game-core';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('Scribble bundles 120 Classic and 60 Indian/Hinglish offline words', () => {
  assert.equal(SCRIBBLE_WORD_BANK.length, 180);
  assert.equal(getScribbleWordPool('classic').length, 120);
  assert.equal(getScribbleWordPool('indian_mix').length, 180);
});

test('ScribbleCanvas uses Skia Canvas/Path and enforces stroke & point caps', () => {
  const canvas = read('../src/features/scribble/ScribbleCanvas.tsx');
  assert.match(canvas, /@shopify\/react-native-skia/);
  assert.match(canvas, /SCRIBBLE_MAX_POINTS_PER_STROKE/);
  assert.match(canvas, /SCRIBBLE_MAX_STROKES_PER_TURN/);
  assert.match(canvas, /SCRIBBLE_PALETTE/);
  assert.match(canvas, /PanResponder\.create/);
  assert.match(canvas, /onCommitStroke/);
  assert.match(canvas, /onUndo/);
  assert.match(canvas, /onClear/);
});

test('ScribbleGameScreen renders word choices, Guess Tray, round summary, podium, and unchanged 4-button HUD', () => {
  const screen = read('../src/features/scribble/ScribbleGameScreen.tsx');
  assert.match(screen, /ScribbleCanvas/);
  assert.match(screen, /useVoiceChat/);
  assert.match(screen, /Choose a secret word/);
  assert.match(screen, /Type your guess/);
  assert.match(screen, /guessed the word!/);
  assert.match(screen, /So close!/);
  assert.match(screen, /SCRIBBLE COMPLETE/);
  assert.match(screen, /<Text style=\{styles\.hudLabel\}>Chat<\/Text>/);
  assert.match(screen, /<Text style=\{styles\.hudLabel\}>React<\/Text>/);
  assert.match(screen, /styles\.hudLabel\}>.*Voice/);
  assert.match(screen, /<Text style=\{styles\.hudLabel\}>More<\/Text>/);
});

test('Phase 16 wires Scribble across mobile screens and Rules Book', () => {
  const flags = read('../src/features/featureAvailability.ts');
  const client = read('../src/lib/cloudflare-room-client.ts');
  const dbTypes = read('../src/lib/database.types.ts');
  const rooms = read('../src/features/rooms/RoomsScreen.tsx');
  const home = read('../src/features/home/HomeScreen.tsx');
  const friends = read('../src/features/friends/FriendsScreen.tsx');

  assert.match(flags, /\bscribble: true\b/);
  assert.match(client, /gameType !== 'scribble'/);
  assert.match(dbTypes, /'indian_mix'/);

  assert.match(rooms, /parseScribbleGameView/);
  assert.match(rooms, /ScribbleGameScreen/);
  assert.match(rooms, /featureAvailability\.scribble/);
  assert.match(rooms, /Scribble Room Settings/);
  assert.match(rooms, /Start Scribble/);
  assert.match(rooms, /type: 'choose_word'/);
  assert.match(rooms, /type: 'draw_stroke'/);
  assert.match(rooms, /type: 'undo_stroke'/);
  assert.match(rooms, /type: 'clear_canvas'/);
  assert.match(rooms, /type: 'submit_guess'/);
  assert.match(rooms, /type: 'advance_turn'/);
  assert.match(rooms, /Scribble \(2–10 players\)/);

  assert.match(home, /invitations\[0\]!\.game === 'scribble'/);
  assert.match(friends, /invite\.game === 'scribble'/);
});
