export function validateUsername(input) {
  const value = input.trim().toLowerCase();
  if (value.length < 3 || value.length > 20) {
    return { ok: false, message: 'Username must be 3–20 characters.' };
  }
  if (!/^[a-z0-9_]+$/.test(value)) {
    return { ok: false, message: 'Use only lowercase letters, numbers, and underscores.' };
  }
  return { ok: true, value };
}

export function validateDisplayName(input) {
  const value = input.trim();
  if (value.length < 2 || value.length > 40) {
    return { ok: false, message: 'Display name must be 2–40 characters.' };
  }
  return { ok: true, value };
}
