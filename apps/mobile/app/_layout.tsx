import '@/lib/hermes-polyfills';
import { Component, useEffect, type ErrorInfo, type ReactNode } from 'react';
import '@/lib/install-crash-handler';
import { registerGlobals } from '@livekit/react-native';
import { StyleSheet, Text, View } from 'react-native';
import { Stack, useRouter, useSegments } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useFonts, Manrope_400Regular, Manrope_600SemiBold, Manrope_800ExtraBold } from '@expo-google-fonts/manrope';
import {
  SpaceGrotesk_400Regular,
  SpaceGrotesk_500Medium,
  SpaceGrotesk_600SemiBold,
  SpaceGrotesk_700Bold,
} from '@expo-google-fonts/space-grotesk';
import * as SplashScreen from 'expo-splash-screen';
import { AppUpdateProvider } from '@/context/AppUpdateContext';
import { AuthProvider, useAuth } from '@/context/AuthContext';
import { LowDataModeProvider } from '@/context/LowDataModeContext';
import { NotificationsProvider } from '@/context/NotificationsContext';
import { Button } from '@/components/Button';
import { LoadingScreen } from '@/features/auth/LoadingScreen';
import { useOwnPresence } from '@/features/friends/useOwnPresence';
import { saveCrashRecord } from '@/lib/diagnostics';
import { normalizeRoomCode, PENDING_ROOM_LINK_KEY } from '@/lib/notifications-helper';
import { colors, spacing, typography } from '@/theme';

try {
  registerGlobals();
} catch {
  // WebRTC native modules may be absent in non-native environments; voice chat falls back cleanly.
}

void SplashScreen.preventAutoHideAsync();

type ErrorBoundaryState = { error: Error | null };

class AppErrorBoundary extends Component<{ children: ReactNode }, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    void saveCrashRecord({
      message: error?.message ?? String(error),
      stack: [error?.stack, info.componentStack].filter(Boolean).join('\n') || null,
      timestamp: new Date().toISOString(),
      isFatal: true,
    }).catch(() => undefined);
  }

  render() {
    if (this.state.error) {
      return (
        <View style={styles.errorScreen}>
          <Text style={styles.errorTitle}>Something went wrong.</Text>
          <Text style={styles.errorBody}>{this.state.error.message || 'An unexpected error occurred.'}</Text>
          <Button onPress={() => this.setState({ error: null })}>Try again</Button>
        </View>
      );
    }
    return this.props.children;
  }
}

function Navigation() {
  const { session, profile, isLoading, profileLoading, profileError, reloadProfile } = useAuth();
  const router = useRouter();
  const segments = useSegments();

  useOwnPresence(session?.user.id, session?.access_token);

  useEffect(() => {
    if (isLoading || profileLoading || profileError) return;
    if (segments[0] === 'room') return;
    if (!session) {
      if (segments[0] !== 'sign-in') router.replace('/sign-in');
      return;
    }
    if (!profile) {
      if (segments[0] !== 'onboarding') router.replace('/onboarding');
      return;
    }
    if (segments[0] === 'sign-in' || segments[0] === 'onboarding') {
      void SecureStore.getItemAsync(PENDING_ROOM_LINK_KEY)
        .then((pending) => {
          const code = normalizeRoomCode(pending);
          if (code) {
            void SecureStore.deleteItemAsync(PENDING_ROOM_LINK_KEY).catch(() => undefined);
            router.replace({ pathname: '/(tabs)/games', params: { mode: 'join', code } });
          } else {
            router.replace('/(tabs)');
          }
        })
        .catch(() => {
          router.replace('/(tabs)');
        });
    }
  }, [session, profile, isLoading, profileLoading, profileError, segments, router]);

  if (isLoading || profileLoading) return <LoadingScreen />;

  if (session && profileError) {
    return (
      <View style={styles.errorScreen}>
        <Text style={styles.errorTitle}>We couldn't load your player card.</Text>
        <Text style={styles.errorBody}>{profileError}</Text>
        <Button onPress={() => void reloadProfile()}>Try again</Button>
      </View>
    );
  }

  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background } }}>
      <Stack.Screen name="sign-in" />
      <Stack.Screen name="onboarding" />
      <Stack.Screen name="(tabs)" />
      <Stack.Screen name="room/[code]" />
      <Stack.Screen name="dev-gallery" />
    </Stack>
  );
}

export default function RootLayout() {
  const [loaded, error] = useFonts({
    Manrope_400Regular,
    Manrope_600SemiBold,
    Manrope_800ExtraBold,
    SpaceGrotesk_400Regular,
    SpaceGrotesk_500Medium,
    SpaceGrotesk_600SemiBold,
    SpaceGrotesk_700Bold,
  });

  useEffect(() => {
    if (loaded || error) void SplashScreen.hideAsync();
  }, [loaded, error]);

  if (!loaded && !error) return null;

  return (
    <GestureHandlerRootView style={styles.root}>
      <AppErrorBoundary>
        <LowDataModeProvider>
          <AuthProvider>
            <NotificationsProvider>
              <AppUpdateProvider>
                <Navigation />
              </AppUpdateProvider>
            </NotificationsProvider>
          </AuthProvider>
        </LowDataModeProvider>
      </AppErrorBoundary>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  errorScreen: {
    flex: 1,
    justifyContent: 'center',
    gap: spacing[4],
    backgroundColor: colors.background,
    padding: spacing[6],
  },
  errorTitle: { color: colors.text, fontFamily: 'Manrope_800ExtraBold', fontSize: typography.size.heading },
  errorBody: {
    color: colors.textMuted,
    fontFamily: 'Manrope_400Regular',
    fontSize: typography.size.sm,
    lineHeight: 22,
  },
});
