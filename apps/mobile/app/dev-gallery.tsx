import { Button, Card, Chip, Sheet, Toast, Avatar } from '@/components';
import { colors, spacing, typography } from '@/theme';
import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
export default function DevGallery() {
  const [sheet, setSheet] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  if (!__DEV__) return null;
  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.content}>
      <Text style={styles.eyebrow}>DEVELOPMENT ONLY</Text>
      <Text style={styles.title}>Style gallery</Text>
      <Text style={styles.label}>Buttons</Text>
      <View style={styles.row}>
        <Button onPress={() => setToast('Primary action')}>Primary</Button>
        <Button variant="secondary">Secondary</Button>
      </View>
      <Button variant="ghost">Ghost</Button>
      <Text style={styles.label}>Surfaces and identity</Text>
      <Card>
        <Text style={styles.body}>Midnight surface with a quiet gold edge.</Text>
      </Card>
      <View style={styles.row}>
        <Avatar initials="UM" online />
        <Chip label="Selected" selected />
        <Chip label="Default" />
      </View>
      <Text style={styles.label}>Sheet and toast</Text>
      <Button onPress={() => setSheet(true)}>Open sheet</Button>
      <Button variant="secondary" onPress={() => setToast('Friendly Clash toast')}>
        Show toast
      </Button>
      <Sheet visible={sheet} title="Gallery sheet" onClose={() => setSheet(false)}>
        <Text style={styles.body}>Reusable sheet component preview.</Text>
        <Button onPress={() => setSheet(false)}>Close</Button>
      </Sheet>
      <Toast message={toast} onHide={() => setToast(null)} />
    </ScrollView>
  );
}
const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing[5], gap: spacing[4] },
  eyebrow: { color: colors.gold, fontSize: 11, fontWeight: '800', letterSpacing: 2 },
  title: { color: colors.text, fontSize: typography.size.display, fontWeight: '800' },
  label: { color: colors.textMuted, fontSize: typography.size.sm, fontWeight: '800', marginTop: spacing[2] },
  body: { color: colors.text, fontSize: typography.size.body },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing[3], flexWrap: 'wrap' },
});
