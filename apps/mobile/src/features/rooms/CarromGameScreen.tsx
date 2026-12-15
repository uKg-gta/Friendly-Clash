import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as SecureStore from 'expo-secure-store';
import {
  Alert,
  Image,
  Keyboard,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  findNearestValidStrikerPosition,
  getStrikerCoordinates,
  isValidStrikerPosition,
  simulateCarromShot,
  type CarromPiece,
  type CarromPublicView,
} from '@friendly-clash/game-core';
import type { LobbyView, RoomSocialChatMessage, RoomSocialStickerId, ServerPayload } from '@friendly-clash/protocol';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  getSeatRotationRadians,
  getSliderDirectionSign,
  resolveCarromBoardMode,
  type CarromBoardMode,
  type CarromSlingshotAim,
} from './carromBoardMode';
import { CarromScene3D, type CarromBoardRenderState, type CarromDisplayStriker } from './CarromScene3D';
import { CarromBoard25D } from './CarromBoard25D';
import { useVoiceChat } from './useVoiceChat';
import type { VoiceTokenPayload } from '../../lib/voice-chat-controller';
import { STICKER_BY_ID, STICKER_PACK } from './stickers/stickerPack';

const BOARD_MODE_STORAGE_KEY = 'fc_carrom_board_mode_v1';

