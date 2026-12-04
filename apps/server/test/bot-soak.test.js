import assert from 'node:assert/strict';
import test from 'node:test';
import { LudoMatchController } from '../dist/rooms/match-controller.js';

function seededRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    return state / 0x1_0000_0000;
  };
}

function runBotMatch(seed) {
  const random = seededRandom(seed);
  const controller = new LudoMatchController(random);
  const players = ['bot-a', 'bot-b', 'bot-c', 'bot-d'];

  for (const userId of players) {
    controller.addPlayer({ userId, username: userId, displayName: userId });
    controller.setReady(userId, true);
  }
  controller.start(players[0]);

  let actions = 0;
  const actionLimit = 20_000;
  while (!controller.isFinished() && actions < actionLimit) {
    const activePlayer = controller.getCurrentPlayerId();
    assert.ok(activePlayer, 'a live match must have an active player');

    if (controller.getGamePhase() === 'awaiting_roll') {
      controller.applyAction(activePlayer, { type: 'roll' });
    } else if (controller.getGamePhase() === 'awaiting_move') {
      const legalMoves = controller.getGameView(activePlayer)?.legalTokenIndices ?? [];
      assert.ok(legalMoves.length > 0, 'awaiting_move must expose at least one legal token to its player');

      // Every bot sees its own public view. Non-active players must never receive
      // the active player's legal action list.
      for (const otherPlayer of players.filter((id) => id !== activePlayer)) {
        assert.deepEqual(controller.getGameView(otherPlayer)?.legalTokenIndices, []);
      }

      const tokenIndex = legalMoves[Math.floor(random() * legalMoves.length)];
      controller.applyAction(activePlayer, { type: 'move_token', tokenIndex });
    } else {
      assert.fail(`Unexpected game phase: ${controller.getGamePhase()}`);
    }
    actions += 1;
  }

  assert.equal(controller.isFinished(), true, `bot match ${seed} did not finish within ${actionLimit} actions`);
  assert.ok(actions > 0);
  return actions;
}

test('four simulated bots complete a deterministic multi-match soak without view leaks', () => {
  const completedActionCounts = [];
  for (let seed = 1; seed <= 8; seed += 1) {
    completedActionCounts.push(runBotMatch(seed));
  }
  assert.equal(completedActionCounts.length, 8);
  assert.ok(completedActionCounts.every((count) => count > 0 && count < 20_000));
});
