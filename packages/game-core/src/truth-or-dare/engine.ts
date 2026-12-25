import type { GameModule, GameTransition, RandomSource } from '../types.js';
import {
  buildShuffledTruthOrDareDeck,
  isTruthOrDareIntensity,
  isTruthOrDareIntensityFilter,
  isTruthOrDarePromptType,
} from './deck.js';
import type {
  TruthOrDareAction,
  TruthOrDareErrorCode,
  TruthOrDareEvent,
  TruthOrDareIntensityFilter,
  TruthOrDareOptions,
  TruthOrDarePrompt,
  TruthOrDarePublicAnswer,
  TruthOrDarePublicView,
  TruthOrDareResult,
  TruthOrDareRuleset,
  TruthOrDareState,
} from './types.js';

export const TRUTH_OR_DARE_MIN_PLAYERS = 2;
export const TRUTH_OR_DARE_MAX_PLAYERS = 10;
export const DEFAULT_TRUTH_OR_DARE_RULESET: TruthOrDareRuleset = 'round_robin';
export const DEFAULT_TRUTH_OR_DARE_INTENSITY: TruthOrDareIntensityFilter = 'all';
export const DEFAULT_TRUTH_OR_DARE_PASS_TOKENS = 2;
export const MAX_CONSECUTIVE_TRUTHS = 2;
export const MAX_TRUTH_OR_DARE_ANSWER_LENGTH = 280;
export const MIN_CUSTOM_PROMPT_LENGTH = 5;
export const MAX_CUSTOM_PROMPT_LENGTH = 200;
export const MAX_CUSTOM_PROMPTS_PER_SESSION = 30;

// Reject ASCII control chars (except normal space) and Unicode bidi/formatting control characters.
function hasDisallowedControlChars(text: string): boolean {
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (
      code <= 0x1f ||
      (code >= 0x7f && code <= 0x9f) ||
      (code >= 0x202a && code <= 0x202e) ||
      (code >= 0x2066 && code <= 0x2069)
    ) {
      return true;
    }
  }
  return false;
}

export class TruthOrDareRuleError extends Error {
  readonly code: TruthOrDareErrorCode;

  constructor(code: TruthOrDareErrorCode, message: string) {
    super(message);
    this.name = 'TruthOrDareRuleError';
    this.code = code;
  }
}

export function getTruthOrDareConfirmationsRequired(playerCount: number): number {
  const otherPlayers = Math.max(1, playerCount - 1);
  return Math.ceil(otherPlayers / 2);
}

function getActivePlayerId(state: TruthOrDareState): string {
  return state.players[state.currentPlayerIndex]?.id ?? state.players[0]!.id;
}

function mustPlayerChooseDare(state: TruthOrDareState, playerId: string): boolean {
  return (state.consecutiveTruthsByPlayer[playerId] ?? 0) >= MAX_CONSECUTIVE_TRUTHS;
}

function resetTurnFields() {
  return {
    currentChoice: null,
    currentPrompt: null,
    responseSubmitted: false,
    responseMode: null,
    currentAnswer: null,
    confirmedByIds: [] as readonly string[],
  };
}

function buildPublicAnswer(state: TruthOrDareState, viewerId: string | null): TruthOrDarePublicAnswer | null {
  if (!state.currentAnswer) return null;
  const isSeatedViewer = viewerId !== null && state.players.some((player) => player.id === viewerId);
  if (!isSeatedViewer) {
    return {
      playerId: state.currentAnswer.playerId,
      text: null,
      hidden: true,
    };
  }
  return {
    playerId: state.currentAnswer.playerId,
    text: state.currentAnswer.text,
    hidden: false,
  };
}

