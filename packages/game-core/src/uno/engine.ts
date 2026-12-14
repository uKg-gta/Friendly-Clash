import type { GameModule, GameTransition, RandomSource } from '../types.js';
import {
  UNO_INITIAL_HAND_SIZE,
  createStandardUnoDeck,
  getCardPointValue,
  isNumberCard,
  shuffleCards,
} from './deck.js';
import {
  UNO_COLORS,
  UnoRuleError,
  type UnoAction,
  type UnoCard,
  type UnoColor,
  type UnoDirection,
  type UnoEvent,
  type UnoOptions,
  type UnoPendingDraw,
  type UnoPlayer,
  type UnoPlayerStats,
  type UnoPublicView,
  type UnoResult,
  type UnoStanding,
  type UnoState,
} from './types.js';

const MIN_PLAYERS = 2;
const MAX_PLAYERS = 10;

function isValidColor(color: unknown): color is UnoColor {
  return typeof color === 'string' && (UNO_COLORS as readonly string[]).includes(color);
}

function copyStats(stats: UnoPlayerStats): UnoPlayerStats {
  return {
    cardsPlayed: stats.cardsPlayed,
    cardsDrawn: stats.cardsDrawn,
    skipsInflicted: stats.skipsInflicted,
    drawPenaltiesInflicted: stats.drawPenaltiesInflicted,
    unoCalls: stats.unoCalls,
  };
}

function emptyStats(): UnoPlayerStats {
  return {
    cardsPlayed: 0,
    cardsDrawn: 0,
    skipsInflicted: 0,
    drawPenaltiesInflicted: 0,
    unoCalls: 0,
  };
}

function getCurrentPlayer(state: UnoState): UnoPlayer {
  const player = state.players[state.currentPlayerIndex];
  if (!player) {
    throw new UnoRuleError('INVALID_PLAYERS', 'Current player index is out of bounds.');
  }
  return player;
}

function getTopDiscard(state: UnoState): UnoCard {
  const top = state.discardPile[state.discardPile.length - 1];
  if (!top) {
    throw new UnoRuleError('INVALID_ACTION', 'Discard pile cannot be empty.');
  }
  return top;
}

function advanceIndex(currentIndex: number, step: number, direction: UnoDirection, playerCount: number): number {
  const raw = (((currentIndex + step * direction) % playerCount) + playerCount) % playerCount;
  return raw === 0 ? 0 : raw;
}

export function isCardPlayable(card: UnoCard, state: UnoState): boolean {
  if (state.phase === 'finished') {
    return false;
  }

  if (state.phase === 'awaiting_drawn_decision') {
    if (card.id !== state.drawnCardId) {
      return false;
    }
  }

  if (state.pendingDraw !== null) {
    return card.value === state.pendingDraw.tier;
  }

  if (card.color === 'wild') {
    return true;
  }

  const topDiscard = getTopDiscard(state);
  return card.color === state.activeColor || card.value === topDiscard.value;
}

function drawFromPile(
  drawPile: readonly UnoCard[],
  discardPile: readonly UnoCard[],
  count: number,
  rng: RandomSource,
): {
  drawn: UnoCard[];
  drawPile: UnoCard[];
  discardPile: UnoCard[];
  reshuffledCount: number | null;
} {
  let nextDraw = [...drawPile];
  let nextDiscard = [...discardPile];
  const drawn: UnoCard[] = [];
  let reshuffledCount: number | null = null;

  for (let i = 0; i < count; i += 1) {
    if (nextDraw.length === 0) {
      if (nextDiscard.length <= 1) {
        break;
      }
      const top = nextDiscard[nextDiscard.length - 1]!;
      const recycled = nextDiscard.slice(0, -1);
      nextDraw = shuffleCards(recycled, rng);
      nextDiscard = [top];
      reshuffledCount = (reshuffledCount ?? 0) + nextDraw.length;
    }

    const card = nextDraw.shift();
    if (!card) {
      break;
    }
    drawn.push(card);
  }

  return { drawn, drawPile: nextDraw, discardPile: nextDiscard, reshuffledCount };
}

