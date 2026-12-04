export function normalizeFriendLookup(input) {
  const value = String(input ?? '').trim().replace(/^@/, '').toLowerCase();
  if (/^[a-z0-9_]{3,20}$/.test(value)) {
    return { ok: true, value, kind: 'username' };
  }
  if (/^[a-f0-9]{16}$/.test(value)) {
    return { ok: true, value, kind: 'code' };
  }
  return {
    ok: false,
    error: 'Enter an exact username (3–20 characters) or a 16-character friend code.',
  };
}
