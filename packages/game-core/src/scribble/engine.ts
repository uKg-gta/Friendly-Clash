import type { GameModule, GameTransition, RandomSource } from '../types.js';
import {
  DEFAULT_SCRIBBLE_RULESET,
  SCRIBBLE_MAX_BRUSH_WIDTH,
  SCRIBBLE_MAX_GUESS_LENGTH,
  SCRIBBLE_MAX_GUESS_LOG,
  SCRIBBLE_MAX_PLAYERS,
  SCRIBBLE_MAX_POINTS_PER_STROKE,
  SCRIBBLE_MAX_STROKES_PER_TURN,
  SCRIBBLE_MIN_BRUSH_WIDTH,
  SCRIBBLE_MIN_PLAYERS,
  SCRIBBLE_PALETTE,
  SCRIBBLE_RULESETS,
  ScribbleRuleError,
  type ScribbleAction,
  type ScribbleEvent,
  type ScribbleGuessEntry,
  type ScribbleOptions,
  type ScribblePlayer,
  type ScribblePublicView,
  type ScribbleResult,
  type ScribbleRuleset,
  type ScribbleStanding,
  type ScribbleState,
  type ScribbleStroke,
  type ScribbleStrokePoint,
} from './types.js';
import { pickScribbleWordChoices } from './words.js';

const PALETTE_SET = new Set<string>(SCRIBBLE_PALETTE);

const defaultRng: RandomSource = () => Math.random();

export function isScribbleRuleset(value: string): value is ScribbleRuleset {
  return SCRIBBLE_RULESETS.includes(value as ScribbleRuleset);
}

export function getDefaultScribbleRounds(playerCount: number): number {
  return playerCount <= 5 ? 3 : 2;
}

export function normalizeScribbleText(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, '')
    .replace(/\s+/g, ' ');
}

/** Standard Levenshtein edit distance for close-guess feedback. */
export function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  let prev = Array.from({ length: b.length + 1 }, (_, index) => index);
  let curr = new Array<number>(b.length + 1);

  for (let i = 1; i <= a.length; i += 1) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j]! + 1, curr[j - 1]! + 1, prev[j - 1]! + cost);
    }
    const swap = prev;
    prev = curr;
    curr = swap;
  }

  return prev[b.length]!;
}

export function isCloseScribbleGuess(guess: string, secretWord: string): boolean {
  const normGuess = normalizeScribbleText(guess);
  const normSecret = normalizeScribbleText(secretWord);
  if (normGuess.length < 2 || normGuess === normSecret) return false;
  const maxDistance = normSecret.length <= 5 ? 1 : 2;
  return levenshteinDistance(normGuess, normSecret) <= maxDistance;
}

export function getWordLengthSegments(word: string): readonly number[] {
  return word
    .trim()
    .split(/\s+/)
    .filter((segment) => segment.length > 0)
    .map((segment) => segment.length);
}

export function buildMaskedWord(word: string, revealedIndices: readonly number[]): string {
  const revealed = new Set(revealedIndices);
  const chars: string[] = [];
  for (let index = 0; index < word.length; index += 1) {
    const ch = word[index]!;
    if (ch === ' ') {
      chars.push('  ');
    } else if (revealed.has(index)) {
      chars.push(ch);
    } else {
      chars.push('_');
    }
  }
  return chars.join(' ');
}

function buildHintRevealOrder(word: string, rng: RandomSource): readonly number[] {
  const letterIndices: number[] = [];
  for (let i = 0; i < word.length; i += 1) {
    if (word[i] !== ' ') letterIndices.push(i);
  }
  const shuffled = [...letterIndices];
  for (let i = shuffled.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = shuffled[i]!;
    shuffled[i] = shuffled[j]!;
    shuffled[j] = tmp;
  }
  // Never reveal more than half the letters across progressive hints.
  const maxHints = Math.max(1, Math.min(3, Math.floor(letterIndices.length / 2)));
  return shuffled.slice(0, maxHints);
}