function getPlayableCardIds(state: UnoState, playerIndex: number): string[] {
  const hand = state.hands[playerIndex] ?? [];
  return hand.filter((card) => isCardPlayable(card, state)).map((card) => card.id);
}

function buildPublicView(state: UnoState, viewerPlayerId: string | null): UnoPublicView {
  const viewerIndex =
    viewerPlayerId === null ? -1 : state.players.findIndex((player) => player.id === viewerPlayerId);
  const currentPlayer = getCurrentPlayer(state);
  const isViewerActive = viewerPlayerId !== null && viewerPlayerId === currentPlayer.id && state.phase !== 'finished';

  const legalCardIds = isViewerActive ? getPlayableCardIds(state, viewerIndex) : [];
  const canDraw = isViewerActive && state.phase === 'awaiting_play';
  const canPass = isViewerActive && state.phase === 'awaiting_drawn_decision';

  return {
    gameId: 'uno',
    viewerPlayerId,
    players: state.players.map((player, index) => {
      const hand = state.hands[index] ?? [];
      const stats = state.stats[index] ?? emptyStats();
      return {
        id: player.id,
        cardCount: hand.length,
        hasUno: hand.length === 1,
        stats: copyStats(stats),
      };
    }),
    viewerHand: viewerIndex >= 0 ? [...(state.hands[viewerIndex] ?? [])] : [],
    legalCardIds,
    canDraw,
    canPass,
    drawnCardId: isViewerActive ? state.drawnCardId : null,
    topDiscard: getTopDiscard(state),
    discardCount: state.discardPile.length,
    drawPileCount: state.drawPile.length,
    activeColor: state.activeColor,
    direction: state.direction,
    currentPlayerId: currentPlayer.id,
    phase: state.phase,
    pendingDraw: state.pendingDraw ? { ...state.pendingDraw } : null,
    winnerId: state.winnerId,
  };
}

/** Spectator view that never exposes any player's private hand or legal move prompts. */
export function getUnoSpectatorView(state: UnoState): UnoPublicView {
  return buildPublicView(state, null);
}

