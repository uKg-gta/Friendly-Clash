export function normalizeFriendLookup(input: unknown):
  | { ok: true; value: string; kind: 'username' | 'code' }
  | { ok: false; error: string };