function sanitizeStroke(stroke: ScribbleStroke): ScribbleStroke {
  if (
    !stroke ||
    typeof stroke.id !== 'string' ||
    stroke.id.trim().length === 0 ||
    stroke.id.length > 64 ||
    typeof stroke.color !== 'string' ||
    !PALETTE_SET.has(stroke.color.toLowerCase()) ||
    typeof stroke.width !== 'number' ||
    !Number.isFinite(stroke.width) ||
    stroke.width < SCRIBBLE_MIN_BRUSH_WIDTH ||
    stroke.width > SCRIBBLE_MAX_BRUSH_WIDTH ||
    !Array.isArray(stroke.points) ||
    stroke.points.length === 0 ||
    stroke.points.length > SCRIBBLE_MAX_POINTS_PER_STROKE
  ) {
    throw new ScribbleRuleError('INVALID_STROKE', 'Invalid stroke payload.');
  }

  const points: ScribbleStrokePoint[] = stroke.points.map((point) => {
    if (
      !Array.isArray(point) ||
      point.length !== 2 ||
      typeof point[0] !== 'number' ||
      typeof point[1] !== 'number' ||
      !Number.isFinite(point[0]) ||
      !Number.isFinite(point[1])
    ) {
      throw new ScribbleRuleError('INVALID_STROKE', 'Stroke points must be finite [x, y] pairs.');
    }
    const x = Math.round(Math.max(0, Math.min(1, point[0])) * 1000) / 1000;
    const y = Math.round(Math.max(0, Math.min(1, point[1])) * 1000) / 1000;
    return [x, y] as const;
  });

  return {
    id: stroke.id.trim(),
    color: stroke.color.toLowerCase(),
    width: Math.round(stroke.width * 10) / 10,
    points,
  };
}

export function computeScribbleStandings(state: ScribbleState): readonly ScribbleStanding[] {
  const entries = state.players.map((player, index) => ({
    playerId: player.id,
    score: player.score,
    correctGuesses: state.stats[index]?.correctGuesses ?? 0,
    seat: index,
  }));

  entries.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.correctGuesses !== a.correctGuesses) return b.correctGuesses - a.correctGuesses;
    return a.seat - b.seat;
  });

  return entries.map((entry, index) => ({
    playerId: entry.playerId,
    placement: index + 1,
    score: entry.score,
    correctGuesses: entry.correctGuesses,
  }));
}

function getCurrentDrawer(state: ScribbleState): ScribblePlayer {
  return state.players[state.currentPlayerIndex]!;
}

function buildPublicView(state: ScribbleState, viewerPlayerId: string | null): ScribblePublicView {
  const drawer = getCurrentDrawer(state);
  const isViewerDrawer = viewerPlayerId !== null && viewerPlayerId === drawer.id;
  const revealWord =
    state.phase === 'round_summary' ||
    state.phase === 'finished' ||
    (state.phase === 'drawing' && isViewerDrawer);

  const visibleSecretWord = revealWord ? state.secretWord : null;
  const maskedWord =
    state.secretWord === null
      ? null
      : state.phase === 'round_summary' || state.phase === 'finished'
        ? state.secretWord
        : buildMaskedWord(state.secretWord, state.revealedIndices);

  const guesses: ScribbleGuessEntry[] = state.guesses.map((entry) => {
    if (entry.status === 'correct') {
      return {
        id: entry.id,
        playerId: entry.playerId,
        text: '',
        status: 'correct',
        ...(entry.pointsAwarded !== undefined ? { pointsAwarded: entry.pointsAwarded } : {}),
      };
    }
    if (entry.status === 'close' && entry.playerId !== viewerPlayerId) {
      return {
        id: entry.id,
        playerId: entry.playerId,
        text: '',
        status: 'close',
      };
    }
    return entry;
  });

  return {
    gameId: 'scribble',
    ruleset: state.ruleset,
    phase: state.phase,
    roundNumber: state.roundNumber,
    totalRounds: state.totalRounds,
    turnNumber: state.turnNumber,
    currentPlayerId: drawer.id,
    currentPlayerIndex: state.currentPlayerIndex,
    viewerPlayerId,
    isViewerDrawer,
    players: state.players.map((player, index) => ({
      id: player.id,
      score: player.score,
      hasGuessed: player.hasGuessed,
      roundPoints: player.roundPoints,
      isDrawer: index === state.currentPlayerIndex,
    })),
    wordChoices: state.phase === 'choosing_word' && isViewerDrawer ? state.wordChoices : [],
    secretWord: visibleSecretWord,
    maskedWord,
    wordLengthHint: state.secretWord ? getWordLengthSegments(state.secretWord) : [],
    hintStep: state.hintStep,
    strokes: state.strokes,
    guesses,
    turnEndReason: state.turnEndReason,
    winnerId: state.winnerId,
    standings: computeScribbleStandings(state),
  };
}

