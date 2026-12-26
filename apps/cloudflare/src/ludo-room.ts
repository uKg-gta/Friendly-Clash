import { DurableObject } from 'cloudflare:workers';
import {
  applyPlayerAction,
  applyRoomAlarm,
  connectPlayer,
  createRoomSnapshot,
  disconnectPlayer,
  getCurrentPlayerId,
  getLobbyView,
  getNextAlarmAt,
  getPlayerPublicView,
  getSpectatorPublicView,
  isRoomRuleError,
  getLudoRuleError,
  getUnoRuleError,
  getCarromRuleError,
  getConversationCardsRuleError,
  getScribbleRuleError,
  getGuessThePersonRuleError,
  getDartsRuleError,
  getTruthOrDareRuleError,
  getPenFightRuleError,
  type ConversationIntensityFilter,
  type ConversationPackId,
  type TruthOrDareIntensityFilter,
  leavePlayer,
  setPlayerReady,
  setRoomOptions,
  startMatch,
  type PlayerIdentity,
  type RoomSnapshot,
  type RoomSocialState,
  type RoomSocialStickerId,
  SocialRuleError,
  buildMatchResultPayload,
  createSocialState,
  cleanSocialState,
  markSocialLifecycle,
  setSocialPrivacy,
  isSocialDeliveryAllowed,
  recordChatMessage,
  recordReaction,
  recordSticker,
  recordInteraction,
} from '@friendly-clash/room-core';
import { parseClientMessage, type ServerMessage } from '@friendly-clash/protocol';
import { signResultRequest } from './result-signature.js';
import {
  RESULT_UPLOAD_TIMEOUT_MS,
  decideResultUploadFailure,
  sanitizeErrorSummary,
  type DeadLetterReason,
  type DeadLetterResultRecord,
} from './result-outbox.js';

const RECONNECT_GRACE_MS = 120_000;
const FINISHED_ROOM_TTL_MS = 600_000;
const MAX_MESSAGE_BYTES = 8_192;
const MAX_MESSAGES_PER_SECOND = 12;

type SessionAttachment = {
  userId: string;
  left?: boolean;
  replaced?: boolean;
  windowStartedAt: number;
  messageCount: number;
  spectator?: boolean;
  displayName?: string;
  mutedUserIds?: string[];
  authenticated?: boolean;
};

