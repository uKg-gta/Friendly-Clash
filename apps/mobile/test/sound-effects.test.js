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
  const moveEvent = { type: 'token_moved', playerId: 'p1', tokenIndex: 0, fromSteps: 0, toSteps: 6 };
  const captureEvent = {
    type: 'token_captured',
    playerId: 'p1',
    tokenIndex: 0,
    capturedPlayerId: 'p2',
    capturedTokenIndex: 0,
  };
  const missShot = { type: 'shot_taken', playerId: 'p1', pocketedPieceIds: [] };
  const pocketShot = { type: 'shot_taken', playerId: 'p1', pocketedPieceIds: ['w1'] };
  const carromFoul = { type: 'foul_committed', playerId: 'p1', team: 'white', penalty: 'coin_returned' };
  const queenCovered = { type: 'queen_covered', playerId: 'p1', team: 'white' };
  const cardPlayed = { type: 'card_played', playerId: 'p1' };
  const playerSkipped = { type: 'player_skipped', skippedPlayerId: 'p2', byPlayerId: 'p1' };
  const unoShouted = { type: 'uno_shouted', playerId: 'p1' };

  assert.equal(pickSoundForGameEvents([]), null);
  assert.equal(pickSoundForGameEvents([{ type: 'dice_rolled', playerId: 'p1', value: 6 }]), 'ludo_dice_roll');
  assert.equal(pickSoundForGameEvents([moveEvent]), 'ludo_pawn_hop');
  assert.equal(pickSoundForGameEvents([moveEvent, captureEvent]), 'ludo_capture');
  assert.equal(pickSoundForGameEvents([missShot]), 'carrom_strike');
  assert.equal(pickSoundForGameEvents([pocketShot]), 'carrom_pocket');
  assert.equal(pickSoundForGameEvents([carromFoul]), 'carrom_foul');
  assert.equal(pickSoundForGameEvents([queenCovered]), 'chime_positive');
  assert.equal(pickSoundForGameEvents([cardPlayed]), 'uno_card_play');
  assert.equal(pickSoundForGameEvents([{ type: 'cards_drawn', playerId: 'p1', count: 1 }]), 'uno_card_draw');
  assert.equal(pickSoundForGameEvents([cardPlayed, playerSkipped]), 'uno_action');
  assert.equal(pickSoundForGameEvents([cardPlayed, unoShouted]), 'uno_shout');
  assert.equal(pickSoundForGameEvents([{ type: 'card_advanced', playerId: 'p1' }]), 'card_flip');
  assert.equal(pickSoundForGameEvents([{ type: 'pack_changed', playerId: 'p1' }]), 'chime_positive');
  assert.equal(pickSoundForGameEvents([{ type: 'game_won', playerId: 'p1' }]), 'victory_fanfare');
  assert.equal(pickSoundForGameEvents([{ type: 'session_ended', playerId: 'p1' }]), 'victory_fanfare');
  assert.equal(
    pickSoundForGameEvents([
      { type: 'word_guessed', playerId: 'p2', pointsAwarded: 250, drawerBonus: 120, isFirstGuesser: true },
    ]),
    'chime_positive',
  );
  assert.equal(pickSoundForGameEvents([{ type: 'hint_revealed', hintStep: 1 }]), 'card_flip');
  assert.equal(pickSoundForGameEvents([{ type: 'guess_submitted', playerId: 'p2', status: 'close' }]), 'social_pop');
  assert.equal(pickSoundForGameEvents([{ type: 'match_finished', winnerId: 'p1' }]), 'victory_fanfare');
});

test('RoomsScreen wires useGameSounds, pickSoundForGameEvents, and social_pop cues', () => {
  const rooms = readFileSync(resolve(mobileRoot, 'src/features/rooms/RoomsScreen.tsx'), 'utf8');
  assert.match(rooms, /useGameSounds/);
  assert.match(rooms, /pickSoundForGameEvents/);
  assert.match(rooms, /playGameSound\('social_pop'\)/);
});
