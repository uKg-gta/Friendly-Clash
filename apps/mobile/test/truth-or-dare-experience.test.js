import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { URL } from 'node:url';
import {
  TRUTH_OR_DARE_INTENSITIES,
  TRUTH_OR_DARE_PROMPT_BANK,
  TRUTH_OR_DARE_PROMPT_TYPES,
  getTruthOrDarePrompts,
} from '@friendly-clash/game-core';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('Truth or Dare bundles at least 15 original offline prompts per intensity and type', () => {
  assert.ok(TRUTH_OR_DARE_PROMPT_BANK.length >= 90);
  for (const intensity of TRUTH_OR_DARE_INTENSITIES) {
    for (const type of TRUTH_OR_DARE_PROMPT_TYPES) {
      assert.ok(getTruthOrDarePrompts(intensity, type).length >= 15);
    }
  }
});

test('TruthOrDareScreen renders Answers Tray, Pass tokens, Confirmations, Custom Prompts, and unchanged 4-button HUD', () => {
  const screen = read('../src/features/truth-or-dare/TruthOrDareScreen.tsx');
  assert.match(screen, /TRUTH OR DARE/);
  assert.match(screen, /Answers Tray/);
  assert.match(screen, /Done Speaking \(Voice\)/);
  assert.match(screen, /Completed ✓/);
  assert.match(screen, /Host: Advance Turn →/);
  assert.match(screen, /Add Custom Prompt/);
  assert.match(screen, /useVoiceChat/);
  assert.match(screen, /passTokensRemaining/);
  assert.match(screen, /dareRequired/);
  assert.match(screen, /Session Complete/);
  assert.match(screen, /<Text style=\{styles\.hudLabel\}>Chat<\/Text>/);
  assert.match(screen, /<Text style=\{styles\.hudLabel\}>React<\/Text>/);
  assert.match(screen, /styles\.hudLabel\}>.*Voice/);
  assert.match(screen, /<Text style=\{styles\.hudLabel\}>More<\/Text>/);
});

test('Phase 18 wires Truth or Dare across Rooms, Home, Friends, flags, sound, and bumps versionCode to 23', () => {
  const flags = read('../src/features/featureAvailability.ts');
  const client = read('../src/lib/cloudflare-room-client.ts');
  const rooms = read('../src/features/rooms/RoomsScreen.tsx');
  const home = read('../src/features/home/HomeScreen.tsx');
  const friends = read('../src/features/friends/FriendsScreen.tsx');
  const soundEvents = read('../src/lib/sound-events.ts');
  const appJson = JSON.parse(read('../app.json'));

  assert.match(flags, /\btruthOrDare: true\b/);
  assert.match(client, /gameType !== 'truth_or_dare'/);
  assert.match(rooms, /parseTruthOrDareGameView/);
  assert.match(rooms, /TruthOrDareScreen/);
  assert.match(rooms, /featureAvailability\.truthOrDare/);
  assert.match(rooms, /Start Truth or Dare/);
  assert.match(rooms, /type: 'choose_prompt_type'/);
  assert.match(rooms, /type: 'confirm_completed'/);
  assert.match(rooms, /type: 'pass_prompt'/);
  assert.match(rooms, /type: 'add_custom_prompt'/);
  assert.match(rooms, /type: 'set_tod_intensity'/);
  assert.match(rooms, /Truth or Dare \(2–10 players\)/);

  assert.match(home, /invitations\[0\]!\.game === 'truth_or_dare'/);
  assert.match(friends, /invite\.game === 'truth_or_dare'/);
  assert.match(soundEvents, /e\.type === 'tod_session_ended'/);
  assert.match(soundEvents, /e\.type === 'prompt_drawn'/);
  assert.match(soundEvents, /e\.type === 'turn_completed'/);
  assert.equal(appJson.expo.android.versionCode, 23);
});
