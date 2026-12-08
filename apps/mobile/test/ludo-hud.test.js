import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
const here = dirname(fileURLToPath(import.meta.url));
const screenPath = resolve(here, '../src/features/rooms/LudoGameScreen.tsx');
const hudPath = resolve(here, '../src/features/rooms/LudoHud.tsx');
test('Part B HUD exposes all four player docks, progress, dice and camera presets', async () => {
  const hud = await readFile(hudPath, 'utf8');
  for (const color of ['red', 'green', 'yellow', 'blue']) assert.match(hud, new RegExp(color + ':'));
  for (const label of ['3D Iso', 'Cinematic', 'Top-Down', 'Home {home}/4', 'cap', 'tap a glowing pawn to hop'])
    assert.ok(hud.includes(label), label);
  assert.match(hud, /turnSecondsRemaining/);
});
test('Auto-1 is opt-in, persisted locally, and only submits a sole legal move through onMove', async () => {
  const screen = await readFile(screenPath, 'utf8');
  assert.match(screen, /ludo\.auto-move-single/);
  assert.match(screen, /game\.legalTokenIndices\.length !== 1/);
  assert.match(screen, /autoMoveHandled\.current === key/);
  assert.match(screen, /onMove\(tokenIndex\)/);
  assert.match(screen, /Auto-1/);
});
