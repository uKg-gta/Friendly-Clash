import { Component, useCallback, useEffect, useMemo, useState } from 'react';
import * as SecureStore from 'expo-secure-store';
import type { ErrorInfo, ReactNode } from 'react';
import {
  Alert,
  Modal,
  Pressable,
  ScrollView,
  Share,
  StatusBar,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import type { LudoPlayerColor, LudoPublicView } from '@friendly-clash/game-core';
import type { LobbyView } from '@friendly-clash/protocol';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LudoBoard } from './LudoBoard';
import { getLudoBoardMode } from './ludoBoardMode.js';
import { LudoScene3D } from './LudoScene3D';

type CameraPreset = 'isometric' | 'cinematic' | 'top';
type Props = {
  visible: boolean;
  game: LudoPublicView;
  lobby: LobbyView | null;
  currentUserId: string;
  spectator: boolean;
  soundEnabled: boolean;
  hapticsEnabled: boolean;
  onToggleSound: () => void;
  onToggleHaptics: () => void;
  onRoll: () => void;
  onMove: (tokenIndex: number) => void;
  onExit: () => void;
  onBackToRoom: () => void;
};

const PLAYER_COLOR: Record<LudoPlayerColor, string> = {
  red: '#E54858',
  green: '#22B573',
  yellow: '#EAB839',
  blue: '#4B7CF0',
};

function initials(name: string): string {
  return (
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part.charAt(0).toUpperCase())
      .join('') || '?'
  );
}

