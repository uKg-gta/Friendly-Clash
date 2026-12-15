import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CARROM_BASELINE_OFFSET,
  CARROM_BLACK_POINTS,
  CARROM_COIN_RADIUS,
  CARROM_FOUL_POINTS,
  CARROM_POCKETS,
  CARROM_QUEEN_POINTS,
  CARROM_WHITE_POINTS,
  CarromRuleError,
  carromGame,
  createInitialCarromPieces,
  findNearestValidStrikerPosition,
  getBaselineSide,
  getCarromSpectatorView,
  getStrikerCoordinates,
  isValidStrikerPosition,
  simulateCarromShot,
} from '../dist/index.js';

const fixedRng = () => 0.5;
const TOP_RIGHT_POCKET = CARROM_POCKETS[1]; // (+0.915, -0.915)

function makePlayers(count) {
  return Array.from({ length: count }, (_, idx) => ({ id: `player-${idx + 1}` }));
}

function aimAt(from, to) {
  return Math.atan2(to.y - from.y, to.x - from.x);
}

function pointAlong(from, to, t) {
  return {
    x: from.x + (to.x - from.x) * t,
    y: from.y + (to.y - from.y) * t,
  };
}

function makeCustomState({
  ruleset = 'classic',
  targetScore = 120,
  players = makePlayers(2),
  pieces,
  pocketedCounts = [0, 0],
  teamScores = [0, 0],
  queenState = { status: 'on_board' },
  currentPlayerIndex = 0,
  turnNumber = 0,
  phase = 'awaiting_shot',
}) {
  const base = carromGame.createInitialState({ players, ruleset, targetScore });
  return {
    ...base,
    pieces,
    pocketedCounts,
    teamScores,
    queenState,
    currentPlayerIndex,
    turnNumber,
    phase,
  };
}

test('createInitialCarromPieces creates 19 non-overlapping coins (9W, 9B, 1Q)', () => {
  const pieces = createInitialCarromPieces();
  assert.equal(pieces.length, 19);

  const whites = pieces.filter((p) => p.type === 'white');
  const blacks = pieces.filter((p) => p.type === 'black');
  const queens = pieces.filter((p) => p.type === 'queen');
  assert.equal(whites.length, 9);
  assert.equal(blacks.length, 9);
  assert.equal(queens.length, 1);
  assert.equal(queens[0].x, 0);
  assert.equal(queens[0].y, 0);

  const minCenterDist = CARROM_COIN_RADIUS * 2;
  for (let i = 0; i < pieces.length; i += 1) {
    for (let j = i + 1; j < pieces.length; j += 1) {
      const dist = Math.hypot(pieces[i].x - pieces[j].x, pieces[i].y - pieces[j].y);
      assert.ok(dist >= minCenterDist, `Coins ${pieces[i].id} and ${pieces[j].id} overlap (${dist})`);
    }
  }
});

test('createInitialState validates 2P and 4P counts and rejects 1P/3P/duplicates', () => {
  const state2 = carromGame.createInitialState({ players: makePlayers(2) });
  assert.equal(state2.ruleset, 'classic');
  assert.equal(state2.pieces.length, 19);
  assert.equal(state2.phase, 'awaiting_shot');

  const state4 = carromGame.createInitialState({ players: makePlayers(4), ruleset: 'freestyle', targetScore: 80 });
  assert.equal(state4.ruleset, 'freestyle');
  assert.equal(state4.targetScore, 80);
  assert.equal(getBaselineSide(0, 4), 'south');
  assert.equal(getBaselineSide(1, 4), 'west');
  assert.equal(getBaselineSide(2, 4), 'north');
  assert.equal(getBaselineSide(3, 4), 'east');

  assert.throws(
    () => carromGame.createInitialState({ players: makePlayers(3) }),
    (err) => err instanceof CarromRuleError && err.code === 'INVALID_PLAYER_COUNT',
  );
  assert.throws(
    () => carromGame.createInitialState({ players: [{ id: 'p1' }, { id: 'p1' }] }),
    (err) => err instanceof CarromRuleError && err.code === 'DUPLICATE_PLAYER',
  );
});