export function getScribbleSpectatorView(state: ScribbleState): ScribblePublicView {
  return buildPublicView(state, null);
}

export const scribbleGame: GameModule<
  ScribbleOptions,
  ScribbleState,
  ScribbleAction,
  ScribblePublicView,
  ScribbleResult,
  ScribbleEvent
> = {
  id: 'scribble',
  minPlayers: SCRIBBLE_MIN_PLAYERS,
  maxPlayers: SCRIBBLE_MAX_PLAYERS,

  createInitialState(options: ScribbleOptions): ScribbleState {
    if (options.players.length < SCRIBBLE_MIN_PLAYERS || options.players.length > SCRIBBLE_MAX_PLAYERS) {
      throw new ScribbleRuleError(
        'INVALID_PLAYER_COUNT',
        `Scribble supports ${SCRIBBLE_MIN_PLAYERS} to ${SCRIBBLE_MAX_PLAYERS} players.`,
      );
    }
    const seen = new Set<string>();
    for (const player of options.players) {
      if (seen.has(player.id)) {
        throw new ScribbleRuleError('DUPLICATE_PLAYER', 'Players must have unique IDs.');
      }
      seen.add(player.id);
    }

    const ruleset = options.ruleset ?? DEFAULT_SCRIBBLE_RULESET;
    const rng = options.rng ?? defaultRng;
    const totalRounds = options.totalRounds ?? getDefaultScribbleRounds(options.players.length);
    const wordChoices = pickScribbleWordChoices(ruleset, [], rng);

    return {
      ruleset,
      players: options.players.map((player) => ({
        id: player.id,
        score: 0,
        hasGuessed: false,
        roundPoints: 0,
      })),
      stats: options.players.map(() => ({
        pointsScored: 0,
        correctGuesses: 0,
        wordsDrawn: 0,
        fastGuesses: 0,
      })),
      currentPlayerIndex: 0,
      roundNumber: 1,
      totalRounds,
      turnNumber: 1,
      phase: 'choosing_word',
      wordChoices,
      secretWord: null,
      revealedIndices: [],
      hintRevealOrder: [],
      hintStep: 0,
      strokes: [],
      guesses: [],
      nextGuessId: 1,
      usedWords: [],
      turnEndReason: null,
      winnerId: null,
    };
  },

  getLegalActions(state: ScribbleState, playerId: string): readonly ScribbleAction[] {
    if (state.phase === 'finished') return [];
    const drawer = getCurrentDrawer(state);
    if (state.phase === 'choosing_word') {
      if (playerId !== drawer.id) return [];
      return state.wordChoices.map((_, wordIndex) => ({
        type: 'choose_word',
        playerId,
        wordIndex,
      }));
    }
    if (state.phase === 'round_summary') {
      if (playerId === drawer.id) {
        return [{ type: 'advance_turn', playerId }];
      }
      return [];
    }
    return [];
  },

  applyAction(
    state: ScribbleState,
    action: ScribbleAction,
    rng: RandomSource = defaultRng,
  ): GameTransition<ScribbleState, ScribbleEvent> {
    if (state.phase === 'finished') {
      throw new ScribbleRuleError('MATCH_FINISHED', 'This Scribble match has already finished.');
    }

    const drawer = getCurrentDrawer(state);

    switch (action.type) {
      case 'choose_word': {
        if (state.phase !== 'choosing_word') {
          throw new ScribbleRuleError('INVALID_PHASE', 'Words can only be chosen at the start of a turn.');
        }
        if (action.playerId !== drawer.id) {
          throw new ScribbleRuleError('NOT_DRAWER', 'Only the active drawer can pick the secret word.');
        }
        if (
          !Number.isSafeInteger(action.wordIndex) ||
          action.wordIndex < 0 ||
          action.wordIndex >= state.wordChoices.length
        ) {
          throw new ScribbleRuleError('INVALID_WORD_CHOICE', 'Choose one of the 3 offered words.');
        }

        const chosenWord = state.wordChoices[action.wordIndex]!;
        const hintRevealOrder = buildHintRevealOrder(chosenWord, rng);
        const nextStats = state.stats.map((item, idx) =>
          idx === state.currentPlayerIndex ? { ...item, wordsDrawn: item.wordsDrawn + 1 } : item,
        );

        const nextState: ScribbleState = {
          ...state,
          phase: 'drawing',
          wordChoices: [],
          secretWord: chosenWord,
          revealedIndices: [],
          hintRevealOrder,
          hintStep: 0,
          strokes: [],
          guesses: [],
          usedWords: [...state.usedWords, chosenWord],
          turnEndReason: null,
          stats: nextStats,
        };

        return {
          state: nextState,
          events: [{ type: 'word_chosen', drawerId: drawer.id, wordLength: getWordLengthSegments(chosenWord) }],
        };
      }

      case 'draw_stroke': {
        if (state.phase !== 'drawing') {
          throw new ScribbleRuleError('INVALID_PHASE', 'Drawing is only allowed during the drawing phase.');
        }
        if (action.playerId !== drawer.id) {
          throw new ScribbleRuleError('NOT_DRAWER', 'Only the active drawer can draw on the canvas.');
        }
        if (state.strokes.length >= SCRIBBLE_MAX_STROKES_PER_TURN) {
          throw new ScribbleRuleError('STROKE_LIMIT_REACHED', 'Maximum strokes reached for this turn.');
        }

        const stroke = sanitizeStroke(action.stroke);
        const nextState: ScribbleState = {
          ...state,
          strokes: [...state.strokes, stroke],
        };
        return {
          state: nextState,
          events: [{ type: 'stroke_added', drawerId: drawer.id, strokeId: stroke.id }],
        };
      }

      case 'undo_stroke': {
        if (state.phase !== 'drawing') {
          throw new ScribbleRuleError('INVALID_PHASE', 'Undo is only allowed during the drawing phase.');
        }
        if (action.playerId !== drawer.id) {
          throw new ScribbleRuleError('NOT_DRAWER', 'Only the active drawer can undo strokes.');
        }
        if (state.strokes.length === 0) {
          return { state, events: [] };
        }
        const nextState: ScribbleState = {
          ...state,
          strokes: state.strokes.slice(0, -1),
        };
        return {
          state: nextState,
          events: [{ type: 'stroke_undone', drawerId: drawer.id }],
        };
      }

      case 'clear_canvas': {
        if (state.phase !== 'drawing') {
          throw new ScribbleRuleError('INVALID_PHASE', 'Clear canvas is only allowed during the drawing phase.');
        }
        if (action.playerId !== drawer.id) {
          throw new ScribbleRuleError('NOT_DRAWER', 'Only the active drawer can clear the canvas.');
        }
        if (state.strokes.length === 0) {
          return { state, events: [] };
        }
        const nextState: ScribbleState = {
          ...state,
          strokes: [],
        };
        return {
          state: nextState,
          events: [{ type: 'canvas_cleared', drawerId: drawer.id }],
        };
      }

      case 'submit_guess': {
        if (state.phase !== 'drawing' || !state.secretWord) {
          throw new ScribbleRuleError('INVALID_PHASE', 'Guesses are only accepted while someone is drawing.');
        }
        if (action.playerId === drawer.id) {
          throw new ScribbleRuleError('DRAWER_CANNOT_GUESS', 'The active drawer cannot submit guesses.');
        }
        const playerIndex = state.players.findIndex((player) => player.id === action.playerId);
        if (playerIndex === -1) {
          throw new ScribbleRuleError('NOT_ALLOWED', 'Only seated players can guess.');
        }
        if (state.players[playerIndex]!.hasGuessed) {
          throw new ScribbleRuleError('ALREADY_GUESSED', 'You already guessed the word this turn.');
        }

        const rawText = action.text.trim();
        if (rawText.length === 0 || rawText.length > SCRIBBLE_MAX_GUESS_LENGTH) {
          throw new ScribbleRuleError('INVALID_GUESS', 'Guess must be 1 to 64 characters.');
        }

        const normGuess = normalizeScribbleText(rawText);
        const normSecret = normalizeScribbleText(state.secretWord);
        if (normGuess.length === 0) {
          throw new ScribbleRuleError('INVALID_GUESS', 'Guess must contain letters or numbers.');
        }

        if (normGuess === normSecret) {
          const ratio = Math.max(0, Math.min(1, action.timeRemainingRatio ?? 0.5));
          const alreadyGuessedCount = state.players.filter(
            (p, idx) => idx !== state.currentPlayerIndex && p.hasGuessed,
          ).length;
          const isFirstGuesser = alreadyGuessedCount === 0;
          const pointsAwarded = Math.round(100 + 200 * ratio) + (isFirstGuesser ? 50 : 0);
          const nonDrawerCount = Math.max(1, state.players.length - 1);
          const drawerBonus = Math.max(25, Math.round(240 / nonDrawerCount));

          const nextPlayers = state.players.map((player, idx) => {
            if (idx === playerIndex) {
              return {
                ...player,
                score: player.score + pointsAwarded,
                hasGuessed: true,
                roundPoints: player.roundPoints + pointsAwarded,
              };
            }
            if (idx === state.currentPlayerIndex) {
              return {
                ...player,
                score: player.score + drawerBonus,
                roundPoints: player.roundPoints + drawerBonus,
              };
            }
            return player;
          });

          const nextStats = state.stats.map((item, idx) => {
            if (idx === playerIndex) {
              return {
                ...item,
                pointsScored: item.pointsScored + pointsAwarded,
                correctGuesses: item.correctGuesses + 1,
                fastGuesses: item.fastGuesses + (ratio >= 0.6 ? 1 : 0),
              };
            }
            if (idx === state.currentPlayerIndex) {
              return {
                ...item,
                pointsScored: item.pointsScored + drawerBonus,
              };
            }
            return item;
          });

          const guessEntry: ScribbleGuessEntry = {
            id: state.nextGuessId,
            playerId: action.playerId,
            text: '',
            status: 'correct',
            pointsAwarded,
          };
          const nextGuesses = [...state.guesses, guessEntry].slice(-SCRIBBLE_MAX_GUESS_LOG);
          const allGuessed = nextPlayers.every((player, idx) => idx === state.currentPlayerIndex || player.hasGuessed);

          const events: ScribbleEvent[] = [
            {
              type: 'word_guessed',
              playerId: action.playerId,
              pointsAwarded,
              drawerBonus,
              isFirstGuesser,
            },
          ];

          if (allGuessed) {
            events.push({
              type: 'turn_ended',
              drawerId: drawer.id,
              word: state.secretWord,
              reason: 'all_guessed',
            });
          }

          return {
            state: {
              ...state,
              players: nextPlayers,
              stats: nextStats,
              guesses: nextGuesses,
              nextGuessId: state.nextGuessId + 1,
              phase: allGuessed ? 'round_summary' : 'drawing',
              turnEndReason: allGuessed ? 'all_guessed' : null,
            },
            events,
          };
        }

        const isClose = isCloseScribbleGuess(rawText, state.secretWord);
        const status: 'close' | 'wrong' = isClose ? 'close' : 'wrong';
        const guessEntry: ScribbleGuessEntry = {
          id: state.nextGuessId,
          playerId: action.playerId,
          text: rawText,
          status,
        };

        return {
          state: {
            ...state,
            guesses: [...state.guesses, guessEntry].slice(-SCRIBBLE_MAX_GUESS_LOG),
            nextGuessId: state.nextGuessId + 1,
          },
          events: [{ type: 'guess_submitted', playerId: action.playerId, status }],
        };
      }

      case 'reveal_hint': {
        if (state.phase !== 'drawing' || !state.secretWord) {
          return { state, events: [] };
        }
        if (state.hintStep >= state.hintRevealOrder.length) {
          return { state, events: [] };
        }
        const nextIndex = state.hintRevealOrder[state.hintStep]!;
        const nextHintStep = state.hintStep + 1;
        return {
          state: {
            ...state,
            revealedIndices: [...state.revealedIndices, nextIndex],
            hintStep: nextHintStep,
          },
          events: [{ type: 'hint_revealed', hintStep: nextHintStep }],
        };
      }

      case 'end_turn': {
        if (state.phase !== 'drawing' || !state.secretWord) {
          throw new ScribbleRuleError('INVALID_PHASE', 'Can only end a turn during the drawing phase.');
        }
        return {
          state: {
            ...state,
            phase: 'round_summary',
            turnEndReason: action.reason,
          },
          events: [
            {
              type: 'turn_ended',
              drawerId: drawer.id,
              word: state.secretWord,
              reason: action.reason,
            },
          ],
        };
      }

      case 'advance_turn': {
        if (state.phase !== 'round_summary') {
          throw new ScribbleRuleError('INVALID_PHASE', 'Can only advance turn from the round summary.');
        }
        const totalTurns = state.players.length * state.totalRounds;
        if (state.turnNumber >= totalTurns) {
          const standings = computeScribbleStandings(state);
          const winnerId = standings[0]!.playerId;
          return {
            state: {
              ...state,
              phase: 'finished',
              winnerId,
            },
            events: [{ type: 'match_finished', winnerId }],
          };
        }

        const nextPlayerIndex = (state.currentPlayerIndex + 1) % state.players.length;
        const nextTurnNumber = state.turnNumber + 1;
        const nextRoundNumber = Math.floor((nextTurnNumber - 1) / state.players.length) + 1;
        const nextDrawer = state.players[nextPlayerIndex]!;
        const nextWordChoices = pickScribbleWordChoices(state.ruleset, state.usedWords, rng);

        const resetPlayers = state.players.map((player) => ({
          ...player,
          hasGuessed: false,
          roundPoints: 0,
        }));

        return {
          state: {
            ...state,
            players: resetPlayers,
            currentPlayerIndex: nextPlayerIndex,
            roundNumber: nextRoundNumber,
            turnNumber: nextTurnNumber,
            phase: 'choosing_word',
            wordChoices: nextWordChoices,
            secretWord: null,
            revealedIndices: [],
            hintRevealOrder: [],
            hintStep: 0,
            strokes: [],
            guesses: [],
            turnEndReason: null,
          },
          events: [
            {
              type: 'turn_started',
              drawerId: nextDrawer.id,
              roundNumber: nextRoundNumber,
              turnNumber: nextTurnNumber,
            },
          ],
        };
      }
    }
  },

  getPublicView(state: ScribbleState, playerId: string): ScribblePublicView {
    return buildPublicView(state, playerId);
  },

  isFinished(state: ScribbleState): boolean {
    return state.phase === 'finished';
  },

  getResult(state: ScribbleState): ScribbleResult | null {
    if (state.phase !== 'finished' || !state.winnerId) return null;
    return {
      winnerId: state.winnerId,
      standings: computeScribbleStandings(state),
      stats: state.players.map((player, index) => ({
        playerId: player.id,
        ...(state.stats[index] ?? { pointsScored: 0, correctGuesses: 0, wordsDrawn: 0, fastGuesses: 0 }),
      })),
    };
  },
};
