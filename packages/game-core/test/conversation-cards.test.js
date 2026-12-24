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

test('createInitialState validates player counts (2-10), duplicates, packId, intensity, and defaults blindReveal on', () => {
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
  assert.equal(state.blindReveal, true);
  assert.equal(state.passTokensByPlayer['player-1'], 3);
  assert.equal(state.passTokensByPlayer['player-2'], 3);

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

test('Group Discussion uses ready-check for Next, mutual vote for Skip, and guards stale taps', () => {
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

  // Player-2 taps Next -> 1/3 ready (card does not advance yet)
  const ready1 = conversationCardsGame.applyAction(
    state0,
    { type: 'next_card', playerId: 'player-2', expectedCardId: firstCardId },
    rng,
  );
  assert.equal(ready1.state.currentIndex, 0);
  assert.equal(ready1.events[0].type, 'next_ready_updated');
  assert.deepEqual(ready1.state.readyToAdvanceIds, ['player-2']);

  // Player-3 taps Next -> 2/3 ready
  const ready2 = conversationCardsGame.applyAction(
    ready1.state,
    { type: 'next_card', playerId: 'player-3', expectedCardId: firstCardId },
    rng,
  );
  assert.equal(ready2.state.currentIndex, 0);
  assert.equal(ready2.events[0].type, 'next_ready_updated');

  // Player-1 taps Next -> 3/3 ready -> advances to card 2
  const res1 = conversationCardsGame.applyAction(
    ready2.state,
    { type: 'next_card', playerId: 'player-1', expectedCardId: firstCardId },
    rng,
  );
  assert.equal(res1.state.currentIndex, 1);
  assert.equal(res1.state.cardsDiscussed, 1);
  assert.equal(res1.state.cardsSkipped, 0);
  assert.equal(res1.events[0].type, 'card_advanced');
  assert.equal(res1.events[0].nextCardId, secondCardId);

  // Stale tap referencing firstCardId is rejected
  assert.throws(
    () =>
      conversationCardsGame.applyAction(
        res1.state,
        { type: 'next_card', playerId: 'player-3', expectedCardId: firstCardId },
        rng,
      ),
    (err) => err instanceof ConversationCardsRuleError && err.code === 'STALE_CARD',
  );

  // Mutual skip vote in 3P requires 2 votes
  const skipVote1 = conversationCardsGame.applyAction(
    res1.state,
    { type: 'skip_card', playerId: 'player-3', expectedCardId: secondCardId },
    rng,
  );
  assert.equal(skipVote1.state.currentIndex, 1);
  assert.equal(skipVote1.events[0].type, 'skip_vote_updated');

  const res2 = conversationCardsGame.applyAction(
    skipVote1.state,
    { type: 'skip_card', playerId: 'player-2', expectedCardId: secondCardId },
    rng,
  );
  assert.equal(res2.state.currentIndex, 2);
  assert.equal(res2.state.cardsDiscussed, 1);
  assert.equal(res2.state.cardsSkipped, 1);
  assert.deepEqual(res2.state.skippedCardIds, [secondCardId]);
  assert.equal(res2.events[0].type, 'card_skipped');

  // Host can force-advance if someone is AFK
  const forced = conversationCardsGame.applyAction(
    res2.state,
    { type: 'next_card', playerId: 'player-1', force: true },
    rng,
  );
  assert.equal(forced.state.currentIndex, 3);
  assert.equal(forced.events[0].type, 'card_advanced');
});

test('Dedicated answers support Blind Reveal default and host toggle to instant reveal', () => {
  const rng = makeSeededRng(77);
  const state0 = conversationCardsGame.createInitialState({
    players: makePlayers(2),
    ruleset: 'group_discussion',
    packId: 'deep_talks',
    hostId: 'player-1',
    rng,
  });

  // Player-1 answers -> hidden from Player-2 and spectators until Player-2 answers
  const afterP1 = conversationCardsGame.applyAction(
    state0,
    { type: 'submit_answer', playerId: 'player-1', text: 'My honest answer' },
    rng,
  );
  assert.equal(afterP1.events[0].type, 'answer_submitted');
  assert.equal(afterP1.state.answersRevealed, false);

  const p1View = conversationCardsGame.getPublicView(afterP1.state, 'player-1');
  const p2View = conversationCardsGame.getPublicView(afterP1.state, 'player-2');
  const specView = getConversationCardsSpectatorView(afterP1.state);
  assert.equal(p1View.currentAnswers[0].text, 'My honest answer');
  assert.equal(p1View.currentAnswers[0].hidden, false);
  assert.equal(p2View.currentAnswers[0].text, null);
  assert.equal(p2View.currentAnswers[0].hidden, true);
  assert.equal(specView.currentAnswers[0].text, null);
  assert.equal(specView.currentAnswers[0].hidden, true);

  // Player-2 answers -> both answers reveal simultaneously
  const afterP2 = conversationCardsGame.applyAction(
    afterP1.state,
    { type: 'submit_answer', playerId: 'player-2', text: 'Second perspective' },
    rng,
  );
  assert.equal(afterP2.state.answersRevealed, true);
  assert.equal(
    afterP2.events.some((e) => e.type === 'answers_revealed'),
    true,
  );
  const p2Revealed = conversationCardsGame.getPublicView(afterP2.state, 'player-2');
  assert.equal(p2Revealed.currentAnswers[0].text, 'My honest answer');
  assert.equal(p2Revealed.currentAnswers[1].text, 'Second perspective');

  // Host toggles Blind Reveal off -> immediate reveal on future answers
  const instantState = conversationCardsGame.applyAction(
    afterP1.state,
    { type: 'set_blind_reveal', playerId: 'player-1', enabled: false },
    rng,
  );
  assert.equal(instantState.state.blindReveal, false);
  assert.equal(instantState.state.answersRevealed, true);
  const p2Instant = conversationCardsGame.getPublicView(instantState.state, 'player-2');
  assert.equal(p2Instant.currentAnswers[0].text, 'My honest answer');
});

test('Round Robin enforces speaker answer/done-speaking before Next and 3 pass tokens for Skip', () => {
  const rng = makeSeededRng(55);
  const state0 = conversationCardsGame.createInitialState({
    players: makePlayers(3),
    ruleset: 'round_robin',
    packId: 'getting_to_know',
    hostId: 'player-1',
    rng,
  });

  // Non-speaker cannot advance
  assert.throws(
    () => conversationCardsGame.applyAction(state0, { type: 'next_card', playerId: 'player-2' }, rng),
    (err) => err instanceof ConversationCardsRuleError && err.code === 'NOT_ALLOWED',
  );

  // Speaker cannot tap Next without answering or marking spoken
  assert.throws(
    () => conversationCardsGame.applyAction(state0, { type: 'next_card', playerId: 'player-1' }, rng),
    (err) => err instanceof ConversationCardsRuleError && err.code === 'SPEAKER_NOT_DONE',
  );

  // Speaker uses all 3 pass tokens (speaker stays on seat 0)
  let s = state0;
  for (let i = 0; i < 3; i += 1) {
    const skipped = conversationCardsGame.applyAction(s, { type: 'skip_card', playerId: 'player-1' }, rng);
    s = skipped.state;
    assert.equal(s.currentSpeakerIndex, 0);
    assert.equal(s.passTokensByPlayer['player-1'], 2 - i);
  }

  // 4th skip is rejected (0 pass tokens left)
  assert.throws(
    () => conversationCardsGame.applyAction(s, { type: 'skip_card', playerId: 'player-1' }, rng),
    (err) => err instanceof ConversationCardsRuleError && err.code === 'NO_PASS_TOKENS',
  );

  // Speaker taps Done Speaking -> Next unlocks and rotates speaker to player-2
  const spoken = conversationCardsGame.applyAction(s, { type: 'mark_spoken', playerId: 'player-1' }, rng);
  const afterNext = conversationCardsGame.applyAction(spoken.state, { type: 'next_card', playerId: 'player-1' }, rng);
  assert.equal(afterNext.state.currentSpeakerIndex, 1);

  // Host can force-advance if active speaker steps away
  const hostOverride = conversationCardsGame.applyAction(
    afterNext.state,
    { type: 'next_card', playerId: 'player-1', force: true },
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
  assert.equal(p1View.blindReveal, true);
  assert.equal(specView.viewerId, null);
  assert.equal(specView.viewerSeat, null);
  assert.equal('deck' in specView, false);
});
