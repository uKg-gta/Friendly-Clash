import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { materializeSoundAssets } from '../scripts/materialize-brand-assets.mjs';
import { GAME_SOUND_FILES, pickSoundForGameEvents } from '../src/lib/sound-events.ts';

const here = dirname(fileURLToPath(import.meta.url));
const mobileRoot = resolve(here, '..');

test('all 14 bundled multi-game sound assets materialize as valid RIFF/WAVE files', () => {
  materializeSoundAssets();
  const entries = Object.entries(GAME_SOUND_FILES);
  assert.equal(entries.length, 14);
  for (const [key, filename] of entries) {
    const bytes = readFileSync(resolve(mobileRoot, 'assets/sounds', filename));
    assert.ok(bytes.length > 44, `${key} (${filename}) should contain PCM audio data`);
    assert.equal(bytes.subarray(0, 4).toString('ascii'), 'RIFF', `${filename} should start with RIFF`);
    assert.equal(bytes.subarray(8, 12).toString('ascii'), 'WAVE', `${filename} should have WAVE header`);
  }
});

test('pickSoundForGameEvents maps Ludo, Carrom, UNO, and Conversation Cards events accurately', () => {
  assert.equal(pickSoundForGameEvents([]), null);
  assert.equal(pickSoundForGameEvents([{ type: 'dice_rolled', playerId: 'p1', value: 6 }]), 'ludo_dice_roll');
  assert.equal(
    pickSoundForGameEvents([{ type: 'token_moved', playerId: 'p1', tokenIndex: 0, from: 0, to: 6 }]),
    'ludo_pawn_hop',
  );
  assert.equal(
    pickSoundForGameEvents([
      { type: 'token_moved', playerId: 'p1', tokenIndex: 0, from: 0, to: 6 },
      { type: 'token_captured', capturerId: 'p1', victimId: 'p2', victimTokenIndex: 0, square: 6 },
    ]),
    'ludo_capture',
  );
  assert.equal(
    pickSoundForGameEvents([{ type: 'shot_taken', playerId: 'p1', pocketedPieces: [] }]),
    'carrom_strike',
  );
  assert.equal(
    pickSoundForGameEvents([{ type: 'shot_taken', playerId: 'p1', pocketedPieces: [{ id: 'w1', type: 'white' }] }]),
    'carrom_pocket',
  );
  assert.equal(
    pickSoundForGameEvents([{ type: 'foul_committed', playerId: 'p1', team: 'white', penalty: 'coin_returned' }]),
    'carrom_foul',
  );
  assert.equal(
    pickSoundForGameEvents([{ type: 'queen_covered', playerId: 'p1', team: 'white' }]),
    'chime_positive',
  );
  assert.equal(pickSoundForGameEvents([{ type: 'card_played', playerId: 'p1' }]), 'uno_card_play');
  assert.equal(pickSoundForGameEvents([{ type: 'cards_drawn', playerId: 'p1', count: 1 }]), 'uno_card_draw');
  assert.equal(
    pickSoundForGameEvents([
      { type: 'card_played', playerId: 'p1' },
      { type: 'player_skipped', skippedPlayerId: 'p2', byPlayerId: 'p1' },
    ]),
    'uno_action',
  );
  assert.equal(
    pickSoundForGameEvents([
      { type: 'card_played', playerId: 'p1' },
      { type: 'uno_shouted', playerId: 'p1' },
    ]),
    'uno_shout',
  );
  assert.equal(pickSoundForGameEvents([{ type: 'card_advanced', playerId: 'p1' }]), 'card_flip');
  assert.equal(pickSoundForGameEvents([{ type: 'pack_changed', playerId: 'p1' }]), 'chime_positive');
  assert.equal(pickSoundForGameEvents([{ type: 'game_won', playerId: 'p1' }]), 'victory_fanfare');
  assert.equal(pickSoundForGameEvents([{ type: 'session_ended', playerId: 'p1' }]), 'victory_fanfare');
});

test('RoomsScreen wires useGameSounds, pickSoundForGameEvents, and social_pop cues', () => {
  const rooms = readFileSync(resolve(mobileRoot, 'src/features/rooms/RoomsScreen.tsx'), 'utf8');
  assert.match(rooms, /useGameSounds/);
  assert.match(rooms, /pickSoundForGameEvents/);
  assert.match(rooms, /playGameSound\('social_pop'\)/);
});
