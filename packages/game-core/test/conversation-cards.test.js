import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CONVERSATION_INTENSITIES,
  CONVERSATION_PACKS,
  CONVERSATION_PACK_IDS,
  CONVERSATION_QUESTION_BANK,
  ConversationCardsRuleError,
  conversationCardsGame,
  getConversationCardsSpectatorView,
  getConversationPackCards,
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

test('question bank has 300 unique original questions across 6 packs and 3 intensity tiers', () => {
  assert.equal(CONVERSATION_PACKS.length, 6);
  assert.equal(CONVERSATION_PACK_IDS.length, 6);
  assert.equal(CONVERSATION_QUESTION_BANK.length, 300);

  const idSet = new Set();
  const promptSet = new Set();
  for (const card of CONVERSATION_QUESTION_BANK) {
    assert.ok(card.prompt.trim().length >= 15, `Card ${card.id} prompt is too short`);
    assert.equal(idSet.has(card.id), false, `Duplicate card id: ${card.id}`);
    const normalized = card.prompt.trim().toLowerCase();
    assert.equal(promptSet.has(normalized), false, `Duplicate prompt text: ${card.prompt}`);
    idSet.add(card.id);
    promptSet.add(normalized);
  }

  for (const packId of CONVERSATION_PACK_IDS) {
    const packCards = getConversationPackCards(packId, 'all');
    assert.equal(packCards.length, 50, `Expected 50 cards in pack ${packId}`);
    for (const intensity of CONVERSATION_INTENSITIES) {
      const subset = getConversationPackCards(packId, intensity);
      assert.ok(subset.length >= 15, `Expected at least 15 ${intensity} cards in ${packId}`);
    }
  }
});

test('createInitialState validates player counts (2-10), duplicates, packId, and intensity', () => {
  const rng = makeSeededRng(7);
  const state = conversationCardsGame.createInitialState({
    players: makePlayers(2),
    ruleset: 'group_discussion',
    packId: 'midnight_talks',
    intensity: 'deep',
    hostId: 'player-1',
    rng,
  });

  assert.equal(state.ruleset, 'group_discussion');
  assert.equal(state.packId, 'midnight_talks');
  assert.equal(state.intensity, 'deep');
  assert.equal(state.deck.length, 15);
  assert.equal(state.phase, 'discussing');
  assert.equal(state.seenCardIds.length, 1);

  assert.throws(
    () => conversationCardsGame.createInitialState({ players: makePlayers(1) }),
    (err) => err instanceof ConversationCardsRuleError && err.code === 'INVALID_PLAYER_COUNT',
  );
  assert.throws(
    () => conversationCardsGame.createInitialState({ players: makePlayers(11) }),
    (err) => err instanceof ConversationCardsRuleError && err.code === 'INVALID_PLAYER_COUNT',
  );
  assert.throws(
    () => conversationCardsGame.createInitialState({ players: [{ id: 'p1' }, { id: 'p1' }] }),
    (err) => err instanceof ConversationCardsRuleError && err.code === 'DUPLICATE_PLAYER',
  );
  assert.throws(
    () => conversationCardsGame.createInitialState({ players: makePlayers(2), packId: 'invalid_pack' }),
    (err) => err instanceof ConversationCardsRuleError && err.code === 'INVALID_PACK',
  );
});

test('Group Discussion allows any seated player to advance/skip and prevents double-skip with expectedCardId', () => {
  const rng = makeSeededRng(101);
  const state0 = conversationCardsGame.createInitialState({
    players: makePlayers(3),
    ruleset: 'group_discussion',
    packId: 'friendship',
    intensity: 'light',
    hostId: 'player-1',
    rng,
  });

  const firstCardId = state0.deck[0].id;
  const secondCardId = state0.deck[1].id;

  // Non-host player-2 advances card 1 -> card 2
  const res1 = conversationCardsGame.applyAction(
    state0,
    { type: 'next_card', playerId: 'player-2', expectedCardId: firstCardId },
    rng,
  );
  assert.equal(res1.state.currentIndex, 1);
  assert.equal(res1.state.cardsDiscussed, 1);
  assert.equal(res1.state.cardsSkipped, 0);
  assert.equal(res1.events[0].type, 'card_advanced');
  assert.equal(res1.events[0].nextCardId, secondCardId);

  // Stale tap from player-3 referencing firstCardId is rejected instead of double-skipping
  assert.throws(
    () =>
      conversationCardsGame.applyAction(
        res1.state,
        { type: 'next_card', playerId: 'player-3', expectedCardId: firstCardId },
        rng,
      ),
    (err) => err instanceof ConversationCardsRuleError && err.code === 'STALE_CARD',
  );

  // Skip card 2 -> card 3 with no repeats
  const res2 = conversationCardsGame.applyAction(
    res1.state,
    { type: 'skip_card', playerId: 'player-3', expectedCardId: secondCardId },
    rng,
  );
  assert.equal(res2.state.currentIndex, 2);
  assert.equal(res2.state.cardsDiscussed, 1);
  assert.equal(res2.state.cardsSkipped, 1);
  assert.deepEqual(res2.state.skippedCardIds, [secondCardId]);
  assert.equal(res2.events[0].type, 'card_skipped');
});

