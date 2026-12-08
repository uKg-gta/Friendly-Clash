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
  leavePlayer,
  setPlayerReady,
  setRoomOptions,
  startMatch,
  type PlayerIdentity,
  type RoomSnapshot,
  type RoomSocialState,
  SocialRuleError,
  createSocialState,
  cleanSocialState,
  markSocialLifecycle,
  setSocialPrivacy,
  isSocialDeliveryAllowed,
  recordChatMessage,
  recordReaction,
  recordInteraction,
} from '@friendly-clash/room-core';
import { parseClientMessage, type ServerMessage } from '@friendly-clash/protocol';

const RECONNECT_GRACE_MS = 120_000;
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
    default:
      return 4400;
  }
}

export class LudoRoom extends DurableObject<Env> {
  private snapshot: RoomSnapshot | null = null;
  private readonly sessions = new Map<WebSocket, SessionAttachment>();
  private readonly initialized: Promise<void>;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.initialized = this.ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(
        'CREATE TABLE IF NOT EXISTS room_state (id INTEGER PRIMARY KEY CHECK (id = 1), data TEXT NOT NULL)',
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
        await this.ctx.storage.deleteAlarm();
        return;
      }
      if (!this.snapshot.social) this.commit({ ...this.snapshot, social: createSocialState() });
      if (this.snapshot.social?.lifecycle === 'abandoned') {
        await this.finishAbandonment();
        return;
      }
      if (this.snapshot.social?.lifecycle === 'terminal' || this.snapshot.social?.lifecycle === 'cleaned')
        this.finishTerminalSocialCleanup();
      await this.scheduleNextAlarm();
    });
  }

  async initialize(input: { roomCode: string; host: PlayerIdentity }): Promise<void> {
    await this.initialized;
    if (this.snapshot) throw new Error('This room code is already in use.');
    this.commit(createRoomSnapshot(input));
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
      socket.close(4404, 'Room not found');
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
          this.sendGameState(socket, attachment.userId);
          this.sendChatHistory(socket, attachment);
          return;
        case 'ready':
          this.commit(setPlayerReady(state, attachment.userId, command.ready));
          this.publishLobby();
          return;
        case 'set_options':
          this.commit(setRoomOptions(state, attachment.userId, command.maxPlayers, command.turnTimerSeconds));
          this.publishLobby();
          return;
        case 'start': {
          const next = startMatch(state, attachment.userId, Date.now());
          this.commit(next);
          this.broadcast({ type: 'game_started', payload: { roomCode: next.roomCode } });
          this.publishLobby();
          this.publishGameStates();
          this.publishTurnTimer(next);
          await this.scheduleNextAlarm();
          return;
        }
        case 'game_action': {
          const transition = applyPlayerAction(state, attachment.userId, command.action, Date.now(), secureRandom);
          const next =
            transition.snapshot.phase === 'finished'
              ? { ...transition.snapshot, social: markSocialLifecycle(this.socialState(), 'terminal') }
              : transition.snapshot;
          this.commit(next);
          this.broadcast({ type: 'game_events', payload: { events: transition.events } });
          this.publishGameStates();
          if (transition.snapshot.phase === 'finished') this.broadcastTurnTimerDisabled();
          else this.publishTurnTimer(transition.snapshot);
          if (transition.snapshot.phase === 'finished') this.finishTerminalSocialCleanup();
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

    const anotherSession = [...this.sessions.entries()].some(
      ([otherSocket, otherAttachment]) =>
        otherSocket !== socket &&
        otherAttachment.authenticated &&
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

  override async alarm(): Promise<void> {
    await this.initialized;
    if (!this.snapshot) return;

    const now = Date.now();
    const result = applyRoomAlarm(this.snapshot, now, secureRandom);
    if (result.timedOutPlayerId && result.events.length > 0) {
      this.broadcast({ type: 'turn_timed_out', payload: { playerId: result.timedOutPlayerId } });
      this.broadcast({ type: 'game_events', payload: { events: result.events } });
    }

    if (result.changed) {
      const next =
        result.snapshot.phase === 'finished'
          ? { ...result.snapshot, social: markSocialLifecycle(this.socialState(), 'terminal') }
          : result.snapshot;
      this.commit(next);
      this.publishLobby();
      this.publishGameStates();
      if (result.snapshot.phase === 'finished') this.broadcastTurnTimerDisabled();
      else this.publishTurnTimer(result.snapshot);
    }
    if (this.snapshot?.phase === 'finished' && this.socialState().lifecycle === 'terminal') {
      this.finishTerminalSocialCleanup();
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
      this.sendGameState(socket, identity.userId);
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
    const next = leavePlayer(this.snapshot, attachment.userId, Date.now(), RECONNECT_GRACE_MS);
    socket.close(1000, 'Left room');
    if (next.phase === 'lobby' && next.players.length === 0) {
      await this.abandonRoom(next);
      return;
    }
    this.commit(next);
    this.publishLobby();
    await this.scheduleNextAlarm();
  }

  private async scheduleNextAlarm(): Promise<void> {
    if (!this.snapshot) return;
    const nextAlarmAt = getNextAlarmAt(this.snapshot, Date.now());
    if (nextAlarmAt === null) {
      await this.ctx.storage.deleteAlarm();
      return;
    }
    await this.ctx.storage.setAlarm(nextAlarmAt);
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
    const social = markSocialLifecycle(state.social ?? createSocialState(), 'abandoned');
    this.commit({ ...state, social });
    await this.finishAbandonment();
  }

  private async finishAbandonment(): Promise<void> {
    const state = this.snapshot;
    if (!state) return;
    this.commit({ ...state, social: cleanSocialState('abandoned') });
    for (const socket of this.ctx.getWebSockets()) {
      try {
        socket.close(4404, 'Room abandoned');
      } catch {
        /* already closed */
      }
    }
    this.sessions.clear();
    this.ctx.storage.sql.exec('DELETE FROM room_state WHERE id = 1');
    this.snapshot = null;
    await this.ctx.storage.deleteAlarm();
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

  private sendGameState(socket: WebSocket, userId: string): void {
    if (!this.snapshot?.gameState) return;
    const isPlayer = this.snapshot.players.some((player) => player.userId === userId);
    const view = isPlayer ? getPlayerPublicView(this.snapshot, userId) : getSpectatorPublicView(this.snapshot, userId);
    if (view) this.send(socket, { type: 'game_state', payload: view });
  }

  private publishGameStates(): void {
    for (const [socket, attachment] of this.sessions.entries()) {
      if (attachment.authenticated && !attachment.left && !attachment.replaced && attachment.userId)
        this.sendGameState(socket, attachment.userId);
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

  private commit(next: RoomSnapshot): void {
    this.ctx.storage.sql.exec(
      'INSERT INTO room_state (id, data) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data',
      JSON.stringify(next),
    );
    this.snapshot = next;
  }
}
