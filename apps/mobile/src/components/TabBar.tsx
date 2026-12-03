import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, radii, spacing, typography } from '@/theme';

export type TabItem = { label: string; icon: string; active?: boolean; onPress: () => void };

export function TabBar({ items }: { items: TabItem[] }) {
  return (
    <View style={styles.bar}>
      {items.map((item) => (
        <Pressable
          key={item.label}
          accessibilityRole="button"
          accessibilityLabel={item.label}
          accessibilityState={{ selected: Boolean(item.active) }}
          onPress={item.onPress}
          style={styles.item}
        >
          <View style={[styles.iconWrap, item.active && styles.activeIcon]}>
            <Text style={[styles.icon, item.active && styles.activeText]}>{item.icon}</Text>
          </View>
          <Text style={[styles.label, item.active && styles.activeText]}>{item.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    paddingTop: spacing[2],
    paddingBottom: spacing[3],
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  item: { flex: 1, alignItems: 'center', gap: 4, minHeight: 56, justifyContent: 'center' },
  iconWrap: { minWidth: 48, minHeight: 32, borderRadius: radii.pill, alignItems: 'center', justifyContent: 'center' },
  activeIcon: { backgroundColor: 'rgba(242,193,78,0.16)' },
  icon: { color: colors.textMuted, fontSize: 18 },
  label: {
    color: colors.textMuted,
    fontSize: typography.size.xs,
    fontWeight: '600',
    fontFamily: 'Manrope_600SemiBold',
  },
  activeText: { color: colors.gold },
});
