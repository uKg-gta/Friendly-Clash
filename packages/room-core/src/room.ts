import {
  CARROM_RULESETS,
  CONVERSATION_CARDS_RULESETS,
  CarromRuleError,
  ConversationCardsRuleError,
  DARTS_PER_TURN,
  DARTS_RULESETS,
  DEFAULT_CONVERSATION_INTENSITY,
  DEFAULT_CONVERSATION_PACK,
  DEFAULT_CONVERSATION_RULESET,
  DEFAULT_DARTS_RULESET,
  DEFAULT_PEN_FIGHT_RULESET,
  DEFAULT_TRUTH_OR_DARE_INTENSITY,
  DartsRuleError,
  GUESS_THE_PERSON_CHARACTERS,
  GUESS_THE_PERSON_QUICK_QUESTIONS,
  GUESS_THE_PERSON_RULESETS,
  GuessThePersonRuleError,
  LUDO_PLAYER_COLORS,
  LUDO_RULESETS,
  LudoRuleError,
  PEN_FIGHT_RULESETS,
  PenFightRuleError,
  SCRIBBLE_RULESETS,
  ScribbleRuleError,
  TRUTH_OR_DARE_RULESETS,
  TruthOrDareRuleError,
  UnoRuleError,
  carromGame,
  conversationCardsGame,
  dartsGame,
  findNearestValidStrikerPosition,
  getBaselineSide,
  getCarromSpectatorView,
  getConversationCardsSpectatorView,
  getDartsSpectatorView,
  getGuessThePersonActivePlayerId,
  getGuessThePersonSpectatorView,
  getLudoSpectatorView,
  getPenFightSpectatorView,
  getScribbleSpectatorView,
  getTruthOrDareActivePlayerId,
  getTruthOrDareSpectatorView,
  getUnoSpectatorView,
  guessThePersonGame,
  isConversationIntensityFilter,
  isConversationPackId,
  isDartsRuleset,
  isTruthOrDareIntensityFilter,
  ludoGame,
  penFightGame,
  scribbleGame,
  truthOrDareGame,
  unoGame,
  type CarromRuleset,
  type CarromState,
  type ConversationCardsAction,
  type ConversationCardsRuleset,
  type ConversationCardsState,
  type ConversationIntensityFilter,
  type ConversationPackId,
  type DartsRuleset,
  type DartsState,
  type GuessThePersonAction,
  type GuessThePersonRuleset,
  type GuessThePersonState,
  type LudoAction,
  type LudoRuleset,
  type LudoState,
  type PenFightAction,
  type PenFightRuleset,
  type PenFightState,
  type RandomSource,
  type ScribbleAction,
  type ScribbleRuleset,
  type ScribbleState,
  type TruthOrDareAction,
  type TruthOrDareIntensityFilter,
  type TruthOrDareRuleset,
  type TruthOrDareState,
  type UnoAction,
  type UnoState,
} from '@friendly-clash/game-core';
import type {
  GameId,
  LobbyPlayer,
  LobbyView,
  PlayerIdentity,
  PlayerLimit,
  RoomAlarmResult,
  RoomGameAction,
  RoomGameEvent,
  RoomGameState,
  RoomPublicView,
  RoomRuleset,
  RoomSnapshot,
  TurnTimerSeconds,
} from './types.js';
import { GAME_IDS, RoomRuleError } from './types.js';
import { createSocialState } from './social.js';

export const DEFAULT_RECONNECT_GRACE_MS = 120_000;
export const DEFAULT_GAME_ID: GameId = 'ludo';
export const DEFAULT_MAX_PLAYERS: PlayerLimit = 4;
export const DEFAULT_TURN_TIMER_SECONDS: TurnTimerSeconds = 60;
export const DEFAULT_RULESET: RoomRuleset = 'classic';
export const DEFAULT_ALLOW_SPECTATORS = true;

const LUDO_PLAYER_LIMITS = [2, 3, 4] as const;
const CARROM_PLAYER_LIMITS = [2, 4] as const;
const UNO_PLAYER_LIMITS = [2, 3, 4, 5, 6, 7, 8, 9, 10] as const;
const CONVERSATION_PLAYER_LIMITS = [2, 3, 4, 5, 6, 7, 8, 9, 10] as const;
const SCRIBBLE_PLAYER_LIMITS = [2, 3, 4, 5, 6, 7, 8, 9, 10] as const;
const GUESS_THE_PERSON_PLAYER_LIMITS = [2] as const;
const DARTS_PLAYER_LIMITS = [2] as const;
const TRUTH_OR_DARE_PLAYER_LIMITS = [2, 3, 4, 5, 6, 7, 8, 9, 10] as const;
const PEN_FIGHT_PLAYER_LIMITS = [2, 3, 4] as const;
const TURN_TIMER_OPTIONS = [0, 30, 45, 60, 90] as const;
export const SCRIBBLE_CHOOSE_WORD_MS = 15_000;
export const SCRIBBLE_ROUND_SUMMARY_MS = 6_000;

export function getRoomGameId(snapshot: Pick<RoomSnapshot, 'gameId'>): GameId {
  if (snapshot.gameId === 'uno') return 'uno';
  if (snapshot.gameId === 'carrom') return 'carrom';
  if (snapshot.gameId === 'conversation_cards') return 'conversation_cards';
  if (snapshot.gameId === 'scribble') return 'scribble';
  if (snapshot.gameId === 'guess_the_person') return 'guess_the_person';
  if (snapshot.gameId === 'darts') return 'darts';
  if (snapshot.gameId === 'truth_or_dare') return 'truth_or_dare';
  if (snapshot.gameId === 'pen_fight') return 'pen_fight';
  return 'ludo';
}

export function isUnoGameState(state: RoomGameState | null): state is UnoState {
  return Boolean(state && 'hands' in state && 'discardPile' in state);
}

export function isCarromGameState(state: RoomGameState | null): state is CarromState {
  return Boolean(state && 'pieces' in state && 'queenState' in state);
}

export function isConversationCardsGameState(state: RoomGameState | null): state is ConversationCardsState {
  return Boolean(state && 'deck' in state && 'packId' in state && 'currentSpeakerIndex' in state);
}

export function isScribbleGameState(state: RoomGameState | null): state is ScribbleState {
  return Boolean(state && 'strokes' in state && 'wordChoices' in state && 'hintRevealOrder' in state);
}

export function isGuessThePersonGameState(state: RoomGameState | null): state is GuessThePersonState {
  return Boolean(state && 'turnStage' in state && 'questionLog' in state);
}

export function isDartsGameState(state: RoomGameState | null): state is DartsState {
  return Boolean(state && 'dartsLeftInTurn' in state && 'currentTurnThrows' in state);
}

export function isTruthOrDareGameState(state: RoomGameState | null): state is TruthOrDareState {
  return Boolean(state && 'truthDeck' in state && 'dareDeck' in state && 'consecutiveTruthsByPlayer' in state);
}

export function isPenFightGameState(state: RoomGameState | null): state is PenFightState {
  return Boolean(state && 'pens' in state && 'targetWins' in state);
}

export function isLudoGameState(state: RoomGameState | null): state is LudoState {
  return Boolean(state && 'tokens' in state);
}

