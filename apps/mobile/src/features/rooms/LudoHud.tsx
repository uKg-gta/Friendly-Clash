import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useFonts, Manrope_600SemiBold, Manrope_700Bold, Manrope_800ExtraBold } from '@expo-google-fonts/manrope';
import { SpaceGrotesk_600SemiBold, SpaceGrotesk_700Bold } from '@expo-google-fonts/space-grotesk';
import type { LudoPlayerColor, LudoPublicView } from '@friendly-clash/game-core';
import { formatDiceStatusBanner, getDockDieValue, type DiceRollRecord } from './diceRollHelper';
type CameraPreset = 'isometric' | 'cinematic' | 'top';
type DisplayPlayer = LudoPublicView['players'][number] & { name: string; connected: boolean };
type DockCorner = 'topLeft' | 'topRight' | 'bottomRight' | 'bottomLeft';
type Props = {
  game: LudoPublicView;
  players: DisplayPlayer[];
  currentUserId: string;
  spectator: boolean;
  turnSecondsRemaining: number | null;
  turnTimerSeconds?: number;
  showTurnCountdown: boolean;
  legalMoveDockVisible?: boolean;
  rotateForViewerSeat?: boolean;
  camera: CameraPreset;
  onCameraChange: (preset: CameraPreset) => void;
  lastDiceRoll?: DiceRollRecord | null;
  rollRevealActive?: boolean;
  rollPending?: boolean;
  onRoll: () => void;
  onPlayerLongPress: (playerId: string) => void;
  socialEnabled: boolean;
  speakingUserIds?: string[];
};
const COLORS: Record<LudoPlayerColor, string> = {
  red: '#E54858',
  green: '#22B573',
  yellow: '#EAB839',
  blue: '#4B7CF0',
};
const CLOCKWISE_COLORS: readonly LudoPlayerColor[] = ['red', 'green', 'yellow', 'blue'];
const CLOCKWISE_CORNERS: readonly DockCorner[] = ['topLeft', 'topRight', 'bottomRight', 'bottomLeft'];

function getDockCorner(color: LudoPlayerColor, viewerColor: LudoPlayerColor | null, rotate: boolean): DockCorner {
  const colorIndex = CLOCKWISE_COLORS.indexOf(color);
  if (!rotate || !viewerColor) return CLOCKWISE_CORNERS[colorIndex] ?? 'bottomRight';
  const viewerIndex = CLOCKWISE_COLORS.indexOf(viewerColor);
  // LudoScene3D rotates the board so the viewer's yard always lands at bottomRight (index 2).
  const offset = (2 - viewerIndex + 4) % 4;
  return CLOCKWISE_CORNERS[(colorIndex + offset) % 4] ?? 'bottomRight';
}

