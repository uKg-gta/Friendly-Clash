import { StyleSheet, Text, View } from 'react-native';
import { getAvatarPreset } from '@/lib/avatar-presets';
import { colors, typography } from '@/theme';

export function Avatar({
  initials,
  size = 48,
  online = false,
  preset = null,
}: {
  initials: string;
  size?: number;
  online?: boolean;
  preset?: string | null;
}) {
  const presetInfo = getAvatarPreset(preset);
  return (
    <View
      accessible
      accessibilityLabel={`Avatar ${presetInfo ? presetInfo.label : initials}${online ? ', online' : ''}`}
      style={[
        styles.avatar,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: presetInfo ? presetInfo.background : colors.surfaceRaised,
          borderColor: presetInfo ? presetInfo.accent : colors.gold,
        },
      ]}
    >
      <Text
        style={[
          styles.initials,
          {
            fontSize: presetInfo ? size * 0.44 : size * 0.32,
            color: presetInfo ? presetInfo.accent : colors.text,
          },
        ]}
      >
        {presetInfo ? presetInfo.glyph : initials}
      </Text>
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
