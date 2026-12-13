import test from 'node:test';
import assert from 'node:assert/strict';
import { LudoRuleError, ludoGame } from '../dist/index.js';

const allPlayers = [
  { id: 'red-player', color: 'red' },
  { id: 'green-player', color: 'green' },
  { id: 'yellow-player', color: 'yellow' },
  { id: 'blue-player', color: 'blue' },
];
const players = [allPlayers[0], allPlayers[2]];

function initialState(playerSet = players) {
  return ludoGame.createInitialState({ players: playerSet });
}

function fixedRoll(value) {
  return () => (value - 0.5) / 6;
}

function makeMoveState({ red = [-1, -1, -1, -1], yellow = [-1, -1, -1, -1], roll = 1 } = {}) {
  const state = initialState();
  return {
    ...state,
    tokens: [red, yellow],
    phase: 'awaiting_move',
    diceValue: roll,
    legalTokenIndices: red
      .map((steps, index) => (steps === -1 ? (roll === 6 ? index : -1) : steps + roll <= 56 ? index : -1))
      .filter((index) => index !== -1),
  };
}

function move(state, playerId, tokenIndex, rng = () => 0.5) {
  return ludoGame.applyAction(state, { type: 'move_token', playerId, tokenIndex }, rng);
}

function nextLegalRoll(state, playerId, value) {
  return ludoGame.applyAction(state, { type: 'roll', playerId }, fixedRoll(value));
}

function assertStateInvariants(state) {
  assert.equal(state.players.length, state.tokens.length);
  assert.equal(state.players.length, state.stats.length);
  assert.ok(state.currentPlayerIndex >= 0 && state.currentPlayerIndex < state.players.length);
  for (const tokens of state.tokens) {
    assert.equal(tokens.length, 4);
    for (const steps of tokens) {
      assert.ok(Number.isInteger(steps));
      assert.ok(steps >= -1 && steps <= 56);
    }
  }
  for (const stats of state.stats) {
    assert.ok(stats.rolls >= 0);
    assert.ok(stats.sixes >= 0 && stats.sixes <= stats.rolls);
    assert.ok(stats.captures >= 0);
  }
  if (state.phase === 'finished') {
    assert.ok(state.winnerId);
    assert.ok(
      state.tokens[state.players.findIndex((player) => player.id === state.winnerId)].every((steps) => steps === 56),
    );
  } else {
    assert.equal(state.winnerId, null);
  }
}

test('initial state creates four yard tokens per player and the expected turn order', () => {
  const state = initialState();
  assert.equal(ludoGame.id, 'ludo');
  assert.equal(ludoGame.minPlayers, 2);
  assert.equal(ludoGame.maxPlayers, 4);
  assert.deepEqual(state.tokens, [Array(4).fill(-1), Array(4).fill(-1)]);
  assert.equal(state.currentPlayerIndex, 0);
  assert.deepEqual(ludoGame.getLegalActions(state, 'red-player'), [{ type: 'roll', playerId: 'red-player' }]);
  assert.deepEqual(ludoGame.getLegalActions(state, 'yellow-player'), []);
});

test('Classic Ludo cycles turns for two, three, and four players', () => {
  for (const playerCount of [2, 3, 4]) {
    const party = allPlayers.slice(0, playerCount);
    let state = initialState(party);

    assert.equal(state.players.length, playerCount);
    assert.deepEqual(
      state.tokens.map((tokens) => tokens.length),
      Array(playerCount).fill(4),
    );

    for (let turn = 0; turn < playerCount; turn += 1) {
      const playerId = state.players[state.currentPlayerIndex].id;
      state = ludoGame.applyAction(state, { type: 'roll', playerId }, () => 0).state;
      assert.equal(state.currentPlayerIndex, (turn + 1) % playerCount);
    }

    assert.equal(state.currentPlayerIndex, 0);
    assert.deepEqual(
      state.stats.map((stats) => stats.rolls),
      Array(playerCount).fill(1),
    );
  }
});

test('initialization rejects invalid player counts and duplicate seats', () => {
  assert.throws(() => ludoGame.createInitialState({ players: [] }), LudoRuleError);
  assert.throws(
    () => ludoGame.createInitialState({ players: [...allPlayers, { id: 'extra-player', color: 'red' }] }),
    (error) => error.code === 'INVALID_PLAYERS',
  );
  assert.throws(
    () => ludoGame.createInitialState({ players: [players[0], { id: 'other', color: 'red' }] }),
    (error) => error.code === 'INVALID_PLAYERS',
  );
  assert.throws(
    () => ludoGame.createInitialState({ players: [players[0], { id: 'red-player', color: 'yellow' }] }),
    (error) => error.code === 'INVALID_PLAYERS',
  );
});