function isValidPlayerLimit(gameId: GameId, maxPlayers: number): maxPlayers is PlayerLimit {
  const limits: readonly number[] =
    gameId === 'uno'
      ? UNO_PLAYER_LIMITS
      : gameId === 'carrom'
        ? CARROM_PLAYER_LIMITS
        : gameId === 'conversation_cards'
          ? CONVERSATION_PLAYER_LIMITS
          : gameId === 'scribble'
            ? SCRIBBLE_PLAYER_LIMITS
            : gameId === 'guess_the_person'
              ? GUESS_THE_PERSON_PLAYER_LIMITS
              : gameId === 'darts'
                ? DARTS_PLAYER_LIMITS
                : gameId === 'truth_or_dare'
                  ? TRUTH_OR_DARE_PLAYER_LIMITS
                  : gameId === 'pen_fight'
                    ? PEN_FIGHT_PLAYER_LIMITS
                    : LUDO_PLAYER_LIMITS;
  return limits.includes(maxPlayers);
}

function isValidRuleset(gameId: GameId, ruleset: RoomRuleset): boolean {
  if (gameId === 'carrom') return CARROM_RULESETS.includes(ruleset as CarromRuleset);
  if (gameId === 'conversation_cards') {
    return CONVERSATION_CARDS_RULESETS.includes(ruleset as ConversationCardsRuleset);
  }
  if (gameId === 'scribble') {
    return SCRIBBLE_RULESETS.includes(ruleset as ScribbleRuleset);
  }
  if (gameId === 'guess_the_person') {
    return GUESS_THE_PERSON_RULESETS.includes(ruleset as GuessThePersonRuleset);
  }
  if (gameId === 'darts') {
    return DARTS_RULESETS.includes(ruleset as DartsRuleset);
  }
  if (gameId === 'truth_or_dare') {
    return TRUTH_OR_DARE_RULESETS.includes(ruleset as TruthOrDareRuleset);
  }
  if (gameId === 'pen_fight') {
    return PEN_FIGHT_RULESETS.includes(ruleset as PenFightRuleset);
  }
  return LUDO_RULESETS.includes(ruleset as LudoRuleset);
}

function defaultRulesetForGame(gameId: GameId): RoomRuleset {
  if (gameId === 'conversation_cards') return DEFAULT_CONVERSATION_RULESET;
  if (gameId === 'darts') return DEFAULT_DARTS_RULESET;
  if (gameId === 'truth_or_dare') return 'round_robin';
  if (gameId === 'pen_fight') return DEFAULT_PEN_FIGHT_RULESET;
  return DEFAULT_RULESET;
}

export function createRoomSnapshot(input: {
  readonly roomCode: string;
  readonly host: PlayerIdentity;
  readonly matchId?: string;
  readonly gameId?: GameId;
  readonly maxPlayers?: PlayerLimit;
  readonly turnTimerSeconds?: TurnTimerSeconds;
  readonly ruleset?: RoomRuleset;
  readonly allowSpectators?: boolean;
  readonly packId?: ConversationPackId;
  readonly intensity?: ConversationIntensityFilter;
  readonly todIntensity?: TruthOrDareIntensityFilter;
}): RoomSnapshot {
  const gameId = input.gameId ?? DEFAULT_GAME_ID;
  const isConversation = gameId === 'conversation_cards';
  const isTruthOrDare = gameId === 'truth_or_dare';
  const isSocialNoTimer = isConversation || isTruthOrDare;
  const isTwoPlayerOnly = gameId === 'guess_the_person' || gameId === 'darts';
  const maxPlayers = input.maxPlayers ?? (isConversation || isTwoPlayerOnly ? 2 : DEFAULT_MAX_PLAYERS);
  const turnTimerSeconds: TurnTimerSeconds = isSocialNoTimer
    ? 0
    : (input.turnTimerSeconds ?? DEFAULT_TURN_TIMER_SECONDS);
  const ruleset = input.ruleset ?? defaultRulesetForGame(gameId);
  const allowSpectators = input.allowSpectators ?? (isSocialNoTimer ? false : DEFAULT_ALLOW_SPECTATORS);
  const packId = isConversation ? (input.packId ?? DEFAULT_CONVERSATION_PACK) : undefined;
  const intensity = isConversation ? (input.intensity ?? DEFAULT_CONVERSATION_INTENSITY) : undefined;
  const todIntensity = isTruthOrDare ? (input.todIntensity ?? DEFAULT_TRUTH_OR_DARE_INTENSITY) : undefined;

  if (
    !GAME_IDS.includes(gameId) ||
    !isValidPlayerLimit(gameId, maxPlayers) ||
    !TURN_TIMER_OPTIONS.includes(turnTimerSeconds) ||
    !isValidRuleset(gameId, ruleset) ||
    typeof allowSpectators !== 'boolean' ||
    (packId !== undefined && !isConversationPackId(packId)) ||
    (intensity !== undefined && !isConversationIntensityFilter(intensity)) ||
    (todIntensity !== undefined && !isTruthOrDareIntensityFilter(todIntensity))
  ) {
    throw new RoomRuleError('INVALID_ROOM_OPTIONS', 'Choose valid room options.');
  }
  const host: LobbyPlayer = {
    ...input.host,
    color: LUDO_PLAYER_COLORS[0],
    ready: false,
    connected: false,
  };

  return {
    matchId: input.matchId ?? '00000000-0000-4000-8000-000000000000',
    gameId,
    startedAt: null,
    endedAt: null,
    roomCode: input.roomCode,
    hostUserId: input.host.userId,
    phase: 'lobby',
    players: [host],
    maxPlayers,
    turnTimerSeconds,
    ruleset,
    allowSpectators,
    ...(packId !== undefined ? { packId } : {}),
    ...(intensity !== undefined ? { intensity } : {}),
    ...(todIntensity !== undefined ? { todIntensity } : {}),
    gameState: null,
    offlineUntil: {},
    turnDeadlineAt: null,
    social: createSocialState(),
  };
}

export function getLobbyView(snapshot: RoomSnapshot): LobbyView {
  const gameId = getRoomGameId(snapshot);
  return {
    gameId,
    roomCode: snapshot.roomCode,
    hostUserId: snapshot.hostUserId || null,
    phase: snapshot.phase,
    players: snapshot.players.map((player) => ({ ...player })),
    maxPlayers: snapshot.maxPlayers,
    turnTimerSeconds: snapshot.turnTimerSeconds,
    ruleset: snapshot.ruleset ?? defaultRulesetForGame(gameId),
    allowSpectators:
      snapshot.allowSpectators ??
      (gameId === 'conversation_cards' || gameId === 'truth_or_dare' ? false : DEFAULT_ALLOW_SPECTATORS),
    ...(snapshot.packId !== undefined ? { packId: snapshot.packId } : {}),
    ...(snapshot.intensity !== undefined ? { intensity: snapshot.intensity } : {}),
    ...(snapshot.todIntensity !== undefined ? { todIntensity: snapshot.todIntensity } : {}),
  };
}