function secureRandom(): number {
  const values = new Uint32Array(1);
  crypto.getRandomValues(values);
  return values[0]! / 0x1_0000_0000;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function errorCode(error: unknown): string {
  if (isRoomRuleError(error)) return error.code;
  if (getLudoRuleError(error)) return error.code;
  if (getUnoRuleError(error)) return error.code;
  if (getCarromRuleError(error)) return error.code;
  if (getConversationCardsRuleError(error)) return error.code;
  if (getScribbleRuleError(error)) return error.code;
  if (getGuessThePersonRuleError(error)) return error.code;
  if (getDartsRuleError(error)) return error.code;
  if (getTruthOrDareRuleError(error)) return error.code;
  if (getPenFightRuleError(error)) return error.code;
  if (error instanceof SocialRuleError) return error.code;
  return 'ROOM_ACTION_FAILED';
}

function socketCloseCode(code: string): number {
  switch (code) {
    case 'ROOM_FULL':
      return 4429;
    case 'RECONNECT_EXPIRED':
      return 4408;
    case 'PLAYER_ALREADY_CONNECTED':
    case 'MATCH_ALREADY_STARTED':
      return 4409;
    case 'ROOM_NOT_FOUND':
      return 4404;
    case 'SPECTATORS_DISABLED':
      return 4403;
    case 'ROOM_EXPIRED':
      return 4410;
    default:
      return 4400;
  }
}

export class LudoRoom extends DurableObject<Env> {
  private snapshot: RoomSnapshot | null = null;
  private readonly sessions = new Map<WebSocket, SessionAttachment>();
  private readonly initialized: Promise<void>;
  private readonly appEnv: Env;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.appEnv = env;
    this.initialized = this.ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(
        'CREATE TABLE IF NOT EXISTS room_state (id INTEGER PRIMARY KEY CHECK (id = 1), data TEXT NOT NULL)',
      );
      this.ctx.storage.sql.exec(
        'CREATE TABLE IF NOT EXISTS result_outbox (match_id TEXT PRIMARY KEY, payload TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, next_attempt_at INTEGER NOT NULL, last_status INTEGER)',
      );
      this.ctx.storage.sql.exec(
        'CREATE TABLE IF NOT EXISTS result_dead_letter (match_id TEXT PRIMARY KEY, payload TEXT NOT NULL, attempts INTEGER NOT NULL, last_status INTEGER, failure_kind TEXT NOT NULL, error_summary TEXT NOT NULL, failed_at INTEGER NOT NULL)',
      );
      this.ctx.storage.sql.exec(
        'CREATE TABLE IF NOT EXISTS admin_request_nonces (request_id TEXT PRIMARY KEY, expires_at INTEGER NOT NULL)',
      );
      const rows = this.ctx.storage.sql.exec<{ data: string }>('SELECT data FROM room_state WHERE id = 1').toArray();
      if (rows[0]) this.snapshot = JSON.parse(rows[0].data) as RoomSnapshot;
      for (const socket of this.ctx.getWebSockets()) {
        const attachment = socket.deserializeAttachment() as SessionAttachment | null;
        if (attachment) {
          if (typeof attachment.authenticated !== 'boolean') {
            attachment.authenticated = Boolean(attachment.userId) && !attachment.left;
            socket.serializeAttachment(attachment);
          }
          this.sessions.set(socket, attachment);
        }
      }
      if (!this.snapshot) {
        this.closeOrphanedSockets();
        await this.scheduleNextAlarm();
        return;
      }
      const snapshotMatchId =
        typeof this.snapshot.matchId === 'string' && this.snapshot.matchId.length > 0
          ? this.snapshot.matchId
          : crypto.randomUUID();
      const snapshotStartedAt =
        typeof this.snapshot.startedAt === 'number' && Number.isFinite(this.snapshot.startedAt)
          ? this.snapshot.startedAt
          : null;
      const snapshotEndedAt =
        typeof this.snapshot.endedAt === 'number' && Number.isFinite(this.snapshot.endedAt)
          ? this.snapshot.endedAt
          : null;
      const snapshotRuleset =
        this.snapshot.ruleset === 'quick_clash'
          ? 'quick_clash'
          : this.snapshot.ruleset === 'freestyle'
            ? 'freestyle'
            : this.snapshot.ruleset === 'group_discussion'
              ? 'group_discussion'
              : this.snapshot.ruleset === 'round_robin'
                ? 'round_robin'
                : this.snapshot.ruleset === 'indian_mix'
                  ? 'indian_mix'
                  : this.snapshot.ruleset === '301'
                    ? '301'
                    : this.snapshot.ruleset === '501'
                      ? '501'
                      : this.snapshot.ruleset === 'high_score'
                        ? 'high_score'
                        : this.snapshot.ruleset === 'best_of_3'
                          ? 'best_of_3'
                          : this.snapshot.ruleset === 'best_of_5'
                            ? 'best_of_5'
                            : 'classic';
      const snapshotAllowSpectators =
        typeof this.snapshot.allowSpectators === 'boolean' ? this.snapshot.allowSpectators : true;
      if (
        snapshotMatchId !== this.snapshot.matchId ||
        snapshotStartedAt !== this.snapshot.startedAt ||
        snapshotEndedAt !== this.snapshot.endedAt ||
        snapshotRuleset !== this.snapshot.ruleset ||
        snapshotAllowSpectators !== this.snapshot.allowSpectators
      ) {
        // Older live snapshots predate Phase 9/9B2. Backfill defaults without fabricating a start time.
        this.commit({
          ...this.snapshot,
          matchId: snapshotMatchId,
          startedAt: this.snapshot.phase === 'lobby' ? null : snapshotStartedAt,
          endedAt: snapshotEndedAt,
          ruleset: snapshotRuleset,
          allowSpectators: snapshotAllowSpectators,
        });
      }
      if (!this.snapshot.social) this.commit({ ...this.snapshot, social: createSocialState() });
      if (this.snapshot.social?.lifecycle === 'abandoned') {
        this.ensureMatchResult(this.snapshot, 'abandoned', 'all_players_expired', this.snapshot.endedAt ?? Date.now());
        await this.finishAbandonment();
        return;
      }
      if (this.snapshot.social?.lifecycle === 'terminal' || this.snapshot.social?.lifecycle === 'cleaned') {
        if (this.snapshot.phase === 'finished') {
          this.ensureMatchResult(
            this.snapshot,
            'finished',
            this.snapshot.resultReason ?? 'game_won',
            this.snapshot.endedAt ?? Date.now(),
          );
        }
        this.finishTerminalSocialCleanup();
      }
      await this.flushPendingResults();
      await this.scheduleNextAlarm();
    });
  }

  async initialize(input: {
    roomCode: string;
    matchId: string;
    host: PlayerIdentity;
    gameId?:
      | 'ludo'
      | 'uno'
      | 'carrom'
      | 'conversation_cards'
      | 'scribble'
      | 'guess_the_person'
      | 'darts'
      | 'truth_or_dare'
      | 'pen_fight';
    maxPlayers?: 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10;
    turnTimerSeconds?: 0 | 30 | 45 | 60 | 90;
    ruleset?:
      | 'classic'
      | 'quick_clash'
      | 'freestyle'
      | 'group_discussion'
      | 'round_robin'
      | 'indian_mix'
      | '301'
      | '501'
      | 'high_score'
      | 'best_of_3'
      | 'best_of_5';
    allowSpectators?: boolean;
    packId?: ConversationPackId;
    intensity?: ConversationIntensityFilter;
    todIntensity?: TruthOrDareIntensityFilter;
  }): Promise<void> {
    await this.initialized;
    if (this.snapshot) throw new Error('This room code is already in use.');
    const initial = createRoomSnapshot(input);
    this.commit({
      ...initial,
      offlineUntil: { ...initial.offlineUntil, [input.host.userId]: Date.now() + RECONNECT_GRACE_MS },
    });
    await this.scheduleNextAlarm();
  }

  override async fetch(request: Request): Promise<Response> {
    await this.initialized;
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('Expected a WebSocket upgrade.', { status: 426 });
    }

    const requestedSpectator = new URL(request.url).searchParams.get('spectator') === '1';
    const identityValue = request.headers.get('X-FC-Identity');
    if (!identityValue) return new Response('Authentication required.', { status: 401 });

    let identity: PlayerIdentity;
    try {
      const parsed = JSON.parse(identityValue) as unknown;
      if (
        !isRecord(parsed) ||
        typeof parsed.userId !== 'string' ||
        typeof parsed.username !== 'string' ||
        typeof parsed.displayName !== 'string'
      ) {
        return new Response('Invalid room identity.', { status: 401 });
      }
      identity = {
        userId: parsed.userId,
        username: parsed.username,
        displayName: parsed.displayName,
      };
    } catch {
      return new Response('Invalid room identity.', { status: 401 });
    }

    if (!this.snapshot) return new Response('Room not found.', { status: 404 });

    const blockList = this.parseBlockList(request.headers.get('X-FC-Block-List'));
    const blockListFetchedAt = this.parseBlockListFetchedAt(request.headers.get('X-FC-Block-List-Fetched-At'));

    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    const attachment: SessionAttachment = {
      userId: identity.userId,
      windowStartedAt: Date.now(),
      messageCount: 0,
      displayName: identity.displayName,
      mutedUserIds: [],
    };
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment(attachment);
    this.sessions.set(server, attachment);
    await this.authenticateSocket(server, attachment, identity, requestedSpectator, blockList, blockListFetchedAt);
    return new Response(null, { status: 101, webSocket: client });
  }

  override async webSocketMessage(socket: WebSocket, message: string | ArrayBuffer): Promise<void> {
    await this.initialized;
    const attachment = this.sessions.get(socket) ?? (socket.deserializeAttachment() as SessionAttachment | null);
    if (!attachment?.authenticated || attachment.left || attachment.replaced || !this.snapshot) {
      this.sendError(socket, 'ROOM_NOT_FOUND', 'This room is no longer available.');
      try {
        socket.close(4404, 'Room not found');
      } catch {
        // Already closed.
      }
      return;
    }
    if (this.isFinishedRoomExpired(this.snapshot, Date.now())) {
      this.sendError(socket, 'ROOM_EXPIRED', 'This finished room has expired and no longer accepts commands.');
      await this.cleanupFinishedRoom();
      await this.scheduleNextAlarm();
      return;
    }
    if (this.rateLimited(socket, attachment)) return;

    const messageBytes =
      typeof message === 'string' ? new TextEncoder().encode(message).byteLength : message.byteLength;
    if (messageBytes > MAX_MESSAGE_BYTES) {
      this.sendError(socket, 'MESSAGE_TOO_LARGE', 'The message is too large.');
      return;
    }

    let raw: string;
    try {
      raw = typeof message === 'string' ? message : new TextDecoder('utf-8', { fatal: true }).decode(message);
    } catch {
      this.sendError(socket, 'INVALID_MESSAGE', 'Send a valid UTF-8 room message.');
      return;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw) as unknown;
    } catch {
      this.sendError(socket, 'INVALID_MESSAGE', 'Send a valid room message.');
      return;
    }
    const command = parseClientMessage(parsed);
    if (!command) {
      this.sendError(socket, 'INVALID_MESSAGE', 'Send a supported room message.');
      return;
    }

    try {
      const state = this.snapshot;
      switch (command.type) {
        case 'sync':
          this.sendLobby(socket);
          this.sendGameState(socket, attachment.userId, Boolean(attachment.spectator));
          this.sendTurnTimer(socket, state);
          this.sendChatHistory(socket, attachment);
          return;
        case 'ready':
          if (attachment.spectator) {
            this.sendError(socket, 'NOT_ROOM_PLAYER', 'Spectators cannot change ready status.');
            return;
          }
          this.commit(setPlayerReady(state, attachment.userId, command.ready));
          this.publishLobby();
          return;
        case 'set_options': {
          if (attachment.spectator) {
            this.sendError(socket, 'NOT_ROOM_PLAYER', 'Spectators cannot change room options.');
            return;
          }
          const next = setRoomOptions(state, attachment.userId, command.maxPlayers, command.turnTimerSeconds, {
            ruleset: command.ruleset,
            allowSpectators: command.allowSpectators,
            packId: command.packId,
            intensity: command.intensity,
            todIntensity: command.todIntensity,
          });
          this.commit(next);
          this.publishLobby();
          if (!next.allowSpectators) {
            for (const [otherSocket, otherAttachment] of [...this.sessions.entries()]) {
              if (otherAttachment.spectator && !otherAttachment.left) {
                this.rejectSocket(
                  otherSocket,
                  otherAttachment,
                  'SPECTATORS_DISABLED',
                  'The host disabled spectators for this room.',
                );
              }
            }
          }
          return;
        }
        case 'start': {
          if (attachment.spectator) {
            this.sendError(socket, 'NOT_ROOM_PLAYER', 'Spectators cannot start the match.');
            return;
          }
          const next = startMatch(state, attachment.userId, Date.now(), secureRandom);
          this.commit(next);
          this.broadcast({ type: 'game_started', payload: { roomCode: next.roomCode } });
          this.publishLobby();
          this.publishGameStates();
          this.publishTurnTimer(next);
          await this.scheduleNextAlarm();
          return;
        }
        case 'game_action': {
          if (attachment.spectator) {
            this.sendError(socket, 'NOT_ROOM_PLAYER', 'Spectators cannot perform match actions.');
            return;
          }
          const transition = applyPlayerAction(state, attachment.userId, command.action, Date.now(), secureRandom);
          const next =
            transition.snapshot.phase === 'finished'
              ? {
                  ...transition.snapshot,
                  social: markSocialLifecycle(this.socialState(), 'terminal'),
                  resultReason: 'game_won' as const,
                }
              : transition.snapshot;
          this.commit(next);
          this.broadcast({ type: 'game_events', payload: { events: transition.events } });
          this.publishGameStates();
          if (transition.snapshot.phase === 'finished') this.broadcastTurnTimerDisabled();
          else this.publishTurnTimer(transition.snapshot);
          if (transition.snapshot.phase === 'finished') {
            this.ensureMatchResult(next, 'finished', 'game_won', next.endedAt ?? Date.now());
            this.finishTerminalSocialCleanup();
            await this.flushPendingResults();
          }
          await this.scheduleNextAlarm();
          return;
        }
        case 'send_chat': {
          if (attachment.spectator || !state.players.some((player) => player.userId === attachment.userId)) {
            this.sendError(socket, 'PERMISSION_DENIED', 'Only seated players can send chat messages.');
            return;
          }
          this.requireVerifiedPrivacy(attachment.userId);
          const accepted = recordChatMessage(this.socialState(), {
            senderId: attachment.userId,
            senderName:
              attachment.displayName ??
              state.players.find((player) => player.userId === attachment.userId)?.displayName ??
              'Player',
            text: command.text,
            now: Date.now(),
          });
          this.commit({ ...state, social: accepted.state });
          this.broadcastSocial(attachment.userId, { type: 'chat_message', payload: { message: accepted.message } });
          return;
        }
        case 'send_reaction': {
          this.requireVerifiedPrivacy(attachment.userId);
          const social = recordReaction(this.socialState(), {
            senderId: attachment.userId,
            emoji: command.emoji,
            now: Date.now(),
          });
          this.commit({ ...state, social });
          this.broadcastSocial(attachment.userId, {
            type: 'reaction',
            payload: {
              senderId: attachment.userId,
              senderName: attachment.displayName ?? 'Player',
              emoji: command.emoji,
              sentAt: Date.now(),
            },
          });
          return;
        }
        case 'send_sticker': {
          this.requireVerifiedPrivacy(attachment.userId);
          const social = recordSticker(this.socialState(), {
            senderId: attachment.userId,
            stickerId: command.stickerId,
            now: Date.now(),
          });
          this.commit({ ...state, social });
          this.broadcastSocial(attachment.userId, {
            type: 'sticker',
            payload: {
              senderId: attachment.userId,
              senderName: attachment.displayName ?? 'Player',
              stickerId: command.stickerId as RoomSocialStickerId,
              sentAt: Date.now(),
            },
          });
          return;
        }
        case 'send_interaction': {
          if (attachment.spectator || !state.players.some((player) => player.userId === attachment.userId)) {
            this.sendError(socket, 'PERMISSION_DENIED', 'Only seated players can initiate player interactions.');
            return;
          }
          if (
            command.targetPlayerId === attachment.userId ||
            !state.players.some((player) => player.userId === command.targetPlayerId)
          ) {
            this.sendError(socket, 'INVALID_INTERACTION', 'Choose another seated player in this room.');
            return;
          }
          this.requireVerifiedPrivacy(attachment.userId);
          if (!isSocialDeliveryAllowed(this.socialState(), attachment.userId, command.targetPlayerId)) {
            this.sendError(
              socket,
              'PRIVACY_BLOCKED',
              'This interaction is unavailable because a participant has not verified privacy or has blocked the other.',
            );
            return;
          }
          const social = recordInteraction(this.socialState(), {
            senderId: attachment.userId,
            targetPlayerId: command.targetPlayerId,
            interaction: command.interaction,
            now: Date.now(),
          });
          this.commit({ ...state, social });
          this.broadcastSocialToUser(command.targetPlayerId, attachment.userId, {
            type: 'interaction',
            payload: {
              senderId: attachment.userId,
              senderName: attachment.displayName ?? 'Player',
              interaction: command.interaction,
              targetPlayerId: command.targetPlayerId,
              sentAt: Date.now(),
            },
          });
          return;
        }
        case 'set_mute': {
          if (
            command.targetUserId === attachment.userId ||
            (!state.players.some((player) => player.userId === command.targetUserId) &&
              ![...this.sessions.values()].some((item) => item.userId === command.targetUserId && !item.left))
          ) {
            this.sendError(socket, 'INVALID_MUTE_TARGET', 'Choose another participant in this room.');
            return;
          }
          const muted = new Set(attachment.mutedUserIds ?? []);
          if (command.muted) muted.add(command.targetUserId);
          else muted.delete(command.targetUserId);
          attachment.mutedUserIds = [...muted];
          socket.serializeAttachment(attachment);
          return;
        }
        case 'leave_room':
          await this.leaveSocket(socket, attachment);
          return;
      }
    } catch (error) {
      this.sendError(
        socket,
        errorCode(error),
        error instanceof Error ? error.message : 'The room action could not be completed.',
        error instanceof SocialRuleError ? error.retryAfterMs : undefined,
      );
    }
  }

  override async webSocketClose(socket: WebSocket, code: number, reason: string, wasClean: boolean): Promise<void> {
    void wasClean;
    try {
      if (code >= 1000 && code < 5000 && ![1004, 1005, 1006, 1015].includes(code)) {
        socket.close(code, reason);
      } else {
        socket.close();
      }
    } catch {
      // The peer may already have closed the transport.
    }

    await this.initialized;
    const attachment = this.sessions.get(socket) ?? (socket.deserializeAttachment() as SessionAttachment | null);
    this.sessions.delete(socket);
    if (!attachment?.authenticated || !attachment.userId || attachment.left || attachment.replaced || !this.snapshot)
      return;
    if (attachment.spectator) return;

    const anotherSession = [...this.sessions.entries()].some(
      ([otherSocket, otherAttachment]) =>
        otherSocket !== socket &&
        otherAttachment.authenticated &&
        !otherAttachment.spectator &&
        !otherAttachment.left &&
        !otherAttachment.replaced &&
        otherAttachment.userId === attachment.userId,
    );
    const next = disconnectPlayer(this.snapshot, attachment.userId, Date.now(), anotherSession, RECONNECT_GRACE_MS);
    if (next === this.snapshot) return;
    this.commit(next);
    this.publishLobby();
    await this.scheduleNextAlarm();
  }

  override async webSocketError(socket: WebSocket, _error: unknown): Promise<void> {
    void _error;
    await this.webSocketClose(socket, 1006, 'WebSocket error', false);
  }

  override async alarm(): Promise<void> {
    await this.initialized;
    if (!this.snapshot) {
      await this.flushPendingResults();
      await this.scheduleNextAlarm();
      return;
    }

    const now = Date.now();
    const result = applyRoomAlarm(this.snapshot, now, secureRandom);
    if (result.timedOutPlayerId && result.events.length > 0) {
      this.broadcast({ type: 'turn_timed_out', payload: { playerId: result.timedOutPlayerId } });
      this.broadcast({ type: 'game_events', payload: { events: result.events } });
    } else if (result.events.length > 0) {
      this.broadcast({ type: 'game_events', payload: { events: result.events } });
    }

    if (result.changed) {
      const next =
        result.snapshot.phase === 'finished'
          ? {
              ...result.snapshot,
              endedAt: result.snapshot.endedAt ?? now,
              social: markSocialLifecycle(this.socialState(), 'terminal'),
              resultReason: 'turn_timeout_or_auto_play' as const,
            }
          : result.snapshot;
      this.commit(next);
      this.publishLobby();
      this.publishGameStates();
      if (result.snapshot.phase === 'finished') this.broadcastTurnTimerDisabled();
      else this.publishTurnTimer(result.snapshot);
    }
    if (this.snapshot?.phase === 'finished' && this.socialState().lifecycle === 'terminal') {
      this.ensureMatchResult(
        this.snapshot,
        'finished',
        this.snapshot.resultReason ?? 'turn_timeout_or_auto_play',
        this.snapshot.endedAt ?? now,
      );
      this.finishTerminalSocialCleanup();
      await this.flushPendingResults();
      await this.scheduleNextAlarm();
      return;
    }
    if (this.snapshot?.phase === 'lobby' && this.snapshot.players.length === 0) {
      await this.abandonRoom(this.snapshot);
      return;
    }
    if (this.snapshot && this.isAllMatchPlayersExpired(this.snapshot, now)) {
      await this.abandonRoom(this.snapshot);
      return;
    }
    if (
      this.snapshot?.phase === 'finished' &&
      this.socialState().lifecycle === 'cleaned' &&
      (this.sessions.size === 0 ||
        (this.snapshot.endedAt !== null && now - this.snapshot.endedAt >= FINISHED_ROOM_TTL_MS))
    ) {
      await this.cleanupFinishedRoom();
    }
    await this.flushPendingResults();
    await this.scheduleNextAlarm();
  }

  private async authenticateSocket(
    socket: WebSocket,
    attachment: SessionAttachment,
    identity: PlayerIdentity,
    requestedSpectator: boolean,
    blockList: string[] | null,
    blockListFetchedAt: number | null,
  ): Promise<void> {
    const state = this.snapshot;
    if (!state) {
      this.rejectSocket(socket, attachment, 'ROOM_NOT_FOUND', 'This room is no longer available.');
      return;
    }

    const hasActiveSocket = [...this.sessions.entries()].some(
      ([otherSocket, otherAttachment]) =>
        otherSocket !== socket &&
        otherAttachment.authenticated &&
        !otherAttachment.left &&
        !otherAttachment.replaced &&
        otherAttachment.userId === identity.userId,
    );

    try {
      const alreadySeated = state.players.some((player) => player.userId === identity.userId);
      // An account may open additional explicitly read-only sessions without claiming another seat.
      const spectator = requestedSpectator || (!alreadySeated && state.phase !== 'lobby');
      if (spectator && state.allowSpectators === false) {
        this.rejectSocket(socket, attachment, 'SPECTATORS_DISABLED', 'Spectators are not allowed in this room.');
        return;
      }
      const next = spectator ? state : connectPlayer(state, identity, Date.now(), hasActiveSocket);
      attachment.left = false;
      attachment.replaced = false;
      attachment.displayName = identity.displayName;
      attachment.mutedUserIds ??= [];
      attachment.spectator = spectator;
      attachment.authenticated = true;
      socket.serializeAttachment(attachment);
      this.sessions.set(socket, attachment);
      if (!spectator) {
        this.commit(next);
        this.publishLobby();
        await this.scheduleNextAlarm();
      }
      if (this.snapshot?.social?.lifecycle === 'active') {
        const social = setSocialPrivacy(
          this.socialState(),
          identity.userId,
          blockList !== null && blockListFetchedAt !== null,
          blockList ?? [],
          blockListFetchedAt ?? Date.now(),
        );
        this.commit({ ...this.snapshot, social });
      }
      this.send(socket, { type: 'authenticated', roomCode: next.roomCode, role: spectator ? 'spectator' : 'player' });
      if (spectator) this.sendLobby(socket);
      this.sendGameState(socket, identity.userId, spectator);
      this.sendTurnTimer(socket, next);
      this.sendChatHistory(socket, attachment);
    } catch (error) {
      this.rejectSocket(
        socket,
        attachment,
        errorCode(error),
        error instanceof Error ? error.message : 'Could not join room.',
      );
    }
  }

  private rejectSocket(socket: WebSocket, attachment: SessionAttachment, code: string, message: string): void {
    attachment.left = true;
    socket.serializeAttachment(attachment);
    this.sessions.delete(socket);
    this.sendError(socket, code, message);
    socket.close(socketCloseCode(code), code);
  }

  private async leaveSocket(socket: WebSocket, attachment: SessionAttachment): Promise<void> {
    if (!this.snapshot) return;
    attachment.left = true;
    socket.serializeAttachment(attachment);
    this.sessions.delete(socket);
    if (attachment.spectator) {
      socket.close(1000, 'Left room');
      return;
    }
    const next = leavePlayer(this.snapshot, attachment.userId, Date.now(), RECONNECT_GRACE_MS);
    socket.close(1000, 'Left room');
    if (next.phase === 'lobby' && next.players.length === 0) {
      await this.abandonRoom(next);
      return;
    }
    this.commit(next);
    this.publishLobby();
    await this.flushPendingResults();
    await this.scheduleNextAlarm();
  }

  private async scheduleNextAlarm(): Promise<void> {
    const now = Date.now();
    const roomAlarmAt = this.snapshot ? getNextAlarmAt(this.snapshot, now) : null;
    const finishedCleanupAt =
      this.snapshot?.phase === 'finished' && this.snapshot.endedAt !== null
        ? this.snapshot.endedAt + FINISHED_ROOM_TTL_MS
        : null;
    const outboxRows = this.ctx.storage.sql
      .exec<{ next_attempt_at: number | null }>('SELECT MIN(next_attempt_at) AS next_attempt_at FROM result_outbox')
      .toArray();
    const resultAlarmAt = outboxRows[0]?.next_attempt_at ?? null;
    const deadlines = [roomAlarmAt, finishedCleanupAt, resultAlarmAt].filter(
      (value): value is number => typeof value === 'number' && value > 0,
    );
    if (deadlines.length === 0) {
      await this.ctx.storage.deleteAlarm();
      return;
    }
    await this.ctx.storage.setAlarm(Math.max(now + 100, Math.min(...deadlines)));
  }

  async getVoiceParticipant(
    userId: string,
  ): Promise<{ userId: string; displayName: string; role: 'player' | 'spectator' } | null> {
    await this.initialized;
    if (!this.snapshot) return null;
    for (const attachment of this.sessions.values()) {
      if (attachment.authenticated && attachment.userId === userId && !attachment.left && !attachment.replaced) {
        const player = this.snapshot.players.find((item) => item.userId === userId);
        const role: 'player' | 'spectator' = attachment.spectator ? 'spectator' : player ? 'player' : 'spectator';
        const displayName = player?.displayName ?? attachment.displayName ?? 'Player';
        return { userId, displayName, role };
      }
    }
    return null;
  }

  async isActiveParticipantPair(input: { userId: string; targetUserId: string }): Promise<boolean> {
    await this.initialized;
    if (!this.snapshot || this.snapshot.social?.lifecycle !== 'active' || input.userId === input.targetUserId)
      return false;
    return this.hasActiveParticipantSession(input.userId) && this.hasActiveParticipantSession(input.targetUserId);
  }

  async preparePrivacyChange(input: { userId: string; targetUserId: string }): Promise<number> {
    await this.initialized;
    const state = this.snapshot;
    if (!state || state.social?.lifecycle !== 'active')
      throw new Error('Social actions are not available in this room.');
    if (
      !this.hasActiveParticipantSession(input.userId) ||
      !this.hasActiveParticipantSession(input.targetUserId) ||
      input.userId === input.targetUserId
    ) {
      throw new Error('Both accounts must be connected participants in this room.');
    }
    const currentPrivacy = this.socialState().privacyByUser[input.userId];
    const privacyRevision = Math.max(Date.now(), (currentPrivacy?.updatedAt ?? 0) + 1);
    this.commit({
      ...state,
      social: setSocialPrivacy(this.socialState(), input.userId, false, [], privacyRevision, true, true),
    });
    return privacyRevision;
  }

  async applyPrivacyBlockList(input: {
    userId: string;
    targetUserId: string;
    blockedUserIds: string[];
    updatedAt: number;
    privacyRevision: number;
  }): Promise<void> {
    await this.initialized;
    const state = this.snapshot;
    if (!state || state.social?.lifecycle !== 'active')
      throw new Error('Social actions are not available in this room.');
    if (
      !this.hasActiveParticipantSession(input.userId) ||
      !this.hasActiveParticipantSession(input.targetUserId) ||
      input.userId === input.targetUserId
    ) {
      throw new Error('The room participants changed before the privacy update was applied.');
    }
    if (
      !this.isValidBlockList(input.blockedUserIds) ||
      !Number.isFinite(input.updatedAt) ||
      input.updatedAt <= 0 ||
      input.updatedAt > Date.now() + 1_000 ||
      !Number.isFinite(input.privacyRevision)
    ) {
      throw new Error('The refreshed block list is malformed.');
    }
    const currentPrivacy = this.socialState().privacyByUser[input.userId];
    if (!currentPrivacy?.pending || currentPrivacy.updatedAt !== input.privacyRevision) {
      throw new Error('A newer privacy update is already in progress. Reconnect to refresh privacy.');
    }
    const appliedAt = Math.max(input.updatedAt, input.privacyRevision + 1);
    const social = setSocialPrivacy(
      this.socialState(),
      input.userId,
      true,
      input.blockedUserIds,
      appliedAt,
      false,
      true,
    );
    const privacy = social.privacyByUser[input.userId];
    if (!privacy?.verified || privacy.pending || privacy.updatedAt !== appliedAt) {
      throw new Error('A newer privacy update is already in progress. Reconnect to refresh privacy.');
    }
    this.commit({ ...state, social });
  }

  private hasActiveParticipantSession(userId: string): boolean {
    return [...this.sessions.values()].some(
      (attachment) =>
        attachment.authenticated && attachment.userId === userId && !attachment.left && !attachment.replaced,
    );
  }

  private isUuid(value: unknown): value is string {
    return (
      typeof value === 'string' &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
    );
  }

  private isValidBlockList(value: unknown): value is string[] {
    return (
      Array.isArray(value) &&
      value.length <= 100 &&
      value.every((entry) => this.isUuid(entry)) &&
      new Set(value).size === value.length
    );
  }

  private parseBlockList(value: string | null): string[] | null {
    if (value === null) return null;
    try {
      const parsed: unknown = JSON.parse(value);
      return this.isValidBlockList(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }

  private parseBlockListFetchedAt(value: string | null): number | null {
    if (value === null) return null;
    const timestamp = Number(value);
    return Number.isFinite(timestamp) && timestamp > 0 && timestamp <= Date.now() + 1_000 ? timestamp : null;
  }

  private socialState(): RoomSocialState {
    return this.snapshot?.social ?? createSocialState();
  }

  private requireVerifiedPrivacy(userId: string): void {
    const state = this.socialState();
    if (state.lifecycle !== 'active')
      throw new SocialRuleError('SOCIAL_CLOSED', 'Social features are closed for this match.');
    if (!state.privacyByUser[userId]?.verified) {
      throw new SocialRuleError(
        'SOCIAL_CLOSED',
        'Privacy verification is unavailable. Reconnect when your connection is restored.',
      );
    }
  }

  private broadcastSocial(senderId: string, message: ServerMessage): void {
    const social = this.socialState();
    for (const [socket, attachment] of this.sessions.entries()) {
      if (!attachment.authenticated || attachment.left || attachment.replaced || !attachment.userId) continue;
      if (!isSocialDeliveryAllowed(social, senderId, attachment.userId, attachment.mutedUserIds ?? [])) continue;
      this.send(socket, message);
    }
  }

  private broadcastSocialToUser(recipientId: string, senderId: string, message: ServerMessage): void {
    const social = this.socialState();
    for (const [socket, attachment] of this.sessions.entries()) {
      if (!attachment.authenticated || attachment.left || attachment.replaced || attachment.userId !== recipientId)
        continue;
      if (!isSocialDeliveryAllowed(social, senderId, recipientId, attachment.mutedUserIds ?? [])) continue;
      this.send(socket, message);
    }
  }

  private sendChatHistory(socket: WebSocket, attachment: SessionAttachment): void {
    const social = this.socialState();
    if (!social.privacyByUser[attachment.userId]?.verified || social.lifecycle !== 'active') {
      this.send(socket, { type: 'chat_history', payload: { messages: [] } });
      return;
    }
    const messages = social.chatHistory.filter((message) =>
      isSocialDeliveryAllowed(social, message.senderId, attachment.userId, attachment.mutedUserIds ?? []),
    );
    this.send(socket, { type: 'chat_history', payload: { messages } });
  }

  private closeOrphanedSockets(): void {
    for (const socket of this.ctx.getWebSockets()) {
      try {
        socket.close(4404, 'Room no longer exists');
      } catch {
        /* already closed */
      }
    }
    this.sessions.clear();
  }

  private finishTerminalSocialCleanup(): void {
    const state = this.snapshot;
    if (!state) return;
    const social = this.socialState();
    if (social.lifecycle !== 'cleaned') {
      this.commit({ ...state, social: cleanSocialState('cleaned') });
    }
    for (const [socket, attachment] of this.sessions.entries()) {
      attachment.mutedUserIds = [];
      socket.serializeAttachment(attachment);
    }
    this.broadcast({ type: 'social_closed', payload: { reason: 'match_finished' } });
  }

  private async abandonRoom(state: RoomSnapshot): Promise<void> {
    const emptyLobby = state.phase === 'lobby';
    const reason = emptyLobby ? 'empty_lobby' : 'all_players_expired';
    this.ensureMatchResult(state, 'abandoned', reason, Date.now());
    const social = markSocialLifecycle(state.social ?? createSocialState(), 'abandoned');
    this.commit({ ...state, endedAt: emptyLobby ? null : Date.now(), social });
    await this.finishAbandonment();
    await this.flushPendingResults();
    await this.scheduleNextAlarm();
  }

  private isFinishedRoomExpired(state: RoomSnapshot, now: number): boolean {
    return (
      state.phase === 'finished' &&
      state.social?.lifecycle === 'cleaned' &&
      state.endedAt !== null &&
      now - state.endedAt >= FINISHED_ROOM_TTL_MS
    );
  }

  private collectActiveSockets(): Set<WebSocket> {
    const sockets = new Set<WebSocket>();
    for (const socket of this.sessions.keys()) sockets.add(socket);
    for (const socket of this.ctx.getWebSockets()) sockets.add(socket);
    return sockets;
  }

  private closeAllSockets(code: number, reason: string, closeMessage?: ServerMessage): void {
    const sockets = this.collectActiveSockets();
    for (const socket of sockets) {
      const attachment = this.sessions.get(socket);
      if (attachment) {
        attachment.left = true;
        try {
          socket.serializeAttachment(attachment);
        } catch {
          // Ignore serialization failures on closing sockets.
        }
      }
      if (closeMessage) this.send(socket, closeMessage);
      try {
        socket.close(code, reason);
      } catch {
        /* already closed */
      }
    }
    this.sessions.clear();
  }

  private async cleanupFinishedRoom(): Promise<void> {
    const state = this.snapshot;
    if (!state) {
      this.closeAllSockets(1000, 'Room expired');
      return;
    }

    if (state.phase === 'finished') {
      this.ensureMatchResult(state, 'finished', state.resultReason ?? 'game_won', state.endedAt ?? Date.now());
    }

    this.closeAllSockets(1000, 'Room expired', {
      type: 'room_closed',
      payload: {
        reason: 'finished_expired',
        roomCode: state.roomCode,
        message: 'This finished room has expired and is now closed.',
      },
    });
    this.ctx.storage.sql.exec('DELETE FROM room_state WHERE id = 1');
    this.snapshot = null;
  }

  private async finishAbandonment(): Promise<void> {
    const state = this.snapshot;
    if (!state) return;
    this.commit({ ...state, social: cleanSocialState('abandoned') });
    this.closeAllSockets(4404, 'Room abandoned', {
      type: 'room_closed',
      payload: {
        reason: 'room_abandoned',
        roomCode: state.roomCode,
        message: 'This room has been closed.',
      },
    });
    this.ctx.storage.sql.exec('DELETE FROM room_state WHERE id = 1');
    this.snapshot = null;
    await this.scheduleNextAlarm();
  }

  private isAllMatchPlayersExpired(state: RoomSnapshot, now: number): boolean {
    return (
      state.phase === 'playing' &&
      state.players.length > 0 &&
      state.players.every(
        (player) =>
          !player.connected &&
          typeof state.offlineUntil[player.userId] === 'number' &&
          state.offlineUntil[player.userId]! <= now,
      )
    );
  }

  private sendLobby(socket: WebSocket): void {
    if (this.snapshot) this.send(socket, { type: 'lobby_state', payload: getLobbyView(this.snapshot) });
  }

  private publishLobby(): void {
    if (this.snapshot) this.broadcast({ type: 'lobby_state', payload: getLobbyView(this.snapshot) });
  }

  private sendGameState(socket: WebSocket, userId: string, spectator = false): void {
    if (!this.snapshot?.gameState) return;
    const isPlayer = !spectator && this.snapshot.players.some((player) => player.userId === userId);
    const view = isPlayer ? getPlayerPublicView(this.snapshot, userId) : getSpectatorPublicView(this.snapshot, userId);
    if (view) this.send(socket, { type: 'game_state', payload: view });
  }

  private publishGameStates(): void {
    for (const [socket, attachment] of this.sessions.entries()) {
      if (attachment.authenticated && !attachment.left && !attachment.replaced && attachment.userId)
        this.sendGameState(socket, attachment.userId, Boolean(attachment.spectator));
    }
  }

  private sendTurnTimer(socket: WebSocket, state: RoomSnapshot): void {
    const enabled = state.turnDeadlineAt !== null && state.phase === 'playing';
    this.send(socket, {
      type: 'turn_timer',
      payload: {
        enabled,
        playerId: enabled ? getCurrentPlayerId(state.gameState) : null,
        expiresAt: enabled ? state.turnDeadlineAt : null,
      },
    });
  }

  private publishTurnTimer(state: RoomSnapshot): void {
    const enabled = state.turnDeadlineAt !== null && state.phase === 'playing';
    this.broadcast({
      type: 'turn_timer',
      payload: {
        enabled,
        playerId: enabled ? getCurrentPlayerId(state.gameState) : null,
        expiresAt: enabled ? state.turnDeadlineAt : null,
      },
    });
  }

  private broadcastTurnTimerDisabled(): void {
    this.broadcast({ type: 'turn_timer', payload: { enabled: false, playerId: null, expiresAt: null } });
  }

  private broadcast(message: ServerMessage): void {
    for (const [socket, attachment] of this.sessions.entries()) {
      if (attachment.authenticated && !attachment.left && !attachment.replaced && attachment.userId)
        this.send(socket, message);
    }
  }

  private send(socket: WebSocket, message: ServerMessage): void {
    try {
      socket.send(JSON.stringify(message));
    } catch {
      // A stale socket will be removed by the close/error lifecycle callback.
    }
  }

  private sendError(socket: WebSocket, code: string, message: string, retryAfterMs?: number): void {
    this.send(socket, {
      type: 'room_error',
      payload: { code, message, ...(retryAfterMs === undefined ? {} : { retryAfterMs }) },
    });
  }

  private rateLimited(socket: WebSocket, attachment: SessionAttachment): boolean {
    const now = Date.now();
    if (now - attachment.windowStartedAt >= 1_000) {
      attachment.windowStartedAt = now;
      attachment.messageCount = 0;
    }
    attachment.messageCount += 1;
    socket.serializeAttachment(attachment);
    if (attachment.messageCount <= MAX_MESSAGES_PER_SECOND) return false;
    this.sendError(socket, 'RATE_LIMITED', 'Too many messages. Slow down.');
    return true;
  }

  async consumeAdminRequestId(requestId: string, expiresAt: number): Promise<boolean> {
    await this.initialized;
    const now = Date.now();
    this.ctx.storage.sql.exec('DELETE FROM admin_request_nonces WHERE expires_at <= ?', now);
    const existing = this.ctx.storage.sql
      .exec<{ request_id: string }>('SELECT request_id FROM admin_request_nonces WHERE request_id = ?', requestId)
      .toArray();
    if (existing.length > 0) return false;
    this.ctx.storage.sql.exec(
      'INSERT INTO admin_request_nonces (request_id, expires_at) VALUES (?, ?)',
      requestId,
      expiresAt,
    );
    return true;
  }

  async listDeadLetterResults(): Promise<DeadLetterResultRecord[]> {
    await this.initialized;
    const rows = this.ctx.storage.sql
      .exec<{
        match_id: string;
        attempts: number;
        last_status: number | null;
        failure_kind: DeadLetterReason;
        error_summary: string;
        failed_at: number;
      }>(
        'SELECT match_id, attempts, last_status, failure_kind, error_summary, failed_at FROM result_dead_letter ORDER BY failed_at ASC',
      )
      .toArray();
    return rows.map((row) => ({
      matchId: row.match_id,
      attempts: row.attempts,
      lastStatus: row.last_status,
      failureKind: row.failure_kind,
      errorSummary: row.error_summary,
      failedAt: row.failed_at,
    }));
  }

  async requeueDeadLetterResults(matchId?: string): Promise<number> {
    await this.initialized;
    const rows = matchId
      ? this.ctx.storage.sql
          .exec<{
            match_id: string;
            payload: string;
          }>('SELECT match_id, payload FROM result_dead_letter WHERE match_id = ?', matchId)
          .toArray()
      : this.ctx.storage.sql
          .exec<{ match_id: string; payload: string }>('SELECT match_id, payload FROM result_dead_letter')
          .toArray();

    if (rows.length === 0) return 0;

    const now = Date.now();
    for (const row of rows) {
      this.ctx.storage.sql.exec(
        'INSERT INTO result_outbox (match_id, payload, attempts, next_attempt_at, last_status) VALUES (?, ?, 0, ?, NULL) ON CONFLICT(match_id) DO UPDATE SET attempts = 0, next_attempt_at = excluded.next_attempt_at, last_status = NULL',
        row.match_id,
        row.payload,
        now,
      );
      this.ctx.storage.sql.exec('DELETE FROM result_dead_letter WHERE match_id = ?', row.match_id);
    }

    await this.flushPendingResults();
    await this.scheduleNextAlarm();
    return rows.length;
  }

  private ensureMatchResult(
    snapshot: RoomSnapshot,
    status: 'finished' | 'abandoned',
    reason: string,
    endedAt: number,
  ): void {
    const payload = buildMatchResultPayload(snapshot, status, endedAt, reason);
    if (!payload) return;
    const deadLettered = this.ctx.storage.sql
      .exec<{ match_id: string }>('SELECT match_id FROM result_dead_letter WHERE match_id = ?', payload.matchId)
      .toArray();
    if (deadLettered.length > 0) return;
    this.ctx.storage.sql.exec(
      'INSERT OR IGNORE INTO result_outbox (match_id, payload, attempts, next_attempt_at, last_status) VALUES (?, ?, 0, ?, NULL)',
      payload.matchId,
      JSON.stringify(payload),
      Date.now(),
    );
  }

  private moveResultToDeadLetter(
    item: { match_id: string; payload: string },
    attempts: number,
    lastStatus: number | null,
    failureKind: DeadLetterReason,
    errorSummary: string,
  ): void {
    const failedAt = Date.now();
    this.ctx.storage.sql.exec(
      'INSERT INTO result_dead_letter (match_id, payload, attempts, last_status, failure_kind, error_summary, failed_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(match_id) DO UPDATE SET payload = excluded.payload, attempts = excluded.attempts, last_status = excluded.last_status, failure_kind = excluded.failure_kind, error_summary = excluded.error_summary, failed_at = excluded.failed_at',
      item.match_id,
      item.payload,
      attempts,
      lastStatus,
      failureKind,
      errorSummary,
      failedAt,
    );
    this.ctx.storage.sql.exec('DELETE FROM result_outbox WHERE match_id = ?', item.match_id);
  }

  private async flushPendingResults(): Promise<void> {
    const now = Date.now();
    const pending = this.ctx.storage.sql
      .exec<{
        match_id: string;
        payload: string;
        attempts: number;
      }>(
        'SELECT match_id, payload, attempts FROM result_outbox WHERE next_attempt_at <= ? ORDER BY next_attempt_at ASC LIMIT 5',
        now,
      )
      .toArray();

    for (const item of pending) {
      let status = 0;
      let retryAfterHeader: string | null = null;
      let errorDetail: string | null;

      const controller = new AbortController();
      const timeoutHandle = setTimeout(() => controller.abort(), RESULT_UPLOAD_TIMEOUT_MS);
      try {
        const timestamp = String(Math.floor(Date.now() / 1000));
        const signature = await signResultRequest(
          this.appEnv.RESULTS_HMAC_SECRET,
          timestamp,
          item.match_id,
          item.payload,
        );
        const response = await fetch(
          `${this.appEnv.SUPABASE_URL.replace(/\/$/, '')}/functions/v1/record-match-result`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Idempotency-Key': item.match_id,
              'x-fc-timestamp': timestamp,
              'x-fc-request-id': item.match_id,
              'x-fc-signature': signature,
            },
            body: item.payload,
            signal: controller.signal,
          },
        );
        status = response.status;
        retryAfterHeader = response.headers.get('Retry-After');
        if (response.ok) {
          this.ctx.storage.sql.exec('DELETE FROM result_outbox WHERE match_id = ?', item.match_id);
          this.ctx.storage.sql.exec('DELETE FROM result_dead_letter WHERE match_id = ?', item.match_id);
          continue;
        }
        try {
          const text = await response.text();
          errorDetail = text.slice(0, 200);
        } catch {
          errorDetail = response.statusText || null;
        }
      } catch (error) {
        // A network/timeout/signing error keeps status 0 for temporary retry diagnostics.
        errorDetail = error instanceof Error ? `${error.name}: ${error.message}` : 'Unknown upload error';
      } finally {
        clearTimeout(timeoutHandle);
      }

      const attempts = item.attempts + 1;
      const errorSummary = sanitizeErrorSummary(status, errorDetail);
      const decision = decideResultUploadFailure({
        status,
        attempts,
        retryAfterHeader,
        nowMs: Date.now(),
        rng: secureRandom,
      });

      if (decision.action === 'dead_letter') {
        this.moveResultToDeadLetter(item, attempts, status === 0 ? null : status, decision.failureKind, errorSummary);
        console.error('[Friendly Clash] Match result moved to dead-letter storage', {
          matchId: item.match_id,
          status,
          attempts,
          failureKind: decision.failureKind,
          errorSummary,
        });
        continue;
      }

      console.warn('[Friendly Clash] Match result upload failed; scheduling retry', {
        matchId: item.match_id,
        status,
        attempts,
        failureKind: decision.failureKind,
        retryDelayMs: decision.delayMs,
        retryAfterMs: decision.retryAfterMs,
        errorSummary,
      });
      this.ctx.storage.sql.exec(
        'UPDATE result_outbox SET attempts = ?, next_attempt_at = ?, last_status = ? WHERE match_id = ?',
        attempts,
        Date.now() + decision.delayMs,
        status,
        item.match_id,
      );
    }
  }

  private commit(next: RoomSnapshot): void {
    this.ctx.storage.sql.exec(
      'INSERT INTO room_state (id, data) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data',
      JSON.stringify(next),
    );
    this.snapshot = next;
  }
}
