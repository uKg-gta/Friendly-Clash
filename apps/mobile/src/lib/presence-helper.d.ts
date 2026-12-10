export declare const RECENT_ACTIVITY_ONLINE_WINDOW_MS: number;
export declare function isRecentlyActive(lastSeenAt: string | null | undefined, nowMs?: number): boolean;
export declare function isFriendEffectivelyOnline(
  realtimeOnline: boolean,
  lastSeenAt: string | null | undefined,
  nowMs?: number,
): boolean;
