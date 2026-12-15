import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PanResponder, StyleSheet, View } from 'react-native';
import {
  CARROM_BASELINE_HALF_SPAN,
  CARROM_BASELINE_OFFSET,
  CARROM_COIN_RADIUS,
  CARROM_POCKET_RADIUS,
  CARROM_POCKETS,
  CARROM_STRIKER_RADIUS,
  type CarromPiece,
} from '@friendly-clash/game-core';
import { boardToViewCoords, computeSlingshotAim, viewToBoardAngle, type CarromSlingshotAim } from './carromBoardMode';
import type { CarromDisplayStriker } from './CarromScene3D';

type Props = {
  pieces: readonly CarromPiece[];
  striker: CarromDisplayStriker;
  rotationRad: number;
  canShoot: boolean;
  strikerValid: boolean;
  isAnimating: boolean;
  onAimChange?: (aim: CarromSlingshotAim | null) => void;
  onShoot: (boardAngle: number, power: number) => void;
};

const FRAME_RATIO = 0.068;

export function CarromBoard25D({
  pieces,
  striker,
  rotationRad,
  canShoot,
  strikerValid,
  isAnimating,
  onAimChange,
  onShoot,
}: Props) {
  const [boardSize, setBoardSize] = useState(320);
  const [aim, setAim] = useState<CarromSlingshotAim | null>(null);
  const [pullPoint, setPullPoint] = useState<{ x: number; y: number } | null>(null);

  const stateRef = useRef({ striker, rotationRad, canShoot, strikerValid, isAnimating, boardSize });
  useEffect(() => {
    stateRef.current = { striker, rotationRad, canShoot, strikerValid, isAnimating, boardSize };
  }, [striker, rotationRad, canShoot, strikerValid, isAnimating, boardSize]);

  const aimRef = useRef<CarromSlingshotAim | null>(null);
  const dragOriginRef = useRef<{ x: number; y: number; mode: 'striker' | 'relative' } | null>(null);
  const onAimChangeRef = useRef(onAimChange);
  const onShootRef = useRef(onShoot);
  useEffect(() => {
    onAimChangeRef.current = onAimChange;
  }, [onAimChange]);
  useEffect(() => {
    onShootRef.current = onShoot;
  }, [onShoot]);

  const innerPad = boardSize * FRAME_RATIO;
  const playSize = Math.max(100, boardSize - innerPad * 2);

  const toPx = useCallback(
    (vx: number, vy: number) => ({
      left: innerPad + ((vx + 1) / 2) * playSize,
      top: innerPad + ((vy + 1) / 2) * playSize,
    }),
    [innerPad, playSize],
  );

  const screenToView = useCallback((locationX: number, locationY: number) => {
    const size = stateRef.current.boardSize;
    const pad = size * FRAME_RATIO;
    const inner = Math.max(100, size - pad * 2);
    return {
      x: ((locationX - pad) / inner) * 2 - 1,
      y: ((locationY - pad) / inner) * 2 - 1,
    };
  }, []);

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => {
        const s = stateRef.current;
        return s.canShoot && s.strikerValid && !s.isAnimating;
      },
      onMoveShouldSetPanResponder: () => {
        const s = stateRef.current;
        return s.canShoot && s.strikerValid && !s.isAnimating;
      },
      onPanResponderGrant: (evt) => {
        const s = stateRef.current;
        if (!s.canShoot || !s.strikerValid || s.isAnimating) return;
        const touch = screenToView(evt.nativeEvent.locationX, evt.nativeEvent.locationY);
        const sv = boardToViewCoords(s.striker.x, s.striker.y, s.rotationRad);
        const nearStriker = Math.hypot(touch.x - sv.x, touch.y - sv.y) <= 0.3;
        dragOriginRef.current = {
          x: nearStriker ? sv.x : touch.x,
          y: nearStriker ? sv.y : touch.y,
          mode: nearStriker ? 'striker' : 'relative',
        };
        aimRef.current = null;
        setAim(null);
        setPullPoint(sv);
        onAimChangeRef.current?.(null);
      },
      onPanResponderMove: (evt) => {
        const s = stateRef.current;
        const origin = dragOriginRef.current;
        if (!origin || !s.canShoot || !s.strikerValid || s.isAnimating) return;
        const touch = screenToView(evt.nativeEvent.locationX, evt.nativeEvent.locationY);
        const sv = boardToViewCoords(s.striker.x, s.striker.y, s.rotationRad);
        const pullViewX = origin.mode === 'striker' ? touch.x : sv.x + (touch.x - origin.x);
        const pullViewY = origin.mode === 'striker' ? touch.y : sv.y + (touch.y - origin.y);
        setPullPoint({ x: pullViewX, y: pullViewY });
        const nextAim = computeSlingshotAim({
          strikerViewX: sv.x,
          strikerViewY: sv.y,
          pullViewX,
          pullViewY,
        });
        aimRef.current = nextAim;
        setAim(nextAim);
        onAimChangeRef.current?.(nextAim);
      },
      onPanResponderRelease: () => {
        const s = stateRef.current;
        const finalAim = aimRef.current;
        dragOriginRef.current = null;
        aimRef.current = null;
        setAim(null);
        setPullPoint(null);
        onAimChangeRef.current?.(null);
        if (finalAim?.armed && s.canShoot && s.strikerValid && !s.isAnimating) {
          const boardAngle = viewToBoardAngle(finalAim.viewAngle, s.rotationRad);
          onShootRef.current(boardAngle, finalAim.power);
        }
      },
      onPanResponderTerminate: () => {
        dragOriginRef.current = null;
        aimRef.current = null;
        setAim(null);
        setPullPoint(null);
        onAimChangeRef.current?.(null);
      },
    }),
  ).current;

  const coinDiameter = CARROM_COIN_RADIUS * playSize;
  const strikerDiameter = CARROM_STRIKER_RADIUS * playSize;
  const pocketDiameter = CARROM_POCKET_RADIUS * playSize * 1.06;

  const strikerView = useMemo(
    () => boardToViewCoords(striker.x, striker.y, rotationRad),
    [striker.x, striker.y, rotationRad],
  );
  const strikerPx = toPx(strikerView.x, strikerView.y);

  // Sample guide dots along the trajectory
  const guideDots = useMemo(() => {
    if (!aim?.armed || !canShoot || isAnimating) return [];
    const pts = aim.guidePoints;
    if (pts.length < 2) return [];
    const segLens: number[] = [];
    let totalLen = 0;
    for (let i = 0; i < pts.length - 1; i += 1) {
      const len = Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y);
      segLens.push(len);
      totalLen += len;
    }
    const dots: { left: number; top: number; size: number; opacity: number }[] = [];
    const count = 18;
    for (let i = 0; i < count; i += 1) {
      const target = ((i + 1) / (count + 1)) * totalLen;
      let accum = 0;
      for (let s = 0; s < segLens.length; s += 1) {
        const len = segLens[s];
        if (target <= accum + len && len > 1e-5) {
          const t = (target - accum) / len;
          const x = pts[s].x + (pts[s + 1].x - pts[s].x) * t;
          const y = pts[s].y + (pts[s + 1].y - pts[s].y) * t;
          const p = toPx(x, y);
          dots.push({
            left: p.left,
            top: p.top,
            size: Math.max(3.5, 6.5 - i * 0.16),
            opacity: Math.max(0.3, 0.95 - i * 0.035),
          });
          break;
        }
        accum += len;
      }
    }
    return dots;
  }, [aim, canShoot, isAnimating, toPx]);

  const powerRingColor = !aim?.armed
    ? '#F2C14E'
    : aim.power > 0.78
      ? '#EF4444'
      : aim.power > 0.45
        ? '#F59E0B'
        : '#F2C14E';
  const powerRingSize = aim?.armed ? strikerDiameter + (0.04 + aim.power * 0.24) * playSize : 0;

  const baseSpanPx = CARROM_BASELINE_HALF_SPAN * playSize;
  const baseBandPx = 0.044 * playSize;

  return (
    <View
      style={styles.outerFrame}
      onLayout={(evt) => {
        const w = Math.round(evt.nativeEvent.layout.width);
        if (w > 0 && Math.abs(w - boardSize) > 1) setBoardSize(w);
      }}
      {...panResponder.panHandlers}
    >
      {/* Brushed gold corner brackets */}
      <View style={[styles.cornerGold, styles.cornerTL]} />
      <View style={[styles.cornerGold, styles.cornerTR]} />
      <View style={[styles.cornerGold, styles.cornerBL]} />
      <View style={[styles.cornerGold, styles.cornerBR]} />

      {/* Warm satin birch/maple surface */}
      <View
        style={[
          styles.surface,
          {
            left: innerPad,
            top: innerPad,
            width: playSize,
            height: playSize,
          },
        ]}
      >
        {/* Center ornate rose */}
        <View
          style={[
            styles.centerOuterRing,
            {
              width: playSize * 0.22,
              height: playSize * 0.22,
              borderRadius: playSize * 0.11,
              left: playSize / 2 - playSize * 0.11,
              top: playSize / 2 - playSize * 0.11,
            },
          ]}
        />
        <View
          style={[
            styles.centerGoldRing,
            {
              width: playSize * 0.19,
              height: playSize * 0.19,
              borderRadius: playSize * 0.095,
              left: playSize / 2 - playSize * 0.095,
              top: playSize / 2 - playSize * 0.095,
            },
          ]}
        />
        <View
          style={[
            styles.centerQueenSpot,
            {
              width: coinDiameter * 1.15,
              height: coinDiameter * 1.15,
              borderRadius: (coinDiameter * 1.15) / 2,
              left: playSize / 2 - (coinDiameter * 1.15) / 2,
              top: playSize / 2 - (coinDiameter * 1.15) / 2,
            },
          ]}
        />

        {/* Four baselines (North, South, West, East) */}
        {([-1, 1] as const).map((sy) => {
          const yCenter = ((sy * CARROM_BASELINE_OFFSET + 1) / 2) * playSize;
          return (
            <View
              key={`h-base-${sy}`}
              style={[
                styles.baselineHorizontal,
                {
                  width: baseSpanPx,
                  height: baseBandPx,
                  left: playSize / 2 - baseSpanPx / 2,
                  top: yCenter - baseBandPx / 2,
                  borderRadius: baseBandPx / 2,
                },
              ]}
            >
              <View
                style={[
                  styles.baselineEndCircle,
                  { width: baseBandPx, height: baseBandPx, borderRadius: baseBandPx / 2, left: -baseBandPx / 2 },
                ]}
              />
              <View
                style={[
                  styles.baselineEndCircle,
                  { width: baseBandPx, height: baseBandPx, borderRadius: baseBandPx / 2, right: -baseBandPx / 2 },
                ]}
              />
            </View>
          );
        })}
        {([-1, 1] as const).map((sx) => {
          const xCenter = ((sx * CARROM_BASELINE_OFFSET + 1) / 2) * playSize;
          return (
            <View
              key={`v-base-${sx}`}
              style={[
                styles.baselineVertical,
                {
                  width: baseBandPx,
                  height: baseSpanPx,
                  left: xCenter - baseBandPx / 2,
                  top: playSize / 2 - baseSpanPx / 2,
                  borderRadius: baseBandPx / 2,
                },
              ]}
            >
              <View
                style={[
                  styles.baselineEndCircle,
                  { width: baseBandPx, height: baseBandPx, borderRadius: baseBandPx / 2, top: -baseBandPx / 2 },
                ]}
              />
              <View
                style={[
                  styles.baselineEndCircle,
                  { width: baseBandPx, height: baseBandPx, borderRadius: baseBandPx / 2, bottom: -baseBandPx / 2 },
                ]}
              />
            </View>
          );
        })}

        {/* Four corner pockets */}
        {CARROM_POCKETS.map((pocket, idx) => {
          const left = ((pocket.x + 1) / 2) * playSize - pocketDiameter / 2;
          const top = ((pocket.y + 1) / 2) * playSize - pocketDiameter / 2;
          return (
            <View
              key={`pocket-${idx}`}
              style={[
                styles.pocket,
                {
                  width: pocketDiameter,
                  height: pocketDiameter,
                  borderRadius: pocketDiameter / 2,
                  left,
                  top,
                },
              ]}
            />
          );
        })}
      </View>

      {/* Aiming power ring & dotted trajectory */}
      {aim?.armed && canShoot && !isAnimating ? (
        <>
          <View
            pointerEvents="none"
            style={[
              styles.powerRing,
              {
                width: powerRingSize,
                height: powerRingSize,
                borderRadius: powerRingSize / 2,
                left: strikerPx.left - powerRingSize / 2,
                top: strikerPx.top - powerRingSize / 2,
                borderColor: powerRingColor,
              },
            ]}
          />
          {guideDots.map((dot, idx) => (
            <View
              key={`dot-${idx}`}
              pointerEvents="none"
              style={[
                styles.guideDot,
                {
                  width: dot.size,
                  height: dot.size,
                  borderRadius: dot.size / 2,
                  left: dot.left - dot.size / 2,
                  top: dot.top - dot.size / 2,
                  opacity: dot.opacity,
                },
              ]}
            />
          ))}
          {pullPoint ? (
            <View
              pointerEvents="none"
              style={[
                styles.pullThumb,
                {
                  left: toPx(pullPoint.x, pullPoint.y).left - 7,
                  top: toPx(pullPoint.x, pullPoint.y).top - 7,
                  borderColor: powerRingColor,
                },
              ]}
            />
          ) : null}
        </>
      ) : null}

      {/* Coins with 2.5D drop shadow & concentric carved ring */}
      {pieces.map((piece) => {
        const vp = boardToViewCoords(piece.x, piece.y, rotationRad);
        const pos = toPx(vp.x, vp.y);
        const coinStyle =
          piece.type === 'white' ? styles.coinWhite : piece.type === 'black' ? styles.coinBlack : styles.coinQueen;
        const innerRingStyle =
          piece.type === 'white'
            ? styles.coinRingWhite
            : piece.type === 'black'
              ? styles.coinRingBlack
              : styles.coinRingQueen;

        return (
          <View
            key={piece.id}
            pointerEvents="none"
            style={[
              styles.coinBase,
              coinStyle,
              {
                width: coinDiameter,
                height: coinDiameter,
                borderRadius: coinDiameter / 2,
                left: pos.left - coinDiameter / 2,
                top: pos.top - coinDiameter / 2,
              },
            ]}
          >
            <View
              style={[
                styles.coinInnerRing,
                innerRingStyle,
                {
                  width: coinDiameter * 0.6,
                  height: coinDiameter * 0.6,
                  borderRadius: coinDiameter * 0.3,
                },
              ]}
            />
          </View>
        );
      })}

      {/* Striker */}
      {striker.visible && !striker.pocketed ? (
        <>
          {canShoot && !isAnimating ? (
            <View
              pointerEvents="none"
              style={[
                styles.strikerHalo,
                {
                  width: strikerDiameter * 1.38,
                  height: strikerDiameter * 1.38,
                  borderRadius: strikerDiameter * 0.69,
                  left: strikerPx.left - strikerDiameter * 0.69,
                  top: strikerPx.top - strikerDiameter * 0.69,
                  borderColor: strikerValid ? '#F2C14E' : '#EF4444',
                },
              ]}
            />
          ) : null}
          <View
            pointerEvents="none"
            style={[
              styles.striker,
              {
                width: strikerDiameter,
                height: strikerDiameter,
                borderRadius: strikerDiameter / 2,
                left: strikerPx.left - strikerDiameter / 2,
                top: strikerPx.top - strikerDiameter / 2,
              },
            ]}
          >
            <View
              style={[
                styles.strikerGoldRing,
                {
                  width: strikerDiameter * 0.66,
                  height: strikerDiameter * 0.66,
                  borderRadius: strikerDiameter * 0.33,
                },
              ]}
            >
              <View
                style={[
                  styles.strikerCenterDot,
                  {
                    width: strikerDiameter * 0.24,
                    height: strikerDiameter * 0.24,
                    borderRadius: strikerDiameter * 0.12,
                  },
                ]}
              />
            </View>
          </View>
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  outerFrame: {
    width: '100%',
    aspectRatio: 1,
    borderRadius: 20,
    backgroundColor: '#361E14',
    borderWidth: 2,
    borderColor: '#5B3422',
    overflow: 'hidden',
    position: 'relative',
    shadowColor: '#000',
    shadowOpacity: 0.45,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
  cornerGold: {
    position: 'absolute',
    width: 24,
    height: 24,
    backgroundColor: '#C9A23F',
    opacity: 0.85,
  },
  cornerTL: { top: 0, left: 0, borderBottomRightRadius: 10 },
  cornerTR: { top: 0, right: 0, borderBottomLeftRadius: 10 },
  cornerBL: { bottom: 0, left: 0, borderTopRightRadius: 10 },
  cornerBR: { bottom: 0, right: 0, borderTopLeftRadius: 10 },
  surface: {
    position: 'absolute',
    backgroundColor: '#E8CFA6',
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: '#7A5434',
    overflow: 'hidden',
  },
  centerOuterRing: {
    position: 'absolute',
    borderWidth: 1.5,
    borderColor: '#3B2518',
  },
  centerGoldRing: {
    position: 'absolute',
    borderWidth: 1,
    borderColor: '#B8892D',
  },
  centerQueenSpot: {
    position: 'absolute',
    backgroundColor: '#D64C55',
    borderWidth: 1.5,
    borderColor: '#8A1C26',
  },
  baselineHorizontal: {
    position: 'absolute',
    borderTopWidth: 1.25,
    borderBottomWidth: 1.25,
    borderColor: '#3B2518',
    justifyContent: 'center',
  },
  baselineVertical: {
    position: 'absolute',
    borderLeftWidth: 1.25,
    borderRightWidth: 1.25,
    borderColor: '#3B2518',
    alignItems: 'center',
  },
  baselineEndCircle: {
    position: 'absolute',
    backgroundColor: '#C93B3B',
    borderWidth: 1.2,
    borderColor: '#3B2518',
  },
  pocket: {
    position: 'absolute',
    backgroundColor: '#090D18',
    borderWidth: 2,
    borderColor: '#C9A23F',
  },
  powerRing: {
    position: 'absolute',
    borderWidth: 2.5,
    backgroundColor: 'rgba(242, 193, 78, 0.08)',
  },
  guideDot: {
    position: 'absolute',
    backgroundColor: '#F7D674',
  },
  pullThumb: {
    position: 'absolute',
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 2,
    backgroundColor: 'rgba(242, 193, 78, 0.3)',
  },
  coinBase: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.42,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 2 },
    elevation: 4,
  },
  coinWhite: {
    backgroundColor: '#F5EED8',
    borderWidth: 1,
    borderColor: '#C9B78D',
  },
  coinBlack: {
    backgroundColor: '#232734',
    borderWidth: 1,
    borderColor: '#0F121A',
  },
  coinQueen: {
    backgroundColor: '#C92A42',
    borderWidth: 1,
    borderColor: '#8B1628',
  },
  coinInnerRing: {
    borderWidth: 1.25,
  },
  coinRingWhite: {
    borderColor: '#D4B26A',
  },
  coinRingBlack: {
    borderColor: '#6A7185',
  },
  coinRingQueen: {
    borderColor: '#F2C14E',
    backgroundColor: 'rgba(242, 193, 78, 0.25)',
  },
  strikerHalo: {
    position: 'absolute',
    borderWidth: 2,
    backgroundColor: 'rgba(242, 193, 78, 0.14)',
  },
  striker: {
    position: 'absolute',
    backgroundColor: '#FFF7E6',
    borderWidth: 1.5,
    borderColor: '#D4AF37',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.5,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 3 },
    elevation: 6,
  },
  strikerGoldRing: {
    borderWidth: 1.8,
    borderColor: '#E6B84C',
    alignItems: 'center',
    justifyContent: 'center',
  },
  strikerCenterDot: {
    backgroundColor: '#C92A42',
  },
});
