import type { GameModule, GameTransition, RandomSource } from '../types.js';
import { buildShuffledConversationDeck, isConversationIntensityFilter, isConversationPackId } from './deck.js';
import type {
  ConversationCardsAction,
  ConversationCardsErrorCode,
  ConversationCardsEvent,
  ConversationCardsOptions,
  ConversationCardsPublicView,
  ConversationCardsResult,
  ConversationCardsRuleset,
  ConversationCardsState,
  ConversationIntensityFilter,
  ConversationPackId,
} from './types.js';

export const CONVERSATION_CARDS_MIN_PLAYERS = 2;
export const CONVERSATION_CARDS_MAX_PLAYERS = 10;
export const DEFAULT_CONVERSATION_PACK: ConversationPackId = 'deep_talks';
export const DEFAULT_CONVERSATION_INTENSITY: ConversationIntensityFilter = 'all';
export const DEFAULT_CONVERSATION_RULESET: ConversationCardsRuleset = 'group_discussion';

export class ConversationCardsRuleError extends Error {
  readonly code: ConversationCardsErrorCode;

  constructor(code: ConversationCardsErrorCode, message: string) {
    super(message);
    this.name = 'ConversationCardsRuleError';
    this.code = code;
  }
}

function getCurrentCard(state: ConversationCardsState) {
  if (state.phase === 'finished') return null;
  return state.deck[state.currentIndex] ?? null;
}

function createPublicView(state: ConversationCardsState, viewerId: string | null): ConversationCardsPublicView {
  const viewerSeat = viewerId ? state.players.findIndex((player) => player.id === viewerId) : -1;
  const currentCard = getCurrentCard(state);
  const totalCards = state.deck.length;
  const cardPosition = currentCard ? state.currentIndex + 1 : totalCards;
  const remainingCards = currentCard ? Math.max(0, totalCards - state.currentIndex - 1) : 0;

  const recentStart = Math.max(0, state.currentIndex - 5);
  const recentCards = state.deck.slice(recentStart, state.currentIndex);

  return {
    gameId: 'conversation_cards',
    ruleset: state.ruleset,
    packId: state.packId,
    intensity: state.intensity,
    hostId: state.hostId,
    viewerId,
    viewerSeat: viewerSeat >= 0 ? viewerSeat : null,
    players: state.players.map((player, seat) => ({
      id: player.id,
      seat,
      isHost: player.id === state.hostId,
      isCurrentSpeaker: state.ruleset === 'round_robin' && seat === state.currentSpeakerIndex,
    })),
    currentCard,
    cardPosition,
    totalCards,
    remainingCards,
    recentCards,
    cardsDiscussed: state.cardsDiscussed,
    cardsSkipped: state.cardsSkipped,
    currentSpeakerIndex: state.currentSpeakerIndex,
    turnNumber: state.turnNumber,
    phase: state.phase,
    endedBy: state.endedBy,
  };
}

export function getConversationCardsSpectatorView(state: ConversationCardsState): ConversationCardsPublicView {
  return createPublicView(state, null);
}

function canAdvanceOrSkip(state: ConversationCardsState, playerId: string): boolean {
  const seat = state.players.findIndex((player) => player.id === playerId);
  if (seat < 0) return false;
  if (state.ruleset === 'group_discussion') return true;
  return seat === state.currentSpeakerIndex || playerId === state.hostId;
}

export const conversationCardsGame: GameModule<
  ConversationCardsOptions,
  ConversationCardsState,
  ConversationCardsAction,
  ConversationCardsPublicView,
  ConversationCardsResult,
  ConversationCardsEvent
