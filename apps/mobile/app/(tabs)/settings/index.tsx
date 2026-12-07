import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Button } from '@/components/Button';
import { colors, radii, spacing, typography } from '@/theme';

export default function SettingsScreen() {
  const router = useRouter();

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.card}>
          <Text style={styles.title}>Settings</Text>
          <Text style={styles.description}>App information and support tools.</Text>
          <Button variant="secondary" onPress={() => router.push('/(tabs)/settings/diagnostics')}>
            Diagnostics
          </Button>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  content: { flexGrow: 1, padding: spacing[5], gap: spacing[4] },
  card: {
    gap: spacing[3],
    padding: spacing[4],
    borderRadius: radii.card,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  title: { color: colors.text, fontFamily: 'Manrope_800ExtraBold', fontSize: typography.size.heading },
  description: { color: colors.textMuted, fontFamily: 'Manrope_400Regular', fontSize: typography.size.sm },
});