const QUICK_REACTIONS = ['👍', '❤️', '😂', '🔥', '👏'];
const ALL_REACTIONS = [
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

type Props = {
  visible: boolean;
  game: CarromPublicView;
  lobby: LobbyView | null;
  turnTimer: ServerPayload<'turn_timer'> | null;
  currentUserId: string;
  spectator: boolean;
  chatMessages: readonly RoomSocialChatMessage[];
  unreadChatCount: number;
  mutedUserIds: readonly string[];
  latestReaction: ServerPayload<'reaction'> | null;
  latestSticker?: ServerPayload<'sticker'> | null;
  socialError: string | null;
  onChatRead: () => void;
  onRequestVoiceToken?: () => Promise<VoiceTokenPayload>;
  onSendChat: (text: string) => boolean;
  onSendReaction: (emoji: string) => void;
  onSendSticker?: (stickerId: RoomSocialStickerId) => void;
  soundEnabled: boolean;
  hapticsEnabled: boolean;
  onToggleSound: () => void;
  onToggleHaptics: () => void;
  onShoot: (strikerPos: number, angle: number, power: number) => boolean | void;
  onExit: () => void;
};

export function CarromGameScreen({
  visible,
  game,
  lobby,
  turnTimer,
  currentUserId,
  spectator,
  chatMessages,
  unreadChatCount,
  mutedUserIds,
  latestReaction,
  latestSticker = null,
  socialError,
  onChatRead,
  onRequestVoiceToken,
  onSendChat,
  onSendReaction,
  onSendSticker,
  soundEnabled,
  hapticsEnabled,
  onToggleSound,
  onToggleHaptics,
  onShoot,
  onExit,
}: Props) {
  const insets = useSafeAreaInsets();
  const [preferredBoardMode, setPreferredBoardMode] = useState<CarromBoardMode>('3d');
  const [sceneError, setSceneError] = useState<string | null>(null);
  const effectiveBoardMode = resolveCarromBoardMode(preferredBoardMode, sceneError);

  const [strikerPos, setStrikerPos] = useState(0);
  const [activeAim, setActiveAim] = useState<CarromSlingshotAim | null>(null);
  const [isAnimatingShot, setIsAnimatingShot] = useState(false);
  const [shotBanner, setShotBanner] = useState<string | null>(null);

  // Playback state for 2.5D (3D reads renderStateRef directly at 60fps)
  const [displayPieces, setDisplayPieces] = useState<readonly CarromPiece[]>(game.pieces);
  const [displayStriker, setDisplayStriker] = useState<CarromDisplayStriker>({
    x: 0,
    y: 0.69,
    visible: true,
  });

  // Social & settings modals (unified 4-button HUD)
  const [settingsVisible, setSettingsVisible] = useState(false);
  const [chatVisible, setChatVisible] = useState(false);
  const [voiceVisible, setVoiceVisible] = useState(false);
  const [quickReactionsVisible, setQuickReactionsVisible] = useState(false);
  const [fullReactionTrayVisible, setFullReactionTrayVisible] = useState(false);
  const [reactionTab, setReactionTab] = useState<'emojis' | 'stickers'>('emojis');
  const [chatDraft, setChatDraft] = useState('');
  const [chatKeyboardHeight, setChatKeyboardHeight] = useState(0);
  const [turnSecondsRemaining, setTurnSecondsRemaining] = useState<number | null>(null);
  const chatScrollRef = useRef<ScrollView | null>(null);
  const lastAnimatedTurnRef = useRef<number>(game.lastShot?.turnNumber ?? 0);
  const animRafRef = useRef<number | null>(null);
  const bannerTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const voice = useVoiceChat({
    roomCode: visible && game.phase !== 'finished' ? (lobby?.roomCode ?? null) : null,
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

  // Load persisted board mode preference (default: 3D)
  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const saved = await SecureStore.getItemAsync(BOARD_MODE_STORAGE_KEY);
        if (!active) return;
        if (saved === '3d' || saved === '2.5d') setPreferredBoardMode(saved);
      } catch {
        // Keep default 3D mode if SecureStore is unavailable.
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const updateBoardMode = (next: CarromBoardMode) => {
    setPreferredBoardMode(next);
    if (next === '3d') setSceneError(null);
    void SecureStore.setItemAsync(BOARD_MODE_STORAGE_KEY, next).catch(() => undefined);
  };

  // Player name lookup
  const playerNames = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of lobby?.players ?? []) {
      map.set(p.userId, p.displayName);
    }
    return map;
  }, [lobby?.players]);

  const currentPlayer = game.players[game.currentPlayerIndex] ?? null;
  const viewerSeat = game.viewerSeat ?? (spectator ? 0 : null);
  const rotationRad = useMemo(
    () => getSeatRotationRadians(viewerSeat, game.players.length),
    [viewerSeat, game.players.length],
  );
  const isMyTurn = !spectator && game.phase === 'awaiting_shot' && currentPlayer?.id === currentUserId;
  const activeSeat = currentPlayer?.seat ?? 0;

  const sliderSign = useMemo(
    () => getSliderDirectionSign(activeSeat, game.players.length, rotationRad),
    [activeSeat, game.players.length, rotationRad],
  );

  // Snap striker to a valid baseline spot whenever turn/board changes
  useEffect(() => {
    if (isAnimatingShot) return;
    const nearest = findNearestValidStrikerPosition(game.pieces, activeSeat, game.players.length, 0);
    setStrikerPos(nearest);
  }, [game.turnNumber, game.currentPlayerIndex, activeSeat, game.players.length, game.pieces, isAnimatingShot]);

  const strikerValid = useMemo(
    () => isValidStrikerPosition(game.pieces, activeSeat, game.players.length, strikerPos),
    [game.pieces, activeSeat, game.players.length, strikerPos],
  );

  const idleStrikerCoords = useMemo(
    () => getStrikerCoordinates(activeSeat, game.players.length, strikerPos),
    [activeSeat, game.players.length, strikerPos],
  );

  const renderStateRef = useRef<CarromBoardRenderState>({
    pieces: game.pieces,
    striker: { x: idleStrikerCoords.x, y: idleStrikerCoords.y, visible: game.phase === 'awaiting_shot' },
    rotationRad,
    canShoot: isMyTurn,
    strikerValid,
    isAnimating: false,
  });

  // Keep idle render state synced when not animating a shot
  useEffect(() => {
    if (isAnimatingShot) return;
    const nextStriker: CarromDisplayStriker = {
      x: idleStrikerCoords.x,
      y: idleStrikerCoords.y,
      visible: game.phase === 'awaiting_shot',
    };
    setDisplayPieces(game.pieces);
    setDisplayStriker(nextStriker);
    renderStateRef.current = {
      pieces: game.pieces,
      striker: nextStriker,
      rotationRad,
      canShoot: isMyTurn,
      strikerValid,
      isAnimating: false,
    };
  }, [game.pieces, game.phase, idleStrikerCoords, rotationRad, isMyTurn, strikerValid, isAnimatingShot]);

  const playerNamesRef = useRef(playerNames);
  useEffect(() => {
    playerNamesRef.current = playerNames;
  }, [playerNames]);

  const rotationRadRef = useRef(rotationRad);
  useEffect(() => {
    rotationRadRef.current = rotationRad;
  }, [rotationRad]);

  const latestShotRef = useRef(game.lastShot);
  latestShotRef.current = game.lastShot;
  const lastShotTurn = game.lastShot?.turnNumber ?? 0;

  // Deterministic 60fps shot playback whenever a new shot arrives from the server
  useEffect(() => {
    const shot = latestShotRef.current;
    if (!shot || lastShotTurn <= lastAnimatedTurnRef.current) return;
    lastAnimatedTurnRef.current = lastShotTurn;

    const sim = simulateCarromShot({
      pieces: shot.piecesBeforeShot,
      seat: shot.seat,
      playerCount: game.players.length,
      strikerPos: shot.strikerPos,
      angle: shot.angle,
      power: shot.power,
      recordFrames: true,
    });

    if (sim.frames.length < 2) {
      setIsAnimatingShot(false);
      return;
    }

    // Show brief outcome banner
    const shooterName = playerNamesRef.current.get(shot.shooterId) ?? 'Player';
    let message: string | null = null;
    if (shot.strikerPocketed) {
      message = `Foul! ${shooterName} pocketed the striker`;
    } else if (shot.pocketedPieceIds.includes('queen')) {
      message =
        shot.pocketedPieceIds.length > 1
          ? `${shooterName} pocketed & covered the Queen!`
          : `${shooterName} pocketed the Queen — cover next!`;
    } else if (shot.pocketedPieceIds.length > 0) {
      message = `${shooterName} pocketed ${shot.pocketedPieceIds.length} coin${shot.pocketedPieceIds.length > 1 ? 's' : ''}!`;
    }
    if (message) {
      setShotBanner(message);
      if (bannerTimerRef.current) clearTimeout(bannerTimerRef.current);
      bannerTimerRef.current = setTimeout(() => setShotBanner(null), 2600);
    }

    setIsAnimatingShot(true);
    setActiveAim(null);
    let cancelled = false;
    const startedAt = Date.now();
    const frameDurationMs = 1000 / 60;
    let lastReactSync = 0;

    const step = () => {
      if (cancelled) return;
      const elapsed = Date.now() - startedAt;
      const frameIdx = Math.min(sim.frames.length - 1, Math.floor(elapsed / frameDurationMs));
      const frame = sim.frames[frameIdx];

      const frameStriker: CarromDisplayStriker = frame.striker
        ? { x: frame.striker.x, y: frame.striker.y, pocketed: frame.striker.pocketed, visible: !frame.striker.pocketed }
        : { x: 0, y: 0, pocketed: true, visible: false };

      renderStateRef.current = {
        pieces: frame.pieces,
        striker: frameStriker,
        rotationRad: rotationRadRef.current,
        canShoot: false,
        strikerValid: true,
        isAnimating: true,
      };

      // Throttle React state updates for 2.5D mode to ~30fps so JS bridge stays crisp
      if (elapsed - lastReactSync >= 32 || frameIdx === sim.frames.length - 1) {
        lastReactSync = elapsed;
        setDisplayPieces(frame.pieces);
        setDisplayStriker(frameStriker);
      }

      if (frameIdx < sim.frames.length - 1) {
        animRafRef.current = requestAnimationFrame(step);
      } else {
        animRafRef.current = null;
        setIsAnimatingShot(false);
      }
    };

    animRafRef.current = requestAnimationFrame(step);
    return () => {
      cancelled = true;
      if (animRafRef.current !== null) {
        cancelAnimationFrame(animRafRef.current);
        animRafRef.current = null;
      }
      setIsAnimatingShot(false);
    };
  }, [lastShotTurn, game.players.length]);

  useEffect(() => {
    return () => {
      if (bannerTimerRef.current) clearTimeout(bannerTimerRef.current);
    };
  }, []);

  // Turn timer countdown
  useEffect(() => {
    if (!turnTimer?.enabled || !turnTimer.expiresAt) {
      setTurnSecondsRemaining(null);
      return;
    }
    const expiresAt = turnTimer.expiresAt;
    const tick = () => setTurnSecondsRemaining(Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000)));
    tick();
    const id = setInterval(tick, 500);
    return () => clearInterval(id);
  }, [turnTimer?.enabled, turnTimer?.expiresAt]);

  // Chat scroll & keyboard tracking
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
      setChatKeyboardHeight(Math.max(0, Math.round(event.endCoordinates?.height ?? 0)));
    });
    const hideSub = Keyboard.addListener(hideEvent, () => setChatKeyboardHeight(0));
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, [chatVisible]);

  // Bottom striker slider PanResponder
  const sliderWidthRef = useRef(260);
  const sliderEnabledRef = useRef(isMyTurn && !isAnimatingShot);
  const sliderSignRef = useRef(sliderSign);
  useEffect(() => {
    sliderEnabledRef.current = isMyTurn && !isAnimatingShot;
    sliderSignRef.current = sliderSign;
  }, [isMyTurn, isAnimatingShot, sliderSign]);

  const updateStrikerFromSliderX = useCallback((locationX: number) => {
    const width = Math.max(80, sliderWidthRef.current);
    const normalized = Math.max(-1, Math.min(1, (locationX / width) * 2 - 1));
    const rounded = Math.round(normalized * sliderSignRef.current * 1000) / 1000;
    setStrikerPos(rounded);
  }, []);

  const sliderPanResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => sliderEnabledRef.current,
      onMoveShouldSetPanResponder: () => sliderEnabledRef.current,
      onPanResponderGrant: (evt) => {
        if (!sliderEnabledRef.current) return;
        updateStrikerFromSliderX(evt.nativeEvent.locationX);
      },
      onPanResponderMove: (evt) => {
        if (!sliderEnabledRef.current) return;
        updateStrikerFromSliderX(evt.nativeEvent.locationX);
      },
    }),
  ).current;

  const handleBoardShoot = useCallback(
    (boardAngle: number, power: number) => {
      if (!isMyTurn || !strikerValid || isAnimatingShot) return;
      onShoot(strikerPos, boardAngle, power);
    },
    [isMyTurn, strikerValid, isAnimatingShot, onShoot, strikerPos],
  );

  const handleSceneError = useCallback((err: Error) => {
    console.warn('[CarromScene3D] Falling back to 2.5D board:', err.message);
    setSceneError(err.message);
  }, []);

  const confirmLeave = () => {
    Alert.alert('Leave Carrom match?', 'You will exit this room and return to the lobby.', [
      { text: 'Stay', style: 'cancel' },
      {
        text: 'Leave',
        style: 'destructive',
        onPress: () => {
          setSettingsVisible(false);
          onExit();
        },
      },
    ]);
  };

  const handleSendChat = () => {
    const trimmed = chatDraft.trim();
    if (!trimmed) return;
    if (onSendChat(trimmed)) setChatDraft('');
  };

  const visualSliderFraction = ((strikerPos * sliderSign + 1) / 2) * 100;
  const queenBadgeText =
    game.queenState.status === 'on_board'
      ? 'Queen on Board'
      : game.queenState.status === 'pending_cover'
        ? 'Cover Queen!'
        : `Queen Covered (Team ${game.queenState.holderTeam + 1})`;

  const currentPlayerName = currentPlayer ? (playerNames.get(currentPlayer.id) ?? 'Player') : 'Player';
  const filteredChat = useMemo(
    () => chatMessages.filter((m) => !mutedUserIds.includes(m.senderId)),
    [chatMessages, mutedUserIds],
  );

  const activeStickerMeta = latestSticker ? STICKER_BY_ID[latestSticker.stickerId] : null;

  return (
    <Modal visible={visible} animationType="fade" presentationStyle="fullScreen" onRequestClose={confirmLeave}>
      <StatusBar barStyle="light-content" backgroundColor="#070B16" />
      <View style={[styles.root, { paddingTop: Math.max(insets.top, 10), paddingBottom: Math.max(insets.bottom, 10) }]}>
        {/* Top Bar */}
        <View style={styles.topBar}>
          <View style={styles.topLeft}>
            <Text style={styles.titleText}>CARROM</Text>
            <View style={styles.modePill}>
              <Text style={styles.modePillText}>
                {game.ruleset === 'freestyle' ? 'Freestyle' : 'Classic'} · {game.players.length === 4 ? '2v2' : '1v1'}
              </Text>
            </View>
          </View>
          <View style={styles.topRight}>
            <View style={[styles.queenPill, game.queenState.status === 'pending_cover' && styles.queenPillUrgent]}>
              <View style={styles.queenDot} />
              <Text style={styles.queenPillText}>{queenBadgeText}</Text>
            </View>
            <Pressable
              onPress={confirmLeave}
              style={styles.exitBtn}
              accessibilityRole="button"
              accessibilityLabel="Leave match"
            >
              <Text style={styles.exitBtnText}>✕</Text>
            </Pressable>
          </View>
        </View>

        {/* Compact Scorecards */}
        <View style={styles.scoreRow}>
          {game.players.map((p, idx) => {
            const active = idx === game.currentPlayerIndex && game.phase === 'awaiting_shot';
            const name = playerNames.get(p.id) ?? `Player ${idx + 1}`;
            const isMe = p.id === currentUserId;
            const colorLabel = p.assignedColor === 'white' ? 'WHITE' : p.assignedColor === 'black' ? 'BLACK' : 'ANY';
            return (
              <View key={p.id} style={[styles.scoreCard, active && styles.scoreCardActive]}>
                <View style={styles.scoreHeader}>
                  <View
                    style={[
                      styles.coinBadge,
                      p.assignedColor === 'white'
                        ? styles.coinBadgeWhite
                        : p.assignedColor === 'black'
                          ? styles.coinBadgeBlack
                          : styles.coinBadgeAny,
                    ]}
                  />
                  <Text style={styles.scoreName} numberOfLines={1}>
                    {isMe ? 'You' : name}
                  </Text>
                  <View
                    style={[
                      styles.colorTag,
                      p.assignedColor === 'white'
                        ? styles.colorTagWhite
                        : p.assignedColor === 'black'
                          ? styles.colorTagBlack
                          : styles.colorTagAny,
                    ]}
                  >
                    <Text
                      style={[
                        styles.colorTagText,
                        p.assignedColor === 'white'
                          ? styles.colorTagTextWhite
                          : p.assignedColor === 'black'
                            ? styles.colorTagTextBlack
                            : styles.colorTagTextAny,
                      ]}
                    >
                      {colorLabel}
                    </Text>
                  </View>
                </View>
                <Text style={styles.scoreValue}>
                  {game.ruleset === 'freestyle'
                    ? `${p.score}/${game.targetScore} pts`
                    : `${p.assignedColor === 'white' ? game.pocketedCounts.white : game.pocketedCounts.black}/9`}
                </Text>
              </View>
            );
          })}
        </View>

        {/* Turn Status & Timer Pill */}
        <View style={styles.statusRow}>
          <View style={[styles.turnPill, isMyTurn && styles.turnPillActive]}>
            <Text style={[styles.turnPillText, isMyTurn && styles.turnPillTextActive]}>
              {game.phase === 'finished'
                ? 'Match Complete'
                : isAnimatingShot
                  ? 'Shot in play…'
                  : isMyTurn
                    ? currentPlayer?.assignedColor === 'white'
                      ? 'Your Turn · Pocket White'
                      : currentPlayer?.assignedColor === 'black'
                        ? 'Your Turn · Pocket Black'
                        : 'Your Turn — Aim & Flick'
                    : `${currentPlayerName}'s Turn`}
            </Text>
            {turnSecondsRemaining !== null && game.phase === 'awaiting_shot' ? (
              <Text style={[styles.timerText, turnSecondsRemaining <= 8 && styles.timerTextUrgent]}>
                {turnSecondsRemaining}s
              </Text>
            ) : null}
          </View>
          {activeAim?.armed ? (
            <View style={styles.powerPill}>
              <Text style={styles.powerPillText}>Power {Math.round(activeAim.power * 100)}%</Text>
            </View>
          ) : null}
        </View>

        {/* Board Stage (3D Default, 2.5D Optional Switch / Fallback) */}
        <View style={styles.boardStage}>
          <View style={styles.boardWrapper}>
            {effectiveBoardMode === '3d' ? (
              <CarromScene3D
                renderStateRef={renderStateRef}
                onAimChange={setActiveAim}
                onShoot={handleBoardShoot}
                onError={handleSceneError}
              />
            ) : (
              <CarromBoard25D
                pieces={displayPieces}
                striker={displayStriker}
                rotationRad={rotationRad}
                canShoot={isMyTurn}
                strikerValid={strikerValid}
                isAnimating={isAnimatingShot}
                onAimChange={setActiveAim}
                onShoot={handleBoardShoot}
              />
            )}

            {/* Floating shot banner */}
            {shotBanner ? (
              <View pointerEvents="none" style={styles.shotBanner}>
                <Text style={styles.shotBannerText}>{shotBanner}</Text>
              </View>
            ) : null}

            {/* Floating reaction / sticker toast */}
            {latestReaction ? (
              <View pointerEvents="none" style={styles.reactionToast}>
                <Text style={styles.reactionToastEmoji}>{latestReaction.emoji}</Text>
                <Text style={styles.reactionToastName}>{latestReaction.senderName}</Text>
              </View>
            ) : null}
            {activeStickerMeta ? (
              <View pointerEvents="none" style={styles.stickerToast}>
                <Image source={{ uri: activeStickerMeta.uri }} style={styles.stickerToastImage} resizeMode="contain" />
              </View>
            ) : null}
          </View>
        </View>

        {/* Striker Position Slider */}
        <View style={styles.sliderSection}>
          <Text style={[styles.sliderHint, !strikerValid && isMyTurn && styles.sliderHintError]}>
            {!isMyTurn
              ? spectator
                ? 'Spectating live Carrom match'
                : `Waiting for ${currentPlayerName} to shoot…`
              : !strikerValid
                ? 'Striker overlaps a coin — slide to a clear spot'
                : 'Slide striker below · Pull back on board to shoot'}
          </Text>
          <View
            style={[styles.sliderTrack, (!isMyTurn || isAnimatingShot) && styles.sliderTrackDisabled]}
            onLayout={(evt) => {
              sliderWidthRef.current = evt.nativeEvent.layout.width;
            }}
            {...sliderPanResponder.panHandlers}
          >
            <View style={styles.sliderRail} />
            <View style={[styles.sliderEndDot, { left: 10 }]} />
            <View style={[styles.sliderEndDot, { right: 10 }]} />
            <View
              pointerEvents="none"
              style={[
                styles.sliderThumb,
                !strikerValid && styles.sliderThumbInvalid,
                { left: `${Math.max(4, Math.min(96, visualSliderFraction))}%` },
              ]}
            >
              <View style={styles.sliderThumbCore} />
            </View>
          </View>
        </View>

        {socialError ? <Text style={styles.socialErrorText}>{socialError}</Text> : null}

        {/* Quick Reaction / Sticker Tray */}
        {quickReactionsVisible ? (
          <View style={styles.reactionTray}>
            <View style={styles.reactionTabRow}>
              <Pressable
                onPress={() => setReactionTab('emojis')}
                style={[styles.reactionTab, reactionTab === 'emojis' && styles.reactionTabActive]}
              >
                <Text style={[styles.reactionTabText, reactionTab === 'emojis' && styles.reactionTabTextActive]}>
                  EMOJIS
                </Text>
              </Pressable>
              <Pressable
                onPress={() => setReactionTab('stickers')}
                style={[styles.reactionTab, reactionTab === 'stickers' && styles.reactionTabActive]}
              >
                <Text style={[styles.reactionTabText, reactionTab === 'stickers' && styles.reactionTabTextActive]}>
                  STICKERS
                </Text>
              </Pressable>
            </View>
            {reactionTab === 'emojis' ? (
              <View style={styles.quickReactionBar}>
                {(fullReactionTrayVisible ? ALL_REACTIONS : QUICK_REACTIONS).map((emoji) => (
                  <Pressable
                    key={emoji}
                    onPress={() => {
                      onSendReaction(emoji);
                      setQuickReactionsVisible(false);
                      setFullReactionTrayVisible(false);
                    }}
                    style={styles.emojiBtn}
                  >
                    <Text style={styles.emojiText}>{emoji}</Text>
                  </Pressable>
                ))}
                {!fullReactionTrayVisible ? (
                  <Pressable onPress={() => setFullReactionTrayVisible(true)} style={styles.emojiMoreBtn}>
                    <Text style={styles.emojiMoreText}>+</Text>
                  </Pressable>
                ) : null}
              </View>
            ) : (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.stickerRow}>
                {STICKER_PACK.map((item) => (
                  <Pressable
                    key={item.id}
                    onPress={() => {
                      onSendSticker?.(item.id);
                      setQuickReactionsVisible(false);
                    }}
                    style={styles.stickerBtn}
                  >
                    <Image source={{ uri: item.uri }} style={styles.stickerImg} resizeMode="contain" />
                  </Pressable>
                ))}
              </ScrollView>
            )}
          </View>
        ) : null}

        {/* Push-to-talk pill when voice is active */}
        {voice.state.status === 'connected' && voice.state.mode === 'push_to_talk' ? (
          <Pressable
            onPressIn={() => void voice.setPushToTalkActive(true)}
            onPressOut={() => void voice.setPushToTalkActive(false)}
            style={[styles.pttPill, voice.state.pushToTalkActive && styles.pttPillLive]}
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

        {/* Unified 4-Button Bottom Bar: CHAT, REACT, VOICE, MORE */}
        <View style={styles.socialBar}>
          <Pressable
            onPress={() => {
              setQuickReactionsVisible(false);
              setChatVisible(true);
            }}
            style={styles.socialBtn}
            accessibilityRole="button"
          >
            <Text style={styles.socialIcon}>💬</Text>
            <Text style={styles.socialLabel}>CHAT</Text>
            {unreadChatCount > 0 ? (
              <View style={styles.unreadBadge}>
                <Text style={styles.unreadBadgeText}>{unreadChatCount > 9 ? '9+' : unreadChatCount}</Text>
              </View>
            ) : null}
          </Pressable>

          <Pressable
            onPress={() => setQuickReactionsVisible((v) => !v)}
            style={[styles.socialBtn, quickReactionsVisible && styles.socialBtnActive]}
            accessibilityRole="button"
          >
            <Text style={styles.socialIcon}>✨</Text>
            <Text style={styles.socialLabel}>REACT</Text>
          </Pressable>

          <Pressable
            onPress={() => {
              setQuickReactionsVisible(false);
              setVoiceVisible(true);
            }}
            style={[styles.socialBtn, voice.state.status === 'connected' && styles.socialBtnActive]}
            accessibilityRole="button"
          >
            <Text style={styles.socialIcon}>{voice.state.status === 'connected' ? '🎙' : '🔇'}</Text>
            <Text style={styles.socialLabel}>VOICE</Text>
          </Pressable>

          <Pressable
            onPress={() => {
              setQuickReactionsVisible(false);
              setSettingsVisible(true);
            }}
            style={styles.socialBtn}
            accessibilityRole="button"
          >
            <Text style={styles.socialIcon}>⋯</Text>
            <Text style={styles.socialLabel}>MORE</Text>
          </Pressable>
        </View>

        {/* Match Finished Overlay */}
        {game.phase === 'finished' ? (
          <View style={styles.finishOverlay}>
            <View style={styles.finishCard}>
              <Text style={styles.finishEyebrow}>CARROM MATCH COMPLETE</Text>
              <Text style={styles.finishTitle}>
                {game.winnerId
                  ? `${game.winnerId === currentUserId ? 'You' : (playerNames.get(game.winnerId) ?? 'Winner')} Won!`
                  : `Team ${(game.winnerTeam ?? 0) + 1} Wins!`}
              </Text>
              <View style={styles.finishStandings}>
                {game.players.map((p) => (
                  <View key={p.id} style={styles.finishRow}>
                    <Text style={styles.finishPlayerName}>
                      {p.id === currentUserId ? 'You' : (playerNames.get(p.id) ?? p.id)}
                    </Text>
                    <Text style={styles.finishPlayerStat}>
                      {p.stats.coinsPocketed} coins · {p.score} pts
                    </Text>
                  </View>
                ))}
              </View>
              <Pressable onPress={onExit} style={styles.finishButton}>
                <Text style={styles.finishButtonText}>Back to Lobby</Text>
              </Pressable>
            </View>
          </View>
        ) : null}

        {/* MORE (⋯) Settings Modal — includes 3D Default / 2.5D Optional Switch */}
        <Modal
          visible={settingsVisible}
          transparent
          animationType="slide"
          onRequestClose={() => setSettingsVisible(false)}
        >
          <View style={styles.modalBackdrop}>
            <View style={styles.modalSheet}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>Carrom Settings</Text>
                <Pressable onPress={() => setSettingsVisible(false)}>
                  <Text style={styles.modalClose}>Done</Text>
                </Pressable>
              </View>

              <Text style={styles.settingLabel}>Board View</Text>
              <View style={styles.segmentRow}>
                <Pressable
                  onPress={() => updateBoardMode('3d')}
                  style={[styles.segmentBtn, preferredBoardMode === '3d' && styles.segmentBtnActive]}
                >
                  <Text style={[styles.segmentText, preferredBoardMode === '3d' && styles.segmentTextActive]}>
                    3D Board (Default)
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() => updateBoardMode('2.5d')}
                  style={[styles.segmentBtn, preferredBoardMode === '2.5d' && styles.segmentBtnActive]}
                >
                  <Text style={[styles.segmentText, preferredBoardMode === '2.5d' && styles.segmentTextActive]}>
                    2.5D Top-Down
                  </Text>
                </Pressable>
              </View>
              {sceneError ? (
                <Text style={styles.fallbackNotice}>
                  3D graphics had an issue on this device, so 2.5D fallback is active automatically.
                </Text>
              ) : null}

              <View style={styles.toggleRow}>
                <Text style={styles.toggleLabel}>Sound Effects</Text>
                <Pressable onPress={onToggleSound} style={[styles.togglePill, soundEnabled && styles.togglePillOn]}>
                  <Text style={styles.togglePillText}>{soundEnabled ? 'ON' : 'OFF'}</Text>
                </Pressable>
              </View>

              <View style={styles.toggleRow}>
                <Text style={styles.toggleLabel}>Haptic Feedback</Text>
                <Pressable onPress={onToggleHaptics} style={[styles.togglePill, hapticsEnabled && styles.togglePillOn]}>
                  <Text style={styles.togglePillText}>{hapticsEnabled ? 'ON' : 'OFF'}</Text>
                </Pressable>
              </View>

              <View style={styles.rulesBox}>
                <Text style={styles.rulesTitle}>
                  {game.ruleset === 'freestyle' ? 'Freestyle Rules' : 'Classic Rules'}
                </Text>
                <Text style={styles.rulesBody}>
                  {game.ruleset === 'freestyle'
                    ? `Pocket any coin for points (White 20, Black 10, Queen 50 + cover). First to ${game.targetScore} points wins.`
                    : 'Clear all 9 of your color coins before your opponent. Pocket the Queen and immediately cover it with one of your coins on the same or next shot.'}
                </Text>
              </View>

              <Pressable onPress={confirmLeave} style={styles.leaveDangerBtn}>
                <Text style={styles.leaveDangerText}>Leave Match</Text>
              </Pressable>
            </View>
          </View>
        </Modal>

        {/* Chat Modal */}
        <Modal visible={chatVisible} transparent animationType="slide" onRequestClose={() => setChatVisible(false)}>
          <View style={styles.modalBackdrop}>
            <View style={[styles.modalSheet, { marginBottom: chatKeyboardHeight }]}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>Room Chat</Text>
                <Pressable onPress={() => setChatVisible(false)}>
                  <Text style={styles.modalClose}>Close</Text>
                </Pressable>
              </View>
              <ScrollView ref={chatScrollRef} style={styles.chatList}>
                {filteredChat.length === 0 ? (
                  <Text style={styles.emptyChat}>No messages yet. Say hello to the table!</Text>
                ) : (
                  filteredChat.map((msg) => (
                    <View key={msg.id} style={styles.chatItem}>
                      <Text style={styles.chatSender}>{msg.senderName}</Text>
                      <Text style={styles.chatText}>{msg.text}</Text>
                    </View>
                  ))
                )}
              </ScrollView>
              <View style={styles.chatInputRow}>
                <TextInput
                  value={chatDraft}
                  onChangeText={setChatDraft}
                  placeholder="Type a message…"
                  placeholderTextColor="#6E7896"
                  style={styles.chatInput}
                  onSubmitEditing={handleSendChat}
                  returnKeyType="send"
                />
                <Pressable onPress={handleSendChat} style={styles.chatSendBtn}>
                  <Text style={styles.chatSendText}>Send</Text>
                </Pressable>
              </View>
            </View>
          </View>
        </Modal>

        {/* Voice Modal */}
        <Modal visible={voiceVisible} transparent animationType="slide" onRequestClose={() => setVoiceVisible(false)}>
          <View style={styles.modalBackdrop}>
            <View style={styles.modalSheet}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>Room Voice Chat</Text>
                <Pressable onPress={() => setVoiceVisible(false)}>
                  <Text style={styles.modalClose}>Close</Text>
                </Pressable>
              </View>
              {voice.state.statusMessage ? (
                <Text style={styles.fallbackNotice}>{voice.state.statusMessage}</Text>
              ) : null}
              <View style={styles.voiceActions}>
                {voice.state.status !== 'connected' ? (
                  <Pressable onPress={() => void voice.join()} style={styles.finishButton}>
                    <Text style={styles.finishButtonText}>
                      {voice.state.status === 'connecting' ? 'Connecting…' : 'Join Voice'}
                    </Text>
                  </Pressable>
                ) : (
                  <>
                    <Pressable onPress={() => void voice.toggleMute()} style={styles.finishButton}>
                      <Text style={styles.finishButtonText}>{voice.state.muted ? 'Unmute Mic' : 'Mute Mic'}</Text>
                    </Pressable>
                    <Pressable onPress={() => void voice.leave()} style={styles.leaveDangerBtn}>
                      <Text style={styles.leaveDangerText}>Leave Voice</Text>
                    </Pressable>
                  </>
                )}
              </View>
            </View>
          </View>
        </Modal>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#070B16',
    paddingHorizontal: 14,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  topLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  titleText: {
    color: '#F5E6C4',
    fontSize: 16,
    fontWeight: '800',
    letterSpacing: 1.5,
  },
  modePill: {
    backgroundColor: '#131B33',
    borderWidth: 1,
    borderColor: '#293459',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  modePillText: {
    color: '#B8C4E0',
    fontSize: 11,
    fontWeight: '600',
  },
  topRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  queenPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#1A1426',
    borderWidth: 1,
    borderColor: '#5C2232',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
  },
  queenPillUrgent: {
    borderColor: '#F2C14E',
    backgroundColor: '#3A1724',
  },
  queenDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#E13954',
  },
  queenPillText: {
    color: '#F7D6DB',
    fontSize: 11,
    fontWeight: '700',
  },
  exitBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: '#141C33',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#283354',
  },
  exitBtnText: {
    color: '#C9D3EB',
    fontSize: 14,
    fontWeight: '700',
  },
  scoreRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 8,
  },
  scoreCard: {
    flex: 1,
    backgroundColor: '#10172B',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#1E2A4A',
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  scoreCardActive: {
    borderColor: '#E6B84C',
    backgroundColor: '#19223D',
  },
  scoreHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  coinBadge: {
    width: 11,
    height: 11,
    borderRadius: 5.5,
    borderWidth: 1,
  },
  coinBadgeWhite: {
    backgroundColor: '#F5EED8',
    borderColor: '#D4B26A',
  },
  coinBadgeBlack: {
    backgroundColor: '#232734',
    borderColor: '#6A7185',
  },
  coinBadgeAny: {
    backgroundColor: '#E6B84C',
    borderColor: '#FFF0B8',
  },
  scoreName: {
    color: '#EEF2FF',
    fontSize: 12,
    fontWeight: '700',
    flex: 1,
  },
  colorTag: {
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: 6,
    borderWidth: 1,
  },
  colorTagWhite: {
    backgroundColor: '#F5EED8',
    borderColor: '#D4B26A',
  },
  colorTagBlack: {
    backgroundColor: '#1E2434',
    borderColor: '#6E7996',
  },
  colorTagAny: {
    backgroundColor: '#2A2315',
    borderColor: '#C49A3D',
  },
  colorTagText: {
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  colorTagTextWhite: {
    color: '#1A1610',
  },
  colorTagTextBlack: {
    color: '#E8EEFF',
  },
  colorTagTextAny: {
    color: '#F2C14E',
  },
  scoreValue: {
    color: '#F2C14E',
    fontSize: 12,
    fontWeight: '800',
    marginTop: 2,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginBottom: 8,
  },
  turnPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#11182E',
    borderWidth: 1,
    borderColor: '#243054',
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
  },
  turnPillActive: {
    borderColor: '#F2C14E',
    backgroundColor: '#211E1B',
  },
  turnPillText: {
    color: '#C6D0EA',
    fontSize: 12,
    fontWeight: '700',
  },
  turnPillTextActive: {
    color: '#F7D674',
  },
  timerText: {
    color: '#E6B84C',
    fontSize: 12,
    fontWeight: '800',
  },
  timerTextUrgent: {
    color: '#F87171',
  },
  powerPill: {
    backgroundColor: '#2C1D14',
    borderWidth: 1,
    borderColor: '#F59E0B',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  powerPillText: {
    color: '#FDE047',
    fontSize: 12,
    fontWeight: '800',
  },
  boardStage: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  boardWrapper: {
    width: '100%',
    maxWidth: 420,
    position: 'relative',
  },
  shotBanner: {
    position: 'absolute',
    top: 12,
    alignSelf: 'center',
    backgroundColor: 'rgba(10, 14, 27, 0.9)',
    borderWidth: 1,
    borderColor: '#E6B84C',
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 999,
  },
  shotBannerText: {
    color: '#F7E2A6',
    fontSize: 12,
    fontWeight: '800',
  },
  reactionToast: {
    position: 'absolute',
    bottom: 14,
    right: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(13, 20, 38, 0.92)',
    borderWidth: 1,
    borderColor: '#2E3B63',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  reactionToastEmoji: {
    fontSize: 18,
  },
  reactionToastName: {
    color: '#E2E8F8',
    fontSize: 11,
    fontWeight: '700',
  },
  stickerToast: {
    position: 'absolute',
    bottom: 14,
    left: 12,
    backgroundColor: 'rgba(13, 20, 38, 0.85)',
    borderRadius: 14,
    padding: 6,
  },
  stickerToastImage: {
    width: 58,
    height: 58,
  },
  sliderSection: {
    marginTop: 10,
    marginBottom: 8,
    alignItems: 'center',
  },
  sliderHint: {
    color: '#9BA8C9',
    fontSize: 11,
    fontWeight: '600',
    marginBottom: 6,
  },
  sliderHintError: {
    color: '#F87171',
  },
  sliderTrack: {
    width: '88%',
    height: 40,
    borderRadius: 20,
    backgroundColor: '#11182E',
    borderWidth: 1.5,
    borderColor: '#2C3A60',
    justifyContent: 'center',
    position: 'relative',
  },
  sliderTrackDisabled: {
    opacity: 0.45,
  },
  sliderRail: {
    height: 4,
    marginHorizontal: 18,
    borderRadius: 2,
    backgroundColor: '#2A375C',
  },
  sliderEndDot: {
    position: 'absolute',
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#C93B3B',
  },
  sliderThumb: {
    position: 'absolute',
    width: 30,
    height: 30,
    borderRadius: 15,
    marginLeft: -15,
    backgroundColor: '#FFF7E6',
    borderWidth: 2.5,
    borderColor: '#E6B84C',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sliderThumbInvalid: {
    borderColor: '#EF4444',
  },
  sliderThumbCore: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#C92A42',
  },
  socialErrorText: {
    color: '#F87171',
    fontSize: 11,
    textAlign: 'center',
    marginBottom: 4,
  },
  reactionTray: {
    backgroundColor: '#10172B',
    borderWidth: 1,
    borderColor: '#253359',
    borderRadius: 16,
    padding: 8,
    marginBottom: 8,
  },
  reactionTabRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 8,
  },
  reactionTab: {
    flex: 1,
    paddingVertical: 5,
    borderRadius: 8,
    alignItems: 'center',
    backgroundColor: '#18213D',
  },
  reactionTabActive: {
    backgroundColor: '#E6B84C',
  },
  reactionTabText: {
    color: '#B8C4E0',
    fontSize: 11,
    fontWeight: '800',
  },
  reactionTabTextActive: {
    color: '#111420',
  },
  quickReactionBar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
  },
  emojiBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#182240',
    alignItems: 'center',
    justifyContent: 'center',
  },
  emojiText: {
    fontSize: 20,
  },
  emojiMoreBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#222F57',
    alignItems: 'center',
    justifyContent: 'center',
  },
  emojiMoreText: {
    color: '#F2C14E',
    fontSize: 18,
    fontWeight: '800',
  },
  stickerRow: {
    gap: 10,
    paddingHorizontal: 4,
  },
  stickerBtn: {
    width: 56,
    height: 56,
    borderRadius: 12,
    backgroundColor: '#182240',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 4,
  },
  stickerImg: {
    width: 46,
    height: 46,
  },
  pttPill: {
    alignSelf: 'center',
    backgroundColor: '#15203D',
    borderWidth: 1,
    borderColor: '#3B4E82',
    paddingHorizontal: 16,
    paddingVertical: 7,
    borderRadius: 999,
    marginBottom: 8,
  },
  pttPillLive: {
    backgroundColor: '#14532D',
    borderColor: '#22C55E',
  },
  pttPillText: {
    color: '#EEF2FF',
    fontSize: 12,
    fontWeight: '700',
  },
  socialBar: {
    flexDirection: 'row',
    gap: 8,
    paddingTop: 4,
  },
  socialBtn: {
    flex: 1,
    backgroundColor: '#11182E',
    borderWidth: 1,
    borderColor: '#243054',
    borderRadius: 14,
    paddingVertical: 9,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  socialBtnActive: {
    borderColor: '#E6B84C',
    backgroundColor: '#1B223C',
  },
  socialIcon: {
    fontSize: 16,
  },
  socialLabel: {
    color: '#C6D0EA',
    fontSize: 10,
    fontWeight: '800',
    marginTop: 2,
    letterSpacing: 0.6,
  },
  unreadBadge: {
    position: 'absolute',
    top: 4,
    right: 8,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: '#E5484D',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  unreadBadgeText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '800',
  },
  finishOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(5, 8, 18, 0.82)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  finishCard: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: '#11182E',
    borderWidth: 1.5,
    borderColor: '#E6B84C',
    borderRadius: 20,
    padding: 20,
    alignItems: 'center',
  },
  finishEyebrow: {
    color: '#E6B84C',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1.4,
  },
  finishTitle: {
    color: '#FFF6E0',
    fontSize: 22,
    fontWeight: '800',
    marginTop: 6,
    marginBottom: 14,
  },
  finishStandings: {
    width: '100%',
    gap: 8,
    marginBottom: 16,
  },
  finishRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    backgroundColor: '#182240',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
  },
  finishPlayerName: {
    color: '#EEF2FF',
    fontSize: 13,
    fontWeight: '700',
  },
  finishPlayerStat: {
    color: '#F2C14E',
    fontSize: 13,
    fontWeight: '700',
  },
  finishButton: {
    width: '100%',
    backgroundColor: '#E6B84C',
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
  },
  finishButtonText: {
    color: '#111420',
    fontSize: 14,
    fontWeight: '800',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(5, 8, 18, 0.72)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: '#10172B',
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    borderTopWidth: 1,
    borderColor: '#28365E',
    padding: 18,
    gap: 12,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  modalTitle: {
    color: '#FFF6E0',
    fontSize: 17,
    fontWeight: '800',
  },
  modalClose: {
    color: '#E6B84C',
    fontSize: 14,
    fontWeight: '700',
  },
  settingLabel: {
    color: '#B8C4E0',
    fontSize: 12,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.8,
  },
  segmentRow: {
    flexDirection: 'row',
    gap: 8,
  },
  segmentBtn: {
    flex: 1,
    backgroundColor: '#182240',
    borderWidth: 1,
    borderColor: '#2A375C',
    borderRadius: 12,
    paddingVertical: 10,
    alignItems: 'center',
  },
  segmentBtnActive: {
    backgroundColor: '#E6B84C',
    borderColor: '#F7D674',
  },
  segmentText: {
    color: '#C6D0EA',
    fontSize: 12,
    fontWeight: '700',
  },
  segmentTextActive: {
    color: '#111420',
    fontWeight: '800',
  },
  fallbackNotice: {
    color: '#FBBF24',
    fontSize: 12,
    lineHeight: 17,
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 4,
  },
  toggleLabel: {
    color: '#EEF2FF',
    fontSize: 14,
    fontWeight: '600',
  },
  togglePill: {
    backgroundColor: '#1E2A4A',
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 999,
  },
  togglePillOn: {
    backgroundColor: '#22C55E',
  },
  togglePillText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '800',
  },
  rulesBox: {
    backgroundColor: '#151E38',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: '#253359',
  },
  rulesTitle: {
    color: '#F2C14E',
    fontSize: 13,
    fontWeight: '800',
    marginBottom: 4,
  },
  rulesBody: {
    color: '#C6D0EA',
    fontSize: 12,
    lineHeight: 18,
  },
  leaveDangerBtn: {
    backgroundColor: '#3B1822',
    borderWidth: 1,
    borderColor: '#8B2635',
    borderRadius: 12,
    paddingVertical: 11,
    alignItems: 'center',
  },
  leaveDangerText: {
    color: '#FCA5A5',
    fontSize: 13,
    fontWeight: '800',
  },
  chatList: {
    maxHeight: 240,
  },
  emptyChat: {
    color: '#7E8BAD',
    fontSize: 13,
    textAlign: 'center',
    paddingVertical: 20,
  },
  chatItem: {
    backgroundColor: '#16203B',
    borderRadius: 10,
    padding: 9,
    marginBottom: 6,
  },
  chatSender: {
    color: '#F2C14E',
    fontSize: 11,
    fontWeight: '800',
  },
  chatText: {
    color: '#EEF2FF',
    fontSize: 13,
    marginTop: 2,
  },
  chatInputRow: {
    flexDirection: 'row',
    gap: 8,
  },
  chatInput: {
    flex: 1,
    backgroundColor: '#16203B',
    borderWidth: 1,
    borderColor: '#2C3A60',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
    color: '#FFFFFF',
    fontSize: 13,
  },
  chatSendBtn: {
    backgroundColor: '#E6B84C',
    borderRadius: 12,
    paddingHorizontal: 16,
    justifyContent: 'center',
  },
  chatSendText: {
    color: '#111420',
    fontSize: 13,
    fontWeight: '800',
  },
  voiceActions: {
    gap: 10,
  },
});
