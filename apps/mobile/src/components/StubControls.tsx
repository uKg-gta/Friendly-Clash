import { Pressable, StyleSheet, Text, View, type ViewStyle } from 'react-native';
import { colors, radii, spacing, typography } from '@/theme';

type ComingSoonControlProps = {
  label: string;
  available: boolean;
  onPress?: () => void;
  description?: string;
  appearance?: 'row' | 'chip' | 'switch';
  style?: ViewStyle;
};

export function ComingSoonControl({
  label,
  available,
  onPress,
  description,
  appearance = 'row',
  style,
}: ComingSoonControlProps) {
  // Unavailable controls are truly inert: they have no press callback.
  const enabled = available && typeof onPress === 'function';
  const switchAppearance = appearance === 'switch';

  return (
    <Pressable
      accessibilityRole={switchAppearance ? 'switch' : 'button'}
      accessibilityLabel={label}
      accessibilityState={{ disabled: !enabled, ...(switchAppearance ? { checked: false } : {}) }}
      disabled={!enabled}
      onPress={enabled ? onPress : undefined}
      style={[
        styles.control,
        appearance === 'chip' && styles.chip,
        switchAppearance && styles.switchRow,
        !enabled && styles.disabled,
        style,
      ]}
    >
      <View style={styles.copy}>
        <Text numberOfLines={1} style={[styles.label, appearance === 'chip' && styles.chipLabel]}>
          {label}
        </Text>
        {description ? (
          <Text numberOfLines={1} style={styles.description}>
            {description}
          </Text>
        ) : null}
      </View>
      {switchAppearance ? (
        <View style={styles.switchTrack}>
          <View style={styles.switchKnob} />
        </View>
      ) : null}
      {!enabled ? <Text style={styles.soon}>SOON</Text> : null}
    </Pressable>
  );
}

export function EmptyCollection({ title, description }: { title: string; description: string }) {
  return (
    <View accessibilityRole="summary" style={styles.empty}>
      <View style={styles.emptyMark}>
        <Text style={styles.emptyMarkText}>✦</Text>
      </View>
      <Text style={styles.emptyTitle}>{title}</Text>
      <Text style={styles.emptyDescription}>{description}</Text>
    </View>
  );
}

export type LiveRoomSummary = {
  roomCode: string;
  hostName: string;
  gameName: string;
  playerCount: number;
  maxPlayers: number;
};

export function LiveRoomRow({
  room,
  onJoin,
  onWatch,
}: {
  room: LiveRoomSummary;
  onJoin: () => void;
  onWatch: () => void;
}) {
  return (
    <View style={styles.liveRoom}>
      <View style={styles.liveRoomCopy}>
        <Text style={styles.label}>{room.hostName}'s room</Text>
        <Text style={styles.description}>
          {room.gameName} · {room.playerCount}/{room.maxPlayers} players
        </Text>
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel="Join room" onPress={onJoin} style={styles.liveAction}>
        <Text style={styles.liveActionText}>Join</Text>
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel="Watch room" onPress={onWatch} style={styles.liveAction}>
        <Text style={styles.liveActionText}>Watch</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  control: {
    minHeight: 54,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[3],
    paddingHorizontal: spacing[4],
    paddingVertical: spacing[3],
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.control,
    backgroundColor: colors.surface,
  },
  chip: { minHeight: 54, paddingHorizontal: spacing[3], paddingVertical: spacing[2] },
  switchRow: { minHeight: 64 },
  disabled: { opacity: 0.84, borderColor: colors.border, backgroundColor: '#0C1224' },
  copy: { flex: 1, minWidth: 0, gap: 3 },
  label: { color: colors.text, fontFamily: 'Manrope_800ExtraBold', fontSize: typography.size.sm },
  chipLabel: { fontSize: typography.size.sm },
  description: {
    color: colors.textMuted,
    fontFamily: 'Manrope_400Regular',
    fontSize: typography.size.xs,
    lineHeight: 17,
  },
  soon: {
    color: colors.gold,
    backgroundColor: colors.goldSoft,
    borderColor: colors.goldBorder,
    borderWidth: 1,
    paddingHorizontal: spacing[2],
    paddingVertical: 4,
    borderRadius: radii.pill,
    overflow: 'hidden',
    fontSize: 9,
    fontFamily: 'Manrope_800ExtraBold',
    letterSpacing: 0.8,
  },
  switchTrack: {
    width: 48,
    height: 27,
    borderRadius: 20,
    padding: 3,
    justifyContent: 'center',
    backgroundColor: '#263252',
  },
  switchKnob: { width: 21, height: 21, borderRadius: 11, backgroundColor: '#8B96AB' },
  empty: {
    minHeight: 116,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing[2],
    padding: spacing[4],
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.border,
    borderRadius: radii.card,
    backgroundColor: 'rgba(15,22,42,0.58)',
  },
  emptyMark: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.control,
    backgroundColor: colors.goldSoft,
    borderWidth: 1,
    borderColor: colors.goldBorder,
  },
  emptyMarkText: { color: colors.gold, fontSize: 16, fontFamily: 'Manrope_800ExtraBold' },
  emptyTitle: { color: colors.text, fontFamily: 'Manrope_800ExtraBold', fontSize: typography.size.sm },
  emptyDescription: {
    color: colors.textMuted,
    textAlign: 'center',
    fontFamily: 'Manrope_400Regular',
    fontSize: typography.size.xs,
    lineHeight: 18,
  },
  liveRoom: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[2],
    minHeight: 68,
    padding: spacing[3],
    borderRadius: radii.card,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  liveRoomCopy: { flex: 1, gap: 4 },
  liveAction: {
    minHeight: 36,
    justifyContent: 'center',
    paddingHorizontal: spacing[3],
    backgroundColor: colors.surfaceRaised,
    borderRadius: radii.control,
    borderWidth: 1,
    borderColor: colors.border,
  },
  liveActionText: { color: colors.gold, fontFamily: 'Manrope_800ExtraBold', fontSize: typography.size.xs },
});
