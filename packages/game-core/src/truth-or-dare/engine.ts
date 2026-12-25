import type { GameModule, GameTransition, RandomSource } from '../types.js';
import {
  buildShuffledTruthOrDareDeck,
  isTruthOrDareIntensity,
  isTruthOrDareIntensityFilter,
  isTruthOrDarePromptType,
} from './deck.js';
import type {
  TruthOrDareAction,
  TruthOrDareCustomPromptInput,
  TruthOrDareErrorCode,
  TruthOrDareEvent,
  TruthOrDareIntensity,
  TruthOrDareIntensityFilter,
  TruthOrDareOptions,
  TruthOrDarePrompt,
  TruthOrDarePromptType,
  TruthOrDarePublicAnswer,
  TruthOrDarePublicView,
  TruthOrDareResult,
  TruthOrDareState,
} from './types.js';

export const TRUTH_OR_DARE_MIN_PLAYERS = 2;
export const TRUTH_OR_DARE_MAX_PLAYERS = 10;
export const DEFAULT_TRUTH_OR_DARE_INTENSITY: TruthOrDareIntensityFilter = 'light';
export const TRUTH_OR_DARE_MAX_CONSECUTIVE_TRUTHS = 2;
export const TRUTH_OR_DARE_INITIAL_PASS_TOKENS = 2;
export const TRUTH_OR_DARE_MAX_ANSWER_LENGTH = 280;
export const TRUTH_OR_DARE_MIN_CUSTOM_PROMPT_LENGTH = 8;
export const TRUTH_OR_DARE_MAX_CUSTOM_PROMPT_LENGTH = 200;
export const TRUTH_OR_DARE_MAX_CUSTOM_PROMPTS = 30;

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
  if (otherPlayers <= 1) return 1;
  return Math.floor(otherPlayers / 2) + 1;
}

export function getTruthOrDareActivePlayerId(state: TruthOrDareState): string {
  return state.players[state.currentPlayerIndex]?.id ?? state.players[0]?.id ?? '';
}

function normalizeCustomPromptText(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim();
}

function hasControlCharacters(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
}

function validateCustomPromptInput(
  input: TruthOrDareCustomPromptInput,
  existing: readonly TruthOrDarePrompt[],
): { readonly promptType: TruthOrDarePromptType; readonly intensity: TruthOrDareIntensity; readonly text: string } {
  if (!isTruthOrDarePromptType(input.promptType)) {
    throw new TruthOrDareRuleError('INVALID_PROMPT_TYPE', 'Custom prompts must be either truth or dare.');
  }
  if (!isTruthOrDareIntensity(input.intensity)) {
    throw new TruthOrDareRuleError('INVALID_INTENSITY', 'Custom prompts must use light, medium, or spicy intensity.');
  }
  if (typeof input.text !== 'string' || hasControlCharacters(input.text)) {
    throw new TruthOrDareRuleError('INVALID_CUSTOM_PROMPT', 'Custom prompt text contains invalid characters.');
  }
  const text = normalizeCustomPromptText(input.text);
  if (text.length < TRUTH_OR_DARE_MIN_CUSTOM_PROMPT_LENGTH || text.length > TRUTH_OR_DARE_MAX_CUSTOM_PROMPT_LENGTH) {
    throw new TruthOrDareRuleError(
      'INVALID_CUSTOM_PROMPT',
      `Custom prompts must be between ${TRUTH_OR_DARE_MIN_CUSTOM_PROMPT_LENGTH} and ${TRUTH_OR_DARE_MAX_CUSTOM_PROMPT_LENGTH} characters.`,
    );
  }
  if (existing.length >= TRUTH_OR_DARE_MAX_CUSTOM_PROMPTS) {
    throw new TruthOrDareRuleError(
      'CUSTOM_PROMPT_LIMIT_REACHED',
      `Sessions support up to ${TRUTH_OR_DARE_MAX_CUSTOM_PROMPTS} custom prompts.`,
    );
  }
  const normalizedLower = text.toLowerCase();
  if (existing.some((entry) => entry.prompt.trim().toLowerCase() === normalizedLower)) {
    throw new TruthOrDareRuleError('DUPLICATE_CUSTOM_PROMPT', 'That custom prompt is already in the deck.');
  }
  return { promptType: input.promptType, intensity: input.intensity, text };
}