test('tokens in the yard enter only on a six', () => {
  const state = initialState();
  const noEntry = nextLegalRoll(state, 'red-player', 5);
  assert.deepEqual(noEntry.state.tokens[0], [-1, -1, -1, -1]);
  assert.equal(noEntry.state.currentPlayerIndex, 1);
  assert.ok(noEntry.events.some((event) => event.type === 'no_legal_move'));

  const entryRoll = nextLegalRoll(state, 'red-player', 6);
  assert.deepEqual(
    ludoGame.getLegalActions(entryRoll.state, 'red-player'),
    [0, 1, 2, 3].map((tokenIndex) => ({
      type: 'move_token',
      playerId: 'red-player',
      tokenIndex,
    })),
  );
  const entered = move(entryRoll.state, 'red-player', 0);
  assert.equal(entered.state.tokens[0][0], 0);
  assert.equal(entered.state.currentPlayerIndex, 0);
  assert.equal(entered.events.at(-1).type, 'extra_turn');
});

test('exact home arrival is legal and an overshooting roll is not', () => {
  const exact = makeMoveState({ red: [53, -1, -1, -1], roll: 3 });
  const finishedMove = move(exact, 'red-player', 0);
  assert.equal(finishedMove.state.tokens[0][0], 56);
  assert.equal(finishedMove.state.phase, 'awaiting_roll');
  assert.equal(finishedMove.state.currentPlayerIndex, 0);
  assert.deepEqual(finishedMove.events.at(-1), { type: 'extra_turn', playerId: 'red-player', reason: 'home' });

  const overshoot = makeMoveState({ red: [54, -1, -1, -1], roll: 3 });
  assert.deepEqual(ludoGame.getLegalActions(overshoot, 'red-player'), []);
});

test('a third consecutive six forfeits the turn before any token can move', () => {
  let state = initialState();
  let transition = nextLegalRoll(state, 'red-player', 6);
  state = move(transition.state, 'red-player', 0).state;
  transition = nextLegalRoll(state, 'red-player', 6);
  state = move(transition.state, 'red-player', 1).state;
  transition = nextLegalRoll(state, 'red-player', 6);
  assert.equal(transition.state.currentPlayerIndex, 1);
  assert.equal(transition.state.consecutiveSixes, 0);
  assert.deepEqual(transition.state.tokens[0], [0, 0, -1, -1]);
  assert.ok(transition.events.some((event) => event.type === 'turn_forfeited'));
});

test('a non-six resets the consecutive-six counter', () => {
  let state = initialState();
  let transition = nextLegalRoll(state, 'red-player', 6);
  state = move(transition.state, 'red-player', 0).state;
  transition = nextLegalRoll(state, 'red-player', 2);
  assert.equal(transition.state.consecutiveSixes, 0);
});

test('a capture sends every opposing token on a non-safe destination back to the yard', () => {
  const state = makeMoveState({ red: [3, -1, -1, -1], yellow: [32, 32, -1, -1], roll: 3 });
  const result = move(state, 'red-player', 0);
  assert.deepEqual(result.state.tokens[1], [-1, -1, -1, -1]);
  assert.equal(result.state.stats[0].captures, 2);
  assert.equal(result.state.currentPlayerIndex, 0);
  assert.ok(result.events.filter((event) => event.type === 'token_captured').length === 2);
});

test('safe squares protect opposing tokens from capture', () => {
  const state = makeMoveState({ red: [7, -1, -1, -1], yellow: [34, -1, -1, -1], roll: 1 });
  const result = move(state, 'red-player', 0);
  assert.equal(result.state.tokens[1][0], 34);
  assert.equal(result.state.stats[0].captures, 0);
  assert.equal(result.state.currentPlayerIndex, 1);
});

test('a winning move ends the match and the terminal state has no legal actions', () => {
  const state = makeMoveState({ red: [56, 56, 56, 54], roll: 2 });
  const result = move(state, 'red-player', 3);
  assert.equal(ludoGame.isFinished(result.state), true);
  assert.deepEqual(ludoGame.getResult(result.state).winnerId, 'red-player');
  assert.deepEqual(ludoGame.getLegalActions(result.state, 'red-player'), []);
  assert.deepEqual(ludoGame.getLegalActions(result.state, 'yellow-player'), []);
  assert.throws(
    () => nextLegalRoll(result.state, 'red-player', 1),
    (error) => error.code === 'GAME_FINISHED',
  );
});

test('actions reject the wrong player and malformed injected randomness', () => {
  const state = initialState();
  assert.throws(
    () => nextLegalRoll(state, 'yellow-player', 6),
    (error) => error.code === 'NOT_YOUR_TURN',
  );
  assert.throws(
    () => ludoGame.applyAction(state, { type: 'roll', playerId: 'red-player' }, () => 1),
    (error) => error.code === 'INVALID_RANDOM_SOURCE',
  );
  assert.throws(
    () => ludoGame.applyAction(state, { type: 'roll', playerId: 'missing' }, () => 0.5),
    (error) => error.code === 'UNKNOWN_PLAYER',
  );
});

