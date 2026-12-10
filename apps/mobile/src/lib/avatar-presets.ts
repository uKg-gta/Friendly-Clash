export const AVATAR_PRESETS = [
  { id: 'crown', label: 'Crown', glyph: '♛', background: '#2A2112', accent: '#F2C14E' },
  { id: 'dice', label: 'Dice', glyph: '⚄', background: '#16253A', accent: '#62A8FF' },
  { id: 'star', label: 'Star', glyph: '✦', background: '#261B38', accent: '#C69BFF' },
  { id: 'shield', label: 'Shield', glyph: '❖', background: '#142B24', accent: '#4CD995' },
  { id: 'spark', label: 'Spark', glyph: '⚡', background: '#2E2311', accent: '#FFB84D' },
  { id: 'flame', label: 'Flame', glyph: '▲', background: '#33171A', accent: '#FF6B72' },
  { id: 'moon', label: 'Moon', glyph: '☾', background: '#172038', accent: '#9BB7FF' },
  { id: 'clover', label: 'Clover', glyph: '♣', background: '#152B1E', accent: '#7AE582' },
] as const;

export type AvatarPresetId = (typeof AVATAR_PRESETS)[number]['id'];

export function isAvatarPreset(value: unknown): value is AvatarPresetId {
  return typeof value === 'string' && AVATAR_PRESETS.some((item) => item.id === value);
}

export function getAvatarPreset(value: string | null | undefined) {
  if (!value) return null;
  return AVATAR_PRESETS.find((item) => item.id === value) ?? null;
}