function LudoGameScreenContent({
  visible,
  game,
  lobby,
  currentUserId,
  spectator,
  soundEnabled,
  hapticsEnabled,
  onToggleSound,
  onToggleHaptics,
  onRoll,
  onMove,
  onExit,
}: Props) {
  const [camera, setCamera] = useState<CameraPreset>('isometric');
  const [settingsVisible, setSettingsVisible] = useState(false);
  const [sceneError, setSceneError] = useState<{ message: string; stack?: string } | null>(null);
  const [board3dEnabled, setBoard3dEnabled] = useState(false);
  useEffect(() => {
    let active = true;
    void SecureStore.getItemAsync('ludo.experimental-3d-board')
      .then((value) => {
        if (active) setBoard3dEnabled(value === 'true');
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);
  const setExperimentalBoard = (enabled: boolean) => {
    setBoard3dEnabled(enabled);
    setSceneError(null);
    void SecureStore.setItemAsync('ludo.experimental-3d-board', String(enabled)).catch(() => undefined);
  };
  const handleSceneError = useCallback((error: Error) => {
    setSceneError({ message: error.message, stack: error.stack });
  }, []);
  const { height } = useWindowDimensions();
  const players = useMemo(
    () =>
      game.players.map((player) => {
        const lobbyPlayer = lobby?.players.find((candidate) => candidate.userId === player.id);
        return {
          ...player,
          name: lobbyPlayer?.displayName ?? lobbyPlayer?.username ?? (player.id === currentUserId ? 'You' : 'Player'),
          username: lobbyPlayer?.username ?? '',
          isHost: lobbyPlayer?.userId === lobby?.hostUserId,
        };
      }),
    [currentUserId, game.players, lobby],
  );
  const localPlayer = players.find((player) => player.id === currentUserId);
  const currentPlayer = players.find((player) => player.id === game.currentPlayerId);
  const isMyTurn = !spectator && game.currentPlayerId === currentUserId;
  const canRoll = isMyTurn && game.phase === 'awaiting_roll';
  const winners = game.phase === 'finished' ? players.filter((player) => player.id === game.winnerId) : [];
  const boardHeight = Math.min(500, Math.max(325, height * 0.49));

  const confirmExit = () => {
    Alert.alert('Leave this match?', 'You will leave the room and return to Friendly Clash.', [
      { text: 'Stay in game', style: 'cancel' },
      { text: 'Leave match', style: 'destructive', onPress: onExit },
    ]);
  };

  const showComingSoon = (feature: string) => {
    Alert.alert(
      feature,
      'This social feature is planned for a later Friendly Clash update. Your Ludo match remains active.',
    );
  };

  return (
    <Modal visible={visible} animationType="fade" presentationStyle="fullScreen" onRequestClose={confirmExit}>
      <StatusBar hidden />
      <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
        <View style={styles.header}>
          <View style={styles.headerCopy}>
            <Text style={styles.eyebrow}>FRIENDLY CLASH / LUDO</Text>
            <Text style={styles.title}>
              {game.phase === 'finished' ? 'Match complete' : spectator ? 'Spectating match' : 'The match is on'}
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Open game settings"
            onPress={() => setSettingsVisible(true)}
            style={styles.iconButton}
          >
            <Text style={styles.iconText}>⋯</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Leave match"
            onPress={confirmExit}
            style={styles.exitButton}
          >
            <Text style={styles.exitText}>✕</Text>
          </Pressable>
        </View>

        <View style={styles.playerStrip}>
          {players
            .filter((player) => player.id !== currentUserId)
            .map((player) => {
              const active = game.currentPlayerId === player.id && game.phase !== 'finished';
              return (
                <View key={player.id} style={[styles.playerCard, active && styles.playerCardActive]}>
                  <View style={[styles.avatar, { backgroundColor: PLAYER_COLOR[player.color] }]}>
                    <Text style={styles.avatarText}>{initials(player.name)}</Text>
                  </View>
                  <View style={styles.playerInfo}>
                    <Text numberOfLines={1} style={styles.playerName}>
                      {player.name}
                    </Text>
                    <View style={styles.playerMeta}>
                      <View style={[styles.colorDot, { backgroundColor: PLAYER_COLOR[player.color] }]} />
                      <Text style={styles.playerState}>
                        {active ? 'YOUR OPPONENT' : player.isHost ? 'HOST' : player.color.toUpperCase()}
                      </Text>
                    </View>
                  </View>
                  {active ? <View style={styles.activeDot} /> : null}
                </View>
              );
            })}
        </View>

        <View style={[styles.boardStage, { height: boardHeight }]}>
          {getLudoBoardMode(sceneError, board3dEnabled) === '2d-fallback' ? (
            <>
              <View style={styles.fallbackBoard}>
                <LudoBoard
                  game={game}
                  currentUserId={currentUserId}
                  spectator={spectator}
                  reducedMotion={false}
                  onTokenPress={onMove}
                />
              </View>
              {sceneError || !board3dEnabled ? (
                <View style={styles.sceneErrorBanner}>
                  <Text numberOfLines={2} style={styles.sceneFallbackTitle}>
                    {sceneError
                      ? `3D board unavailable: ${sceneError.message}`
                      : '2D board active · experimental 3D is off'}
                  </Text>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => setExperimentalBoard(true)}
                    style={styles.sceneFallbackRetry}
                  >
                    <Text style={styles.sceneFallbackRetryText}>Retry 3D</Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => setSceneError(null)}
                    style={styles.bannerDismiss}
                  >
                    <Text style={styles.sceneFallbackShareText}>Dismiss</Text>
                  </Pressable>
                </View>
              ) : null}
            </>
          ) : (
            <LudoScene3D game={game} cameraPreset={camera} onTokenPress={onMove} onError={handleSceneError} />
          )}
          <View pointerEvents="none" style={styles.boardLabel}>
            <Text style={styles.boardLabelText}>CLASSIC LUDO</Text>
          </View>
        </View>

        <View style={styles.turnRow}>
          <View
            style={[
              styles.turnAccent,
              { backgroundColor: currentPlayer ? PLAYER_COLOR[currentPlayer.color] : '#E6BC5C' },
            ]}
          />
          <View style={styles.turnCopy}>
            <Text style={styles.turnEyebrow}>
              {game.phase === 'finished' ? 'WINNER' : game.phase === 'awaiting_move' ? 'MOVE A TOKEN' : 'CURRENT TURN'}
            </Text>
            <Text style={styles.turnName}>
              {game.phase === 'finished'
                ? (winners[0]?.name ?? 'Winner')
                : isMyTurn
                  ? 'Your move'
                  : (currentPlayer?.name ?? 'Waiting…')}
            </Text>
          </View>
          {game.diceValue !== null ? (
            <View style={styles.diceResult}>
              <Text style={styles.diceResultLabel}>LAST ROLL</Text>
              <Text style={styles.diceResultValue}>{game.diceValue}</Text>
            </View>
          ) : null}
          {canRoll ? (
            <Pressable accessibilityRole="button" onPress={onRoll} style={styles.rollButton}>
              <Text style={styles.rollButtonGlyph}>⚄</Text>
              <Text style={styles.rollButtonText}>ROLL</Text>
            </Pressable>
          ) : null}
          {game.phase === 'awaiting_move' && isMyTurn ? (
            <View style={styles.legalHint}>
              <Text style={styles.legalHintText}>
                {game.legalTokenIndices.length} legal {game.legalTokenIndices.length === 1 ? 'move' : 'moves'}
              </Text>
            </View>
          ) : null}
        </View>

        {game.phase === 'awaiting_move' && isMyTurn ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.accessibleMoves}>
            {game.legalTokenIndices.map((tokenIndex) => (
              <Pressable key={tokenIndex} onPress={() => onMove(tokenIndex)} style={styles.accessibleMove}>
                <Text style={styles.accessibleMoveText}>MOVE TOKEN {tokenIndex + 1}</Text>
              </Pressable>
            ))}
          </ScrollView>
        ) : null}

        {localPlayer ? (
          <View
            style={[
              styles.localPlayerCard,
              game.currentPlayerId === currentUserId && game.phase !== 'finished' && styles.localPlayerActive,
            ]}
          >
            <View style={[styles.avatar, styles.localAvatar, { backgroundColor: PLAYER_COLOR[localPlayer.color] }]}>
              <Text style={styles.avatarText}>{initials(localPlayer.name)}</Text>
            </View>
            <View style={styles.playerInfo}>
              <Text numberOfLines={1} style={styles.localPlayerName}>
                {localPlayer.name} <Text style={styles.youTag}>· YOU</Text>
              </Text>
              <Text style={styles.localPlayerState}>
                {game.currentPlayerId === currentUserId ? 'Your turn' : 'In the game'}
              </Text>
            </View>
            <View style={styles.tokenProgress}>
              {localPlayer.tokens.map((steps, index) => (
                <View
                  key={index}
                  style={[
                    styles.tokenPip,
                    { borderColor: PLAYER_COLOR[localPlayer.color] },
                    steps === 56 && { backgroundColor: PLAYER_COLOR[localPlayer.color] },
                  ]}
                />
              ))}
            </View>
          </View>
        ) : null}

        <View style={styles.socialBar}>
          <Pressable style={styles.socialButton} onPress={() => showComingSoon('Chat')}>
            <Text style={styles.socialGlyph}>▤</Text>
            <Text style={styles.socialLabel}>CHAT</Text>
          </Pressable>
          <Pressable style={styles.socialButton} onPress={() => showComingSoon('Reactions')}>
            <Text style={styles.socialGlyph}>☺</Text>
            <Text style={styles.socialLabel}>REACT</Text>
          </Pressable>
          <Pressable style={styles.socialButton} onPress={() => showComingSoon('Voice')}>
            <Text style={styles.socialGlyph}>◖</Text>
            <Text style={styles.socialLabel}>VOICE</Text>
          </Pressable>
          <Pressable style={styles.socialButton} onPress={() => setSettingsVisible(true)}>
            <Text style={styles.socialGlyph}>⚙</Text>
            <Text style={styles.socialLabel}>MORE</Text>
          </Pressable>
        </View>

        {game.phase === 'finished' ? (
          <View style={styles.resultOverlay}>
            <View style={styles.resultCard}>
              <Text style={styles.resultEyebrow}>FRIENDLY CLASH</Text>
              <Text style={styles.resultTitle}>{game.winnerId === currentUserId ? 'Victory!' : 'Match over'}</Text>
              <Text style={styles.resultName}>{winners[0]?.name ?? 'Winner'} won the match</Text>
              <Text style={styles.resultStats}>
                {winners[0]?.stats.captures ?? 0} captures · {winners[0]?.stats.rolls ?? 0} rolls
              </Text>
              <Pressable onPress={onExit} style={styles.resultButton}>
                <Text style={styles.resultButtonText}>RETURN TO ROOMS</Text>
              </Pressable>
            </View>
          </View>
        ) : null}

        {settingsVisible ? (
          <View style={styles.settingsBackdrop}>
            <Pressable style={StyleSheet.absoluteFill} onPress={() => setSettingsVisible(false)} />
            <View style={styles.settingsPanel}>
              <View style={styles.settingsHandle} />
              <View style={styles.settingsHeader}>
                <Text style={styles.settingsTitle}>Game settings</Text>
                <Pressable onPress={() => setSettingsVisible(false)}>
                  <Text style={styles.settingsClose}>✕</Text>
                </Pressable>
              </View>
              <Text style={styles.settingsLabel}>BOARD</Text>
              <View style={styles.settingRow}>
                <View>
                  <Text style={styles.settingTitle}>3D board (experimental)</Text>
                  <Text style={styles.settingSubtitle}>Off by default until device verification</Text>
                </View>
                <Pressable
                  accessibilityRole="switch"
                  accessibilityState={{ checked: board3dEnabled }}
                  onPress={() => setExperimentalBoard(!board3dEnabled)}
                  style={[styles.toggle, board3dEnabled && styles.toggleOn]}
                >
                  <View style={[styles.toggleKnob, board3dEnabled && styles.toggleKnobOn]} />
                </Pressable>
              </View>
              <Text style={styles.settingsLabel}>CAMERA VIEW</Text>
              <View style={styles.cameraOptions}>
                {(
                  [
                    ['isometric', 'Isometric'],
                    ['cinematic', 'Cinematic'],
                    ['top', 'Top-down'],
                  ] as const
                ).map(([value, label]) => (
                  <Pressable
                    key={value}
                    onPress={() => setCamera(value)}
                    style={[styles.cameraOption, camera === value && styles.cameraOptionSelected]}
                  >
                    <Text style={[styles.cameraOptionText, camera === value && styles.cameraOptionTextSelected]}>
                      {label}
                    </Text>
                  </Pressable>
                ))}
              </View>
              <View style={styles.settingRow}>
                <View>
                  <Text style={styles.settingTitle}>Sound effects</Text>
                  <Text style={styles.settingSubtitle}>Dice, moves and captures</Text>
                </View>
                <Pressable onPress={onToggleSound} style={[styles.toggle, soundEnabled && styles.toggleOn]}>
                  <View style={[styles.toggleKnob, soundEnabled && styles.toggleKnobOn]} />
                </Pressable>
              </View>
              <View style={styles.settingRow}>
                <View>
                  <Text style={styles.settingTitle}>Haptic feedback</Text>
                  <Text style={styles.settingSubtitle}>Vibration for key game moments</Text>
                </View>
                <Pressable onPress={onToggleHaptics} style={[styles.toggle, hapticsEnabled && styles.toggleOn]}>
                  <View style={[styles.toggleKnob, hapticsEnabled && styles.toggleKnobOn]} />
                </Pressable>
              </View>
              <View style={styles.settingRow}>
                <View>
                  <Text style={styles.settingTitle}>Board controls</Text>
                  <Text style={styles.settingSubtitle}>Drag to orbit · pinch to zoom</Text>
                </View>
                <Text style={styles.settingActive}>ON</Text>
              </View>
              <Pressable onPress={confirmExit} style={styles.leaveButton}>
                <Text style={styles.leaveButtonText}>Leave match</Text>
              </Pressable>
            </View>
          </View>
        ) : null}
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#05070E', paddingHorizontal: 14, paddingTop: 4 },
  crashPanel: {
    flex: 1,
    padding: 18,
    justifyContent: 'center',
    gap: 12,
    backgroundColor: '#111725',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#8a4850',
  },
  crashTitle: { color: '#F4F6FF', fontSize: 16, fontWeight: '800' },
  crashDetails: { color: '#f0b9bd', fontSize: 11, lineHeight: 17 },
  crashAction: { backgroundColor: '#E6BC5C', padding: 12, borderRadius: 10, alignItems: 'center' },
  crashActionText: { color: '#18140b', fontSize: 11, fontWeight: '900' },
  crashActionSecondary: { borderWidth: 1, borderColor: '#59647a', padding: 12, borderRadius: 10, alignItems: 'center' },
  crashActionSecondaryText: { color: '#F4F6FF', fontSize: 11, fontWeight: '800' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 52 },
  headerCopy: { flex: 1, gap: 3 },
  eyebrow: { color: '#E6BC5C', fontSize: 9, letterSpacing: 2, fontWeight: '800' },
  title: { color: '#F4F6FF', fontSize: 20, fontWeight: '800', letterSpacing: -0.5 },
  iconButton: {
    width: 40,
    height: 40,
    borderRadius: 14,
    backgroundColor: '#111725',
    borderWidth: 1,
    borderColor: '#222b3b',
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconText: { color: '#F4F6FF', fontSize: 24, lineHeight: 25 },
  exitButton: {
    width: 40,
    height: 40,
    borderRadius: 14,
    backgroundColor: '#111725',
    borderWidth: 1,
    borderColor: '#222b3b',
    alignItems: 'center',
    justifyContent: 'center',
  },
  exitText: { color: '#aab4c8', fontSize: 17, fontWeight: '700' },
  playerStrip: { flexDirection: 'row', justifyContent: 'center', gap: 8, marginTop: 6, minHeight: 54 },
  playerCard: {
    flex: 1,
    minWidth: 0,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: '#202a3c',
    backgroundColor: '#0d1320',
    padding: 7,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  playerCardActive: { borderColor: '#E6BC5C', backgroundColor: '#181b24' },
  avatar: { width: 30, height: 30, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: '#07101b', fontSize: 10, fontWeight: '900' },
  playerInfo: { flex: 1, minWidth: 0, gap: 2 },
  playerName: { color: '#EAF0FC', fontSize: 11, fontWeight: '700' },
  playerMeta: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  colorDot: { width: 5, height: 5, borderRadius: 3 },
  playerState: { color: '#8793aa', fontSize: 7, letterSpacing: 0.65, fontWeight: '800' },
  activeDot: { width: 5, height: 5, borderRadius: 3, backgroundColor: '#E6BC5C' },
  boardStage: { flexGrow: 0, flexShrink: 1, minHeight: 290, marginTop: 0, marginBottom: 5, position: 'relative' },
  fallbackBoard: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  sceneErrorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    marginHorizontal: 3,
    marginBottom: 4,
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: '#8a4850',
    backgroundColor: '#111725',
  },
  bannerDismiss: { paddingHorizontal: 5, paddingVertical: 6 },
  sceneFallbackPanel: {
    position: 'absolute',
    left: 7,
    right: 7,
    bottom: 7,
    maxHeight: 142,
    padding: 9,
    gap: 5,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: '#8a4850',
    backgroundColor: 'rgba(17,23,37,0.97)',
    zIndex: 5,
  },
  sceneFallbackTitle: { color: '#F4F6FF', fontSize: 11, fontWeight: '900' },
  sceneFallbackDetailsScroll: { maxHeight: 48 },
  sceneFallbackHint: { color: '#aab4c8', fontSize: 9 },
  sceneFallbackActions: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 5 },
  sceneFallbackRetry: { backgroundColor: '#E6BC5C', paddingHorizontal: 9, paddingVertical: 7, borderRadius: 8 },
  sceneFallbackRetryText: { color: '#18140b', fontSize: 9, fontWeight: '900' },
  sceneFallbackShare: {
    borderWidth: 1,
    borderColor: '#59647a',
    paddingHorizontal: 8,
    paddingVertical: 7,
    borderRadius: 8,
  },
  sceneFallbackShareText: { color: '#F4F6FF', fontSize: 9, fontWeight: '800' },
  boardLabel: {
    position: 'absolute',
    left: 8,
    bottom: 8,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 8,
    backgroundColor: 'rgba(5,7,14,0.72)',
  },
  boardLabelText: { color: '#65728c', fontSize: 8, letterSpacing: 1.6, fontWeight: '800' },
  turnRow: {
    minHeight: 58,
    borderRadius: 17,
    backgroundColor: '#101725',
    borderWidth: 1,
    borderColor: '#232e43',
    flexDirection: 'row',
    alignItems: 'center',
    padding: 9,
    gap: 9,
  },
  turnAccent: { width: 3, height: 34, borderRadius: 3 },
  turnCopy: { flex: 1, gap: 2 },
  turnEyebrow: { color: '#8591aa', fontSize: 8, letterSpacing: 1.5, fontWeight: '800' },
  turnName: { color: '#F5F6FA', fontSize: 14, fontWeight: '800' },
  diceResult: { alignItems: 'center', minWidth: 34 },
  diceResultLabel: { color: '#71809a', fontSize: 6, letterSpacing: 0.8, fontWeight: '800' },
  diceResultValue: { color: '#E6BC5C', fontSize: 19, fontWeight: '900' },
  rollButton: {
    minWidth: 72,
    height: 42,
    paddingHorizontal: 10,
    borderRadius: 12,
    backgroundColor: '#E6BC5C',
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 5,
  },
  rollButtonGlyph: { color: '#17130a', fontSize: 17 },
  rollButtonText: { color: '#17130a', fontSize: 10, fontWeight: '900', letterSpacing: 1 },
  legalHint: { paddingHorizontal: 8, paddingVertical: 7, borderRadius: 10, backgroundColor: '#192439' },
  legalHintText: { color: '#E6BC5C', fontSize: 9, fontWeight: '800' },
  accessibleMoves: { gap: 7, paddingTop: 6 },
  accessibleMove: {
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#75613a',
    backgroundColor: '#201d15',
  },
  accessibleMoveText: { color: '#E6BC5C', fontSize: 8, fontWeight: '900', letterSpacing: 0.7 },
  localPlayerCard: {
    marginTop: 7,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: '#202b3e',
    backgroundColor: '#0d1421',
    padding: 9,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  localPlayerActive: { borderColor: '#E6BC5C' },
  localAvatar: { width: 34, height: 34, borderRadius: 11 },
  localPlayerName: { color: '#F4F6FF', fontSize: 12, fontWeight: '800' },
  youTag: { color: '#9ca7bd', fontSize: 9, fontWeight: '700' },
  localPlayerState: { color: '#9AA6BD', fontSize: 9 },
  tokenProgress: { flexDirection: 'row', gap: 5 },
  tokenPip: { width: 9, height: 9, borderWidth: 1.5, borderRadius: 5, backgroundColor: 'transparent' },
  socialBar: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    marginTop: 8,
    marginBottom: 4,
    paddingVertical: 5,
    borderTopWidth: 1,
    borderTopColor: '#182234',
  },
  socialButton: { alignItems: 'center', gap: 2, minWidth: 54, paddingVertical: 3 },
  socialGlyph: { color: '#E6BC5C', fontSize: 18, fontWeight: '700' },
  socialLabel: { color: '#7f8aa1', fontSize: 7, letterSpacing: 1, fontWeight: '800' },
  resultOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(3,5,10,0.88)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  resultCard: {
    width: '100%',
    maxWidth: 330,
    borderRadius: 26,
    padding: 24,
    borderWidth: 1,
    borderColor: '#9c783a',
    backgroundColor: '#111827',
    alignItems: 'center',
    gap: 10,
  },
  resultEyebrow: { color: '#E6BC5C', fontSize: 9, letterSpacing: 2.5, fontWeight: '900' },
  resultTitle: { color: '#F8E5B0', fontSize: 34, fontWeight: '900' },
  resultName: { color: '#F4F6FF', fontSize: 15, fontWeight: '700' },
  resultStats: { color: '#9BA7BC', fontSize: 11 },
  resultButton: {
    backgroundColor: '#E6BC5C',
    borderRadius: 13,
    paddingVertical: 14,
    paddingHorizontal: 22,
    marginTop: 9,
    width: '100%',
    alignItems: 'center',
  },
  resultButtonText: { color: '#18140b', fontSize: 10, fontWeight: '900', letterSpacing: 1.2 },
  settingsBackdrop: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.52)', justifyContent: 'flex-end' },
  settingsPanel: {
    backgroundColor: '#101725',
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    borderWidth: 1,
    borderColor: '#29354a',
    padding: 20,
    paddingBottom: 28,
    gap: 15,
  },
  settingsHandle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#45516a',
    alignSelf: 'center',
    marginBottom: 2,
  },
  settingsHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  settingsTitle: { color: '#F4F6FF', fontSize: 19, fontWeight: '800' },
  settingsClose: { color: '#9da9bf', fontSize: 18, padding: 5 },
  settingsLabel: { color: '#E6BC5C', fontSize: 8, letterSpacing: 1.7, fontWeight: '900' },
  cameraOptions: { flexDirection: 'row', gap: 7 },
  cameraOption: {
    flex: 1,
    paddingVertical: 11,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: '#303b51',
    alignItems: 'center',
    backgroundColor: '#0b111d',
  },
  cameraOptionSelected: { borderColor: '#E6BC5C', backgroundColor: '#272418' },
  cameraOptionText: { color: '#a5b0c5', fontSize: 10, fontWeight: '700' },
  cameraOptionTextSelected: { color: '#E6BC5C' },
  settingRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 5 },
  settingTitle: { color: '#edf1fb', fontSize: 12, fontWeight: '700' },
  settingSubtitle: { color: '#8390a8', fontSize: 10, marginTop: 3 },
  settingActive: { color: '#E6BC5C', fontSize: 9, fontWeight: '900' },
  toggle: { width: 44, height: 25, borderRadius: 13, backgroundColor: '#343f54', padding: 3, justifyContent: 'center' },
  toggleOn: { backgroundColor: '#806b3a' },
  toggleKnob: { width: 19, height: 19, borderRadius: 10, backgroundColor: '#e5e9f2' },
  toggleKnobOn: { alignSelf: 'flex-end', backgroundColor: '#E6BC5C' },
  leaveButton: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#6d3941',
    backgroundColor: '#29161b',
    padding: 13,
    alignItems: 'center',
  },
  leaveButtonText: { color: '#F18C95', fontSize: 12, fontWeight: '800' },
});

