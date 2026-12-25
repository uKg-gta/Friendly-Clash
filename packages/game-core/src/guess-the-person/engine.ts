import type { GameModule, GameTransition, RandomSource } from '../types.js';
import { GUESS_THE_PERSON_CHARACTERS, GUESS_THE_PERSON_CHARACTER_MAP } from './characters.js';
import {
  DEFAULT_GUESS_THE_PERSON_RULESET,
  GUESS_THE_PERSON_MAX_QUESTION_LENGTH,
  GUESS_THE_PERSON_MAX_QUESTION_LOG,
  GUESS_THE_PERSON_RULESETS,
  GuessThePersonRuleError,
  type GuessThePersonAction,
  type GuessThePersonEvent,
  type GuessThePersonOptions,
  type GuessThePersonPlayer,
  type GuessThePersonPlayerStats,
  type GuessThePersonPublicView,
  type GuessThePersonResult,
  type GuessThePersonRuleset,
  type GuessThePersonState,
} from './types.js';

const defaultRng: RandomSource = () => 0.5;

export function isGuessThePersonRuleset(value: unknown): value is GuessThePersonRuleset {
  return typeof value === 'string' && (GUESS_THE_PERSON_RULESETS as readonly string[]).includes(value);
}

export function getGuessThePersonActivePlayerId(state: GuessThePersonState): string {
  if (state.phase === 'choosing_secret') {
    const waiting = state.players.find((player) => player.secretCharacterId === null);
    return waiting?.id ?? state.players[0]!.id;
  }
  if (state.phase === 'playing' && state.turnStage === 'answer_question') {
    return state.players[1 - state.currentPlayerIndex]!.id;
  }
  return state.players[state.currentPlayerIndex]!.id;
}

function findPlayerIndex(state: GuessThePersonState, playerId: string): number {
  const index = state.players.findIndex((player) => player.id === playerId);
  if (index === -1) {
    throw new GuessThePersonRuleError('NOT_A_PLAYER', 'You are not a player in this Guess the Person match.');
  }
  return index;
}

function updateStats(
  stats: readonly GuessThePersonPlayerStats[],
  playerIndex: number,
  patch: Partial<Omit<GuessThePersonPlayerStats, 'playerId'>>,
): readonly GuessThePersonPlayerStats[] {
  return stats.map((entry, idx) => (idx === playerIndex ? { ...entry, ...patch } : entry));
}

function buildPublicView(state: GuessThePersonState, viewerPlayerId: string | null): GuessThePersonPublicView {
  const viewerIndex = viewerPlayerId ? state.players.findIndex((player) => player.id === viewerPlayerId) : -1;
  const viewer = viewerIndex >= 0 ? state.players[viewerIndex]! : null;
  const revealAllSecrets = state.phase === 'finished';
  const totalCharacters = GUESS_THE_PERSON_CHARACTERS.length;

  return {
    gameId: 'guess_the_person',
    ruleset: state.ruleset,
    phase: state.phase,
    turnStage: state.turnStage,
    characters: GUESS_THE_PERSON_CHARACTERS,
    players: state.players.map((player) => ({
      id: player.id,
      hasSelectedSecret: player.secretCharacterId !== null,
      flippedCount: player.flippedIds.length,
      remainingCount: Math.max(0, totalCharacters - player.flippedIds.length),
      secretCharacterId:
        revealAllSecrets || (viewer !== null && viewer.id === player.id) ? player.secretCharacterId : null,
    })),
    currentPlayerIndex: state.currentPlayerIndex,
    currentPlayerId: state.players[state.currentPlayerIndex]!.id,
    activeResponderId:
      state.phase === 'playing' && state.turnStage === 'answer_question'
        ? state.players[1 - state.currentPlayerIndex]!.id
        : null,
    viewerPlayerId: viewer ? viewer.id : null,
    viewerSecretCharacterId: viewer ? viewer.secretCharacterId : null,
    viewerFlippedIds: viewer ? [...viewer.flippedIds] : [],
    pendingQuestion: state.pendingQuestion ? { ...state.pendingQuestion } : null,
    questionLog: state.questionLog.map((entry) => ({ ...entry })),
    winnerId: state.winnerId,
    finishReason: state.finishReason,
    lastGuess: state.lastGuess ? { ...state.lastGuess } : null,
    turnNumber: state.turnNumber,
  };
}

