import { useMemo, useRef, useState } from 'react';
import { PanResponder, Pressable, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import { Canvas, Path, Rect, Skia } from '@shopify/react-native-skia';
import {
  SCRIBBLE_MAX_POINTS_PER_STROKE,
  SCRIBBLE_MAX_STROKES_PER_TURN,
  SCRIBBLE_PALETTE,
  type ScribbleStroke,
  type ScribbleStrokePoint,
} from '@friendly-clash/game-core';

const BRUSH_SIZES = [
  { label: 'S', width: 4 },
  { label: 'M', width: 8 },
  { label: 'L', width: 16 },
] as const;

const ERASER_COLOR = '#ffffff';

type Props = {
  strokes: readonly ScribbleStroke[];
  canDraw: boolean;
  onCommitStroke: (stroke: ScribbleStroke) => void;
  onUndo: () => void;
  onClear: () => void;
};

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function subsamplePoints(points: readonly ScribbleStrokePoint[], maxPoints: number): readonly ScribbleStrokePoint[] {
  if (points.length <= maxPoints) return points;
  const result: ScribbleStrokePoint[] = [];
  const step = (points.length - 1) / (maxPoints - 1);
  for (let i = 0; i < maxPoints; i += 1) {
    const idx = Math.min(points.length - 1, Math.round(i * step));
    result.push(points[idx]!);
  }
  return result;
}

function buildSkiaPath(points: readonly ScribbleStrokePoint[], width: number, height: number) {
  const path = Skia.Path.Make();
  if (points.length === 0 || width <= 0 || height <= 0) return path;

  const first = points[0]!;
  const startX = first[0] * width;
  const startY = first[1] * height;
  path.moveTo(startX, startY);

  if (points.length === 1) {
    path.lineTo(startX + 0.5, startY + 0.5);
    return path;
  }

  for (let i = 1; i < points.length; i += 1) {
    const prev = points[i - 1]!;
    const curr = points[i]!;
    const prevX = prev[0] * width;
    const prevY = prev[1] * height;
    const currX = curr[0] * width;
    const currY = curr[1] * height;
    const midX = (prevX + currX) / 2;
    const midY = (prevY + currY) / 2;
    path.quadTo(prevX, prevY, midX, midY);
  }
  const last = points[points.length - 1]!;
  path.lineTo(last[0] * width, last[1] * height);
  return path;
}

export function ScribbleCanvas({ strokes, canDraw, onCommitStroke, onUndo, onClear }: Props) {
  const [size, setSize] = useState({ width: 320, height: 240 });
  const [activeColor, setActiveColor] = useState<string>('#111827');
  const [brushWidth, setBrushWidth] = useState<number>(8);
  const [draftPoints, setDraftPoints] = useState<ScribbleStrokePoint[]>([]);

  const sizeRef = useRef(size);
  sizeRef.current = size;
  const canDrawRef = useRef(canDraw);
  canDrawRef.current = canDraw;
  const colorRef = useRef(activeColor);
  colorRef.current = activeColor;
  const brushWidthRef = useRef(brushWidth);
  brushWidthRef.current = brushWidth;
  const strokesLengthRef = useRef(strokes.length);
  strokesLengthRef.current = strokes.length;
  const onCommitStrokeRef = useRef(onCommitStroke);
  onCommitStrokeRef.current = onCommitStroke;

  const draftPointsRef = useRef<ScribbleStrokePoint[]>([]);
  const strokeCounterRef = useRef(0);

  const handleLayout = (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    if (width > 0 && height > 0) {
      setSize({ width, height });
    }
  };

  const finalizeStroke = () => {
    const raw = draftPointsRef.current;
    draftPointsRef.current = [];
    setDraftPoints([]);
    if (!canDrawRef.current || raw.length === 0) return;
    if (strokesLengthRef.current >= SCRIBBLE_MAX_STROKES_PER_TURN) return;

    strokeCounterRef.current += 1;
    const points = subsamplePoints(raw, SCRIBBLE_MAX_POINTS_PER_STROKE);
    onCommitStrokeRef.current({
      id: `s-${Date.now()}-${strokeCounterRef.current}`,
      color: colorRef.current,
      width: brushWidthRef.current,
      points,
    });
  };

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () =>
          canDrawRef.current && strokesLengthRef.current < SCRIBBLE_MAX_STROKES_PER_TURN,
        onMoveShouldSetPanResponder: () =>
          canDrawRef.current && strokesLengthRef.current < SCRIBBLE_MAX_STROKES_PER_TURN,
        onPanResponderGrant: (event) => {
          if (!canDrawRef.current) return;
          const { width, height } = sizeRef.current;
          if (width <= 0 || height <= 0) return;
          const x = round3(clamp01(event.nativeEvent.locationX / width));
          const y = round3(clamp01(event.nativeEvent.locationY / height));
          const next: ScribbleStrokePoint[] = [[x, y]];
          draftPointsRef.current = next;
          setDraftPoints(next);
        },
        onPanResponderMove: (event) => {
          if (!canDrawRef.current || draftPointsRef.current.length === 0) return;
          const { width, height } = sizeRef.current;
          if (width <= 0 || height <= 0) return;
          const x = round3(clamp01(event.nativeEvent.locationX / width));
          const y = round3(clamp01(event.nativeEvent.locationY / height));
          const prev = draftPointsRef.current[draftPointsRef.current.length - 1]!;
          const dx = x - prev[0];
          const dy = y - prev[1];
          if (dx * dx + dy * dy < 0.00004) return;
          const next = [...draftPointsRef.current, [x, y] as const];
          draftPointsRef.current = next;
          setDraftPoints(next);
        },
        onPanResponderRelease: () => {
          finalizeStroke();
        },
        onPanResponderTerminate: () => {
          finalizeStroke();
        },
      }),
    [],
  );

  const renderedStrokes = useMemo(() => {
    return strokes.map((stroke) => ({
      id: stroke.id,
      color: stroke.color,
      width: stroke.width,
      path: buildSkiaPath(stroke.points, size.width, size.height),
    }));
  }, [strokes, size.width, size.height]);

  const draftPath = useMemo(() => {
    if (draftPoints.length === 0) return null;
    return buildSkiaPath(draftPoints, size.width, size.height);
  }, [draftPoints, size.width, size.height]);

  const strokeLimitReached = strokes.length >= SCRIBBLE_MAX_STROKES_PER_TURN;

  return (
    <View style={styles.wrapper}>
      <View
        style={[styles.canvasFrame, canDraw && styles.canvasFrameActive]}
        onLayout={handleLayout}
        {...panResponder.panHandlers}
      >
        <Canvas style={styles.canvas}>
          <Rect x={0} y={0} width={size.width} height={size.height} color="#FFFFFF" />
          {renderedStrokes.map((item) => (
            <Path
              key={item.id}
              path={item.path}
              color={item.color}
              style="stroke"
              strokeWidth={item.width}
              strokeCap="round"
              strokeJoin="round"
            />
          ))}
          {draftPath ? (
            <Path
              path={draftPath}
              color={activeColor}
              style="stroke"
              strokeWidth={brushWidth}
              strokeCap="round"
              strokeJoin="round"
            />
          ) : null}
        </Canvas>
        {canDraw ? (
          <View pointerEvents="none" style={styles.strokeBadge}>
            <Text style={styles.strokeBadgeText}>
              {strokes.length}/{SCRIBBLE_MAX_STROKES_PER_TURN}
            </Text>
          </View>
        ) : null}
        {canDraw && strokeLimitReached ? (
          <View pointerEvents="none" style={styles.limitBanner}>
            <Text style={styles.limitBannerText}>Stroke limit reached — Undo or Clear to draw more</Text>
          </View>
        ) : null}
      </View>

      {canDraw ? (
        <View style={styles.toolbar}>
          <View style={styles.paletteRow}>
            {SCRIBBLE_PALETTE.map((hex) => {
              const isEraser = hex === ERASER_COLOR;
              const selected = activeColor === hex;
              return (
                <Pressable
                  key={hex}
                  accessibilityRole="button"
                  accessibilityLabel={isEraser ? 'Eraser' : `Color ${hex}`}
                  onPress={() => setActiveColor(hex)}
                  style={[
                    styles.swatch,
                    { backgroundColor: hex },
                    isEraser && styles.eraserSwatch,
                    selected && styles.swatchSelected,
                  ]}
                >
                  {isEraser ? <Text style={styles.eraserGlyph}>⌫</Text> : null}
                </Pressable>
              );
            })}
          </View>

          <View style={styles.toolsRow}>
            <View style={styles.brushGroup}>
              {BRUSH_SIZES.map((item) => {
                const selected = brushWidth === item.width;
                return (
                  <Pressable
                    key={item.label}
                    accessibilityRole="button"
                    onPress={() => setBrushWidth(item.width)}
                    style={[styles.toolChip, selected && styles.toolChipSelected]}
                  >
                    <View
                      style={[
                        styles.brushDot,
                        {
                          width: Math.min(14, item.width + 2),
                          height: Math.min(14, item.width + 2),
                          borderRadius: 10,
                          backgroundColor: selected ? '#07101F' : '#F8FAFC',
                        },
                      ]}
                    />
                    <Text style={[styles.toolChipText, selected && styles.toolChipTextSelected]}>{item.label}</Text>
                  </Pressable>
                );
              })}
            </View>

            <View style={styles.actionGroup}>
              <Pressable
                accessibilityRole="button"
                disabled={strokes.length === 0}
                onPress={onUndo}
                style={[styles.toolChip, strokes.length === 0 && styles.toolChipDisabled]}
              >
                <Text style={styles.toolChipText}>Undo</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                disabled={strokes.length === 0}
                onPress={onClear}
                style={[styles.toolChip, styles.clearChip, strokes.length === 0 && styles.toolChipDisabled]}
              >
                <Text style={styles.clearChipText}>Clear</Text>
              </Pressable>
            </View>
          </View>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    gap: 10,
  },
  canvasFrame: {
    width: '100%',
    aspectRatio: 4 / 3,
    maxHeight: 300,
    borderRadius: 16,
    overflow: 'hidden',
    backgroundColor: '#FFFFFF',
    borderWidth: 2,
    borderColor: '#243554',
    position: 'relative',
  },
  canvasFrameActive: {
    borderColor: '#E5B84B',
  },
  canvas: {
    flex: 1,
  },
  strokeBadge: {
    position: 'absolute',
    top: 8,
    right: 8,
    backgroundColor: 'rgba(7, 16, 31, 0.72)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
  },
  strokeBadgeText: {
    color: '#E2E8F0',
    fontSize: 11,
    fontFamily: 'Manrope_700Bold',
  },
  limitBanner: {
    position: 'absolute',
    bottom: 8,
    left: 10,
    right: 10,
    backgroundColor: 'rgba(180, 83, 9, 0.92)',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    alignItems: 'center',
  },
  limitBannerText: {
    color: '#FFFBEB',
    fontSize: 11,
    fontFamily: 'Manrope_700Bold',
  },
  toolbar: {
    backgroundColor: '#0E1A2F',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#1E2D4A',
    padding: 10,
    gap: 10,
  },
  paletteRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: 6,
  },
  swatch: {
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.22)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  eraserSwatch: {
    borderColor: '#94A3B8',
  },
  swatchSelected: {
    borderWidth: 2.5,
    borderColor: '#E5B84B',
    transform: [{ scale: 1.12 }],
  },
  eraserGlyph: {
    fontSize: 12,
    color: '#0F172A',
    fontFamily: 'Manrope_700Bold',
  },
  toolsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  brushGroup: {
    flexDirection: 'row',
    gap: 6,
  },
  actionGroup: {
    flexDirection: 'row',
    gap: 6,
  },
  toolChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: '#162542',
    borderWidth: 1,
    borderColor: '#25395E',
  },
  toolChipSelected: {
    backgroundColor: '#E5B84B',
    borderColor: '#E5B84B',
  },
  toolChipDisabled: {
    opacity: 0.4,
  },
  brushDot: {},
  toolChipText: {
    color: '#E2E8F0',
    fontSize: 12,
    fontFamily: 'Manrope_700Bold',
  },
  toolChipTextSelected: {
    color: '#07101F',
  },
  clearChip: {
    backgroundColor: 'rgba(220, 38, 38, 0.16)',
    borderColor: 'rgba(248, 113, 113, 0.45)',
  },
  clearChipText: {
    color: '#FCA5A5',
    fontSize: 12,
    fontFamily: 'Manrope_700Bold',
  },
});
