import { useEffect, useMemo, useRef, useState } from 'react';
import { PanResponder, Pressable, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import { Canvas, Circle, Line, Path, Skia } from '@shopify/react-native-skia';
import { DARTS_RADII, DARTS_WEDGE_ORDER, type DartsThrowRecord } from '@friendly-clash/game-core';

type Props = {
  canThrow: boolean;
  dartsLeftInTurn: number;
  currentTurnThrows: readonly DartsThrowRecord[];
  lastThrow: DartsThrowRecord | null;
  onThrowDart: (aimX: number, aimY: number, accuracy: number) => void;
};

function clampCoord(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(-1.05, Math.min(1.05, value));
}

function createAnnularWedgePath(
  cx: number,
  cy: number,
  innerRadius: number,
  outerRadius: number,
  startDeg: number,
  endDeg: number,
) {
  const path = Skia.Path.Make();
  const startRad = (startDeg * Math.PI) / 180;
  const endRad = (endDeg * Math.PI) / 180;
  const x1 = cx + outerRadius * Math.cos(startRad);
  const y1 = cy + outerRadius * Math.sin(startRad);
  const x2 = cx + outerRadius * Math.cos(endRad);
  const y2 = cy + outerRadius * Math.sin(endRad);
  const x3 = cx + innerRadius * Math.cos(endRad);
  const y3 = cy + innerRadius * Math.sin(endRad);
  const x4 = cx + innerRadius * Math.cos(startRad);
  const y4 = cy + innerRadius * Math.sin(startRad);

  path.moveTo(x1, y1);
  path.lineTo(x2, y2);
  path.lineTo(x3, y3);
  path.lineTo(x4, y4);
  path.close();
  return path;
}

export function DartboardCanvas({ canThrow, dartsLeftInTurn, currentTurnThrows, lastThrow, onThrowDart }: Props) {
  const [boardSize, setBoardSize] = useState(300);
  const [aim, setAim] = useState({ x: 0, y: -0.6 });
  const [meterPos, setMeterPos] = useState(0.5);

  const boardSizeRef = useRef(boardSize);
  boardSizeRef.current = boardSize;
  const canThrowRef = useRef(canThrow);
  canThrowRef.current = canThrow;

  // Smooth oscillating precision meter when it is the player's turn
  useEffect(() => {
    if (!canThrow) return;
    let frameId = 0;
    const started = Date.now();
    const tick = () => {
      const elapsed = (Date.now() - started) / 1000;
      // Sine wave 0..1 with ~1.7s cycle
      const pos = 0.5 + 0.5 * Math.sin(elapsed * 3.6);
      setMeterPos(pos);
      frameId = requestAnimationFrame(tick);
    };
    frameId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frameId);
  }, [canThrow]);

  const handleLayout = (event: LayoutChangeEvent) => {
    const { width } = event.nativeEvent.layout;
    if (width > 0) {
      setBoardSize(Math.min(Math.round(width), 336));
    }
  };

  const center = boardSize / 2;
  const boardRadius = boardSize * 0.41;

  const panResponder = useMemo(() => {
    const updateAimFromTouch = (locationX: number, locationY: number) => {
      const size = boardSizeRef.current;
      const c = size / 2;
      const r = size * 0.41;
      if (r <= 0) return;
      const nx = clampCoord((locationX - c) / r);
      const ny = clampCoord((locationY - c) / r);
      setAim({ x: nx, y: ny });
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => canThrowRef.current,
      onMoveShouldSetPanResponder: () => canThrowRef.current,
      onPanResponderGrant: (evt) => {
        if (!canThrowRef.current) return;
        updateAimFromTouch(evt.nativeEvent.locationX, evt.nativeEvent.locationY);
      },
      onPanResponderMove: (evt) => {
        if (!canThrowRef.current) return;
        updateAimFromTouch(evt.nativeEvent.locationX, evt.nativeEvent.locationY);
      },
    });
  }, []);

  // Precompute all 20 wedges (4 rings per wedge)
  const wedgePaths = useMemo(() => {
    const items: Array<{ path: ReturnType<typeof Skia.Path.Make>; color: string; key: string }> = [];
    for (let i = 0; i < DARTS_WEDGE_ORDER.length; i += 1) {
      const startDeg = -99 + i * 18;
      const endDeg = startDeg + 18;
      const isEven = i % 2 === 0;
      const singleColor = isEven ? '#111827' : '#F8F2E4';
      const ringColor = isEven ? '#DC2626' : '#15803D';

      items.push({
        key: `si-${i}`,
        color: singleColor,
        path: createAnnularWedgePath(
          center,
          center,
          boardRadius * DARTS_RADII.outerBull,
          boardRadius * DARTS_RADII.singleInner,
          startDeg,
          endDeg,
        ),
      });
      items.push({
        key: `tr-${i}`,
        color: ringColor,
        path: createAnnularWedgePath(
          center,
          center,
          boardRadius * DARTS_RADII.singleInner,
          boardRadius * DARTS_RADII.triple,
          startDeg,
          endDeg,
        ),
      });
      items.push({
        key: `so-${i}`,
        color: singleColor,
        path: createAnnularWedgePath(
          center,
          center,
          boardRadius * DARTS_RADII.triple,
          boardRadius * DARTS_RADII.singleOuter,
          startDeg,
          endDeg,
        ),
      });
      items.push({
        key: `db-${i}`,
        color: ringColor,
        path: createAnnularWedgePath(
          center,
          center,
          boardRadius * DARTS_RADII.singleOuter,
          boardRadius * DARTS_RADII.double,
          startDeg,
          endDeg,
        ),
      });
    }
    return items;
  }, [center, boardRadius]);

  const displayedThrows = currentTurnThrows.length > 0 ? currentTurnThrows : lastThrow ? [lastThrow] : [];
  const accuracy = Math.max(0.05, Math.min(1, 1 - Math.abs(meterPos - 0.5) * 2));
  const reticleX = center + aim.x * boardRadius;
  const reticleY = center + aim.y * boardRadius;

  return (
    <View style={styles.container} onLayout={handleLayout}>
      <View style={[styles.boardWrapper, { width: boardSize, height: boardSize }]} {...panResponder.panHandlers}>
        <Canvas style={{ width: boardSize, height: boardSize }}>
          {/* Outer surround */}
          <Circle cx={center} cy={center} r={boardSize * 0.49} color="#0F172A" />
          <Circle cx={center} cy={center} r={boardRadius + 3} color="#D4AF37" />

          {/* 20 wedges across single/triple/double rings */}
          {wedgePaths.map((item) => (
            <Path key={item.key} path={item.path} color={item.color} />
          ))}

          {/* Outer bull & bullseye */}
          <Circle cx={center} cy={center} r={boardRadius * DARTS_RADII.outerBull} color="#15803D" />
          <Circle cx={center} cy={center} r={boardRadius * DARTS_RADII.bullseye} color="#DC2626" />

          {/* Landed darts */}
          {displayedThrows.map((t) => {
            const dx = center + t.landX * boardRadius;
            const dy = center + t.landY * boardRadius;
            return <Circle key={t.id} cx={dx} cy={dy} r={6} color={t.busted ? '#F87171' : '#38BDF8'} />;
          })}

          {/* Aiming reticle */}
          {canThrow ? (
            <>
              <Circle cx={reticleX} cy={reticleY} r={12} style="stroke" strokeWidth={2} color="#FACC15" />
              <Line
                p1={{ x: reticleX - 16, y: reticleY }}
                p2={{ x: reticleX + 16, y: reticleY }}
                color="#FACC15"
                strokeWidth={1.5}
              />
              <Line
                p1={{ x: reticleX, y: reticleY - 16 }}
                p2={{ x: reticleX, y: reticleY + 16 }}
                color="#FACC15"
                strokeWidth={1.5}
              />
            </>
          ) : null}
        </Canvas>

        {/* Wedge numbers around outer surround */}
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          {DARTS_WEDGE_ORDER.map((num, idx) => {
            const angleRad = ((-90 + idx * 18) * Math.PI) / 180;
            const labelRadius = boardRadius + boardSize * 0.055;
            const lx = center + labelRadius * Math.cos(angleRad) - 11;
            const ly = center + labelRadius * Math.sin(angleRad) - 8;
            return (
              <Text key={num} style={[styles.wedgeNumber, { left: lx, top: ly }]}>
                {num}
              </Text>
            );
          })}
        </View>
      </View>

      {/* Aiming & Throw control deck */}
      <View style={styles.controlsCard}>
        <View style={styles.meterHeader}>
          <Text style={styles.meterLabel}>
            {canThrow ? 'Drag board to aim · Release at gold center' : 'Waiting for opponent throw…'}
          </Text>
          {canThrow ? <Text style={styles.accuracyValue}>{Math.round(accuracy * 100)}% precision</Text> : null}
        </View>
        <View style={styles.meterTrack}>
          <View style={styles.meterSweetSpot} />
          <View
            style={[
              styles.meterNeedle,
              {
                left: `${Math.round(meterPos * 94)}%` as `${number}%`,
                backgroundColor: accuracy >= 0.8 ? '#22C55E' : accuracy >= 0.5 ? '#FACC15' : '#F87171',
              },
            ]}
          />
        </View>
        <Pressable
          disabled={!canThrow}
          onPress={() => onThrowDart(aim.x, aim.y, accuracy)}
          style={[styles.throwButton, !canThrow && styles.throwButtonDisabled]}
        >
          <Text style={styles.throwButtonText}>
            {canThrow ? `Throw Dart (${dartsLeftInTurn} left)` : 'Opponent Throwing'}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { width: '100%', alignItems: 'center' },
  boardWrapper: { position: 'relative', alignItems: 'center', justifyContent: 'center' },
  wedgeNumber: {
    position: 'absolute',
    width: 22,
    textAlign: 'center',
    color: '#F8FAFC',
    fontSize: 10,
    fontWeight: '800',
  },
  controlsCard: {
    width: '100%',
    backgroundColor: '#101B33',
    borderRadius: 14,
    padding: 10,
    marginTop: 8,
    borderWidth: 1,
    borderColor: 'rgba(148,163,184,0.2)',
  },
  meterHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 },
  meterLabel: { color: '#CBD5E1', fontSize: 11, fontWeight: '600', flex: 1 },
  accuracyValue: { color: '#FACC15', fontSize: 11, fontWeight: '800', marginLeft: 8 },
  meterTrack: {
    height: 14,
    borderRadius: 999,
    backgroundColor: '#091124',
    position: 'relative',
    overflow: 'hidden',
    marginBottom: 10,
    borderWidth: 1,
    borderColor: 'rgba(148,163,184,0.25)',
  },
  meterSweetSpot: {
    position: 'absolute',
    left: '40%',
    width: '20%',
    top: 0,
    bottom: 0,
    backgroundColor: 'rgba(250,204,21,0.3)',
  },
  meterNeedle: {
    position: 'absolute',
    top: 1,
    bottom: 1,
    width: '6%',
    borderRadius: 999,
  },
  throwButton: {
    backgroundColor: '#D97706',
    borderRadius: 12,
    paddingVertical: 11,
    alignItems: 'center',
  },
  throwButtonDisabled: { backgroundColor: '#1E293B', opacity: 0.6 },
  throwButtonText: { color: '#FFFFFF', fontSize: 14, fontWeight: '900' },
});