export function getGuessThePersonSpectatorView(state: GuessThePersonState): GuessThePersonPublicView {
  return buildPublicView(state, null);
}

export const guessThePersonGame: GameModule<
  GuessThePersonOptions,
  GuessThePersonState,
  GuessThePersonAction,
  GuessThePersonPublicView,
  GuessThePersonResult,
  GuessThePersonEvent
> = {
  id: 'guess_the_person',
  minPlayers: 2,
  maxPlayers: 2,

  createInitialState(options: GuessThePersonOptions): GuessThePersonState {
    if (options.players.length !== 2) {
      throw new GuessThePersonRuleError('INVALID_PLAYER_COUNT', 'Guess the Person requires exactly 2 players.');
    }
    const ids = new Set(options.players.map((player) => player.id));
    if (ids.size !== options.players.length) {
      throw new GuessThePersonRuleError('DUPLICATE_PLAYER', 'Players must have unique IDs.');
    }
    const ruleset = options.ruleset ?? DEFAULT_GUESS_THE_PERSON_RULESET;
    if (!isGuessThePersonRuleset(ruleset)) {
      throw new GuessThePersonRuleError('INVALID_RULESET', 'Choose a valid Guess the Person ruleset.');
    }

    const players: GuessThePersonPlayer[] = options.players.map((player) => ({
      id: player.id,
      secretCharacterId: null,
      flippedIds: [],
    }));
    const stats: GuessThePersonPlayerStats[] = options.players.map((player) => ({
      playerId: player.id,
      questionsAsked: 0,
      questionsAnswered: 0,
      charactersFlipped: 0,
      correctGuess: 0,
    }));

    return {
      gameId: 'guess_the_person',
      ruleset,
      phase: 'choosing_secret',
      turnStage: 'ask_or_guess',
      players,
      currentPlayerIndex: 0,
      pendingQuestion: null,
      questionLog: [],
      nextQuestionId: 1,
      winnerId: null,
      finishReason: null,
      lastGuess: null,
      turnNumber: 1,
      stats,
    };
  },

  getLegalActions(state: GuessThePersonState, playerId: string): readonly GuessThePersonAction[] {
    if (state.phase === 'finished') return [];
    const playerIndex = state.players.findIndex((player) => player.id === playerId);
    if (playerIndex === -1) return [];
    const player = state.players[playerIndex]!;

    if (state.phase === 'choosing_secret') {
      if (player.secretCharacterId !== null) return [];
      return GUESS_THE_PERSON_CHARACTERS.map((character) => ({
        type: 'select_secret' as const,
        playerId,
        characterId: character.id,
      }));
    }

    const actions: GuessThePersonAction[] = GUESS_THE_PERSON_CHARACTERS.map((character) => ({
      type: 'toggle_flip' as const,
      playerId,
      characterId: character.id,
    }));

    if (state.turnStage === 'answer_question') {
      const responderIndex = 1 - state.currentPlayerIndex;
      if (playerIndex === responderIndex) {
        actions.push(
          { type: 'answer_question', playerId, answer: 'yes' },
          { type: 'answer_question', playerId, answer: 'no' },
        );
      }
      return actions;
    }

    if (playerIndex === state.currentPlayerIndex) {
      for (const character of GUESS_THE_PERSON_CHARACTERS) {
        actions.push({ type: 'guess_person', playerId, characterId: character.id });
      }
    }

    return actions;
  },

  applyAction(
    state: GuessThePersonState,
    action: GuessThePersonAction,
    rng: RandomSource = defaultRng,
  ): GameTransition<GuessThePersonState, GuessThePersonEvent> {
    void rng;
    if (state.phase === 'finished') {
      throw new GuessThePersonRuleError('MATCH_FINISHED', 'This Guess the Person match has already finished.');
    }

    const playerIndex = findPlayerIndex(state, action.playerId);
    const player = state.players[playerIndex]!;

    switch (action.type) {
      case 'select_secret': {
        if (state.phase !== 'choosing_secret') {
          throw new GuessThePersonRuleError('INVALID_PHASE', 'Secret characters can only be selected at the start.');
        }
        if (player.secretCharacterId !== null) {
          throw new GuessThePersonRuleError('SECRET_ALREADY_SELECTED', 'You already selected your secret character.');
        }
        if (!GUESS_THE_PERSON_CHARACTER_MAP.has(action.characterId)) {
          throw new GuessThePersonRuleError('UNKNOWN_CHARACTER', 'Choose a valid character from the board.');
        }
        const nextPlayers = state.players.map((item, idx) =>
          idx === playerIndex ? { ...item, secretCharacterId: action.characterId } : item,
        );
        const allSelected = nextPlayers.every((item) => item.secretCharacterId !== null);
        const events: GuessThePersonEvent[] = [{ type: 'secret_selected', playerId: action.playerId }];
        if (allSelected) {
          events.push({ type: 'all_secrets_selected', firstPlayerId: nextPlayers[0]!.id });
        }
        return {
          state: {
            ...state,
            players: nextPlayers,
            phase: allSelected ? 'playing' : 'choosing_secret',
            turnStage: 'ask_or_guess',
            currentPlayerIndex: 0,
          },
          events,
        };
      }

      case 'toggle_flip': {
        if (state.phase !== 'playing') {
          throw new GuessThePersonRuleError('INVALID_PHASE', 'You can only flip characters while playing.');
        }
        if (!GUESS_THE_PERSON_CHARACTER_MAP.has(action.characterId)) {
          throw new GuessThePersonRuleError('UNKNOWN_CHARACTER', 'Choose a valid character to flip.');
        }
        const alreadyFlipped = player.flippedIds.includes(action.characterId);
        const nextFlippedIds = alreadyFlipped
          ? player.flippedIds.filter((id) => id !== action.characterId)
          : [...player.flippedIds, action.characterId];
        const nextPlayers = state.players.map((item, idx) =>
          idx === playerIndex ? { ...item, flippedIds: nextFlippedIds } : item,
        );
        const nextStats = alreadyFlipped
          ? state.stats
          : updateStats(state.stats, playerIndex, {
              charactersFlipped: state.stats[playerIndex]!.charactersFlipped + 1,
            });
        return {
          state: {
            ...state,
            players: nextPlayers,
            stats: nextStats,
          },
          events: [{ type: 'character_flipped', playerId: action.playerId, flippedCount: nextFlippedIds.length }],
        };
      }

      case 'ask_question': {
        if (state.phase !== 'playing' || state.turnStage !== 'ask_or_guess') {
          throw new GuessThePersonRuleError('INVALID_PHASE', 'Wait for the current question to be answered.');
        }
        if (playerIndex !== state.currentPlayerIndex) {
          throw new GuessThePersonRuleError('NOT_YOUR_TURN', 'Wait for your turn to ask a question.');
        }
        const trimmed = action.text.trim();
        if (trimmed.length === 0 || trimmed.length > GUESS_THE_PERSON_MAX_QUESTION_LENGTH) {
          throw new GuessThePersonRuleError(
            'INVALID_QUESTION',
            `Questions must be between 1 and ${GUESS_THE_PERSON_MAX_QUESTION_LENGTH} characters.`,
          );
        }
        const questionId = state.nextQuestionId;
        const pendingQuestion = {
          id: questionId,
          askerId: action.playerId,
          text: trimmed,
          answer: null,
        } as const;
        const nextStats = updateStats(state.stats, playerIndex, {
          questionsAsked: state.stats[playerIndex]!.questionsAsked + 1,
        });
        return {
          state: {
            ...state,
            turnStage: 'answer_question',
            pendingQuestion,
            nextQuestionId: questionId + 1,
            stats: nextStats,
          },
          events: [{ type: 'question_asked', questionId, askerId: action.playerId, text: trimmed }],
        };
      }

      case 'answer_question': {
        if (state.phase !== 'playing' || state.turnStage !== 'answer_question' || !state.pendingQuestion) {
          throw new GuessThePersonRuleError('INVALID_PHASE', 'There is no pending question to answer.');
        }
        const responderIndex = 1 - state.currentPlayerIndex;
        if (playerIndex !== responderIndex) {
          throw new GuessThePersonRuleError('NOT_YOUR_TURN', 'Only the other player can answer this question.');
        }
        if (action.answer !== 'yes' && action.answer !== 'no') {
          throw new GuessThePersonRuleError('INVALID_ANSWER', 'Answer with yes or no.');
        }
        const answeredEntry = {
          ...state.pendingQuestion,
          answer: action.answer,
        };
        const nextLog = [...state.questionLog, answeredEntry].slice(-GUESS_THE_PERSON_MAX_QUESTION_LOG);
        const nextPlayerIndex = 1 - state.currentPlayerIndex;
        const nextPlayerId = state.players[nextPlayerIndex]!.id;
        const nextStats = updateStats(state.stats, playerIndex, {
          questionsAnswered: state.stats[playerIndex]!.questionsAnswered + 1,
        });
        return {
          state: {
            ...state,
            turnStage: 'ask_or_guess',
            currentPlayerIndex: nextPlayerIndex,
            pendingQuestion: null,
            questionLog: nextLog,
            turnNumber: state.turnNumber + 1,
            stats: nextStats,
          },
          events: [
            {
              type: 'question_answered',
              questionId: answeredEntry.id,
              responderId: action.playerId,
              answer: action.answer,
              nextPlayerId,
            },
          ],
        };
      }

      case 'guess_person': {
        if (state.phase !== 'playing' || state.turnStage !== 'ask_or_guess') {
          throw new GuessThePersonRuleError('INVALID_PHASE', 'You can only make a final guess on your turn.');
        }
        if (playerIndex !== state.currentPlayerIndex) {
          throw new GuessThePersonRuleError('NOT_YOUR_TURN', 'Wait for your turn to guess the person.');
        }
        if (!GUESS_THE_PERSON_CHARACTER_MAP.has(action.characterId)) {
          throw new GuessThePersonRuleError('UNKNOWN_CHARACTER', 'Choose a valid character to guess.');
        }
        const opponentIndex = 1 - playerIndex;
        const opponent = state.players[opponentIndex]!;
        const actualCharacterId = opponent.secretCharacterId ?? GUESS_THE_PERSON_CHARACTERS[0]!.id;
        const correct = action.characterId === actualCharacterId;
        const winnerId = correct ? player.id : opponent.id;
        const finishReason = correct ? 'correct_guess' : 'wrong_guess';
        const nextStats = correct ? updateStats(state.stats, playerIndex, { correctGuess: 1 }) : state.stats;

        return {
          state: {
            ...state,
            phase: 'finished',
            winnerId,
            finishReason,
            lastGuess: {
              guesserId: action.playerId,
              guessedCharacterId: action.characterId,
              correct,
            },
            stats: nextStats,
          },
          events: [
            {
              type: 'person_guessed',
              guesserId: action.playerId,
              guessedCharacterId: action.characterId,
              correct,
              actualCharacterId,
              winnerId,
            },
            { type: 'game_finished', winnerId, reason: finishReason },
          ],
        };
      }
    }
  },

  isFinished(state: GuessThePersonState): boolean {
    return state.phase === 'finished';
  },

  getPublicView(state: GuessThePersonState, viewerId: string): GuessThePersonPublicView {
    return buildPublicView(state, viewerId);
  },

  getResult(state: GuessThePersonState): GuessThePersonResult | null {
    if (state.phase !== 'finished' || !state.winnerId || !state.finishReason) return null;
    const standings = state.players
      .map((player) => ({
        playerId: player.id,
        placement: player.id === state.winnerId ? 1 : 2,
        won: player.id === state.winnerId,
      }))
      .sort((a, b) => a.placement - b.placement);
    return {
      winnerId: state.winnerId,
      reason: state.finishReason,
      standings,
      stats: state.stats.map((item) => ({ ...item })),
    };
  },
};