function isDareRequiredForPlayer(state: TruthOrDareState, playerId: string): boolean {
  return (state.consecutiveTruthsByPlayer[playerId] ?? 0) >= TRUTH_OR_DARE_MAX_CONSECUTIVE_TRUTHS;
}

function buildPublicAnswer(state: TruthOrDareState, viewerId: string | null): TruthOrDarePublicAnswer | null {
  const answer = state.currentAnswer;
  if (!answer) return null;
  const isSeatedViewer = viewerId !== null && state.players.some((player) => player.id === viewerId);
  const hideText = answer.mode === 'text' && !isSeatedViewer;
  return {
    playerId: answer.playerId,
    mode: answer.mode,
    text: hideText ? null : answer.text,
    hidden: hideText,
  };
}

function createPublicView(state: TruthOrDareState, viewerId: string | null): TruthOrDarePublicView {
  const viewerSeat = viewerId ? state.players.findIndex((player) => player.id === viewerId) : -1;
  const activePlayerId = getTruthOrDareActivePlayerId(state);
  const dareRequired = state.phase === 'choosing_type' && isDareRequiredForPlayer(state, activePlayerId);
  const confirmationsRequired = getTruthOrDareConfirmationsRequired(state.players.length);

  return {
    gameId: 'truth_or_dare',
    ruleset: state.ruleset,
    intensity: state.intensity,
    hostId: state.hostId,
    viewerId,
    viewerSeat: viewerSeat >= 0 ? viewerSeat : null,
    players: state.players.map((player, seat) => {
      const consecutiveTruths = state.consecutiveTruthsByPlayer[player.id] ?? 0;
      return {
        id: player.id,
        seat,
        isHost: player.id === state.hostId,
        isCurrentPlayer: state.phase !== 'finished' && seat === state.currentPlayerIndex,
        passTokensRemaining: state.passTokensByPlayer[player.id] ?? 0,
        consecutiveTruths,
        dareRequired: consecutiveTruths >= TRUTH_OR_DARE_MAX_CONSECUTIVE_TRUTHS,
        confirmedCompleted: state.completedConfirmationIds.includes(player.id),
      };
    }),
    currentPlayerIndex: state.currentPlayerIndex,
    currentPlayerId: state.phase === 'finished' ? '' : activePlayerId,
    phase: state.phase,
    currentPrompt: state.phase === 'finished' ? null : state.currentPrompt,
    currentAnswer: state.phase === 'finished' ? null : buildPublicAnswer(state, viewerId),
    responseReady: state.currentAnswer !== null,
    dareRequired,
    completedConfirmationIds: state.completedConfirmationIds,
    confirmationsRequired,
    truthDeckRemaining: state.truthDeck.length,
    dareDeckRemaining: state.dareDeck.length,
    customPromptsCount: state.customPrompts.length,
    turnNumber: state.turnNumber,
    roundNumber: Math.floor(state.turnsCompleted / Math.max(1, state.players.length)) + 1,
    turnsCompleted: state.turnsCompleted,
    promptsCompleted: state.promptsCompleted,
    promptsPassed: state.promptsPassed,
    truthsCompleted: state.truthsCompleted,
    daresCompleted: state.daresCompleted,
    endedBy: state.endedBy,
  };
}

export function getTruthOrDareSpectatorView(state: TruthOrDareState): TruthOrDarePublicView {
  return createPublicView(state, null);
}

function resetTurnFields() {
  return {
    currentPrompt: null as TruthOrDarePrompt | null,
    currentAnswer: null as TruthOrDareState['currentAnswer'],
    completedConfirmationIds: [] as readonly string[],
  };
}

function insertPromptDeterministically(
  deck: readonly TruthOrDarePrompt[],
  prompt: TruthOrDarePrompt,
  rng: RandomSource,
): TruthOrDarePrompt[] {
  const next = [...deck];
  const sample = rng();
  const clamped = Number.isFinite(sample) ? Math.max(0, Math.min(0.999999999, sample)) : 0;
  const insertAt = Math.floor(clamped * (next.length + 1));
  next.splice(insertAt, 0, prompt);
  return next;
}

