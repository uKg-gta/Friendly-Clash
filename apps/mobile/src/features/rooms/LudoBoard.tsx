import { useEffect, useRef, useState } from 'react';
import { Animated, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Canvas, Circle, Rect, RoundedRect } from '@shopify/react-native-skia';
import type { LudoPlayerColor, LudoPublicView } from '@friendly-clash/game-core';
import { getCentralDieDisplay, type DiceRollRecord } from './diceRollHelper';
import {
  getLudoBoardPosition,
  LUDO_HOME_LANES,
  LUDO_PLAYER_COLORS,
  LUDO_START_INDICES,
  LUDO_TRACK_COORDINATES,
  LUDO_YARD_POSITIONS,
  isSafeTrackIndex,
} from '@friendly-clash/game-core';

const PLAYER_COLORS: Readonly<Record<LudoPlayerColor, string>> = {
  red: '#E54858',
  green: '#22B573',
  yellow: '#EAB839',
  blue: '#4B7CF0',
};
const YARD_FILLS: Readonly<Record<LudoPlayerColor, string>> = {
  red: '#4D1D2A',
  green: '#123F35',
  yellow: '#493A16',
  blue: '#1D3158',
};
const LANE_FILLS: Readonly<Record<LudoPlayerColor, string>> = {
  red: '#9A3447',
  green: '#177B59',
  yellow: '#9B741C',
  blue: '#3159AA',
};
const PLAYER_SYMBOLS: Readonly<Record<LudoPlayerColor, string>> = {
  red: '▲',
  green: '●',
  yellow: '◆',
  blue: '■',
};
const BASES = [
  { color: 'red' as const, row: 0, col: 0 },
  { color: 'green' as const, row: 0, col: 9 },
  { color: 'yellow' as const, row: 9, col: 9 },
  { color: 'blue' as const, row: 9, col: 0 },
];
const TOKEN_OFFSETS = [
  { x: -0.12, y: -0.12 },
  { x: -0.12, y: 0.12 },
  { x: 0.12, y: -0.12 },
  { x: 0.12, y: 0.12 },
] as const;

type Props = {
  game: LudoPublicView;
  currentUserId: string;
  spectator: boolean;
  reducedMotion: boolean;
  lastDiceRoll?: DiceRollRecord | null;
  rollPending?: boolean;
  onTokenPress: (tokenIndex: number) => void;
};

