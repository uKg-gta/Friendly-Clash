import { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter } from 'expo-router';
import { Button, Card } from '@/components';
import { useAppUpdate } from '@/context/AppUpdateContext';
import { useAuth } from '@/context/AuthContext';
import { useLowDataMode } from '@/context/LowDataModeContext';
import { useNotifications } from '@/context/NotificationsContext';
import { supabase } from '@/lib/supabase';
import { colors, spacing, typography } from '@/theme';

export default function SettingsScreen() {
  const router = useRouter();
  const { profile, reloadProfile } = useAuth();
  const { lowDataMode, setLowDataMode } = useLowDataMode();
  const {
    permissionStatus,
    canAskAgain,
    isRegistering,
    isRegistered,
    registrationError,
    requestPermissionAndRegister,
    openSystemSettings,
  } = useNotifications();
  const {
    currentVersion,
    currentVersionCode,
    checking: checkingUpdate,
    availableUpdate,
    lastCheckedAt,
    checkError,
    checkNow,
    openUpdateModal,
  } = useAppUpdate();
  const [roomInviteAlerts, setRoomInviteAlerts] = useState(true);
  const [turnAlerts, setTurnAlerts] = useState(true);
  const [friendOnlineAlerts, setFriendOnlineAlerts] = useState(false);
  const [unoLaunchNotify, setUnoLaunchNotify] = useState(false);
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
        setTurnAlerts(data[0].turn_alerts ?? true);
        setFriendOnlineAlerts(Boolean(data[0].friend_online_alerts));
        setUnoLaunchNotify(Boolean(data[0].uno_launch_notify));
      });
      return () => {
        active = false;
      };
    }, [profile?.share_activity]),
  );

  const updatePreference = async (
    key: 'invite' | 'turn' | 'online' | 'uno',
    next: boolean,
    rollback: () => void,
    args: {
      p_room_invite_alerts?: boolean;
      p_turn_alerts?: boolean;
      p_friend_online_alerts?: boolean;
      p_uno_launch_notify?: boolean;
    },
  ) => {
    setSavingKey(key);
    setStatusError(null);
    try {
      const { error } = await supabase.rpc('update_my_notification_preferences', args);
      if (error) throw error;
    } catch (cause) {
      rollback();
      setStatusError(cause instanceof Error ? cause.message : 'Could not update notification preference.');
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
          <Text style={styles.sectionTitle}>Notifications &amp; Invites</Text>
          <Text style={styles.description}>
            Control which push and in-app alerts you receive. Turning an alert off immediately opts your account out.
          </Text>
          <View style={styles.pushStatusBox}>
            <Text style={styles.rowTitle}>
              {isRegistered
                ? 'Push notifications active'
                : permissionStatus === 'denied' && !canAskAgain
                  ? 'Push notifications blocked in Android Settings'
                  : 'Push notifications not enabled yet'}
            </Text>
            <Text style={styles.rowDescription}>
              {isRegistered
                ? 'This device is registered to receive room invite alerts.'
                : permissionStatus === 'denied' && !canAskAgain
                  ? 'Allow notifications for Friendly Clash in Android Settings to receive room invites.'
                  : 'Enable device notifications so accepted friends can alert you when they invite you to a room.'}
            </Text>
            {registrationError ? <Text style={styles.error}>{registrationError}</Text> : null}
            {!isRegistered ? (
              permissionStatus === 'denied' && !canAskAgain ? (
                <Button variant="secondary" onPress={() => void openSystemSettings()}>
                  Open Android Settings
                </Button>
              ) : (
                <Button
                  variant="secondary"
                  disabled={isRegistering}
                  onPress={() => void requestPermissionAndRegister()}
                >
                  {isRegistering ? 'Enabling notifications…' : 'Enable push notifications'}
                </Button>
              )
            ) : null}
          </View>
          <View style={styles.divider} />
          <View style={styles.row}>
            <View style={styles.rowCopy}>
              <Text style={styles.rowTitle}>Room Invite Alerts</Text>
              <Text style={styles.rowDescription}>
                Get notified when accepted friends invite you to a private room with a one-tap deep link.
              </Text>
            </View>
            <Switch
              accessibilityLabel="Room Invite Alerts"
              value={roomInviteAlerts}
              disabled={savingKey === 'invite'}
              onValueChange={(value) => {
                setRoomInviteAlerts(value);
                void updatePreference('invite', value, () => setRoomInviteAlerts(!value), {
                  p_room_invite_alerts: value,
                });
              }}
              trackColor={{ false: colors.border, true: colors.gold }}
              thumbColor={colors.text}
            />
          </View>
          <View style={styles.divider} />
          <View style={styles.row}>
            <View style={styles.rowCopy}>
              <Text style={styles.rowTitle}>Turn Alerts</Text>
              <Text style={styles.rowDescription}>Receive a reminder when it is your turn in an active match.</Text>
            </View>
            <Switch
              accessibilityLabel="Turn Alerts"
              value={turnAlerts}
              disabled={savingKey === 'turn'}
              onValueChange={(value) => {
                setTurnAlerts(value);
                void updatePreference('turn', value, () => setTurnAlerts(!value), {
                  p_turn_alerts: value,
                });
              }}
              trackColor={{ false: colors.border, true: colors.gold }}
              thumbColor={colors.text}
            />
          </View>
          <View style={styles.divider} />
          <View style={styles.row}>
            <View style={styles.rowCopy}>
              <Text style={styles.rowTitle}>Friend Online Alerts (Optional)</Text>
              <Text style={styles.rowDescription}>
                Off by default. Enable to get alerted when accepted friends come online.
              </Text>
            </View>
            <Switch
              accessibilityLabel="Friend Online Alerts"
              value={friendOnlineAlerts}
              disabled={savingKey === 'online'}
              onValueChange={(value) => {
                setFriendOnlineAlerts(value);
                void updatePreference('online', value, () => setFriendOnlineAlerts(!value), {
                  p_friend_online_alerts: value,
                });
              }}
              trackColor={{ false: colors.border, true: colors.gold }}
              thumbColor={colors.text}
            />
          </View>
          <View style={styles.divider} />
          <View style={styles.row}>
            <View style={styles.rowCopy}>
              <Text style={styles.rowTitle}>UNO Launch Alerts</Text>
              <Text style={styles.rowDescription}>Opt in to hear when UNO launches in Friendly Clash.</Text>
            </View>
            <Switch
              accessibilityLabel="UNO Launch Alerts"
              value={unoLaunchNotify}
              disabled={savingKey === 'uno'}
              onValueChange={(value) => {
                setUnoLaunchNotify(value);
                void updatePreference('uno', value, () => setUnoLaunchNotify(!value), {
                  p_uno_launch_notify: value,
                });
              }}
              trackColor={{ false: colors.border, true: colors.gold }}
              thumbColor={colors.text}
            />
          </View>
          {statusError ? <Text style={styles.error}>{statusError}</Text> : null}
        </Card>

        <Card style={styles.card}>
          <Text style={styles.sectionTitle}>Game experience &amp; Privacy</Text>
          <Text style={styles.description}>
            Sound effects and haptic feedback remain available in the Game Settings sheet during a match.
          </Text>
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
        </Card>

        <Card style={styles.card}>
          <Text style={styles.sectionTitle}>App Updates</Text>
          <Text style={styles.description}>
            Installed: v{currentVersion} · Build {currentVersionCode}
            {availableUpdate
              ? ` · Update available (Build ${availableUpdate.versionCode})`
              : lastCheckedAt && !checkError
                ? ' · Up to date'
                : ''}
          </Text>
          {checkError ? <Text style={styles.error}>{checkError}</Text> : null}
          {availableUpdate ? (
            <Button onPress={openUpdateModal}>{`Install Build ${availableUpdate.versionCode}`}</Button>
          ) : (
            <Button variant="secondary" disabled={checkingUpdate} onPress={() => void checkNow({ silent: false })}>
              {checkingUpdate ? 'Checking for updates…' : 'Check for updates'}
            </Button>
          )}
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
  pushStatusBox: { gap: spacing[2] },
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
