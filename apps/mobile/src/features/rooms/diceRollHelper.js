/**
 * Pure helpers for tracking and displaying server-authoritative dice rolls
 * across both 2D and 3D Ludo boards, including no-legal-move and three-sixes rolls
 * where `game.diceValue` is immediately cleared to `null`.
 */

/**
 * @typedef {{
 *   sequence: number;
 *   playerId: string;
 *   value: number;
 *   noLegalMove: boolean;
 *   threeSixes: boolean;
 * }} DiceRollRecord
 */

/**
 * Extracts the latest `dice_rolled` event from a server `game_events` batch.
 * @param {readonly { type: string; playerId?: string; value?: number; reason?: string }[]} events
 * @param {number} nextSequence
 * @returns {DiceRollRecord | null}
 */
export function extractDiceRollFromEvents(events, nextSequence) {
  if (!Array.isArray(events) || events.length === 0) return null;
  let diceEvent = null;
  for (let i = events.length - 1; i >= 0; i -= 1) {
    const candidate = events[i];
    if (
      candidate &&
      candidate.type === 'dice_rolled' &&
      typeof candidate.playerId === 'string' &&
      candidate.playerId.length > 0 &&
      typeof candidate.value === 'number' &&
      Number.isInteger(candidate.value) &&
      candidate.value >= 1 &&
      candidate.value <= 6
    ) {
      diceEvent = candidate;
      break;
    }
  }
  if (!diceEvent) return null;

  const noLegalMove = events.some(
    (event) => event && event.type === 'no_legal_move' && event.playerId === diceEvent.playerId,
  );
  const threeSixes = events.some(
    (event) =>
      event &&
      event.type === 'turn_forfeited' &&
      event.playerId === diceEvent.playerId &&
      event.reason === 'three_sixes',
  );

  return {
    sequence: nextSequence,
    playerId: diceEvent.playerId,
    value: diceEvent.value,
    noLegalMove,
    threeSixes,
  };
}

/**
 * Resolves the dice face value to display on a specific player's HUD dock.
 * Shows the rolled number during the brief post-roll reveal even when the turn
 * has already advanced due to no legal moves or three consecutive sixes.
 * @param {{
 *   playerId: string;
 *   currentPlayerId: string;
 *   phase: string;
 *   diceValue: number | null;
 *   lastDiceRoll: DiceRollRecord | null;
 *   rollRevealActive: boolean;
 * }} params
 * @returns {number | null}
 */
export function getDockDieValue({ playerId, currentPlayerId, phase, diceValue, lastDiceRoll, rollRevealActive }) {
  if (phase === 'finished') return null;
  if (rollRevealActive && lastDiceRoll && lastDiceRoll.playerId === playerId) {
    return lastDiceRoll.value;
  }
  if (playerId === currentPlayerId && diceValue !== null) {
    return diceValue;
  }
  return null;
}

/**
 * Resolves the central board die's displayed face value and rolling player ID.
 * Falls back to `game.diceValue` on reconnect/sync when no live event has arrived yet.
 * @param {{
 *   diceValue: number | null;
 *   currentPlayerId: string;
 *   lastDiceRoll: DiceRollRecord | null;
 * }} params
 * @returns {{ value: number | null; playerId: string; sequence: number }}
 */
export function getCentralDieDisplay({ diceValue, currentPlayerId, lastDiceRoll }) {
  if (lastDiceRoll) {
    return {
      value: lastDiceRoll.value,
      playerId: lastDiceRoll.playerId,
      sequence: lastDiceRoll.sequence,
    };
  }
  return {
    value: diceValue,
    playerId: currentPlayerId,
    sequence: 0,
  };
}

/**
 * Builds the HUD status callout text, preserving visibility for no-legal-move
 * and three-sixes rolls during the reveal window.
 * @param {{
 *   phase: string;
 *   currentPlayerId: string;
 *   currentPlayerName: string | null;
 *   currentUserId: string;
 *   diceValue: number | null;
 *   lastDiceRoll: DiceRollRecord | null;
 *   lastRollerName: string | null;
 *   rollRevealActive: boolean;
 *   rollPending: boolean;
 * }} params
 * @returns {string}
 */
export function formatDiceStatusBanner({
  phase,
  currentPlayerId,
  currentPlayerName,
  currentUserId,
  diceValue,
  lastDiceRoll,
  lastRollerName,
  rollRevealActive,
  rollPending,
}) {
  if (phase === 'finished') return 'Match complete';
  if (rollRevealActive && lastDiceRoll && (lastDiceRoll.noLegalMove || lastDiceRoll.threeSixes)) {
    const rollerLabel = lastDiceRoll.playerId === currentUserId ? 'You' : (lastRollerName ?? 'Player');
    if (lastDiceRoll.threeSixes) {
      return `${rollerLabel} rolled 6 (3rd six) — turn passed.`;
    }
    return `${rollerLabel} rolled ${lastDiceRoll.value} — no legal move.`;
  }
  if (phase === 'awaiting_move' && currentPlayerName) {
    const actor = currentPlayerId === currentUserId ? 'You' : currentPlayerName;
    return `${actor} rolled ${diceValue ?? ''} — tap a glowing pawn to hop.`;
  }
  if (rollPending && currentPlayerId === currentUserId) {
    return 'Rolling the dice…';
  }
  if (currentPlayerName) {
    return `${currentPlayerId === currentUserId ? 'Your' : `${currentPlayerName}'s`} turn — roll the dice.`;
  }
  return 'Waiting for players';
}