function TokenMarker({
  color,
  steps,
  tokenIndex,
  legal,
  reducedMotion,
  cell,
  onPress,
}: {
  color: LudoPlayerColor;
  steps: number;
  tokenIndex: number;
  legal: boolean;
  reducedMotion: boolean;
  cell: number;
  onPress?: () => void;
}) {
  const diameter = cell * 0.72;
  const hitSize = Math.max(48, diameter);
  const hitInset = (hitSize - diameter) / 2;
  const offset = TOKEN_OFFSETS[tokenIndex] ?? TOKEN_OFFSETS[0];
  const position = getLudoBoardPosition(color, steps, tokenIndex) ?? { row: 7, col: 7 };
  const targetX = position.col * cell + cell / 2 - diameter / 2 + offset.x * cell;
  const targetY = position.row * cell + cell / 2 - diameter / 2 + offset.y * cell;
  const animatedPosition = useRef(new Animated.ValueXY({ x: targetX, y: targetY })).current;

  useEffect(() => {
    if (reducedMotion) {
      animatedPosition.setValue({ x: targetX, y: targetY });
      return;
    }
    const animation = Animated.timing(animatedPosition, {
      toValue: { x: targetX, y: targetY },
      duration: 150,
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [animatedPosition, reducedMotion, targetX, targetY]);

  return (
    <Animated.View
      pointerEvents={legal ? 'box-none' : 'none'}
      style={[
        styles.tokenPosition,
        {
          zIndex: legal ? 6 : 3,
          elevation: legal ? 8 : 2,
          width: hitSize,
          height: hitSize,
          marginLeft: -hitInset,
          marginTop: -hitInset,
          transform: [{ translateX: animatedPosition.x }, { translateY: animatedPosition.y }],
        },
      ]}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${color} token ${tokenIndex + 1}, ${steps === -1 ? 'in yard' : steps === 56 ? 'home' : `step ${steps + 1}`}${legal ? ', legal move' : ''}`}
        accessibilityState={{ disabled: !legal }}
        disabled={!legal}
        onPress={onPress}
        style={[styles.tokenHitTarget, { width: hitSize, height: hitSize }]}
      >
        <View
          style={[
            styles.token,
            {
              width: diameter,
              height: diameter,
              borderRadius: diameter / 2,
              backgroundColor: PLAYER_COLORS[color],
              borderColor: legal ? '#FFF4C6' : '#FFFFFF',
              borderWidth: legal ? 3 : 1.5,
            },
          ]}
        >
          <View style={styles.tokenShine} />
          {legal ? (
            <View style={styles.tokenNumberBadge}>
              <Text style={styles.tokenNumberText}>{tokenIndex + 1}</Text>
            </View>
          ) : (
            <Text style={styles.tokenSymbol}>{PLAYER_SYMBOLS[color]}</Text>
          )}
        </View>
      </Pressable>
    </Animated.View>
  );
}

export function LudoBoard({
  game,
  currentUserId,
  spectator,
  reducedMotion,
  lastDiceRoll = null,
  rollPending = false,
  onTokenPress,
}: Props) {
  const { width } = useWindowDimensions();
  const [stageSize, setStageSize] = useState<{ width: number; height: number } | null>(null);
  const availableWidth = stageSize ? stageSize.width - 12 : width - 32;
  const availableHeight = stageSize ? stageSize.height - 32 : width - 32;
  const size = Math.min(460, Math.max(240, Math.min(availableWidth, availableHeight)));
  const cell = size / 15;
  const inset = Math.max(1, cell * 0.045);
  const canMove = !spectator && game.currentPlayerId === currentUserId && game.viewerPlayerId === currentUserId;
  const boardLabel = `Ludo board. Current turn: ${game.currentPlayerId === currentUserId ? 'you' : (game.players.find((p) => p.id === game.currentPlayerId)?.color ?? 'opponent')}. ${game.phase === 'awaiting_move' && canMove ? 'Choose a highlighted token.' : 'Token positions are shown.'}`;

  const centralDie = getCentralDieDisplay({
    diceValue: game.diceValue,
    currentPlayerId: game.currentPlayerId,
    lastDiceRoll,
  });
  const dieSpin = useRef(new Animated.Value(0)).current;
  const dieScale = useRef(new Animated.Value(1)).current;
  const lastAnimatedSeq = useRef(0);
  useEffect(() => {
    if (centralDie.sequence <= 0 || centralDie.sequence === lastAnimatedSeq.current) return;
    lastAnimatedSeq.current = centralDie.sequence;
    if (reducedMotion) {
      dieSpin.setValue(0);
      dieScale.setValue(1);
      return;
    }
    dieSpin.setValue(0);
    dieScale.setValue(0.82);
    const anim = Animated.parallel([
      Animated.timing(dieSpin, { toValue: 1, duration: 520, useNativeDriver: true }),
      Animated.sequence([
        Animated.timing(dieScale, { toValue: 1.24, duration: 220, useNativeDriver: true }),
        Animated.timing(dieScale, { toValue: 1, duration: 300, useNativeDriver: true }),
      ]),
    ]);
    anim.start();
    return () => anim.stop();
  }, [centralDie.sequence, dieScale, dieSpin, reducedMotion]);

  const dieSize = Math.max(32, Math.round(cell * 1.95));
  const rollerColor = game.players.find((p) => p.id === centralDie.playerId)?.color ?? 'yellow';
  const dieRotate = dieSpin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '720deg'] });

  return (
    <View
      style={styles.boardFrame}
      onLayout={(event) => {
        const nextW = Math.round(event.nativeEvent.layout.width);
        const nextH = Math.round(event.nativeEvent.layout.height);
        if (nextW > 0 && nextH > 0) {
          setStageSize((current) =>
            current && current.width === nextW && current.height === nextH ? current : { width: nextW, height: nextH },
          );
        }
      }}
      accessible
      accessibilityLabel={boardLabel}
    >
      <View style={{ width: size, height: size }}>
        <Canvas style={{ width: size, height: size }}>
          <RoundedRect x={0} y={0} width={size} height={size} r={cell * 0.38} color="#0B1220" />
          {BASES.map((base) => (
            <RoundedRect
              key={base.color}
              x={base.col * cell + inset}
              y={base.row * cell + inset}
              width={cell * 6 - inset * 2}
              height={cell * 6 - inset * 2}
              r={cell * 0.55}
              color={YARD_FILLS[base.color]}
            />
          ))}
          {LUDO_TRACK_COORDINATES.map((position, index) => {
            const startColor = LUDO_PLAYER_COLORS.find((color) => LUDO_START_INDICES[color] === index);
            const fill = startColor ? YARD_FILLS[startColor] : isSafeTrackIndex(index) ? '#6B5426' : '#27344E';
            return (
              <RoundedRect
                key={`track-${index}`}
                x={position.col * cell + inset}
                y={position.row * cell + inset}
                width={cell - inset * 2}
                height={cell - inset * 2}
                r={cell * 0.12}
                color={fill}
              />
            );
          })}
          {LUDO_PLAYER_COLORS.flatMap((color) =>
            LUDO_HOME_LANES[color].map((position, index) => (
              <RoundedRect
                key={`lane-${color}-${index}`}
                x={position.col * cell + inset}
                y={position.row * cell + inset}
                width={cell - inset * 2}
                height={cell - inset * 2}
                r={cell * 0.12}
                color={LANE_FILLS[color]}
              />
            )),
          )}
          <Rect x={6 * cell} y={6 * cell} width={1.5 * cell} height={1.5 * cell} color={LANE_FILLS.red} />
          <Rect x={7.5 * cell} y={6 * cell} width={1.5 * cell} height={1.5 * cell} color={LANE_FILLS.green} />
          <Rect x={7.5 * cell} y={7.5 * cell} width={1.5 * cell} height={1.5 * cell} color={LANE_FILLS.yellow} />
          <Rect x={6 * cell} y={7.5 * cell} width={1.5 * cell} height={1.5 * cell} color={LANE_FILLS.blue} />
          <Circle cx={7.5 * cell} cy={7.5 * cell} r={cell * 0.48} color="#D6B35D" />
          <Circle cx={7.5 * cell} cy={7.5 * cell} r={cell * 0.2} color="#FFF8E6" />
        </Canvas>
        {LUDO_PLAYER_COLORS.flatMap((color) =>
          LUDO_YARD_POSITIONS[color].map((position, tokenIndex) => {
            const player = game.players.find((candidate) => candidate.color === color);
            const occupied = player?.tokens[tokenIndex] !== -1;
            return occupied ? null : (
              <Text
                key={`yard-symbol-${color}-${tokenIndex}`}
                pointerEvents="none"
                style={[
                  styles.yardSymbol,
                  {
                    left: position.col * cell,
                    top: position.row * cell,
                    width: cell,
                    height: cell,
                    color: PLAYER_COLORS[color],
                  },
                ]}
              >
                {PLAYER_SYMBOLS[color]}
              </Text>
            );
          }),
        )}
        <Animated.View
          pointerEvents="none"
          style={[
            styles.centralDie,
            {
              width: dieSize,
              height: dieSize,
              left: 7.5 * cell - dieSize / 2,
              top: 7.5 * cell - dieSize / 2,
              borderRadius: Math.round(dieSize * 0.24),
              borderColor: centralDie.value !== null ? PLAYER_COLORS[rollerColor] : '#D6B35D',
              transform: [{ scale: dieScale }, { rotate: dieRotate }],
            },
          ]}
        >
          <Text style={[styles.centralDieText, { fontSize: Math.max(16, Math.round(dieSize * 0.52)) }]}>
            {rollPending ? '…' : (centralDie.value ?? '⚄')}
          </Text>
        </Animated.View>
        {game.players.map((player) =>
          player.tokens.map((steps, tokenIndex) => {
            const legal =
              canMove &&
              player.id === currentUserId &&
              game.phase === 'awaiting_move' &&
              game.legalTokenIndices.includes(tokenIndex);
            return (
              <TokenMarker
                key={`${player.id}-${tokenIndex}`}
                color={player.color}
                steps={steps}
                tokenIndex={tokenIndex}
                legal={legal}
                reducedMotion={reducedMotion}
                cell={cell}
                onPress={legal ? () => onTokenPress(tokenIndex) : undefined}
              />
            );
          }),
        )}
      </View>
      <View style={styles.legend}>
        {game.players.map((player) => (
          <View key={player.id} style={styles.legendItem}>
            <View style={[styles.legendDot, { backgroundColor: PLAYER_COLORS[player.color] }]} />
            <Text style={styles.legendLabel}>{player.color}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  boardFrame: { flex: 1, width: '100%', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 4 },
  centralDie: {
    position: 'absolute',
    zIndex: 4,
    backgroundColor: '#10182C',
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.45,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 6,
  },
  centralDieText: { color: '#F8E5B0', fontWeight: '900' },
  tokenPosition: { position: 'absolute', left: 0, top: 0, zIndex: 3 },
  tokenHitTarget: { alignItems: 'center', justifyContent: 'center', backgroundColor: 'transparent' },
  token: {
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.24,
    shadowRadius: 2,
    shadowOffset: { width: 0, height: 1 },
    elevation: 2,
  },
  tokenSymbol: { position: 'absolute', color: '#07101b', fontSize: 14, fontWeight: '900' },
  tokenNumberBadge: {
    position: 'absolute',
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: '#0D1426',
    borderWidth: 1.5,
    borderColor: '#F2C14E',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 2,
  },
  tokenNumberText: { color: '#FFF6D6', fontSize: 10, fontWeight: '900', lineHeight: 12 },
  yardSymbol: {
    position: 'absolute',
    textAlign: 'center',
    textAlignVertical: 'center',
    fontSize: 16,
    fontWeight: '900',
    opacity: 0.82,
  },
  tokenShine: {
    width: '35%',
    height: '35%',
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.36)',
    alignSelf: 'flex-start',
    marginLeft: '17%',
    marginTop: '13%',
  },
  legend: { width: '100%', flexDirection: 'row', justifyContent: 'center', flexWrap: 'wrap', gap: 12 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  legendDot: { width: 8, height: 8, borderRadius: 4 },
  legendLabel: { fontSize: 11, color: '#9AA3C7', textTransform: 'capitalize', fontWeight: '700' },
});
