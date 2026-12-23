import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { URL } from 'node:url';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const flags = read('../src/features/featureAvailability.ts');
const client = read('../src/lib/cloudflare-room-client.ts');
const rooms = read('../src/features/rooms/RoomsScreen.tsx');
const unoScreen = read('../src/features/rooms/UnoGameScreen.tsx');
const unoCard = read('../src/features/rooms/UnoCard.tsx');

test('Phase 12 enables UNO feature flag and multi-game Cloudflare room creation up to 10 players', () => {
  assert.match(flags, /\buno: true\b/);
  assert.match(client, /gameType !== 'ludo' && gameType !== 'uno' && gameType !== 'carrom'/);
  assert.match(client, /gameId: gameType/);
  assert.match(client, /maxPlayers\?: 2 \| 3 \| 4 \| 5 \| 6 \| 7 \| 8 \| 9 \| 10/);
});

test('RoomsScreen routes UNO lobbies and active matches to UnoGameScreen with 2-10 player options', () => {
  assert.match(rooms, /parseUnoGameView/);
  assert.match(rooms, /UnoGameScreen/);
  assert.match(rooms, /2–10 players · Royal Lounge/);
  assert.match(rooms, /\[2, 3, 4, 5, 6, 8, 10\]/);
  assert.match(rooms, /Start UNO/);
  assert.match(rooms, /type: 'play_card'/);
  assert.match(rooms, /type: 'draw_card'/);
  assert.match(rooms, /type: 'pass_turn'/);
});

test('UnoGameScreen defaults to Dark Luxe and 2-Tap, keeps unified bottom bar, and puts UNO toggles inside settings', () => {
  assert.match(unoScreen, /useState<UnoCardFinish>\('dark_luxe'\)/);
  assert.match(unoScreen, /useState<UnoTapMode>\('two_tap'\)/);
  assert.match(unoScreen, /Dark Luxe/);
  assert.match(unoScreen, /Classic Foil/);
  assert.match(unoScreen, /2-Tap \(Confirm\)/);
  assert.match(unoScreen, /1-Tap \(Instant\)/);
  // Fixed unified bottom bar matching Ludo: Chat, React (Emojis + Stickers), Voice, More (⋯)
  assert.match(unoScreen, /<Text style=\{styles\.socialLabel\}>CHAT<\/Text>/);
  assert.match(unoScreen, /<Text style=\{styles\.socialLabel\}>REACT<\/Text>/);
  assert.match(unoScreen, /EMOJIS/);
  assert.match(unoScreen, /STICKERS/);
  assert.match(unoScreen, /useVoiceChat/);
  assert.match(unoScreen, /Room Voice Chat/);
  assert.match(unoScreen, /<Text style=\{styles\.socialLabel\}>MORE<\/Text>/);
  assert.match(unoScreen, /UNO Settings/);
});

test('UnoCard supports Dark Luxe and Classic Foil finishes with solid dimmed overlay', () => {
  assert.match(unoCard, /'dark_luxe' \| 'classic_foil'/);
  assert.match(unoCard, /dimOverlay/);
});

test('Home, Live Circle Rooms, Profile match history, and Settings reflect live UNO integration', () => {
  const home = read('../src/features/home/HomeScreen.tsx');
  const profile = read('../app/(tabs)/profile.tsx');
  const settings = read('../app/(tabs)/settings/index.tsx');

  assert.match(home, /invitations\[0\]!\.game === 'uno'/);
  assert.doesNotMatch(home, /Pick your game/);
  assert.match(rooms, /p_game: lobby\.gameId/);
  assert.match(rooms, /hostGame === 'uno'\s*\?\s*'UNO'/);
  assert.doesNotMatch(rooms, /108-card deck · 7 cards dealt/);
  assert.match(profile, /if \(entry\.game === 'uno'\) return 'UNO'/);
  assert.match(profile, /cardsPlayed/);
  assert.doesNotMatch(settings, /UNO Launch Alerts/);
});
