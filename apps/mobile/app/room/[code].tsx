import { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import { Button } from '@/components';
import { useAuth } from '@/context/AuthContext';
import { normalizeRoomCode, PENDING_ROOM_LINK_KEY } from '@/lib/notifications-helper';
import { colors, spacing, typography } from '@/theme';

export default function RoomDeepLinkScreen() {
  const { code } = useLocalSearchParams<{ code?: string }>();
  const { session, profile, isLoading, profileLoading } = useAuth();
  const router = useRouter();
  const normalizedCode = normalizeRoomCode(typeof code === 'string' ? code : null);

  useEffect(() => {
    if (!normalizedCode || isLoading || profileLoading) return;
    if (!session || !profile) {
      void SecureStore.setItemAsync(PENDING_ROOM_LINK_KEY, normalizedCode).catch(() => undefined);
      router.replace(!session ? '/sign-in' : '/onboarding');
      return;
    }
    router.replace({ pathname: '/(tabs)/games', params: { mode: 'join', code: normalizedCode } });
  }, [normalizedCode, session, profile, isLoading, profileLoading, router]);

  if (normalizedCode) {
    return (
      <View style={styles.screen}>
        <Text style={styles.title}>Opening room…</Text>
        <Text style={styles.body}>Taking you to room {normalizedCode.toUpperCase()}.</Text>
      </View>
    );
  }

  return (
    <View style={styles.screen}>
      <Text style={styles.title}>Invalid room invite link</Text>
      <Text style={styles.body}>
        This link does not contain a valid 10-character Friendly Clash room code. Ask your host to share a fresh invite.
      </Text>
      <Button onPress={() => router.replace('/(tabs)/games')}>Go to Game Rooms</Button>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    justifyContent: 'center',
    gap: spacing[4],
    backgroundColor: colors.background,
    padding: spacing[6],
  },
  title: { color: colors.text, fontFamily: 'Manrope_800ExtraBold', fontSize: typography.size.heading },
  body: {
    color: colors.textMuted,
    fontFamily: 'Manrope_400Regular',
    fontSize: typography.size.sm,
    lineHeight: 22,
  },
});