type LudoGameErrorBoundaryProps = {
  readonly children: ReactNode;
  readonly onExit: () => void;
  readonly onBackToRoom: () => void;
};
type LudoGameErrorBoundaryState = { readonly error: Error | null; readonly componentStack: string };

class LudoGameErrorBoundary extends Component<LudoGameErrorBoundaryProps, LudoGameErrorBoundaryState> {
  state: LudoGameErrorBoundaryState = { error: null, componentStack: '' };

  static getDerivedStateFromError(error: Error): Partial<LudoGameErrorBoundaryState> {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    this.setState({ error, componentStack: info.componentStack ?? '' });
  }

  render() {
    const { error, componentStack } = this.state;
    if (!error) return this.props.children;
    const report = [error.message, error.stack, componentStack].filter(Boolean).join('\n\n');

    return (
      <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
        <View style={styles.crashPanel}>
          <Text style={styles.crashTitle}>The Ludo screen encountered an error</Text>
          <Text selectable style={styles.crashDetails}>
            {report}
          </Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => void Share.share({ message: report })}
            style={styles.crashAction}
          >
            <Text style={styles.crashActionText}>Copy error</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={this.props.onBackToRoom} style={styles.crashActionSecondary}>
            <Text style={styles.crashActionSecondaryText}>Back to room</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }
}

export function LudoGameScreen(props: Props) {
  return (
    <LudoGameErrorBoundary onExit={props.onExit} onBackToRoom={props.onBackToRoom}>
      <LudoGameScreenContent {...props} />
    </LudoGameErrorBoundary>
  );
}
