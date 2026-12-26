import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { URL } from 'node:url';
import { PEN_FIGHT_RULESETS, PEN_FIGHT_SKINS } from '@friendly-clash/game-core';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('Pen Fight defines 4 cosmetic pen skins and Best of 3 / Best of 5 rulesets', () => {
  assert.deepEqual([...PEN_FIGHT_RULESETS], ['best_of_3', 'best_of_5']);
  assert.deepEqual([...PEN_FIGHT_SKINS], ['ballpoint', 'gel', 'fountain', 'heavy_metal']);
});

test('PenFightDeskCanvas uses Skia Canvas/RoundedRect/Group, slingshot aim, contact spin presets, and 60fps replay', () => {
  const canvas = read('../src/features/pen-fight/PenFightDeskCanvas.tsx');
  assert.match(canvas, /@shopify\/react-native-skia/);
  assert.match(canvas, /PEN_FIGHT_DESK/);
  assert.match(canvas, /PEN_FIGHT_PEN/);
  assert.match(canvas, /PanResponder\.create/);
  assert.match(canvas, /requestAnimationFrame/);
  assert.match(canvas, /Tail Whip/);
  assert.match(canvas, /Center Drive/);
  assert.match(canvas, /Tip Whip/);
  assert.match(canvas, /onFlickPen/);
});

test('PenFightGameScreen renders scoreboard, cosmetic pen picker, desk canvas, and unchanged 4-button HUD', () => {
  const screen = read('../src/features/pen-fight/PenFightGameScreen.tsx');
  assert.match(screen, /PenFightDeskCanvas/);
  assert.match(screen, /useVoiceChat/);
  assert.match(screen, /PEN_FIGHT_SKINS/);
  assert.match(screen, /Pen Style \(Cosmetic\)/);
  assert.match(screen, /Chat\{unreadChatCount/);
  assert.match(screen, />React</);
  assert.match(screen, /Voice/);
  assert.match(screen, />More</);
});

test('Phase 19 wires Pen Fight across mobile screens, sound events, and Rules Book', () => {
  const flags = read('../src/features/featureAvailability.ts');
  const client = read('../src/lib/cloudflare-room-client.ts');
  const dbTypes = read('../src/lib/database.types.ts');
  const sounds = read('../src/lib/sound-events.ts');
  const rooms = read('../src/features/rooms/RoomsScreen.tsx');
  const home = read('../src/features/home/HomeScreen.tsx');
  const friends = read('../src/features/friends/FriendsScreen.tsx');
  const profile = read('../app/(tabs)/profile.tsx');

  assert.match(flags, /\bpenFight: true\b/);
  assert.match(client, /gameType !== 'pen_fight'/);
  assert.match(dbTypes, /'best_of_5'/);
  assert.match(sounds, /pen_knocked_off/);
  assert.match(rooms, /parsePenFightGameView/);
  assert.match(rooms, /PenFightGameScreen/);
  assert.match(rooms, /featureAvailability\.penFight/);
  assert.match(rooms, /Start Pen Fight/);
  assert.match(rooms, /type: 'flick_pen'/);
  assert.match(rooms, /type: 'select_pen_skin'/);
  assert.match(rooms, /Pen Fight \(2–4 players\)/);

  assert.match(home, /invitations\[0\]!\.game === 'pen_fight'/);
  assert.match(friends, /invite\.game === 'pen_fight'/);
  assert.match(profile, /game === 'pen_fight'/);
});
