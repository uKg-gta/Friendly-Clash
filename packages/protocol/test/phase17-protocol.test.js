import assert from 'node:assert/strict';
import test from 'node:test';
import { dartsGame, guessThePersonGame } from '@friendly-clash/game-core';
import { parseClientMessage, parseDartsGameView, parseGuessThePersonGameView } from '../dist/index.js';

test('parseClientMessage accepts Guess the Person actions and rejects invalid payloads', () => {
  assert.deepEqual(
    parseClientMessage({ type: 'game_action', action: { type: 'select_secret', characterId: 'aarav' } }),
    { type: 'game_action', action: { type: 'select_secret', characterId: 'aarav' } },
  );
  assert.deepEqual(
    parseClientMessage({ type: 'game_action', action: { type: 'ask_question', text: '  Do they wear glasses?  ' } }),
    { type: 'game_action', action: { type: 'ask_question', text: 'Do they wear glasses?' } },
  );
  assert.deepEqual(parseClientMessage({ type: 'game_action', action: { type: 'answer_question', answer: 'yes' } }), {
    type: 'game_action',
    action: { type: 'answer_question', answer: 'yes' },
  });
  assert.deepEqual(parseClientMessage({ type: 'game_action', action: { type: 'toggle_flip', characterId: 'meera' } }), {
    type: 'game_action',
    action: { type: 'toggle_flip', characterId: 'meera' },
  });
  assert.deepEqual(
    parseClientMessage({ type: 'game_action', action: { type: 'guess_person', characterId: 'rohan' } }),
    { type: 'game_action', action: { type: 'guess_person', characterId: 'rohan' } },
  );

  assert.equal(parseClientMessage({ type: 'game_action', action: { type: 'ask_question', text: '   ' } }), null);
  assert.equal(parseClientMessage({ type: 'game_action', action: { type: 'answer_question', answer: 'maybe' } }), null);
});

test('parseClientMessage accepts Darts actions and rulesets', () => {
  assert.deepEqual(parseClientMessage({ type: 'set_options', maxPlayers: 2, turnTimerSeconds: 45, ruleset: '501' }), {
    type: 'set_options',
    maxPlayers: 2,
    turnTimerSeconds: 45,
    ruleset: '501',
  });
  assert.deepEqual(
    parseClientMessage({
      type: 'game_action',
      action: { type: 'throw_dart', aimX: 0.1, aimY: -0.6, accuracy: 0.92 },
    }),
    { type: 'game_action', action: { type: 'throw_dart', aimX: 0.1, aimY: -0.6, accuracy: 0.92 } },
  );
  assert.equal(
    parseClientMessage({
      type: 'game_action',
      action: { type: 'throw_dart', aimX: 0, aimY: 0, accuracy: 1.5 },
    }),
    null,
  );
});

test('parseGuessThePersonGameView and parseDartsGameView validate public views', () => {
  const gtpState = guessThePersonGame.createInitialState({ players: [{ id: 'p1' }, { id: 'p2' }] });
  const gtpView = guessThePersonGame.getPublicView(gtpState, 'p1');
  const parsedGtp = parseGuessThePersonGameView(gtpView);
  assert.equal(parsedGtp.ok, true);
  assert.equal(parseGuessThePersonGameView({ gameId: 'guess_the_person' }).ok, false);

  const dartsState = dartsGame.createInitialState({ players: [{ id: 'p1' }, { id: 'p2' }], ruleset: 'high_score' });
  const dartsView = dartsGame.getPublicView(dartsState, 'p1');
  const parsedDarts = parseDartsGameView(dartsView);
  assert.equal(parsedDarts.ok, true);
  assert.equal(parseDartsGameView({ gameId: 'darts' }).ok, false);
});
