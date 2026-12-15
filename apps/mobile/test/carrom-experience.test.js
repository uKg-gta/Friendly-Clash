import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { URL } from 'node:url';
import { CARROM_BASELINE_OFFSET, getStrikerCoordinates } from '@friendly-clash/game-core';
import {
  boardToViewCoords,
  computeSlingshotAim,
  getSeatRotationRadians,
  getSliderDirectionSign,
  resolveCarromBoardMode,
  viewToBoardAngle,
  viewToBoardCoords,
} from '../src/features/rooms/carromBoardMode.js';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('resolveCarromBoardMode defaults to 3d, respects 2.5d choice, and falls back to 2.5d on GL error', () => {
  assert.equal(resolveCarromBoardMode(), '3d');
  assert.equal(resolveCarromBoardMode('3d', null), '3d');
  assert.equal(resolveCarromBoardMode('2.5d', null), '2.5d');
  assert.equal(resolveCarromBoardMode('3d', new Error('GL context lost')), '2.5d');
  assert.equal(resolveCarromBoardMode('3d', 'init failed'), '2.5d');
});

test('seat rotation always puts the active player baseline at bottom (+Y) with consistent slider direction', () => {
  for (const [playerCount, seats] of [
    [2, [0, 1]],
    [4, [0, 1, 2, 3]],
  ]) {
    for (const seat of seats) {
      const rot = getSeatRotationRadians(seat, playerCount);
      const center = getStrikerCoordinates(seat, playerCount, 0);
      const viewCenter = boardToViewCoords(center.x, center.y, rot);
      assert.ok(Math.abs(viewCenter.x) < 1e-4, `seat ${seat}/${playerCount} center x should be 0`);
      assert.ok(
        Math.abs(viewCenter.y - CARROM_BASELINE_OFFSET) < 1e-4,
        `seat ${seat}/${playerCount} baseline should map to +Y bottom`,
      );

      // Round-trip board <-> view coordinate conversion
      const back = viewToBoardCoords(viewCenter.x, viewCenter.y, rot);
      assert.ok(Math.abs(back.x - center.x) < 1e-5);
      assert.ok(Math.abs(back.y - center.y) < 1e-5);

      // Slider direction sign ensures moving visual slider right moves view X positive
      const sign = getSliderDirectionSign(seat, playerCount, rot);
      const rightBoard = getStrikerCoordinates(seat, playerCount, sign);
      const rightView = boardToViewCoords(rightBoard.x, rightBoard.y, rot);
      assert.ok(rightView.x > 0, `seat ${seat}/${playerCount} right slider should map to +X`);
    }
  }
});

test('viewToBoardAngle reverses board rotation cleanly', () => {
  const rot = Math.PI / 2;
  const viewUp = -Math.PI / 2;
  const boardAngle = viewToBoardAngle(viewUp, rot);
  assert.ok(Math.abs(Math.abs(boardAngle) - Math.PI) < 1e-6);
});

test('computeSlingshotAim cancels tiny pulls, clamps max power, and builds bounce trajectory', () => {
  const tiny = computeSlingshotAim({
    strikerViewX: 0,
    strikerViewY: 0.69,
    pullViewX: 0.01,
    pullViewY: 0.7,
  });
  assert.equal(tiny.armed, false);
  assert.equal(tiny.guidePoints.length, 0);

  // Pulling straight down (+Y) shoots straight up (-Y, -PI/2)
  const straight = computeSlingshotAim({
    strikerViewX: 0,
    strikerViewY: 0.69,
    pullViewX: 0,
    pullViewY: 1.5,
  });
  assert.equal(straight.armed, true);
  assert.equal(straight.power, 1);
  assert.ok(Math.abs(straight.viewAngle + Math.PI / 2) < 1e-6);
  assert.ok(straight.guidePoints.length >= 2);

  // Pulling down-left shoots up-right and produces a wall-bounce preview segment
  const bank = computeSlingshotAim({
    strikerViewX: 0.4,
    strikerViewY: 0.69,
    pullViewX: -0.2,
    pullViewY: 1.2,
  });
  assert.equal(bank.armed, true);
  assert.equal(bank.guidePoints.length, 3);
});

test('CarromGameScreen uses 3D default, optional 2.5D switch in MORE menu, and unified 4-button HUD', () => {
  const screen = read('../src/features/rooms/CarromGameScreen.tsx');
  const rooms = read('../src/features/rooms/RoomsScreen.tsx');

  assert.match(screen, /useState<CarromBoardMode>\('3d'\)/);
  assert.match(screen, /CarromScene3D/);
  assert.match(screen, /CarromBoard25D/);
  assert.match(screen, /3D Board \(Default\)/);
  assert.match(screen, /2\.5D Top-Down/);
  assert.match(screen, /Carrom Settings/);
  assert.match(screen, /<Text style=\{styles\.socialLabel\}>CHAT<\/Text>/);
  assert.match(screen, /<Text style=\{styles\.socialLabel\}>REACT<\/Text>/);
  assert.match(screen, /EMOJIS/);
  assert.match(screen, /STICKERS/);
  assert.match(screen, /<Text style=\{styles\.socialLabel\}>VOICE<\/Text>/);
  assert.match(screen, /<Text style=\{styles\.socialLabel\}>MORE<\/Text>/);

  assert.match(rooms, /parseCarromGameView/);
  assert.match(rooms, /CarromGameScreen/);
  assert.match(rooms, /Start Carrom/);
  assert.match(rooms, /lobby\.players\.length === 2 \|\| lobby\.players\.length === 4/);
  assert.match(rooms, /Carrom requires 2 \(1v1\) or 4 \(2v2\) players to start\./);
  assert.match(rooms, /type: 'shoot'/);
  assert.match(screen, /Your Turn · Pocket White/);
  assert.match(screen, /Your Turn · Pocket Black/);
  assert.match(screen, /colorTagWhite/);
  assert.match(screen, /\[lastShotTurn, game\.players\.length\]/);
});

test('Checkpoint 4 enables Carrom across feature flags, room creation, Home, Rooms, Profile, and bumps versionCode', () => {
  const flags = read('../src/features/featureAvailability.ts');
  const client = read('../src/lib/cloudflare-room-client.ts');
  const home = read('../src/features/home/HomeScreen.tsx');
  const rooms = read('../src/features/rooms/RoomsScreen.tsx');
  const profile = read('../app/(tabs)/profile.tsx');
  const appJson = JSON.parse(read('../app.json'));

  assert.match(flags, /\bcarrom: true\b/);
  assert.match(client, /gameType !== 'ludo' && gameType !== 'uno' && gameType !== 'carrom'/);
  assert.match(home, /invitations\[0\]!\.game === 'carrom'/);
  assert.match(home, /Classic Carrom/);
  assert.doesNotMatch(home, /Pick your game/);
  assert.match(rooms, /featureAvailability\.carrom/);
  assert.match(rooms, /3D Carrom Room Settings/);
  assert.match(rooms, /hostGame === 'carrom'/);
  assert.doesNotMatch(rooms, /Black &amp; White/);
  assert.doesNotMatch(rooms, /All 4 tokens home/);
  assert.doesNotMatch(rooms, /When off, only seated players/);
  assert.match(profile, /if \(entry\.game === 'carrom'\)/);
  assert.match(profile, /shotsTaken/);
  assert.ok(appJson.expo.android.versionCode >= 18);
});
