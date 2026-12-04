import type { LudoEvent, LudoState, LudoPlayerColor } from "@friendly-clash/game-core";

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

export type RoomPhase = "lobby" | "playing" | "finished";
export type PlayerLimit = 2 | 3 | 4;
export type TurnTimerSeconds = 0 | 30 | 45 | 60 | 90;

export interface RoomSnapshot {
  readonly roomCode: string;
  readonly hostUserId: string;
  readonly phase: RoomPhase;
  readonly players: readonly LobbyPlayer[];
  readonly maxPlayers: PlayerLimit;
  readonly turnTimerSeconds: TurnTimerSeconds;
  readonly gameState: LudoState | null;
  readonly offlineUntil: Readonly<Record<string, number>>;
  readonly turnDeadlineAt: number | null;
}

export type ClientMessage =
  | { readonly type: "authenticate"; readonly accessToken: string }
  | { readonly type: "sync" }
  | { readonly type: "ready"; readonly ready: boolean }
  | { readonly type: "set_options"; readonly maxPlayers: number; readonly turnTimerSeconds: number }
  | { readonly type: "start" }
  | { readonly type: "game_action"; readonly action: { readonly type: "roll" } | { readonly type: "move_token"; readonly tokenIndex: number } }
  | { readonly type: "leave_room" };

export type ServerMessage =
  | { readonly type: "authenticated"; readonly roomCode: string }
  | { readonly type: "lobby_state"; readonly payload: unknown }
  | { readonly type: "game_state"; readonly payload: unknown }
  | { readonly type: "game_started"; readonly payload: unknown }
  | { readonly type: "game_events"; readonly payload: { readonly events: readonly LudoEvent[] } }
  | { readonly type: "turn_timer"; readonly payload: { readonly enabled: boolean; readonly playerId: string | null; readonly expiresAt: number | null } }
  | { readonly type: "turn_timed_out"; readonly payload: { readonly playerId: string } }
  | { readonly type: "room_error"; readonly payload: { readonly code: string; readonly message: string } };
