import test from 'node:test';
import assert from 'node:assert/strict';
import { parseClientMessage, parseTruthOrDareGameView } from '../dist/index.js';

test('parses valid Truth or Dare set_options and game actions', () => {
  assert.deepEqual(
    parseClientMessage({
      type: 'set_options',
      maxPlayers: 6,
      turnTimerSeconds: 0,
      ruleset: 'round_robin',
      allowSpectators: false,
      todIntensity: 'spicy',
    }),
    {
      type: 'set_options',
      maxPlayers: 6,
      turnTimerSeconds: 0,
      ruleset: 'round_robin',
      allowSpectators: false,
      todIntensity: 'spicy',
    },
  );

  assert.deepEqual(
    parseClientMessage({ type: 'game_action', action: { type: 'choose_prompt_type', promptType: 'dare' } }),
    { type: 'game_action', action: { type: 'choose_prompt_type', promptType: 'dare' } },
  );

  assert.deepEqual(
    parseClientMessage({
      type: 'game_action',
      action: { type: 'pass_prompt', expectedPromptId: 'tod_light_truth_01' },
    }),
    { type: 'game_action', action: { type: 'pass_prompt', expectedPromptId: 'tod_light_truth_01' } },
  );

  assert.deepEqual(
    parseClientMessage({
      type: 'game_action',
      action: { type: 'confirm_completed', expectedPromptId: 'tod_light_dare_02', force: true },
    }),
    {
      type: 'game_action',
      action: { type: 'confirm_completed', expectedPromptId: 'tod_light_dare_02', force: true },
    },
  );

  assert.deepEqual(
    parseClientMessage({
      type: 'game_action',
      action: {
        type: 'add_custom_prompt',
        promptType: 'truth',
        intensity: 'medium',
        text: '  What is your funniest travel memory?  ',
      },
    }),
    {
      type: 'game_action',
      action: {
        type: 'add_custom_prompt',
        promptType: 'truth',
        intensity: 'medium',
        text: 'What is your funniest travel memory?',
      },
    },
  );

  assert.deepEqual(
    parseClientMessage({ type: 'game_action', action: { type: 'set_tod_intensity', intensity: 'all' } }),
    { type: 'game_action', action: { type: 'set_tod_intensity', intensity: 'all' } },
  );

  assert.deepEqual(
    parseClientMessage({
      type: 'game_action',
      action: { type: 'submit_answer', text: 'My response', expectedPromptId: 'tod_light_truth_01' },
    }),
    {
      type: 'game_action',
      action: { type: 'submit_answer', text: 'My response', expectedPromptId: 'tod_light_truth_01' },
    },
  );

  assert.deepEqual(
    parseClientMessage({
      type: 'game_action',
      action: { type: 'mark_spoken', expectedPromptId: 'tod_light_dare_01' },
    }),
    {
      type: 'game_action',
      action: { type: 'mark_spoken', expectedPromptId: 'tod_light_dare_01' },
    },
  );
});

test('rejects malformed Truth or Dare client messages', () => {
  assert.equal(
    parseClientMessage({ type: 'set_options', maxPlayers: 4, turnTimerSeconds: 0, todIntensity: 'deep' }),
    null,
  );
  assert.equal(
    parseClientMessage({ type: 'game_action', action: { type: 'choose_prompt_type', promptType: 'skip' } }),
    null,
  );
  assert.equal(
    parseClientMessage({
      type: 'game_action',
      action: { type: 'add_custom_prompt', promptType: 'truth', intensity: 'light', text: 'short' },
    }),
    null,
  );
  assert.equal(
    parseClientMessage({
      type: 'game_action',
      action: { type: 'add_custom_prompt', promptType: 'truth', intensity: 'light', text: 'bad\u0007control text' },
    }),
    null,
  );
  assert.equal(
    parseClientMessage({
      type: 'game_action',
      action: { type: 'add_custom_prompt', promptType: 'truth', intensity: 'light', text: 'x'.repeat(201) },
    }),
    null,
  );
  assert.equal(parseClientMessage({ type: 'game_action', action: { type: 'confirm_completed', force: 'yes' } }), null);
  assert.equal(
    parseClientMessage({ type: 'game_action', action: { type: 'set_tod_intensity', intensity: 'wild' } }),
    null,
  );
});

test('parseTruthOrDareGameView accepts valid views and rejects malformed payloads', () => {
  const valid = {
    gameId: 'truth_or_dare',
    ruleset: 'round_robin',
    intensity: 'spicy',
    hostId: 'p1',
    viewerId: 'p1',
    viewerSeat: 0,
    players: [
      {
        id: 'p1',
        seat: 0,
        isHost: true,
        isCurrentPlayer: true,
        passTokensRemaining: 2,
        consecutiveTruths: 0,
        dareRequired: false,
        confirmedCompleted: false,
      },
      {
        id: 'p2',
        seat: 1,
        isHost: false,
        isCurrentPlayer: false,
        passTokensRemaining: 1,
        consecutiveTruths: 1,
        dareRequired: false,
        confirmedCompleted: false,
      },
    ],
    currentPlayerIndex: 0,
    currentPlayerId: 'p1',
    phase: 'choosing_type',
    currentPrompt: null,
    currentAnswer: null,
    responseReady: false,
    dareRequired: false,
    completedConfirmationIds: [],
    confirmationsRequired: 1,
    truthDeckRemaining: 16,
    dareDeckRemaining: 16,
    customPromptsCount: 0,
    turnNumber: 0,
    roundNumber: 1,
    turnsCompleted: 0,
    promptsCompleted: 0,
    promptsPassed: 0,
    truthsCompleted: 0,
    daresCompleted: 0,
    endedBy: null,
  };
  assert.equal(parseTruthOrDareGameView(valid).ok, true);
  assert.equal(parseTruthOrDareGameView({ ...valid, intensity: 'deep' }).ok, false);
  assert.equal(
    parseTruthOrDareGameView({
      ...valid,
      players: [{ ...valid.players[0], passTokensRemaining: -1 }, valid.players[1]],
    }).ok,
    false,
  );
  assert.equal(parseTruthOrDareGameView({ ...valid, confirmationsRequired: 0 }).ok, false);
});
