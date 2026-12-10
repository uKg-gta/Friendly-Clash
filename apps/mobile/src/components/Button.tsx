import { Pressable, StyleSheet, Text, ViewStyle } from 'react-native';
import { colors, radii, spacing, typography } from '@/theme';
import { tapFeedback } from '@/lib/haptics';

type Props = {
  children: string;
  onPress?: () => void;
  variant?: 'primary' | 'secondary' | 'ghost';
  disabled?: boolean;
  style?: ViewStyle;
};

export function Button({ children, onPress, variant = 'primary', disabled = false, style }: Props) {
  const backgroundColor =
    variant === 'primary' ? colors.gold : variant === 'secondary' ? colors.surfaceRaised : 'transparent';
  const foregroundColor = variant === 'primary' ? '#070B16' : colors.text;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={children}
      disabled={disabled}
      onPress={() => {
        void tapFeedback();
        onPress?.();
      }}
      style={({ pressed }) => [
        styles.base,
        { backgroundColor, opacity: disabled ? 0.45 : pressed ? 0.84 : 1 },
        variant === 'primary' && styles.primary,
        variant === 'secondary' && styles.secondary,
        variant === 'ghost' && styles.ghost,
        style,
      ]}
    >
      <Text style={[styles.label, { color: foregroundColor }]}>{children}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    minHeight: 48,
    paddingHorizontal: spacing[4],
    borderRadius: radii.control,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primary: {
    shadowColor: colors.gold,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.24,
    shadowRadius: 10,
    elevation: 4,
  },
  secondary: {
    borderWidth: 1,
    borderColor: colors.border,
  },
  ghost: { borderWidth: 1, borderColor: colors.border },
  label: { fontSize: typography.size.body, fontWeight: '800', fontFamily: 'Manrope_800ExtraBold' },
});
