import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SCRIBBLE_MAX_POINTS_PER_STROKE,
  SCRIBBLE_MAX_STROKES_PER_TURN,
  SCRIBBLE_WORD_BANK,
  ScribbleRuleError,
  buildMaskedWord,
  getScribbleSpectatorView,
  getScribbleWordPool,
  isCloseScribbleGuess,
  levenshteinDistance,
  normalizeScribbleText,
  scribbleGame,
} from '../dist/index.js';

function makeSeededRng(seed = 101) {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function makePlayers(count) {
  return Array.from({ length: count }, (_, idx) => ({ id: `p-${idx + 1}` }));
}

test('word bank has unique classic and indian packs across easy, medium, and hard tiers', () => {
  const classic = getScribbleWordPool('classic');
  const indianMix = getScribbleWordPool('indian_mix');
  assert.equal(classic.length, 120);
  assert.equal(indianMix.length, 180);
  assert.equal(SCRIBBLE_WORD_BANK.length, 180);

  const seen = new Set();
  for (const entry of SCRIBBLE_WORD_BANK) {
    const key = normalizeScribbleText(entry.word);
    assert.ok(key.length >= 3, `Word too short: ${entry.word}`);
    assert.equal(seen.has(key), false, `Duplicate word: ${entry.word}`);
    seen.add(key);
  }
});

test('server-authoritative secret word never leaks to guessers or spectators', () => {
  const rng = makeSeededRng(17);
  const initial = scribbleGame.createInitialState({
    players: makePlayers(3),
    ruleset: 'indian_mix',
    rng,
  });

  assert.equal(initial.phase, 'choosing_word');
  assert.equal(initial.wordChoices.length, 3);

  const drawerChooseView = scribbleGame.getPublicView(initial, 'p-1');
  const guesserChooseView = scribbleGame.getPublicView(initial, 'p-2');
  const spectatorChooseView = getScribbleSpectatorView(initial);

  assert.equal(drawerChooseView.wordChoices.length, 3);
  assert.equal(guesserChooseView.wordChoices.length, 0);
  assert.equal(spectatorChooseView.wordChoices.length, 0);
  assert.equal(guesserChooseView.secretWord, null);
  assert.equal(spectatorChooseView.secretWord, null);

  const chosen = scribbleGame.applyAction(initial, { type: 'choose_word', playerId: 'p-1', wordIndex: 1 }, rng);
  assert.equal(chosen.state.phase, 'drawing');
  assert.ok(chosen.state.secretWord);

  const drawerDrawView = scribbleGame.getPublicView(chosen.state, 'p-1');
  const guesserDrawView = scribbleGame.getPublicView(chosen.state, 'p-2');
  const spectatorDrawView = getScribbleSpectatorView(chosen.state);

  assert.equal(drawerDrawView.secretWord, chosen.state.secretWord);
  assert.equal(guesserDrawView.secretWord, null);
  assert.equal(spectatorDrawView.secretWord, null);
  assert.ok(guesserDrawView.maskedWord && guesserDrawView.maskedWord.includes('_'));
  assert.ok(guesserDrawView.wordLengthHint.length >= 1);
});

test('drawing strokes, undo, clear, and stroke/point caps are enforced for drawer only', () => {
  const rng = makeSeededRng(23);
  let state = scribbleGame.createInitialState({ players: makePlayers(2), rng });
  state = scribbleGame.applyAction(state, { type: 'choose_word', playerId: 'p-1', wordIndex: 0 }, rng).state;

  // Non-drawer cannot draw
  assert.throws(
    () =>
      scribbleGame.applyAction(
        state,
        {
          type: 'draw_stroke',
          playerId: 'p-2',
          stroke: { id: 's1', color: '#111827', width: 6, points: [[0.1, 0.2]] },
        },
        rng,
      ),
    (err) => err instanceof ScribbleRuleError && err.code === 'NOT_DRAWER',
  );

  // Oversized stroke rejected
  const tooManyPoints = Array.from({ length: SCRIBBLE_MAX_POINTS_PER_STROKE + 1 }, () => [0.5, 0.5]);
  assert.throws(
    () =>
      scribbleGame.applyAction(
        state,
        {
          type: 'draw_stroke',
          playerId: 'p-1',
          stroke: { id: 's-big', color: '#111827', width: 6, points: tooManyPoints },
        },
        rng,
      ),
    (err) => err instanceof ScribbleRuleError && err.code === 'INVALID_STROKE',
  );

  // Valid stroke clamps coordinates and rounds cleanly
  const drew = scribbleGame.applyAction(
    state,
    {
      type: 'draw_stroke',
      playerId: 'p-1',
      stroke: {
        id: 's1',
        color: '#EF4444',
        width: 8,
        points: [
          [-0.2, 1.4],
          [0.33333, 0.66666],
        ],
      },
    },
    rng,
  );
  state = drew.state;
  assert.equal(state.strokes.length, 1);
  assert.equal(state.strokes[0].color, '#ef4444');
  assert.deepEqual(state.strokes[0].points, [
    [0, 1],
    [0.333, 0.667],
  ]);

  state = scribbleGame.applyAction(state, { type: 'undo_stroke', playerId: 'p-1' }, rng).state;
  assert.equal(state.strokes.length, 0);

  // Fill up to max strokes
  for (let i = 0; i < SCRIBBLE_MAX_STROKES_PER_TURN; i += 1) {
    state = scribbleGame.applyAction(
      state,
      {
        type: 'draw_stroke',
        playerId: 'p-1',
        stroke: { id: `st-${i}`, color: '#111827', width: 4, points: [[0.2, 0.2]] },
      },
      rng,
    ).state;
  }
  assert.throws(
    () =>
      scribbleGame.applyAction(
        state,
        {
          type: 'draw_stroke',
          playerId: 'p-1',
          stroke: { id: 'st-overflow', color: '#111827', width: 4, points: [[0.2, 0.2]] },
        },
        rng,
      ),
    (err) => err instanceof ScribbleRuleError && err.code === 'STROKE_LIMIT_REACHED',
  );

  state = scribbleGame.applyAction(state, { type: 'clear_canvas', playerId: 'p-1' }, rng).state;
  assert.equal(state.strokes.length, 0);
});

test('close-guess detection, masked correct guesses, time-weighted scoring, and full match finish', () => {
  assert.equal(levenshteinDistance('apple', 'aple'), 1);
  assert.equal(isCloseScribbleGuess('aple', 'apple'), true);
  assert.equal(isCloseScribbleGuess('banana', 'apple'), false);
  assert.equal(buildMaskedWord('ice cream', [0, 4]), 'i _ _    c _ _ _ _');

  const rng = makeSeededRng(99);
  let state = scribbleGame.createInitialState({
    players: makePlayers(3),
    ruleset: 'classic',
    totalRounds: 1,
    rng,
  });

  // Turn 1: p-1 draws
  state = scribbleGame.applyAction(state, { type: 'choose_word', playerId: 'p-1', wordIndex: 0 }, rng).state;
  const secret = state.secretWord;
  assert.ok(secret);

  // Drawer cannot guess
  assert.throws(
    () => scribbleGame.applyAction(state, { type: 'submit_guess', playerId: 'p-1', text: secret }, rng),
    (err) => err instanceof ScribbleRuleError && err.code === 'DRAWER_CANNOT_GUESS',
  );

  // Close guess masked from other guessers
  const nearMiss = secret.slice(0, -1);
  const closeRes = scribbleGame.applyAction(
    state,
    { type: 'submit_guess', playerId: 'p-2', text: nearMiss, timeRemainingRatio: 0.8 },
    rng,
  );
  state = closeRes.state;
  assert.equal(closeRes.events[0].type, 'guess_submitted');
  assert.equal(closeRes.events[0].status, 'close');
  assert.equal(scribbleGame.getPublicView(state, 'p-2').guesses[0].text, nearMiss);
  assert.equal(scribbleGame.getPublicView(state, 'p-3').guesses[0].text, '');

  // Progressive hint reveals a letter
  const hintRes = scribbleGame.applyAction(state, { type: 'reveal_hint' }, rng);
  state = hintRes.state;
  assert.equal(state.hintStep, 1);
  assert.equal(state.revealedIndices.length, 1);

  // p-2 guesses fast, p-3 guesses slower -> turn ends immediately
  const g1 = scribbleGame.applyAction(
    state,
    { type: 'submit_guess', playerId: 'p-2', text: secret.toUpperCase(), timeRemainingRatio: 0.9 },
    rng,
  );
  state = g1.state;
  assert.equal(state.phase, 'drawing');
  assert.equal(scribbleGame.getPublicView(state, 'p-3').guesses.at(-1).text, '');

  const g2 = scribbleGame.applyAction(
    state,
    { type: 'submit_guess', playerId: 'p-3', text: secret, timeRemainingRatio: 0.2 },
    rng,
  );
  state = g2.state;
  assert.equal(state.phase, 'round_summary');
  assert.equal(state.turnEndReason, 'all_guessed');
  assert.ok(state.players[1].score > state.players[2].score);
  assert.ok(state.players[0].score > 0);
  // Word is now revealed to everyone in round_summary
  assert.equal(scribbleGame.getPublicView(state, 'p-3').secretWord, secret);

  // Advance through remaining 2 turns to finish 1-round 3P match
  state = scribbleGame.applyAction(state, { type: 'advance_turn', playerId: 'p-1' }, rng).state;
  assert.equal(state.phase, 'choosing_word');
  assert.equal(state.currentPlayerIndex, 1);

  state = scribbleGame.applyAction(state, { type: 'choose_word', playerId: 'p-2', wordIndex: 0 }, rng).state;
  state = scribbleGame.applyAction(state, { type: 'end_turn', reason: 'timeout' }, rng).state;
  state = scribbleGame.applyAction(state, { type: 'advance_turn' }, rng).state;
  assert.equal(state.currentPlayerIndex, 2);

  state = scribbleGame.applyAction(state, { type: 'choose_word', playerId: 'p-3', wordIndex: 0 }, rng).state;
  state = scribbleGame.applyAction(state, { type: 'end_turn', reason: 'timeout' }, rng).state;
  const finishRes = scribbleGame.applyAction(state, { type: 'advance_turn' }, rng);
  state = finishRes.state;
  assert.equal(scribbleGame.isFinished(state), true);
  assert.equal(finishRes.events[0].type, 'match_finished');

  const result = scribbleGame.getResult(state);
  assert.ok(result);
  assert.equal(result.standings.length, 3);
  assert.equal(result.winnerId, result.standings[0].playerId);
});