test('Round Robin rotates speaker on next_card, keeps speaker on skip_card, and restricts non-speaker/non-host', () => {
  const rng = makeSeededRng(55);
  const state0 = conversationCardsGame.createInitialState({
    players: makePlayers(3),
    ruleset: 'round_robin',
    packId: 'getting_to_know',
    hostId: 'player-1',
    rng,
  });

  // Seat 0 (player-1) is active speaker; player-2 cannot advance
  assert.throws(
    () => conversationCardsGame.applyAction(state0, { type: 'next_card', playerId: 'player-2' }, rng),
    (err) => err instanceof ConversationCardsRuleError && err.code === 'NOT_ALLOWED',
  );

  // Speaker skips -> same speaker gets a fresh card
  const afterSkip = conversationCardsGame.applyAction(state0, { type: 'skip_card', playerId: 'player-1' }, rng);
  assert.equal(afterSkip.state.currentSpeakerIndex, 0);

  // Speaker advances -> speaker rotates to player-2 (seat 1)
  const afterNext = conversationCardsGame.applyAction(
    afterSkip.state,
    { type: 'next_card', playerId: 'player-1' },
    rng,
  );
  assert.equal(afterNext.state.currentSpeakerIndex, 1);

  // Host (player-1) can still advance if speaker steps away
  const hostOverride = conversationCardsGame.applyAction(
    afterNext.state,
    { type: 'next_card', playerId: 'player-1' },
    rng,
  );
  assert.equal(hostOverride.state.currentSpeakerIndex, 2);
});

test('host can change pack mid-session and end session; non-host cannot', () => {
  const rng = makeSeededRng(99);
  const state0 = conversationCardsGame.createInitialState({
    players: makePlayers(2),
    ruleset: 'group_discussion',
    packId: 'deep_talks',
    hostId: 'player-1',
    rng,
  });

  assert.throws(
    () =>
      conversationCardsGame.applyAction(
        state0,
        { type: 'change_pack', playerId: 'player-2', packId: 'relationships' },
        rng,
      ),
    (err) => err instanceof ConversationCardsRuleError && err.code === 'NOT_ALLOWED',
  );

  const switched = conversationCardsGame.applyAction(
    state0,
    { type: 'change_pack', playerId: 'player-1', packId: 'relationships', intensity: 'medium' },
    rng,
  );
  assert.equal(switched.state.packId, 'relationships');
  assert.equal(switched.state.intensity, 'medium');
  assert.equal(switched.state.currentIndex, 0);
  assert.equal(switched.events[0].type, 'pack_changed');

  assert.throws(
    () => conversationCardsGame.applyAction(switched.state, { type: 'end_session', playerId: 'player-2' }, rng),
    (err) => err instanceof ConversationCardsRuleError && err.code === 'NOT_ALLOWED',
  );

  const ended = conversationCardsGame.applyAction(switched.state, { type: 'end_session', playerId: 'player-1' }, rng);
  assert.equal(conversationCardsGame.isFinished(ended.state), true);
  assert.equal(ended.events[0].type, 'session_ended');
  assert.equal(ended.events[0].reason, 'host_ended');
  assert.equal(conversationCardsGame.getResult(ended.state)?.endedBy, 'player-1');
});

test('public and spectator views expose synchronized current card without leaking deck order', () => {
  const rng = makeSeededRng(12);
  const state = conversationCardsGame.createInitialState({
    players: makePlayers(2),
    ruleset: 'round_robin',
    packId: 'would_you_rather',
    hostId: 'player-1',
    rng,
  });

  const p1View = conversationCardsGame.getPublicView(state, 'player-1');
  const p2View = conversationCardsGame.getPublicView(state, 'player-2');
  const specView = getConversationCardsSpectatorView(state);

  assert.equal(p1View.gameId, 'conversation_cards');
  assert.equal(p1View.currentCard.id, p2View.currentCard.id);
  assert.equal(p1View.currentCard.id, specView.currentCard.id);
  assert.equal(specView.viewerId, null);
  assert.equal(specView.viewerSeat, null);
  assert.equal('deck' in specView, false);
});
