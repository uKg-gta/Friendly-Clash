import type { LudoEvent, LudoPlayerColor } from '@friendly-clash/game-core';

export const PROTOCOL_VERSION = 1 as const;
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
export type RoomPhase = 'lobby' | 'playing' | 'finished';
export type PlayerLimit = 2 | 3 | 4;
export type TurnTimerSeconds = 0 | 30 | 45 | 60 | 90;
export type ClientLudoAction = { readonly type: 'roll' } | { readonly type: 'move_token'; readonly tokenIndex: number };
export type ClientMessage =
  | { readonly type: 'sync' }
  | { readonly type: 'ready'; readonly ready: boolean }
  | { readonly type: 'set_options'; readonly maxPlayers: number; readonly turnTimerSeconds: number }
  | { readonly type: 'start' }
  | { readonly type: 'game_action'; readonly action: ClientLudoAction }
  | { readonly type: 'leave_room' };
export type ServerMessage =
  | { readonly type: 'authenticated'; readonly roomCode: string }
  | { readonly type: 'lobby_state'; readonly payload: unknown }
  | { readonly type: 'game_state'; readonly payload: unknown }
  | { readonly type: 'game_started'; readonly payload: { readonly roomCode: string } }
  | { readonly type: 'game_events'; readonly payload: { readonly events: readonly LudoEvent[] } }
  | {
      readonly type: 'turn_timer';
      readonly payload: {
        readonly enabled: boolean;
        readonly playerId: string | null;
        readonly expiresAt: number | null;
      };
    }
  | { readonly type: 'turn_timed_out'; readonly payload: { readonly playerId: string } }
  | { readonly type: 'room_error'; readonly payload: { readonly code: string; readonly message: string } }
  | {
      readonly type: 'resync_required';
      readonly payload: { readonly expectedVersion: number; readonly receivedVersion: number };
    };
export type VersionedServerMessage = { readonly version: typeof PROTOCOL_VERSION } & ServerMessage;
export type ParseResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly reason: 'invalid' }
  | { readonly ok: false; readonly reason: 'stale_version'; readonly receivedVersion: number };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function isString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

export function parsePlayerIdentity(value: unknown): PlayerIdentity | null {
  if (!isRecord(value) || !isString(value.userId) || !isString(value.username) || !isString(value.displayName))
    return null;
  return { userId: value.userId, username: value.username, displayName: value.displayName };
}

export function parseClientMessage(value: unknown): ParseResult<ClientMessage> {
  if (!isRecord(value) || !Number.isInteger(value.version)) return { ok: false, reason: 'invalid' };
  if (value.version !== PROTOCOL_VERSION)
    return { ok: false, reason: 'stale_version', receivedVersion: value.version as number };
  if (value.type === 'sync' || value.type === 'start' || value.type === 'leave_room')
    return { ok: true, value: { type: value.type } };
  if (value.type === 'ready' && typeof value.ready === 'boolean')
    return { ok: true, value: { type: 'ready', ready: value.ready } };
  if (
    value.type === 'set_options' &&
    typeof value.maxPlayers === 'number' &&
    Number.isInteger(value.maxPlayers) &&
    typeof value.turnTimerSeconds === 'number' &&
    Number.isInteger(value.turnTimerSeconds)
  ) {
    return {
      ok: true,
      value: { type: 'set_options', maxPlayers: value.maxPlayers, turnTimerSeconds: value.turnTimerSeconds },
    };
  }
  if (value.type === 'game_action' && isRecord(value.action)) {
    if (value.action.type === 'roll') return { ok: true, value: { type: 'game_action', action: { type: 'roll' } } };
    if (
      value.action.type === 'move_token' &&
      typeof value.action.tokenIndex === 'number' &&
      Number.isInteger(value.action.tokenIndex) &&
      value.action.tokenIndex >= 0 &&
      value.action.tokenIndex <= 3
    ) {
      return {
        ok: true,
        value: { type: 'game_action', action: { type: 'move_token', tokenIndex: value.action.tokenIndex } },
      };
    }
  }
  return { ok: false, reason: 'invalid' };
}

export function parseServerMessage(value: unknown): ParseResult<ServerMessage> {
  if (!isRecord(value) || !Number.isInteger(value.version)) return { ok: false, reason: 'invalid' };
  if (value.version !== PROTOCOL_VERSION)
    return { ok: false, reason: 'stale_version', receivedVersion: value.version as number };
  if (value.type === 'authenticated' && isString(value.roomCode))
    return { ok: true, value: { type: 'authenticated', roomCode: value.roomCode } };
  if ((value.type === 'lobby_state' || value.type === 'game_state') && isRecord(value.payload))
    return { ok: true, value: { type: value.type, payload: value.payload } };
  if (value.type === 'game_started' && isRecord(value.payload) && isString(value.payload.roomCode))
    return { ok: true, value: { type: 'game_started', payload: { roomCode: value.payload.roomCode } } };
  if (value.type === 'game_events' && isRecord(value.payload) && Array.isArray(value.payload.events))
    return { ok: true, value: { type: 'game_events', payload: { events: value.payload.events as LudoEvent[] } } };
  if (
    value.type === 'turn_timer' &&
    isRecord(value.payload) &&
    typeof value.payload.enabled === 'boolean' &&
    (value.payload.playerId === null || typeof value.payload.playerId === 'string') &&
    (value.payload.expiresAt === null || typeof value.payload.expiresAt === 'number')
  ) {
    return {
      ok: true,
      value: {
        type: 'turn_timer',
        payload: {
          enabled: value.payload.enabled,
          playerId: value.payload.playerId as string | null,
          expiresAt: value.payload.expiresAt as number | null,
        },
      },
    };
  }
  if (value.type === 'turn_timed_out' && isRecord(value.payload) && isString(value.payload.playerId))
    return { ok: true, value: { type: 'turn_timed_out', payload: { playerId: value.payload.playerId } } };
  if (
    value.type === 'room_error' &&
    isRecord(value.payload) &&
    isString(value.payload.code) &&
    isString(value.payload.message)
  )
    return {
      ok: true,
      value: { type: 'room_error', payload: { code: value.payload.code, message: value.payload.message } },
    };
  if (
    value.type === 'resync_required' &&
    isRecord(value.payload) &&
    typeof value.payload.expectedVersion === 'number' &&
    typeof value.payload.receivedVersion === 'number'
  ) {
    return {
      ok: true,
      value: {
        type: 'resync_required',
        payload: { expectedVersion: value.payload.expectedVersion, receivedVersion: value.payload.receivedVersion },
      },
    };
  }
  return { ok: false, reason: 'invalid' };
}
export function versionServerMessage(message: ServerMessage): VersionedServerMessage {
  return { version: PROTOCOL_VERSION, ...message };
}
export function versionClientMessage(
  message: ClientMessage,
): { readonly version: typeof PROTOCOL_VERSION } & ClientMessage {
  return { version: PROTOCOL_VERSION, ...message };
}