const CAMERA_OPTIONS: { key: CameraPreset; label: string }[] = [
  { key: 'isometric', label: '3D Iso' },
  { key: 'cinematic', label: 'Cinematic' },
  { key: 'top', label: 'Top-Down' },
];
export function LudoHud({
  game,
  players,
  currentUserId,
  spectator,
  turnSecondsRemaining,
  turnTimerSeconds = 60,
  showTurnCountdown,
  legalMoveDockVisible = false,
  rotateForViewerSeat = false,
  camera,
  onCameraChange,
  lastDiceRoll = null,
  rollRevealActive = false,
  rollPending = false,
  onRoll,
  onPlayerLongPress,
  socialEnabled,
  speakingUserIds = [],
}: Props) {
  const [fontsLoaded] = useFonts({
    Manrope_600SemiBold,
    Manrope_700Bold,
    Manrope_800ExtraBold,
    SpaceGrotesk_600SemiBold,
    SpaceGrotesk_700Bold,
  });
  const current = players.find((player) => player.id === game.currentPlayerId);
  const viewerColor = !spectator ? (players.find((player) => player.id === currentUserId)?.color ?? null) : null;
  const timerDenominator = Math.max(1, turnTimerSeconds);
  const localCanRoll = !spectator && game.currentPlayerId === currentUserId && game.phase === 'awaiting_roll';
  const lastRollerName = lastDiceRoll
    ? (players.find((player) => player.id === lastDiceRoll.playerId)?.name ?? null)
    : null;
  const status =
    game.phase === 'awaiting_move' && current && !(rollRevealActive && lastDiceRoll?.noLegalMove)
      ? `${current.id === currentUserId ? 'You' : current.name} rolled ${game.diceValue ?? ''} — tap a glowing pawn to hop.`
      : formatDiceStatusBanner({
          phase: game.phase,
          currentPlayerId: game.currentPlayerId,
          currentPlayerName: current?.name ?? null,
          currentUserId,
          diceValue: game.diceValue,
          lastDiceRoll,
          lastRollerName,
          rollRevealActive,
          rollPending,
        });
  return (
    <View pointerEvents="box-none" style={styles.layer}>
      <View style={styles.cameraRow} pointerEvents="box-none">
        <View style={styles.cameraPill}>
          {CAMERA_OPTIONS.map((option) => (
            <Pressable
              key={option.key}
              accessibilityRole="button"
              accessibilityState={{ selected: camera === option.key }}
              onPress={() => onCameraChange(option.key)}
              style={[styles.cameraChip, camera === option.key && styles.cameraChipActive]}
            >
              <Text
                style={[
                  styles.cameraText,
                  fontsLoaded && { fontFamily: 'SpaceGrotesk_600SemiBold' },
                  camera === option.key && styles.cameraTextActive,
                ]}
              >
                {option.label}
              </Text>
            </Pressable>
          ))}
        </View>
      </View>
      {players.map((player) => {
        const active = player.id === game.currentPlayerId && game.phase !== 'finished';
        const speaking = speakingUserIds.includes(player.id);
        const canRoll = active && localCanRoll && player.id === currentUserId;
        const seconds = active && showTurnCountdown ? turnSecondsRemaining : null;
        const ratio = seconds === null ? 0 : Math.max(0, Math.min(1, seconds / timerDenominator));
        const home = player.tokens.filter((step) => step === 56).length;
        const initials =
          player.name
            .trim()
            .split(/\s+/)
            .slice(0, 2)
            .map((part) => part[0]?.toUpperCase())
            .join('') || '?';
        const corner = getDockCorner(player.color, viewerColor, rotateForViewerSeat);
        const isBottomDock = corner === 'bottomLeft' || corner === 'bottomRight';
        return (
          <View
            key={player.id}
            pointerEvents="box-none"
            style={[
              styles.dockPosition,
              styles[corner],
              isBottomDock && legalMoveDockVisible && styles.bottomDockRaised,
            ]}
          >
            <View
              style={[
                styles.dock,
                active && {
                  borderColor: COLORS[player.color],
                  shadowColor: COLORS[player.color],
                  shadowOpacity: 0.28,
                  shadowRadius: 8,
                  elevation: 4,
                },
              ]}
            >
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`More actions for ${player.name}`}
                accessibilityHint="Long press for interactions, mute and block."
                disabled={player.id === currentUserId || !socialEnabled}
                onLongPress={() => onPlayerLongPress(player.id)}
                style={[styles.avatarRing, { borderColor: active ? COLORS[player.color] : '#39445D' }]}
              >
                <View style={[styles.avatar, { backgroundColor: COLORS[player.color] }]}>
                  <Text style={styles.avatarText}>{initials}</Text>
                </View>
              </Pressable>
              <View style={styles.meta}>
                <Text
                  numberOfLines={1}
                  style={[styles.playerName, fontsLoaded && { fontFamily: 'Manrope_800ExtraBold' }]}
                >
                  {player.name}
                  {player.id === currentUserId ? ' · You' : ''}
                </Text>
                <Text
                  numberOfLines={1}
                  style={[styles.playerStats, fontsLoaded && { fontFamily: 'Manrope_600SemiBold' }]}
                >
                  Home {home}/4 · {player.stats.captures} cap
                </Text>
                {seconds !== null ? <Text style={styles.timerText}>{seconds}s left</Text> : null}
                {speaking ? <Text style={styles.speaking}>🎙 Speaking</Text> : null}
                {!player.connected ? <Text style={styles.offline}>Offline</Text> : null}
              </View>
              {(() => {
                const dockDieValue = getDockDieValue({
                  playerId: player.id,
                  currentPlayerId: game.currentPlayerId,
                  phase: game.phase,
                  diceValue: game.diceValue,
                  lastDiceRoll,
                  rollRevealActive,
                });
                const rollingSelf = canRoll && rollPending;
                const showingReveal =
                  rollRevealActive && lastDiceRoll !== null && lastDiceRoll.playerId === player.id && !active;
                return (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Roll dice for ${player.name}`}
                    hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                    disabled={!canRoll || rollPending}
                    onPress={onRoll}
                    style={[
                      styles.die,
                      canRoll && styles.dieReady,
                      rollingSelf && styles.dieRolling,
                      showingReveal && styles.dieReveal,
                    ]}
                  >
                    <Text style={[styles.dieText, canRoll && styles.dieReadyText]}>
                      {rollingSelf ? '…' : (dockDieValue ?? '⚄')}
                    </Text>
                  </Pressable>
                );
              })()}
              {seconds !== null ? (
                <View
                  style={[styles.timerTrack, { width: `${ratio * 100}%`, backgroundColor: COLORS[player.color] }]}
                />
              ) : null}
            </View>
          </View>
        );
      })}
      {!legalMoveDockVisible ? (
        <View pointerEvents="none" style={styles.callout}>
          <Text numberOfLines={2} style={[styles.calloutText, fontsLoaded && { fontFamily: 'SpaceGrotesk_700Bold' }]}>
            {status}
          </Text>
        </View>
      ) : null}
    </View>
  );
}
const styles = StyleSheet.create({
  layer: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, zIndex: 4 },
  cameraRow: { position: 'absolute', top: 8, left: 0, right: 0, alignItems: 'center' },
  cameraPill: {
    flexDirection: 'row',
    padding: 3,
    borderRadius: 24,
    backgroundColor: 'rgba(12,18,34,0.94)',
    borderWidth: 1,
    borderColor: '#35405A',
    gap: 2,
  },
  cameraChip: { paddingHorizontal: 10, paddingVertical: 7, borderRadius: 18, minHeight: 34, justifyContent: 'center' },
  cameraChipActive: { backgroundColor: '#F2C14E' },
  cameraText: { color: '#AAB6D2', fontSize: 11, fontWeight: '700' },
  cameraTextActive: { color: '#17130A' },
  dockPosition: { position: 'absolute', width: '45%', maxWidth: 218 },
  topLeft: { top: 54, left: 8 },
  topRight: { top: 54, right: 8 },
  bottomLeft: { bottom: 52, left: 8 },
  bottomRight: { bottom: 52, right: 8 },
  bottomDockRaised: { bottom: 72 },
  dock: {
    minHeight: 58,
    borderRadius: 14,
    borderWidth: 1.3,
    borderColor: '#303B55',
    backgroundColor: 'rgba(13,20,38,0.94)',
    paddingHorizontal: 7,
    paddingVertical: 7,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    overflow: 'hidden',
  },
  avatarRing: {
    width: 48,
    minWidth: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: 2.5,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  avatar: { width: 25, height: 25, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: '#FFFFFF', fontSize: 10, fontWeight: '900' },
  meta: { flex: 1, minWidth: 0, gap: 2 },
  playerName: { color: '#F5F7FF', fontSize: 11, fontWeight: '800' },
  playerStats: { color: '#A0ACCA', fontSize: 10, fontWeight: '600' },
  timerText: { color: '#F2C14E', fontSize: 9, fontWeight: '800' },
  speaking: { color: '#3CD08C', fontSize: 10, fontWeight: '800' },
  offline: { color: '#F18C95', fontSize: 9, fontWeight: '800' },
  die: {
    width: 44,
    height: 44,
    borderRadius: 11,
    borderWidth: 1.5,
    borderColor: '#59627A',
    backgroundColor: '#202B49',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  dieReady: { borderColor: '#F2C14E', backgroundColor: '#F2C14E' },
  dieRolling: { opacity: 0.72 },
  dieReveal: { borderColor: '#F2C14E', backgroundColor: '#2C2616' },
  dieText: { color: '#F2C14E', fontSize: 20, fontWeight: '900' },
  dieReadyText: { color: '#17130A' },
  timerTrack: { position: 'absolute', bottom: 0, left: 0, height: 2, opacity: 0.9 },
  callout: {
    position: 'absolute',
    left: 10,
    right: 10,
    bottom: 8,
    minHeight: 38,
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(242,193,78,0.35)',
    backgroundColor: 'rgba(9,14,30,0.96)',
    justifyContent: 'center',
  },
  calloutText: { color: '#F5F7FF', fontSize: 11, fontWeight: '700', textAlign: 'center' },
});
