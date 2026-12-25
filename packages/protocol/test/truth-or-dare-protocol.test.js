import assert from 'node:assert/strict';
import test from 'node:test';

import { parseClientMessage, parseTruthOrDareGameView } from '../dist/index.js';

test('parseClientMessage validates Truth or Dare actions and options', () => {
  assert.deepEqual(
    parseClientMessage({
      type: 'set_options',
      maxPlayers: 8,
      turnTimerSeconds: 0,
      ruleset: 'round_robin',
      allowSpectators: false,
      intensity: 'spicy',
    }),
    {
      type: 'set_options',
      maxPlayers: 8,
      turnTimerSeconds: 0,
      ruleset: 'round_robin',
      allowSpectators: false,
      intensity: 'spicy',
    },
  );

  assert.deepEqual(
    parseClientMessage({ type: 'game_action', action: { type: 'choose_prompt_type', choice: 'truth' } }),
    {
      type: 'game_action',
      action: { type: 'choose_prompt_type', choice: 'truth' },
    },
  );
  assert.equal(
    parseClientMessage({ type: 'game_action', action: { type: 'choose_prompt_type', choice: 'wild' } }),
    null,
  );

  assert.deepEqual(
    parseClientMessage({
      type: 'game_action',
      action: { type: 'confirm_completion', expectedPromptId: 'tod-t-l-1', force: true },
    }),
    {
      type: 'game_action',
      action: { type: 'confirm_completion', expectedPromptId: 'tod-t-l-1', force: true },
    },
  );
  assert.equal(
    parseClientMessage({
      type: 'game_action',
      action: { type: 'confirm_completion', force: 'yes' },
    }),
    null,
  );

  assert.deepEqual(
    parseClientMessage({
      type: 'game_action',
      action: { type: 'pass_prompt', expectedPromptId: 'tod-d-m-1' },
    }),
    {
      type: 'game_action',
      action: { type: 'pass_prompt', expectedPromptId: 'tod-d-m-1' },
    },
  );

  assert.deepEqual(
    parseClientMessage({
      type: 'game_action',
      action: {
        type: 'add_custom_prompt',
        promptType: 'dare',
        intensity: 'spicy',
        text: '  Do a 10-second dramatic movie trailer voiceover!  ',
      },
    }),
    {
      type: 'game_action',
      action: {
        type: 'add_custom_prompt',
        promptType: 'dare',
        intensity: 'spicy',
        text: 'Do a 10-second dramatic movie trailer voiceover!',
      },
    },
  );

  // Rejects too-short custom prompt and invalid intensity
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
      action: {
        type: 'add_custom_prompt',
        promptType: 'truth',
        intensity: 'deep',
        text: 'Valid length prompt with invalid intensity.',
      },
    }),
    null,
  );

  assert.deepEqual(
    parseClientMessage({
      type: 'game_action',
      action: { type: 'set_tod_intensity', intensity: 'medium' },
    }),
    {
      type: 'game_action',
      action: { type: 'set_tod_intensity', intensity: 'medium' },
    },
  );
});

test('parseTruthOrDareGameView validates valid and malformed views', () => {
  const valid = parseTruthOrDareGameView({
    gameId: 'truth_or_dare',
    ruleset: 'round_robin',
    intensity: 'all',
    hostId: 'p1',
    viewerId: 'p1',
    viewerSeat: 0,
    phase: 'choosing_type',
    players: [
      {
        id: 'p1',
        seat: 0,
        isHost: true,
        isActivePlayer: true,
        passTokensRemaining: 2,
        consecutiveTruths: 0,
        mustChooseDare: false,
        hasConfirmedCompletion: false,
      },
      {
        id: 'p2',
        seat: 1,
        isHost: false,
        isActivePlayer: false,
        passTokensRemaining: 2,
        consecutiveTruths: 0,
        mustChooseDare: false,
        hasConfirmedCompletion: false,
      },
    ],
    currentPlayerIndex: 0,
    currentPlayerId: 'p1',
    mustChooseDare: false,
    currentChoice: null,
    currentPrompt: null,
    responseSubmitted: false,
    responseMode: null,
    currentAnswer: null,
    confirmedByIds: [],
    confirmationsRequired: 1,
    turnNumber: 1,
    turnsCompleted: 0,
    turnsPassed: 0,
    customPromptCount: 0,
    truthDeckRemaining: 48,
    dareDeckRemaining: 48,
    endedBy: null,
  });
  assert.equal(valid.ok, true);

  const invalid = parseTruthOrDareGameView({
    gameId: 'truth_or_dare',
    ruleset: 'classic',
    intensity: 'deep',
    players: [{ id: 'p1' }],
    phase: 'unknown',
  });
  assert.equal(invalid.ok, false);
});