export function getCurrentPlayerId(state: RoomGameState | null): string | null {
  if (!state) return null;
  if (isConversationCardsGameState(state)) {
    return state.ruleset === 'round_robin' ? (state.players[state.currentSpeakerIndex]?.id ?? null) : null;
  }
  if (isGuessThePersonGameState(state)) {
    return getGuessThePersonActivePlayerId(state);
  }
  if (isTruthOrDareGameState(state)) {
    return state.phase === 'finished' ? null : getTruthOrDareActivePlayerId(state);
  }
  return state.players[state.currentPlayerIndex]?.id ?? null;
}

export function getPlayerPublicView(snapshot: RoomSnapshot, userId: string): RoomPublicView | null {
  if (!snapshot.gameState) return null;
  if (isUnoGameState(snapshot.gameState)) {
    return unoGame.getPublicView(snapshot.gameState, userId);
  }
  if (isCarromGameState(snapshot.gameState)) {
    return carromGame.getPublicView(snapshot.gameState, userId);
  }
  if (isConversationCardsGameState(snapshot.gameState)) {
    return conversationCardsGame.getPublicView(snapshot.gameState, userId);
  }
  if (isScribbleGameState(snapshot.gameState)) {
    return scribbleGame.getPublicView(snapshot.gameState, userId);
  }
  if (isGuessThePersonGameState(snapshot.gameState)) {
    return guessThePersonGame.getPublicView(snapshot.gameState, userId);
  }
  if (isDartsGameState(snapshot.gameState)) {
    return dartsGame.getPublicView(snapshot.gameState, userId);
  }
  if (isTruthOrDareGameState(snapshot.gameState)) {
    return truthOrDareGame.getPublicView(snapshot.gameState, userId);
  }
  if (isPenFightGameState(snapshot.gameState)) {
    return penFightGame.getPublicView(snapshot.gameState, userId);
  }
  return ludoGame.getPublicView(snapshot.gameState, userId);
}

/** Public match snapshot for a non-player; legal actions and private hands are always empty. */
export function getSpectatorPublicView(snapshot: RoomSnapshot, userId: string): RoomPublicView | null {
  if (!snapshot.gameState) return null;
  if (isUnoGameState(snapshot.gameState)) {
    return getUnoSpectatorView(snapshot.gameState);
  }
  if (isCarromGameState(snapshot.gameState)) {
    return getCarromSpectatorView(snapshot.gameState);
  }
  if (isConversationCardsGameState(snapshot.gameState)) {
    return getConversationCardsSpectatorView(snapshot.gameState);
  }
  if (isScribbleGameState(snapshot.gameState)) {
    return getScribbleSpectatorView(snapshot.gameState);
  }
  if (isGuessThePersonGameState(snapshot.gameState)) {
    return getGuessThePersonSpectatorView(snapshot.gameState);
  }
  if (isDartsGameState(snapshot.gameState)) {
    return getDartsSpectatorView(snapshot.gameState);
  }
  if (isTruthOrDareGameState(snapshot.gameState)) {
    return getTruthOrDareSpectatorView(snapshot.gameState);
  }
  if (isPenFightGameState(snapshot.gameState)) {
    return getPenFightSpectatorView(snapshot.gameState);
  }
  return getLudoSpectatorView(snapshot.gameState, userId);
}

function requireLobby(snapshot: RoomSnapshot): void {
  if (snapshot.phase !== 'lobby') {
    throw new RoomRuleError('NOT_IN_LOBBY', 'This action is only available in the lobby.');
  }
}

function requirePlayer(snapshot: RoomSnapshot, userId: string): LobbyPlayer {
  const player = snapshot.players.find((item) => item.userId === userId);
  if (!player) {
    throw new RoomRuleError('NOT_ROOM_PLAYER', 'You are not a player in this room.');
  }
  return player;
}

function requireHost(snapshot: RoomSnapshot, userId: string): void {
  requirePlayer(snapshot, userId);
  if (snapshot.hostUserId !== userId) {
    throw new RoomRuleError('NOT_ROOM_HOST', 'Only the room host can change room options or start the match.');
  }
}

function removeLobbyPlayer(snapshot: RoomSnapshot, userId: string): RoomSnapshot {
  const players = snapshot.players.filter((player) => player.userId !== userId);
  const hostUserId = snapshot.hostUserId === userId ? (players[0]?.userId ?? '') : snapshot.hostUserId;
  const offlineUntil = { ...snapshot.offlineUntil };
  delete offlineUntil[userId];

  return { ...snapshot, players, hostUserId, offlineUntil };
}

function getScribbleNextHintAt(snapshot: RoomSnapshot): number | null {
  if (
    snapshot.phase !== 'playing' ||
    !isScribbleGameState(snapshot.gameState) ||
    snapshot.gameState.phase !== 'drawing' ||
    snapshot.turnDeadlineAt === null ||
    snapshot.turnTimerSeconds === 0
  ) {
    return null;
  }
  const state = snapshot.gameState;
  if (state.hintStep >= state.hintRevealOrder.length || state.hintStep >= 2) {
    return null;
  }
  const drawDurationMs = snapshot.turnTimerSeconds * 1_000;
  const remainingFraction = state.hintStep === 0 ? 0.5 : 0.25;
  return snapshot.turnDeadlineAt - Math.round(drawDurationMs * remainingFraction);
}

function withTurnDeadline(snapshot: RoomSnapshot, now: number): RoomSnapshot {
  const gameId = getRoomGameId(snapshot);
  if (
    gameId === 'conversation_cards' ||
    gameId === 'truth_or_dare' ||
    isConversationCardsGameState(snapshot.gameState) ||
    isTruthOrDareGameState(snapshot.gameState)
  ) {
    return { ...snapshot, turnDeadlineAt: null };
  }
  if (isScribbleGameState(snapshot.gameState)) {
    if (snapshot.phase !== 'playing') return { ...snapshot, turnDeadlineAt: null };
    if (snapshot.gameState.phase === 'round_summary') {
      return { ...snapshot, turnDeadlineAt: now + SCRIBBLE_ROUND_SUMMARY_MS };
    }
    if (snapshot.turnTimerSeconds === 0) return { ...snapshot, turnDeadlineAt: null };
    if (snapshot.gameState.phase === 'choosing_word') {
      return { ...snapshot, turnDeadlineAt: now + SCRIBBLE_CHOOSE_WORD_MS };
    }
    return { ...snapshot, turnDeadlineAt: now + snapshot.turnTimerSeconds * 1_000 };
  }
  const playerId = getCurrentPlayerId(snapshot.gameState);
  if (snapshot.phase !== 'playing' || snapshot.turnTimerSeconds === 0 || !playerId) {
    return { ...snapshot, turnDeadlineAt: null };
  }
  return { ...snapshot, turnDeadlineAt: now + snapshot.turnTimerSeconds * 1_000 };
}