function drawPrompt(
  state: TruthOrDareState,
  promptType: TruthOrDarePromptType,
  rng: RandomSource,
): {
  readonly prompt: TruthOrDarePrompt;
  readonly nextTruthDeck: readonly TruthOrDarePrompt[];
  readonly nextDareDeck: readonly TruthOrDarePrompt[];
  readonly nextLastTruthPromptId: string | null;
  readonly nextLastDarePromptId: string | null;
} {
  if (promptType === 'truth') {
    const sourceDeck =
      state.truthDeck.length > 0
        ? state.truthDeck
        : buildShuffledTruthOrDareDeck(state.intensity, 'truth', rng, state.customPrompts, state.lastTruthPromptId);
    const [prompt, ...rest] = sourceDeck;
    if (!prompt) {
      throw new TruthOrDareRuleError('INVALID_PROMPT_TYPE', 'No truth prompts are available.');
    }
    return {
      prompt,
      nextTruthDeck: rest,
      nextDareDeck: state.dareDeck,
      nextLastTruthPromptId: prompt.id,
      nextLastDarePromptId: state.lastDarePromptId,
    };
  }

  const sourceDeck =
    state.dareDeck.length > 0
      ? state.dareDeck
      : buildShuffledTruthOrDareDeck(state.intensity, 'dare', rng, state.customPrompts, state.lastDarePromptId);
  const [prompt, ...rest] = sourceDeck;
  if (!prompt) {
    throw new TruthOrDareRuleError('INVALID_PROMPT_TYPE', 'No dare prompts are available.');
  }
  return {
    prompt,
    nextTruthDeck: state.truthDeck,
    nextDareDeck: rest,
    nextLastTruthPromptId: state.lastTruthPromptId,
    nextLastDarePromptId: prompt.id,
  };
}

