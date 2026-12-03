export const colors = {
  background: '#0B1020',
  surface: '#141B33',
  surfaceRaised: '#1B2447',
  gold: '#F2C14E',
  text: '#F4F6FF',
  textMuted: '#9AA3C7',
  success: '#4ADE80',
  danger: '#F87171',
  border: '#2B355A',
  overlay: 'rgba(3,7,18,0.76)',
} as const;
export const spacing = { 1: 4, 2: 8, 3: 12, 4: 16, 5: 20, 6: 24, 8: 32, 10: 40 } as const;
export const radii = { control: 12, card: 20, sheet: 28, pill: 999 } as const;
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
