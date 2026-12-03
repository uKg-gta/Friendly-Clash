import { StyleSheet, Text, View } from 'react-native';
import { Card, Screen } from '@/components';
import { colors, spacing, typography } from '@/theme';

export function PlaceholderScreen({
  title,
  eyebrow,
  description,
  icon,
}: {
  title: string;
  eyebrow: string;
  description: string;
  icon: string;
}) {
  return (
    <Screen>
      <Text style={styles.eyebrow}>{eyebrow}</Text>
      <Text style={styles.title}>{title}</Text>
      <Card style={styles.card}>
        <View style={styles.iconCircle}>
          <Text style={styles.icon}>{icon}</Text>
        </View>
        <Text style={styles.cardTitle}>A space for your people.</Text>
        <Text style={styles.body}>{description}</Text>
        <Text style={styles.note}>This section will become interactive in a future phase.</Text>
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  eyebrow: {
    color: colors.gold,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 2,
    fontFamily: 'Manrope_800ExtraBold',
  },
  title: {
    color: colors.text,
    fontSize: typography.size.display,
    fontWeight: '800',
    marginTop: spacing[2],
    fontFamily: 'Manrope_800ExtraBold',
  },
  card: { alignItems: 'flex-start', gap: spacing[3], paddingVertical: spacing[8] },
  iconCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: colors.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  icon: { fontSize: 28 },
  cardTitle: {
    color: colors.text,
    fontSize: typography.size.title,
    fontWeight: '800',
    fontFamily: 'Manrope_800ExtraBold',
  },
  body: { color: colors.textMuted, fontSize: typography.size.body, lineHeight: 24, fontFamily: 'Manrope_400Regular' },
  note: { color: colors.gold, fontSize: typography.size.xs, fontWeight: '600', fontFamily: 'Manrope_600SemiBold' },
});
