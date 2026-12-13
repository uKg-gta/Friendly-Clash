import { Component, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as SecureStore from 'expo-secure-store';
import type { ErrorInfo, ReactNode } from 'react';
import {
  Alert,
  Animated,
  Image,
  Keyboard,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import type { LudoPublicView } from '@friendly-clash/game-core';
import type {
  LobbyView,
  RoomSocialChatMessage,
  RoomSocialInteraction,
  RoomSocialStickerId,
  ServerPayload,
} from '@friendly-clash/protocol';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { LudoBoard } from './LudoBoard';
import { getLudoBoardMode } from './ludoBoardMode.js';
import { LudoScene3D } from './LudoScene3D';
import { LudoHud } from './LudoHud';
import type { DiceRollRecord } from './diceRollHelper';
import { useVoiceChat } from './useVoiceChat';
import type { VoiceTokenPayload } from '../../lib/voice-chat-controller';
import { useReducedMotion } from '@/lib/motion';
import { STICKER_BY_ID, STICKER_PACK } from './stickers/stickerPack';

type CameraPreset = 'isometric' | 'cinematic' | 'top';
type GraphicsQuality = 'high' | 'standard';
type SceneDiagnostics = { drawCalls: number; frameTimeMs: number; graphicsQuality: GraphicsQuality };
type Props = {
  visible: boolean;
  game: LudoPublicView;
  lobby: LobbyView | null;
  turnTimer: ServerPayload<'turn_timer'> | null;
  diceRollSequence: number;
  lastDiceRoll?: DiceRollRecord | null;
  currentUserId: string;
  spectator: boolean;
  chatMessages: readonly RoomSocialChatMessage[];
  unreadChatCount: number;
  mutedUserIds: readonly string[];
  latestReaction: ServerPayload<'reaction'> | null;
  latestSticker?: ServerPayload<'sticker'> | null;
  stickerHistory?: readonly { readonly id: number; readonly payload: ServerPayload<'sticker'> }[];
  latestInteraction: ServerPayload<'interaction'> | null;
  socialError: string | null;
  onChatRead: () => void;
  onRequestVoiceToken?: () => Promise<VoiceTokenPayload>;
  onSendChat: (text: string) => boolean;
  onSendReaction: (emoji: string) => void;
  onSendSticker?: (stickerId: RoomSocialStickerId) => void;
  onSendInteraction: (targetPlayerId: string, interaction: RoomSocialInteraction) => void;
  onMuteUser: (targetUserId: string, muted: boolean) => void;
  onBlockUser: (targetUserId: string, blocked: boolean) => Promise<void>;
  onCheckBlockedUser: (targetUserId: string) => Promise<boolean>;
  soundEnabled: boolean;
  hapticsEnabled: boolean;
  onToggleSound: () => void;
  onToggleHaptics: () => void;
  onRoll: () => boolean | void;
  onMove: (tokenIndex: number) => boolean | void;
  onExit: () => void;
  onBackToRoom: () => void;
};

function LudoGameScreenContent({
  visible,
  game,
  lobby,
  turnTimer,
  diceRollSequence,
  lastDiceRoll = null,
  currentUserId,
  spectator,
  chatMessages,
  unreadChatCount,
  mutedUserIds,
  latestReaction,
  latestSticker = null,
  stickerHistory = [],
  latestInteraction,
  socialError,
  onChatRead,
  onRequestVoiceToken,
  onSendChat,
  onSendReaction,
  onSendSticker,
  onSendInteraction,
  onMuteUser,
  onBlockUser,
  onCheckBlockedUser,
  soundEnabled,
  hapticsEnabled,
  onToggleSound,
  onToggleHaptics,
  onRoll,
  onMove,
  onExit,
}: Props) {
  const [camera, setCamera] = useState<CameraPreset>('isometric');
  const [autoMoveSingle, setAutoMoveSingle] = useState(false);
  const autoMoveHandled = useRef<string | null>(null);
  const [settingsVisible, setSettingsVisible] = useState(false);
  const [chatVisible, setChatVisible] = useState(false);
  const [voiceVisible, setVoiceVisible] = useState(false);
  const voice = useVoiceChat({
    roomCode: lobby?.roomCode ?? null,
    spectator,
    fetchToken: async () => {
      if (!onRequestVoiceToken) {
        const err = new Error('Voice chat is unavailable in this room. Text chat remains available.') as Error & {
          code?: string;
        };
        err.code = 'VOICE_UNAVAILABLE';
        throw err;
      }
      return onRequestVoiceToken();
    },
  });
  const [chatDraft, setChatDraft] = useState('');
  const [chatKeyboardHeight, setChatKeyboardHeight] = useState(0);
  const chatScrollRef = useRef<ScrollView | null>(null);
  const insets = useSafeAreaInsets();
  const [quickReactionsVisible, setQuickReactionsVisible] = useState(false);
  const [fullReactionTrayVisible, setFullReactionTrayVisible] = useState(false);
  const [reactionTab, setReactionTab] = useState<'emojis' | 'stickers'>('emojis');
  const [actionTargetId, setActionTargetId] = useState<string | null>(null);
  const [blockedUserIds, setBlockedUserIds] = useState<string[]>([]);
  const [checkingBlockUserId, setCheckingBlockUserId] = useState<string | null>(null);
  const blockCheckSeqRef = useRef(0);
  useEffect(() => {
    blockCheckSeqRef.current += 1;
    setBlockedUserIds([]);
    setActionTargetId(null);
    setCheckingBlockUserId(null);
    return () => {
      blockCheckSeqRef.current += 1;
    };
  }, [lobby?.roomCode]);
  const [sceneError, setSceneError] = useState<{ message: string; stack?: string } | null>(null);
  const [sceneErrorDismissed, setSceneErrorDismissed] = useState(false);
  const [board3dEnabled, setBoard3dEnabled] = useState(false);
  const [graphicsQuality, setGraphicsQuality] = useState<GraphicsQuality>('high');
  const [sceneDiagnostics, setSceneDiagnostics] = useState<SceneDiagnostics>({
    drawCalls: 0,
    frameTimeMs: 0,
    graphicsQuality: 'high',
  });
  const [clockNow, setClockNow] = useState(Date.now());
  const reducedMotion = useReducedMotion();
  const reactionOpacity = useRef(new Animated.Value(1)).current;
  const reactionTranslateY = useRef(new Animated.Value(0)).current;
  const stickerOpacity = useRef(new Animated.Value(1)).current;
  const stickerScale = useRef(new Animated.Value(1)).current;
  const [latestChatToast, setLatestChatToast] = useState<RoomSocialChatMessage | null>(null);
  const lastSeenChatIdRef = useRef<number | null>(null);
  const chatToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const chatToastOpacity = useRef(new Animated.Value(0)).current;
  const chatToastTranslateY = useRef(new Animated.Value(-8)).current;
  useEffect(() => {
    const newest = chatMessages[chatMessages.length - 1] ?? null;
    if (!newest) {
      lastSeenChatIdRef.current = null;
      return;
    }
    if (lastSeenChatIdRef.current === null) {
      lastSeenChatIdRef.current = newest.id;
      return;
    }
    if (newest.id === lastSeenChatIdRef.current) return;
    lastSeenChatIdRef.current = newest.id;
    if (chatVisible) return;
    setLatestChatToast(newest);
    chatToastOpacity.setValue(1);
    chatToastTranslateY.setValue(0);
    if (chatToastTimerRef.current) clearTimeout(chatToastTimerRef.current);
    chatToastTimerRef.current = setTimeout(() => {
      setLatestChatToast(null);
      chatToastTimerRef.current = null;
    }, 3_200);
    if (!reducedMotion) {
      Animated.parallel([
        Animated.timing(chatToastOpacity, { toValue: 0, delay: 2_300, duration: 900, useNativeDriver: true }),
        Animated.timing(chatToastTranslateY, { toValue: -10, delay: 2_300, duration: 900, useNativeDriver: true }),
      ]).start();
    }
  }, [chatMessages, chatVisible, chatToastOpacity, chatToastTranslateY, reducedMotion]);
  useEffect(() => {
    if (chatVisible) {
      setLatestChatToast(null);
      if (chatToastTimerRef.current) {
        clearTimeout(chatToastTimerRef.current);
        chatToastTimerRef.current = null;
      }
    }
  }, [chatVisible]);
  useEffect(() => {
    if (!latestReaction) return;
    reactionOpacity.setValue(1);
    reactionTranslateY.setValue(0);
    if (reducedMotion) return;
    const animation = Animated.parallel([
      Animated.timing(reactionOpacity, { toValue: 0, delay: 1_200, duration: 1_000, useNativeDriver: true }),
      Animated.timing(reactionTranslateY, { toValue: -18, duration: 2_200, useNativeDriver: true }),
    ]);
    animation.start();
    return () => animation.stop();
  }, [latestReaction, reactionOpacity, reactionTranslateY, reducedMotion]);
  useEffect(() => {
    if (!latestSticker) return;
    stickerOpacity.setValue(1);
    if (reducedMotion) {
      stickerScale.setValue(1);
      return;
    }
    stickerScale.setValue(0.45);
    const animation = Animated.sequence([
      Animated.spring(stickerScale, { toValue: 1, friction: 6, tension: 110, useNativeDriver: true }),
      Animated.timing(stickerOpacity, { toValue: 0, delay: 1_550, duration: 500, useNativeDriver: true }),
    ]);
    animation.start();
    return () => animation.stop();
  }, [latestSticker, stickerOpacity, stickerScale, reducedMotion]);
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
    setSceneErrorDismissed(false);
    void SecureStore.setItemAsync('ludo.experimental-3d-board', String(enabled)).catch(() => undefined);
  };
  const handleSceneError = useCallback((error: Error) => {
    setSceneError({ message: error.message, stack: error.stack });
    setSceneErrorDismissed(false);
  }, []);
  const handleGraphicsQualityChange = useCallback((quality: GraphicsQuality) => {
    setGraphicsQuality(quality);
    setSceneDiagnostics((current) => ({ ...current, graphicsQuality: quality }));
  }, []);
  const handleSceneDiagnostics = useCallback(
    (diagnostics: SceneDiagnostics) => {
      setSceneDiagnostics(diagnostics);
      if (diagnostics.graphicsQuality !== graphicsQuality) setGraphicsQuality(diagnostics.graphicsQuality);
    },
    [graphicsQuality],
  );
  const players = useMemo(
    () =>
      game.players.map((player) => {
        const lobbyPlayer = lobby?.players.find((candidate) => candidate.userId === player.id);
        return {
          ...player,
          name: lobbyPlayer?.displayName ?? lobbyPlayer?.username ?? (player.id === currentUserId ? 'You' : 'Player'),
          username: lobbyPlayer?.username ?? '',
          isHost: lobbyPlayer?.userId === lobby?.hostUserId,
          connected: lobbyPlayer?.connected ?? true,
        };
      }),
    [currentUserId, game.players, lobby],
  );
  useEffect(() => {
    let active = true;
    void SecureStore.getItemAsync('ludo.auto-move-single')
      .then((value) => {
        if (active) setAutoMoveSingle(value === 'true');
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);
  const toggleAutoMoveSingle = () => {
    setAutoMoveSingle((current) => {
      const next = !current;
      void SecureStore.setItemAsync('ludo.auto-move-single', String(next)).catch(() => undefined);
      return next;
    });
  };
  useEffect(() => {
    if (!turnTimer?.enabled || turnTimer.expiresAt === null) return;
    setClockNow(Date.now());
    const interval = setInterval(() => setClockNow(Date.now()), 1000);
    return () => clearInterval(interval);
  }, [turnTimer?.enabled, turnTimer?.expiresAt]);
  const turnSecondsRemaining =
    turnTimer?.enabled && turnTimer.expiresAt !== null
      ? Math.max(0, Math.ceil((turnTimer.expiresAt - clockNow) / 1000))
      : null;
  const showTurnCountdown = Boolean(
    turnTimer?.enabled && turnTimer.playerId === game.currentPlayerId && turnSecondsRemaining !== null,
  );
  const isMyTurn = !spectator && game.currentPlayerId === currentUserId;
  const [rollPending, setRollPending] = useState(false);
  const rollTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [movePendingToken, setMovePendingToken] = useState<number | null>(null);
  const moveTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [rollRevealActive, setRollRevealActive] = useState(false);
  const rollRevealTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setRollPending(false);
    if (rollTimeoutRef.current) {
      clearTimeout(rollTimeoutRef.current);
      rollTimeoutRef.current = null;
    }
  }, [lastDiceRoll?.sequence, diceRollSequence, game.phase, game.currentPlayerId]);

  useEffect(() => {
    setMovePendingToken(null);
    if (moveTimeoutRef.current) {
      clearTimeout(moveTimeoutRef.current);
      moveTimeoutRef.current = null;
    }
  }, [game.phase, game.currentPlayerId, game.diceValue, game.players]);

  useEffect(() => {
    if (!lastDiceRoll || (!lastDiceRoll.noLegalMove && !lastDiceRoll.threeSixes)) {
      setRollRevealActive(false);
      if (rollRevealTimerRef.current) {
        clearTimeout(rollRevealTimerRef.current);
        rollRevealTimerRef.current = null;
      }
      return;
    }
    setRollRevealActive(true);
    if (rollRevealTimerRef.current) clearTimeout(rollRevealTimerRef.current);
    rollRevealTimerRef.current = setTimeout(() => {
      setRollRevealActive(false);
      rollRevealTimerRef.current = null;
    }, 1_400);
    return () => {
      if (rollRevealTimerRef.current) {
        clearTimeout(rollRevealTimerRef.current);
        rollRevealTimerRef.current = null;
      }
    };
  }, [lastDiceRoll]);

  useEffect(
    () => () => {
      if (rollTimeoutRef.current) clearTimeout(rollTimeoutRef.current);
      if (rollRevealTimerRef.current) clearTimeout(rollRevealTimerRef.current);
      if (moveTimeoutRef.current) clearTimeout(moveTimeoutRef.current);
      if (chatToastTimerRef.current) clearTimeout(chatToastTimerRef.current);
    },
    [],
  );

  const handleRoll = useCallback(() => {
    if (rollPending || !isMyTurn || game.phase !== 'awaiting_roll') return;
    const sent = onRoll();
    if (sent === false) return;
    setRollPending(true);
    if (rollTimeoutRef.current) clearTimeout(rollTimeoutRef.current);
    rollTimeoutRef.current = setTimeout(() => {
      setRollPending(false);
      rollTimeoutRef.current = null;
    }, 4_000);
  }, [game.phase, isMyTurn, onRoll, rollPending]);

  const handleMove = useCallback(
    (tokenIndex: number) => {
      if (movePendingToken !== null || !isMyTurn || game.phase !== 'awaiting_move') return;
      if (!game.legalTokenIndices.includes(tokenIndex)) return;
      const sent = onMove(tokenIndex);
      if (sent === false) return;
      setMovePendingToken(tokenIndex);
      if (moveTimeoutRef.current) clearTimeout(moveTimeoutRef.current);
      moveTimeoutRef.current = setTimeout(() => {
        setMovePendingToken(null);
        moveTimeoutRef.current = null;
      }, 3_000);
    },
    [game.legalTokenIndices, game.phase, isMyTurn, movePendingToken, onMove],
  );

  useEffect(() => {
    if (
      !autoMoveSingle ||
      spectator ||
      !isMyTurn ||
      game.phase !== 'awaiting_move' ||
      game.legalTokenIndices.length !== 1
    ) {
      if (game.phase !== 'awaiting_move') autoMoveHandled.current = null;
      return;
    }
    const tokenIndex = game.legalTokenIndices[0];
    if (tokenIndex === undefined) return;
    const key = `${game.gameId}:${game.currentPlayerId}:${game.diceValue}:${tokenIndex}`;
    if (autoMoveHandled.current === key) return;
    autoMoveHandled.current = key;
    const timer = setTimeout(() => onMove(tokenIndex), reducedMotion ? 100 : 260);
    return () => clearTimeout(timer);
  }, [
    autoMoveSingle,
    spectator,
    isMyTurn,
    game.gameId,
    game.currentPlayerId,
    game.phase,
    game.legalTokenIndices,
    game.diceValue,
    onMove,
    reducedMotion,
  ]);

  const winners = game.phase === 'finished' ? players.filter((player) => player.id === game.winnerId) : [];

  const confirmExit = () => {
    Alert.alert('Leave this match?', 'You will leave the room and return to Friendly Clash.', [
      { text: 'Stay in game', style: 'cancel' },
      { text: 'Leave match', style: 'destructive', onPress: onExit },
    ]);
  };

  useEffect(() => {
    if (chatVisible) {
      onChatRead();
      requestAnimationFrame(() => chatScrollRef.current?.scrollToEnd({ animated: true }));
    }
  }, [chatVisible, chatMessages, onChatRead]);

  useEffect(() => {
    if (!chatVisible) {
      setChatKeyboardHeight(0);
      return;
    }
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const showSub = Keyboard.addListener(showEvent, (event) => {
      const nextHeight = Math.max(0, Math.round(event.endCoordinates?.height ?? 0));
      setChatKeyboardHeight(nextHeight);
    });
    const hideSub = Keyboard.addListener(hideEvent, () => {
      setChatKeyboardHeight(0);
    });
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, [chatVisible]);

  const openPlayerActions = (playerId: string) => {
    const seq = ++blockCheckSeqRef.current;
    setActionTargetId(playerId);
    setCheckingBlockUserId(playerId);
    void onCheckBlockedUser(playerId)
      .then((blocked) => {
        if (blockCheckSeqRef.current !== seq) return;
        setBlockedUserIds((current) =>
          blocked ? [...new Set([...current, playerId])] : current.filter((id) => id !== playerId),
        );
      })
      .catch((error) => {
        if (blockCheckSeqRef.current !== seq) return;
        Alert.alert('Privacy status unavailable', error instanceof Error ? error.message : 'Try again.');
      })
      .finally(() => {
        if (blockCheckSeqRef.current === seq) setCheckingBlockUserId(null);
      });
  };

  const normalizeChatDraft = (value: string) =>
    Array.from(value.replaceAll('\n', ' ').replaceAll('\r', ' ').replaceAll('\t', ' ')).slice(0, 200).join('');

  const chatTimeline = useMemo(() => {
    const textItems = chatMessages.map((message) => ({
      kind: 'chat' as const,
      key: `chat-${message.id}`,
      sentAt: message.sentAt,
      message,
    }));
    const stickerItems = stickerHistory.map((entry) => ({
      kind: 'sticker' as const,
      key: `sticker-${entry.id}`,
      sentAt: entry.payload.sentAt,
      sticker: entry.payload,
    }));
    return [...textItems, ...stickerItems].sort((a, b) => a.sentAt - b.sentAt);
  }, [chatMessages, stickerHistory]);

  const sendChatDraft = () => {
    const text = normalizeChatDraft(chatDraft).trim();
    if (!text) return;
    if (onSendChat(text)) {
      setChatDraft('');
    }
  };

  const quickReactions = ['👍', '❤️', '😂', '🔥', '👏'];
  const allReactions = [
    '👍',
    '❤️',
    '😂',
    '😮',
    '😢',
    '🔥',
    '👏',
    '🎉',
    '🤔',
    '😎',
    '😡',
    '🙏',
    '💯',
    '👀',
    '🙌',
    '😴',
    '🥳',
    '😭',
    '🤝',
    '💪',
    '⭐',
    '😜',
    '🤦',
    '💀',
  ];

  return (
    <Modal
      visible={visible}
      animationType="fade"
      presentationStyle="fullScreen"
      statusBarTranslucent
      onRequestClose={confirmExit}
    >
      <StatusBar hidden />
      <View
        style={[
          styles.safe,
          {
            paddingTop: Math.max(8, insets.top),
            paddingBottom: Math.max(8, insets.bottom),
          },
        ]}
      >
        <View style={styles.screenContent}>
          <View style={styles.header}>
            <View style={styles.statusPill}>
              <View style={styles.statusDot} />
              <Text style={styles.statusText}>
                {game.phase === 'finished' ? 'MATCH COMPLETE' : spectator ? 'SPECTATING' : 'LUDO'}
              </Text>
            </View>
            <View style={styles.headerActions}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Leave match"
                onPress={confirmExit}
                style={styles.headerIconButton}
              >
                <Text style={styles.headerExitIcon}>✕</Text>
              </Pressable>
            </View>
          </View>

          <View style={styles.boardStage}>
            {getLudoBoardMode(sceneError, board3dEnabled) === '2d-fallback' ? (
              <>
                <View style={styles.fallbackBoard}>
                  <LudoBoard
                    game={game}
                    currentUserId={currentUserId}
                    spectator={spectator}
                    reducedMotion={reducedMotion}
                    lastDiceRoll={lastDiceRoll}
                    rollPending={rollPending}
                    onTokenPress={handleMove}
                  />
                </View>
                {(sceneError || !board3dEnabled) && !sceneErrorDismissed ? (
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
                      onPress={() => setSceneErrorDismissed(true)}
                      style={styles.bannerDismiss}
                    >
                      <Text style={styles.sceneFallbackShareText}>Dismiss</Text>
                    </Pressable>
                  </View>
                ) : null}
              </>
            ) : (
              <LudoScene3D
                game={game}
                diceRollSequence={diceRollSequence}
                lastDiceRoll={lastDiceRoll}
                cameraPreset={camera}
                onTokenPress={handleMove}
                onError={handleSceneError}
                graphicsQuality={graphicsQuality}
                onGraphicsQualityChange={handleGraphicsQualityChange}
                onDiagnostics={handleSceneDiagnostics}
              />
            )}
            {latestReaction ? (
              <Animated.View
                pointerEvents="none"
                style={[
                  styles.reactionToast,
                  { opacity: reactionOpacity, transform: [{ translateY: reactionTranslateY }] },
                ]}
              >
                <Text style={styles.reactionToastText}>
                  {latestReaction.senderName} {latestReaction.emoji}
                </Text>
              </Animated.View>
            ) : null}
            {latestSticker && STICKER_BY_ID[latestSticker.stickerId] ? (
              <Animated.View
                pointerEvents="none"
                style={[styles.stickerToast, { opacity: stickerOpacity, transform: [{ scale: stickerScale }] }]}
              >
                <Image
                  source={{ uri: STICKER_BY_ID[latestSticker.stickerId].uri }}
                  accessibilityLabel={STICKER_BY_ID[latestSticker.stickerId].label}
                  resizeMode="contain"
                  style={styles.stickerToastImage}
                />
                <View style={styles.stickerToastBadge}>
                  <Text style={styles.stickerToastSender}>
                    {latestSticker.senderId === currentUserId ? 'You' : latestSticker.senderName}
                  </Text>
                </View>
              </Animated.View>
            ) : null}
            {latestChatToast ? (
              <Animated.View
                pointerEvents="none"
                style={[
                  styles.chatToast,
                  latestReaction && styles.chatToastBelowReaction,
                  { opacity: chatToastOpacity, transform: [{ translateY: chatToastTranslateY }] },
                ]}
              >
                <Text numberOfLines={2} style={styles.chatToastText}>
                  <Text style={styles.chatToastSender}>
                    {latestChatToast.senderId === currentUserId ? 'You' : latestChatToast.senderName}:{' '}
                  </Text>
                  {latestChatToast.text}
                </Text>
              </Animated.View>
            ) : null}
            {latestInteraction ? (
              <View pointerEvents="none" style={styles.interactionToast}>
                <Text style={styles.interactionToastText}>
                  {latestInteraction.senderName} {latestInteraction.interaction}
                </Text>
              </View>
            ) : null}
            {socialError ? (
              <View accessibilityRole="alert" style={styles.socialErrorToast}>
                <Text style={styles.socialErrorToastText}>{socialError}</Text>
              </View>
            ) : null}
            <LudoHud
              game={game}
              players={players}
              currentUserId={currentUserId}
              spectator={spectator}
              turnSecondsRemaining={turnSecondsRemaining}
              turnTimerSeconds={lobby?.turnTimerSeconds ?? 60}
              showTurnCountdown={showTurnCountdown}
              legalMoveDockVisible={game.phase === 'awaiting_move' && isMyTurn}
              rotateForViewerSeat={getLudoBoardMode(sceneError, board3dEnabled) === '3d'}
              camera={camera}
              onCameraChange={setCamera}
              lastDiceRoll={lastDiceRoll}
              rollRevealActive={rollRevealActive}
              rollPending={rollPending}
              onRoll={handleRoll}
              onPlayerLongPress={openPlayerActions}
              socialEnabled={game.phase !== 'finished'}
              speakingUserIds={voice.state.speakingUserIds}
            />
            {game.phase === 'awaiting_move' && isMyTurn ? (
              <View style={styles.legalMoveDock} pointerEvents="box-none">
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.accessibleMoves}
                >
                  {game.legalTokenIndices.map((tokenIndex) => (
                    <Pressable
                      key={tokenIndex}
                      disabled={movePendingToken !== null}
                      onPress={() => handleMove(tokenIndex)}
                      style={[styles.accessibleMove, movePendingToken === tokenIndex && styles.accessibleMovePending]}
                    >
                      <Text style={styles.accessibleMoveText}>
                        {movePendingToken === tokenIndex ? `TOKEN ${tokenIndex + 1} · …` : `TOKEN ${tokenIndex + 1}`}
                      </Text>
                    </Pressable>
                  ))}
                </ScrollView>
              </View>
            ) : null}
          </View>

          {game.phase !== 'finished' ? (
            <>
              {quickReactionsVisible ? (
                <View style={styles.reactionTray}>
                  <View style={styles.reactionTabRow}>
                    <Pressable
                      accessibilityRole="tab"
                      accessibilityState={{ selected: reactionTab === 'emojis' }}
                      onPress={() => setReactionTab('emojis')}
                      style={[styles.reactionTab, reactionTab === 'emojis' && styles.reactionTabActive]}
                    >
                      <Text style={[styles.reactionTabText, reactionTab === 'emojis' && styles.reactionTabTextActive]}>
                        EMOJIS
                      </Text>
                    </Pressable>
                    <Pressable
                      accessibilityRole="tab"
                      accessibilityState={{ selected: reactionTab === 'stickers' }}
                      onPress={() => setReactionTab('stickers')}
                      style={[styles.reactionTab, reactionTab === 'stickers' && styles.reactionTabActive]}
                    >
                      <Text
                        style={[styles.reactionTabText, reactionTab === 'stickers' && styles.reactionTabTextActive]}
                      >
                        STICKERS
                      </Text>
                    </Pressable>
                  </View>
                  {reactionTab === 'emojis' ? (
                    <View style={styles.quickReactionBar}>
                      {(fullReactionTrayVisible ? allReactions : quickReactions).map((emoji) => (
                        <Pressable
                          key={emoji}
                          accessibilityRole="button"
                          accessibilityLabel={`Send reaction ${emoji}`}
                          onPress={() => {
                            onSendReaction(emoji);
                            setQuickReactionsVisible(false);
                            setFullReactionTrayVisible(false);
                          }}
                          style={styles.reactionChoice}
                        >
                          <Text style={styles.reactionEmoji}>{emoji}</Text>
                        </Pressable>
                      ))}
                    </View>
                  ) : (
                    <View style={styles.stickerGrid}>
                      {STICKER_PACK.map((sticker) => (
                        <Pressable
                          key={sticker.id}
                          accessibilityRole="button"
                          accessibilityLabel={`Send sticker ${sticker.label}`}
                          onPress={() => {
                            onSendSticker?.(sticker.id);
                            setQuickReactionsVisible(false);
                            setFullReactionTrayVisible(false);
                          }}
                          style={styles.stickerChoice}
                        >
                          <Image source={{ uri: sticker.uri }} resizeMode="contain" style={styles.stickerChoiceImage} />
                        </Pressable>
                      ))}
                    </View>
                  )}
                </View>
              ) : null}
              {voice.state.status === 'connected' && voice.state.canPublish && voice.state.mode === 'push_to_talk' ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Hold to talk"
                  disabled={voice.state.muted}
                  onPressIn={() => {
                    void voice.setPushToTalkActive(true);
                  }}
                  onPressOut={() => {
                    void voice.setPushToTalkActive(false);
                  }}
                  style={[
                    styles.pttPill,
                    voice.state.pushToTalkActive && styles.pttPillLive,
                    voice.state.muted && styles.pttPillMuted,
                  ]}
                >
                  <Text style={styles.pttPillText}>
                    {voice.state.muted
                      ? 'Mic muted — tap VOICE to unmute'
                      : voice.state.pushToTalkActive
                        ? '🎙 Transmitting… release to mute'
                        : '🎙 Hold to talk'}
                  </Text>
                </Pressable>
              ) : null}
              <View style={styles.socialBar}>
                <Pressable accessibilityRole="button" style={styles.socialButton} onPress={() => setChatVisible(true)}>
                  <View>
                    <Text style={styles.socialGlyph}>🗨</Text>
                    {unreadChatCount > 0 ? (
                      <View style={styles.unreadBadge}>
                        <Text style={styles.unreadBadgeText}>{unreadChatCount > 9 ? '9+' : unreadChatCount}</Text>
                      </View>
                    ) : null}
                  </View>
                  <Text style={styles.socialLabel}>CHAT</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  style={styles.socialButton}
                  onPress={() => {
                    setQuickReactionsVisible((value) => !value);
                    setFullReactionTrayVisible(false);
                  }}
                  onLongPress={() => {
                    setQuickReactionsVisible(true);
                    setFullReactionTrayVisible(true);
                  }}
                >
                  <Text style={styles.socialGlyph}>☺</Text>
                  <Text style={styles.socialLabel}>REACT</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Voice chat, ${voice.state.status}`}
                  style={[styles.socialButton, voice.state.status === 'connected' && styles.voiceButtonActive]}
                  onPress={() => setVoiceVisible(true)}
                >
                  <Text style={styles.socialGlyph}>{voice.state.muted ? '🔇' : '🎙'}</Text>
                  <Text style={styles.socialLabel}>
                    {voice.state.status === 'connected'
                      ? voice.state.muted
                        ? 'MUTED'
                        : 'LIVE'
                      : voice.state.status === 'reconnecting'
                        ? 'SYNC'
                        : 'VOICE'}
                  </Text>
                </Pressable>
                <Pressable style={styles.socialButton} onPress={() => setSettingsVisible(true)}>
                  <Text style={styles.socialGlyph}>⋯</Text>
                  <Text style={styles.socialLabel}>MORE</Text>
                </Pressable>
              </View>
            </>
          ) : null}
        </View>

        {voiceVisible && game.phase !== 'finished' ? (
          <View style={styles.overlayBackdrop}>
            <Pressable style={StyleSheet.absoluteFill} onPress={() => setVoiceVisible(false)} />
            <View style={styles.playerActionPanel}>
              <View style={styles.settingsHandle} />
              <Text style={styles.settingsTitle}>Room Voice Chat</Text>
              <Text style={styles.voiceStatusMeta}>
                Status:{' '}
                {voice.state.status === 'connected'
                  ? 'Connected'
                  : voice.state.status === 'connecting'
                    ? 'Connecting…'
                    : voice.state.status === 'reconnecting'
                      ? 'Reconnecting…'
                      : voice.state.status === 'permission_denied'
                        ? 'Microphone permission denied'
                        : voice.state.status === 'unavailable'
                          ? 'Unavailable (text chat active)'
                          : voice.state.status === 'error'
                            ? 'Connection error'
                            : 'Off'}
              </Text>
              {voice.state.statusMessage ? <Text style={styles.voiceNotice}>{voice.state.statusMessage}</Text> : null}
              <View style={styles.voiceActionRow}>
                {voice.state.status === 'connected' || voice.state.status === 'reconnecting' ? (
                  <Pressable
                    accessibilityRole="button"
                    style={styles.playerActionButton}
                    onPress={() => {
                      void voice.leave();
                    }}
                  >
                    <Text style={styles.playerActionText}>LEAVE VOICE</Text>
                  </Pressable>
                ) : (
                  <Pressable
                    accessibilityRole="button"
                    style={[styles.playerActionButton, styles.voiceJoinButton]}
                    onPress={() => {
                      void voice.join();
                    }}
                  >
                    <Text style={styles.voiceJoinText}>{spectator ? 'JOIN LISTEN-ONLY' : 'JOIN VOICE'}</Text>
                  </Pressable>
                )}
                {voice.state.status === 'connected' && voice.state.canPublish ? (
                  <Pressable
                    accessibilityRole="button"
                    style={styles.playerActionButton}
                    onPress={() => {
                      void voice.toggleMute();
                    }}
                  >
                    <Text style={styles.playerActionText}>{voice.state.muted ? 'UNMUTE MIC' : 'MUTE MIC'}</Text>
                  </Pressable>
                ) : null}
              </View>
              {voice.state.canPublish ? (
                <>
                  <Text style={styles.settingsLabel}>INPUT MODE</Text>
                  <View style={styles.voiceActionRow}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityState={{ selected: voice.state.mode === 'push_to_talk' }}
                      style={[
                        styles.playerActionButton,
                        voice.state.mode === 'push_to_talk' && styles.voiceModeSelected,
                      ]}
                      onPress={() => {
                        void voice.setMode('push_to_talk');
                      }}
                    >
                      <Text style={styles.playerActionText}>PUSH TO TALK</Text>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityState={{ selected: voice.state.mode === 'open_mic' }}
                      style={[styles.playerActionButton, voice.state.mode === 'open_mic' && styles.voiceModeSelected]}
                      onPress={() => {
                        void voice.setMode('open_mic');
                      }}
                    >
                      <Text style={styles.playerActionText}>OPEN MIC</Text>
                    </Pressable>
                  </View>
                </>
              ) : (
                <Text style={styles.voiceNotice}>Spectators can listen to room voice; microphone is disabled.</Text>
              )}
              {voice.state.speakingUserIds.length > 0 ? (
                <Text style={styles.voiceSpeakers}>
                  Speaking:{' '}
                  {voice.state.speakingUserIds
                    .map((id) => players.find((p) => p.id === id)?.name ?? 'Player')
                    .join(', ')}
                </Text>
              ) : null}
            </View>
          </View>
        ) : null}

        {actionTargetId !== null && game.phase !== 'finished' ? (
          <View style={styles.overlayBackdrop}>
            <Pressable style={StyleSheet.absoluteFill} onPress={() => setActionTargetId(null)} />
            <View style={styles.playerActionPanel}>
              <View style={styles.settingsHandle} />
              <Text style={styles.settingsTitle}>
                {players.find((player) => player.id === actionTargetId)?.name ?? 'Player'}
              </Text>
              {!spectator ? (
                <>
                  <Text style={styles.settingsLabel}>SEND INTERACTION</Text>
                  <View style={styles.playerActionGrid}>
                    {(['wave', 'nudge', 'cheer', 'taunt'] as const).map((interaction) => (
                      <Pressable
                        key={interaction}
                        accessibilityRole="button"
                        onPress={() => {
                          if (actionTargetId) onSendInteraction(actionTargetId, interaction);
                          setActionTargetId(null);
                        }}
                        style={styles.playerActionButton}
                      >
                        <Text style={styles.playerActionText}>{interaction.toUpperCase()}</Text>
                      </Pressable>
                    ))}
                  </View>
                </>
              ) : null}
              <Pressable
                accessibilityRole="button"
                style={styles.playerActionButton}
                onPress={() => {
                  if (!actionTargetId) return;
                  onMuteUser(actionTargetId, !mutedUserIds.includes(actionTargetId));
                }}
              >
                <Text style={styles.playerActionText}>
                  {mutedUserIds.includes(actionTargetId ?? '') ? 'UNMUTE' : 'MUTE'}
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                disabled={checkingBlockUserId === actionTargetId}
                style={[styles.playerActionButton, checkingBlockUserId === actionTargetId && { opacity: 0.5 }]}
                onPress={() => {
                  if (!actionTargetId || checkingBlockUserId === actionTargetId) return;
                  const blocked = !blockedUserIds.includes(actionTargetId);
                  void onBlockUser(actionTargetId, blocked)
                    .then(() => {
                      setBlockedUserIds((current) =>
                        blocked ? [...current, actionTargetId] : current.filter((id) => id !== actionTargetId),
                      );
                    })
                    .catch((error) =>
                      Alert.alert('Privacy setting not changed', error instanceof Error ? error.message : 'Try again.'),
                    );
                }}
              >
                <Text style={styles.playerActionText}>
                  {checkingBlockUserId === actionTargetId
                    ? 'CHECKING…'
                    : blockedUserIds.includes(actionTargetId ?? '')
                      ? 'UNBLOCK'
                      : 'BLOCK'}
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={() => setActionTargetId(null)}
                style={styles.playerActionButton}
              >
                <Text style={styles.playerActionText}>CLOSE</Text>
              </Pressable>
            </View>
          </View>
        ) : null}

        <Modal
          visible={chatVisible && game.phase !== 'finished'}
          animationType="slide"
          transparent
          statusBarTranslucent
          onRequestClose={() => setChatVisible(false)}
        >
          <View style={[styles.chatBackdrop, { paddingBottom: chatKeyboardHeight }]}>
            <Pressable style={StyleSheet.absoluteFill} onPress={() => setChatVisible(false)} />
            <View
              style={[
                styles.chatPanel,
                { paddingBottom: chatKeyboardHeight > 0 ? 14 : Math.max(24, insets.bottom + 12) },
              ]}
            >
              <View style={styles.settingsHandle} />
              <View style={styles.settingsHeader}>
                <Text style={styles.settingsTitle}>Room chat</Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Close chat"
                  onPress={() => setChatVisible(false)}
                  style={styles.chatClose}
                >
                  <Text style={styles.settingsClose}>✕</Text>
                </Pressable>
              </View>
              {socialError ? (
                <Text accessibilityRole="alert" style={styles.chatError}>
                  {socialError}
                </Text>
              ) : null}
              <ScrollView
                ref={chatScrollRef}
                style={styles.chatHistory}
                contentContainerStyle={styles.chatHistoryContent}
                keyboardShouldPersistTaps="handled"
                keyboardDismissMode="on-drag"
              >
                {chatTimeline.length === 0 ? <Text style={styles.chatEmpty}>Say hello to your friends.</Text> : null}
                {chatTimeline.map((item) =>
                  item.kind === 'chat' ? (
                    <View key={item.key} style={styles.chatMessage}>
                      <Text style={styles.chatSender}>
                        {item.message.senderId === currentUserId ? 'You' : item.message.senderName}
                      </Text>
                      <Text style={styles.chatText}>{item.message.text}</Text>
                    </View>
                  ) : (
                    <View key={item.key} style={styles.chatMessage}>
                      <Text style={styles.chatSender}>
                        {item.sticker.senderId === currentUserId ? 'You' : item.sticker.senderName}
                      </Text>
                      {STICKER_BY_ID[item.sticker.stickerId] ? (
                        <Image
                          source={{ uri: STICKER_BY_ID[item.sticker.stickerId].uri }}
                          accessibilityLabel={STICKER_BY_ID[item.sticker.stickerId].label}
                          resizeMode="contain"
                          style={styles.chatStickerImage}
                        />
                      ) : null}
                    </View>
                  ),
                )}
              </ScrollView>
              {!spectator && game.phase !== 'finished' ? (
                <View style={styles.chatComposer}>
                  <TextInput
                    value={chatDraft}
                    onChangeText={setChatDraft}
                    maxLength={200}
                    placeholder="Message your room…"
                    placeholderTextColor="#8490a6"
                    returnKeyType="send"
                    blurOnSubmit={false}
                    onSubmitEditing={sendChatDraft}
                    style={styles.chatInput}
                    accessibilityLabel="Chat message"
                  />
                  <Pressable
                    accessibilityRole="button"
                    onPress={sendChatDraft}
                    disabled={!chatDraft.trim()}
                    style={styles.chatSend}
                  >
                    <Text style={styles.chatSendText}>SEND</Text>
                  </Pressable>
                </View>
              ) : null}
            </View>
          </View>
        </Modal>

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
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Close game settings"
                  onPress={() => setSettingsVisible(false)}
                  style={styles.settingsCloseButton}
                >
                  <Text style={styles.settingsClose}>✕</Text>
                </Pressable>
              </View>
              <ScrollView
                style={styles.settingsScroll}
                contentContainerStyle={styles.settingsContent}
                showsVerticalScrollIndicator={false}
              >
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
                <Text style={styles.settingsLabel}>MOVEMENT</Text>
                <View style={styles.settingRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.settingTitle}>Auto-1</Text>
                    <Text style={styles.settingSubtitle}>
                      Automatically move when exactly one legal pawn is available. The server still validates the move.
                    </Text>
                  </View>
                  <Pressable
                    accessibilityRole="switch"
                    accessibilityState={{ checked: autoMoveSingle }}
                    onPress={toggleAutoMoveSingle}
                    style={[styles.toggle, autoMoveSingle && styles.toggleOn]}
                  >
                    <View style={[styles.toggleKnob, autoMoveSingle && styles.toggleKnobOn]} />
                  </Pressable>
                </View>
                <Text style={styles.settingsLabel}>GRAPHICS</Text>
                <View style={styles.cameraOptions}>
                  {(['high', 'standard'] as const).map((quality) => (
                    <Pressable
                      key={quality}
                      accessibilityRole="button"
                      accessibilityState={{ selected: graphicsQuality === quality }}
                      onPress={() => setGraphicsQuality(quality)}
                      style={[styles.cameraOption, graphicsQuality === quality && styles.cameraOptionSelected]}
                    >
                      <Text
                        style={[
                          styles.cameraOptionText,
                          graphicsQuality === quality && styles.cameraOptionTextSelected,
                        ]}
                      >
                        {quality === 'high' ? 'High · Shadows' : 'Standard · No shadows'}
                      </Text>
                    </Pressable>
                  ))}
                </View>
                <View style={styles.settingRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.settingTitle}>Diagnostics</Text>
                    <Text style={styles.settingSubtitle}>
                      {sceneDiagnostics.drawCalls} draw calls · {sceneDiagnostics.frameTimeMs.toFixed(1)} ms average
                      render
                    </Text>
                    <Text style={styles.settingSubtitle}>
                      High drops to Standard if average render time exceeds 28 ms for 3 seconds.
                    </Text>
                  </View>
                  <Text style={styles.settingActive}>{graphicsQuality.toUpperCase()}</Text>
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
              </ScrollView>
              <Pressable onPress={confirmExit} style={styles.leaveButton}>
                <Text style={styles.leaveButtonText}>Leave match</Text>
              </Pressable>
            </View>
          </View>
        ) : null}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#05070E', paddingHorizontal: 12, paddingTop: 2 },
  screenContent: { flex: 1, gap: 8 },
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
  header: { height: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  statusPill: {
    height: 28,
    paddingHorizontal: 11,
    borderRadius: 14,
    backgroundColor: '#111725',
    borderWidth: 1,
    borderColor: '#293449',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  statusDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#E6BC5C' },
  statusText: {
    color: '#E6BC5C',
    fontSize: 11,
    fontWeight: '900',
    letterSpacing: 1.3,
    fontFamily: 'sans-serif-condensed',
  },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  headerIconButton: {
    width: 48,
    height: 48,
    borderRadius: 18,
    backgroundColor: '#111725',
    borderWidth: 1,
    borderColor: '#273247',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerIcon: { color: '#E6BC5C', fontSize: 17, fontWeight: '800' },
  headerExitIcon: { color: '#aab4c8', fontSize: 17, fontWeight: '800' },
  playerStrip: { flexDirection: 'row', gap: 7, minHeight: 48, maxHeight: 54 },
  playerCard: {
    flex: 1,
    minWidth: 0,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#202a3c',
    backgroundColor: '#0d1320',
    paddingHorizontal: 6,
    paddingVertical: 5,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  avatar: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: '#07101b', fontSize: 11, fontWeight: '900' },
  playerInfo: { flex: 1, minWidth: 0, gap: 2 },
  playerName: { color: '#EAF0FC', fontSize: 11, fontWeight: '800' },
  playerMeta: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  colorDot: { width: 6, height: 6, borderRadius: 3 },
  playerState: { color: '#8793aa', fontSize: 11, letterSpacing: 0.7, fontWeight: '800' },
  offlineState: { color: '#F18C95' },
  turnCountdown: { color: '#E6BC5C', fontSize: 11, fontWeight: '900' },
  activeDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#E6BC5C' },
  opponentRoll: {
    width: 23,
    height: 23,
    borderRadius: 8,
    backgroundColor: '#201d15',
    borderWidth: 1,
    borderColor: '#8d7542',
    alignItems: 'center',
    justifyContent: 'center',
  },
  opponentRollText: { color: '#F4D58D', fontSize: 12, fontWeight: '900' },
  boardStage: {
    flex: 1,
    width: '100%',
    minHeight: 260,
    position: 'relative',
    overflow: 'hidden',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#1d293b',
    backgroundColor: '#05070E',
  },
  fallbackBoard: { flex: 1, width: '100%', alignItems: 'center', justifyContent: 'center' },
  sceneErrorBanner: {
    position: 'absolute',
    top: 7,
    left: 7,
    right: 7,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: '#8a4850',
    backgroundColor: 'rgba(17,23,37,0.96)',
    zIndex: 6,
  },
  bannerDismiss: {
    minWidth: 48,
    minHeight: 48,
    paddingHorizontal: 8,
    paddingVertical: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sceneFallbackTitle: { flex: 1, color: '#F4F6FF', fontSize: 11, fontWeight: '900' },
  sceneFallbackRetry: {
    minHeight: 48,
    minWidth: 72,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#E6BC5C',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
  },
  sceneFallbackRetryText: { color: '#18140b', fontSize: 11, fontWeight: '900' },
  sceneFallbackShareText: { color: '#F4F6FF', fontSize: 11, fontWeight: '800' },
  legalMoveDock: {
    position: 'absolute',
    left: 7,
    right: 7,
    bottom: 7,
    minHeight: 37,
    justifyContent: 'center',
    paddingHorizontal: 7,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(230,188,92,0.4)',
    backgroundColor: 'rgba(5,7,14,0.84)',
    zIndex: 5,
  },
  accessibleMoves: { flexDirection: 'row', alignItems: 'center', gap: 7, paddingVertical: 4 },
  accessibleMove: {
    minWidth: 64,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#75613a',
    backgroundColor: '#201d15',
  },
  accessibleMovePending: { borderColor: '#F2C14E', backgroundColor: '#2E2716', opacity: 0.85 },
  accessibleMoveText: { color: '#E6BC5C', fontSize: 11, fontWeight: '900', letterSpacing: 0.7 },
  localPlayerCard: {
    minHeight: 61,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#202b3e',
    backgroundColor: '#0d1421',
    paddingHorizontal: 9,
    paddingVertical: 7,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  localAvatar: { width: 38, height: 38, borderRadius: 19 },
  localPlayerName: { color: '#F4F6FF', fontSize: 12, fontWeight: '800' },
  youTag: { color: '#9ca7bd', fontSize: 11, fontWeight: '700' },
  localPlayerMeta: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 2 },
  yourTurnBadge: { color: '#E6BC5C', fontSize: 11, fontWeight: '900', letterSpacing: 0.8 },
  localPlayerState: { color: '#9AA6BD', fontSize: 11 },
  diceResult: {
    minWidth: 60,
    height: 56,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#354158',
    backgroundColor: '#111a29',
    alignItems: 'center',
    justifyContent: 'center',
  },
  diceResultSix: { borderColor: '#E6BC5C', backgroundColor: '#272418' },
  diceResultLabel: { color: '#8b97ad', fontSize: 11, letterSpacing: 0.8, fontWeight: '800' },
  diceResultValue: { color: '#E6BC5C', fontSize: 24, fontWeight: '900' },
  rollButton: {
    minWidth: 92,
    height: 48,
    paddingHorizontal: 11,
    borderRadius: 12,
    backgroundColor: '#E6BC5C',
    borderWidth: 1,
    borderColor: '#f5d78f',
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 5,
  },
  rollButtonGlyph: { color: '#17130a', fontSize: 17 },
  rollButtonText: { color: '#17130a', fontSize: 11, fontWeight: '900', letterSpacing: 1 },
  socialBar: {
    height: 56,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    borderTopWidth: 1,
    borderTopColor: '#182234',
  },
  socialButton: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 1, minHeight: 48 },
  socialGlyph: { color: '#E6BC5C', fontSize: 19, fontWeight: '700', lineHeight: 24 },
  socialLabel: { color: '#7f8aa1', fontSize: 11, letterSpacing: 1, fontWeight: '800' },
  interactionToast: {
    position: 'absolute',
    top: 102,
    alignSelf: 'center',
    zIndex: 8,
    backgroundColor: 'rgba(16,23,37,0.96)',
    borderWidth: 1,
    borderColor: '#536b93',
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  interactionToastText: { color: '#e2ebff', fontSize: 13, fontWeight: '800', textTransform: 'capitalize' },
  socialErrorToast: {
    position: 'absolute',
    top: 146,
    alignSelf: 'center',
    zIndex: 9,
    maxWidth: '92%',
    backgroundColor: '#351b22',
    borderWidth: 1,
    borderColor: '#9b4650',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  socialErrorToastText: { color: '#ffd8dc', fontSize: 12, fontWeight: '700', textAlign: 'center' },
  reactionToast: {
    position: 'absolute',
    top: 58,
    alignSelf: 'center',
    zIndex: 8,
    backgroundColor: 'rgba(16,23,37,0.96)',
    borderWidth: 1,
    borderColor: '#9c783a',
    borderRadius: 18,
    paddingHorizontal: 16,
    paddingVertical: 9,
  },
  reactionToastText: { color: '#F8E5B0', fontSize: 14, fontWeight: '800' },
  chatToast: {
    position: 'absolute',
    top: 58,
    alignSelf: 'center',
    maxWidth: '88%',
    zIndex: 8,
    backgroundColor: 'rgba(13,20,38,0.96)',
    borderWidth: 1,
    borderColor: '#4A5F8A',
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  chatToastBelowReaction: { top: 102 },
  chatToastSender: { color: '#F2C14E', fontWeight: '900' },
  chatToastText: { color: '#F4F6FF', fontSize: 13, fontWeight: '600', lineHeight: 18 },
  quickReactionBar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 7,
    backgroundColor: '#101725',
    borderTopWidth: 1,
    borderColor: '#29354a',
  },
  reactionChoice: {
    minWidth: 48,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
    backgroundColor: '#1b2638',
  },
  reactionEmoji: { fontSize: 23 },
  reactionTray: {
    backgroundColor: '#101725',
    borderTopWidth: 1,
    borderColor: '#29354a',
    paddingTop: 6,
  },
  reactionTabRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingBottom: 6,
  },
  reactionTab: {
    paddingHorizontal: 14,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: '#162033',
    borderWidth: 1,
    borderColor: '#29354a',
  },
  reactionTabActive: {
    backgroundColor: 'rgba(230,188,92,0.16)',
    borderColor: '#E6BC5C',
  },
  reactionTabText: { color: '#9BA8C2', fontSize: 11, fontWeight: '800', letterSpacing: 1 },
  reactionTabTextActive: { color: '#F8E5B0' },
  stickerGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 10,
    paddingBottom: 10,
  },
  stickerChoice: {
    width: '22%',
    aspectRatio: 1,
    maxWidth: 82,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
    backgroundColor: '#162033',
    borderWidth: 1,
    borderColor: 'rgba(230,188,92,0.28)',
    padding: 4,
  },
  stickerChoiceImage: { width: '100%', height: '100%' },
  stickerToast: {
    position: 'absolute',
    top: 72,
    alignSelf: 'center',
    alignItems: 'center',
    zIndex: 9,
  },
  stickerToastImage: { width: 136, height: 136 },
  stickerToastBadge: {
    marginTop: 2,
    backgroundColor: 'rgba(11,16,32,0.92)',
    borderWidth: 1,
    borderColor: '#9c783a',
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 3,
  },
  stickerToastSender: { color: '#F8E5B0', fontSize: 12, fontWeight: '800' },
  chatStickerImage: { width: 92, height: 92, marginTop: 4 },
  unreadBadge: {
    position: 'absolute',
    right: -9,
    top: -5,
    minWidth: 17,
    height: 17,
    borderRadius: 9,
    backgroundColor: '#E6BC5C',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
  },
  unreadBadgeText: { color: '#18140b', fontSize: 10, fontWeight: '900' },
  playerActionPanel: {
    backgroundColor: '#101725',
    borderRadius: 24,
    borderWidth: 1,
    borderColor: '#29354a',
    margin: 24,
    padding: 20,
    gap: 12,
  },
  playerActionGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  playerActionButton: {
    minWidth: 48,
    minHeight: 48,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#354158',
    backgroundColor: '#172235',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  playerActionText: { color: '#E6BC5C', fontSize: 11, fontWeight: '900', letterSpacing: 0.5 },
  chatError: {
    color: '#ffd8dc',
    backgroundColor: '#351b22',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
    fontSize: 12,
    fontWeight: '700',
  },
  overlayBackdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0,0,0,0.55)',
    justifyContent: 'flex-end',
    zIndex: 12,
  },
  chatBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' },
  chatPanel: {
    height: '72%',
    backgroundColor: '#101725',
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    borderWidth: 1,
    borderColor: '#29354a',
    padding: 18,
    paddingBottom: 24,
    gap: 12,
  },
  chatClose: { minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  chatHistory: { flex: 1 },
  chatHistoryContent: { gap: 10, paddingVertical: 8 },
  chatEmpty: { color: '#9BA7BC', fontSize: 14, textAlign: 'center', marginTop: 24 },
  chatMessage: {
    backgroundColor: '#172235',
    borderRadius: 12,
    padding: 11,
    gap: 3,
    alignSelf: 'flex-start',
    maxWidth: '92%',
  },
  chatSender: { color: '#E6BC5C', fontSize: 11, fontWeight: '800' },
  chatText: { color: '#F4F6FF', fontSize: 14, lineHeight: 20 },
  chatComposer: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  chatInput: {
    flex: 1,
    minHeight: 48,
    maxHeight: 100,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#354158',
    backgroundColor: '#0b111d',
    color: '#F4F6FF',
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
  chatSend: {
    minWidth: 64,
    minHeight: 48,
    borderRadius: 12,
    backgroundColor: '#E6BC5C',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
  },
  chatSendText: { color: '#18140b', fontSize: 11, fontWeight: '900' },
  resultOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(3,5,10,0.88)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    zIndex: 10,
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
  resultEyebrow: { color: '#E6BC5C', fontSize: 11, letterSpacing: 2.5, fontWeight: '900' },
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
  resultButtonText: { color: '#18140b', fontSize: 11, fontWeight: '900', letterSpacing: 1.2 },
  settingsBackdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0,0,0,0.52)',
    justifyContent: 'flex-end',
    zIndex: 12,
  },
  settingsPanel: {
    width: '100%',
    height: '96%',
    maxHeight: '100%',
    backgroundColor: '#101725',
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    borderWidth: 1,
    borderColor: '#29354a',
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 12,
    gap: 10,
  },
  settingsScroll: { flex: 1, minHeight: 0 },
  settingsContent: { gap: 15, paddingBottom: 4 },
  settingsHandle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#45516a',
    alignSelf: 'center',
    marginBottom: 2,
  },
  settingsHeader: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  settingsTitle: { color: '#F4F6FF', fontSize: 19, fontWeight: '800' },
  settingsCloseButton: { minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  settingsClose: { color: '#9da9bf', fontSize: 18 },
  settingsLabel: { color: '#E6BC5C', fontSize: 11, letterSpacing: 1.7, fontWeight: '900' },
  cameraOptions: { flexDirection: 'row', gap: 7 },
  cameraOption: {
    flex: 1,
    minHeight: 48,
    paddingVertical: 11,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: '#303b51',
    alignItems: 'center',
    backgroundColor: '#0b111d',
  },
  cameraOptionSelected: { borderColor: '#E6BC5C', backgroundColor: '#272418' },
  cameraOptionText: { color: '#a5b0c5', fontSize: 11, fontWeight: '700' },
  cameraOptionTextSelected: { color: '#E6BC5C' },
  settingRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 5 },
  settingTitle: { color: '#edf1fb', fontSize: 12, fontWeight: '700' },
  settingSubtitle: { color: '#8390a8', fontSize: 11, marginTop: 3 },
  settingActive: { color: '#E6BC5C', fontSize: 11, fontWeight: '900' },
  toggle: { width: 56, height: 48, borderRadius: 24, backgroundColor: '#343f54', padding: 3, justifyContent: 'center' },
  toggleOn: { backgroundColor: '#806b3a' },
  toggleKnob: { width: 22, height: 22, borderRadius: 11, backgroundColor: '#e5e9f2' },
  toggleKnobOn: { alignSelf: 'flex-end', backgroundColor: '#E6BC5C' },
  leaveButton: {
    minHeight: 48,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#6d3941',
    backgroundColor: '#29161b',
    padding: 13,
    alignItems: 'center',
  },
  leaveButtonText: { color: '#F18C95', fontSize: 12, fontWeight: '800' },
  voiceButtonActive: { borderColor: '#3CD08C', backgroundColor: 'rgba(60, 208, 140, 0.16)' },
  pttPill: {
    alignSelf: 'center',
    marginBottom: 8,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 999,
    backgroundColor: 'rgba(20, 29, 52, 0.96)',
    borderWidth: 1.5,
    borderColor: '#E6BC5C',
  },
  pttPillLive: { backgroundColor: '#22B573', borderColor: '#3CD08C' },
  pttPillMuted: { borderColor: '#5B6785', opacity: 0.7 },
  pttPillText: { color: '#FFFFFF', fontSize: 12, fontWeight: '800' },
  voiceStatusMeta: { color: '#AAB6D2', fontSize: 12, fontWeight: '700', marginBottom: 6 },
  voiceNotice: { color: '#E6BC5C', fontSize: 12, lineHeight: 18, marginBottom: 10 },
  voiceSpeakers: { color: '#3CD08C', fontSize: 12, fontWeight: '700', marginVertical: 6 },
  voiceActionRow: { flexDirection: 'row', gap: 8, marginBottom: 10 },
  voiceJoinButton: { backgroundColor: '#F2C14E', borderColor: '#F2C14E' },
  voiceJoinText: { color: '#17130A', fontSize: 12, fontWeight: '900' },
  voiceModeSelected: { borderColor: '#F2C14E', backgroundColor: 'rgba(242, 193, 78, 0.18)' },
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