test('public views do not leak another player’s legal move choices and are detached copies', () => {
  const rolled = nextLegalRoll(initialState(), 'red-player', 6).state;
  const redView = ludoGame.getPublicView(rolled, 'red-player');
  const yellowView = ludoGame.getPublicView(rolled, 'yellow-player');
  assert.deepEqual(redView.legalTokenIndices, [0, 1, 2, 3]);
  assert.deepEqual(yellowView.legalTokenIndices, []);
  assert.notEqual(redView.players[0].tokens, rolled.tokens[0]);
  assert.throws(
    () => ludoGame.getPublicView(rolled, 'unknown'),
    (error) => error.code === 'UNKNOWN_PLAYER',
  );
});

test('generated legal play preserves invariants and terminates for two, three, and four players', () => {
  for (const playerCount of [2, 3, 4]) {
    const party = allPlayers.slice(0, playerCount);
    const seedCount = playerCount === 2 ? 40 : 10;

    for (let seed = 1; seed <= seedCount; seed += 1) {
      let randomState = (seed + playerCount * 1000) >>> 0;
      const rng = () => {
        randomState = (randomState + 0x6d2b79f5) >>> 0;
        let value = randomState;
        value = Math.imul(value ^ (value >>> 15), value | 1);
        value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
        return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
      };
      let state = initialState(party);

      for (let turn = 0; turn < 2000 && !ludoGame.isFinished(state); turn += 1) {
        const playerId = state.players[state.currentPlayerIndex].id;
        const actions = ludoGame.getLegalActions(state, playerId);
        assert.ok(
          actions.length > 0,
          'players ' + playerCount + ', seed ' + seed + ': non-terminal state must expose an action',
        );
        const action = actions[Math.floor(rng() * actions.length)];
        const previousState = state;
        const previousSnapshot = structuredClone(previousState);
        state = ludoGame.applyAction(previousState, action, rng).state;
        assert.notEqual(state, previousState, 'transitions must return a new state');
        assert.deepEqual(previousState, previousSnapshot, 'transitions must not mutate the previous state');
        assertStateInvariants(state);
      }

      assert.equal(
        ludoGame.isFinished(state),
        true,
        'players ' + playerCount + ', seed ' + seed + ': a generated game must terminate',
      );
      for (const player of state.players) {
        assert.deepEqual(ludoGame.getLegalActions(state, player.id), []);
      }
      assert.ok(ludoGame.getResult(state));
    }
  }
});

test('Quick Clash ruleset wins when two tokens reach home while Classic requires four', () => {
  const players = [
    { id: 'p1', color: 'red' },
    { id: 'p2', color: 'green' },
  ];
  const classicBase = ludoGame.createInitialState({ players, ruleset: 'classic' });
  const quickBase = ludoGame.createInitialState({ players, ruleset: 'quick_clash' });
  assert.equal(classicBase.ruleset, 'classic');
  assert.equal(quickBase.ruleset, 'quick_clash');

  const nearTwoHome = {
    tokens: [
      [56, 55, -1, -1],
      [-1, -1, -1, -1],
    ],
    phase: 'awaiting_move',
    diceValue: 1,
    legalTokenIndices: [1],
  };

  const classicMove = ludoGame.applyAction(
    { ...classicBase, ...nearTwoHome },
    { type: 'move_token', playerId: 'p1', tokenIndex: 1 },
    () => 0,
  );
  assert.equal(ludoGame.isFinished(classicMove.state), false);
  assert.equal(classicMove.state.winnerId, null);
  assert.equal(classicMove.state.currentPlayerIndex, 0);
  assert.deepEqual(classicMove.events.at(-1), { type: 'extra_turn', playerId: 'p1', reason: 'home' });

  const quickMove = ludoGame.applyAction(
    { ...quickBase, ...nearTwoHome },
    { type: 'move_token', playerId: 'p1', tokenIndex: 1 },
    () => 0,
  );
  assert.equal(ludoGame.isFinished(quickMove.state), true);
  assert.equal(quickMove.state.winnerId, 'p1');
  assert.ok(quickMove.events.some((event) => event.type === 'game_won' && event.playerId === 'p1'));
  assert.equal(ludoGame.getPublicView(quickMove.state, 'p1').ruleset, 'quick_clash');
});

test('reaching home with a non-winning token grants an extra turn without rolling a six', () => {
  const base = initialState();
  const nearHome = {
    ...base,
    tokens: [
      [53, -1, -1, -1],
      [-1, -1, -1, -1],
    ],
    phase: 'awaiting_move',
    diceValue: 3,
    legalTokenIndices: [0],
    consecutiveSixes: 0,
  };

  const result = ludoGame.applyAction(nearHome, { type: 'move_token', playerId: 'red-player', tokenIndex: 0 }, () => 0);
  assert.equal(result.state.tokens[0][0], 56);
  assert.equal(result.state.currentPlayerIndex, 0);
  assert.equal(result.state.phase, 'awaiting_roll');
  assert.deepEqual(result.events.at(-1), { type: 'extra_turn', playerId: 'red-player', reason: 'home' });
});
