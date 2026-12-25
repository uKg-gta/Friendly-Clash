import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { URL } from 'node:url';
import { DARTS_RULESETS, DARTS_WEDGE_ORDER } from '@friendly-clash/game-core';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('Darts defines standard 20-wedge order and 301 / 501 / High Score rulesets', () => {
  assert.equal(DARTS_WEDGE_ORDER.length, 20);
  assert.deepEqual([...DARTS_RULESETS], ['301', '501', 'high_score']);
});

test('DartboardCanvas uses Skia Canvas/Path/Circle and aiming precision controls', () => {
  const canvas = read('../src/features/darts/DartboardCanvas.tsx');
  assert.match(canvas, /@shopify\/react-native-skia/);
  assert.match(canvas, /DARTS_WEDGE_ORDER/);
  assert.match(canvas, /DARTS_RADII/);
  assert.match(canvas, /PanResponder\.create/);
  assert.match(canvas, /onThrowDart/);
  assert.match(canvas, /Throw Dart/);
});

test('DartsGameScreen renders scoreboard, 3-dart visit tray, DartboardCanvas, and unchanged 4-button HUD', () => {
  const screen = read('../src/features/darts/DartsGameScreen.tsx');
  assert.match(screen, /DartboardCanvas/);
  assert.match(screen, /useVoiceChat/);
  assert.match(screen, /Dart \{slot \+ 1\}/);
  assert.match(screen, /BUST/);
  assert.match(screen, /Chat\{unreadChatCount/);
  assert.match(screen, />React</);
  assert.match(screen, /Voice/);
  assert.match(screen, />More</);
});

test('Phase 17B wires Darts across mobile screens and Rules Book', () => {
  const flags = read('../src/features/featureAvailability.ts');
  const client = read('../src/lib/cloudflare-room-client.ts');
  const dbTypes = read('../src/lib/database.types.ts');
  const rooms = read('../src/features/rooms/RoomsScreen.tsx');
  const home = read('../src/features/home/HomeScreen.tsx');
  const friends = read('../src/features/friends/FriendsScreen.tsx');
  const profile = read('../app/(tabs)/profile.tsx');

  assert.match(flags, /\bdarts: true\b/);
  assert.match(client, /gameType !== 'darts'/);
  assert.match(dbTypes, /'high_score'/);
  assert.match(rooms, /parseDartsGameView/);
  assert.match(rooms, /DartsGameScreen/);
  assert.match(rooms, /featureAvailability\.darts/);
  assert.match(rooms, /Start Darts/);
  assert.match(rooms, /type: 'throw_dart'/);
  assert.match(rooms, /Darts \(2 players\)/);

  assert.match(home, /invitations\[0\]!\.game === 'darts'/);
  assert.match(friends, /invite\.game === 'darts'/);
  assert.match(profile, /game === 'darts'/);
});
