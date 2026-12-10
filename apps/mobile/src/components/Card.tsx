import { PropsWithChildren } from 'react';
import { StyleSheet, View, ViewStyle } from 'react-native';
import { colors, radii, spacing } from '@/theme';

export function Card({
  children,
  style,
  featured = false,
}: PropsWithChildren<{ style?: ViewStyle; featured?: boolean }>) {
  return <View style={[styles.card, featured && styles.featured, style]}>{children}</View>;
}

const styles = StyleSheet.create({
  card: {
    padding: spacing[4],
    borderRadius: radii.card,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    shadowColor: '#02040A',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.28,
    shadowRadius: 16,
    elevation: 4,
  },
  featured: {
    backgroundColor: '#111A33',
    borderColor: colors.goldBorder,
  },
});
