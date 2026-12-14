import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { UnoCard as UnoCardModel, UnoColor } from '@friendly-clash/game-core';

export type UnoCardFinish = 'dark_luxe' | 'classic_foil';

type UnoCardProps = {
  card?: UnoCardModel;
  faceDown?: boolean;
  finish?: UnoCardFinish;
  size?: 'hand' | 'pile' | 'mini';
  playable?: boolean;
  dimmed?: boolean;
  selected?: boolean;
  activeWildColor?: UnoColor | null;
  onPress?: () => void;
  disabled?: boolean;
};

const COLOR_HEX: Record<UnoColor, { primary: string; dark: string; glow: string; soft: string }> = {
  red: { primary: '#E5484D', dark: '#52151B', glow: 'rgba(229, 72, 77, 0.34)', soft: '#FF7C80' },
  yellow: { primary: '#EAB308', dark: '#4B3A0B', glow: 'rgba(234, 179, 8, 0.34)', soft: '#FDE047' },
  green: { primary: '#22C55E', dark: '#0F3F24', glow: 'rgba(34, 197, 94, 0.34)', soft: '#6EE7B7' },
  blue: { primary: '#3B82F6', dark: '#132C58', glow: 'rgba(59, 130, 246, 0.36)', soft: '#93C5FD' },
};

const WILD_PALETTE = {
  primary: '#D6B36A',
  dark: '#1D1834',
  glow: 'rgba(214, 179, 106, 0.38)',
  soft: '#F5DFB0',
};

function cardCornerLabel(card: UnoCardModel): string {
  switch (card.value) {
    case 'skip':
      return '⊘';
    case 'reverse':
      return '⇄';
    case 'draw_two':
      return '+2';
    case 'wild':
      return 'W';
    case 'wild_draw_four':
      return '+4';
    default:
      return card.value;
  }
}

function cardCenterLabel(card: UnoCardModel): string {
  switch (card.value) {
    case 'skip':
      return '⊘';
    case 'reverse':
      return '⇄';
    case 'draw_two':
      return '+2';
    case 'wild':
      return '✦';
    case 'wild_draw_four':
      return '+4';
    default:
      return card.value;
  }
}

function cardA11yLabel(card: UnoCardModel): string {
  const colorName = card.color === 'wild' ? 'Wild' : card.color;
  switch (card.value) {
    case 'skip':
      return `${colorName} Skip`;
    case 'reverse':
      return `${colorName} Reverse`;
    case 'draw_two':
      return `${colorName} Draw Two`;
    case 'wild':
      return 'Wild card';
    case 'wild_draw_four':
      return 'Wild Draw Four';
    default:
      return `${colorName} ${card.value}`;
  }
}

