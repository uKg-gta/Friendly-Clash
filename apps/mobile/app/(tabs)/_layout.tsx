import { useCallback, useEffect, useState } from 'react';
import { AppState, StyleSheet, View, type ColorValue } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Tabs } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '@/context/AuthContext';
import { useLowDataMode } from '@/context/LowDataModeContext';
import { supabase } from '@/lib/supabase';
import { colors, radii } from '@/theme';

function TabIcon({
  name,
  activeName,
  color,
  focused,
}: {
  name: keyof typeof Ionicons.glyphMap;
  activeName: keyof typeof Ionicons.glyphMap;
  color: ColorValue;
  focused: boolean;
}) {
  return (
    <View style={[styles.iconWrap, focused && styles.iconWrapActive]}>
      <Ionicons name={focused ? activeName : name} size={21} color={color} />
    </View>
  );
}

export default function TabLayout() {
  const insets = useSafeAreaInsets();
  const { session } = useAuth();
  const { refreshIntervalMs } = useLowDataMode();
  const [pendingRequests, setPendingRequests] = useState(0);

  const loadPendingCount = useCallback(async () => {
    if (!session?.user.id) {
      setPendingRequests(0);
      return;
    }
    try {
      const { data, error } = await supabase.rpc('get_pending_friend_request_count');
      if (!error && typeof data === 'number') {
        setPendingRequests(data);
      }
    } catch {
      // Non-blocking badge refresh.
    }
  }, [session?.user.id]);

  useEffect(() => {
    void loadPendingCount();
    const interval = setInterval(() => {
      if (AppState.currentState === 'active') void loadPendingCount();
    }, refreshIntervalMs);
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void loadPendingCount();
    });
    return () => {
      clearInterval(interval);
      sub.remove();
    };
  }, [loadPendingCount, refreshIntervalMs]);

  const bottomInset = Math.max(insets.bottom, 10);
  const tabBarStyle = {
    backgroundColor: '#0A1021',
    borderTopColor: 'rgba(242,193,78,0.18)',
    borderTopWidth: 1,
    height: 68 + bottomInset,
    paddingTop: 8,
    paddingBottom: bottomInset,
  };

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarStyle,
        tabBarActiveTintColor: colors.gold,
        tabBarInactiveTintColor: colors.textMuted,
        tabBarLabelStyle: { fontSize: 11, fontWeight: '600', fontFamily: 'Manrope_600SemiBold', marginTop: 2 },
        sceneStyle: { backgroundColor: colors.background },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Home',
          tabBarIcon: ({ color, focused }) => (
            <TabIcon name="home-outline" activeName="home" color={color} focused={focused} />
          ),
        }}
      />
      <Tabs.Screen
        name="games"
        options={{
          title: 'Games',
          tabBarIcon: ({ color, focused }) => (
            <TabIcon name="game-controller-outline" activeName="game-controller" color={color} focused={focused} />
          ),
        }}
      />
      <Tabs.Screen
        name="friends"
        options={{
          title: 'Friends',
          tabBarBadge: pendingRequests > 0 ? pendingRequests : undefined,
          tabBarBadgeStyle: { backgroundColor: colors.gold, color: '#070B16', fontSize: 11 },
          tabBarIcon: ({ color, focused }) => (
            <TabIcon name="people-outline" activeName="people" color={color} focused={focused} />
          ),
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: 'Profile',
          tabBarIcon: ({ color, focused }) => (
            <TabIcon name="person-circle-outline" activeName="person-circle" color={color} focused={focused} />
          ),
        }}
      />
      <Tabs.Screen name="settings" options={{ href: null, title: 'Settings' }} />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  iconWrap: { width: 46, height: 32, alignItems: 'center', justifyContent: 'center', borderRadius: radii.pill },
  iconWrapActive: {
    backgroundColor: colors.goldSoft,
    borderWidth: 1,
    borderColor: 'rgba(242,193,78,0.22)',
  },
});
