import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import test from 'node:test';

const here = dirname(fileURLToPath(import.meta.url));
const source = (path) => readFileSync(resolve(here, '../src/features/rooms', path), 'utf8');

test('starting a server-authoritative room opens the replacement full-screen Ludo page', () => {
  const rooms = source('RoomsScreen.tsx');
  const game = source('LudoGameScreen.tsx');

  assert.match(rooms, /joined\.onMessage\('game_state'/);
  assert.match(rooms, /lobby\.phase !== 'lobby' && game/);
  assert.match(rooms, /<LudoGameScreen/);
  assert.match(game, /<Modal visible/);
  assert.match(game, /presentationStyle="fullScreen"/);
});

test('the replacement board sends only the existing authoritative roll and token-move intents', () => {
  const rooms = source('RoomsScreen.tsx');
  const game = source('LudoGameScreen.tsx');
  const scene = source('LudoScene3D.tsx');

  assert.match(rooms, /action: \{ type: 'roll' \}/);
  assert.match(rooms, /action: \{ type: 'move_token', tokenIndex \}/);
  assert.match(game, /game\.legalTokenIndices\.map/);
  assert.match(scene, /game\.legalTokenIndices\.includes\(tokenIndex\)/);
  assert.doesNotMatch(scene, /Math\.random\(/);
});

test('the mobile board is 3D and derives board geometry from game-core', () => {
  const scene = source('LudoScene3D.tsx');

  assert.match(scene, /from 'expo-gl'/);
  assert.match(scene, /from 'three'/);
  assert.match(scene, /LUDO_TRACK_COORDINATES/);
  assert.match(scene, /LUDO_HOME_LANES/);
  assert.match(scene, /LUDO_YARD_POSITIONS/);
  assert.match(scene, /getLudoBoardPosition/);
});

test('native graphics dependencies are declared by the mobile workspace', () => {
  const mobilePackage = JSON.parse(readFileSync(resolve(here, '../package.json'), 'utf8'));

  assert.ok(mobilePackage.dependencies['expo-gl']);
  assert.ok(mobilePackage.dependencies.three);
});