test('striker validation rejects overlap, out-of-range params, and wrong turn', () => {
  const state = makeCustomState({
    pieces: [{ id: 'w1', type: 'white', x: 0, y: CARROM_BASELINE_OFFSET }],
  });

  assert.equal(isValidStrikerPosition(state.pieces, 0, 2, 0), false);
  const nearest = findNearestValidStrikerPosition(state.pieces, 0, 2, 0);
  assert.equal(isValidStrikerPosition(state.pieces, 0, 2, nearest), true);

  assert.throws(
    () =>
      carromGame.applyAction(
        state,
        { type: 'shoot', playerId: 'player-1', strikerPos: 0, angle: -Math.PI / 2, power: 0.6 },
        fixedRng,
      ),
    (err) => err instanceof CarromRuleError && err.code === 'STRIKER_OVERLAP',
  );

  assert.throws(
    () =>
      carromGame.applyAction(
        state,
        { type: 'shoot', playerId: 'player-2', strikerPos: 0.5, angle: Math.PI / 2, power: 0.6 },
        fixedRng,
      ),
    (err) => err instanceof CarromRuleError && err.code === 'NOT_YOUR_TURN',
  );

  assert.throws(
    () =>
      carromGame.applyAction(
        state,
        { type: 'shoot', playerId: 'player-1', strikerPos: 0.5, angle: -Math.PI / 2, power: 1.5 },
        fixedRng,
      ),
    (err) => err instanceof CarromRuleError && err.code === 'INVALID_SHOT_PARAMETERS',
  );
});

test('simulateCarromShot is bit-for-bit deterministic and produces smooth playback keyframes', () => {
  const pieces = createInitialCarromPieces();
  const params = {
    pieces,
    seat: 0,
    playerCount: 2,
    strikerPos: 0.12,
    angle: -Math.PI / 2 - 0.08,
    power: 0.92,
    recordFrames: true,
  };

  const run1 = simulateCarromShot(params);
  const run2 = simulateCarromShot(params);

  assert.deepEqual(run1, run2);
  assert.ok(run1.stepsSimulated > 20 && run1.stepsSimulated < 1200);
  assert.ok(run1.frames.length > 10);
  // Break shot should scatter the center rack
  const movedCount = run1.finalPieces.filter((after) => {
    const before = pieces.find((p) => p.id === after.id);
    return before && Math.hypot(after.x - before.x, after.y - before.y) > 0.02;
  }).length;
  assert.ok(movedCount >= 5, `Expected rack scatter, only ${movedCount} coins moved`);
});

test('Classic: pocketing own coin grants extra turn; pocketing opponent coin ends turn', () => {
  const origin = getStrikerCoordinates(0, 2, 0);
  const coinSpot = pointAlong(origin, TOP_RIGHT_POCKET, 0.55);
  const angle = aimAt(origin, TOP_RIGHT_POCKET);

  // Own coin (white for seat 0)
  const ownState = makeCustomState({
    pieces: [
      { id: 'w1', type: 'white', x: coinSpot.x, y: coinSpot.y },
      { id: 'w2', type: 'white', x: -0.5, y: 0 },
      { id: 'b1', type: 'black', x: -0.3, y: 0 },
    ],
    queenState: { status: 'covered', holderTeam: 0, holderPlayerId: 'player-1' },
  });

  const ownRes = carromGame.applyAction(
    ownState,
    { type: 'shoot', playerId: 'player-1', strikerPos: 0, angle, power: 0.65 },
    fixedRng,
  );
  assert.equal(ownRes.state.currentPlayerIndex, 0, 'Own coin pocket should keep turn');
  assert.equal(
    ownRes.state.pieces.some((p) => p.id === 'w1'),
    false,
  );
  assert.equal(ownRes.events[0].extraTurn, true);

  // Opponent coin (black for seat 0)
  const oppState = makeCustomState({
    pieces: [
      { id: 'b1', type: 'black', x: coinSpot.x, y: coinSpot.y },
      { id: 'w1', type: 'white', x: -0.5, y: 0 },
      { id: 'b2', type: 'black', x: -0.3, y: 0 },
    ],
    queenState: { status: 'covered', holderTeam: 1, holderPlayerId: 'player-2' },
  });

  const oppRes = carromGame.applyAction(
    oppState,
    { type: 'shoot', playerId: 'player-1', strikerPos: 0, angle, power: 0.65 },
    fixedRng,
  );
  assert.equal(oppRes.state.currentPlayerIndex, 1, 'Opponent coin pocket should pass turn');
  assert.equal(
    oppRes.state.pieces.some((p) => p.id === 'b1'),
    false,
  );
});

