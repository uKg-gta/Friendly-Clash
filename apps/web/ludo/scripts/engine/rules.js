import { SAFE_TRACK_INDICES, getTrackIndex } from '../config/board.js';

export function computeLegalMoves(state, playerIndex, roll) {
  const legal = [];
  const playerTokens = state.tokens[playerIndex];
  for (let tokenIndex = 0; tokenIndex < 4; tokenIndex += 1) {
    const steps = playerTokens[tokenIndex].steps;
    if (steps === -1) {
      if (roll === 6) legal.push(tokenIndex);
    } else if (steps >= 0 && steps < 56 && steps + roll <= 56) {
      legal.push(tokenIndex);
    }
  }
  return legal;
}

export function resolveRoll(state, playerIndex, roll) {
  const consecutiveSixes = roll === 6 ? state.consecutiveSixes + 1 : 0;
  if (consecutiveSixes >= 3) {
    return { consecutiveSixes, forfeited: true, legalTokenIndices: [], noLegalMove: false, grantsExtraTurn: false };
  }
  const legalTokenIndices = computeLegalMoves(state, playerIndex, roll);
  const noLegalMove = legalTokenIndices.length === 0;
  return {
    consecutiveSixes,
    forfeited: false,
    legalTokenIndices,
    noLegalMove,
    grantsExtraTurn: noLegalMove && roll === 6
  };
}

export function planMove(state, playerIndex, tokenIndex, roll, activePlayerIndices = state.activePlayerIndices) {
  const fromSteps = state.tokens[playerIndex][tokenIndex].steps;
  const toSteps = fromSteps === -1 ? 0 : fromSteps + roll;
  const reachedHome = toSteps === 56;
  const destinationTrackIndex = getTrackIndex(playerIndex, toSteps);
  const capturedTokens = [];

  if (!reachedHome && destinationTrackIndex !== -1 && !SAFE_TRACK_INDICES.has(destinationTrackIndex)) {
    activePlayerIndices.forEach((otherPlayerIndex) => {
      if (otherPlayerIndex === playerIndex) return;
      state.tokens[otherPlayerIndex].forEach((token, otherTokenIndex) => {
        if (getTrackIndex(otherPlayerIndex, token.steps) === destinationTrackIndex) {
          capturedTokens.push({ pIdx: otherPlayerIndex, tokenIdx: otherTokenIndex });
        }
      });
    });
  }

  const wouldWin = state.tokens[playerIndex].every((token, index) =>
    (index === tokenIndex ? toSteps : token.steps) === 56
  );

  return {
    playerIndex, tokenIndex, fromSteps, toSteps,
    enteredFromYard: fromSteps === -1,
    reachedHome, destinationTrackIndex, capturedTokens,
    didCapture: capturedTokens.length > 0,
    wouldWin
  };
}

export function resolveMoveTurn(roll, didCapture) {
  return {
    extraTurn: roll === 6 || didCapture,
    reason: didCapture ? 'capture bonus' : roll === 6 ? 'rolled a 6' : null
  };
}

export function getNextTurnCursor(activePlayerIndices, turnCursor) {
  if (!Array.isArray(activePlayerIndices) || activePlayerIndices.length === 0) return 0;
  return (turnCursor + 1) % activePlayerIndices.length;
}
