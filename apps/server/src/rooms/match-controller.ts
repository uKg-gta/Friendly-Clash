import {
  LUDO_PLAYER_COLORS,
  LudoRuleError,
  ludoGame,
  type LudoAction,
  type LudoEvent,
  type LudoPhase,
  type LudoPlayerColor,
  type LudoPublicView,
  type LudoState,
  type RandomSource,
} from '@friendly-clash/game-core';

export type PlayerLimit = 2 | 3 | 4;
export type TurnTimerSeconds = 0 | 30 | 45 | 60 | 90;
export type RoomPhase = 'lobby' | 'playing' | 'finished';

export interface PlayerIdentity {
  readonly userId: string;
  readonly username: string;
  readonly displayName: string;
}

export interface LobbyPlayer extends PlayerIdentity {
  readonly color: LudoPlayerColor;
  readonly ready: boolean;
  readonly connected: boolean;
}

export interface LobbySnapshot {
  readonly roomCode: string;
  readonly hostUserId: string | null;
  readonly phase: RoomPhase;
  readonly players: readonly LobbyPlayer[];
  readonly maxPlayers: PlayerLimit;
  readonly turnTimerSeconds: TurnTimerSeconds;
}

export type ClientLudoAction = { readonly type: 'roll' } | { readonly type: 'move_token'; readonly tokenIndex: number };

export class RoomRuleError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'RoomRuleError';
  }
}

const PLAYER_LIMITS = new Set<number>([2, 3, 4]);
const TURN_TIMER_OPTIONS = new Set<number>([0, 30, 45, 60, 90]);

export class LudoMatchController {
  private players: LobbyPlayer[] = [];
  private hostUserId: string | null = null;
  private phase: RoomPhase = 'lobby';
  private maxPlayers: PlayerLimit = 4;
  private turnTimerSeconds: TurnTimerSeconds = 60;
  private gameState: LudoState | null = null;

  constructor(private readonly rng: RandomSource) {}

  addPlayer(identity: PlayerIdentity): LobbyPlayer {
    const existing = this.players.find((player) => player.userId === identity.userId);
    if (existing) {
      if (existing.connected) {
        throw new RoomRuleError('PLAYER_ALREADY_CONNECTED', 'This account is already connected to the room.');
      }
      const reconnected = { ...existing, connected: true };
      this.players = this.players.map((player) => (player.userId === identity.userId ? reconnected : player));
      return reconnected;
    }

    if (this.phase !== 'lobby') {
      throw new RoomRuleError('MATCH_ALREADY_STARTED', 'This Ludo match has already started.');
    }
    if (this.players.length >= this.maxPlayers) {
      throw new RoomRuleError('ROOM_FULL', 'This room has no free seats.');
    }

    const color = LUDO_PLAYER_COLORS.find((candidate) => !this.players.some((player) => player.color === candidate));
    if (!color) throw new RoomRuleError('ROOM_FULL', 'This Ludo room has no free seats.');

    const player: LobbyPlayer = { ...identity, color, ready: false, connected: true };
    this.players = [...this.players, player];
    if (this.hostUserId === null) this.hostUserId = identity.userId;
    return player;
  }

  setConnected(userId: string, connected: boolean): void {
    this.requirePlayer(userId);
    this.players = this.players.map((player) => (player.userId === userId ? { ...player, connected } : player));
  }

  removePlayer(userId: string): void {
    if (!this.players.some((player) => player.userId === userId)) return;
    if (this.phase === 'lobby') {
      this.players = this.players.filter((player) => player.userId !== userId);
      if (this.hostUserId === userId) this.hostUserId = this.players[0]?.userId ?? null;
    } else {
      this.setConnected(userId, false);
    }
  }

  setReady(userId: string, ready: boolean): void {
    this.requireLobby();
    this.requirePlayer(userId);
    if (typeof ready !== 'boolean')
      throw new RoomRuleError('INVALID_READY_STATE', 'Ready state must be true or false.');
    this.players = this.players.map((player) => (player.userId === userId ? { ...player, ready } : player));
  }

  updateOptions(userId: string, options: { maxPlayers: unknown; turnTimerSeconds: unknown }): void {
    this.requireLobby();
    this.requireHost(userId);

    if (
      typeof options.maxPlayers !== 'number' ||
      !Number.isInteger(options.maxPlayers) ||
      !PLAYER_LIMITS.has(options.maxPlayers) ||
      options.maxPlayers < this.players.length
    ) {
      throw new RoomRuleError('INVALID_PLAYER_LIMIT', 'Choose a room size from 2–4 that fits current players.');
    }
    if (typeof options.turnTimerSeconds !== 'number' || !TURN_TIMER_OPTIONS.has(options.turnTimerSeconds)) {
      throw new RoomRuleError('INVALID_TURN_TIMER', 'Choose a turn timer of 0, 30, 45, 60 or 90 seconds.');
    }

    this.maxPlayers = options.maxPlayers as PlayerLimit;
    this.turnTimerSeconds = options.turnTimerSeconds as TurnTimerSeconds;
  }