test('Classic: striker foul returns 1 pocketed own coin to center and passes turn', () => {
  const origin = getStrikerCoordinates(0, 2, 0);
  const angle = aimAt(origin, TOP_RIGHT_POCKET);

  // Seat 0 already pocketed 2 white coins (7 white remaining on board)
  const state = makeCustomState({
    pieces: [
      { id: 'w1', type: 'white', x: -0.4, y: 0 },
      { id: 'w2', type: 'white', x: -0.2, y: 0 },
      { id: 'w3', type: 'white', x: 0, y: -0.3 },
      { id: 'w4', type: 'white', x: 0.2, y: -0.3 },
      { id: 'w5', type: 'white', x: -0.4, y: -0.3 },
      { id: 'w6', type: 'white', x: -0.2, y: -0.3 },
      { id: 'w7', type: 'white', x: 0.4, y: 0.2 },
      { id: 'b1', type: 'black', x: -0.5, y: 0.2 },
    ],
    queenState: { status: 'covered', holderTeam: 0, holderPlayerId: 'player-1' },
  });

  const res = carromGame.applyAction(
    state,
    { type: 'shoot', playerId: 'player-1', strikerPos: 0, angle, power: 0.95 },
    fixedRng,
  );

  assert.equal(res.state.lastShot.strikerPocketed, true);
  assert.equal(res.state.currentPlayerIndex, 1);
  assert.equal(
    res.state.pieces.filter((p) => p.type === 'white').length,
    8,
    'One pocketed white coin should be returned to board',
  );
  assert.ok(res.events.some((e) => e.type === 'foul_committed' && e.penalty === 'coin_returned'));
});

test('Classic: Queen pocketed -> pending_cover -> covered on next shot OR returned if missed', () => {
  const origin = getStrikerCoordinates(0, 2, 0);
  const coinSpot = pointAlong(origin, TOP_RIGHT_POCKET, 0.55);
  const angle = aimAt(origin, TOP_RIGHT_POCKET);

  // 1. Pocket Queen alone -> pending_cover + extra turn
  const state1 = makeCustomState({
    pieces: [
      { id: 'queen', type: 'queen', x: coinSpot.x, y: coinSpot.y },
      { id: 'w1', type: 'white', x: -0.4, y: 0 },
      { id: 'w2', type: 'white', x: -0.6, y: 0 },
      { id: 'b1', type: 'black', x: 0.4, y: 0.2 },
    ],
  });

  const afterQueen = carromGame.applyAction(
    state1,
    { type: 'shoot', playerId: 'player-1', strikerPos: 0, angle, power: 0.65 },
    fixedRng,
  );
  assert.equal(afterQueen.state.queenState.status, 'pending_cover');
  assert.equal(afterQueen.state.currentPlayerIndex, 0);

  // 2a. Miss on next shot -> Queen returns to board & turn passes
  const afterMiss = carromGame.applyAction(
    afterQueen.state,
    { type: 'shoot', playerId: 'player-1', strikerPos: 0, angle: -Math.PI / 2, power: 0.3 },
    fixedRng,
  );
  assert.equal(afterMiss.state.queenState.status, 'on_board');
  assert.equal(
    afterMiss.state.pieces.some((p) => p.id === 'queen'),
    true,
  );
  assert.equal(afterMiss.state.currentPlayerIndex, 1);
  assert.ok(afterMiss.events.some((e) => e.type === 'queen_returned' && e.reason === 'uncovered'));

  // 2b. Cover Queen on next shot by pocketing own white coin
  const readyToCover = {
    ...afterQueen.state,
    pieces: [
      { id: 'w1', type: 'white', x: coinSpot.x, y: coinSpot.y },
      { id: 'w2', type: 'white', x: -0.6, y: 0 },
      { id: 'b1', type: 'black', x: 0.4, y: 0.2 },
    ],
  };
  const afterCover = carromGame.applyAction(
    readyToCover,
    { type: 'shoot', playerId: 'player-1', strikerPos: 0, angle, power: 0.65 },
    fixedRng,
  );
  assert.equal(afterCover.state.queenState.status, 'covered');
  assert.equal(afterCover.state.queenState.holderTeam, 0);
  assert.equal(afterCover.state.currentPlayerIndex, 0);
  assert.ok(afterCover.events.some((e) => e.type === 'queen_covered'));
});

test('Classic: clearing final coin while Queen is on board returns coin as foul; clearing after Queen covered wins', () => {
  const origin = getStrikerCoordinates(0, 2, 0);
  const coinSpot = pointAlong(origin, TOP_RIGHT_POCKET, 0.55);
  const angle = aimAt(origin, TOP_RIGHT_POCKET);

  // Queen still on board -> cannot win by clearing last white coin
  const blockedWinState = makeCustomState({
    pieces: [
      { id: 'w1', type: 'white', x: coinSpot.x, y: coinSpot.y },
      { id: 'queen', type: 'queen', x: -0.5, y: 0 },
      { id: 'b1', type: 'black', x: -0.3, y: 0 },
    ],
  });
  const blockedRes = carromGame.applyAction(
    blockedWinState,
    { type: 'shoot', playerId: 'player-1', strikerPos: 0, angle, power: 0.65 },
    fixedRng,
  );
  assert.equal(carromGame.isFinished(blockedRes.state), false);
  assert.equal(blockedRes.state.pieces.filter((p) => p.type === 'white').length, 1);
  assert.equal(blockedRes.state.currentPlayerIndex, 1);

  // Queen already covered -> clearing last white coin wins (4P 2v2 team test)
  const winState = makeCustomState({
    players: makePlayers(4),
    pieces: [
      { id: 'w1', type: 'white', x: coinSpot.x, y: coinSpot.y },
      { id: 'b1', type: 'black', x: -0.4, y: 0 },
    ],
    queenState: { status: 'covered', holderTeam: 0, holderPlayerId: 'player-1' },
  });
  const winRes = carromGame.applyAction(
    winState,
    { type: 'shoot', playerId: 'player-1', strikerPos: 0, angle, power: 0.65 },
    fixedRng,
  );
  assert.equal(carromGame.isFinished(winRes.state), true);
  assert.equal(winRes.state.winnerTeam, 0);
  const result = carromGame.getResult(winRes.state);
  assert.ok(result);
  assert.equal(result.winnerTeam, 0);
  assert.equal(result.standings.filter((s) => s.placement === 1).length, 2, 'Both teammates place 1st in 2v2');
});

