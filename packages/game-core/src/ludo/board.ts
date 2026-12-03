export const LUDO_PLAYER_COLORS = ['red', 'green', 'yellow', 'blue'] as const;

export type LudoPlayerColor = (typeof LUDO_PLAYER_COLORS)[number];

export const LUDO_START_INDICES: Readonly<Record<LudoPlayerColor, number>> = {
  red: 0,
  green: 13,
  yellow: 26,
  blue: 39,
};

export const LUDO_SAFE_TRACK_INDICES = [0, 8, 13, 21, 26, 34, 39, 47] as const;
const safeTrackIndices = new Set<number>(LUDO_SAFE_TRACK_INDICES);

/** Returns the shared 52-square track index, or null outside the main track. */
export function getTrackIndex(color: LudoPlayerColor, steps: number): number | null {
  if (!Number.isInteger(steps) || steps < 0 || steps > 50) {
    return null;
  }

  return (LUDO_START_INDICES[color] + steps) % 52;
}

export function isSafeTrackIndex(trackIndex: number): boolean {
  return safeTrackIndices.has(trackIndex);
}
