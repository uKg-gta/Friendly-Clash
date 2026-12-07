import type { LudoEvent, LudoPublicView } from '@friendly-clash/game-core';
import type { LobbyView } from '@friendly-clash/room-core';
export type { LobbyView, LobbyPlayer } from '@friendly-clash/room-core';

export type ClientMessage =
  | { readonly type: 'sync' }
  | { readonly type: 'ready'; readonly ready: boolean }
  | { readonly type: 'set_options'; readonly maxPlayers: 2 | 3 | 4; readonly turnTimerSeconds: 0 | 30 | 45 | 60 | 90 }
  | { readonly type: 'start' }
  | {
      readonly type: 'game_action';
      readonly action: { readonly type: 'roll' } | { readonly type: 'move_token'; readonly tokenIndex: number };
    }
  | { readonly type: 'leave_room' };

export type ServerMessage =
  | { readonly type: 'authenticated'; readonly roomCode: string; readonly role: 'player' | 'spectator' }
  | { readonly type: 'lobby_state'; readonly payload: LobbyView }
  | { readonly type: 'game_state'; readonly payload: LudoPublicView }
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
  | { readonly type: 'room_error'; readonly payload: { readonly code: string; readonly message: string } };

export type ServerMessageType = ServerMessage['type'];
export type ServerMessageOf<T extends ServerMessageType> = Extract<ServerMessage, { readonly type: T }>;
export type ServerPayload<T extends ServerMessageType> =
  ServerMessageOf<T> extends { readonly payload: infer P } ? P : undefined;

/** Parse untrusted JSON input at the transport edge into a validated client intent. */
export function parseClientMessage(value: unknown): ClientMessage | null {
  if (!isRecord(value) || typeof value.type !== 'string') return null;

  switch (value.type) {
    case 'sync':
    case 'start':
    case 'leave_room':
      return { type: value.type };
    case 'ready':
      return typeof value.ready === 'boolean' ? { type: 'ready', ready: value.ready } : null;
    case 'set_options':
      if (
        (value.maxPlayers === 2 || value.maxPlayers === 3 || value.maxPlayers === 4) &&
        (value.turnTimerSeconds === 0 ||
          value.turnTimerSeconds === 30 ||
          value.turnTimerSeconds === 45 ||
          value.turnTimerSeconds === 60 ||
          value.turnTimerSeconds === 90)
      ) {
        return {
          type: 'set_options',
          maxPlayers: value.maxPlayers,
          turnTimerSeconds: value.turnTimerSeconds,
        };
      }
      return null;
    case 'game_action':
      if (!isRecord(value.action)) return null;
      if (value.action.type === 'roll' && Object.keys(value.action).length === 1) {
        return { type: 'game_action', action: { type: 'roll' } };
      }
      if (
        value.action.type === 'move_token' &&
        typeof value.action.tokenIndex === 'number' &&
        Number.isSafeInteger(value.action.tokenIndex) &&
        value.action.tokenIndex >= 0 &&
        value.action.tokenIndex < 4
      ) {
        return {
          type: 'game_action',
          action: { type: 'move_token', tokenIndex: value.action.tokenIndex },
        };
      }
      return null;
    default:
      return null;
  }
}

export type LudoGameViewShape = {
  readonly rootType: string;
  readonly rootKeys: readonly string[];
  readonly players: string;
  readonly tokens: readonly string[] | string;
  readonly diceValue: string;
  readonly legalTokenIndices: string;
  readonly viewerPlayerId: string;
};

export type LudoGameViewParseResult =
  | { readonly ok: true; readonly value: LudoPublicView; readonly shape: LudoGameViewShape }
  | {
      readonly ok: false;
      readonly message: string;
      readonly issues: readonly string[];
      readonly shape: LudoGameViewShape;
    };

/** Validate the untrusted personalized game view before any scene/UI code reads it. */
export function parseLudoGameView(value: unknown): LudoGameViewParseResult {
  const record = isRecord(value) ? value : null;
  const issues: string[] = [];
  const hasField = (field: string) => Boolean(record && Object.prototype.hasOwnProperty.call(record, field));

  if (!record) {
    issues.push('game view must be a JSON object');
  } else {
    if (!hasField('players')) issues.push('players: missing field');
    else if (!Array.isArray(record.players)) issues.push('players: expected an array');
    else {
      record.players.forEach((player, playerIndex) => {
        if (!isRecord(player)) {
          issues.push(`players[${playerIndex}]: expected an object`);
          return;
        }
        if (!Object.prototype.hasOwnProperty.call(player, 'tokens')) {
          issues.push(`players[${playerIndex}].tokens: missing field`);
        } else if (!Array.isArray(player.tokens)) {
          issues.push(`players[${playerIndex}].tokens: expected an array`);
        } else if (!player.tokens.every((token) => typeof token === 'number' && Number.isSafeInteger(token))) {
          issues.push(`players[${playerIndex}].tokens: expected integer token positions`);
        }
        if (typeof player.id !== 'string') issues.push(`players[${playerIndex}].id: expected a string`);
      });
    }

    if (!hasField('diceValue')) issues.push('diceValue: missing field');
    else if (
      record.diceValue !== null &&
      (typeof record.diceValue !== 'number' ||
        !Number.isInteger(record.diceValue) ||
        record.diceValue < 1 ||
        record.diceValue > 6)
    )
      issues.push('diceValue: expected null or an integer from 1 to 6');

    if (!hasField('legalTokenIndices')) issues.push('legalTokenIndices: missing field');
    else if (
      !Array.isArray(record.legalTokenIndices) ||
      !record.legalTokenIndices.every((index) => Number.isSafeInteger(index) && index >= 0 && index < 4)
    )
      issues.push('legalTokenIndices: expected an array of token indices from 0 to 3');

    // Spectator snapshots may omit this player-only identity or explicitly set it to null.
    if (hasField('viewerPlayerId') && record.viewerPlayerId !== null && typeof record.viewerPlayerId !== 'string') {
      issues.push('viewerPlayerId: expected a string or null');
    }

    if (typeof record.currentPlayerId !== 'string') issues.push('currentPlayerId: expected a string');
    if (typeof record.phase !== 'string') issues.push('phase: expected a string');
  }

  const shape = {
    rootType: Array.isArray(value) ? 'array' : value === null ? 'null' : typeof value,
    rootKeys: record ? Object.keys(record).sort() : [],
    players: record && Array.isArray(record.players) ? `array(${record.players.length})` : typeof record?.players,
    tokens:
      record && Array.isArray(record.players)
        ? record.players.map((player) =>
            isRecord(player) ? (Array.isArray(player.tokens) ? 'array' : typeof player.tokens) : 'invalid-player',
          )
        : 'unavailable',
    diceValue: record && hasField('diceValue') ? String(record.diceValue) : 'missing',
    legalTokenIndices:
      record && hasField('legalTokenIndices')
        ? Array.isArray(record.legalTokenIndices)
          ? 'array'
          : typeof record.legalTokenIndices
        : 'missing',
    viewerPlayerId: record && hasField('viewerPlayerId') ? typeof record.viewerPlayerId : 'missing',
  };

  if (issues.length > 0) {
    const message = `Invalid game view: ${issues.join('; ')}`;
    return { ok: false, message, issues, shape };
  }
  return { ok: true, value: value as LudoPublicView, shape };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