  start(userId: string): void {
    this.requireLobby();
    this.requireHost(userId);
    if (this.players.length < ludoGame.minPlayers) {
      throw new RoomRuleError('NOT_ENOUGH_PLAYERS', 'Classic Ludo needs at least two players.');
    }
    if (this.players.some((player) => !player.ready || !player.connected)) {
      throw new RoomRuleError('PLAYERS_NOT_READY', 'Every connected player must be ready before the host can start.');
    }

    this.gameState = ludoGame.createInitialState({
      players: this.players.map((player) => ({ id: player.userId, color: player.color })),
    });
    this.phase = 'playing';
  }

  applyAction(userId: string, action: ClientLudoAction): readonly LudoEvent[] {
    this.requirePlaying();
    this.requirePlayer(userId);
    const authoritativeAction: LudoAction =
      action.type === 'roll'
        ? { type: 'roll', playerId: userId }
        : { type: 'move_token', playerId: userId, tokenIndex: action.tokenIndex };

    try {
      const transition = ludoGame.applyAction(this.gameState!, authoritativeAction, this.rng);
      this.gameState = transition.state;
      if (ludoGame.isFinished(this.gameState)) this.phase = 'finished';
      return transition.events;
    } catch (error) {
      if (error instanceof LudoRuleError) throw new RoomRuleError(error.code, error.message);
      throw error;
    }
  }

  /** Resolves a missed turn on the server using the injected RNG. */
  autoPlayCurrentTurn(): readonly LudoEvent[] {
    this.requirePlaying();
    const initialPlayerId = this.getCurrentPlayerId();
    if (!initialPlayerId) {
      throw new RoomRuleError('MATCH_NOT_STARTED', 'The Ludo match has no active player.');
    }
    const events: LudoEvent[] = [];

    for (let attempt = 0; attempt < 8; attempt += 1) {
      if (this.phase !== 'playing' || this.getCurrentPlayerId() !== initialPlayerId) break;
      const legalActions = ludoGame.getLegalActions(this.gameState!, initialPlayerId);
      if (legalActions.length === 0) break;

      const sample = this.rng();
      if (!Number.isFinite(sample) || sample < 0 || sample >= 1) {
        throw new RoomRuleError('INVALID_RANDOM_SOURCE', 'The server random source returned an invalid value.');
      }
      const actionIndex = Math.floor(sample * legalActions.length);
      const transition = ludoGame.applyAction(this.gameState!, legalActions[actionIndex]!, this.rng);
      this.gameState = transition.state;
      events.push(...transition.events);
      if (ludoGame.isFinished(this.gameState)) {
        this.phase = 'finished';
        break;
      }
    }
    return events;
  }

  getLobbySnapshot(roomCode: string): LobbySnapshot {
    return {
      roomCode,
      hostUserId: this.hostUserId,
      phase: this.phase,
      players: this.players.map((player) => ({ ...player })),
      maxPlayers: this.maxPlayers,
      turnTimerSeconds: this.turnTimerSeconds,
    };
  }

  getGameView(userId: string): LudoPublicView | null {
    if (!this.gameState) return null;
    this.requirePlayer(userId);
    return ludoGame.getPublicView(this.gameState, userId);
  }

  getPhase(): RoomPhase {
    return this.phase;
  }
  getGamePhase(): LudoPhase | null {
    return this.gameState?.phase ?? null;
  }
  getCurrentPlayerId(): string | null {
    if (!this.gameState) return null;
    return this.gameState.players[this.gameState.currentPlayerIndex]?.id ?? null;
  }
  getTurnTimerSeconds(): TurnTimerSeconds {
    return this.turnTimerSeconds;
  }
  isFinished(): boolean {
    return this.phase === 'finished';
  }

  private requirePlayer(userId: string): LobbyPlayer {
    const player = this.players.find((item) => item.userId === userId);
    if (!player) throw new RoomRuleError('NOT_IN_ROOM', 'You are not a player in this room.');
    return player;
  }

  private requireHost(userId: string): void {
    this.requirePlayer(userId);
    if (this.hostUserId !== userId)
      throw new RoomRuleError('HOST_ONLY', 'Only the room host can change room options or start the match.');
  }

  private requireLobby(): void {
    if (this.phase !== 'lobby') throw new RoomRuleError('NOT_IN_LOBBY', 'This action is only available in the lobby.');
  }

  private requirePlaying(): void {
    if (this.phase !== 'playing' || !this.gameState)
      throw new RoomRuleError('MATCH_NOT_STARTED', 'The Ludo match has not been started.');
  }
}