/** Connect or restore a player. Active socket detection is supplied by the transport adapter. */
export function connectPlayer(
  snapshot: RoomSnapshot,
  identity: PlayerIdentity,
  now: number,
  hasActiveSocket: boolean,
): RoomSnapshot {
  let next = snapshot;
  const current = next.players.find((player) => player.userId === identity.userId);
  const offlineDeadline = next.offlineUntil[identity.userId];
  const expired = current && typeof offlineDeadline === 'number' && offlineDeadline > 0 && offlineDeadline <= now;

  if (expired && current) {
    if (next.phase === 'lobby') {
      next = removeLobbyPlayer(next, identity.userId);
    } else {
      throw new RoomRuleError('RECONNECT_EXPIRED', 'Your room reconnection window has expired.');
    }
  }

  const existing = next.players.find((player) => player.userId === identity.userId);
  if (existing) {
    if (existing.connected && hasActiveSocket) {
      throw new RoomRuleError('PLAYER_ALREADY_CONNECTED', 'This account is already connected to the room.');
    }
    return {
      ...next,
      players: next.players.map((player) =>
        player.userId === identity.userId ? { ...player, connected: true } : player,
      ),
      offlineUntil: Object.fromEntries(Object.entries(next.offlineUntil).filter(([id]) => id !== identity.userId)),
    };
  }

  if (next.phase !== 'lobby') {
    throw new RoomRuleError('MATCH_ALREADY_STARTED', 'This match has already started.');
  }
  if (next.players.length >= next.maxPlayers) {
    throw new RoomRuleError('ROOM_FULL', 'This room has no free seats.');
  }

  const gameId = getRoomGameId(next);
  const color =
    gameId === 'uno' || gameId === 'conversation_cards' || gameId === 'scribble' || gameId === 'truth_or_dare'
      ? LUDO_PLAYER_COLORS[next.players.length % LUDO_PLAYER_COLORS.length]!
      : LUDO_PLAYER_COLORS.find((candidate) => !next.players.some((player) => player.color === candidate));
  if (!color) {
    throw new RoomRuleError('ROOM_FULL', 'This room has no free seats.');
  }

  return {
    ...next,
    hostUserId: next.hostUserId || identity.userId,
    players: [...next.players, { ...identity, color, ready: false, connected: true }],
  };
}

export function disconnectPlayer(
  snapshot: RoomSnapshot,
  userId: string,
  now: number,
  anotherSocketConnected: boolean,
  reconnectGraceMs = DEFAULT_RECONNECT_GRACE_MS,
): RoomSnapshot {
  if (anotherSocketConnected || !snapshot.players.some((player) => player.userId === userId)) return snapshot;
  return {
    ...snapshot,
    players: snapshot.players.map((player) => (player.userId === userId ? { ...player, connected: false } : player)),
    offlineUntil: { ...snapshot.offlineUntil, [userId]: now + reconnectGraceMs },
  };
}

export function setPlayerReady(snapshot: RoomSnapshot, userId: string, ready: boolean): RoomSnapshot {
  requireLobby(snapshot);
  requirePlayer(snapshot, userId);
  return {
    ...snapshot,
    players: snapshot.players.map((player) => (player.userId === userId ? { ...player, ready } : player)),
  };
}

export function setRoomOptions(
  snapshot: RoomSnapshot,
  userId: string,
  maxPlayers: number,
  turnTimerSeconds: number,
  options?: {
    readonly ruleset?: RoomRuleset;
    readonly allowSpectators?: boolean;
    readonly packId?: ConversationPackId;
    readonly intensity?: ConversationIntensityFilter;
    readonly todIntensity?: TruthOrDareIntensityFilter;
  },
): RoomSnapshot {
  requireLobby(snapshot);
  requireHost(snapshot, userId);

  const gameId = getRoomGameId(snapshot);
  const isConversation = gameId === 'conversation_cards';
  const isTruthOrDare = gameId === 'truth_or_dare';
  const isSocialNoTimer = isConversation || isTruthOrDare;
  const nextRuleset = options?.ruleset ?? snapshot.ruleset ?? defaultRulesetForGame(gameId);
  const nextAllowSpectators =
    options?.allowSpectators ?? snapshot.allowSpectators ?? (isSocialNoTimer ? false : DEFAULT_ALLOW_SPECTATORS);
  const nextTurnTimer: number = isSocialNoTimer ? 0 : turnTimerSeconds;
  const nextPackId = isConversation ? (options?.packId ?? snapshot.packId ?? DEFAULT_CONVERSATION_PACK) : undefined;
  const nextIntensity = isConversation
    ? (options?.intensity ?? snapshot.intensity ?? DEFAULT_CONVERSATION_INTENSITY)
    : undefined;
  const nextTodIntensity = isTruthOrDare
    ? (options?.todIntensity ?? snapshot.todIntensity ?? DEFAULT_TRUTH_OR_DARE_INTENSITY)
    : undefined;

  if (
    !isValidPlayerLimit(gameId, maxPlayers) ||
    maxPlayers < snapshot.players.length ||
    !TURN_TIMER_OPTIONS.includes(nextTurnTimer as TurnTimerSeconds) ||
    !isValidRuleset(gameId, nextRuleset) ||
    typeof nextAllowSpectators !== 'boolean' ||
    (nextPackId !== undefined && !isConversationPackId(nextPackId)) ||
    (nextIntensity !== undefined && !isConversationIntensityFilter(nextIntensity)) ||
    (nextTodIntensity !== undefined && !isTruthOrDareIntensityFilter(nextTodIntensity))
  ) {
    throw new RoomRuleError(
      'INVALID_ROOM_OPTIONS',
      'Choose a valid player limit, turn timer, ruleset, and spectator setting.',
    );
  }

  return {
    ...snapshot,
    maxPlayers,
    turnTimerSeconds: nextTurnTimer as TurnTimerSeconds,
    ruleset: nextRuleset,
    allowSpectators: nextAllowSpectators,
    ...(nextPackId !== undefined ? { packId: nextPackId } : {}),
    ...(nextIntensity !== undefined ? { intensity: nextIntensity } : {}),
    ...(nextTodIntensity !== undefined ? { todIntensity: nextTodIntensity } : {}),
  };
}

