import { Pressable, StyleSheet, Text, View } from 'react-native';
import {
  CONVERSATION_INTENSITY_FILTERS,
  CONVERSATION_PACKS,
  type ConversationIntensityFilter,
  type ConversationPackId,
} from '@friendly-clash/game-core';
import { colors, radii, spacing, typography } from '@/theme';

const INTENSITY_LABELS: Record<ConversationIntensityFilter, string> = {
  all: 'All levels',
  light: 'Light',
  medium: 'Medium',
  deep: 'Deep',
};

type Props = {
  selectedPack: ConversationPackId;
  selectedIntensity: ConversationIntensityFilter;
  onSelectPack: (packId: ConversationPackId) => void;
  onSelectIntensity: (intensity: ConversationIntensityFilter) => void;
  compact?: boolean;
};

export function QuestionPackSelector({
  selectedPack,
  selectedIntensity,
  onSelectPack,
  onSelectIntensity,
  compact = false,
}: Props) {
  return (
    <View style={styles.container}>
      <Text style={styles.sectionLabel}>QUESTION PACK</Text>
      <View style={styles.packGrid}>
        {CONVERSATION_PACKS.map((pack) => {
          const selected = pack.id === selectedPack;
          return (
            <Pressable
              key={pack.id}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              onPress={() => onSelectPack(pack.id)}
              style={[
                styles.packTile,
                compact && styles.packTileCompact,
                selected && { borderColor: pack.accentColor, backgroundColor: 'rgba(229, 185, 92, 0.12)' },
              ]}
            >
              <View style={styles.packTop}>
                <Text style={[styles.packGlyph, { color: pack.accentColor }]}>{pack.glyph}</Text>
                {selected ? <Text style={[styles.selectedBadge, { color: pack.accentColor }]}>ACTIVE</Text> : null}
              </View>
              <Text style={styles.packTitle}>{pack.title}</Text>
              {!compact ? <Text style={styles.packSubtitle}>{pack.subtitle}</Text> : null}
            </Pressable>
          );
        })}
      </View>

      <Text style={styles.sectionLabel}>INTENSITY</Text>
      <View style={styles.intensityRow}>
        {CONVERSATION_INTENSITY_FILTERS.map((level) => {
          const selected = level === selectedIntensity;
          return (
            <Pressable
              key={level}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              onPress={() => onSelectIntensity(level)}
              style={[styles.intensityPill, selected && styles.intensityPillSelected]}
            >
              <Text style={[styles.intensityText, selected && styles.intensityTextSelected]}>
                {INTENSITY_LABELS[level]}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: spacing[3] },
  sectionLabel: {
    color: colors.gold,
    fontSize: typography.size.xs,
    fontFamily: 'Manrope_800ExtraBold',
    letterSpacing: 1.2,
  },
  packGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing[2],
  },
  packTile: {
    width: '48%',
    flexGrow: 1,
    minWidth: 140,
    padding: spacing[3],
    borderRadius: radii.control,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceRaised,
    gap: 4,
  },
  packTileCompact: {
    paddingVertical: spacing[2],
    paddingHorizontal: spacing[3],
  },
  packTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  packGlyph: {
    fontSize: 18,
  },
  selectedBadge: {
    fontSize: 10,
    fontFamily: 'Manrope_800ExtraBold',
    letterSpacing: 0.8,
  },
  packTitle: {
    color: colors.text,
    fontSize: typography.size.sm,
    fontFamily: 'Manrope_800ExtraBold',
  },
  packSubtitle: {
    color: colors.textMuted,
    fontSize: typography.size.xs,
    lineHeight: 16,
    fontFamily: 'Manrope_400Regular',
  },
  intensityRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing[2],
  },
  intensityPill: {
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceRaised,
  },
  intensityPillSelected: {
    borderColor: colors.gold,
    backgroundColor: 'rgba(229, 185, 92, 0.18)',
  },
  intensityText: {
    color: colors.textMuted,
    fontSize: typography.size.xs,
    fontFamily: 'Manrope_700Bold',
  },
  intensityTextSelected: {
    color: colors.gold,
  },
});
