import type { MatchHistoryEntry } from './database.types';

export type MatchHistoryCursor = {
  p_before_ended_at: string;
  p_before_match_id: string;
};

export function getNextMatchHistoryCursor(page: readonly MatchHistoryEntry[]): MatchHistoryCursor | null {
  if (page.length === 0) return null;
  const last = page[page.length - 1]!;
  return { p_before_ended_at: last.ended_at, p_before_match_id: last.match_id };
}

export function appendUniqueMatchHistory(
  current: readonly MatchHistoryEntry[],
  incoming: readonly MatchHistoryEntry[],
): MatchHistoryEntry[] {
  const byId = new Map(current.map((entry) => [entry.match_id, entry]));
  for (const entry of incoming) byId.set(entry.match_id, entry);
  return [...byId.values()].sort((left, right) => {
    const timeOrder = right.ended_at.localeCompare(left.ended_at);
    return timeOrder === 0 ? right.match_id.localeCompare(left.match_id) : timeOrder;
  });
}
