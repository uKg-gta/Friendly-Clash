import test from 'node:test';
import assert from 'node:assert/strict';
import {
  UNO_COLORS,
  UNO_DECK_SIZE,
  UNO_INITIAL_HAND_SIZE,
  UnoRuleError,
  createStandardUnoDeck,
  getUnoSpectatorView,
  isNumberCard,
  unoGame,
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

function makeCard(color, value, suffix = '0') {
  const id = color === 'wild' ? `${value}-${suffix}` : `${color}-${value}-${suffix}`;
  return { id, color, value };
}

function makeCustomState({
  players = makePlayers(3),
  hands,
  drawPile = [makeCard('blue', '9', 'd0'), makeCard('green', '4', 'd1')],
  discardPile = [makeCard('red', '5', 'top')],
  activeColor = 'red',
  direction = 1,
  currentPlayerIndex = 0,
  phase = 'awaiting_play',
  pendingDraw = null,
  drawnCardId = null,
  winnerId = null,
}) {
  return {
    players,
    hands,
    drawPile,
    discardPile,
    activeColor,
    direction,
    currentPlayerIndex,
    phase,
    pendingDraw,
    drawnCardId,
    stats: players.map(() => ({
      cardsPlayed: 0,
      cardsDrawn: 0,
      skipsInflicted: 0,
      drawPenaltiesInflicted: 0,
      unoCalls: 0,
    })),
    winnerId,
  };
}

function assertDeckConservation(state, expectedTotal = UNO_DECK_SIZE) {
  const allCards = [...state.drawPile, ...state.discardPile, ...state.hands.flat()];
  assert.equal(allCards.length, expectedTotal);
  const uniqueIds = new Set(allCards.map((card) => card.id));
  assert.equal(uniqueIds.size, expectedTotal);
}

test('standard UNO deck has exactly 108 unique cards with official composition', () => {
  const deck = createStandardUnoDeck();
  assert.equal(deck.length, UNO_DECK_SIZE);
  assert.equal(new Set(deck.map((card) => card.id)).size, UNO_DECK_SIZE);

  for (const color of UNO_COLORS) {
    const colorCards = deck.filter((card) => card.color === color);
    assert.equal(colorCards.length, 25);
    assert.equal(colorCards.filter((card) => card.value === '0').length, 1);
    for (const num of ['1', '2', '3', '4', '5', '6', '7', '8', '9']) {
      assert.equal(colorCards.filter((card) => card.value === num).length, 2);
    }
    for (const action of ['skip', 'reverse', 'draw_two']) {
      assert.equal(colorCards.filter((card) => card.value === action).length, 2);
    }
  }

  assert.equal(deck.filter((card) => card.value === 'wild').length, 4);
  assert.equal(deck.filter((card) => card.value === 'wild_draw_four').length, 4);
});

test('initialization supports 2 to 10 players, deals 7 cards each, and starts on a number card', () => {
  assert.equal(unoGame.id, 'uno');
  assert.equal(unoGame.minPlayers, 2);
  assert.equal(unoGame.maxPlayers, 10);

  for (const count of [2, 4, 6, 8, 10]) {
    const state = unoGame.createInitialState({ players: makePlayers(count), rng: makeSeededRng(count * 17) });
    assert.equal(state.players.length, count);
    assert.equal(state.hands.length, count);
    for (const hand of state.hands) {
      assert.equal(hand.length, UNO_INITIAL_HAND_SIZE);
    }
    assert.equal(state.discardPile.length, 1);
    assert.ok(isNumberCard(state.discardPile[0]));
    assert.equal(state.activeColor, state.discardPile[0].color);
    assert.equal(state.direction, 1);
    assert.equal(state.currentPlayerIndex, 0);
    assert.equal(state.phase, 'awaiting_play');
    assert.equal(state.pendingDraw, null);
    assertDeckConservation(state);
  }
});

test('initialization rejects invalid player counts, empty IDs, duplicates, and missing rng', () => {
  const rng = makeSeededRng(1);
  assert.throws(
    () => unoGame.createInitialState({ players: makePlayers(1), rng }),
    (err) => err instanceof UnoRuleError && err.code === 'INVALID_PLAYERS',
  );
  assert.throws(
    () => unoGame.createInitialState({ players: makePlayers(11), rng }),
    (err) => err instanceof UnoRuleError && err.code === 'INVALID_PLAYERS',
  );
  assert.throws(
    () => unoGame.createInitialState({ players: [{ id: 'p1' }, { id: 'p1' }], rng }),
    (err) => err instanceof UnoRuleError && err.code === 'INVALID_PLAYERS',
  );
  assert.throws(
    () => unoGame.createInitialState({ players: [{ id: 'p1' }, { id: '   ' }], rng }),
    (err) => err instanceof UnoRuleError && err.code === 'INVALID_PLAYERS',
  );
  assert.throws(
    () => unoGame.createInitialState({ players: makePlayers(2) }),
    (err) => err instanceof UnoRuleError && err.code === 'INVALID_RANDOM_SOURCE',
  );
});

test('same-tier stacking allows +2 on +2 and +4 on +4, and forbids cross-stacking', () => {
  const p1DrawTwo = makeCard('red', 'draw_two', '0');
  const p2DrawTwo = makeCard('blue', 'draw_two', '0');
  const p2WildFour = makeCard('wild', 'wild_draw_four', '0');
  const p3WildFour = makeCard('wild', 'wild_draw_four', '1');

  let state = makeCustomState({
    players: makePlayers(3),
    hands: [
      [p1DrawTwo, makeCard('green', '1', '0')],
      [p2DrawTwo, p2WildFour, makeCard('red', '9', '0')],
      [p3WildFour, makeCard('yellow', '3', '0')],
    ],
    drawPile: [
      makeCard('blue', '1', 'd0'),
      makeCard('blue', '2', 'd1'),
      makeCard('blue', '3', 'd2'),
      makeCard('blue', '4', 'd3'),
      makeCard('blue', '5', 'd4'),
    ],
    discardPile: [makeCard('red', '7', 'top')],
    activeColor: 'red',
  });

  // Player 1 plays +2 -> pendingDraw = { count: 2, tier: 'draw_two' }
  state = unoGame.applyAction(
    state,
    { type: 'play_card', playerId: 'player-1', cardId: p1DrawTwo.id },
    makeSeededRng(1),
  ).state;
  assert.deepEqual(state.pendingDraw, { count: 2, tier: 'draw_two' });
  assert.equal(state.currentPlayerIndex, 1);

  // Player 2 cannot cross-stack +4 on +2
  assert.throws(
    () =>
      unoGame.applyAction(
        state,
        { type: 'play_card', playerId: 'player-2', cardId: p2WildFour.id, chosenColor: 'green' },
        makeSeededRng(2),
      ),
    (err) => err instanceof UnoRuleError && err.code === 'INVALID_ACTION',
  );

  // Player 2 stacks +2 on +2 -> pendingDraw = { count: 4, tier: 'draw_two' }
  state = unoGame.applyAction(
    state,
    { type: 'play_card', playerId: 'player-2', cardId: p2DrawTwo.id },
    makeSeededRng(3),
  ).state;
  assert.deepEqual(state.pendingDraw, { count: 4, tier: 'draw_two' });
  assert.equal(state.activeColor, 'blue');
  assert.equal(state.currentPlayerIndex, 2);

  // Player 3 has no +2 (only +4), so they must draw 4 and end turn
  const drawRes = unoGame.applyAction(state, { type: 'draw_card', playerId: 'player-3' }, makeSeededRng(4));
  state = drawRes.state;
  assert.equal(state.pendingDraw, null);
  assert.equal(state.hands[2].length, 6);
  assert.equal(state.currentPlayerIndex, 0);
  assert.equal(state.phase, 'awaiting_play');
  assert.ok(drawRes.events.some((e) => e.type === 'cards_drawn' && e.count === 4 && e.reason === 'penalty'));

  // Now verify +4 on +4 stacking and rejecting +2 on +4
  let w4State = makeCustomState({
    players: makePlayers(3),
    hands: [
      [makeCard('wild', 'wild_draw_four', 'a'), makeCard('red', '1', 'a')],
      [makeCard('wild', 'wild_draw_four', 'b'), makeCard('green', 'draw_two', 'b'), makeCard('blue', '2', 'b')],
      [makeCard('yellow', '3', 'c'), makeCard('yellow', '4', 'c')],
    ],
    drawPile: Array.from({ length: 10 }, (_, idx) => makeCard('blue', String((idx % 9) + 1), `d${idx}`)),
    discardPile: [makeCard('red', '5', 'top')],
    activeColor: 'red',
  });

  w4State = unoGame.applyAction(
    w4State,
    { type: 'play_card', playerId: 'player-1', cardId: 'wild_draw_four-a', chosenColor: 'green' },
    makeSeededRng(5),
  ).state;
  assert.deepEqual(w4State.pendingDraw, { count: 4, tier: 'wild_draw_four' });
  assert.equal(w4State.activeColor, 'green');

  // Cannot cross-stack +2 on +4 even when color matches
  assert.throws(
    () =>
      unoGame.applyAction(
        w4State,
        { type: 'play_card', playerId: 'player-2', cardId: 'green-draw_two-b' },
        makeSeededRng(6),
      ),
    (err) => err instanceof UnoRuleError && err.code === 'INVALID_ACTION',
  );

  // Stacking +4 on +4 accumulates to +8
  w4State = unoGame.applyAction(
    w4State,
    { type: 'play_card', playerId: 'player-2', cardId: 'wild_draw_four-b', chosenColor: 'yellow' },
    makeSeededRng(7),
  ).state;
  assert.deepEqual(w4State.pendingDraw, { count: 8, tier: 'wild_draw_four' });
  assert.equal(w4State.activeColor, 'yellow');

  // Player 3 draws 8 and loses turn
  w4State = unoGame.applyAction(w4State, { type: 'draw_card', playerId: 'player-3' }, makeSeededRng(8)).state;
  assert.equal(w4State.hands[2].length, 10);
  assert.equal(w4State.pendingDraw, null);
  assert.equal(w4State.currentPlayerIndex, 0);
});

test('voluntary draw enters play-or-pass when drawn card is playable, and auto-ends turn when unplayable', () => {
  const playableDraw = makeCard('red', '8', 'drawn');
  const unplayableDraw = makeCard('blue', '9', 'drawn');

  // Case 1: playable draw -> awaiting_drawn_decision -> can play drawn card OR pass
  const baseState = makeCustomState({
    players: makePlayers(2),
    hands: [
      [makeCard('green', '2', '0'), makeCard('red', '1', '0')],
      [makeCard('yellow', '4', '0'), makeCard('blue', '4', '0')],
    ],
    drawPile: [playableDraw, unplayableDraw],
    discardPile: [makeCard('red', '5', 'top')],
    activeColor: 'red',
  });

  const afterDraw = unoGame.applyAction(baseState, { type: 'draw_card', playerId: 'player-1' }, makeSeededRng(9)).state;
  assert.equal(afterDraw.phase, 'awaiting_drawn_decision');
  assert.equal(afterDraw.drawnCardId, playableDraw.id);
  assert.equal(afterDraw.currentPlayerIndex, 0);

  // Cannot play a different card from hand during awaiting_drawn_decision
  assert.throws(
    () =>
      unoGame.applyAction(
        afterDraw,
        { type: 'play_card', playerId: 'player-1', cardId: 'red-1-0' },
        makeSeededRng(10),
      ),
    (err) => err instanceof UnoRuleError && err.code === 'INVALID_ACTION',
  );

  // Passing advances turn cleanly
  const afterPass = unoGame.applyAction(afterDraw, { type: 'pass_turn', playerId: 'player-1' }, makeSeededRng(11));
  assert.equal(afterPass.state.phase, 'awaiting_play');
  assert.equal(afterPass.state.drawnCardId, null);
  assert.equal(afterPass.state.currentPlayerIndex, 1);
  assert.ok(afterPass.events.some((e) => e.type === 'turn_passed' && e.playerId === 'player-1'));

  // Playing the drawn card directly also succeeds
  const afterPlayDrawn = unoGame.applyAction(
    afterDraw,
    { type: 'play_card', playerId: 'player-1', cardId: playableDraw.id },
    makeSeededRng(12),
  ).state;
  assert.equal(afterPlayDrawn.phase, 'awaiting_play');
  assert.equal(afterPlayDrawn.drawnCardId, null);
  assert.equal(afterPlayDrawn.currentPlayerIndex, 1);
  assert.equal(afterPlayDrawn.discardPile[afterPlayDrawn.discardPile.length - 1].id, playableDraw.id);

  // Case 2: unplayable draw -> immediately advances turn
  const unplayableState = makeCustomState({
    players: makePlayers(2),
    hands: [
      [makeCard('green', '2', '0'), makeCard('green', '3', '0')],
      [makeCard('yellow', '4', '0'), makeCard('blue', '4', '0')],
    ],
    drawPile: [unplayableDraw],
    discardPile: [makeCard('red', '5', 'top')],
    activeColor: 'red',
  });
  const afterUnplayable = unoGame.applyAction(
    unplayableState,
    { type: 'draw_card', playerId: 'player-1' },
    makeSeededRng(13),
  ).state;
  assert.equal(afterUnplayable.phase, 'awaiting_play');
  assert.equal(afterUnplayable.drawnCardId, null);
  assert.equal(afterUnplayable.currentPlayerIndex, 1);
});

test('Reverse acts as Skip in 2-player games and flips turn order in 3+ player games', () => {
  // 2-player: Reverse keeps turn on player-1
  const twoPlayer = makeCustomState({
    players: makePlayers(2),
    hands: [
      [makeCard('red', 'reverse', '0'), makeCard('red', '3', '0')],
      [makeCard('blue', '4', '0'), makeCard('green', '4', '0')],
    ],
    discardPile: [makeCard('red', '5', 'top')],
    activeColor: 'red',
  });

  const twoRes = unoGame.applyAction(
    twoPlayer,
    { type: 'play_card', playerId: 'player-1', cardId: 'red-reverse-0' },
    makeSeededRng(14),
  );
  assert.equal(twoRes.state.currentPlayerIndex, 0);
  assert.equal(twoRes.state.direction, -1);
  assert.ok(twoRes.events.some((e) => e.type === 'direction_reversed' && e.actedAsSkip === true));
  assert.ok(twoRes.events.some((e) => e.type === 'player_skipped' && e.skippedPlayerId === 'player-2'));

  // 3-player: Reverse from player-1 (idx 0) moves to player-3 (idx 2)
  const threePlayer = makeCustomState({
    players: makePlayers(3),
    hands: [
      [makeCard('red', 'reverse', '0'), makeCard('red', '3', '0')],
      [makeCard('blue', '4', '0'), makeCard('green', '4', '0')],
      [makeCard('yellow', '7', '0'), makeCard('blue', '7', '0')],
    ],
    discardPile: [makeCard('red', '5', 'top')],
    activeColor: 'red',
  });

  const threeRes = unoGame.applyAction(
    threePlayer,
    { type: 'play_card', playerId: 'player-1', cardId: 'red-reverse-0' },
    makeSeededRng(15),
  );
  assert.equal(threeRes.state.direction, -1);
  assert.equal(threeRes.state.currentPlayerIndex, 2);
  assert.ok(threeRes.events.some((e) => e.type === 'direction_reversed' && e.actedAsSkip === false));
});

test('discard pile automatically reshuffles into draw pile when draw pile runs out', () => {
  const state = makeCustomState({
    players: makePlayers(2),
    hands: [
      [makeCard('green', '2', '0'), makeCard('green', '3', '0')],
      [makeCard('yellow', '4', '0'), makeCard('blue', '4', '0')],
    ],
    drawPile: [],
    discardPile: [
      makeCard('blue', '1', 'old0'),
      makeCard('blue', '2', 'old1'),
      makeCard('blue', '3', 'old2'),
      makeCard('red', '5', 'top'),
    ],
    activeColor: 'red',
  });

  const res = unoGame.applyAction(state, { type: 'draw_card', playerId: 'player-1' }, makeSeededRng(16));
  assert.ok(res.events.some((e) => e.type === 'deck_reshuffled' && e.cardCount === 3));
  assert.equal(res.state.discardPile.length, 1);
  assert.equal(res.state.discardPile[0].id, 'red-5-top');
  assert.equal(res.state.drawPile.length, 2);
  assert.equal(res.state.hands[0].length, 3);
  assertDeckConservation(res.state, 8);
});

test('auto-UNO fires at 1 card and playing the final card finishes the single-hand match', () => {
  let state = makeCustomState({
    players: makePlayers(3),
    hands: [
      [makeCard('red', '7', '0'), makeCard('red', '8', '0')],
      [makeCard('blue', '9', '0'), makeCard('wild', 'wild', '0')],
      [makeCard('green', '2', '0')],
    ],
    discardPile: [makeCard('red', '5', 'top')],
    activeColor: 'red',
  });

  // Playing down to 1 card triggers auto-UNO
  const unoRes = unoGame.applyAction(
    state,
    { type: 'play_card', playerId: 'player-1', cardId: 'red-7-0' },
    makeSeededRng(17),
  );
  state = unoRes.state;
  assert.ok(unoRes.events.some((e) => e.type === 'uno_shouted' && e.playerId === 'player-1'));
  assert.equal(unoGame.getPublicView(state, 'player-2').players[0].hasUno, true);
  assert.equal(unoGame.isFinished(state), false);

  // Give turn back to player-1 and play final card
  const finishState = { ...state, currentPlayerIndex: 0 };
  const winRes = unoGame.applyAction(
    finishState,
    { type: 'play_card', playerId: 'player-1', cardId: 'red-8-0' },
    makeSeededRng(18),
  );
  assert.equal(unoGame.isFinished(winRes.state), true);
  assert.equal(winRes.state.winnerId, 'player-1');
  assert.ok(winRes.events.some((e) => e.type === 'game_won' && e.playerId === 'player-1'));

  const result = unoGame.getResult(winRes.state);
  assert.ok(result);
  assert.equal(result.winnerId, 'player-1');
  assert.deepEqual(
    result.standings.map((s) => s.playerId),
    ['player-1', 'player-3', 'player-2'],
  );
  assert.equal(result.standings[0].cardsRemaining, 0);
  assert.equal(result.standings[1].handPoints, 2);
  assert.equal(result.standings[2].handPoints, 59);

  // Finished game rejects further actions
  assert.throws(
    () => unoGame.applyAction(winRes.state, { type: 'draw_card', playerId: 'player-1' }, makeSeededRng(19)),
    (err) => err instanceof UnoRuleError && err.code === 'GAME_FINISHED',
  );
});

test('getPublicView and getUnoSpectatorView strictly protect private hands and draw pile', () => {
  const state = unoGame.createInitialState({ players: makePlayers(4), rng: makeSeededRng(99) });
  const drawPileIds = state.drawPile.map((card) => card.id);

  for (let i = 0; i < state.players.length; i += 1) {
    const viewerId = state.players[i].id;
    const view = unoGame.getPublicView(state, viewerId);
    const serialized = JSON.stringify(view);

    // Viewer sees all of their own cards
    assert.deepEqual(view.viewerHand, state.hands[i]);

    // Viewer NEVER sees any opponent card IDs or draw pile card IDs
    for (let j = 0; j < state.players.length; j += 1) {
      if (j === i) continue;
      for (const hiddenCard of state.hands[j]) {
        assert.equal(serialized.includes(hiddenCard.id), false, `Leaked opponent card ${hiddenCard.id} to ${viewerId}`);
      }
    }
    for (const hiddenDrawCardId of drawPileIds) {
      assert.equal(serialized.includes(hiddenDrawCardId), false, `Leaked draw pile card ${hiddenDrawCardId}`);
    }

    // Only active player sees legal moves / draw prompts
    if (i === state.currentPlayerIndex) {
      assert.equal(view.canDraw, true);
    } else {
      assert.deepEqual(view.legalCardIds, []);
      assert.equal(view.canDraw, false);
      assert.equal(view.canPass, false);
      assert.equal(view.drawnCardId, null);
    }
  }

  // Spectator view exposes zero private cards
  const spectatorView = getUnoSpectatorView(state);
  const spectatorJson = JSON.stringify(spectatorView);
  assert.equal(spectatorView.viewerPlayerId, null);
  assert.deepEqual(spectatorView.viewerHand, []);
  assert.deepEqual(spectatorView.legalCardIds, []);
  assert.equal(spectatorView.canDraw, false);
  assert.equal(spectatorView.canPass, false);
  for (const card of [...state.hands.flat(), ...state.drawPile]) {
    assert.equal(spectatorJson.includes(card.id), false, `Spectator view leaked card ${card.id}`);
  }

  // Unknown viewer throws UNKNOWN_PLAYER
  assert.throws(
    () => unoGame.getPublicView(state, 'intruder'),
    (err) => err instanceof UnoRuleError && err.code === 'UNKNOWN_PLAYER',
  );
});

test('simulated full matches for 2, 4, 8, and 10 players conserve all 108 cards and terminate cleanly', () => {
  for (const playerCount of [2, 4, 8, 10]) {
    const rng = makeSeededRng(playerCount * 101 + 7);
    let state = unoGame.createInitialState({ players: makePlayers(playerCount), rng });
    let steps = 0;

    while (!unoGame.isFinished(state) && steps < 1500) {
      const currentPlayerId = state.players[state.currentPlayerIndex].id;
      const legal = unoGame.getLegalActions(state, currentPlayerId);
      assert.ok(legal.length > 0, 'Active player must always have at least one legal action');

      // Prefer playing a card over drawing/passing so games converge quickly
      const playActions = legal.filter((a) => a.type === 'play_card');
      const pool = playActions.length > 0 ? playActions : legal;
      const chosen = pool[Math.floor(rng() * pool.length)];

      state = unoGame.applyAction(state, chosen, rng).state;
      assertDeckConservation(state);
      steps += 1;
    }

    assert.equal(unoGame.isFinished(state), true, `${playerCount}P game should finish within 1500 steps`);
    const result = unoGame.getResult(state);
    assert.ok(result && result.winnerId);
    assert.equal(result.standings.length, playerCount);
    assert.equal(result.standings[0].playerId, result.winnerId);
    assert.equal(result.standings[0].cardsRemaining, 0);
  }
});
