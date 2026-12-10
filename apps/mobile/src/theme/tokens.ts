export const colors = {
  background: '#070B16',
  surface: '#0F162A',
  surfaceRaised: '#17213D',
  gold: '#F2C14E',
  goldSoft: 'rgba(242,193,78,0.14)',
  goldBorder: 'rgba(242,193,78,0.30)',
  text: '#F5F7FF',
  textMuted: '#94A0C4',
  success: '#4ADE80',
  danger: '#F87171',
  border: '#1F2A47',
  overlay: 'rgba(3,7,18,0.82)',
} as const;
export const spacing = { 1: 4, 2: 8, 3: 12, 4: 16, 5: 20, 6: 24, 8: 32, 10: 40 } as const;
export const radii = { control: 14, card: 22, sheet: 28, pill: 999 } as const;
export const typography = {
  size: { xs: 12, sm: 14, body: 16, title: 20, heading: 28, display: 36 },
  weight: { regular: '400', semibold: '600', extrabold: '800' },
} as const;
export const motion = {
  quick: 140,
  standard: 220,
  enter: 280,
  spring: { damping: 18, stiffness: 180, mass: 0.8 },
} as const;
