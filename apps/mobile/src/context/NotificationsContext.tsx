import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PropsWithChildren,
} from 'react';
import { AppState, Linking, Platform } from 'react-native';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { useRouter } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import { useAuth } from '@/context/AuthContext';
import {
  ANDROID_DEFAULT_CHANNEL_ID,
  extractRoomCodeFromNotificationData,
  isValidExpoPushToken,
  PENDING_ROOM_LINK_KEY,
  PUSH_TOKEN_STORAGE_KEY,
} from '@/lib/notifications-helper';
import { runtimeConfig } from '@/lib/runtime-config';
import { supabase } from '@/lib/supabase';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

export type PushPermissionState = 'unknown' | 'granted' | 'denied' | 'undetermined';

type NotificationsContextValue = {
  permissionStatus: PushPermissionState;
  canAskAgain: boolean;
  isRegistering: boolean;
  isRegistered: boolean;
  registrationError: string | null;
  requestPermissionAndRegister: () => Promise<boolean>;
  openSystemSettings: () => Promise<void>;
};

const NotificationsContext = createContext<NotificationsContextValue | null>(null);

async function ensureAndroidNotificationChannel() {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync(ANDROID_DEFAULT_CHANNEL_ID, {
    name: 'Friendly Clash Alerts',
    description: 'Room invitations and game alerts from accepted friends.',
    importance: Notifications.AndroidImportance.HIGH,
    vibrationPattern: [0, 250, 250, 250],
    lightColor: '#D6B36A',
    sound: 'default',
  });
}

function mapPermissionStatus(status: Notifications.PermissionStatus): PushPermissionState {
  if (status === 'granted') return 'granted';
  if (status === 'denied') return 'denied';
  return 'undetermined';
}

export function NotificationsProvider({ children }: PropsWithChildren) {
  const { session, profile } = useAuth();
  const router = useRouter();
  const [permissionStatus, setPermissionStatus] = useState<PushPermissionState>('unknown');
  const [canAskAgain, setCanAskAgain] = useState(true);
  const [isRegistering, setIsRegistering] = useState(false);
  const [isRegistered, setIsRegistered] = useState(false);
  const [registrationError, setRegistrationError] = useState<string | null>(null);

  const registeringRef = useRef(false);
  const handledResponseIdsRef = useRef<Set<string>>(new Set());
  const sessionRef = useRef(session);
  const profileRef = useRef(profile);
  sessionRef.current = session;
  profileRef.current = profile;

  const syncPushToken = useCallback(async (promptIfNeeded: boolean): Promise<boolean> => {
    if (registeringRef.current) return false;
    registeringRef.current = true;
    setIsRegistering(true);
    setRegistrationError(null);

    try {
      await ensureAndroidNotificationChannel();

      const existing = await Notifications.getPermissionsAsync();
      let finalStatus = existing.status;
      let finalCanAskAgain = existing.canAskAgain;

      if (finalStatus !== 'granted' && promptIfNeeded && existing.canAskAgain) {
        const requested = await Notifications.requestPermissionsAsync();
        finalStatus = requested.status;
        finalCanAskAgain = requested.canAskAgain;
      }

      setPermissionStatus(mapPermissionStatus(finalStatus));
      setCanAskAgain(finalCanAskAgain);

      if (finalStatus !== 'granted') {
        setIsRegistered(false);
        return false;
      }

      if (!sessionRef.current?.user.id || !profileRef.current) {
        setIsRegistered(false);
        return false;
      }

      if (!Device.isDevice) {
        setIsRegistered(false);
        setRegistrationError('Push notifications require a physical Android device.');
        return false;
      }

      const projectId = runtimeConfig.easProjectId;
      if (!projectId) {
        setIsRegistered(false);
        setRegistrationError('Expo project ID is not configured for push registration.');
        return false;
      }

      const tokenResult = await Notifications.getExpoPushTokenAsync({ projectId });
      const token = tokenResult.data?.trim();
      if (!isValidExpoPushToken(token)) {
        setIsRegistered(false);
        setRegistrationError('Received an unexpected push token format from Expo.');
        return false;
      }

      const platform = Platform.OS === 'ios' ? 'ios' : Platform.OS === 'web' ? 'web' : 'android';
      const deviceName = Device.modelName || Device.deviceName || 'Android Device';

      const { error } = await supabase.rpc('register_push_token', {
        p_token: token,
        p_platform: platform,
        p_device_name: deviceName,
      });
      if (error) throw error;

      await SecureStore.setItemAsync(PUSH_TOKEN_STORAGE_KEY, token).catch(() => undefined);
      setIsRegistered(true);
      setRegistrationError(null);
      return true;
    } catch (cause) {
      setIsRegistered(false);
      setRegistrationError(
        cause instanceof Error ? cause.message : 'Could not register this device for push notifications.',
      );
      return false;
    } finally {
      registeringRef.current = false;
      setIsRegistering(false);
    }
  }, []);

  const handleNotificationResponse = useCallback(
    (response: Notifications.NotificationResponse | null) => {
      if (!response) return;
      const id = response.notification.request.identifier;
      if (id && handledResponseIdsRef.current.has(id)) return;
      if (id) handledResponseIdsRef.current.add(id);

      const data = response.notification.request.content.data as Record<string, unknown> | undefined;
      const roomCode = extractRoomCodeFromNotificationData(data);
      if (!roomCode) return;

      if (sessionRef.current && profileRef.current) {
        router.push({ pathname: '/(tabs)/games', params: { mode: 'join', code: roomCode } });
      } else {
        void SecureStore.setItemAsync(PENDING_ROOM_LINK_KEY, roomCode).catch(() => undefined);
      }
    },
    [router],
  );

  // Register device push token automatically once signed in with a completed profile.
  const userId = session?.user.id ?? null;
  const hasProfile = Boolean(profile);
  useEffect(() => {
    if (!userId || !hasProfile) {
      setIsRegistered(false);
      return;
    }
    void syncPushToken(true);
  }, [userId, hasProfile, syncPushToken]);

  // Re-check OS notification permission when returning from Android Settings.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active' && sessionRef.current?.user.id && profileRef.current) {
        void syncPushToken(false);
      }
    });
    return () => subscription.remove();
  }, [syncPushToken]);

  // Handle notification taps from background and cold-start killed state.
  useEffect(() => {
    const subscription = Notifications.addNotificationResponseReceivedListener((response) => {
      handleNotificationResponse(response);
    });

    void Notifications.getLastNotificationResponseAsync()
      .then((response) => {
        handleNotificationResponse(response);
      })
      .catch(() => undefined);

    return () => subscription.remove();
  }, [handleNotificationResponse]);

  const requestPermissionAndRegister = useCallback(() => syncPushToken(true), [syncPushToken]);

  const openSystemSettings = useCallback(async () => {
    await Linking.openSettings();
  }, []);

  const value = useMemo<NotificationsContextValue>(
    () => ({
      permissionStatus,
      canAskAgain,
      isRegistering,
      isRegistered,
      registrationError,
      requestPermissionAndRegister,
      openSystemSettings,
    }),
    [
      permissionStatus,
      canAskAgain,
      isRegistering,
      isRegistered,
      registrationError,
      requestPermissionAndRegister,
      openSystemSettings,
    ],
  );

  return <NotificationsContext.Provider value={value}>{children}</NotificationsContext.Provider>;
}

export function useNotifications() {
  const context = useContext(NotificationsContext);
  if (!context) throw new Error('useNotifications must be used inside NotificationsProvider.');
  return context;
}
