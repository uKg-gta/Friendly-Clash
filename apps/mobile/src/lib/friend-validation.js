export function normalizeFriendLookup(input) {
  const raw = String(input ?? '').trim();
  const forcedUsername = raw.startsWith('@');
  const value = raw.replace(/^@/, '').toLowerCase();

  if (!forcedUsername && /^[a-f0-9]{16}$/.test(value)) {
    return { ok: true, value, kind: 'code' };
  }
  if (/^[a-z0-9_]{3,20}$/.test(value)) {
    return { ok: true, value, kind: 'username' };
  }
  return {
    ok: false,
    error: 'Enter an exact username (3–20 characters) or a 16-character friend code.',
  };
}
