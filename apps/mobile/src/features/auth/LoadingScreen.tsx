import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { BrandLogo } from '@/components/BrandLogo';
import { colors, typography } from '@/theme';

export function LoadingScreen() {
  return (
    <View style={styles.container}>
      <BrandLogo size={88} />
      <Text style={styles.brand}>FRIENDLY CLASH</Text>
      <ActivityIndicator color={colors.gold} size="large" />
      <Text style={styles.label}>Getting your table ready…</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 18,
    backgroundColor: colors.background,
  },
  brand: {
    color: colors.gold,
    fontFamily: 'Manrope_800ExtraBold',
    fontSize: typography.size.title,
    letterSpacing: 2,
  },
  label: {
    color: colors.textMuted,
    fontFamily: 'Manrope_600SemiBold',
    fontSize: typography.size.sm,
  },
});