test('Freestyle: scores White (+10), Black (+20), covered Queen (+50), foul (-10), and wins at targetScore', () => {
  const origin = getStrikerCoordinates(0, 2, 0);
  const coinSpot = pointAlong(origin, TOP_RIGHT_POCKET, 0.55);
  const angle = aimAt(origin, TOP_RIGHT_POCKET);

  // Pocket a black coin (+20)
  const state1 = makeCustomState({
    ruleset: 'freestyle',
    targetScore: 100,
    pieces: [
      { id: 'b1', type: 'black', x: coinSpot.x, y: coinSpot.y },
      { id: 'w1', type: 'white', x: -0.4, y: 0 },
      { id: 'queen', type: 'queen', x: -0.6, y: 0 },
    ],
  });
  const res1 = carromGame.applyAction(
    state1,
    { type: 'shoot', playerId: 'player-1', strikerPos: 0, angle, power: 0.65 },
    fixedRng,
  );
  assert.equal(res1.state.teamScores[0], CARROM_BLACK_POINTS);
  assert.equal(res1.state.currentPlayerIndex, 0);

  // Striker foul deducts 10 points (20 -> 10)
  const resFoul = carromGame.applyAction(
    res1.state,
    { type: 'shoot', playerId: 'player-1', strikerPos: 0, angle, power: 0.95 },
    fixedRng,
  );
  assert.equal(resFoul.state.teamScores[0], CARROM_BLACK_POINTS - CARROM_FOUL_POINTS);
  assert.equal(resFoul.state.currentPlayerIndex, 1);

  // Covering Queen + White coin scores +60 and hits targetScore (50 + 60 >= 100)
  const nearWin = makeCustomState({
    ruleset: 'freestyle',
    targetScore: 100,
    teamScores: [50, 20],
    queenState: { status: 'pending_cover', holderTeam: 0, holderPlayerId: 'player-1' },
    pieces: [
      { id: 'w1', type: 'white', x: coinSpot.x, y: coinSpot.y },
      { id: 'b2', type: 'black', x: -0.5, y: 0 },
    ],
  });
  const resWin = carromGame.applyAction(
    nearWin,
    { type: 'shoot', playerId: 'player-1', strikerPos: 0, angle, power: 0.65 },
    fixedRng,
  );
  assert.equal(resWin.state.teamScores[0], 50 + CARROM_WHITE_POINTS + CARROM_QUEEN_POINTS);
  assert.equal(carromGame.isFinished(resWin.state), true);
  assert.equal(resWin.state.winnerTeam, 0);
  assert.ok(resWin.events.some((e) => e.type === 'game_won' && e.reason === 'target_score'));
});

test('getPublicView and getCarromSpectatorView include lastShot replay payload and viewer metadata', () => {
  const initial = carromGame.createInitialState({ players: makePlayers(2), ruleset: 'classic' });
  const afterShot = carromGame.applyAction(
    initial,
    { type: 'shoot', playerId: 'player-1', strikerPos: 0, angle: -Math.PI / 2, power: 0.85 },
    fixedRng,
  ).state;

  const p1View = carromGame.getPublicView(afterShot, 'player-1');
  assert.equal(p1View.gameId, 'carrom');
  assert.equal(p1View.viewerSeat, 0);
  assert.equal(p1View.players[0].assignedColor, 'white');
  assert.equal(p1View.players[1].assignedColor, 'black');
  assert.ok(p1View.lastShot);
  assert.equal(p1View.lastShot.piecesBeforeShot.length, 19);

  const specView = getCarromSpectatorView(afterShot);
  assert.equal(specView.viewerId, null);
  assert.equal(specView.viewerSeat, null);
});
