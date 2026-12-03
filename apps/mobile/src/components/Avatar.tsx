import { StyleSheet, Text, View } from 'react-native';
import { colors, typography } from '@/theme';

export function Avatar({ initials, size = 48, online = false }: { initials: string; size?: number; online?: boolean }) {
  return (
    <View
      accessible
      accessibilityLabel={`Avatar ${initials}${online ? ', online' : ''}`}
      style={[styles.avatar, { width: size, height: size, borderRadius: size / 2 }]}
    >
      <Text style={[styles.initials, { fontSize: size * 0.32 }]}>{initials}</Text>
      {online ? <View style={[styles.online, { width: size * 0.24, height: size * 0.24 }]} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  avatar: {
    backgroundColor: colors.surfaceRaised,
    borderColor: colors.gold,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  initials: { color: colors.text, fontWeight: typography.weight.extrabold, fontFamily: 'Manrope_800ExtraBold' },
  online: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    borderRadius: 99,
    backgroundColor: colors.success,
    borderWidth: 2,
    borderColor: colors.background,
  },
});
