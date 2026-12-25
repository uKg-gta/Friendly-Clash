import assert from 'node:assert/strict';
import test from 'node:test';

import {
  DEFAULT_TRUTH_OR_DARE_PASS_TOKENS,
  MAX_CONSECUTIVE_TRUTHS,
  MAX_CUSTOM_PROMPT_LENGTH,
  MIN_CUSTOM_PROMPT_LENGTH,
  TRUTH_OR_DARE_INTENSITIES,
  TRUTH_OR_DARE_PROMPT_BANK,
  TRUTH_OR_DARE_PROMPT_TYPES,
  TruthOrDareRuleError,
  buildShuffledTruthOrDareDeck,
  getTruthOrDareConfirmationsRequired,
  getTruthOrDarePrompts,
  getTruthOrDareSpectatorView,
  truthOrDareGame,
} from '../dist/index.js';

function createSeededRandom(seed = 42) {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function makePlayers(count) {
  return Array.from({ length: count }, (_, idx) => ({
    id: `p${idx + 1}`,
  }));
}

test('Truth or Dare bundled prompt bank has >= 15 unique original prompts per intensity/type combo', () => {
  const seenIds = new Set();
  const seenTexts = new Set();

  for (const entry of TRUTH_OR_DARE_PROMPT_BANK) {
    assert.ok(entry.id.trim().length > 0);
    assert.ok(entry.prompt.trim().length >= 12);
    assert.ok(!seenIds.has(entry.id), `Duplicate prompt id: ${entry.id}`);
    const normalized = entry.prompt.trim().toLowerCase();
    assert.ok(!seenTexts.has(normalized), `Duplicate prompt text: ${entry.prompt}`);
    seenIds.add(entry.id);
    seenTexts.add(normalized);
  }

  for (const type of TRUTH_OR_DARE_PROMPT_TYPES) {
    for (const intensity of TRUTH_OR_DARE_INTENSITIES) {
      const matching = getTruthOrDarePrompts(type, intensity);
      assert.ok(matching.length >= 15, `Expected >= 15 ${intensity} ${type} prompts, got ${matching.length}`);
      assert.ok(matching.every((entry) => entry.type === type && entry.intensity === intensity));
    }
  }
});

test('Truth or Dare enforces 2 to 10 players and rejects invalid player lists', () => {
  assert.throws(
    () => truthOrDareGame.createInitialState({ players: makePlayers(1) }),
    (err) => err instanceof TruthOrDareRuleError && err.code === 'INVALID_PLAYER_COUNT',
  );
  assert.throws(
    () => truthOrDareGame.createInitialState({ players: makePlayers(11) }),
    (err) => err instanceof TruthOrDareRuleError && err.code === 'INVALID_PLAYER_COUNT',
  );
  assert.throws(
    () =>
      truthOrDareGame.createInitialState({
        players: [{ id: 'p1' }, { id: 'p1' }],
      }),
    (err) => err instanceof TruthOrDareRuleError && err.code === 'DUPLICATE_PLAYER',
  );
  assert.throws(
    () =>
      truthOrDareGame.createInitialState({
        players: [{ id: '  ' }, { id: 'p2' }],
      }),
    (err) => err instanceof TruthOrDareRuleError && err.code === 'INVALID_PLAYER_ID',
  );

  const twoPlayer = truthOrDareGame.createInitialState({
    players: makePlayers(2),
    rng: createSeededRandom(1),
  });
  assert.equal(twoPlayer.players.length, 2);
  assert.equal(twoPlayer.phase, 'choosing_type');

  const tenPlayer = truthOrDareGame.createInitialState({
    players: makePlayers(10),
    rng: createSeededRandom(2),
  });
  assert.equal(tenPlayer.players.length, 10);
  assert.equal(tenPlayer.passTokensByPlayer.p1, DEFAULT_TRUTH_OR_DARE_PASS_TOKENS);
  assert.equal(tenPlayer.passTokensByPlayer.p10, DEFAULT_TRUTH_OR_DARE_PASS_TOKENS);
});

test('Truth or Dare deterministic shuffle and intensity filters work as expected', () => {
  const deckA = buildShuffledTruthOrDareDeck('truth', 'medium', createSeededRandom(99));
  const deckB = buildShuffledTruthOrDareDeck('truth', 'medium', createSeededRandom(99));
  assert.deepEqual(
    deckA.map((p) => p.id),
    deckB.map((p) => p.id),
  );
  assert.ok(deckA.every((p) => p.type === 'truth' && p.intensity === 'medium'));

  const state = truthOrDareGame.createInitialState({
    players: makePlayers(3),
    intensity: 'spicy',
    rng: createSeededRandom(12),
  });
  const chosen = truthOrDareGame.applyAction(state, {
    type: 'choose_prompt_type',
    playerId: 'p1',
    choice: 'dare',
  });
  assert.equal(chosen.state.currentPrompt?.type, 'dare');
  assert.equal(chosen.state.currentPrompt?.intensity, 'spicy');
});

test('Truth or Dare enforces max two consecutive Truths per player, requiring Dare on the 3rd turn', () => {
  let state = truthOrDareGame.createInitialState({
    players: makePlayers(2),
    rng: createSeededRandom(7),
  });

  const playTurn = (playerId, otherId, choice) => {
    state = truthOrDareGame.applyAction(state, {
      type: 'choose_prompt_type',
      playerId,
      choice,
    }).state;
    const promptId = state.currentPrompt.id;
    state = truthOrDareGame.applyAction(state, {
      type: 'submit_answer',
      playerId,
      text: `Response by ${playerId}`,
      expectedPromptId: promptId,
    }).state;
    state = truthOrDareGame.applyAction(state, {
      type: 'confirm_completion',
      playerId: otherId,
      expectedPromptId: promptId,
    }).state;
  };

  // Turn 1: p1 chooses Truth (streak = 1)
  playTurn('p1', 'p2', 'truth');
  assert.equal(state.consecutiveTruthsByPlayer.p1, 1);

  // Turn 2: p2 chooses Dare
  playTurn('p2', 'p1', 'dare');
  assert.equal(state.consecutiveTruthsByPlayer.p2, 0);

  // Turn 3: p1 chooses Truth again (streak = 2 -> mustChooseDare = true)
  playTurn('p1', 'p2', 'truth');
  assert.equal(state.consecutiveTruthsByPlayer.p1, MAX_CONSECUTIVE_TRUTHS);

  // Turn 4: p2 chooses Truth
  playTurn('p2', 'p1', 'truth');

  // Turn 5: p1 is active and MUST choose Dare; Truth is rejected
  const view = truthOrDareGame.getPublicView(state, 'p1');
  assert.equal(view.currentPlayerId, 'p1');
  assert.equal(view.mustChooseDare, true);
  assert.equal(view.players[0].mustChooseDare, true);

  assert.throws(
    () =>
      truthOrDareGame.applyAction(state, {
        type: 'choose_prompt_type',
        playerId: 'p1',
        choice: 'truth',
      }),
    (err) => err instanceof TruthOrDareRuleError && err.code === 'TRUTH_LIMIT_REACHED',
  );

  // Choosing Dare succeeds and resets p1's consecutiveTruths streak
  playTurn('p1', 'p2', 'dare');
  assert.equal(state.consecutiveTruthsByPlayer.p1, 0);
});

test('Truth or Dare pass tokens: 2 per session, consume on pass, advance Round Robin, never negative or replenished', () => {
  let state = truthOrDareGame.createInitialState({
    players: makePlayers(2),
    rng: createSeededRandom(11),
  });

  // p1 chooses truth then passes (tokens: 2 -> 1)
  state = truthOrDareGame.applyAction(state, {
    type: 'choose_prompt_type',
    playerId: 'p1',
    choice: 'truth',
  }).state;
  const pass1 = truthOrDareGame.applyAction(state, {
    type: 'pass_prompt',
    playerId: 'p1',
    expectedPromptId: state.currentPrompt.id,
  });
  state = pass1.state;
  assert.equal(state.passTokensByPlayer.p1, 1);
  assert.equal(state.turnsPassed, 1);
  assert.equal(state.phase, 'choosing_type');
  assert.equal(state.players[state.currentPlayerIndex].id, 'p2');

  // p2 completes a turn so turn rotates back to p1
  state = truthOrDareGame.applyAction(state, {
    type: 'choose_prompt_type',
    playerId: 'p2',
    choice: 'dare',
  }).state;
  state = truthOrDareGame.applyAction(state, {
    type: 'mark_spoken',
    playerId: 'p2',
    expectedPromptId: state.currentPrompt.id,
  }).state;
  state = truthOrDareGame.applyAction(state, {
    type: 'confirm_completion',
    playerId: 'p1',
    expectedPromptId: state.currentPrompt.id,
  }).state;
  assert.equal(state.players[state.currentPlayerIndex].id, 'p1');

  // p1 passes a second time (tokens: 1 -> 0)
  state = truthOrDareGame.applyAction(state, {
    type: 'choose_prompt_type',
    playerId: 'p1',
    choice: 'dare',
  }).state;
  state = truthOrDareGame.applyAction(state, {
    type: 'pass_prompt',
    playerId: 'p1',
    expectedPromptId: state.currentPrompt.id,
  }).state;
  assert.equal(state.passTokensByPlayer.p1, 0);
  assert.equal(state.turnsPassed, 2);

  // p2 completes another turn
  state = truthOrDareGame.applyAction(state, {
    type: 'choose_prompt_type',
    playerId: 'p2',
    choice: 'truth',
  }).state;
  state = truthOrDareGame.applyAction(state, {
    type: 'mark_spoken',
    playerId: 'p2',
  }).state;
  state = truthOrDareGame.applyAction(state, {
    type: 'confirm_completion',
    playerId: 'p1',
  }).state;

  // p1 chooses dare and tries to pass with 0 tokens -> rejected, still 0
  state = truthOrDareGame.applyAction(state, {
    type: 'choose_prompt_type',
    playerId: 'p1',
    choice: 'dare',
  }).state;
  assert.throws(
    () =>
      truthOrDareGame.applyAction(state, {
        type: 'pass_prompt',
        playerId: 'p1',
      }),
    (err) => err instanceof TruthOrDareRuleError && err.code === 'NO_PASS_TOKENS',
  );
  assert.equal(state.passTokensByPlayer.p1, 0);
});

test('Truth or Dare group confirmation threshold, voice completion, and host override', () => {
  // 2-3 players -> 1 confirm; 4-5 -> 2 confirms; 6-7 -> 3 confirms
  assert.equal(getTruthOrDareConfirmationsRequired(2), 1);
  assert.equal(getTruthOrDareConfirmationsRequired(3), 1);
  assert.equal(getTruthOrDareConfirmationsRequired(4), 2);
  assert.equal(getTruthOrDareConfirmationsRequired(5), 2);
  assert.equal(getTruthOrDareConfirmationsRequired(6), 3);

  let state = truthOrDareGame.createInitialState({
    players: makePlayers(4),
    rng: createSeededRandom(3),
  });

  // p1 chooses dare and marks spoken via voice
  state = truthOrDareGame.applyAction(state, {
    type: 'choose_prompt_type',
    playerId: 'p1',
    choice: 'dare',
  }).state;
  state = truthOrDareGame.applyAction(state, {
    type: 'mark_spoken',
    playerId: 'p1',
    expectedPromptId: state.currentPrompt.id,
  }).state;
  assert.equal(state.responseSubmitted, true);
  assert.equal(state.responseMode, 'voice');
  assert.equal(state.currentAnswer, null);

  // Active player cannot confirm their own completion
  assert.throws(
    () =>
      truthOrDareGame.applyAction(state, {
        type: 'confirm_completion',
        playerId: 'p1',
      }),
    (err) => err instanceof TruthOrDareRuleError && err.code === 'NOT_ALLOWED',
  );

  // 1st confirmation from p2 is not enough yet (needs 2)
  state = truthOrDareGame.applyAction(state, {
    type: 'confirm_completion',
    playerId: 'p2',
  }).state;
  assert.equal(state.phase, 'responding');
  assert.deepEqual(state.confirmedByIds, ['p2']);

  // Duplicate confirmation from p2 is idempotent or rejected without double-counting
  const afterDup = truthOrDareGame.applyAction(state, {
    type: 'confirm_completion',
    playerId: 'p2',
  });
  assert.deepEqual(afterDup.state.confirmedByIds, ['p2']);
  assert.equal(afterDup.state.phase, 'responding');

  // 2nd confirmation from p3 completes the turn and advances to p2
  const done = truthOrDareGame.applyAction(afterDup.state, {
    type: 'confirm_completion',
    playerId: 'p3',
  });
  state = done.state;
  assert.equal(state.phase, 'choosing_type');
  assert.equal(state.players[state.currentPlayerIndex].id, 'p2');
  assert.equal(state.currentAnswer, null);
  assert.equal(state.turnsCompleted, 1);

  // Host override: p2 chooses truth, non-host cannot force, host p1 CAN force even without response
  state = truthOrDareGame.applyAction(state, {
    type: 'choose_prompt_type',
    playerId: 'p2',
    choice: 'truth',
  }).state;
  assert.throws(
    () =>
      truthOrDareGame.applyAction(state, {
        type: 'confirm_completion',
        playerId: 'p3',
        force: true,
      }),
    (err) => err instanceof TruthOrDareRuleError && err.code === 'NOT_ALLOWED',
  );
  const forced = truthOrDareGame.applyAction(state, {
    type: 'confirm_completion',
    playerId: 'p1',
    force: true,
  });
  state = forced.state;
  assert.equal(state.phase, 'choosing_type');
  assert.equal(state.players[state.currentPlayerIndex].id, 'p3');
  assert.ok(forced.events.some((e) => e.type === 'turn_completed' && e.byHostOverride === true));
});

test('Truth or Dare custom prompt validation and host authorization', () => {
  let state = truthOrDareGame.createInitialState({
    players: makePlayers(3),
    intensity: 'medium',
    rng: createSeededRandom(5),
  });

  // Non-host rejected
  assert.throws(
    () =>
      truthOrDareGame.applyAction(state, {
        type: 'add_custom_prompt',
        playerId: 'p2',
        promptType: 'truth',
        intensity: 'medium',
        text: 'What song do you sing when nobody is listening?',
      }),
    (err) => err instanceof TruthOrDareRuleError && err.code === 'NOT_ALLOWED',
  );

  // Too short rejected
  assert.throws(
    () =>
      truthOrDareGame.applyAction(state, {
        type: 'add_custom_prompt',
        playerId: 'p1',
        promptType: 'truth',
        intensity: 'medium',
        text: 'Hi?',
      }),
    (err) => err instanceof TruthOrDareRuleError && err.code === 'INVALID_CUSTOM_PROMPT',
  );

  // Too long rejected
  assert.throws(
    () =>
      truthOrDareGame.applyAction(state, {
        type: 'add_custom_prompt',
        playerId: 'p1',
        promptType: 'dare',
        intensity: 'medium',
        text: 'A'.repeat(MAX_CUSTOM_PROMPT_LENGTH + 1),
      }),
    (err) => err instanceof TruthOrDareRuleError && err.code === 'INVALID_CUSTOM_PROMPT',
  );

  // Valid custom prompt is prepended to matching active deck
  const validText = 'Share your favorite childhood snack that you still crave today.';
  assert.ok(validText.length >= MIN_CUSTOM_PROMPT_LENGTH);
  const added = truthOrDareGame.applyAction(state, {
    type: 'add_custom_prompt',
    playerId: 'p1',
    promptType: 'truth',
    intensity: 'medium',
    text: validText,
  });
  state = added.state;
  assert.equal(state.customPrompts.length, 1);

  const chosen = truthOrDareGame.applyAction(state, {
    type: 'choose_prompt_type',
    playerId: 'p1',
    choice: 'truth',
  });
  assert.equal(chosen.state.currentPrompt?.isCustom, true);
  assert.equal(chosen.state.currentPrompt?.prompt, validText);
});

test('Truth or Dare privacy: spectators do not see private text answers and non-active players cannot act', () => {
  let state = truthOrDareGame.createInitialState({
    players: makePlayers(2),
    rng: createSeededRandom(19),
  });

  // Non-active player cannot choose prompt type
  assert.throws(
    () =>
      truthOrDareGame.applyAction(state, {
        type: 'choose_prompt_type',
        playerId: 'p2',
        choice: 'truth',
      }),
    (err) => err instanceof TruthOrDareRuleError && err.code === 'NOT_ALLOWED',
  );

  state = truthOrDareGame.applyAction(state, {
    type: 'choose_prompt_type',
    playerId: 'p1',
    choice: 'truth',
  }).state;
  state = truthOrDareGame.applyAction(state, {
    type: 'submit_answer',
    playerId: 'p1',
    text: 'My secret karaoke song is Bohemian Rhapsody.',
  }).state;

  const playerView = truthOrDareGame.getPublicView(state, 'p2');
  assert.equal(playerView.currentAnswer?.hidden, false);
  assert.equal(playerView.currentAnswer?.text, 'My secret karaoke song is Bohemian Rhapsody.');

  const spectatorView = getTruthOrDareSpectatorView(state);
  assert.equal(spectatorView.currentAnswer?.hidden, true);
  assert.equal(spectatorView.currentAnswer?.text, null);
  assert.equal(spectatorView.viewerId, null);

  // Ending session clears currentAnswer
  const ended = truthOrDareGame.applyAction(state, {
    type: 'end_session',
    playerId: 'p1',
  });
  assert.equal(ended.state.phase, 'finished');
  assert.equal(ended.state.currentAnswer, null);
  assert.equal(truthOrDareGame.isFinished(ended.state), true);
  assert.ok(truthOrDareGame.getResult(ended.state));
});
