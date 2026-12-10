import { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter } from 'expo-router';
import { Button, Card } from '@/components';
import { useAuth } from '@/context/AuthContext';
import { useLowDataMode } from '@/context/LowDataModeContext';
import { supabase } from '@/lib/supabase';
import { colors, spacing, typography } from '@/theme';

export default function SettingsScreen() {
  const router = useRouter();
  const { profile, reloadProfile } = useAuth();
  const { lowDataMode, setLowDataMode } = useLowDataMode();
  const [roomInviteAlerts, setRoomInviteAlerts] = useState(true);
  const [shareActivity, setShareActivity] = useState(profile?.share_activity ?? true);
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      setShareActivity(profile?.share_activity ?? true);
      void supabase.rpc('get_my_notification_preferences').then(({ data, error }) => {
        if (!active || error || !Array.isArray(data) || !data[0]) return;
        setRoomInviteAlerts(Boolean(data[0].room_invite_alerts));
      });
      return () => {
        active = false;
      };
    }, [profile?.share_activity]),
  );

  const toggleInviteAlerts = async (next: boolean) => {
    setRoomInviteAlerts(next);
    setSavingKey('alerts');
    setStatusError(null);
    try {
      const { error } = await supabase.rpc('update_my_notification_preferences', {
        p_room_invite_alerts: next,
      });
      if (error) throw error;
    } catch (cause) {
      setRoomInviteAlerts(!next);
      setStatusError(cause instanceof Error ? cause.message : 'Could not update invite alert preference.');
    } finally {
      setSavingKey(null);
    }
  };

  const toggleShareActivity = async (next: boolean) => {
    setShareActivity(next);
    setSavingKey('activity');
    setStatusError(null);
    try {
      const { error } = await supabase.rpc('set_my_privacy_settings', { p_share_activity: next });
      if (error) throw error;
      await reloadProfile();
    } catch (cause) {
      setShareActivity(!next);
      setStatusError(cause instanceof Error ? cause.message : 'Could not update activity privacy setting.');
    } finally {
      setSavingKey(null);
    }
  };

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
            Sound effects and haptic feedback remain available in the Game Settings sheet during a match.
          </Text>
          <View style={styles.divider} />
          <View style={styles.row}>
            <View style={styles.rowCopy}>
              <Text style={styles.rowTitle}>Room Invite Alerts</Text>
              <Text style={styles.rowDescription}>
                Show in-app room invitations from accepted friends. Push delivery arrives in Phase 11.
              </Text>
            </View>
            <Switch
              accessibilityLabel="Room Invite Alerts"
              value={roomInviteAlerts}
              disabled={savingKey === 'alerts'}
              onValueChange={(value) => void toggleInviteAlerts(value)}
              trackColor={{ false: colors.border, true: colors.gold }}
              thumbColor={colors.text}
            />
          </View>
          <View style={styles.divider} />
          <View style={styles.row}>
            <View style={styles.rowCopy}>
              <Text style={styles.rowTitle}>Low-Data Mode</Text>
              <Text style={styles.rowDescription}>
                Skips remote avatar image downloads and slows background refresh intervals to save mobile data.
              </Text>
            </View>
            <Switch
              accessibilityLabel="Low-Data Mode"
              value={lowDataMode}
              onValueChange={(value) => void setLowDataMode(value)}
              trackColor={{ false: colors.border, true: colors.gold }}
              thumbColor={colors.text}
            />
          </View>
          <View style={styles.divider} />
          <View style={styles.row}>
            <View style={styles.rowCopy}>
              <Text style={styles.rowTitle}>Share Activity &amp; Last Seen</Text>
              <Text style={styles.rowDescription}>
                Let accepted friends see when you were last active and whether you are in a lobby or match.
              </Text>
            </View>
            <Switch
              accessibilityLabel="Share Activity and Last Seen"
              value={shareActivity}
              disabled={savingKey === 'activity'}
              onValueChange={(value) => void toggleShareActivity(value)}
              trackColor={{ false: colors.border, true: colors.gold }}
              thumbColor={colors.text}
            />
          </View>
          {statusError ? <Text style={styles.error}>{statusError}</Text> : null}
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
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing[3] },
  rowCopy: { flex: 1, gap: 4 },
  rowTitle: { color: colors.text, fontFamily: 'Manrope_800ExtraBold', fontSize: typography.size.body },
  rowDescription: {
    color: colors.textMuted,
    fontFamily: 'Manrope_400Regular',
    fontSize: typography.size.xs,
    lineHeight: 18,
  },
  error: { color: colors.danger, fontFamily: 'Manrope_600SemiBold', fontSize: typography.size.xs },
});
