import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TRUTH_OR_DARE_INITIAL_PASS_TOKENS,
  TRUTH_OR_DARE_INTENSITIES,
  TRUTH_OR_DARE_MAX_CONSECUTIVE_TRUTHS,
  TRUTH_OR_DARE_MAX_CUSTOM_PROMPTS,
  TRUTH_OR_DARE_PROMPT_BANK,
  TRUTH_OR_DARE_PROMPT_TYPES,
  TruthOrDareRuleError,
  getTruthOrDareConfirmationsRequired,
  getTruthOrDarePrompts,
  getTruthOrDareSpectatorView,
  truthOrDareGame,
} from '../dist/index.js';

function makeSeededRng(seed = 42) {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function makePlayers(count) {
  return Array.from({ length: count }, (_, idx) => ({ id: `player-${idx + 1}` }));
}

function completeCurrentTurnByText(state, rng, text = 'Done with my turn!') {
  const activeId = state.players[state.currentPlayerIndex].id;
  const promptId = state.currentPrompt.id;
  let next = truthOrDareGame.applyAction(
    state,
    { type: 'submit_answer', playerId: activeId, text, expectedPromptId: promptId },
    rng,
  ).state;
  const required = getTruthOrDareConfirmationsRequired(state.players.length);
  let confirmations = 0;
  for (const player of state.players) {
    if (player.id === activeId) continue;
    next = truthOrDareGame.applyAction(
      next,
      { type: 'confirm_completed', playerId: player.id, expectedPromptId: promptId },
      rng,
    ).state;
    confirmations += 1;
    if (confirmations >= required) break;
  }
  return next;
}

test('prompt bank bundles at least 15 unique safe prompts per intensity and type combination', () => {
  assert.equal(TRUTH_OR_DARE_INTENSITIES.length, 3);
  assert.equal(TRUTH_OR_DARE_PROMPT_TYPES.length, 2);

  const ids = new Set();
  const texts = new Set();
  for (const entry of TRUTH_OR_DARE_PROMPT_BANK) {
    assert.equal(ids.has(entry.id), false, `Duplicate prompt id: ${entry.id}`);
    const norm = entry.prompt.trim().toLowerCase();
    assert.equal(texts.has(norm), false, `Duplicate prompt text: ${entry.prompt}`);
    assert.ok(entry.prompt.trim().length >= 16, `Prompt too short: ${entry.id}`);
    ids.add(entry.id);
    texts.add(norm);
  }

  for (const intensity of TRUTH_OR_DARE_INTENSITIES) {
    for (const type of TRUTH_OR_DARE_PROMPT_TYPES) {
      const subset = getTruthOrDarePrompts(intensity, type);
      assert.ok(subset.length >= 15, `Expected >= 15 ${intensity} ${type} prompts, got ${subset.length}`);
    }
  }
});

test('createInitialState validates player limits, duplicates, intensity, and deterministic shuffling', () => {
  assert.throws(
    () => truthOrDareGame.createInitialState({ players: makePlayers(1) }),
    (err) => err instanceof TruthOrDareRuleError && err.code === 'INVALID_PLAYER_COUNT',
  );
  assert.throws(
    () => truthOrDareGame.createInitialState({ players: makePlayers(11) }),
    (err) => err instanceof TruthOrDareRuleError && err.code === 'INVALID_PLAYER_COUNT',
  );
  assert.throws(
    () => truthOrDareGame.createInitialState({ players: [{ id: 'p1' }, { id: 'p1' }] }),
    (err) => err instanceof TruthOrDareRuleError && err.code === 'DUPLICATE_PLAYER',
  );
  assert.throws(
    () => truthOrDareGame.createInitialState({ players: makePlayers(2), intensity: 'extreme' }),
    (err) => err instanceof TruthOrDareRuleError && err.code === 'INVALID_INTENSITY',
  );

  const stateA = truthOrDareGame.createInitialState({
    players: makePlayers(10),
    intensity: 'spicy',
    hostId: 'player-1',
    rng: makeSeededRng(123),
  });
  const stateB = truthOrDareGame.createInitialState({
    players: makePlayers(10),
    intensity: 'spicy',
    hostId: 'player-1',
    rng: makeSeededRng(123),
  });
  assert.deepEqual(stateA.truthDeck, stateB.truthDeck);
  assert.deepEqual(stateA.dareDeck, stateB.dareDeck);
  assert.ok(stateA.truthDeck.every((p) => p.intensity === 'spicy' && p.type === 'truth'));
  assert.ok(stateA.dareDeck.every((p) => p.intensity === 'spicy' && p.type === 'dare'));
  assert.equal(stateA.passTokensByPlayer['player-1'], TRUTH_OR_DARE_INITIAL_PASS_TOKENS);
  assert.equal(stateA.passTokensByPlayer['player-10'], TRUTH_OR_DARE_INITIAL_PASS_TOKENS);

  const allMix = truthOrDareGame.createInitialState({
    players: makePlayers(2),
    intensity: 'all',
    rng: makeSeededRng(9),
  });
  assert.equal(allMix.truthDeck.length, getTruthOrDarePrompts('all', 'truth').length);
  assert.equal(allMix.dareDeck.length, getTruthOrDarePrompts('all', 'dare').length);
});

test('enforces max 2 consecutive Truths, requires Dare on 3rd turn, and does not reset streak on Pass', () => {
  const rng = makeSeededRng(7);
  let state = truthOrDareGame.createInitialState({
    players: makePlayers(2),
    intensity: 'light',
    hostId: 'player-1',
    rng,
  });

  // Round 1: player-1 completes Truth #1
  state = truthOrDareGame.applyAction(
    state,
    { type: 'choose_prompt_type', playerId: 'player-1', promptType: 'truth' },
    rng,
  ).state;
  state = completeCurrentTurnByText(state, rng, 'My first truth');
  assert.equal(state.consecutiveTruthsByPlayer['player-1'], 1);
  assert.equal(state.currentPlayerIndex, 1);

  // Round 1: player-2 completes Dare
  state = truthOrDareGame.applyAction(
    state,
    { type: 'choose_prompt_type', playerId: 'player-2', promptType: 'dare' },
    rng,
  ).state;
  state = completeCurrentTurnByText(state, rng, 'My first dare');
  assert.equal(state.currentPlayerIndex, 0);

  // Round 2: player-1 completes Truth #2
  state = truthOrDareGame.applyAction(
    state,
    { type: 'choose_prompt_type', playerId: 'player-1', promptType: 'truth' },
    rng,
  ).state;
  state = completeCurrentTurnByText(state, rng, 'My second truth');
  assert.equal(state.consecutiveTruthsByPlayer['player-1'], TRUTH_OR_DARE_MAX_CONSECUTIVE_TRUTHS);

  // Round 2: player-2 completes Truth #1
  state = truthOrDareGame.applyAction(
    state,
    { type: 'choose_prompt_type', playerId: 'player-2', promptType: 'truth' },
    rng,
  ).state;
  state = completeCurrentTurnByText(state, rng, 'Player 2 truth');

  // Round 3: player-1 must choose Dare!
  const p1View = truthOrDareGame.getPublicView(state, 'player-1');
  assert.equal(p1View.dareRequired, true);
  assert.throws(
    () =>
      truthOrDareGame.applyAction(
        state,
        { type: 'choose_prompt_type', playerId: 'player-1', promptType: 'truth' },
        rng,
      ),
    (err) => err instanceof TruthOrDareRuleError && err.code === 'TRUTH_LIMIT_REACHED',
  );

  // Legal actions omit Truth when dareRequired
  const legal = truthOrDareGame.getLegalActions(state, 'player-1');
  assert.equal(
    legal.some((a) => a.type === 'choose_prompt_type' && a.promptType === 'truth'),
    false,
  );
  assert.equal(
    legal.some((a) => a.type === 'choose_prompt_type' && a.promptType === 'dare'),
    true,
  );

  // Passing a forced Dare consumes 1 token and keeps consecutiveTruths at 2
  state = truthOrDareGame.applyAction(
    state,
    { type: 'choose_prompt_type', playerId: 'player-1', promptType: 'dare' },
    rng,
  ).state;
  state = truthOrDareGame.applyAction(
    state,
    { type: 'pass_prompt', playerId: 'player-1', expectedPromptId: state.currentPrompt.id },
    rng,
  ).state;
  assert.equal(state.consecutiveTruthsByPlayer['player-1'], 2);
  assert.equal(state.passTokensByPlayer['player-1'], 1);

  // Round 3: player-2 finishes -> back to player-1 -> still requires Dare
  state = truthOrDareGame.applyAction(
    state,
    { type: 'choose_prompt_type', playerId: 'player-2', promptType: 'dare' },
    rng,
  ).state;
  state = completeCurrentTurnByText(state, rng, 'Player 2 dare');
  assert.equal(truthOrDareGame.getPublicView(state, 'player-1').dareRequired, true);

  // Completing Dare resets player-1's streak back to 0
  state = truthOrDareGame.applyAction(
    state,
    { type: 'choose_prompt_type', playerId: 'player-1', promptType: 'dare' },
    rng,
  ).state;
  state = completeCurrentTurnByText(state, rng, 'Completed dare!');
  assert.equal(state.consecutiveTruthsByPlayer['player-1'], 0);
});

test('pass tokens start at 2, advance Round Robin, never go negative, and never replenish', () => {
  const rng = makeSeededRng(99);
  let state = truthOrDareGame.createInitialState({
    players: makePlayers(3),
    intensity: 'medium',
    hostId: 'player-1',
    rng,
  });

  // Pass #1 by player-1 during choosing_type
  const pass1 = truthOrDareGame.applyAction(state, { type: 'pass_prompt', playerId: 'player-1' }, rng);
  state = pass1.state;
  assert.equal(state.passTokensByPlayer['player-1'], 1);
  assert.equal(state.currentPlayerIndex, 1);
  assert.equal(state.promptsPassed, 1);

  // Rotate player-2 and player-3 back to player-1
  state = truthOrDareGame.applyAction(state, { type: 'pass_prompt', playerId: 'player-2' }, rng).state;
  state = truthOrDareGame.applyAction(state, { type: 'pass_prompt', playerId: 'player-3' }, rng).state;
  assert.equal(state.currentPlayerIndex, 0);

  // Pass #2 by player-1 after drawing a prompt
  state = truthOrDareGame.applyAction(
    state,
    { type: 'choose_prompt_type', playerId: 'player-1', promptType: 'truth' },
    rng,
  ).state;
  state = truthOrDareGame.applyAction(
    state,
    { type: 'pass_prompt', playerId: 'player-1', expectedPromptId: state.currentPrompt.id },
    rng,
  ).state;
  assert.equal(state.passTokensByPlayer['player-1'], 0);
  assert.equal(state.currentAnswer, null);

  // Complete player-2 & player-3 to verify player-1 still has 0 tokens (no replenish)
  state = truthOrDareGame.applyAction(
    state,
    { type: 'choose_prompt_type', playerId: 'player-2', promptType: 'dare' },
    rng,
  ).state;
  state = completeCurrentTurnByText(state, rng);
  state = truthOrDareGame.applyAction(
    state,
    { type: 'choose_prompt_type', playerId: 'player-3', promptType: 'dare' },
    rng,
  ).state;
  state = completeCurrentTurnByText(state, rng);
  assert.equal(state.currentPlayerIndex, 0);
  assert.equal(state.passTokensByPlayer['player-1'], 0);

  assert.throws(
    () => truthOrDareGame.applyAction(state, { type: 'pass_prompt', playerId: 'player-1' }, rng),
    (err) => err instanceof TruthOrDareRuleError && err.code === 'NO_PASS_TOKENS',
  );
  assert.equal(state.passTokensByPlayer['player-1'], 0);
});

test('supports text/voice completion, hides answer text from spectators and events, and enforces quorum/override', () => {
  const rng = makeSeededRng(21);
  let state = truthOrDareGame.createInitialState({
    players: makePlayers(4),
    intensity: 'light',
    hostId: 'player-1',
    rng,
  });

  // Non-active player cannot choose prompt type
  assert.throws(
    () =>
      truthOrDareGame.applyAction(
        state,
        { type: 'choose_prompt_type', playerId: 'player-2', promptType: 'truth' },
        rng,
      ),
    (err) => err instanceof TruthOrDareRuleError && err.code === 'NOT_ALLOWED',
  );

  // Player-1 draws a Truth
  state = truthOrDareGame.applyAction(
    state,
    { type: 'choose_prompt_type', playerId: 'player-1', promptType: 'truth' },
    rng,
  ).state;
  const promptId = state.currentPrompt.id;

  // Cannot confirm before active player answers
  assert.throws(
    () =>
      truthOrDareGame.applyAction(
        state,
        { type: 'confirm_completed', playerId: 'player-2', expectedPromptId: promptId },
        rng,
      ),
    (err) => err instanceof TruthOrDareRuleError && err.code === 'RESPONSE_NOT_SUBMITTED',
  );

  // Active player submits private text answer -> event omits text, spectator view hides text
  const answered = truthOrDareGame.applyAction(
    state,
    { type: 'submit_answer', playerId: 'player-1', text: 'Secret hilarious confession', expectedPromptId: promptId },
    rng,
  );
  state = answered.state;
  assert.equal('text' in answered.events[0], false);
  const seatedView = truthOrDareGame.getPublicView(state, 'player-2');
  const spectatorView = getTruthOrDareSpectatorView(state);
  assert.equal(seatedView.currentAnswer.text, 'Secret hilarious confession');
  assert.equal(seatedView.currentAnswer.hidden, false);
  assert.equal(spectatorView.currentAnswer.text, null);
  assert.equal(spectatorView.currentAnswer.hidden, true);

  // Active player cannot self-confirm without host force
  assert.throws(
    () =>
      truthOrDareGame.applyAction(
        state,
        { type: 'confirm_completed', playerId: 'player-1', expectedPromptId: promptId },
        rng,
      ),
    (err) => err instanceof TruthOrDareRuleError && err.code === 'NOT_ALLOWED',
  );

  // 4P requires 2 confirmations from the 3 other players
  assert.equal(getTruthOrDareConfirmationsRequired(4), 2);
  const conf1 = truthOrDareGame.applyAction(
    state,
    { type: 'confirm_completed', playerId: 'player-2', expectedPromptId: promptId },
    rng,
  );
  assert.equal(conf1.events[0].type, 'completion_confirmed');
  assert.equal(conf1.state.currentPlayerIndex, 0);

  // Non-host force:true does NOT bypass quorum
  const nonHostForce = truthOrDareGame.applyAction(
    conf1.state,
    { type: 'confirm_completed', playerId: 'player-2', expectedPromptId: promptId, force: true },
    rng,
  );
  assert.equal(nonHostForce.state.currentPlayerIndex, 0);

  // Updating answer clears stale confirmations (anti-bait-and-switch)
  const updatedAnswer = truthOrDareGame.applyAction(
    conf1.state,
    { type: 'submit_answer', playerId: 'player-1', text: 'Updated answer text', expectedPromptId: promptId },
    rng,
  );
  assert.deepEqual(updatedAnswer.state.completedConfirmationIds, []);

  // Switch to voice Done Speaking and confirm twice -> advances turn and wipes answer
  let voiceState = truthOrDareGame.applyAction(
    updatedAnswer.state,
    { type: 'mark_spoken', playerId: 'player-1', expectedPromptId: promptId },
    rng,
  ).state;
  assert.equal(voiceState.currentAnswer.mode, 'voice');
  voiceState = truthOrDareGame.applyAction(
    voiceState,
    { type: 'confirm_completed', playerId: 'player-2', expectedPromptId: promptId },
    rng,
  ).state;
  const completed = truthOrDareGame.applyAction(
    voiceState,
    { type: 'confirm_completed', playerId: 'player-3', expectedPromptId: promptId },
    rng,
  );
  assert.equal(completed.events[0].type, 'turn_completed');
  assert.equal(completed.state.currentPlayerIndex, 1);
  assert.equal(completed.state.currentAnswer, null);
  assert.equal(completed.state.currentPrompt, null);

  // Host override works even before active player answers
  let turn2 = truthOrDareGame.applyAction(
    completed.state,
    { type: 'choose_prompt_type', playerId: 'player-2', promptType: 'dare' },
    rng,
  ).state;
  const forced = truthOrDareGame.applyAction(
    turn2,
    { type: 'confirm_completed', playerId: 'player-1', expectedPromptId: turn2.currentPrompt.id, force: true },
    rng,
  );
  assert.equal(forced.events[0].type, 'turn_completed');
  assert.equal(forced.events[0].forcedByHost, true);
  assert.equal(forced.state.currentPlayerIndex, 2);
});

test('validates custom prompts for permissions, length, control characters, duplicates, and cap', () => {
  const rng = makeSeededRng(17);
  let state = truthOrDareGame.createInitialState({
    players: makePlayers(2),
    intensity: 'light',
    hostId: 'player-1',
    rng,
  });

  // Non-host rejected
  assert.throws(
    () =>
      truthOrDareGame.applyAction(
        state,
        {
          type: 'add_custom_prompt',
          playerId: 'player-2',
          promptType: 'truth',
          intensity: 'light',
          text: 'Valid custom prompt?',
        },
        rng,
      ),
    (err) => err instanceof TruthOrDareRuleError && err.code === 'NOT_ALLOWED',
  );

  // Too short rejected
  assert.throws(
    () =>
      truthOrDareGame.applyAction(
        state,
        { type: 'add_custom_prompt', playerId: 'player-1', promptType: 'truth', intensity: 'light', text: 'Short' },
        rng,
      ),
    (err) => err instanceof TruthOrDareRuleError && err.code === 'INVALID_CUSTOM_PROMPT',
  );

  // Control char rejected
  assert.throws(
    () =>
      truthOrDareGame.applyAction(
        state,
        {
          type: 'add_custom_prompt',
          playerId: 'player-1',
          promptType: 'truth',
          intensity: 'light',
          text: 'Bad\nprompt text here',
        },
        rng,
      ),
    (err) => err instanceof TruthOrDareRuleError && err.code === 'INVALID_CUSTOM_PROMPT',
  );

  // Valid custom prompt inserted into active matching deck
  const added = truthOrDareGame.applyAction(
    state,
    {
      type: 'add_custom_prompt',
      playerId: 'player-1',
      promptType: 'truth',
      intensity: 'light',
      text: 'What is your all-time favorite road trip snack?',
    },
    rng,
  );
  state = added.state;
  assert.equal(state.customPrompts.length, 1);
  assert.equal(
    state.truthDeck.some((p) => p.isCustom && p.prompt.includes('road trip snack')),
    true,
  );

  // Duplicate custom prompt rejected (case-insensitive)
  assert.throws(
    () =>
      truthOrDareGame.applyAction(
        state,
        {
          type: 'add_custom_prompt',
          playerId: 'player-1',
          promptType: 'truth',
          intensity: 'light',
          text: 'what is your all-time favorite road trip snack?',
        },
        rng,
      ),
    (err) => err instanceof TruthOrDareRuleError && err.code === 'DUPLICATE_CUSTOM_PROMPT',
  );

  // Enforce 30-prompt session limit
  for (let i = 2; i <= TRUTH_OR_DARE_MAX_CUSTOM_PROMPTS; i += 1) {
    state = truthOrDareGame.applyAction(
      state,
      {
        type: 'add_custom_prompt',
        playerId: 'player-1',
        promptType: 'dare',
        intensity: 'medium',
        text: `Custom challenge number ${i} for the group!`,
      },
      rng,
    ).state;
  }
  assert.throws(
    () =>
      truthOrDareGame.applyAction(
        state,
        {
          type: 'add_custom_prompt',
          playerId: 'player-1',
          promptType: 'dare',
          intensity: 'medium',
          text: 'Custom challenge number 31 beyond limit!',
        },
        rng,
      ),
    (err) => err instanceof TruthOrDareRuleError && err.code === 'CUSTOM_PROMPT_LIMIT_REACHED',
  );

  // Host can end session and further actions fail
  const ended = truthOrDareGame.applyAction(state, { type: 'end_session', playerId: 'player-1' }, rng);
  assert.equal(truthOrDareGame.isFinished(ended.state), true);
  assert.deepEqual(truthOrDareGame.getLegalActions(ended.state, 'player-1'), []);
  assert.equal(truthOrDareGame.getResult(ended.state).customPromptsCount, TRUTH_OR_DARE_MAX_CUSTOM_PROMPTS);
  assert.throws(
    () => truthOrDareGame.applyAction(ended.state, { type: 'pass_prompt', playerId: 'player-1' }, rng),
    (err) => err instanceof TruthOrDareRuleError && err.code === 'SESSION_FINISHED',
  );
});

test('reshuffles deck deterministically when exhausted', () => {
  const rng = makeSeededRng(303);
  let state = truthOrDareGame.createInitialState({
    players: makePlayers(2),
    intensity: 'light',
    hostId: 'player-1',
    rng,
  });
  const totalLightDares = state.dareDeck.length;
  for (let i = 0; i < totalLightDares + 2; i += 1) {
    const activeId = state.players[state.currentPlayerIndex].id;
    state = truthOrDareGame.applyAction(
      state,
      { type: 'choose_prompt_type', playerId: activeId, promptType: 'dare' },
      rng,
    ).state;
    state = completeCurrentTurnByText(state, rng, `Dare ${i}`);
  }
  assert.equal(state.daresCompleted, totalLightDares + 2);
});
