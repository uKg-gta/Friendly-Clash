import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const mobileRoot = path.resolve(import.meta.dirname, '..');
const read = (rel) => fs.readFileSync(path.join(mobileRoot, rel), 'utf8');

test('featureAvailability enables truthOrDare and keeps moreGames false', () => {
  const src = read('src/features/featureAvailability.ts');
  assert.match(src, /truthOrDare:\s*true/);
  assert.match(src, /moreGames:\s*false/);
});

test('TruthOrDareScreen preserves shared 4-button HUD and includes Answers Tray, Voice, Pass Tokens, and Host Custom Prompts', () => {
  const src = read('src/features/truth-or-dare/TruthOrDareScreen.tsx');
  assert.match(src, /ANSWERS TRAY/);
  assert.match(src, /Separate from Room Chat/);
  assert.match(src, /Done Speaking/);
  assert.match(src, /Group Completed ✓/);
  assert.match(src, /Host Override → Next Turn/);
  assert.match(src, /Add Custom Prompt/);
  assert.match(src, /Pass Prompt/);
  // Shared 4-button HUD labels
  assert.match(src, />Chat</);
  assert.match(src, />React</);
  assert.match(src, /'Voice'/);
  assert.match(src, />More</);
  // Spectator privacy note
  assert.match(src, /hidden for spectators/i);
});

test('RoomsScreen, HomeScreen, FriendsScreen, and cloudflare-room-client wire truth_or_dare', () => {
  const rooms = read('src/features/rooms/RoomsScreen.tsx');
  assert.match(rooms, /parseTruthOrDareGameView/);
  assert.match(rooms, /<TruthOrDareScreen/);
  assert.match(rooms, /Start Truth or Dare/);
  assert.match(rooms, /Truth or Dare Settings/);

  const home = read('src/features/home/HomeScreen.tsx');
  assert.match(home, /game === 'truth_or_dare'/);
  assert.match(home, /'Truth or Dare'/);

  const friends = read('src/features/friends/FriendsScreen.tsx');
  assert.match(friends, /invite\.game === 'truth_or_dare'/);

  const client = read('src/lib/cloudflare-room-client.ts');
  assert.match(client, /'truth_or_dare'/);
  assert.match(client, /'spicy'/);
});

test('sound-events maps Truth or Dare events to offline sound keys', () => {
  const soundEvents = read('src/lib/sound-events.ts');
  assert.match(soundEvents, /'prompt_chosen'/);
  assert.match(soundEvents, /'turn_completed'/);
  assert.match(soundEvents, /'tod_answer_submitted'/);
  assert.match(soundEvents, /'completion_confirmed'/);
  assert.match(soundEvents, /'custom_prompt_added'/);
  assert.match(soundEvents, /'tod_intensity_changed'/);
});

test('Android versionCode is incremented to 23 for Phase 18 preview', () => {
  const appJson = JSON.parse(read('app.json'));
  assert.equal(appJson.expo.android.versionCode, 23);
});
