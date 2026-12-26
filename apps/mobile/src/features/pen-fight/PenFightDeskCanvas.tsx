import { useEffect, useMemo, useRef, useState } from 'react';
import { PanResponder, Pressable, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import { Canvas, Circle, Group, Line, Rect, RoundedRect } from '@shopify/react-native-skia';
import {
  PEN_FIGHT_DESK,
  PEN_FIGHT_PEN,
  type PenFightFlickSummary,
  type PenFightPenState,
  type PenFightReplayPen,
  type PenFightSkin,
} from '@friendly-clash/game-core';

type Props = {
  canFlick: boolean;
  currentUserId: string;
  activePlayerId: string;
  pens: readonly PenFightPenState[];
  lastFlick: PenFightFlickSummary | null;
  seatColorByPlayerId: Readonly<Record<string, string>>;
  onFlickPen: (contactOffset: number, angle: number, power: number) => void;
};

type SkinPalette = {
  readonly barrel: string;
  readonly accent: string;
  readonly cap: string;
  readonly tip: string;
  readonly clip: string;
};

const SKIN_PALETTES: Readonly<Record<PenFightSkin, SkinPalette>> = {
  ballpoint: {
    barrel: '#2563EB',
    accent: '#93C5FD',
    cap: '#1D4ED8',
    tip: '#E2E8F0',
    clip: '#BFDBFE',
  },
  gel: {
    barrel: '#0F172A',
    accent: '#38BDF8',
    cap: '#0284C7',
    tip: '#F8FAFC',
    clip: '#7DD3FC',
  },
  fountain: {
    barrel: '#7C2D12',
    accent: '#F59E0B',
    cap: '#451A03',
    tip: '#FDE68A',
    clip: '#FBBF24',
  },
  heavy_metal: {
    barrel: '#475569',
    accent: '#CBD5E1',
    cap: '#1E293B',
    tip: '#F8FAFC',
    clip: '#94A3B8',
  },
};

const CONTACT_PRESETS = [
  { label: 'Tail Whip', value: -0.72 },
  { label: 'Center Drive', value: 0 },
  { label: 'Tip Whip', value: 0.72 },
] as const;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpAngle(a: number, b: number, t: number): number {
  let diff = b - a;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

export function PenFightDeskCanvas({
  canFlick,
  currentUserId,
  activePlayerId,
  pens,
  lastFlick,
  seatColorByPlayerId,
  onFlickPen,
}: Props) {
  const [canvasWidth, setCanvasWidth] = useState(332);
  const [contactOffset, setContactOffset] = useState(0);
  const [dragAim, setDragAim] = useState<{ angle: number; power: number } | null>(null);
  const [replayPens, setReplayPens] = useState<readonly PenFightReplayPen[] | null>(null);

  const lastPlayedSeqRef = useRef<number>(lastFlick?.sequence ?? 0);
  const canFlickRef = useRef(canFlick);
  canFlickRef.current = canFlick;
  const contactOffsetRef = useRef(contactOffset);
  contactOffsetRef.current = contactOffset;
  const onFlickPenRef = useRef(onFlickPen);
  onFlickPenRef.current = onFlickPen;

  const canvasHeight = Math.round(canvasWidth * 0.72);
  const deskMargin = Math.round(canvasWidth * 0.08);
  const deskPixelWidth = canvasWidth - deskMargin * 2;
  const deskPixelHeight = canvasHeight - deskMargin * 2;
  const scaleX = deskPixelWidth / (PEN_FIGHT_DESK.halfWidth * 2);
  const scaleY = deskPixelHeight / (PEN_FIGHT_DESK.halfHeight * 2);
  const scale = Math.min(scaleX, scaleY);
  const actualDeskW = PEN_FIGHT_DESK.halfWidth * 2 * scale;
  const actualDeskH = PEN_FIGHT_DESK.halfHeight * 2 * scale;
  const deskLeft = (canvasWidth - actualDeskW) / 2;
  const deskTop = (canvasHeight - actualDeskH) / 2;
  const centerX = canvasWidth / 2;
  const centerY = canvasHeight / 2;

  const toScreen = (wx: number, wy: number) => ({
    x: centerX + wx * scale,
    y: centerY + wy * scale,
  });

  // 60fps server-keyframe replay whenever a new flick arrives
  useEffect(() => {
    if (!lastFlick || lastFlick.sequence === lastPlayedSeqRef.current || lastFlick.frames.length < 2) {
      return;
    }
    lastPlayedSeqRef.current = lastFlick.sequence;
    const frames = lastFlick.frames;
    const totalDurationMs = clamp(frames.length * 42, 420, 1450);
    const startedAt = Date.now();
    let rafId = 0;

    const step = () => {
      const elapsed = Date.now() - startedAt;
      const progress = clamp(elapsed / totalDurationMs, 0, 1);
      const exactIndex = progress * (frames.length - 1);
      const lowIdx = Math.floor(exactIndex);
      const highIdx = Math.min(frames.length - 1, lowIdx + 1);
      const localT = exactIndex - lowIdx;
      const frameA = frames[lowIdx]!;
      const frameB = frames[highIdx]!;

      const interpolated: PenFightReplayPen[] = frameA.pens.map((penA) => {
        const penB = frameB.pens.find((item) => item.playerId === penA.playerId) ?? penA;
        return {
          playerId: penA.playerId,
          x: lerp(penA.x, penB.x, localT),
          y: lerp(penA.y, penB.y, localT),
          angle: lerpAngle(penA.angle, penB.angle, localT),
          onDesk: localT < 0.5 ? penA.onDesk : penB.onDesk,
        };
      });
      setReplayPens(interpolated);

      if (progress < 1) {
        rafId = requestAnimationFrame(step);
      } else {
        setReplayPens(null);
      }
    };

    rafId = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(rafId);
      setReplayPens(null);
    };
  }, [lastFlick]);

  const myPen = useMemo(() => pens.find((pen) => pen.playerId === currentUserId) ?? null, [pens, currentUserId]);
  const myPenRef = useRef(myPen);
  myPenRef.current = myPen;
  const scaleRef = useRef(scale);
  scaleRef.current = scale;

  const isReplaying = replayPens !== null;
  const isReplayingRef = useRef(isReplaying);
  isReplayingRef.current = isReplaying;

  const dragStartRef = useRef<{ x: number; y: number } | null>(null);

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => canFlickRef.current && !isReplayingRef.current,
        onMoveShouldSetPanResponder: () => canFlickRef.current && !isReplayingRef.current,
        onPanResponderGrant: (evt) => {
          if (!canFlickRef.current || isReplayingRef.current) return;
          dragStartRef.current = {
            x: evt.nativeEvent.locationX,
            y: evt.nativeEvent.locationY,
          };
          setDragAim(null);
        },
        onPanResponderMove: (evt) => {
          if (!canFlickRef.current || isReplayingRef.current || !dragStartRef.current) return;
          const dx = dragStartRef.current.x - evt.nativeEvent.locationX;
          const dy = dragStartRef.current.y - evt.nativeEvent.locationY;
          const dist = Math.hypot(dx, dy);
          if (dist < 10) {
            setDragAim(null);
            return;
          }
          const maxPullPx = Math.max(85, scaleRef.current * 0.65);
          const power = clamp(0.1 + (dist / maxPullPx) * 0.9, 0.1, 1);
          const angle = Math.atan2(dy, dx);
          setDragAim({ angle, power });
        },
        onPanResponderRelease: (evt) => {
          const start = dragStartRef.current;
          dragStartRef.current = null;
          setDragAim(null);
          if (!canFlickRef.current || isReplayingRef.current || !start) return;
          const dx = start.x - evt.nativeEvent.locationX;
          const dy = start.y - evt.nativeEvent.locationY;
          const dist = Math.hypot(dx, dy);
          if (dist < 14) return;
          const maxPullPx = Math.max(85, scaleRef.current * 0.65);
          const power = clamp(0.1 + (dist / maxPullPx) * 0.9, 0.1, 1);
          const angle = Math.atan2(dy, dx);
          onFlickPenRef.current(contactOffsetRef.current, angle, power);
        },
        onPanResponderTerminate: () => {
          dragStartRef.current = null;
          setDragAim(null);
        },
      }),
    [],
  );

  const handleLayout = (event: LayoutChangeEvent) => {
    const { width } = event.nativeEvent.layout;
    if (width > 0) {
      setCanvasWidth(Math.min(Math.round(width), 380));
    }
  };

  const renderedPens = useMemo(() => {
    if (!replayPens) return pens;
    return pens.map((pen) => {
      const framePen = replayPens.find((item) => item.playerId === pen.playerId);
      if (!framePen) return pen;
      return {
        ...pen,
        x: framePen.x,
        y: framePen.y,
        angle: framePen.angle,
        onDesk: framePen.onDesk,
      };
    });
  }, [pens, replayPens]);

  const penHalfLengthPx = PEN_FIGHT_PEN.halfLength * scale;
  const penRadiusPx = Math.max(5.5, PEN_FIGHT_PEN.radius * scale);

  const activeContactScreen = useMemo(() => {
    if (!myPen || !myPen.onDesk) return null;
    const localX = contactOffset * PEN_FIGHT_PEN.halfLength;
    const wx = myPen.x + Math.cos(myPen.angle) * localX;
    const wy = myPen.y + Math.sin(myPen.angle) * localX;
    return toScreen(wx, wy);
  }, [myPen, contactOffset, scale, centerX, centerY]);

  const handleQuickFlick = () => {
    if (!canFlick || isReplaying || !myPen || !myPen.onDesk) return;
    const target = pens.find((pen) => pen.playerId !== currentUserId && pen.onDesk);
    const angle = target ? Math.atan2(target.y - myPen.y, target.x - myPen.x) : Math.atan2(-myPen.y, -myPen.x);
    onFlickPen(contactOffset, angle, 0.65);
  };

  const plankCount = 5;
  const plankHeight = actualDeskH / plankCount;

  return (
    <View style={styles.wrapper} onLayout={handleLayout}>
      <View style={[styles.canvasFrame, { width: canvasWidth, height: canvasHeight }]} {...panResponder.panHandlers}>
        <Canvas style={{ width: canvasWidth, height: canvasHeight }}>
          {/* Classroom floor void around the wall-less desk */}
          <Rect x={0} y={0} width={canvasWidth} height={canvasHeight} color="#090E1A" />

          {/* Desk drop shadow */}
          <RoundedRect
            x={deskLeft + 4}
            y={deskTop + 6}
            width={actualDeskW}
            height={actualDeskH}
            r={12}
            color="rgba(0, 0, 0, 0.55)"
          />

          {/* Wooden school desk surface */}
          <RoundedRect x={deskLeft} y={deskTop} width={actualDeskW} height={actualDeskH} r={10} color="#9A6B3F" />

          {/* Subtle horizontal wood planks */}
          {Array.from({ length: plankCount - 1 }).map((_, idx) => {
            const py = deskTop + plankHeight * (idx + 1);
            return (
              <Line
                key={`plank-${idx}`}
                p1={{ x: deskLeft + 6, y: py }}
                p2={{ x: deskLeft + actualDeskW - 6, y: py }}
                color="rgba(69, 39, 16, 0.28)"
                strokeWidth={1}
              />
            );
          })}

          {/* Desk edge highlight & danger drop-off bevel */}
          <RoundedRect
            x={deskLeft + 2}
            y={deskTop + 2}
            width={actualDeskW - 4}
            height={actualDeskH - 4}
            r={9}
            color="rgba(254, 243, 199, 0.14)"
            style="stroke"
            strokeWidth={2}
          />

          {/* Center pencil groove / chalk mark */}
          <Line
            p1={{ x: centerX, y: deskTop + 10 }}
            p2={{ x: centerX, y: deskTop + actualDeskH - 10 }}
            color="rgba(255, 251, 235, 0.14)"
            strokeWidth={1.5}
          />
          <Circle cx={centerX} cy={centerY} r={14} color="rgba(255, 251, 235, 0.1)" style="stroke" strokeWidth={1.5} />

          {/* Pens */}
          {renderedPens.map((pen) => {
            if (!pen.onDesk) return null;
            const screen = toScreen(pen.x, pen.y);
            const palette = SKIN_PALETTES[pen.skin];
            const seatColor = seatColorByPlayerId[pen.playerId] ?? '#F59E0B';
            const isActive = pen.playerId === activePlayerId;
            const totalLen = penHalfLengthPx * 2;
            const capLen = totalLen * 0.24;
            const tipLen = totalLen * 0.16;
            const bodyLen = totalLen - capLen - tipLen;

            return (
              <Group
                key={pen.playerId}
                transform={[{ translateX: screen.x }, { translateY: screen.y }, { rotate: pen.angle }]}
              >
                {/* Active pen halo */}
                {isActive ? (
                  <RoundedRect
                    x={-penHalfLengthPx - 5}
                    y={-penRadiusPx - 5}
                    width={totalLen + 10}
                    height={penRadiusPx * 2 + 10}
                    r={penRadiusPx + 5}
                    color="rgba(245, 196, 81, 0.26)"
                  />
                ) : null}

                {/* Pen drop shadow */}
                <RoundedRect
                  x={-penHalfLengthPx + 2}
                  y={-penRadiusPx + 3}
                  width={totalLen}
                  height={penRadiusPx * 2}
                  r={penRadiusPx}
                  color="rgba(0, 0, 0, 0.35)"
                />

                {/* Cap (tail end: -halfLength) */}
                <RoundedRect
                  x={-penHalfLengthPx}
                  y={-penRadiusPx}
                  width={capLen + 4}
                  height={penRadiusPx * 2}
                  r={penRadiusPx}
                  color={palette.cap}
                />

                {/* Main barrel */}
                <RoundedRect
                  x={-penHalfLengthPx + capLen}
                  y={-penRadiusPx}
                  width={bodyLen}
                  height={penRadiusPx * 2}
                  r={3}
                  color={palette.barrel}
                />

                {/* Pocket clip on cap */}
                <RoundedRect
                  x={-penHalfLengthPx + 3}
                  y={-penRadiusPx - 1.5}
                  width={capLen * 0.85}
                  height={2.5}
                  r={1.5}
                  color={palette.clip}
                />

                {/* Accent band */}
                <Rect
                  x={-penHalfLengthPx + capLen + 2}
                  y={-penRadiusPx}
                  width={4}
                  height={penRadiusPx * 2}
                  color={palette.accent}
                />

                {/* Writing cone / nib (+halfLength) */}
                <RoundedRect
                  x={penHalfLengthPx - tipLen - 2}
                  y={-penRadiusPx * 0.72}
                  width={tipLen + 2}
                  height={penRadiusPx * 1.44}
                  r={penRadiusPx * 0.72}
                  color={palette.tip}
                />

                {/* Player seat color marker */}
                <Circle cx={0} cy={0} r={Math.max(3, penRadiusPx * 0.45)} color={seatColor} />
              </Group>
            );
          })}

          {/* Selected strike contact dot on active player's pen */}
          {canFlick && !isReplaying && activeContactScreen ? (
            <>
              <Circle cx={activeContactScreen.x} cy={activeContactScreen.y} r={8} color="rgba(245, 196, 81, 0.35)" />
              <Circle cx={activeContactScreen.x} cy={activeContactScreen.y} r={3.5} color="#F5C451" />
            </>
          ) : null}

          {/* Slingshot aim vector & power cue */}
          {canFlick && !isReplaying && dragAim && activeContactScreen ? (
            <>
              <Line
                p1={activeContactScreen}
                p2={{
                  x: activeContactScreen.x + Math.cos(dragAim.angle) * (24 + dragAim.power * 72),
                  y: activeContactScreen.y + Math.sin(dragAim.angle) * (24 + dragAim.power * 72),
                }}
                color="#F5C451"
                strokeWidth={3}
              />
              <Circle
                cx={activeContactScreen.x + Math.cos(dragAim.angle) * (24 + dragAim.power * 72)}
                cy={activeContactScreen.y + Math.sin(dragAim.angle) * (24 + dragAim.power * 72)}
                r={5}
                color="#FEF08A"
              />
            </>
          ) : null}
        </Canvas>
      </View>

      {/* Contact-point selector + power readout */}
      <View style={styles.controlsPanel}>
        <View style={styles.presetRow}>
          {CONTACT_PRESETS.map((preset) => {
            const selected = Math.abs(contactOffset - preset.value) < 0.05;
            return (
              <Pressable
                key={preset.label}
                disabled={!canFlick || isReplaying}
                onPress={() => setContactOffset(preset.value)}
                style={[styles.presetChip, selected && styles.presetChipSelected, !canFlick && styles.presetChipMuted]}
              >
                <Text style={[styles.presetLabel, selected && styles.presetLabelSelected]}>{preset.label}</Text>
              </Pressable>
            );
          })}
        </View>

        <View style={styles.helperRow}>
          <Text style={styles.helperText}>
            {isReplaying
              ? 'Resolving physics…'
              : dragAim
                ? `Power ${Math.round(dragAim.power * 100)}% · Release to flick!`
                : canFlick
                  ? 'Drag back anywhere on the desk to aim & flick'
                  : 'Waiting for opponent flick…'}
          </Text>
          {canFlick && !isReplaying ? (
            <Pressable onPress={handleQuickFlick} style={styles.quickFlickBtn}>
              <Text style={styles.quickFlickText}>Quick Flick</Text>
            </Pressable>
          ) : null}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: { width: '100%', alignItems: 'center', gap: 10 },
  canvasFrame: {
    borderRadius: 16,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#1E293B',
    backgroundColor: '#090E1A',
  },
  controlsPanel: {
    width: '100%',
    backgroundColor: '#101A30',
    borderRadius: 14,
    padding: 10,
    borderWidth: 1,
    borderColor: '#1E293B',
    gap: 8,
  },
  presetRow: { flexDirection: 'row', gap: 8 },
  presetChip: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: '#172542',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#253559',
  },
  presetChipSelected: {
    backgroundColor: '#3B2F12',
    borderColor: '#F5C451',
  },
  presetChipMuted: { opacity: 0.55 },
  presetLabel: { color: '#CBD5E1', fontSize: 12, fontWeight: '700' },
  presetLabelSelected: { color: '#FDE68A' },
  helperRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  helperText: { flex: 1, color: '#94A3B8', fontSize: 12, fontWeight: '600' },
  quickFlickBtn: {
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 8,
    backgroundColor: '#F5C451',
  },
  quickFlickText: { color: '#0B1220', fontSize: 12, fontWeight: '800' },
});