function createPublicView(state: TruthOrDareState, viewerId: string | null): TruthOrDarePublicView {
  const viewerSeat = viewerId ? state.players.findIndex((player) => player.id === viewerId) : -1;
  const currentPlayerId = getActivePlayerId(state);

  return {
    gameId: 'truth_or_dare',
    ruleset: state.ruleset,
    intensity: state.intensity,
    hostId: state.hostId,
    viewerId,
    viewerSeat: viewerSeat >= 0 ? viewerSeat : null,
    phase: state.phase,
    players: state.players.map((player, seat) => {
      const consecutiveTruths = state.consecutiveTruthsByPlayer[player.id] ?? 0;
      return {
        id: player.id,
        seat,
        isHost: player.id === state.hostId,
        isActivePlayer: seat === state.currentPlayerIndex,
        passTokensRemaining: state.passTokensByPlayer[player.id] ?? 0,
        consecutiveTruths,
        mustChooseDare: consecutiveTruths >= MAX_CONSECUTIVE_TRUTHS,
        hasConfirmedCompletion: state.confirmedByIds.includes(player.id),
      };
    }),
    currentPlayerIndex: state.currentPlayerIndex,
    currentPlayerId,
    mustChooseDare: mustPlayerChooseDare(state, currentPlayerId),
    currentChoice: state.currentChoice,
    currentPrompt: state.currentPrompt,
    responseSubmitted: state.responseSubmitted,
    responseMode: state.responseMode,
    currentAnswer: buildPublicAnswer(state, viewerId),
    confirmedByIds: [...state.confirmedByIds],
    confirmationsRequired: getTruthOrDareConfirmationsRequired(state.players.length),
    turnNumber: state.turnNumber,
    turnsCompleted: state.turnsCompleted,
    turnsPassed: state.turnsPassed,
    customPromptCount: state.customPrompts.length,
    truthDeckRemaining: state.truthDeck.length,
    dareDeckRemaining: state.dareDeck.length,
    endedBy: state.endedBy,
  };
}

export function getTruthOrDareSpectatorView(state: TruthOrDareState): TruthOrDarePublicView {
  return createPublicView(state, null);
}

function drawFromDeck(
  deck: readonly TruthOrDarePrompt[],
  type: 'truth' | 'dare',
  intensity: TruthOrDareIntensityFilter,
  customPrompts: readonly TruthOrDarePrompt[],
  rng: RandomSource,
): { readonly prompt: TruthOrDarePrompt; readonly remaining: readonly TruthOrDarePrompt[] } {
  const activeDeck = deck.length > 0 ? deck : buildShuffledTruthOrDareDeck(type, intensity, rng, customPrompts);
  const [prompt, ...remaining] = activeDeck;
  return { prompt: prompt!, remaining };
}

function validateSafeText(raw: string): string | null {
  const trimmed = raw.trim();
  if (trimmed.length === 0) return null;
  if (hasDisallowedControlChars(trimmed)) return null;
  return trimmed;
}

export const truthOrDareGame: GameModule<
  TruthOrDareOptions,
  TruthOrDareState,
  TruthOrDareAction,
  TruthOrDarePublicView,
  TruthOrDareResult,
  TruthOrDareEvent
