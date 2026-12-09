import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Button, Card, ComingSoonControl } from '@/components';
import { featureAvailability } from '@/features/featureAvailability';
import { colors, spacing, typography } from '@/theme';

export default function SettingsScreen() {
  const router = useRouter();

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.header}>
          <Text style={styles.eyebrow}>YOUR PREFERENCES</Text>
          <Text style={styles.title}>Settings</Text>
          <Text style={styles.description}>Make Friendly Clash feel right for every game night.</Text>
        </View>

        <Card style={styles.card}>
          <Text style={styles.sectionTitle}>Game experience</Text>
          <Text style={styles.description}>
            Sound effects and haptic feedback remain available in the existing Game Settings sheet during a match.
          </Text>
          <View style={styles.divider} />
          <ComingSoonControl
            label="Room Invite Alerts"
            description="Soon · Needs notification permissions and Phase 11 push infrastructure."
            available={featureAvailability.roomInviteAlerts}
            appearance="switch"
          />
          <ComingSoonControl
            label="Low-Data Mode"
            description="Soon · Data-saving behaviour is not implemented yet."
            available={featureAvailability.lowDataMode}
            appearance="switch"
          />
        </Card>

        <Card style={styles.card}>
          <Text style={styles.sectionTitle}>Diagnostics</Text>
          <Text style={styles.description}>View the real app and connection diagnostics.</Text>
          <Button variant="secondary" onPress={() => router.push('/(tabs)/settings/diagnostics')}>
            Open diagnostics
          </Button>
        </Card>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  content: {
    flexGrow: 1,
    paddingHorizontal: spacing[5],
    paddingTop: spacing[4],
    paddingBottom: spacing[8],
    gap: spacing[5],
  },
  header: { gap: spacing[2] },
  eyebrow: { color: colors.gold, fontSize: typography.size.xs, letterSpacing: 1.6, fontFamily: 'Manrope_800ExtraBold' },
  title: { color: colors.text, fontFamily: 'Manrope_800ExtraBold', fontSize: typography.size.heading },
  description: {
    color: colors.textMuted,
    fontFamily: 'Manrope_400Regular',
    fontSize: typography.size.sm,
    lineHeight: 21,
  },
  card: { gap: spacing[3] },
  sectionTitle: { color: colors.text, fontFamily: 'Manrope_800ExtraBold', fontSize: typography.size.title },
  divider: { height: 1, backgroundColor: colors.border },
});
