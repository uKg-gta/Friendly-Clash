import { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { colors, radii, spacing, typography } from '@/theme';

export function Toast({
  message,
  onHide,
  duration = 2600,
}: {
  message: string | null;
  onHide: () => void;
  duration?: number;
}) {
  useEffect(() => {
    if (!message) return undefined;
    const timeout = setTimeout(onHide, duration);
    return () => clearTimeout(timeout);
  }, [duration, message, onHide]);

  if (!message) return null;
  return (
    <View accessibilityLiveRegion="polite" accessibilityRole="alert" style={styles.toast}>
      <View style={styles.dot} />
      <Text style={styles.message}>{message}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  toast: {
    position: 'absolute',
    left: spacing[5],
    right: spacing[5],
    bottom: spacing[5],
    minHeight: 52,
    borderRadius: radii.control,
    backgroundColor: colors.surfaceRaised,
    borderWidth: 1,
    borderColor: colors.border,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing[4],
    gap: spacing[3],
  },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.success },
  message: {
    color: colors.text,
    fontSize: typography.size.sm,
    fontWeight: '600',
    flex: 1,
    fontFamily: 'Manrope_600SemiBold',
  },
});