> = {
  id: 'truth_or_dare',
  minPlayers: TRUTH_OR_DARE_MIN_PLAYERS,
  maxPlayers: TRUTH_OR_DARE_MAX_PLAYERS,

  createInitialState(options: TruthOrDareOptions): TruthOrDareState {
    if (options.players.length < TRUTH_OR_DARE_MIN_PLAYERS || options.players.length > TRUTH_OR_DARE_MAX_PLAYERS) {
      throw new TruthOrDareRuleError(
        'INVALID_PLAYER_COUNT',
        `Truth or Dare supports ${TRUTH_OR_DARE_MIN_PLAYERS} to ${TRUTH_OR_DARE_MAX_PLAYERS} players.`,
      );
    }

    const ids = new Set<string>();
    const passTokensByPlayer: Record<string, number> = {};
    const consecutiveTruthsByPlayer: Record<string, number> = {};

    for (const player of options.players) {
      if (typeof player.id !== 'string' || player.id.trim().length === 0) {
        throw new TruthOrDareRuleError('INVALID_PLAYER_ID', 'Every player must have a non-empty player id.');
      }
      if (ids.has(player.id)) {
        throw new TruthOrDareRuleError('DUPLICATE_PLAYER', `Duplicate player id: ${player.id}`);
      }
      ids.add(player.id);
      passTokensByPlayer[player.id] = DEFAULT_TRUTH_OR_DARE_PASS_TOKENS;
      consecutiveTruthsByPlayer[player.id] = 0;
    }

    const intensity: TruthOrDareIntensityFilter = options.intensity ?? DEFAULT_TRUTH_OR_DARE_INTENSITY;
    if (!isTruthOrDareIntensityFilter(intensity)) {
      throw new TruthOrDareRuleError('INVALID_INTENSITY', `Unknown intensity filter: ${String(intensity)}`);
    }

    const hostId = options.hostId && ids.has(options.hostId) ? options.hostId : options.players[0]!.id;
    const rng: RandomSource = options.rng ?? (() => 0.5);

    const truthDeck = buildShuffledTruthOrDareDeck('truth', intensity, rng);
    const dareDeck = buildShuffledTruthOrDareDeck('dare', intensity, rng);

    return {
      ruleset: DEFAULT_TRUTH_OR_DARE_RULESET,
      intensity,
      hostId,
      players: [...options.players],
      truthDeck,
      dareDeck,
      customPrompts: [],
      seenPromptIds: [],
      currentPlayerIndex: 0,
      phase: 'choosing_type',
      ...resetTurnFields(),
      passTokensByPlayer,
      consecutiveTruthsByPlayer,
      turnNumber: 0,
      turnsCompleted: 0,
      turnsPassed: 0,
      nextCustomPromptSeq: 1,
      endedBy: null,
    };
  },

  getLegalActions(state: TruthOrDareState, playerId: string): readonly TruthOrDareAction[] {
    if (state.phase === 'finished') return [];
    const seat = state.players.findIndex((player) => player.id === playerId);
    if (seat < 0) return [];

    const actions: TruthOrDareAction[] = [];
    const activePlayerId = getActivePlayerId(state);
    const isActive = playerId === activePlayerId;
    const isHost = playerId === state.hostId;

    if (state.phase === 'choosing_type' && isActive) {
      if (!mustPlayerChooseDare(state, playerId)) {
        actions.push({ type: 'choose_prompt_type', playerId, choice: 'truth' });
      }
      actions.push({ type: 'choose_prompt_type', playerId, choice: 'dare' });
    }

    if (state.phase === 'responding' && state.currentPrompt) {
      const promptId = state.currentPrompt.id;
      if (isActive) {
        if (!state.responseSubmitted) {
          actions.push({ type: 'mark_spoken', playerId, expectedPromptId: promptId });
        }
        if ((state.passTokensByPlayer[playerId] ?? 0) > 0) {
          actions.push({ type: 'pass_prompt', playerId, expectedPromptId: promptId });
        }
      } else if (state.responseSubmitted && !state.confirmedByIds.includes(playerId)) {
        actions.push({ type: 'confirm_completion', playerId, expectedPromptId: promptId });
      }
      if (isHost) {
        actions.push({ type: 'confirm_completion', playerId, expectedPromptId: promptId, force: true });
      }
    }

    if (isHost) {
      actions.push({ type: 'end_session', playerId });
    }

    return actions;
  },

  applyAction(
    state: TruthOrDareState,
    action: TruthOrDareAction,
    rng: RandomSource,
  ): GameTransition<TruthOrDareState, TruthOrDareEvent> {
    if (state.phase === 'finished') {
      throw new TruthOrDareRuleError('SESSION_FINISHED', 'This Truth or Dare session has already ended.');
    }

    const playerExists = state.players.some((player) => player.id === action.playerId);
    if (!playerExists) {
      throw new TruthOrDareRuleError('UNKNOWN_PLAYER', 'Only seated players can act in this session.');
    }

    if (action.type === 'end_session') {
      if (action.playerId !== state.hostId) {
        throw new TruthOrDareRuleError('NOT_ALLOWED', 'Only the room host can end the Truth or Dare session.');
      }
      const nextState: TruthOrDareState = {
        ...state,
        phase: 'finished',
        ...resetTurnFields(),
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
            turnsCompleted: state.turnsCompleted,
            turnsPassed: state.turnsPassed,
          },
        ],
      };
    }

    if (action.type === 'set_tod_intensity') {
      if (action.playerId !== state.hostId) {
        throw new TruthOrDareRuleError('NOT_ALLOWED', 'Only the room host can change the intensity tier.');
      }
      if (!isTruthOrDareIntensityFilter(action.intensity)) {
        throw new TruthOrDareRuleError('INVALID_INTENSITY', `Unknown intensity filter: ${String(action.intensity)}`);
      }
      const seen = new Set(state.seenPromptIds);
      const rebuiltTruth = buildShuffledTruthOrDareDeck('truth', action.intensity, rng, state.customPrompts);
      const rebuiltDare = buildShuffledTruthOrDareDeck('dare', action.intensity, rng, state.customPrompts);
      const unseenTruth = rebuiltTruth.filter((p) => !seen.has(p.id));
      const unseenDare = rebuiltDare.filter((p) => !seen.has(p.id));

      return {
        state: {
          ...state,
          intensity: action.intensity,
          truthDeck: unseenTruth.length > 0 ? unseenTruth : rebuiltTruth,
          dareDeck: unseenDare.length > 0 ? unseenDare : rebuiltDare,
          turnNumber: state.turnNumber + 1,
        },
        events: [
          {
            type: 'tod_intensity_changed',
            playerId: action.playerId,
            intensity: action.intensity,
          },
        ],
      };
    }

    if (action.type === 'add_custom_prompt') {
      if (action.playerId !== state.hostId) {
        throw new TruthOrDareRuleError('NOT_ALLOWED', 'Only the room host can add custom prompts.');
      }
      if (!isTruthOrDarePromptType(action.promptType)) {
        throw new TruthOrDareRuleError('INVALID_PROMPT_TYPE', 'Choose truth or dare for a custom prompt.');
      }
      if (!isTruthOrDareIntensity(action.intensity)) {
        throw new TruthOrDareRuleError('INVALID_INTENSITY', 'Choose light, medium, or spicy intensity.');
      }
      if (state.customPrompts.length >= MAX_CUSTOM_PROMPTS_PER_SESSION) {
        throw new TruthOrDareRuleError(
          'CUSTOM_PROMPT_LIMIT_REACHED',
          `You can add up to ${MAX_CUSTOM_PROMPTS_PER_SESSION} custom prompts per session.`,
        );
      }
      const cleaned = validateSafeText(action.text);
      if (cleaned === null || cleaned.length < MIN_CUSTOM_PROMPT_LENGTH || cleaned.length > MAX_CUSTOM_PROMPT_LENGTH) {
        throw new TruthOrDareRuleError(
          'INVALID_CUSTOM_PROMPT',
          `Custom prompts must be between ${MIN_CUSTOM_PROMPT_LENGTH} and ${MAX_CUSTOM_PROMPT_LENGTH} characters.`,
        );
      }

      const customPrompt: TruthOrDarePrompt = {
        id: `tod_custom_${state.nextCustomPromptSeq}`,
        type: action.promptType,
        intensity: action.intensity,
        prompt: cleaned,
        isCustom: true,
      };
      const matchesFilter = state.intensity === 'all' || state.intensity === action.intensity;
      const nextTruthDeck =
        action.promptType === 'truth' && matchesFilter ? [customPrompt, ...state.truthDeck] : state.truthDeck;
      const nextDareDeck =
        action.promptType === 'dare' && matchesFilter ? [customPrompt, ...state.dareDeck] : state.dareDeck;

      return {
        state: {
          ...state,
          customPrompts: [...state.customPrompts, customPrompt],
          truthDeck: nextTruthDeck,
          dareDeck: nextDareDeck,
          nextCustomPromptSeq: state.nextCustomPromptSeq + 1,
          turnNumber: state.turnNumber + 1,
        },
        events: [
          {
            type: 'custom_prompt_added',
            playerId: action.playerId,
            promptId: customPrompt.id,
            promptType: customPrompt.type,
            intensity: customPrompt.intensity,
          },
        ],
      };
    }

    const activePlayerId = getActivePlayerId(state);

    if (action.type === 'choose_prompt_type') {
      if (state.phase !== 'choosing_type') {
        throw new TruthOrDareRuleError('INVALID_PHASE', 'A prompt has already been chosen for this turn.');
      }
      if (action.playerId !== activePlayerId) {
        throw new TruthOrDareRuleError('NOT_ALLOWED', 'Only the active player can choose Truth or Dare.');
      }
      if (!isTruthOrDarePromptType(action.choice)) {
        throw new TruthOrDareRuleError('INVALID_PROMPT_TYPE', 'Choose truth or dare.');
      }
      if (action.choice === 'truth' && mustPlayerChooseDare(state, activePlayerId)) {
        throw new TruthOrDareRuleError(
          'TRUTH_LIMIT_REACHED',
          'You chose Truth twice in a row. Your next turn must be a Dare.',
        );
      }

      const drawn =
        action.choice === 'truth'
          ? drawFromDeck(state.truthDeck, 'truth', state.intensity, state.customPrompts, rng)
          : drawFromDeck(state.dareDeck, 'dare', state.intensity, state.customPrompts, rng);

      const nextConsecutiveTruths = {
        ...state.consecutiveTruthsByPlayer,
        [activePlayerId]: action.choice === 'truth' ? (state.consecutiveTruthsByPlayer[activePlayerId] ?? 0) + 1 : 0,
      };
      const nextSeenIds = state.seenPromptIds.includes(drawn.prompt.id)
        ? state.seenPromptIds
        : [...state.seenPromptIds, drawn.prompt.id];

      return {
        state: {
          ...state,
          phase: 'responding',
          currentChoice: action.choice,
          currentPrompt: drawn.prompt,
          truthDeck: action.choice === 'truth' ? drawn.remaining : state.truthDeck,
          dareDeck: action.choice === 'dare' ? drawn.remaining : state.dareDeck,
          seenPromptIds: nextSeenIds,
          consecutiveTruthsByPlayer: nextConsecutiveTruths,
          responseSubmitted: false,
          responseMode: null,
          currentAnswer: null,
          confirmedByIds: [],
          turnNumber: state.turnNumber + 1,
        },
        events: [
          {
            type: 'prompt_chosen',
            playerId: activePlayerId,
            choice: action.choice,
            promptId: drawn.prompt.id,
            intensity: drawn.prompt.intensity,
            isCustom: Boolean(drawn.prompt.isCustom),
          },
        ],
      };
    }

    if (state.phase !== 'responding' || !state.currentPrompt) {
      throw new TruthOrDareRuleError('INVALID_PHASE', 'Wait for the active player to choose Truth or Dare first.');
    }

    const currentPrompt = state.currentPrompt;
    if (action.expectedPromptId !== undefined && action.expectedPromptId !== currentPrompt.id) {
      throw new TruthOrDareRuleError('STALE_PROMPT', 'The turn has already moved to a new prompt.');
    }

    if (action.type === 'submit_answer') {
      if (action.playerId !== activePlayerId) {
        throw new TruthOrDareRuleError('NOT_ALLOWED', 'Only the active player can submit a response to this prompt.');
      }
      const cleaned = validateSafeText(action.text);
      if (cleaned === null || cleaned.length > MAX_TRUTH_OR_DARE_ANSWER_LENGTH) {
        throw new TruthOrDareRuleError(
          'INVALID_ANSWER',
          `Responses must be between 1 and ${MAX_TRUTH_OR_DARE_ANSWER_LENGTH} characters.`,
        );
      }

      return {
        state: {
          ...state,
          responseSubmitted: true,
          responseMode: 'text',
          currentAnswer: { playerId: activePlayerId, text: cleaned },
          turnNumber: state.turnNumber + 1,
        },
        events: [
          {
            type: 'tod_answer_submitted',
            playerId: activePlayerId,
            promptId: currentPrompt.id,
            mode: 'text',
          },
        ],
      };
    }

    if (action.type === 'mark_spoken') {
      if (action.playerId !== activePlayerId) {
        throw new TruthOrDareRuleError('NOT_ALLOWED', 'Only the active player can tap Done Speaking.');
      }

      return {
        state: {
          ...state,
          responseSubmitted: true,
          responseMode: 'voice',
          turnNumber: state.turnNumber + 1,
        },
        events: [
          {
            type: 'tod_answer_submitted',
            playerId: activePlayerId,
            promptId: currentPrompt.id,
            mode: 'voice',
          },
        ],
      };
    }

    if (action.type === 'pass_prompt') {
      if (action.playerId !== activePlayerId) {
        throw new TruthOrDareRuleError('NOT_ALLOWED', 'Only the active player can pass their prompt.');
      }
      const remainingTokens = state.passTokensByPlayer[activePlayerId] ?? 0;
      if (remainingTokens <= 0) {
        throw new TruthOrDareRuleError('NO_PASS_TOKENS', 'You have no Pass tokens remaining in this session.');
      }
      const nextTokens = Math.max(0, remainingTokens - 1);
      const nextPlayerIndex = (state.currentPlayerIndex + 1) % state.players.length;
      const nextPlayerId = state.players[nextPlayerIndex]!.id;

      return {
        state: {
          ...state,
          phase: 'choosing_type',
          currentPlayerIndex: nextPlayerIndex,
          ...resetTurnFields(),
          passTokensByPlayer: {
            ...state.passTokensByPlayer,
            [activePlayerId]: nextTokens,
          },
          turnsPassed: state.turnsPassed + 1,
          turnNumber: state.turnNumber + 1,
        },
        events: [
          {
            type: 'turn_passed',
            playerId: activePlayerId,
            promptId: currentPrompt.id,
            tokensRemaining: nextTokens,
            nextPlayerId,
          },
        ],
      };
    }

    // confirm_completion (group confirmation or host override)
    const isHostOverride = Boolean(action.force);
    if (isHostOverride) {
      if (action.playerId !== state.hostId) {
        throw new TruthOrDareRuleError('NOT_ALLOWED', 'Only the room host can override and advance the turn.');
      }
      const nextPlayerIndex = (state.currentPlayerIndex + 1) % state.players.length;
      const nextPlayerId = state.players[nextPlayerIndex]!.id;
      return {
        state: {
          ...state,
          phase: 'choosing_type',
          currentPlayerIndex: nextPlayerIndex,
          ...resetTurnFields(),
          turnsCompleted: state.turnsCompleted + 1,
          turnNumber: state.turnNumber + 1,
        },
        events: [
          {
            type: 'turn_completed',
            activePlayerId,
            confirmedByPlayerId: action.playerId,
            promptId: currentPrompt.id,
            nextPlayerId,
            byHostOverride: true,
          },
        ],
      };
    }

    if (action.playerId === activePlayerId) {
      throw new TruthOrDareRuleError('NOT_ALLOWED', 'Other players confirm when your Truth or Dare is completed.');
    }
    if (!state.responseSubmitted) {
      throw new TruthOrDareRuleError(
        'RESPONSE_NOT_SUBMITTED',
        'Wait for the active player to submit their answer or tap Done Speaking first.',
      );
    }

    const nextConfirmedIds = state.confirmedByIds.includes(action.playerId)
      ? state.confirmedByIds
      : [...state.confirmedByIds, action.playerId];
    const required = getTruthOrDareConfirmationsRequired(state.players.length);

    if (nextConfirmedIds.length < required) {
      return {
        state: {
          ...state,
          confirmedByIds: nextConfirmedIds,
          turnNumber: state.turnNumber + 1,
        },
        events: [
          {
            type: 'completion_confirmed',
            playerId: action.playerId,
            promptId: currentPrompt.id,
            confirmCount: nextConfirmedIds.length,
            requiredCount: required,
          },
        ],
      };
    }

    const nextPlayerIndex = (state.currentPlayerIndex + 1) % state.players.length;
    const nextPlayerId = state.players[nextPlayerIndex]!.id;
    return {
      state: {
        ...state,
        phase: 'choosing_type',
        currentPlayerIndex: nextPlayerIndex,
        ...resetTurnFields(),
        turnsCompleted: state.turnsCompleted + 1,
        turnNumber: state.turnNumber + 1,
      },
      events: [
        {
          type: 'completion_confirmed',
          playerId: action.playerId,
          promptId: currentPrompt.id,
          confirmCount: nextConfirmedIds.length,
          requiredCount: required,
        },
        {
          type: 'turn_completed',
          activePlayerId,
          confirmedByPlayerId: action.playerId,
          promptId: currentPrompt.id,
          nextPlayerId,
          byHostOverride: false,
        },
      ],
    };
  },

  getPublicView(state: TruthOrDareState, playerId: string): TruthOrDarePublicView {
    return createPublicView(state, playerId);
  },

  isFinished(state: TruthOrDareState): boolean {
    return state.phase === 'finished';
  },

  getResult(state: TruthOrDareState): TruthOrDareResult | null {
    if (state.phase !== 'finished') return null;
    return {
      endedBy: state.endedBy,
      ruleset: state.ruleset,
      intensity: state.intensity,
      turnsCompleted: state.turnsCompleted,
      turnsPassed: state.turnsPassed,
    };
  },
};
