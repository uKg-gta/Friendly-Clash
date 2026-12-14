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
import { AppState } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { GoogleSignin, isSuccessResponse } from '@react-native-google-signin/google-signin';
import type { Session } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { PUSH_TOKEN_STORAGE_KEY } from '@/lib/notifications-helper';
import { runtimeConfig } from '@/lib/runtime-config';
import { supabase } from '@/lib/supabase';

const LEGACY_RECONNECTION_KEY = 'friendlyclash.room.reconnection-token';

export function reconnectionStorageKey(userId: string) {
  return `${LEGACY_RECONNECTION_KEY}.${userId}`;
}

async function clearStoredReconnectionTokens(userId?: string) {
  const keys = userId ? [LEGACY_RECONNECTION_KEY, reconnectionStorageKey(userId)] : [LEGACY_RECONNECTION_KEY];
  await Promise.all(keys.map((key) => SecureStore.deleteItemAsync(key).catch(() => undefined)));
}

async function unregisterStoredPushToken(callRemoteUnregister: boolean) {
  try {
    const token = await SecureStore.getItemAsync(PUSH_TOKEN_STORAGE_KEY);
    if (token && callRemoteUnregister) {
      await supabase.rpc('unregister_push_token', { p_token: token });
    }
  } catch {
    // Best-effort push token cleanup; sign-out must still complete.
  } finally {
    await SecureStore.deleteItemAsync(PUSH_TOKEN_STORAGE_KEY).catch(() => undefined);
  }
}

export type Profile = Database['public']['Tables']['profiles']['Row'];
type ProfileInput = Pick<Profile, 'username' | 'display_name'> & Partial<Pick<Profile, 'avatar_path'>>;

type AuthContextValue = {
  session: Session | null;
  profile: Profile | null;
  isLoading: boolean;
  profileLoading: boolean;
  profileError: string | null;
  signInWithGoogle: () => Promise<boolean>;
  signOut: () => Promise<void>;
  saveProfile: (input: ProfileInput) => Promise<Profile>;
  reloadProfile: () => Promise<void>;
  deleteAccount: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

GoogleSignin.configure({
  webClientId: runtimeConfig.googleWebClientId,
  offlineAccess: false,
});

export function AuthProvider({ children }: PropsWithChildren) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const activeUserIdRef = useRef<string | null>(null);

  useEffect(() => {
    let mounted = true;
    let receivedAuthEvent = false;

    const syncRealtimeAuth = (accessToken: string | null | undefined) => {
      try {
        void supabase.realtime.setAuth(accessToken ?? null);
      } catch {
        // Ignore if realtime client is not initialized yet.
      }
    };

    const applySession = (nextSession: Session | null) => {
      syncRealtimeAuth(nextSession?.access_token);
      const nextUserId = nextSession?.user.id ?? null;
      const userChanged = nextUserId !== activeUserIdRef.current;
      activeUserIdRef.current = nextUserId;
      setSession(nextSession);
      if (userChanged) {
        setProfile(null);
        setProfileError(null);
        setProfileLoading(Boolean(nextUserId));
      }
      setIsLoading(false);
    };

    const { data } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      receivedAuthEvent = true;
      if (!mounted) return;
      applySession(nextSession);
    });

    void supabase.auth.getSession().then(({ data: sessionData, error }) => {
      if (!mounted || receivedAuthEvent) return;
      if (error) setProfileError(error.message);
      applySession(sessionData.session);
    });

    const appStateSubscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        void supabase.auth.startAutoRefresh();
        void supabase.auth.getSession().then(({ data: current }) => {
          if (mounted && current.session?.access_token) {
            syncRealtimeAuth(current.session.access_token);
          }
        });
      } else {
        void supabase.auth.stopAutoRefresh();
      }
    });

    if (AppState.currentState === 'active') void supabase.auth.startAutoRefresh();

    return () => {
      mounted = false;
      data.subscription.unsubscribe();
      appStateSubscription.remove();
      void supabase.auth.stopAutoRefresh();
    };
  }, []);

  const loadProfile = useCallback(async (id: string) => {
    setProfileLoading(true);
    setProfileError(null);
    const { data, error } = await supabase.from('profiles').select('*').eq('id', id).maybeSingle();
    if (error) {
      setProfile(null);
      setProfileError(error.message);
    } else {
      setProfile(data);
      setProfileError(null);
    }
    setProfileLoading(false);
  }, []);

  const userId = session?.user.id;
  useEffect(() => {
    if (userId) {
      void loadProfile(userId);
    } else {
      setProfile(null);
      setProfileLoading(false);
      setProfileError(null);
    }
  }, [userId, loadProfile]);

  const signInWithGoogle = useCallback(async () => {
    await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
    const response = await GoogleSignin.signIn();
    if (!isSuccessResponse(response)) return false;

    const idToken = response.data.idToken;
    if (!idToken) {
      throw new Error('Google did not return an ID token. Check the Web OAuth client configuration.');
    }

    const { error } = await supabase.auth.signInWithIdToken({
      provider: 'google',
      token: idToken,
    });
    if (error) throw error;
    return true;
  }, []);

  const signOut = useCallback(async () => {
    const currentUserId = activeUserIdRef.current ?? undefined;
    await unregisterStoredPushToken(true);
    const { error } = await supabase.auth.signOut({ scope: 'local' });
    if (error) throw error;
    await clearStoredReconnectionTokens(currentUserId);
    try {
      await GoogleSignin.signOut();
    } catch {
      // Supabase has already cleared the local session.
    }
  }, []);

  const saveProfile = useCallback(
    async (input: ProfileInput) => {
      if (!userId) throw new Error('You must be signed in to save a profile.');
      const { data, error } = await supabase
        .from('profiles')
        .upsert(
          {
            id: userId,
            username: input.username,
            display_name: input.display_name,
            avatar_path: input.avatar_path ?? profile?.avatar_path ?? null,
          },
          { onConflict: 'id' },
        )
        .select('*')
        .single();

      if (error) throw error;
      setProfile(data);
      setProfileError(null);
      return data;
    },
    [userId, profile?.avatar_path],
  );

  const reloadProfile = useCallback(async () => {
    if (userId) await loadProfile(userId);
  }, [userId, loadProfile]);

  const deleteAccount = useCallback(async () => {
    const currentUserId = activeUserIdRef.current ?? undefined;
    const { error } = await supabase.functions.invoke('delete-account', { method: 'POST' });
    if (error) throw error;
    await unregisterStoredPushToken(false);
    // The Auth user deletion removes refresh tokens; already-issued JWTs last until expiry.
    await supabase.auth.signOut({ scope: 'local' }).catch(() => undefined);
    await clearStoredReconnectionTokens(currentUserId);
    try {
      await GoogleSignin.signOut();
    } catch {
      // Local session is already cleared.
    }
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      profile,
      isLoading,
      profileLoading,
      profileError,
      signInWithGoogle,
      signOut,
      saveProfile,
      reloadProfile,
      deleteAccount,
    }),
    [
      session,
      profile,
      isLoading,
      profileLoading,
      profileError,
      signInWithGoogle,
      signOut,
      saveProfile,
      reloadProfile,
      deleteAccount,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside AuthProvider.');
  return context;
}