function completeCurrentTurn(
  state: TruthOrDareState,
  actorId: string,
  forcedByHost: boolean,
): GameTransition<TruthOrDareState, TruthOrDareEvent> {
  const prompt = state.currentPrompt;
  if (!prompt) {
    throw new TruthOrDareRuleError('INVALID_PHASE', 'No active prompt is waiting for completion.');
  }
  const activePlayerId = getTruthOrDareActivePlayerId(state);
  const previousTruths = state.consecutiveTruthsByPlayer[activePlayerId] ?? 0;
  const nextConsecutiveTruths = {
    ...state.consecutiveTruthsByPlayer,
    [activePlayerId]: prompt.type === 'truth' ? previousTruths + 1 : 0,
  };
  const nextPlayerIndex = (state.currentPlayerIndex + 1) % state.players.length;
  const nextPlayerId = state.players[nextPlayerIndex]!.id;

  const nextState: TruthOrDareState = {
    ...state,
    phase: 'choosing_type',
    currentPlayerIndex: nextPlayerIndex,
    ...resetTurnFields(),
    consecutiveTruthsByPlayer: nextConsecutiveTruths,
    turnNumber: state.turnNumber + 1,
    turnsCompleted: state.turnsCompleted + 1,
    promptsCompleted: state.promptsCompleted + 1,
    truthsCompleted: prompt.type === 'truth' ? state.truthsCompleted + 1 : state.truthsCompleted,
    daresCompleted: prompt.type === 'dare' ? state.daresCompleted + 1 : state.daresCompleted,
  };

  return {
    state: nextState,
    events: [
      {
        type: 'turn_completed',
        playerId: actorId,
        promptId: prompt.id,
        promptType: prompt.type,
        forcedByHost,
        nextPlayerId,
      },
    ],
  };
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
    const consecutiveTruthsByPlayer: Record<string, number> = {};
    const passTokensByPlayer: Record<string, number> = {};
    for (const player of options.players) {
      if (ids.has(player.id)) {
        throw new TruthOrDareRuleError('DUPLICATE_PLAYER', `Duplicate player id: ${player.id}`);
      }
      ids.add(player.id);
      consecutiveTruthsByPlayer[player.id] = 0;
      passTokensByPlayer[player.id] = TRUTH_OR_DARE_INITIAL_PASS_TOKENS;
    }

    const intensity: TruthOrDareIntensityFilter = options.intensity ?? DEFAULT_TRUTH_OR_DARE_INTENSITY;
    if (!isTruthOrDareIntensityFilter(intensity)) {
      throw new TruthOrDareRuleError('INVALID_INTENSITY', `Unknown intensity filter: ${String(intensity)}`);
    }

    const customPrompts: TruthOrDarePrompt[] = [];
    let nextCustomPromptNumber = 1;
    if (options.customPrompts) {
      for (const entry of options.customPrompts) {
        const validated = validateCustomPromptInput(entry, customPrompts);
        customPrompts.push({
          id: `custom_${nextCustomPromptNumber}`,
          type: validated.promptType,
          intensity: validated.intensity,
          prompt: validated.text,
          isCustom: true,
        });
        nextCustomPromptNumber += 1;
      }
    }

    const hostId = options.hostId && ids.has(options.hostId) ? options.hostId : options.players[0]!.id;
    const rng: RandomSource = options.rng ?? (() => 0.5);
    const truthDeck = buildShuffledTruthOrDareDeck(intensity, 'truth', rng, customPrompts);
    const dareDeck = buildShuffledTruthOrDareDeck(intensity, 'dare', rng, customPrompts);

    return {
      ruleset: 'round_robin',
      intensity,
      hostId,
      players: [...options.players],
      customPrompts,
      nextCustomPromptNumber,
      truthDeck,
      dareDeck,
      lastTruthPromptId: null,
      lastDarePromptId: null,
      currentPlayerIndex: 0,
      phase: 'choosing_type',
      ...resetTurnFields(),
      consecutiveTruthsByPlayer,
      passTokensByPlayer,
      turnNumber: 0,
      turnsCompleted: 0,
      promptsCompleted: 0,
      promptsPassed: 0,
      truthsCompleted: 0,
      daresCompleted: 0,
      endedBy: null,
    };
  },

  getLegalActions(state: TruthOrDareState, playerId: string): readonly TruthOrDareAction[] {
    if (state.phase === 'finished') return [];
    const seat = state.players.findIndex((player) => player.id === playerId);
    if (seat < 0) return [];

    const actions: TruthOrDareAction[] = [];
    const activePlayerId = getTruthOrDareActivePlayerId(state);
    const isActive = playerId === activePlayerId;
    const isHost = playerId === state.hostId;
    const hasPassTokens = (state.passTokensByPlayer[playerId] ?? 0) > 0;

    if (state.phase === 'choosing_type') {
      if (isActive) {
        if (!isDareRequiredForPlayer(state, playerId)) {
          actions.push({ type: 'choose_prompt_type', playerId, promptType: 'truth' });
        }
        actions.push({ type: 'choose_prompt_type', playerId, promptType: 'dare' });
        if (hasPassTokens) {
          actions.push({ type: 'pass_prompt', playerId });
        }
      }
    } else if (state.phase === 'awaiting_completion' && state.currentPrompt) {
      const promptId = state.currentPrompt.id;
      if (isActive) {
        if (state.currentAnswer?.mode !== 'voice') {
          actions.push({ type: 'mark_spoken', playerId, expectedPromptId: promptId });
        }
        if (hasPassTokens) {
          actions.push({ type: 'pass_prompt', playerId, expectedPromptId: promptId });
        }
      } else if (state.currentAnswer !== null && !state.completedConfirmationIds.includes(playerId)) {
        actions.push({ type: 'confirm_completed', playerId, expectedPromptId: promptId });
      }
      if (isHost) {
        actions.push({ type: 'confirm_completed', playerId, expectedPromptId: promptId, force: true });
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
        throw new TruthOrDareRuleError('NOT_ALLOWED', 'Only the host can end the Truth or Dare session.');
      }
      return {
        state: {
          ...state,
          phase: 'finished',
          endedBy: action.playerId,
          ...resetTurnFields(),
          turnNumber: state.turnNumber + 1,
        },
        events: [
          {
            type: 'tod_session_ended',
            playerId: action.playerId,
            turnsCompleted: state.turnsCompleted,
            promptsCompleted: state.promptsCompleted,
            promptsPassed: state.promptsPassed,
          },
        ],
      };
    }

    if (action.type === 'set_tod_intensity') {
      if (action.playerId !== state.hostId) {
        throw new TruthOrDareRuleError('NOT_ALLOWED', 'Only the host can change intensity.');
      }
      if (!isTruthOrDareIntensityFilter(action.intensity)) {
        throw new TruthOrDareRuleError('INVALID_INTENSITY', `Unknown intensity filter: ${String(action.intensity)}`);
      }
      return {
        state: {
          ...state,
          intensity: action.intensity,
          truthDeck: buildShuffledTruthOrDareDeck(
            action.intensity,
            'truth',
            rng,
            state.customPrompts,
            state.lastTruthPromptId,
          ),
          dareDeck: buildShuffledTruthOrDareDeck(
            action.intensity,
            'dare',
            rng,
            state.customPrompts,
            state.lastDarePromptId,
          ),
          turnNumber: state.turnNumber + 1,
        },
        events: [{ type: 'tod_intensity_changed', playerId: action.playerId, intensity: action.intensity }],
      };
    }

    if (action.type === 'add_custom_prompt') {
      if (action.playerId !== state.hostId) {
        throw new TruthOrDareRuleError('NOT_ALLOWED', 'Only the host can add custom prompts.');
      }
      const validated = validateCustomPromptInput(action, state.customPrompts);
      const newPrompt: TruthOrDarePrompt = {
        id: `custom_${state.nextCustomPromptNumber}`,
        type: validated.promptType,
        intensity: validated.intensity,
        prompt: validated.text,
        isCustom: true,
      };
      const matchesActiveFilter = state.intensity === 'all' || state.intensity === validated.intensity;
      const nextTruthDeck =
        matchesActiveFilter && validated.promptType === 'truth'
          ? insertPromptDeterministically(state.truthDeck, newPrompt, rng)
          : state.truthDeck;
      const nextDareDeck =
        matchesActiveFilter && validated.promptType === 'dare'
          ? insertPromptDeterministically(state.dareDeck, newPrompt, rng)
          : state.dareDeck;

      return {
        state: {
          ...state,
          customPrompts: [...state.customPrompts, newPrompt],
          nextCustomPromptNumber: state.nextCustomPromptNumber + 1,
          truthDeck: nextTruthDeck,
          dareDeck: nextDareDeck,
          turnNumber: state.turnNumber + 1,
        },
        events: [
          {
            type: 'custom_prompt_added',
            playerId: action.playerId,
            promptId: newPrompt.id,
            promptType: newPrompt.type,
            intensity: newPrompt.intensity,
          },
        ],
      };
    }

    const activePlayerId = getTruthOrDareActivePlayerId(state);

    if (action.type === 'choose_prompt_type') {
      if (state.phase !== 'choosing_type') {
        throw new TruthOrDareRuleError('INVALID_PHASE', 'Finish or pass the current prompt before choosing again.');
      }
      if (action.playerId !== activePlayerId) {
        throw new TruthOrDareRuleError('NOT_ALLOWED', 'Only the active player can choose Truth or Dare.');
      }
      if (!isTruthOrDarePromptType(action.promptType)) {
        throw new TruthOrDareRuleError('INVALID_PROMPT_TYPE', 'Choose either truth or dare.');
      }
      if (action.promptType === 'truth' && isDareRequiredForPlayer(state, activePlayerId)) {
        throw new TruthOrDareRuleError(
          'TRUTH_LIMIT_REACHED',
          'After two consecutive Truths, your next turn must be a Dare (or use a Pass token).',
        );
      }

      const drawn = drawPrompt(state, action.promptType, rng);
      return {
        state: {
          ...state,
          phase: 'awaiting_completion',
          truthDeck: drawn.nextTruthDeck,
          dareDeck: drawn.nextDareDeck,
          lastTruthPromptId: drawn.nextLastTruthPromptId,
          lastDarePromptId: drawn.nextLastDarePromptId,
          currentPrompt: drawn.prompt,
          currentAnswer: null,
          completedConfirmationIds: [],
          turnNumber: state.turnNumber + 1,
        },
        events: [
          {
            type: 'prompt_drawn',
            playerId: activePlayerId,
            promptId: drawn.prompt.id,
            promptType: drawn.prompt.type,
            intensity: drawn.prompt.intensity,
            isCustom: Boolean(drawn.prompt.isCustom),
          },
        ],
      };
    }

    if (action.type === 'pass_prompt') {
      if (action.playerId !== activePlayerId) {
        throw new TruthOrDareRuleError('NOT_ALLOWED', 'Only the active player can use their Pass token.');
      }
      if (
        action.expectedPromptId !== undefined &&
        state.currentPrompt &&
        action.expectedPromptId !== state.currentPrompt.id
      ) {
        throw new TruthOrDareRuleError('STALE_PROMPT', 'The active prompt has already changed.');
      }
      if (action.expectedPromptId !== undefined && !state.currentPrompt) {
        throw new TruthOrDareRuleError('STALE_PROMPT', 'No active prompt matches that pass request.');
      }
      const remaining = state.passTokensByPlayer[activePlayerId] ?? 0;
      if (remaining <= 0) {
        throw new TruthOrDareRuleError('NO_PASS_TOKENS', 'You have no Pass tokens left for this session.');
      }
      const updatedTokens = remaining - 1;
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
            [activePlayerId]: updatedTokens,
          },
          turnNumber: state.turnNumber + 1,
          turnsCompleted: state.turnsCompleted + 1,
          promptsPassed: state.promptsPassed + 1,
        },
        events: [
          {
            type: 'prompt_passed',
            playerId: activePlayerId,
            promptId: state.currentPrompt?.id ?? null,
            passTokensRemaining: updatedTokens,
            nextPlayerId,
          },
        ],
      };
    }

    if (state.phase !== 'awaiting_completion' || !state.currentPrompt) {
      throw new TruthOrDareRuleError('INVALID_PHASE', 'Choose Truth or Dare before submitting or confirming.');
    }

    const currentPrompt = state.currentPrompt;
    if (action.expectedPromptId !== undefined && action.expectedPromptId !== currentPrompt.id) {
      throw new TruthOrDareRuleError('STALE_PROMPT', 'The turn has already moved on from that prompt.');
    }

    if (action.type === 'submit_answer') {
      if (action.playerId !== activePlayerId) {
        throw new TruthOrDareRuleError('NOT_ALLOWED', 'Only the active player can answer this prompt.');
      }
      if (typeof action.text !== 'string' || hasControlCharacters(action.text)) {
        throw new TruthOrDareRuleError('INVALID_ANSWER', 'Answers must contain valid text characters.');
      }
      const trimmed = action.text.trim();
      if (trimmed.length === 0 || trimmed.length > TRUTH_OR_DARE_MAX_ANSWER_LENGTH) {
        throw new TruthOrDareRuleError(
          'INVALID_ANSWER',
          `Answers must be between 1 and ${TRUTH_OR_DARE_MAX_ANSWER_LENGTH} characters.`,
        );
      }
      return {
        state: {
          ...state,
          currentAnswer: { playerId: activePlayerId, mode: 'text', text: trimmed },
          completedConfirmationIds: [],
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
        throw new TruthOrDareRuleError('NOT_ALLOWED', 'Only the active player can mark Done Speaking.');
      }
      return {
        state: {
          ...state,
          currentAnswer: { playerId: activePlayerId, mode: 'voice', text: null },
          completedConfirmationIds: [],
          turnNumber: state.turnNumber + 1,
        },
        events: [
          {
            type: 'tod_voice_done',
            playerId: activePlayerId,
            promptId: currentPrompt.id,
          },
        ],
      };
    }

    // confirm_completed
    const hostForced = Boolean(action.force && action.playerId === state.hostId);
    if (hostForced) {
      return completeCurrentTurn(state, action.playerId, true);
    }

    if (action.playerId === activePlayerId) {
      throw new TruthOrDareRuleError('NOT_ALLOWED', 'Wait for the group or host to confirm your completion.');
    }
    if (!state.currentAnswer) {
      throw new TruthOrDareRuleError(
        'RESPONSE_NOT_SUBMITTED',
        'Wait until the active player submits an answer or marks Done Speaking.',
      );
    }

    const nextConfirmations = state.completedConfirmationIds.includes(action.playerId)
      ? state.completedConfirmationIds
      : [...state.completedConfirmationIds, action.playerId];
    const required = getTruthOrDareConfirmationsRequired(state.players.length);

    if (nextConfirmations.length >= required) {
      return completeCurrentTurn(
        {
          ...state,
          completedConfirmationIds: nextConfirmations,
        },
        action.playerId,
        false,
      );
    }

    return {
      state: {
        ...state,
        completedConfirmationIds: nextConfirmations,
        turnNumber: state.turnNumber + 1,
      },
      events: [
        {
          type: 'completion_confirmed',
          playerId: action.playerId,
          activePlayerId,
          promptId: currentPrompt.id,
          confirmedCount: nextConfirmations.length,
          requiredCount: required,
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
      intensity: state.intensity,
      turnsCompleted: state.turnsCompleted,
      promptsCompleted: state.promptsCompleted,
      promptsPassed: state.promptsPassed,
      truthsCompleted: state.truthsCompleted,
      daresCompleted: state.daresCompleted,
      customPromptsCount: state.customPrompts.length,
    };
  },
};