export function startMatch(snapshot: RoomSnapshot, userId: string, now: number, rng?: RandomSource): RoomSnapshot {
  requireLobby(snapshot);
  requireHost(snapshot, userId);

  const gameId = getRoomGameId(snapshot);
  if (gameId === 'carrom') {
    if (snapshot.players.length !== 2 && snapshot.players.length !== 4) {
      throw new RoomRuleError('NOT_ENOUGH_PLAYERS', 'Carrom requires 2 players (1v1) or 4 players (2v2).');
    }
  } else if (gameId === 'guess_the_person') {
    if (snapshot.players.length !== 2) {
      throw new RoomRuleError('NOT_ENOUGH_PLAYERS', 'Guess the Person requires exactly 2 players.');
    }
  } else if (gameId === 'darts') {
    if (snapshot.players.length !== 2) {
      throw new RoomRuleError('NOT_ENOUGH_PLAYERS', 'Darts requires exactly 2 players.');
    }
  } else if (snapshot.players.length < 2) {
    throw new RoomRuleError(
      'NOT_ENOUGH_PLAYERS',
      gameId === 'uno'
        ? 'UNO needs at least two players.'
        : gameId === 'conversation_cards'
          ? 'Conversation Cards needs at least two players.'
          : gameId === 'truth_or_dare'
            ? 'Truth or Dare needs at least two players.'
            : gameId === 'scribble'
              ? 'Scribble needs at least two players.'
              : gameId === 'pen_fight'
                ? 'Pen Fight needs at least two players.'
                : 'Classic Ludo needs at least two players.',
    );
  }
  if (snapshot.players.some((player) => !player.ready || !player.connected)) {
    throw new RoomRuleError('PLAYERS_NOT_READY', 'Every connected player must be ready before the host can start.');
  }

  const gameState: RoomGameState =
    gameId === 'uno'
      ? unoGame.createInitialState({
          players: snapshot.players.map((player) => ({ id: player.userId })),
          rng: rng as RandomSource,
        })
      : gameId === 'carrom'
        ? carromGame.createInitialState({
            players: snapshot.players.map((player) => ({ id: player.userId })),
            ruleset: snapshot.ruleset === 'freestyle' ? 'freestyle' : 'classic',
          })
        : gameId === 'conversation_cards'
          ? conversationCardsGame.createInitialState({
              players: snapshot.players.map((player) => ({ id: player.userId })),
              ruleset: snapshot.ruleset === 'round_robin' ? 'round_robin' : 'group_discussion',
              packId: snapshot.packId ?? DEFAULT_CONVERSATION_PACK,
              intensity: snapshot.intensity ?? DEFAULT_CONVERSATION_INTENSITY,
              hostId: snapshot.hostUserId,
              ...(rng ? { rng } : {}),
            })
          : gameId === 'truth_or_dare'
            ? truthOrDareGame.createInitialState({
                players: snapshot.players.map((player) => ({ id: player.userId })),
                intensity: snapshot.todIntensity ?? DEFAULT_TRUTH_OR_DARE_INTENSITY,
                hostId: snapshot.hostUserId,
                ...(rng ? { rng } : {}),
              })
            : gameId === 'scribble'
              ? scribbleGame.createInitialState({
                  players: snapshot.players.map((player) => ({ id: player.userId })),
                  ruleset: snapshot.ruleset === 'indian_mix' ? 'indian_mix' : 'classic',
                  ...(rng ? { rng } : {}),
                })
              : gameId === 'guess_the_person'
                ? guessThePersonGame.createInitialState({
                    players: snapshot.players.map((player) => ({ id: player.userId })),
                    ruleset: 'classic',
                  })
                : gameId === 'darts'
                  ? dartsGame.createInitialState({
                      players: snapshot.players.map((player) => ({ id: player.userId })),
                      ruleset: isDartsRuleset(snapshot.ruleset) ? snapshot.ruleset : DEFAULT_DARTS_RULESET,
                    })
                  : gameId === 'pen_fight'
                    ? penFightGame.createInitialState({
                        players: snapshot.players.map((player) => ({ id: player.userId })),
                        ruleset: snapshot.ruleset === 'best_of_5' ? 'best_of_5' : DEFAULT_PEN_FIGHT_RULESET,
                      })
                    : ludoGame.createInitialState({
                        players: snapshot.players.map((player) => ({ id: player.userId, color: player.color })),
                        ruleset: snapshot.ruleset === 'quick_clash' ? 'quick_clash' : 'classic',
                      });

  return withTurnDeadline({ ...snapshot, phase: 'playing', gameState, startedAt: now, endedAt: null }, now);
}

