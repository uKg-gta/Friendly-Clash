import test from 'node:test';
import assert from 'node:assert/strict';
import { conversationCardsGame } from '@friendly-clash/game-core';
import { parseClientMessage, parseConversationCardsGameView } from '../dist/index.js';

test('parseClientMessage accepts Conversation Cards actions and options, rejecting invalid payloads', () => {
  assert.deepEqual(
    parseClientMessage({
      type: 'game_action',
      action: { type: 'next_card', expectedCardId: 'deep_talks_01' },
    }),
    {
      type: 'game_action',
      action: { type: 'next_card', expectedCardId: 'deep_talks_01' },
    },
  );

  assert.deepEqual(
    parseClientMessage({
      type: 'game_action',
      action: { type: 'next_card', expectedCardId: 'deep_talks_01', force: true },
    }),
    {
      type: 'game_action',
      action: { type: 'next_card', expectedCardId: 'deep_talks_01', force: true },
    },
  );

  assert.deepEqual(
    parseClientMessage({
      type: 'game_action',
      action: { type: 'submit_answer', text: '  Coffee over tea  ', expectedCardId: 'deep_talks_01' },
    }),
    {
      type: 'game_action',
      action: { type: 'submit_answer', text: 'Coffee over tea', expectedCardId: 'deep_talks_01' },
    },
  );

  assert.equal(
    parseClientMessage({
      type: 'game_action',
      action: { type: 'submit_answer', text: '   ' },
    }),
    null,
  );

  assert.deepEqual(
    parseClientMessage({
      type: 'game_action',
      action: { type: 'mark_spoken', expectedCardId: 'deep_talks_01' },
    }),
    {
      type: 'game_action',
      action: { type: 'mark_spoken', expectedCardId: 'deep_talks_01' },
    },
  );

  assert.deepEqual(
    parseClientMessage({
      type: 'game_action',
      action: { type: 'set_blind_reveal', enabled: false },
    }),
    {
      type: 'game_action',
      action: { type: 'set_blind_reveal', enabled: false },
    },
  );

  assert.deepEqual(
    parseClientMessage({
      type: 'game_action',
      action: { type: 'skip_card' },
    }),
    {
      type: 'game_action',
      action: { type: 'skip_card' },
    },
  );

  assert.deepEqual(
    parseClientMessage({
      type: 'game_action',
      action: { type: 'change_pack', packId: 'midnight_talks', intensity: 'deep' },
    }),
    {
      type: 'game_action',
      action: { type: 'change_pack', packId: 'midnight_talks', intensity: 'deep' },
    },
  );

  assert.equal(
    parseClientMessage({
      type: 'game_action',
      action: { type: 'change_pack', packId: 'not_a_pack' },
    }),
    null,
  );

  assert.deepEqual(parseClientMessage({ type: 'game_action', action: { type: 'end_session' } }), {
    type: 'game_action',
    action: { type: 'end_session' },
  });

  assert.deepEqual(
    parseClientMessage({
      type: 'set_options',
      maxPlayers: 4,
      turnTimerSeconds: 0,
      ruleset: 'round_robin',
      allowSpectators: false,
      packId: 'relationships',
      intensity: 'medium',
    }),
    {
      type: 'set_options',
      maxPlayers: 4,
      turnTimerSeconds: 0,
      ruleset: 'round_robin',
      allowSpectators: false,
      packId: 'relationships',
      intensity: 'medium',
    },
  );
});

test('parseConversationCardsGameView validates ConversationCardsPublicView and rejects malformed snapshots', () => {
  const state = conversationCardsGame.createInitialState({
    players: [{ id: 'p1' }, { id: 'p2' }],
    ruleset: 'group_discussion',
    packId: 'deep_talks',
    intensity: 'all',
    rng: () => 0.5,
  });
  const view = conversationCardsGame.getPublicView(state, 'p1');

  const parsed = parseConversationCardsGameView(view);
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    assert.equal(parsed.value.gameId, 'conversation_cards');
    assert.equal(parsed.value.packId, 'deep_talks');
    assert.equal(parsed.value.blindReveal, true);
    assert.ok(parsed.value.currentCard);
  }

  const invalid = parseConversationCardsGameView({ gameId: 'ludo' });
  assert.equal(invalid.ok, false);
});