> = {
  id: 'conversation_cards',
  minPlayers: CONVERSATION_CARDS_MIN_PLAYERS,
  maxPlayers: CONVERSATION_CARDS_MAX_PLAYERS,

  createInitialState(options: ConversationCardsOptions): ConversationCardsState {
    if (
      options.players.length < CONVERSATION_CARDS_MIN_PLAYERS ||
      options.players.length > CONVERSATION_CARDS_MAX_PLAYERS
    ) {
      throw new ConversationCardsRuleError(
        'INVALID_PLAYER_COUNT',
        `Conversation Cards supports ${CONVERSATION_CARDS_MIN_PLAYERS} to ${CONVERSATION_CARDS_MAX_PLAYERS} players.`,
      );
    }

    const ids = new Set<string>();
    for (const player of options.players) {
      if (ids.has(player.id)) {
        throw new ConversationCardsRuleError('DUPLICATE_PLAYER', `Duplicate player id: ${player.id}`);
      }
      ids.add(player.id);
    }

    const packId: ConversationPackId = options.packId ?? DEFAULT_CONVERSATION_PACK;
    if (!isConversationPackId(packId)) {
      throw new ConversationCardsRuleError('INVALID_PACK', `Unknown conversation pack: ${String(packId)}`);
    }

    const intensity: ConversationIntensityFilter = options.intensity ?? DEFAULT_CONVERSATION_INTENSITY;
    if (!isConversationIntensityFilter(intensity)) {
      throw new ConversationCardsRuleError('INVALID_INTENSITY', `Unknown intensity filter: ${String(intensity)}`);
    }

    const ruleset: ConversationCardsRuleset =
      options.ruleset === 'round_robin' ? 'round_robin' : DEFAULT_CONVERSATION_RULESET;

    const hostId = options.hostId && ids.has(options.hostId) ? options.hostId : options.players[0]!.id;
    const rng: RandomSource = options.rng ?? Math.random;
    const deck = buildShuffledConversationDeck(packId, intensity, rng);
    const firstCard = deck[0] ?? null;

    return {
      ruleset,
      packId,
      intensity,
      hostId,
      players: [...options.players],
      deck,
      currentIndex: 0,
      seenCardIds: firstCard ? [firstCard.id] : [],
      skippedCardIds: [],
      cardsDiscussed: 0,
      cardsSkipped: 0,
      currentSpeakerIndex: 0,
      turnNumber: 0,
      phase: firstCard ? 'discussing' : 'finished',
      endedBy: null,
    };
  },

  getLegalActions(state: ConversationCardsState, playerId: string): readonly ConversationCardsAction[] {
    if (state.phase === 'finished') return [];
    const seat = state.players.findIndex((player) => player.id === playerId);
    if (seat < 0) return [];

    const actions: ConversationCardsAction[] = [];
    const currentCard = getCurrentCard(state);
    if (currentCard && canAdvanceOrSkip(state, playerId)) {
      actions.push({ type: 'next_card', playerId, expectedCardId: currentCard.id });
      actions.push({ type: 'skip_card', playerId, expectedCardId: currentCard.id });
    }
    if (playerId === state.hostId) {
      actions.push({ type: 'end_session', playerId });
    }
    return actions;
  },

  applyAction(
    state: ConversationCardsState,
    action: ConversationCardsAction,
    rng: RandomSource,
  ): GameTransition<ConversationCardsState, ConversationCardsEvent> {
    if (state.phase === 'finished') {
      throw new ConversationCardsRuleError('SESSION_FINISHED', 'This conversation session has already ended.');
    }

    const playerExists = state.players.some((player) => player.id === action.playerId);
    if (!playerExists) {
      throw new ConversationCardsRuleError('UNKNOWN_PLAYER', 'Only seated players can act in this session.');
    }

    if (action.type === 'end_session') {
      if (action.playerId !== state.hostId) {
        throw new ConversationCardsRuleError('NOT_ALLOWED', 'Only the host can end the conversation session.');
      }
      const nextState: ConversationCardsState = {
        ...state,
        phase: 'finished',
        endedBy: action.playerId,
        turnNumber: state.turnNumber + 1,
      };
      return {
        state: nextState,
        events: [
          {
            type: 'session_ended',
            playerId: action.playerId,
            reason: 'host_ended',
            cardsDiscussed: state.cardsDiscussed,
            cardsSkipped: state.cardsSkipped,
          },
        ],
      };
    }

    if (action.type === 'change_pack') {
      if (action.playerId !== state.hostId) {
        throw new ConversationCardsRuleError('NOT_ALLOWED', 'Only the host can switch question packs.');
      }
      if (!isConversationPackId(action.packId)) {
        throw new ConversationCardsRuleError('INVALID_PACK', `Unknown conversation pack: ${String(action.packId)}`);
      }
      const nextIntensity = action.intensity ?? state.intensity;
      if (!isConversationIntensityFilter(nextIntensity)) {
        throw new ConversationCardsRuleError('INVALID_INTENSITY', `Unknown intensity filter: ${String(nextIntensity)}`);
      }

      const nextDeck = buildShuffledConversationDeck(action.packId, nextIntensity, rng);
      const firstCard = nextDeck[0] ?? null;
      const seenSet = new Set(state.seenCardIds);
      if (firstCard) seenSet.add(firstCard.id);

      const nextState: ConversationCardsState = {
        ...state,
        packId: action.packId,
        intensity: nextIntensity,
        deck: nextDeck,
        currentIndex: 0,
        seenCardIds: [...seenSet],
        turnNumber: state.turnNumber + 1,
        phase: firstCard ? 'discussing' : 'finished',
      };

      return {
        state: nextState,
        events: [
          {
            type: 'pack_changed',
            playerId: action.playerId,
            packId: action.packId,
            intensity: nextIntensity,
            nextCardId: firstCard?.id ?? null,
          },
        ],
      };
    }

    if (!canAdvanceOrSkip(state, action.playerId)) {
      throw new ConversationCardsRuleError(
        'NOT_ALLOWED',
        'In Round Robin mode, only the active speaker or the host can move to the next card.',
      );
    }

    const currentCard = getCurrentCard(state);
    if (!currentCard) {
      throw new ConversationCardsRuleError('SESSION_FINISHED', 'No cards remain in this session.');
    }

    if (action.expectedCardId !== undefined && action.expectedCardId !== currentCard.id) {
      throw new ConversationCardsRuleError('STALE_CARD', 'Another player already moved to the next card.');
    }

    const isSkip = action.type === 'skip_card';
    const nextIndex = state.currentIndex + 1;
    const nextCard = state.deck[nextIndex] ?? null;
    const deckExhausted = nextCard === null;

    const nextCardsDiscussed = isSkip ? state.cardsDiscussed : state.cardsDiscussed + 1;
    const nextCardsSkipped = isSkip ? state.cardsSkipped + 1 : state.cardsSkipped;
    const nextSkippedIds = isSkip ? [...state.skippedCardIds, currentCard.id] : state.skippedCardIds;
    const nextSeenIds =
      nextCard && !state.seenCardIds.includes(nextCard.id) ? [...state.seenCardIds, nextCard.id] : state.seenCardIds;

    const nextSpeakerIndex =
      !deckExhausted && state.ruleset === 'round_robin' && !isSkip
        ? (state.currentSpeakerIndex + 1) % state.players.length
        : state.currentSpeakerIndex;
    const nextSpeakerId = deckExhausted ? null : (state.players[nextSpeakerIndex]?.id ?? null);

    const events: ConversationCardsEvent[] = [];
    if (isSkip) {
      events.push({
        type: 'card_skipped',
        playerId: action.playerId,
        skippedCardId: currentCard.id,
        nextCardId: nextCard?.id ?? null,
        speakerId: nextSpeakerId,
      });
    } else {
      events.push({
        type: 'card_advanced',
        playerId: action.playerId,
        previousCardId: currentCard.id,
        nextCardId: nextCard?.id ?? null,
        speakerId: nextSpeakerId,
      });
    }

    if (deckExhausted) {
      events.push({
        type: 'session_ended',
        playerId: action.playerId,
        reason: 'deck_exhausted',
        cardsDiscussed: nextCardsDiscussed,
        cardsSkipped: nextCardsSkipped,
      });
    }

    const nextState: ConversationCardsState = {
      ...state,
      currentIndex: deckExhausted ? state.deck.length : nextIndex,
      seenCardIds: nextSeenIds,
      skippedCardIds: nextSkippedIds,
      cardsDiscussed: nextCardsDiscussed,
      cardsSkipped: nextCardsSkipped,
      currentSpeakerIndex: nextSpeakerIndex,
      turnNumber: state.turnNumber + 1,
      phase: deckExhausted ? 'finished' : 'discussing',
      endedBy: deckExhausted ? action.playerId : null,
    };

    return { state: nextState, events };
  },

  getPublicView(state: ConversationCardsState, playerId: string): ConversationCardsPublicView {
    return createPublicView(state, playerId);
  },

  isFinished(state: ConversationCardsState): boolean {
    return state.phase === 'finished';
  },

  getResult(state: ConversationCardsState): ConversationCardsResult | null {
    if (state.phase !== 'finished') return null;
    return {
      endedBy: state.endedBy,
      ruleset: state.ruleset,
      packId: state.packId,
      cardsDiscussed: state.cardsDiscussed,
      cardsSkipped: state.cardsSkipped,
    };
  },
};
