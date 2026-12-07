import { Tabs } from 'expo-router';
import { Text } from 'react-native';
import { colors, typography } from '@/theme';

const tabBarStyle = {
  backgroundColor: colors.surface,
  borderTopColor: colors.border,
  height: 68,
  paddingTop: 8,
  paddingBottom: 8,
};

export default function TabLayout() {
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarStyle,
        tabBarActiveTintColor: colors.gold,
        tabBarInactiveTintColor: colors.textMuted,
        tabBarLabelStyle: {
          fontSize: typography.size.xs,
          fontWeight: '600',
          fontFamily: 'Manrope_600SemiBold',
          marginTop: 2,
        },
        sceneStyle: { backgroundColor: colors.background },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{ title: 'Home', tabBarIcon: ({ color }) => <Text style={{ color, fontSize: 20 }}>⌂</Text> }}
      />
      <Tabs.Screen
        name="games"
        options={{ title: 'Games', tabBarIcon: ({ color }) => <Text style={{ color, fontSize: 20 }}>✦</Text> }}
      />
      <Tabs.Screen
        name="friends"
        options={{ title: 'Friends', tabBarIcon: ({ color }) => <Text style={{ color, fontSize: 20 }}>♧</Text> }}
      />
      <Tabs.Screen
        name="profile"
        options={{ title: 'Profile', tabBarIcon: ({ color }) => <Text style={{ color, fontSize: 20 }}>◉</Text> }}
      />
      <Tabs.Screen name="settings" options={{ href: null, title: 'Settings' }} />
    </Tabs>
  );
}
