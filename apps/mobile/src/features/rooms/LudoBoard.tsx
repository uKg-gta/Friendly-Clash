import { useEffect, useRef } from 'react';
import { Animated, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Canvas, Circle, Rect, RoundedRect } from '@shopify/react-native-skia';
import type { LudoPlayerColor, LudoPublicView } from '@friendly-clash/game-core';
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
      duration: 190,
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [animatedPosition, reducedMotion, targetX, targetY]);

  return (
    <Animated.View
      pointerEvents="box-none"
      style={[
        styles.tokenPosition,
        {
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
          <Text style={styles.tokenSymbol}>{PLAYER_SYMBOLS[color]}</Text>
        </View>
      </Pressable>
    </Animated.View>
  );
}

export function LudoBoard({ game, currentUserId, spectator, reducedMotion, onTokenPress }: Props) {
  const { width } = useWindowDimensions();
  const size = Math.min(420, Math.max(260, width - 56));
  const cell = size / 15;
  const inset = Math.max(1, cell * 0.045);
  const canMove = !spectator && game.currentPlayerId === currentUserId && game.viewerPlayerId === currentUserId;
  const boardLabel = `Ludo board. Current turn: ${game.currentPlayerId === currentUserId ? 'you' : (game.players.find((p) => p.id === game.currentPlayerId)?.color ?? 'opponent')}. ${game.phase === 'awaiting_move' && canMove ? 'Choose a highlighted token.' : 'Token positions are shown.'}`;

  return (
    <View style={styles.boardFrame} accessible accessibilityLabel={boardLabel}>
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
  boardFrame: { alignItems: 'center', gap: 8, paddingVertical: 4 },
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