export function applyPlayerAction(
  snapshot: RoomSnapshot,
  userId: string,
  action: RoomGameAction,
  now: number,
  rng: RandomSource,
): { readonly snapshot: RoomSnapshot; readonly events: readonly RoomGameEvent[] } {
  const state = snapshot.gameState;
  if (!state || snapshot.phase !== 'playing') {
    throw new RoomRuleError('MATCH_NOT_STARTED', 'The match has not started.');
  }
  requirePlayer(snapshot, userId);

  const previousPlayerId = getCurrentPlayerId(state);

  if (isUnoGameState(state)) {
    let unoAction: UnoAction;
    if (action.type === 'play_card') {
      unoAction =
        action.chosenColor !== undefined
          ? { type: 'play_card', playerId: userId, cardId: action.cardId, chosenColor: action.chosenColor }
          : { type: 'play_card', playerId: userId, cardId: action.cardId };
    } else if (action.type === 'draw_card') {
      unoAction = { type: 'draw_card', playerId: userId };
    } else if (action.type === 'pass_turn') {
      unoAction = { type: 'pass_turn', playerId: userId };
    } else {
      throw new UnoRuleError('INVALID_ACTION', `Action ${action.type} is not valid for UNO.`);
    }

    const previousPhase = state.phase;
    const transition = unoGame.applyAction(state, unoAction, rng);
    const finished = unoGame.isFinished(transition.state);
    let next: RoomSnapshot = {
      ...snapshot,
      gameState: transition.state,
      phase: finished ? 'finished' : 'playing',
      endedAt: finished ? now : snapshot.endedAt,
    };

    const shouldResetTimer =
      getCurrentPlayerId(transition.state) !== previousPlayerId ||
      previousPhase !== transition.state.phase ||
      transition.events.some((event) => event.type === 'player_skipped');
    if (shouldResetTimer || finished) next = withTurnDeadline(next, now);

    return { snapshot: next, events: transition.events };
  }

  if (isCarromGameState(state)) {
    if (action.type !== 'shoot') {
      throw new CarromRuleError('INVALID_SHOT_PARAMETERS', `Action ${action.type} is not valid for Carrom.`);
    }

    const transition = carromGame.applyAction(
      state,
      {
        type: 'shoot',
        playerId: userId,
        strikerPos: action.strikerPos,
        angle: action.angle,
        power: action.power,
      },
      rng,
    );
    const finished = carromGame.isFinished(transition.state);
    let next: RoomSnapshot = {
      ...snapshot,
      gameState: transition.state,
      phase: finished ? 'finished' : 'playing',
      endedAt: finished ? now : snapshot.endedAt,
    };
    next = withTurnDeadline(next, now);
    return { snapshot: next, events: transition.events };
  }

  if (isConversationCardsGameState(state)) {
    let convAction: ConversationCardsAction;
    if (action.type === 'next_card') {
      convAction = {
        type: 'next_card',
        playerId: userId,
        ...(action.expectedCardId !== undefined ? { expectedCardId: action.expectedCardId } : {}),
        ...(action.force !== undefined ? { force: action.force } : {}),
      };
    } else if (action.type === 'skip_card') {
      convAction =
        action.expectedCardId !== undefined
          ? { type: 'skip_card', playerId: userId, expectedCardId: action.expectedCardId }
          : { type: 'skip_card', playerId: userId };
    } else if (action.type === 'submit_answer') {
      convAction =
        action.expectedCardId !== undefined
          ? { type: 'submit_answer', playerId: userId, text: action.text, expectedCardId: action.expectedCardId }
          : { type: 'submit_answer', playerId: userId, text: action.text };
    } else if (action.type === 'mark_spoken') {
      convAction =
        action.expectedCardId !== undefined
          ? { type: 'mark_spoken', playerId: userId, expectedCardId: action.expectedCardId }
          : { type: 'mark_spoken', playerId: userId };
    } else if (action.type === 'set_blind_reveal') {
      convAction = { type: 'set_blind_reveal', playerId: userId, enabled: action.enabled };
    } else if (action.type === 'change_pack') {
      convAction =
        action.intensity !== undefined
          ? { type: 'change_pack', playerId: userId, packId: action.packId, intensity: action.intensity }
          : { type: 'change_pack', playerId: userId, packId: action.packId };
    } else if (action.type === 'end_session') {
      convAction = { type: 'end_session', playerId: userId };
    } else {
      throw new ConversationCardsRuleError('NOT_ALLOWED', `Action ${action.type} is not valid for Conversation Cards.`);
    }

    const transition = conversationCardsGame.applyAction(state, convAction, rng);
    const finished = conversationCardsGame.isFinished(transition.state);
    const next: RoomSnapshot = {
      ...snapshot,
      gameState: transition.state,
      packId: transition.state.packId,
      intensity: transition.state.intensity,
      phase: finished ? 'finished' : 'playing',
      endedAt: finished ? now : snapshot.endedAt,
      turnDeadlineAt: null,
    };
    return { snapshot: next, events: transition.events };
  }

  if (isScribbleGameState(state)) {
    let scribbleAction: ScribbleAction;
    if (action.type === 'choose_word') {
      scribbleAction = { type: 'choose_word', playerId: userId, wordIndex: action.wordIndex };
    } else if (action.type === 'draw_stroke') {
      scribbleAction = { type: 'draw_stroke', playerId: userId, stroke: action.stroke };
    } else if (action.type === 'undo_stroke') {
      scribbleAction = { type: 'undo_stroke', playerId: userId };
    } else if (action.type === 'clear_canvas') {
      scribbleAction = { type: 'clear_canvas', playerId: userId };
    } else if (action.type === 'submit_guess') {
      const drawDurationMs = snapshot.turnTimerSeconds > 0 ? snapshot.turnTimerSeconds * 1_000 : 60_000;
      const timeRemainingRatio =
        snapshot.turnDeadlineAt !== null && drawDurationMs > 0
          ? Math.max(0, Math.min(1, (snapshot.turnDeadlineAt - now) / drawDurationMs))
          : 0.5;
      scribbleAction = { type: 'submit_guess', playerId: userId, text: action.text, timeRemainingRatio };
    } else if (action.type === 'advance_turn') {
      const drawerId = getCurrentPlayerId(state);
      if (userId !== drawerId && userId !== snapshot.hostUserId) {
        throw new ScribbleRuleError('NOT_ALLOWED', 'Only the active drawer or room host can advance the turn early.');
      }
      scribbleAction = { type: 'advance_turn', playerId: userId };
    } else {
      throw new ScribbleRuleError('NOT_ALLOWED', `Action ${action.type} is not valid for Scribble.`);
    }

    const previousPhase = state.phase;
    const transition = scribbleGame.applyAction(state, scribbleAction, rng);
    const finished = scribbleGame.isFinished(transition.state);
    let next: RoomSnapshot = {
      ...snapshot,
      gameState: transition.state,
      phase: finished ? 'finished' : 'playing',
      endedAt: finished ? now : snapshot.endedAt,
    };

    if (finished || previousPhase !== transition.state.phase) {
      next = withTurnDeadline(next, now);
    }

    return { snapshot: next, events: transition.events };
  }

  if (isGuessThePersonGameState(state)) {
    let gtpAction: GuessThePersonAction;
    if (action.type === 'select_secret') {
      gtpAction = { type: 'select_secret', playerId: userId, characterId: action.characterId };
    } else if (action.type === 'ask_question') {
      gtpAction = { type: 'ask_question', playerId: userId, text: action.text };
    } else if (action.type === 'answer_question') {
      gtpAction = { type: 'answer_question', playerId: userId, answer: action.answer };
    } else if (action.type === 'toggle_flip') {
      gtpAction = { type: 'toggle_flip', playerId: userId, characterId: action.characterId };
    } else if (action.type === 'guess_person') {
      gtpAction = { type: 'guess_person', playerId: userId, characterId: action.characterId };
    } else {
      throw new GuessThePersonRuleError('NOT_ALLOWED', `Action ${action.type} is not valid for Guess the Person.`);
    }

    const previousPhase = state.phase;
    const previousStage = state.turnStage;
    const transition = guessThePersonGame.applyAction(state, gtpAction, rng);
    const finished = guessThePersonGame.isFinished(transition.state);
    let next: RoomSnapshot = {
      ...snapshot,
      gameState: transition.state,
      phase: finished ? 'finished' : 'playing',
      endedAt: finished ? now : snapshot.endedAt,
    };

    const shouldResetTimer =
      finished ||
      previousPhase !== transition.state.phase ||
      previousStage !== transition.state.turnStage ||
      getCurrentPlayerId(transition.state) !== previousPlayerId;
    if (shouldResetTimer) {
      next = withTurnDeadline(next, now);
    }

    return { snapshot: next, events: transition.events };
  }

  if (isDartsGameState(state)) {
    if (action.type !== 'throw_dart') {
      throw new DartsRuleError('INVALID_THROW_PARAMETERS', `Action ${action.type} is not valid for Darts.`);
    }

    const transition = dartsGame.applyAction(
      state,
      {
        type: 'throw_dart',
        playerId: userId,
        aimX: action.aimX,
        aimY: action.aimY,
        accuracy: action.accuracy,
      },
      rng,
    );
    const finished = dartsGame.isFinished(transition.state);
    let next: RoomSnapshot = {
      ...snapshot,
      gameState: transition.state,
      phase: finished ? 'finished' : 'playing',
      endedAt: finished ? now : snapshot.endedAt,
    };
    if (finished || getCurrentPlayerId(transition.state) !== previousPlayerId) {
      next = withTurnDeadline(next, now);
    }
    return { snapshot: next, events: transition.events };
  }

  if (isTruthOrDareGameState(state)) {
    let todAction: TruthOrDareAction;
    if (action.type === 'choose_prompt_type') {
      todAction = { type: 'choose_prompt_type', playerId: userId, promptType: action.promptType };
    } else if (action.type === 'submit_answer') {
      const expectedPromptId = action.expectedPromptId ?? action.expectedCardId;
      todAction = {
        type: 'submit_answer',
        playerId: userId,
        text: action.text,
        ...(expectedPromptId !== undefined ? { expectedPromptId } : {}),
      };
    } else if (action.type === 'mark_spoken') {
      const expectedPromptId = action.expectedPromptId ?? action.expectedCardId;
      todAction = {
        type: 'mark_spoken',
        playerId: userId,
        ...(expectedPromptId !== undefined ? { expectedPromptId } : {}),
      };
    } else if (action.type === 'confirm_completed') {
      todAction = {
        type: 'confirm_completed',
        playerId: userId,
        ...(action.expectedPromptId !== undefined ? { expectedPromptId: action.expectedPromptId } : {}),
        ...(action.force !== undefined ? { force: action.force } : {}),
      };
    } else if (action.type === 'pass_prompt') {
      todAction = {
        type: 'pass_prompt',
        playerId: userId,
        ...(action.expectedPromptId !== undefined ? { expectedPromptId: action.expectedPromptId } : {}),
      };
    } else if (action.type === 'add_custom_prompt') {
      todAction = {
        type: 'add_custom_prompt',
        playerId: userId,
        promptType: action.promptType,
        intensity: action.intensity,
        text: action.text,
      };
    } else if (action.type === 'set_tod_intensity') {
      todAction = { type: 'set_tod_intensity', playerId: userId, intensity: action.intensity };
    } else if (action.type === 'end_session') {
      todAction = { type: 'end_session', playerId: userId };
    } else {
      throw new TruthOrDareRuleError('NOT_ALLOWED', `Action ${action.type} is not valid for Truth or Dare.`);
    }

    const transition = truthOrDareGame.applyAction(state, todAction, rng);
    const finished = truthOrDareGame.isFinished(transition.state);
    const next: RoomSnapshot = {
      ...snapshot,
      gameState: transition.state,
      todIntensity: transition.state.intensity,
      phase: finished ? 'finished' : 'playing',
      endedAt: finished ? now : snapshot.endedAt,
      turnDeadlineAt: null,
    };
    return { snapshot: next, events: transition.events };
  }

  if (isPenFightGameState(state)) {
    let penAction: PenFightAction;
    if (action.type === 'flick_pen') {
      penAction = {
        type: 'flick_pen',
        playerId: userId,
        contactOffset: action.contactOffset,
        angle: action.angle,
        power: action.power,
      };
    } else if (action.type === 'select_pen_skin') {
      penAction = { type: 'select_pen_skin', playerId: userId, skin: action.skin };
    } else {
      throw new PenFightRuleError('INVALID_FLICK', `Action ${action.type} is not valid for Pen Fight.`);
    }

    const transition = penFightGame.applyAction(state, penAction, rng);
    const finished = penFightGame.isFinished(transition.state);
    let next: RoomSnapshot = {
      ...snapshot,
      gameState: transition.state,
      phase: finished ? 'finished' : 'playing',
      endedAt: finished ? now : snapshot.endedAt,
    };
    if (finished || action.type === 'flick_pen') {
      next = withTurnDeadline(next, now);
    }
    return { snapshot: next, events: transition.events };
  }

  if (action.type !== 'roll' && action.type !== 'move_token') {
    throw new LudoRuleError('INVALID_ACTION', `Action ${action.type} is not valid for Ludo.`);
  }

  const previousPhase = state.phase;
  const transition = ludoGame.applyAction(
    state,
    action.type === 'roll'
      ? { type: 'roll', playerId: userId }
      : { type: 'move_token', playerId: userId, tokenIndex: action.tokenIndex },
    rng,
  );
  const finished = ludoGame.isFinished(transition.state);
  let next: RoomSnapshot = {
    ...snapshot,
    gameState: transition.state,
    phase: finished ? 'finished' : 'playing',
    endedAt: finished ? now : snapshot.endedAt,
  };

  const shouldResetTimer =
    getCurrentPlayerId(transition.state) !== previousPlayerId ||
    previousPhase === 'awaiting_move' ||
    transition.events.some((event) => event.type === 'extra_turn');
  if (shouldResetTimer || finished) next = withTurnDeadline(next, now);

  return { snapshot: next, events: transition.events };
}

