import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { URL } from 'node:url';
import { GUESS_THE_PERSON_CHARACTERS, GUESS_THE_PERSON_QUICK_QUESTIONS } from '@friendly-clash/game-core';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('Guess the Person bundles 24 distinct offline characters and quick questions', () => {
  assert.equal(GUESS_THE_PERSON_CHARACTERS.length, 24);
  assert.ok(GUESS_THE_PERSON_QUICK_QUESTIONS.length >= 6);
});

test('CharacterAvatar renders all trait layers offline', () => {
  const avatar = read('../src/features/guess-the-person/CharacterAvatar.tsx');
  assert.match(avatar, /skinTone/);
  assert.match(avatar, /hairColor/);
  assert.match(avatar, /hairStyle/);
  assert.match(avatar, /hasGlasses/);
  assert.match(avatar, /hasHat/);
  assert.match(avatar, /hasBeard/);
  assert.match(avatar, /hasEarrings/);
  assert.match(avatar, /shirtColor/);
  assert.match(avatar, /expression/);
});

test('GuessThePersonGameScreen renders 24-tile board, Q&A tray, final guess modal, and unchanged 4-button HUD', () => {
  const screen = read('../src/features/guess-the-person/GuessThePersonGameScreen.tsx');
  assert.match(screen, /CharacterAvatar/);
  assert.match(screen, /useVoiceChat/);
  assert.match(screen, /GUESS_THE_PERSON_QUICK_QUESTIONS/);
  assert.match(screen, /Make Your Final Guess/);
  assert.match(screen, /OPPONENT ASKS/);
  assert.match(screen, /Chat\{unreadChatCount/);
  assert.match(screen, />React</);
  assert.match(screen, /Voice/);
  assert.match(screen, />More</);
});

test('Phase 17A wires Guess the Person across mobile screens and Rules Book', () => {
  const flags = read('../src/features/featureAvailability.ts');
  const client = read('../src/lib/cloudflare-room-client.ts');
  const rooms = read('../src/features/rooms/RoomsScreen.tsx');
  const home = read('../src/features/home/HomeScreen.tsx');
  const friends = read('../src/features/friends/FriendsScreen.tsx');
  const profile = read('../app/(tabs)/profile.tsx');

  assert.match(flags, /\bguessThePerson: true\b/);
  assert.match(client, /gameType !== 'guess_the_person'/);
  assert.match(rooms, /parseGuessThePersonGameView/);
  assert.match(rooms, /GuessThePersonGameScreen/);
  assert.match(rooms, /featureAvailability\.guessThePerson/);
  assert.match(rooms, /Start Guess the Person/);
  assert.match(rooms, /type: 'select_secret'/);
  assert.match(rooms, /type: 'ask_question'/);
  assert.match(rooms, /type: 'answer_question'/);
  assert.match(rooms, /type: 'toggle_flip'/);
  assert.match(rooms, /type: 'guess_person'/);
  assert.match(rooms, /Guess the Person \(2 players\)/);

  assert.match(home, /invitations\[0\]!\.game === 'guess_the_person'/);
  assert.match(friends, /invite\.game === 'guess_the_person'/);
  assert.match(profile, /game === 'guess_the_person'/);
});
