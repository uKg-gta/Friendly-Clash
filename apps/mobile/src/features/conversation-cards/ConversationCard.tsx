import { useEffect, useMemo, useRef } from 'react';
import { Animated, PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import { getConversationPackMeta, type ConversationCard as ConversationCardData } from '@friendly-clash/game-core';

const INTENSITY_BADGE: Record<ConversationCardData['intensity'], { label: string; color: string }> = {
  light: { label: 'LIGHT', color: '#7CE2B2' },
  medium: { label: 'MEDIUM', color: '#E5B95C' },
  deep: { label: 'DEEP', color: '#F48FB1' },
};

type Props = {
  card: ConversationCardData;
  position: number;
  total: number;
  isFavorite: boolean;
  canSwipe: boolean;
  onToggleFavorite: (cardId: string) => void;
  onSwipeNext: () => void;
};

export function ConversationCard({
  card,
  position,
  total,
  isFavorite,
  canSwipe,
  onToggleFavorite,
  onSwipeNext,
}: Props) {
  const pack = getConversationPackMeta(card.packId);
  const badge = INTENSITY_BADGE[card.intensity];
  const translateX = useRef(new Animated.Value(0)).current;
  const opacity = useRef(new Animated.Value(0)).current;
  const canSwipeRef = useRef(canSwipe);
  const onSwipeNextRef = useRef(onSwipeNext);

  useEffect(() => {
    canSwipeRef.current = canSwipe;
    onSwipeNextRef.current = onSwipeNext;
  }, [canSwipe, onSwipeNext]);

  useEffect(() => {
    translateX.setValue(20);
    opacity.setValue(0);
    Animated.parallel([
      Animated.spring(translateX, { toValue: 0, useNativeDriver: true, friction: 8, tension: 70 }),
      Animated.timing(opacity, { toValue: 1, duration: 220, useNativeDriver: true }),
    ]).start();
  }, [card.id, opacity, translateX]);

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_evt, gesture) => {
          void _evt;
          return canSwipeRef.current && Math.abs(gesture.dx) > 16 && Math.abs(gesture.dx) > Math.abs(gesture.dy);
        },
        onPanResponderMove: (_evt, gesture) => {
          void _evt;
          translateX.setValue(gesture.dx * 0.6);
        },
        onPanResponderRelease: (_evt, gesture) => {
          void _evt;
          if (canSwipeRef.current && gesture.dx < -72) {
            Animated.timing(translateX, { toValue: -260, duration: 150, useNativeDriver: true }).start(() => {
              onSwipeNextRef.current();
            });
          } else {
            Animated.spring(translateX, { toValue: 0, useNativeDriver: true, friction: 7 }).start();
          }
        },
        onPanResponderTerminate: () => {
          Animated.spring(translateX, { toValue: 0, useNativeDriver: true, friction: 7 }).start();
        },
      }),
    [translateX],
  );

  return (
    <Animated.View
      {...panResponder.panHandlers}
      style={[
        styles.card,
        {
          borderColor: `${pack.accentColor}66`,
          opacity,
          transform: [{ translateX }],
        },
      ]}
    >
      <View style={styles.cardHeader}>
        <View style={styles.packBadgeRow}>
          <Text style={[styles.packGlyph, { color: pack.accentColor }]}>{pack.glyph}</Text>
          <Text style={[styles.packName, { color: pack.accentColor }]}>{pack.title.toUpperCase()}</Text>
        </View>
        <View style={styles.headerRight}>
          <View style={[styles.intensityChip, { borderColor: `${badge.color}55` }]}>
            <Text style={[styles.intensityText, { color: badge.color }]}>{badge.label}</Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={isFavorite ? 'Remove from favorites' : 'Save to favorites'}
            onPress={() => onToggleFavorite(card.id)}
            style={styles.favoriteButton}
          >
            <Text style={[styles.favoriteGlyph, isFavorite && styles.favoriteGlyphActive]}>
              {isFavorite ? '♥' : '♡'}
            </Text>
          </Pressable>
        </View>
      </View>

      <View style={styles.promptWrap}>
        <Text style={styles.promptText}>{card.prompt}</Text>
      </View>

      <View style={styles.cardFooter}>
        <Text style={styles.counterText}>
          Card {position} of {total}
        </Text>
        {canSwipe ? <Text style={styles.swipeHint}>Swipe left or tap Next →</Text> : null}
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: {
    width: '100%',
    minHeight: 330,
    borderRadius: 28,
    borderWidth: 1.5,
    backgroundColor: '#11182E',
    padding: 24,
    justifyContent: 'space-between',
    shadowColor: '#000000',
    shadowOpacity: 0.45,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 10 },
    elevation: 10,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  packBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexShrink: 1,
  },
  packGlyph: {
    fontSize: 18,
  },
  packName: {
    fontSize: 12,
    fontFamily: 'Manrope_800ExtraBold',
    letterSpacing: 1.3,
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  intensityChip: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.04)',
  },
  intensityText: {
    fontSize: 10,
    fontFamily: 'Manrope_800ExtraBold',
    letterSpacing: 0.9,
  },
  favoriteButton: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
  },
  favoriteGlyph: {
    fontSize: 18,
    color: '#9BA8C7',
  },
  favoriteGlyphActive: {
    color: '#F48FB1',
  },
  promptWrap: {
    flex: 1,
    justifyContent: 'center',
    paddingVertical: 24,
  },
  promptText: {
    color: '#F7F9FF',
    fontSize: 24,
    lineHeight: 34,
    fontFamily: 'Manrope_700Bold',
    textAlign: 'center',
  },
  cardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.08)',
    paddingTop: 14,
  },
  counterText: {
    color: '#9BA8C7',
    fontSize: 12,
    fontFamily: 'Manrope_700Bold',
  },
  swipeHint: {
    color: '#E5B95C',
    fontSize: 12,
    fontFamily: 'Manrope_700Bold',
  },
});
