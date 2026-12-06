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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