export function UnoCard({
  card,
  faceDown = false,
  finish = 'dark_luxe',
  size = 'hand',
  playable = false,
  dimmed = false,
  selected = false,
  activeWildColor = null,
  onPress,
  disabled = false,
}: UnoCardProps) {
  const dimensions =
    size === 'pile'
      ? { width: 88, height: 128, radius: 14, cornerSize: 13, centerSize: 34 }
      : size === 'mini'
        ? { width: 34, height: 48, radius: 7, cornerSize: 9, centerSize: 14 }
        : { width: 74, height: 108, radius: 13, cornerSize: 12, centerSize: 28 };

  if (faceDown || !card) {
    return (
      <Pressable
        accessibilityRole={onPress ? 'button' : undefined}
        accessibilityLabel={onPress ? 'Draw card' : 'Face-down UNO card'}
        disabled={disabled || !onPress}
        onPress={onPress}
        style={[
          styles.cardBase,
          {
            width: dimensions.width,
            height: dimensions.height,
            borderRadius: dimensions.radius,
            backgroundColor: '#101830',
            borderColor: playable ? '#F2C14E' : 'rgba(214, 179, 106, 0.55)',
          },
          playable && styles.playableGlow,
        ]}
      >
        <View style={[styles.backInner, { borderRadius: Math.max(4, dimensions.radius - 4) }]}>
          <View style={styles.backOval}>
            <Text style={[styles.backLogo, size === 'mini' && styles.backLogoMini]}>UNO</Text>
          </View>
        </View>
      </Pressable>
    );
  }

  const effectiveColor =
    card.color === 'wild' ? (activeWildColor ? COLOR_HEX[activeWildColor] : WILD_PALETTE) : COLOR_HEX[card.color];

  const isDarkLuxe = finish === 'dark_luxe';
  const isWild = card.color === 'wild';
  const corner = cardCornerLabel(card);
  const center = cardCenterLabel(card);

  const cardBackground = isDarkLuxe ? '#11182D' : isWild ? '#181A2C' : effectiveColor.primary;
  const borderColor = selected
    ? '#F7D774'
    : playable
      ? '#E9C46A'
      : isDarkLuxe
        ? effectiveColor.primary
        : 'rgba(255,255,255,0.68)';

  const textColor = isDarkLuxe ? effectiveColor.soft : '#FFFFFF';
  const centerBg = isDarkLuxe ? effectiveColor.dark : isWild ? '#262944' : 'rgba(10, 14, 28, 0.24)';

  return (
    <Pressable
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={cardA11yLabel(card)}
      accessibilityState={{ selected, disabled: disabled || !onPress }}
      disabled={disabled || !onPress}
      onPress={onPress}
      style={[
        styles.cardBase,
        {
          width: dimensions.width,
          height: dimensions.height,
          borderRadius: dimensions.radius,
          backgroundColor: cardBackground,
          borderColor,
          borderWidth: selected ? 2.5 : playable ? 2 : 1.5,
        },
        playable && styles.playableGlow,
        selected && styles.selectedLift,
      ]}
    >
      <View
        style={[
          styles.innerFrame,
          {
            borderRadius: Math.max(4, dimensions.radius - 4),
            borderColor: isDarkLuxe ? `${effectiveColor.primary}66` : 'rgba(255,255,255,0.4)',
          },
        ]}
      >
        <Text style={[styles.cornerTop, { fontSize: dimensions.cornerSize, color: textColor }]}>{corner}</Text>

        <View
          style={[
            styles.centerMedallion,
            {
              backgroundColor: centerBg,
              borderColor: isDarkLuxe ? effectiveColor.primary : 'rgba(255,255,255,0.55)',
            },
          ]}
        >
          {isWild && card.value === 'wild' ? (
            <View style={styles.wildQuad}>
              <View style={[styles.wildDot, { backgroundColor: COLOR_HEX.red.primary }]} />
              <View style={[styles.wildDot, { backgroundColor: COLOR_HEX.yellow.primary }]} />
              <View style={[styles.wildDot, { backgroundColor: COLOR_HEX.green.primary }]} />
              <View style={[styles.wildDot, { backgroundColor: COLOR_HEX.blue.primary }]} />
            </View>
          ) : (
            <Text style={[styles.centerGlyph, { fontSize: dimensions.centerSize, color: textColor }]}>{center}</Text>
          )}
        </View>

        <Text style={[styles.cornerBottom, { fontSize: dimensions.cornerSize, color: textColor }]}>{corner}</Text>
      </View>

      {dimmed ? (
        <View pointerEvents="none" style={[styles.dimOverlay, { borderRadius: Math.max(4, dimensions.radius - 2) }]} />
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  cardBase: {
    borderWidth: 1.5,
    padding: 4,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.38,
    shadowRadius: 8,
    elevation: 6,
    overflow: 'hidden',
  },
  playableGlow: {
    shadowColor: '#F2C14E',
    shadowOpacity: 0.45,
    shadowRadius: 10,
    elevation: 9,
  },
  selectedLift: {
    transform: [{ translateY: -14 }],
    shadowColor: '#F7D774',
    shadowOpacity: 0.65,
    shadowRadius: 12,
    elevation: 12,
  },
  innerFrame: {
    flex: 1,
    borderWidth: 1,
    justifyContent: 'space-between',
    paddingHorizontal: 5,
    paddingVertical: 4,
  },
  cornerTop: {
    fontFamily: 'Manrope_800ExtraBold',
    lineHeight: 15,
  },
  cornerBottom: {
    fontFamily: 'Manrope_800ExtraBold',
    lineHeight: 15,
    textAlign: 'right',
  },
  centerMedallion: {
    alignSelf: 'center',
    width: '74%',
    aspectRatio: 0.85,
    borderRadius: 999,
    borderWidth: 1.2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  centerGlyph: {
    fontFamily: 'Manrope_800ExtraBold',
    includeFontPadding: false,
  },
  wildQuad: {
    width: 28,
    height: 28,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  wildDot: {
    width: 11,
    height: 11,
    borderRadius: 6,
  },
  dimOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(7, 11, 23, 0.56)',
  },
  backInner: {
    flex: 1,
    borderWidth: 1,
    borderColor: 'rgba(214, 179, 106, 0.35)',
    backgroundColor: '#15203E',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 4,
  },
  backOval: {
    width: '82%',
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: '#8B1E2E',
    borderWidth: 1.2,
    borderColor: '#E9C46A',
    alignItems: 'center',
    justifyContent: 'center',
    transform: [{ rotate: '-18deg' }],
  },
  backLogo: {
    color: '#F7D774',
    fontSize: 13,
    letterSpacing: 1.2,
    fontFamily: 'Manrope_800ExtraBold',
  },
  backLogoMini: {
    fontSize: 7,
    letterSpacing: 0.4,
  },
});