export const unoGame: GameModule<UnoOptions, UnoState, UnoAction, UnoPublicView, UnoResult, UnoEvent> = {
  id: 'uno',
  minPlayers: MIN_PLAYERS,
  maxPlayers: MAX_PLAYERS,

  createInitialState(options: UnoOptions): UnoState {
    const players = options.players;
    if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) {
      throw new UnoRuleError('INVALID_PLAYERS', `UNO requires between ${MIN_PLAYERS} and ${MAX_PLAYERS} players.`);
    }

    const seenIds = new Set<string>();
    for (const player of players) {
      if (!player.id || !player.id.trim()) {
        throw new UnoRuleError('INVALID_PLAYERS', 'Player ID must be a non-empty string.');
      }
      if (seenIds.has(player.id)) {
        throw new UnoRuleError('INVALID_PLAYERS', `Duplicate player ID: ${player.id}`);
      }
      seenIds.add(player.id);
    }

    if (typeof options.rng !== 'function') {
      throw new UnoRuleError('INVALID_RANDOM_SOURCE', 'An injected rng function is required to deal UNO.');
    }
    const rng: RandomSource = options.rng;
    const deck = shuffleCards(createStandardUnoDeck(), rng);

    const hands: UnoCard[][] = players.map(() => []);
    for (let round = 0; round < UNO_INITIAL_HAND_SIZE; round += 1) {
      for (let p = 0; p < players.length; p += 1) {
        const card = deck.shift();
        if (!card) {
          throw new UnoRuleError('INVALID_ACTION', 'Deck exhausted during initial deal.');
        }
        hands[p]!.push(card);
      }
    }

    // Flip until a colored number card starts the discard pile so turn 0 has an unambiguous color & state.
    let starter: UnoCard | undefined;
    for (let attempts = 0; attempts < deck.length; attempts += 1) {
      const candidate = deck.shift();
      if (!candidate) {
        break;
      }
      if (isNumberCard(candidate)) {
        starter = candidate;
        break;
      }
      deck.push(candidate);
    }

    if (!starter || starter.color === 'wild') {
      throw new UnoRuleError('INVALID_ACTION', 'Unable to find a valid starting discard card.');
    }

    return {
      players: players.map((player) => ({ id: player.id })),
      hands,
      drawPile: deck,
      discardPile: [starter],
      activeColor: starter.color,
      direction: 1,
      currentPlayerIndex: 0,
      phase: 'awaiting_play',
      pendingDraw: null,
      drawnCardId: null,
      stats: players.map(() => emptyStats()),
      winnerId: null,
    };
  },

  getLegalActions(state: UnoState, playerId: string): readonly UnoAction[] {
    if (state.phase === 'finished') {
      return [];
    }

    const currentPlayer = getCurrentPlayer(state);
    if (currentPlayer.id !== playerId) {
      return [];
    }

    const actions: UnoAction[] = [];
    const hand = state.hands[state.currentPlayerIndex] ?? [];

    for (const card of hand) {
      if (!isCardPlayable(card, state)) {
        continue;
      }
      if (card.color === 'wild') {
        for (const chosenColor of UNO_COLORS) {
          actions.push({ type: 'play_card', playerId, cardId: card.id, chosenColor });
        }
      } else {
        actions.push({ type: 'play_card', playerId, cardId: card.id });
      }
    }

    if (state.phase === 'awaiting_play') {
      actions.push({ type: 'draw_card', playerId });
    } else if (state.phase === 'awaiting_drawn_decision') {
      actions.push({ type: 'pass_turn', playerId });
    }

    return actions;
  },

  applyAction(state: UnoState, action: UnoAction, rng: RandomSource): GameTransition<UnoState, UnoEvent> {
    if (state.phase === 'finished') {
      throw new UnoRuleError('GAME_FINISHED', 'Cannot apply actions to a finished UNO game.');
    }

    const playerIndex = state.players.findIndex((player) => player.id === action.playerId);
    if (playerIndex === -1) {
      throw new UnoRuleError('UNKNOWN_PLAYER', `Unknown player: ${action.playerId}`);
    }

    if (playerIndex !== state.currentPlayerIndex) {
      throw new UnoRuleError('NOT_YOUR_TURN', `It is not ${action.playerId}'s turn.`);
    }

    const events: UnoEvent[] = [];
    const nextStats = state.stats.map(copyStats);
    const activeStats = nextStats[playerIndex]!;

    if (action.type === 'pass_turn') {
      if (state.phase !== 'awaiting_drawn_decision') {
        throw new UnoRuleError('INVALID_ACTION', 'Can only pass after drawing a playable card.');
      }

      const nextPlayerIndex = advanceIndex(state.currentPlayerIndex, 1, state.direction, state.players.length);
      const nextPlayer = state.players[nextPlayerIndex]!;
      events.push({ type: 'turn_passed', playerId: action.playerId });
      events.push({ type: 'turn_changed', fromPlayerId: action.playerId, toPlayerId: nextPlayer.id });

      return {
        state: {
          ...state,
          currentPlayerIndex: nextPlayerIndex,
          phase: 'awaiting_play',
          drawnCardId: null,
          stats: nextStats,
        },
        events,
      };
    }

    if (action.type === 'draw_card') {
      if (state.phase !== 'awaiting_play') {
        throw new UnoRuleError('INVALID_ACTION', 'Cannot draw again after already drawing this turn.');
      }

      const isPenalty = state.pendingDraw !== null;
      const drawCount = isPenalty ? state.pendingDraw.count : 1;
      const drawResult = drawFromPile(state.drawPile, state.discardPile, drawCount, rng);

      if (drawResult.reshuffledCount !== null) {
        events.push({ type: 'deck_reshuffled', cardCount: drawResult.reshuffledCount });
      }

      const nextHands = state.hands.map((hand, idx) =>
        idx === playerIndex ? [...hand, ...drawResult.drawn] : [...hand],
      );

      nextStats[playerIndex] = {
        ...activeStats,
        cardsDrawn: activeStats.cardsDrawn + drawResult.drawn.length,
      };

      events.push({
        type: 'cards_drawn',
        playerId: action.playerId,
        count: drawResult.drawn.length,
        reason: isPenalty ? 'penalty' : 'voluntary',
      });

      if (isPenalty) {
        const nextPlayerIndex = advanceIndex(state.currentPlayerIndex, 1, state.direction, state.players.length);
        const nextPlayer = state.players[nextPlayerIndex]!;
        events.push({ type: 'turn_changed', fromPlayerId: action.playerId, toPlayerId: nextPlayer.id });

        return {
          state: {
            ...state,
            hands: nextHands,
            drawPile: drawResult.drawPile,
            discardPile: drawResult.discardPile,
            pendingDraw: null,
            drawnCardId: null,
            phase: 'awaiting_play',
            currentPlayerIndex: nextPlayerIndex,
            stats: nextStats,
          },
          events,
        };
      }

      // Voluntary single draw: if the drawn card is immediately playable, let the player play or pass.
      const drawnCard = drawResult.drawn[0];
      const interimState: UnoState = {
        ...state,
        hands: nextHands,
        drawPile: drawResult.drawPile,
        discardPile: drawResult.discardPile,
        pendingDraw: null,
        drawnCardId: null,
        phase: 'awaiting_play',
        stats: nextStats,
      };

      if (drawnCard && isCardPlayable(drawnCard, interimState)) {
        return {
          state: {
            ...interimState,
            phase: 'awaiting_drawn_decision',
            drawnCardId: drawnCard.id,
          },
          events,
        };
      }

      const nextPlayerIndex = advanceIndex(state.currentPlayerIndex, 1, state.direction, state.players.length);
      const nextPlayer = state.players[nextPlayerIndex]!;
      events.push({ type: 'turn_changed', fromPlayerId: action.playerId, toPlayerId: nextPlayer.id });

      return {
        state: {
          ...interimState,
          currentPlayerIndex: nextPlayerIndex,
        },
        events,
      };
    }

    if (action.type === 'play_card') {
      const hand = state.hands[playerIndex] ?? [];
      const cardIndex = hand.findIndex((card) => card.id === action.cardId);
      if (cardIndex === -1) {
        throw new UnoRuleError('INVALID_ACTION', `Card ${action.cardId} is not in ${action.playerId}'s hand.`);
      }

      const card = hand[cardIndex]!;
      if (!isCardPlayable(card, state)) {
        throw new UnoRuleError('INVALID_ACTION', `Card ${card.id} cannot be played right now.`);
      }

      let nextColor: UnoColor;
      if (card.color === 'wild') {
        if (!isValidColor(action.chosenColor)) {
          throw new UnoRuleError('INVALID_COLOR', 'Playing a wild card requires a valid chosenColor.');
        }
        nextColor = action.chosenColor;
      } else {
        if (action.chosenColor !== undefined) {
          throw new UnoRuleError('INVALID_COLOR', 'Non-wild cards must not specify chosenColor.');
        }
        nextColor = card.color;
      }

      const remainingHand = [...hand.slice(0, cardIndex), ...hand.slice(cardIndex + 1)];
      const nextHands = state.hands.map((existing, idx) => (idx === playerIndex ? remainingHand : [...existing]));
      const nextDiscardPile = [...state.discardPile, card];

      const cardsPlayed = activeStats.cardsPlayed + 1;
      let skipsInflicted = activeStats.skipsInflicted;
      let drawPenaltiesInflicted = activeStats.drawPenaltiesInflicted;
      let unoCalls = activeStats.unoCalls;

      events.push(
        card.color === 'wild'
          ? { type: 'card_played', playerId: action.playerId, card, chosenColor: nextColor }
          : { type: 'card_played', playerId: action.playerId, card },
      );

      if (remainingHand.length === 1) {
        unoCalls += 1;
        events.push({ type: 'uno_shouted', playerId: action.playerId });
      }

      if (remainingHand.length === 0) {
        nextStats[playerIndex] = {
          ...activeStats,
          cardsPlayed,
          skipsInflicted,
          drawPenaltiesInflicted,
          unoCalls,
        };
        events.push({ type: 'game_won', playerId: action.playerId });
        return {
          state: {
            ...state,
            hands: nextHands,
            discardPile: nextDiscardPile,
            activeColor: nextColor,
            phase: 'finished',
            pendingDraw: null,
            drawnCardId: null,
            stats: nextStats,
            winnerId: action.playerId,
          },
          events,
        };
      }

      let nextDirection: UnoDirection = state.direction;
      let nextPendingDraw: UnoPendingDraw | null = null;
      let step = 1;

      if (card.value === 'skip') {
        const skippedIndex = advanceIndex(state.currentPlayerIndex, 1, nextDirection, state.players.length);
        const skippedPlayer = state.players[skippedIndex]!;
        skipsInflicted += 1;
        events.push({ type: 'player_skipped', skippedPlayerId: skippedPlayer.id, byPlayerId: action.playerId });
        step = 2;
      } else if (card.value === 'reverse') {
        nextDirection = state.direction === 1 ? -1 : 1;
        const actedAsSkip = state.players.length === 2;
        events.push({ type: 'direction_reversed', direction: nextDirection, actedAsSkip });
        if (actedAsSkip) {
          const skippedIndex = advanceIndex(state.currentPlayerIndex, 1, nextDirection, state.players.length);
          const skippedPlayer = state.players[skippedIndex]!;
          skipsInflicted += 1;
          events.push({ type: 'player_skipped', skippedPlayerId: skippedPlayer.id, byPlayerId: action.playerId });
          step = 2;
        }
      } else if (card.value === 'draw_two') {
        const priorCount = state.pendingDraw?.tier === 'draw_two' ? state.pendingDraw.count : 0;
        nextPendingDraw = { count: priorCount + 2, tier: 'draw_two' };
        drawPenaltiesInflicted += 2;
      } else if (card.value === 'wild_draw_four') {
        const priorCount = state.pendingDraw?.tier === 'wild_draw_four' ? state.pendingDraw.count : 0;
        nextPendingDraw = { count: priorCount + 4, tier: 'wild_draw_four' };
        drawPenaltiesInflicted += 4;
      }

      nextStats[playerIndex] = {
        ...activeStats,
        cardsPlayed,
        skipsInflicted,
        drawPenaltiesInflicted,
        unoCalls,
      };

      const nextPlayerIndex = advanceIndex(state.currentPlayerIndex, step, nextDirection, state.players.length);
      const nextPlayer = state.players[nextPlayerIndex]!;
      events.push({ type: 'turn_changed', fromPlayerId: action.playerId, toPlayerId: nextPlayer.id });

      return {
        state: {
          ...state,
          hands: nextHands,
          discardPile: nextDiscardPile,
          activeColor: nextColor,
          direction: nextDirection,
          currentPlayerIndex: nextPlayerIndex,
          phase: 'awaiting_play',
          pendingDraw: nextPendingDraw,
          drawnCardId: null,
          stats: nextStats,
        },
        events,
      };
    }

    throw new UnoRuleError('INVALID_ACTION', 'Unsupported UNO action.');
  },

  getPublicView(state: UnoState, playerId: string): UnoPublicView {
    const exists = state.players.some((player) => player.id === playerId);
    if (!exists) {
      throw new UnoRuleError('UNKNOWN_PLAYER', `Unknown player: ${playerId}`);
    }
    return buildPublicView(state, playerId);
  },

  isFinished(state: UnoState): boolean {
    return state.phase === 'finished' && state.winnerId !== null;
  },

  getResult(state: UnoState): UnoResult | null {
    if (!unoGame.isFinished(state) || state.winnerId === null) {
      return null;
    }

    const standings: UnoStanding[] = state.players
      .map((player, index) => {
        const hand = state.hands[index] ?? [];
        const handPoints = hand.reduce((sum, card) => sum + getCardPointValue(card), 0);
        return {
          playerId: player.id,
          cardsRemaining: hand.length,
          handPoints,
        };
      })
      .sort((a, b) => {
        if (a.playerId === state.winnerId) return -1;
        if (b.playerId === state.winnerId) return 1;
        if (a.cardsRemaining !== b.cardsRemaining) return a.cardsRemaining - b.cardsRemaining;
        return a.handPoints - b.handPoints;
      });

    return {
      winnerId: state.winnerId,
      standings,
      stats: state.players.map((player, index) => ({
        playerId: player.id,
        ...copyStats(state.stats[index] ?? emptyStats()),
      })),
    };
  },
};
