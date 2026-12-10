import { Client, Room } from '@colyseus/core';
import type { LudoEvent, RandomSource } from '@friendly-clash/game-core';
import { secureRandom } from '../lib/random.js';
import type { AuthenticatedPlayer, PlayerAuthenticator } from '../auth/supabase-auth.js';
import {
  LudoMatchController,
  RoomRuleError,
  type ClientLudoAction,
  type LobbySnapshot,
  type PlayerIdentity,
} from './match-controller.js';

const RECONNECT_GRACE_SECONDS = 120;

export type TurnTimerPayload = {
  enabled: boolean;
  playerId: string | null;
  expiresAt: number | null;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asIdentity(value: unknown): AuthenticatedPlayer | null {
  if (!isRecord(value)) return null;
  if (typeof value.userId !== 'string' || typeof value.username !== 'string' || typeof value.displayName !== 'string')
    return null;
  return { userId: value.userId, username: value.username, displayName: value.displayName };
}

function parseAction(value: unknown): ClientLudoAction {
  if (!isRecord(value) || typeof value.type !== 'string') {
    throw new RoomRuleError('INVALID_ACTION', 'Send a supported Ludo action.');
  }
  if (value.type === 'roll') return { type: 'roll' };
  if (
    value.type === 'move_token' &&
    typeof value.tokenIndex === 'number' &&
    Number.isInteger(value.tokenIndex) &&
    value.tokenIndex >= 0 &&
    value.tokenIndex <= 3
  ) {
    return { type: 'move_token', tokenIndex: value.tokenIndex };
  }
  throw new RoomRuleError('INVALID_ACTION', 'Send a supported Ludo action.');
}

export function createLudoRoomClass(
  authenticate: PlayerAuthenticator,
  rng: RandomSource = secureRandom,
  now: () => number = Date.now,
) {
  return class LudoRoom extends Room {
    override maxClients = 4;
    override maxMessagesPerSecond = 12;
    private readonly controller = new LudoMatchController(rng);
    private readonly authBySession = new Map<string, AuthenticatedPlayer>();
    private roomCode = '';
    private turnTimer: NodeJS.Timeout | null = null;
    private turnExpiresAt: number | null = null;
    private turnTimerPlayerId: string | null = null;

    override async onCreate(): Promise<void> {
      await this.setPrivate();
      this.roomCode = this.roomId;

      this.onMessage('sync', (client) => {
        this.runForClient(client, () => {
          const player = this.playerFor(client);
          client.send('lobby_state', this.controller.getLobbySnapshot(this.roomCode));
          const gameState = this.controller.getGameView(player.userId);
          if (gameState) client.send('game_state', gameState);
          client.send('turn_timer', this.getTurnTimerSnapshot());
        });
      });

      this.onMessage('ready', (client, payload: unknown) => {
        this.runForClient(client, () => {
          if (!isRecord(payload) || typeof payload.ready !== 'boolean') {
            throw new RoomRuleError('INVALID_READY_STATE', 'Ready state must be true or false.');
          }
          this.controller.setReady(this.playerFor(client).userId, payload.ready);
          this.updateRoomLock();
          this.publishLobby();
        });
      });

      this.onMessage('set_options', (client, payload: unknown) => {
        this.runForClient(client, () => {
          if (!isRecord(payload)) throw new RoomRuleError('INVALID_OPTIONS', 'Room options are invalid.');
          this.controller.updateOptions(this.playerFor(client).userId, {
            maxPlayers: payload.maxPlayers,
            turnTimerSeconds: payload.turnTimerSeconds,
          });
          this.updateRoomLock();
          this.publishLobby();
        });
      });

      this.onMessage('start', (client) => {
        this.runForClient(client, () => {
          this.controller.start(this.playerFor(client).userId);
          this.publishLobby();
          this.broadcast('game_started', { roomCode: this.roomCode });
          this.publishGameStates();
          this.startTurnTimer();
        });
      });

      this.onMessage('game_action', (client, payload: unknown) => {
        this.runForClient(client, () => this.applyPlayerAction(client, payload));
      });
    }

    override async onAuth(_client: Client, _options: unknown, context: { token?: unknown }): Promise<PlayerIdentity> {
      const token = typeof context?.token === 'string' ? context.token : '';
      const player = await authenticate(token);
      if (!player) throw new Error('Sign in with a valid Friendly Clash account before joining a room.');
      return player;
    }

    override onJoin(client: Client, _options: unknown, auth: unknown): void {
      const player = asIdentity(auth);
      if (!player) {
        client.leave(4001, 'Room authentication failed.');
        return;
      }
      try {
        this.controller.addPlayer(player);
        this.authBySession.set(client.sessionId, player);
        this.updateRoomLock();
        this.publishLobby();
      } catch (error) {
        client.leave(4001, error instanceof Error ? error.message : 'Could not join this room.');
      }
    }

    override onDrop(client: Client): void {
      const player = this.authBySession.get(client.sessionId);
      if (player) {
        this.controller.setConnected(player.userId, false);
        this.publishLobby();
      }
      void this.allowReconnection(client, RECONNECT_GRACE_SECONDS).catch(() => undefined);
    }

    override onReconnect(client: Client): void {
      const player = this.authBySession.get(client.sessionId);
      if (player) {
        this.controller.setConnected(player.userId, true);
        this.publishLobby();
        this.publishGameStates();
        // Send the existing authoritative turn timer snapshot without resetting the active timer.
        client.send('turn_timer', this.getTurnTimerSnapshot());
      }
    }

    override onLeave(client: Client): void {
      const player = this.authBySession.get(client.sessionId);
      if (player) {
        this.controller.removePlayer(player.userId);
        this.authBySession.delete(client.sessionId);
        this.updateRoomLock();
        this.publishLobby();
      }
    }

    override onDispose(): void {
      this.clearTurnTimer();
    }

    private playerFor(client: Client): AuthenticatedPlayer {
      const player = this.authBySession.get(client.sessionId);
      if (!player) throw new RoomRuleError('NOT_IN_ROOM', 'Your authenticated player session was not found.');
      return player;
    }

    private runForClient(client: Client, operation: () => void): void {
      try {
        operation();
      } catch (error) {
        const code = error instanceof RoomRuleError ? error.code : 'ROOM_ACTION_FAILED';
        client.send('room_error', {
          code,
          message: error instanceof Error ? error.message : 'The room action could not be completed.',
        });
      }
    }

    private updateRoomLock(): void {
      const lobby = this.controller.getLobbySnapshot(this.roomCode);
      if (lobby.players.length >= lobby.maxPlayers) this.lock();
      else this.unlock();
    }

    private publishLobby(): void {
      const snapshot: LobbySnapshot = this.controller.getLobbySnapshot(this.roomCode);
      this.broadcast('lobby_state', snapshot);
    }

    private publishGameStates(): void {
      for (const client of this.clients) {
        const player = this.authBySession.get(client.sessionId);
        if (!player) continue;
        const state = this.controller.getGameView(player.userId);
        if (state) client.send('game_state', state);
      }
    }

    private getTurnTimerSnapshot(): TurnTimerPayload {
      const isPlaying = this.controller.getPhase() === 'playing' && !this.controller.isFinished();
      const currentPlayerId = this.controller.getCurrentPlayerId();
      if (
        !isPlaying ||
        this.turnTimer === null ||
        this.turnExpiresAt === null ||
        !this.turnTimerPlayerId ||
        this.turnTimerPlayerId !== currentPlayerId
      ) {
        return { enabled: false, playerId: null, expiresAt: null };
      }
      return {
        enabled: true,
        playerId: this.turnTimerPlayerId,
        expiresAt: this.turnExpiresAt,
      };
    }

    private applyPlayerAction(client: Client, payload: unknown): void {
      const player = this.playerFor(client);
      const action = parseAction(payload);
      const previousPlayerId = this.controller.getCurrentPlayerId();
      const previousPhase = this.controller.getGamePhase();
      const events = this.controller.applyAction(player.userId, action);
      this.broadcast('game_events', { events });
      this.publishGameStates();

      if (this.controller.isFinished()) {
        this.clearTurnTimer();
        this.broadcast('turn_timer', { enabled: false, playerId: null, expiresAt: null });
      } else if (
        this.controller.getCurrentPlayerId() !== previousPlayerId ||
        previousPhase === 'awaiting_move' ||
        events.some((event: LudoEvent) => event.type === 'extra_turn')
      ) {
        this.startTurnTimer();
      }
    }

    private startTurnTimer(): void {
      this.clearTurnTimer();
      const seconds = this.controller.getTurnTimerSeconds();
      const playerId = this.controller.getCurrentPlayerId();
      if (!playerId || seconds === 0 || this.controller.getPhase() !== 'playing' || this.controller.isFinished()) {
        this.broadcast('turn_timer', { enabled: false, playerId: null, expiresAt: null });
        return;
      }

      const durationMs = seconds * 1000;
      const expiresAt = now() + durationMs;
      this.turnExpiresAt = expiresAt;
      this.turnTimerPlayerId = playerId;
      this.turnTimer = setTimeout(() => this.expireTurn(playerId), durationMs);
      this.broadcast('turn_timer', this.getTurnTimerSnapshot());
    }

    private expireTurn(expectedPlayerId: string): void {
      this.clearTurnTimer();
      if (this.controller.getPhase() !== 'playing' || this.controller.getCurrentPlayerId() !== expectedPlayerId) return;

      try {
        const events = this.controller.autoPlayCurrentTurn();
        if (events.length > 0) {
          this.broadcast('turn_timed_out', { playerId: expectedPlayerId });
          this.broadcast('game_events', { events });
          this.publishGameStates();
        }
      } catch (error) {
        this.broadcast('room_error', {
          code: 'TURN_TIMEOUT_FAILED',
          message: error instanceof Error ? error.message : 'The timed-out turn could not be advanced.',
        });
      }

      if (this.controller.isFinished()) {
        this.clearTurnTimer();
        this.broadcast('turn_timer', { enabled: false, playerId: null, expiresAt: null });
      } else {
        this.startTurnTimer();
      }
    }

    private clearTurnTimer(): void {
      if (this.turnTimer) clearTimeout(this.turnTimer);
      this.turnTimer = null;
      this.turnExpiresAt = null;
      this.turnTimerPlayerId = null;
    }
  };
}