function getSafeCarromTimeoutAngle(seat: number, playerCount: number): number {
  const side = getBaselineSide(seat, playerCount);
  switch (side) {
    case 'south':
      return -Math.PI / 2;
    case 'north':
      return Math.PI / 2;
    case 'west':
      return 0;
    case 'east':
      return Math.PI;
  }
}

function autoPlayCurrentTurn(
  snapshot: RoomSnapshot,
  rng: RandomSource,
): { readonly snapshot: RoomSnapshot; readonly events: readonly RoomGameEvent[] } {
  const state = snapshot.gameState;
  if (!state) return { snapshot, events: [] };

  // Conversation Cards and Truth or Dare never auto-skip on timeout.
  if (isConversationCardsGameState(state) || isTruthOrDareGameState(state)) {
    return { snapshot: { ...snapshot, turnDeadlineAt: null }, events: [] };
  }

  const initialPlayerId = getCurrentPlayerId(state);
  if (!initialPlayerId) return { snapshot, events: [] };

  if (isUnoGameState(state)) {
    const events: RoomGameEvent[] = [];
    let gameState: UnoState = state;
    let phase = snapshot.phase;

    for (let attempt = 0; attempt < 4; attempt += 1) {
      if (phase !== 'playing' || getCurrentPlayerId(gameState) !== initialPlayerId) break;
      const actions: readonly UnoAction[] = unoGame.getLegalActions(gameState, initialPlayerId);
      if (actions.length === 0) break;
      // On timeout, prefer passing if awaiting_drawn_decision, otherwise drawing to end turn cleanly.
      const preferred =
        actions.find((a) => a.type === 'pass_turn') ??
        actions.find((a) => a.type === 'draw_card') ??
        actions[Math.floor(rng() * actions.length)]!;
      const transition = unoGame.applyAction(gameState, preferred, rng);
      gameState = transition.state;
      events.push(...transition.events);
      if (unoGame.isFinished(gameState)) {
        phase = 'finished';
        break;
      }
    }

    return { snapshot: { ...snapshot, gameState, phase }, events };
  }

  if (isCarromGameState(state)) {
    const seat = state.currentPlayerIndex;
    const strikerPos = findNearestValidStrikerPosition(state.pieces, seat, state.players.length, 0);
    const angle = getSafeCarromTimeoutAngle(seat, state.players.length);
    const transition = carromGame.applyAction(
      state,
      { type: 'shoot', playerId: initialPlayerId, strikerPos, angle, power: 0.1 },
      rng,
    );
    const phase = carromGame.isFinished(transition.state) ? 'finished' : snapshot.phase;
    return { snapshot: { ...snapshot, gameState: transition.state, phase }, events: transition.events };
  }

  if (isScribbleGameState(state)) {
    if (state.phase === 'choosing_word') {
      const transition = scribbleGame.applyAction(
        state,
        { type: 'choose_word', playerId: initialPlayerId, wordIndex: 0 },
        rng,
      );
      return { snapshot: { ...snapshot, gameState: transition.state }, events: transition.events };
    }
    if (state.phase === 'drawing') {
      const transition = scribbleGame.applyAction(state, { type: 'end_turn', reason: 'timeout' }, rng);
      return { snapshot: { ...snapshot, gameState: transition.state }, events: transition.events };
    }
    if (state.phase === 'round_summary') {
      const transition = scribbleGame.applyAction(state, { type: 'advance_turn' }, rng);
      const phase = scribbleGame.isFinished(transition.state) ? 'finished' : snapshot.phase;
      return { snapshot: { ...snapshot, gameState: transition.state, phase }, events: transition.events };
    }
    return { snapshot, events: [] };
  }

  if (isGuessThePersonGameState(state)) {
    if (state.phase === 'choosing_secret') {
      const charIdx = Math.floor(rng() * GUESS_THE_PERSON_CHARACTERS.length) % GUESS_THE_PERSON_CHARACTERS.length;
      const transition = guessThePersonGame.applyAction(
        state,
        { type: 'select_secret', playerId: initialPlayerId, characterId: GUESS_THE_PERSON_CHARACTERS[charIdx]!.id },
        rng,
      );
      return { snapshot: { ...snapshot, gameState: transition.state }, events: transition.events };
    }
    if (state.phase === 'playing' && state.turnStage === 'answer_question') {
      const transition = guessThePersonGame.applyAction(
        state,
        { type: 'answer_question', playerId: initialPlayerId, answer: 'no' },
        rng,
      );
      return { snapshot: { ...snapshot, gameState: transition.state }, events: transition.events };
    }
    if (state.phase === 'playing' && state.turnStage === 'ask_or_guess') {
      const question = GUESS_THE_PERSON_QUICK_QUESTIONS[state.turnNumber % GUESS_THE_PERSON_QUICK_QUESTIONS.length]!;
      const transition = guessThePersonGame.applyAction(
        state,
        { type: 'ask_question', playerId: initialPlayerId, text: question },
        rng,
      );
      return { snapshot: { ...snapshot, gameState: transition.state }, events: transition.events };
    }
    return { snapshot, events: [] };
  }

  if (isDartsGameState(state)) {
    const events: RoomGameEvent[] = [];
    let gameState: DartsState = state;
    let phase = snapshot.phase;

    for (let attempt = 0; attempt < DARTS_PER_TURN; attempt += 1) {
      if (phase !== 'playing' || getCurrentPlayerId(gameState) !== initialPlayerId) break;
      const transition = dartsGame.applyAction(
        gameState,
        { type: 'throw_dart', playerId: initialPlayerId, aimX: 0, aimY: 0, accuracy: 0.35 },
        rng,
      );
      gameState = transition.state;
      events.push(...transition.events);
      if (dartsGame.isFinished(gameState)) {
        phase = 'finished';
        break;
      }
    }

    return { snapshot: { ...snapshot, gameState, phase }, events };
  }

  if (isPenFightGameState(state)) {
    const activePen = state.pens.find((pen) => pen.playerId === initialPlayerId);
    const angleTowardCenter = activePen ? Math.atan2(-activePen.y, -activePen.x) : 0;
    const transition = penFightGame.applyAction(
      state,
      {
        type: 'flick_pen',
        playerId: initialPlayerId,
        contactOffset: 0,
        angle: angleTowardCenter,
        power: 0.12,
      },
      rng,
    );
    const phase = penFightGame.isFinished(transition.state) ? 'finished' : snapshot.phase;
    return { snapshot: { ...snapshot, gameState: transition.state, phase }, events: transition.events };
  }

  const events: RoomGameEvent[] = [];
  let gameState: LudoState = state;
  let phase = snapshot.phase;

  for (let attempt = 0; attempt < 8; attempt += 1) {
    if (phase !== 'playing' || getCurrentPlayerId(gameState) !== initialPlayerId) break;
    const actions: readonly LudoAction[] = ludoGame.getLegalActions(gameState, initialPlayerId);
    if (actions.length === 0) break;
    const selected = actions[Math.floor(rng() * actions.length)]!;
    const transition = ludoGame.applyAction(gameState, selected, rng);
    gameState = transition.state;
    events.push(...transition.events);
    if (ludoGame.isFinished(gameState)) {
      phase = 'finished';
      break;
    }
  }

  return { snapshot: { ...snapshot, gameState, phase }, events };
}

