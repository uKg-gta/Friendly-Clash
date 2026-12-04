import { Client, Room } from '@colyseus/core';
import type { LudoEvent } from '@friendly-clash/game-core';
import { secureRandom } from '../lib/random.js';
import type { AuthenticatedPlayer, PlayerAuthenticator } from '../auth/supabase-auth.js';
import {
  LudoMatchController,
  RoomRuleError,
  type ClientLudoAction,
  type LobbySnapshot,
  type PlayerIdentity,
} from './match-controller.js';

const ROOM_CODE_CHANNEL = '$friendly-clash:ludo-room-codes';
const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const RECONNECT_GRACE_SECONDS = 120;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asIdentity(value: unknown): AuthenticatedPlayer | null {
  if (!isRecord(value)) return null;
  if (
    typeof value.userId !== 'string' ||
    typeof value.username !== 'string' ||
    typeof value.displayName !== 'string'
  ) {
    return null;
  }
  return { userId: value.userId, username: value.username, displayName: value.displayName };
}

function makeRoomCode(): string {
  return Array.from({ length: 8 }, () => ROOM_CODE_ALPHABET[Math.floor(secureRandom() * ROOM_CODE_ALPHABET.length)]).join('');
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

export function createLudoRoomClass(authenticate: PlayerAuthenticator) {
  return class LudoRoom extends Room {
    maxClients = 4;
    private readonly controller = new LudoMatchController(secureRandom);
    private readonly authBySession = new Map<string, AuthenticatedPlayer>();
    private roomCode = '';
    private turnTimer: NodeJS.Timeout | null = null;
    private turnDeadline: number | null = null;

    async onCreate(): Promise<void> {
      this.setPrivate();
      this.maxClients = 4;
      this.roomCode = await this.reserveRoomCode();
      this.roomId = this.roomCode;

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

    async onAuth(_client: Client, _options: unknown, context: { token?: unknown }): Promise<PlayerIdentity> {
      const token = typeof context?.token === 'string' ? context.token : '';
      const player = await authenticate(token);
      if (!player) throw new Error('Sign in with a valid Friendly Clash account before joining a room.');
      return player;
    }

    onJoin(client: Client, _options: unknown, auth: unknown): void {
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

    onDrop(client: Client): void {
      const player = this.authBySession.get(client.sessionId);
      if (player) {
        this.controller.setConnected(player.userId, false);
        this.publishLobby();
      }
      void this.allowReconnection(client, RECONNECT_GRACE_SECONDS);
    }

    onReconnect(client: Client): void {
      const player = this.authBySession.get(client.sessionId);
      if (player) {
        this.controller.setConnected(player.userId, true);
        this.publishLobby();
        this.publishGameStates();
      }
    }

    onLeave(client: Client): void {
      const player = this.authBySession.get(client.sessionId);
      if (player) {
        this.controller.removePlayer(player.userId);
        this.authBySession.delete(client.sessionId);
        this.updateRoomLock();
        this.publishLobby();
      }
    }

    async onDispose(): Promise<void> {
      this.clearTurnTimer();
      if (this.roomCode) await this.presence.srem(ROOM_CODE_CHANNEL, this.roomCode);
    }

    private async reserveRoomCode(): Promise<string> {
      const reservedCodes = new Set(await this.presence.smembers(ROOM_CODE_CHANNEL));
      for (let attempt = 0; attempt < 12; attempt += 1) {
        const candidate = makeRoomCode();
        if (!reservedCodes.has(candidate)) {
          await this.presence.sadd(ROOM_CODE_CHANNEL, candidate);
          return candidate;
        }
      }
      throw new Error('Could not allocate a unique Ludo room code. Please retry.');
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
      if (!playerId || seconds === 0 || this.controller.getPhase() !== 'playing') {
        this.broadcast('turn_timer', { enabled: false, playerId: null, expiresAt: null });
        return;
      }

      this.turnDeadline = Date.now() + seconds * 1000;
      this.broadcast('turn_timer', { enabled: true, playerId, expiresAt: this.turnDeadline });
      this.turnTimer = setTimeout(() => this.expireTurn(playerId), seconds * 1000);
    }

    private expireTurn(expectedPlayerId: string): void {
      this.turnTimer = null;
      this.turnDeadline = null;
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

      if (this.controller.isFinished()) this.clearTurnTimer();
      else this.startTurnTimer();
    }

    private clearTurnTimer(): void {
      if (this.turnTimer) clearTimeout(this.turnTimer);
      this.turnTimer = null;
      this.turnDeadline = null;
    }
  };
}
