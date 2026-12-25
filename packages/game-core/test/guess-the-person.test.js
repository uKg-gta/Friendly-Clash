import assert from 'node:assert/strict';
import test from 'node:test';
import {
  GUESS_THE_PERSON_CHARACTERS,
  GUESS_THE_PERSON_QUICK_QUESTIONS,
  GuessThePersonRuleError,
  getGuessThePersonSpectatorView,
  guessThePersonGame,
} from '../dist/index.js';

test('Guess the Person roster has 24 unique characters with unique trait signatures', () => {
  assert.equal(GUESS_THE_PERSON_CHARACTERS.length, 24);
  const ids = new Set(GUESS_THE_PERSON_CHARACTERS.map((c) => c.id));
  assert.equal(ids.size, 24);
  const signatures = new Set(
    GUESS_THE_PERSON_CHARACTERS.map(
      (c) =>
        `${c.skinTone}|${c.hairColor}|${c.hairStyle}|${c.hasGlasses}|${c.hasHat}|${c.hasBeard}|${c.hasEarrings}|${c.shirtColor}`,
    ),
  );
  assert.equal(signatures.size, 24);
  assert.ok(GUESS_THE_PERSON_QUICK_QUESTIONS.length >= 6);
});

test('Guess the Person requires exactly 2 unique players', () => {
  assert.throws(
    () => guessThePersonGame.createInitialState({ players: [{ id: 'p1' }] }),
    (err) => err instanceof GuessThePersonRuleError && err.code === 'INVALID_PLAYER_COUNT',
  );
  assert.throws(
    () => guessThePersonGame.createInitialState({ players: [{ id: 'p1' }, { id: 'p2' }, { id: 'p3' }] }),
    (err) => err instanceof GuessThePersonRuleError && err.code === 'INVALID_PLAYER_COUNT',
  );
  assert.throws(
    () => guessThePersonGame.createInitialState({ players: [{ id: 'p1' }, { id: 'p1' }] }),
    (err) => err instanceof GuessThePersonRuleError && err.code === 'DUPLICATE_PLAYER',
  );
});

test('Guess the Person hides secrets per viewer until finished and resolves correct guess', () => {
  let state = guessThePersonGame.createInitialState({ players: [{ id: 'p1' }, { id: 'p2' }] });
  assert.equal(state.phase, 'choosing_secret');

  let t = guessThePersonGame.applyAction(state, { type: 'select_secret', playerId: 'p1', characterId: 'aarav' });
  state = t.state;
  assert.equal(state.phase, 'choosing_secret');
  assert.equal(t.events[0].type, 'secret_selected');
  assert.equal('characterId' in t.events[0], false);

  t = guessThePersonGame.applyAction(state, { type: 'select_secret', playerId: 'p2', characterId: 'meera' });
  state = t.state;
  assert.equal(state.phase, 'playing');
  assert.equal(state.turnStage, 'ask_or_guess');

  // Viewer privacy check: p1 sees own secret only, not p2's; spectator sees neither
  const p1View = guessThePersonGame.getPublicView(state, 'p1');
  assert.equal(p1View.viewerSecretCharacterId, 'aarav');
  assert.equal(p1View.players[0].secretCharacterId, 'aarav');
  assert.equal(p1View.players[1].secretCharacterId, null);

  const specView = getGuessThePersonSpectatorView(state);
  assert.equal(specView.viewerPlayerId, null);
  assert.equal(specView.players[0].secretCharacterId, null);
  assert.equal(specView.players[1].secretCharacterId, null);

  // Ask question -> Answer -> Flip -> Turn advances
  t = guessThePersonGame.applyAction(state, { type: 'ask_question', playerId: 'p1', text: 'Do they wear glasses?' });
  state = t.state;
  assert.equal(state.turnStage, 'answer_question');
  assert.equal(state.pendingQuestion?.text, 'Do they wear glasses?');

  // p2 can flip even while answering
  t = guessThePersonGame.applyAction(state, { type: 'toggle_flip', playerId: 'p2', characterId: 'rohan' });
  state = t.state;
  assert.deepEqual(guessThePersonGame.getPublicView(state, 'p2').viewerFlippedIds, ['rohan']);
  assert.deepEqual(guessThePersonGame.getPublicView(state, 'p1').viewerFlippedIds, []);

  t = guessThePersonGame.applyAction(state, { type: 'answer_question', playerId: 'p2', answer: 'no' });
  state = t.state;
  assert.equal(state.turnStage, 'ask_or_guess');
  assert.equal(state.currentPlayerIndex, 1);
  assert.equal(state.questionLog.length, 1);
  assert.equal(state.questionLog[0].answer, 'no');

  // p2 guesses p1's secret correctly
  t = guessThePersonGame.applyAction(state, { type: 'guess_person', playerId: 'p2', characterId: 'aarav' });
  state = t.state;
  assert.equal(guessThePersonGame.isFinished(state), true);
  assert.equal(state.winnerId, 'p2');
  assert.equal(state.finishReason, 'correct_guess');

  // Once finished, both secrets are revealed to everyone
  const finalSpecView = getGuessThePersonSpectatorView(state);
  assert.equal(finalSpecView.players[0].secretCharacterId, 'aarav');
  assert.equal(finalSpecView.players[1].secretCharacterId, 'meera');

  const result = guessThePersonGame.getResult(state);
  assert.equal(result?.winnerId, 'p2');
  assert.equal(result?.standings[0].playerId, 'p2');
  assert.equal(result?.standings[0].placement, 1);
});

test('Guess the Person wrong final guess awards victory to opponent', () => {
  let state = guessThePersonGame.createInitialState({ players: [{ id: 'p1' }, { id: 'p2' }] });
  state = guessThePersonGame.applyAction(state, { type: 'select_secret', playerId: 'p1', characterId: 'aarav' }).state;
  state = guessThePersonGame.applyAction(state, { type: 'select_secret', playerId: 'p2', characterId: 'meera' }).state;

  const t = guessThePersonGame.applyAction(state, { type: 'guess_person', playerId: 'p1', characterId: 'rohan' });
  assert.equal(t.state.phase, 'finished');
  assert.equal(t.state.winnerId, 'p2');
  assert.equal(t.state.finishReason, 'wrong_guess');
  assert.equal(t.state.lastGuess?.correct, false);
});