/** Apply durable offline and turn deadlines without reading a clock or touching storage. */
export function applyRoomAlarm(snapshot: RoomSnapshot, now: number, rng: RandomSource): RoomAlarmResult {
  let next: RoomSnapshot = { ...snapshot, offlineUntil: { ...snapshot.offlineUntil } };
  let changed = false;

  for (const [userId, deadline] of Object.entries(next.offlineUntil)) {
    if (deadline > now) continue;
    if (next.phase === 'lobby') {
      next = removeLobbyPlayer(next, userId);
      changed = true;
    }
    // In a match the expired deadline remains as a tombstone, blocking late rejoin.
  }

  let timedOutPlayerId: string | null = null;
  let events: readonly RoomGameEvent[] = [];
  if (next.phase === 'playing' && next.turnDeadlineAt !== null && next.turnDeadlineAt <= now) {
    const isScribbleSummary = isScribbleGameState(next.gameState) && next.gameState.phase === 'round_summary';
    timedOutPlayerId = isScribbleSummary ? null : getCurrentPlayerId(next.gameState);
    const timeout = autoPlayCurrentTurn(next, rng);
    next = withTurnDeadline(timeout.snapshot, now);
    if (next.phase === 'finished') next = { ...next, endedAt: now };
    events = timeout.events;
    changed = true;
  } else if (next.phase === 'playing' && isScribbleGameState(next.gameState)) {
    const nextHintAt = getScribbleNextHintAt(next);
    if (nextHintAt !== null && nextHintAt <= now) {
      const hintTransition = scribbleGame.applyAction(next.gameState, { type: 'reveal_hint' }, rng);
      if (hintTransition.events.length > 0) {
        next = { ...next, gameState: hintTransition.state };
        events = hintTransition.events;
        changed = true;
      }
    }
  }

  return { snapshot: next, changed, timedOutPlayerId, events };
}

export function leavePlayer(
  snapshot: RoomSnapshot,
  userId: string,
  now: number,
  reconnectGraceMs = DEFAULT_RECONNECT_GRACE_MS,
): RoomSnapshot {
  if (!snapshot.players.some((player) => player.userId === userId)) return snapshot;
  if (snapshot.phase === 'lobby') return removeLobbyPlayer(snapshot, userId);
  return disconnectPlayer(snapshot, userId, now, false, reconnectGraceMs);
}

export function getNextAlarmAt(snapshot: RoomSnapshot, now: number): number | null {
  const hintAt = getScribbleNextHintAt(snapshot);
  const deadlines = [snapshot.turnDeadlineAt, hintAt, ...Object.values(snapshot.offlineUntil)].filter(
    (value): value is number => typeof value === 'number' && value > now,
  );
  return deadlines.length > 0 ? Math.min(...deadlines) : null;
}

export function isRoomRuleError(error: unknown): error is RoomRuleError {
  return error instanceof RoomRuleError;
}

export function getLudoRuleError(error: unknown): error is LudoRuleError {
  return error instanceof LudoRuleError;
}

export function getUnoRuleError(error: unknown): error is UnoRuleError {
  return error instanceof UnoRuleError;
}

export function getCarromRuleError(error: unknown): error is CarromRuleError {
  return error instanceof CarromRuleError;
}

export function getConversationCardsRuleError(error: unknown): error is ConversationCardsRuleError {
  return error instanceof ConversationCardsRuleError;
}

export function getScribbleRuleError(error: unknown): error is ScribbleRuleError {
  return error instanceof ScribbleRuleError;
}

export function getGuessThePersonRuleError(error: unknown): error is GuessThePersonRuleError {
  return error instanceof GuessThePersonRuleError;
}

export function getDartsRuleError(error: unknown): error is DartsRuleError {
  return error instanceof DartsRuleError;
}

export function getTruthOrDareRuleError(error: unknown): error is TruthOrDareRuleError {
  return error instanceof TruthOrDareRuleError;
}

export function getPenFightRuleError(error: unknown): error is PenFightRuleError {
  return error instanceof PenFightRuleError;
}
