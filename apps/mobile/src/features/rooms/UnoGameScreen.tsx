import { useEffect, useMemo, useRef, useState } from 'react';
import * as SecureStore from 'expo-secure-store';
import {
  Alert,
  Animated,
  Image,
  Keyboard,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import type { UnoColor, UnoPublicView } from '@friendly-clash/game-core';
import type {
  LobbyView,
  RoomSocialChatMessage,
  RoomSocialInteraction,
  RoomSocialStickerId,
  ServerPayload,
} from '@friendly-clash/protocol';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { UnoCard, type UnoCardFinish } from './UnoCard';
import { useVoiceChat } from './useVoiceChat';
import type { VoiceTokenPayload } from '../../lib/voice-chat-controller';
import { STICKER_BY_ID, STICKER_PACK } from './stickers/stickerPack';

export type UnoTapMode = 'two_tap' | 'one_tap';

const CARD_FINISH_STORAGE_KEY = 'fc_uno_card_finish_v1';
const TAP_MODE_STORAGE_KEY = 'fc_uno_tap_mode_v1';

const ACTIVE_COLOR_META: Record<UnoColor, { label: string; hex: string; soft: string }> = {
  red: { label: 'RED', hex: '#E5484D', soft: '#FF8589' },
  yellow: { label: 'YELLOW', hex: '#EAB308', soft: '#FDE047' },
  green: { label: 'GREEN', hex: '#22C55E', soft: '#6EE7B7' },
  blue: { label: 'BLUE', hex: '#3B82F6', soft: '#93C5FD' },
};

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
  game: UnoPublicView;
  lobby: LobbyView | null;
  turnTimer: ServerPayload<'turn_timer'> | null;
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
  onPlayCard: (cardId: string, chosenColor?: UnoColor) => boolean | void;
  onDrawCard: () => boolean | void;
  onPassTurn: () => boolean | void;
  onExit: () => void;
};

export function UnoGameScreen({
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
  onPlayCard,
  onDrawCard,
  onPassTurn,
  onExit,
}: Props) {
  const insets = useSafeAreaInsets();
  const [cardFinish, setCardFinish] = useState<UnoCardFinish>('dark_luxe');
  const [tapMode, setTapMode] = useState<UnoTapMode>('two_tap');
  const [selectedCardId, setSelectedCardId] = useState<string | null>(null);
  const [pendingWildCardId, setPendingWildCardId] = useState<string | null>(null);

  const [settingsVisible, setSettingsVisible] = useState(false);
  const [chatVisible, setChatVisible] = useState(false);
  const [voiceVisible, setVoiceVisible] = useState(false);
  const [quickReactionsVisible, setQuickReactionsVisible] = useState(false);
  const [fullReactionTrayVisible, setFullReactionTrayVisible] = useState(false);
  const [reactionTab, setReactionTab] = useState<'emojis' | 'stickers'>('emojis');
  const [chatDraft, setChatDraft] = useState('');
  const [chatKeyboardHeight, setChatKeyboardHeight] = useState(0);
  const [actionTargetId, setActionTargetId] = useState<string | null>(null);
  const [blockedUserIds, setBlockedUserIds] = useState<string[]>([]);
  const [checkingBlockUserId, setCheckingBlockUserId] = useState<string | null>(null);
  const blockCheckSeqRef = useRef(0);
  const chatScrollRef = useRef<ScrollView | null>(null);

  const [turnSecondsRemaining, setTurnSecondsRemaining] = useState<number | null>(null);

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

  // Load persisted UNO preferences (defaults: Dark Luxe + 2-Tap)
  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const [storedFinish, storedTap] = await Promise.all([
          SecureStore.getItemAsync(CARD_FINISH_STORAGE_KEY),
          SecureStore.getItemAsync(TAP_MODE_STORAGE_KEY),
        ]);
        if (!active) return;
        if (storedFinish === 'dark_luxe' || storedFinish === 'classic_foil') setCardFinish(storedFinish);
        if (storedTap === 'two_tap' || storedTap === 'one_tap') setTapMode(storedTap);
      } catch {
        // Keep defaults if SecureStore is unavailable.
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const updateCardFinish = (next: UnoCardFinish) => {
    setCardFinish(next);
    void SecureStore.setItemAsync(CARD_FINISH_STORAGE_KEY, next).catch(() => undefined);
  };

  const updateTapMode = (next: UnoTapMode) => {
    setTapMode(next);
    setSelectedCardId(null);
    void SecureStore.setItemAsync(TAP_MODE_STORAGE_KEY, next).catch(() => undefined);
  };

  // Clear selection whenever turn/hand/phase updates
  useEffect(() => {
    if (selectedCardId && !game.legalCardIds.includes(selectedCardId)) {
      setSelectedCardId(null);
    }
    if (pendingWildCardId && !game.legalCardIds.includes(pendingWildCardId)) {
      setPendingWildCardId(null);
    }
  }, [game.legalCardIds, game.currentPlayerId, game.phase, selectedCardId, pendingWildCardId]);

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

  // Subtle toast animation for reactions
  const reactionOpacity = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!latestReaction) return;
    reactionOpacity.setValue(1);
    Animated.timing(reactionOpacity, { toValue: 0, duration: 2_000, useNativeDriver: true }).start();
  }, [latestReaction, reactionOpacity]);

  const playerMetaById = useMemo(() => {
    const map = new Map<string, { displayName: string; username: string; connected: boolean }>();
    for (const p of lobby?.players ?? []) {
      map.set(p.userId, { displayName: p.displayName, username: p.username, connected: p.connected });
    }
    return map;
  }, [lobby?.players]);

  const getPlayerName = (playerId: string) => {
    if (playerId === currentUserId) return 'You';
    return playerMetaById.get(playerId)?.displayName ?? 'Player';
  };

  const isMyTurn = !spectator && game.currentPlayerId === currentUserId && game.phase !== 'finished';
  const legalSet = useMemo(() => new Set(game.legalCardIds), [game.legalCardIds]);

  const opponents = useMemo(() => {
    const idx = game.players.findIndex((p) => p.id === currentUserId);
    if (idx === -1) return game.players;
    // Order opponents clockwise starting after the viewer
    const ordered = [...game.players.slice(idx + 1), ...game.players.slice(0, idx)];
    return ordered;
  }, [game.players, currentUserId]);

  const viewerSeat = useMemo(
    () => game.players.find((p) => p.id === currentUserId) ?? null,
    [game.players, currentUserId],
  );

  const confirmExit = () => {
    Alert.alert('Leave this match?', 'You will leave the room and return to Friendly Clash.', [
      { text: 'Stay in game', style: 'cancel' },
      { text: 'Leave match', style: 'destructive', onPress: onExit },
    ]);
  };

  const openPlayerActions = (playerId: string) => {
    if (playerId === currentUserId) return;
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

  const handleCardPress = (cardId: string, isWild: boolean) => {
    if (!isMyTurn || !legalSet.has(cardId)) return;
    if (tapMode === 'two_tap' && selectedCardId !== cardId) {
      setSelectedCardId(cardId);
      return;
    }
    setSelectedCardId(null);
    if (isWild) {
      setPendingWildCardId(cardId);
      return;
    }
    onPlayCard(cardId);
  };

  const handlePickWildColor = (color: UnoColor) => {
    if (!pendingWildCardId) return;
    const cardId = pendingWildCardId;
    setPendingWildCardId(null);
    onPlayCard(cardId, color);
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
    if (onSendChat(text)) setChatDraft('');
  };

  const activeColorMeta = ACTIVE_COLOR_META[game.activeColor];
  const currentPlayerName = getPlayerName(game.currentPlayerId);

  const statusBanner = useMemo(() => {
    if (game.phase === 'finished') {
      return `${game.winnerId ? getPlayerName(game.winnerId) : 'Someone'} won the hand!`;
    }
    if (game.pendingDraw && isMyTurn) {
      const stackCard = game.pendingDraw.tier === 'wild_draw_four' ? '+4' : '+2';
      return game.legalCardIds.length > 0
        ? `+${game.pendingDraw.count} stack! Play ${stackCard} to stack or tap Deck to draw`
        : `+${game.pendingDraw.count} penalty — tap Deck to draw ${game.pendingDraw.count}`;
    }
    if (game.phase === 'awaiting_drawn_decision' && isMyTurn) {
      return 'Play the drawn card or tap PASS';
    }
    if (isMyTurn) {
      if (selectedCardId && tapMode === 'two_tap') return 'Tap the lifted card again to play';
      return game.legalCardIds.length > 0 ? 'Your turn — play a glowing card' : 'No playable card — tap Deck to draw';
    }
    return `${currentPlayerName}'s turn${turnSecondsRemaining !== null ? ` · ${turnSecondsRemaining}s` : ''}`;
  }, [
    game.phase,
    game.winnerId,
    game.pendingDraw,
    game.legalCardIds.length,
    isMyTurn,
    selectedCardId,
    tapMode,
    currentPlayerName,
    turnSecondsRemaining,
  ]);

  const standings = useMemo(() => {
    return [...game.players].sort((a, b) => a.cardCount - b.cardCount);
  }, [game.players]);

  const actionTargetName = actionTargetId ? getPlayerName(actionTargetId) : '';
  const actionTargetMuted = actionTargetId ? mutedUserIds.includes(actionTargetId) : false;
  const actionTargetBlocked = actionTargetId ? blockedUserIds.includes(actionTargetId) : false;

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
          {/* Top Bar */}
          <View style={styles.header}>
            <View style={styles.statusPill}>
              <View style={[styles.statusDot, { backgroundColor: activeColorMeta.hex }]} />
              <Text style={styles.statusText}>
                {game.phase === 'finished' ? 'MATCH COMPLETE' : spectator ? 'SPECTATING UNO' : 'UNO'}
              </Text>
              <Text style={styles.directionChip}>{game.direction === 1 ? '↻ CW' : '↺ CCW'}</Text>
            </View>
            <View style={styles.headerActions}>
              {turnSecondsRemaining !== null && game.phase !== 'finished' ? (
                <View style={[styles.timerPill, turnSecondsRemaining <= 10 && styles.timerPillUrgent]}>
                  <Text style={styles.timerPillText}>{turnSecondsRemaining}s</Text>
                </View>
              ) : null}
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

          {/* Opponents Strip (supports 2–10 players cleanly) */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.opponentsRow}
            style={styles.opponentsScroll}
          >
            {opponents.map((player) => {
              const isActive = game.currentPlayerId === player.id && game.phase !== 'finished';
              const isSpeaking = voice.state.speakingUserIds.includes(player.id);
              return (
                <Pressable
                  key={player.id}
                  onLongPress={() => openPlayerActions(player.id)}
                  style={[
                    styles.opponentChip,
                    isActive && styles.opponentChipActive,
                    isSpeaking && styles.opponentChipSpeaking,
                  ]}
                >
                  <View style={styles.opponentTopRow}>
                    <Text numberOfLines={1} style={styles.opponentName}>
                      {getPlayerName(player.id)}
                    </Text>
                    {player.hasUno ? (
                      <View style={styles.unoBadge}>
                        <Text style={styles.unoBadgeText}>UNO!</Text>
                      </View>
                    ) : null}
                  </View>
                  <View style={styles.opponentBottomRow}>
                    <View style={styles.miniCardRow}>
                      {Array.from({ length: Math.min(player.cardCount, 5) }).map((_, i) => (
                        <View key={i} style={[styles.miniCardBack, i > 0 && styles.miniCardOverlap]} />
                      ))}
                    </View>
                    <Text style={styles.opponentCount}>
                      {player.cardCount} {player.cardCount === 1 ? 'card' : 'cards'}
                    </Text>
                  </View>
                </Pressable>
              );
            })}
          </ScrollView>

          {/* Royal Lounge Table Stage */}
          <View style={styles.tableStage}>
            <View style={[styles.feltSurface, { borderColor: `${activeColorMeta.hex}88` }]}>
              {/* Active Color + Pending Stack Banner */}
              <View style={styles.tableMetaRow}>
                <View style={[styles.activeColorPill, { borderColor: activeColorMeta.hex }]}>
                  <View style={[styles.activeColorDot, { backgroundColor: activeColorMeta.hex }]} />
                  <Text style={[styles.activeColorLabel, { color: activeColorMeta.soft }]}>
                    {activeColorMeta.label}
                  </Text>
                </View>
                {game.pendingDraw ? (
                  <View style={styles.stackPill}>
                    <Text style={styles.stackPillText}>+{game.pendingDraw.count} STACK</Text>
                  </View>
                ) : null}
              </View>

              {/* Center Draw & Discard Piles */}
              <View style={styles.pilesRow}>
                <View style={styles.pileColumn}>
                  <UnoCard
                    faceDown
                    size="pile"
                    playable={isMyTurn && game.canDraw}
                    disabled={!isMyTurn || !game.canDraw}
                    onPress={() => {
                      setSelectedCardId(null);
                      onDrawCard();
                    }}
                  />
                  <Text style={styles.pileCaption}>
                    {isMyTurn && game.canDraw
                      ? game.pendingDraw
                        ? `DRAW +${game.pendingDraw.count}`
                        : 'DRAW'
                      : `DECK · ${game.drawPileCount}`}
                  </Text>
                </View>

                <View style={styles.pileColumn}>
                  <UnoCard
                    card={game.topDiscard}
                    finish={cardFinish}
                    size="pile"
                    activeWildColor={game.topDiscard.color === 'wild' ? game.activeColor : null}
                  />
                  <Text style={styles.pileCaption}>DISCARD · {game.discardCount}</Text>
                </View>
              </View>

              {/* Pass Button (only during awaiting_drawn_decision) */}
              {isMyTurn && game.canPass ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Pass turn"
                  onPress={() => {
                    setSelectedCardId(null);
                    onPassTurn();
                  }}
                  style={styles.passButton}
                >
                  <Text style={styles.passButtonText}>PASS TURN</Text>
                </Pressable>
              ) : null}

              {/* Turn / Action Status Banner */}
              <View style={[styles.statusBanner, isMyTurn && styles.statusBannerActive]}>
                <Text style={styles.statusBannerText}>{statusBanner}</Text>
              </View>
            </View>

            {/* Floating Social Toasts */}
            {latestReaction ? (
              <Animated.View pointerEvents="none" style={[styles.reactionToast, { opacity: reactionOpacity }]}>
                <Text style={styles.reactionToastText}>
                  {latestReaction.senderName} {latestReaction.emoji}
                </Text>
              </Animated.View>
            ) : null}
            {latestSticker && STICKER_BY_ID[latestSticker.stickerId] ? (
              <View pointerEvents="none" style={styles.stickerToast}>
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
              </View>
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
          </View>

          {/* Viewer's Private Hand Fan */}
          {!spectator && game.phase !== 'finished' ? (
            <View style={styles.handSection}>
              <View style={styles.handHeaderRow}>
                <Text style={styles.handHeaderText}>
                  YOUR HAND · {game.viewerHand.length}
                  {viewerSeat?.hasUno ? ' · UNO!' : ''}
                </Text>
                <Text style={styles.handModeHint}>
                  {tapMode === 'two_tap' ? '2-Tap Play' : '1-Tap Play'} ·{' '}
                  {cardFinish === 'dark_luxe' ? 'Dark Luxe' : 'Classic Foil'}
                </Text>
              </View>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.handScrollContent}
              >
                {game.viewerHand.map((card, index) => {
                  const isPlayable = isMyTurn && legalSet.has(card.id);
                  const isSelected = selectedCardId === card.id;
                  const isDimmed = isMyTurn && !isPlayable;
                  return (
                    <View key={card.id} style={[styles.handCardSlot, index > 0 && styles.handCardOverlap]}>
                      <UnoCard
                        card={card}
                        finish={cardFinish}
                        size="hand"
                        playable={isPlayable}
                        dimmed={isDimmed}
                        selected={isSelected}
                        disabled={!isPlayable}
                        onPress={() => handleCardPress(card.id, card.color === 'wild')}
                      />
                    </View>
                  );
                })}
              </ScrollView>
            </View>
          ) : null}

          {/* Fixed Unified Bottom Bar (identical to Ludo: Chat, React [Emojis & Stickers], Voice, More [⋮]) */}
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
                      {(fullReactionTrayVisible ? ALL_REACTIONS : QUICK_REACTIONS).map((emoji) => (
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
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="UNO Settings"
                  style={styles.socialButton}
                  onPress={() => setSettingsVisible(true)}
                >
                  <Text style={styles.socialGlyph}>⋯</Text>
                  <Text style={styles.socialLabel}>MORE</Text>
                </Pressable>
              </View>
            </>
          ) : null}
        </View>

        {/* Wild Color Picker Overlay */}
        {pendingWildCardId ? (
          <View style={styles.overlayBackdrop}>
            <Pressable style={StyleSheet.absoluteFill} onPress={() => setPendingWildCardId(null)} />
            <View style={styles.modalCard}>
              <Text style={styles.modalTitle}>Choose Wild Color</Text>
              <View style={styles.wildGrid}>
                {(['red', 'yellow', 'green', 'blue'] as const).map((color) => (
                  <Pressable
                    key={color}
                    accessibilityRole="button"
                    accessibilityLabel={`Choose ${color}`}
                    onPress={() => handlePickWildColor(color)}
                    style={[styles.wildColorButton, { backgroundColor: ACTIVE_COLOR_META[color].hex }]}
                  >
                    <Text style={styles.wildColorText}>{ACTIVE_COLOR_META[color].label}</Text>
                  </Pressable>
                ))}
              </View>
            </View>
          </View>
        ) : null}

        {/* Victory Overlay */}
        {game.phase === 'finished' ? (
          <View style={styles.overlayBackdrop}>
            <View style={styles.modalCard}>
              <Text style={styles.victoryCrown}>👑</Text>
              <Text style={styles.modalTitle}>
                {game.winnerId ? `${getPlayerName(game.winnerId)} Wins!` : 'Match Complete'}
              </Text>
              <View style={styles.standingsList}>
                {standings.map((p, index) => (
                  <View key={p.id} style={styles.standingRow}>
                    <Text style={styles.standingRank}>#{index + 1}</Text>
                    <Text style={styles.standingName}>{getPlayerName(p.id)}</Text>
                    <Text style={styles.standingCards}>{p.cardCount === 0 ? 'WINNER' : `${p.cardCount} left`}</Text>
                  </View>
                ))}
              </View>
              <Pressable accessibilityRole="button" onPress={onExit} style={styles.primaryModalButton}>
                <Text style={styles.primaryModalButtonText}>Leave match</Text>
              </Pressable>
            </View>
          </View>
        ) : null}

        {/* UNO Settings Sheet (⋯) */}
        {settingsVisible ? (
          <View style={styles.overlayBackdrop}>
            <Pressable style={StyleSheet.absoluteFill} onPress={() => setSettingsVisible(false)} />
            <View style={styles.sheetPanel}>
              <View style={styles.sheetHandle} />
              <View style={styles.sheetHeader}>
                <Text style={styles.modalTitle}>UNO Settings</Text>
                <Pressable onPress={() => setSettingsVisible(false)}>
                  <Text style={styles.sheetClose}>Done</Text>
                </Pressable>
              </View>
              <ScrollView contentContainerStyle={styles.sheetScrollContent}>
                <Text style={styles.settingsLabel}>CARD FINISH</Text>
                <View style={styles.segmentedRow}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ selected: cardFinish === 'dark_luxe' }}
                    onPress={() => updateCardFinish('dark_luxe')}
                    style={[styles.segmentButton, cardFinish === 'dark_luxe' && styles.segmentButtonActive]}
                  >
                    <Text style={[styles.segmentText, cardFinish === 'dark_luxe' && styles.segmentTextActive]}>
                      Dark Luxe
                    </Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ selected: cardFinish === 'classic_foil' }}
                    onPress={() => updateCardFinish('classic_foil')}
                    style={[styles.segmentButton, cardFinish === 'classic_foil' && styles.segmentButtonActive]}
                  >
                    <Text style={[styles.segmentText, cardFinish === 'classic_foil' && styles.segmentTextActive]}>
                      Classic Foil
                    </Text>
                  </Pressable>
                </View>

                <Text style={styles.settingsLabel}>CARD PLAY GESTURE</Text>
                <View style={styles.segmentedRow}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ selected: tapMode === 'two_tap' }}
                    onPress={() => updateTapMode('two_tap')}
                    style={[styles.segmentButton, tapMode === 'two_tap' && styles.segmentButtonActive]}
                  >
                    <Text style={[styles.segmentText, tapMode === 'two_tap' && styles.segmentTextActive]}>
                      2-Tap (Confirm)
                    </Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ selected: tapMode === 'one_tap' }}
                    onPress={() => updateTapMode('one_tap')}
                    style={[styles.segmentButton, tapMode === 'one_tap' && styles.segmentButtonActive]}
                  >
                    <Text style={[styles.segmentText, tapMode === 'one_tap' && styles.segmentTextActive]}>
                      1-Tap (Instant)
                    </Text>
                  </Pressable>
                </View>

                <Text style={styles.settingsLabel}>AUDIO &amp; FEEDBACK</Text>
                <View style={styles.segmentedRow}>
                  <Pressable
                    accessibilityRole="button"
                    onPress={onToggleSound}
                    style={[styles.segmentButton, soundEnabled && styles.segmentButtonActive]}
                  >
                    <Text style={[styles.segmentText, soundEnabled && styles.segmentTextActive]}>
                      Sound effects: {soundEnabled ? 'On' : 'Off'}
                    </Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    onPress={onToggleHaptics}
                    style={[styles.segmentButton, hapticsEnabled && styles.segmentButtonActive]}
                  >
                    <Text style={[styles.segmentText, hapticsEnabled && styles.segmentTextActive]}>
                      Haptic feedback: {hapticsEnabled ? 'On' : 'Off'}
                    </Text>
                  </Pressable>
                </View>
              </ScrollView>
              <Pressable accessibilityRole="button" onPress={confirmExit} style={styles.leaveSheetButton}>
                <Text style={styles.leaveSheetButtonText}>Leave match</Text>
              </Pressable>
            </View>
          </View>
        ) : null}

        {/* Room Voice Chat Sheet */}
        {voiceVisible && game.phase !== 'finished' ? (
          <View style={styles.overlayBackdrop}>
            <Pressable style={StyleSheet.absoluteFill} onPress={() => setVoiceVisible(false)} />
            <View style={styles.sheetPanel}>
              <View style={styles.sheetHandle} />
              <Text style={styles.modalTitle}>Room Voice Chat</Text>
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
              <View style={styles.segmentedRow}>
                {voice.state.status === 'connected' || voice.state.status === 'reconnecting' ? (
                  <Pressable
                    accessibilityRole="button"
                    style={styles.segmentButton}
                    onPress={() => {
                      void voice.leave();
                    }}
                  >
                    <Text style={styles.segmentText}>LEAVE VOICE</Text>
                  </Pressable>
                ) : (
                  <Pressable
                    accessibilityRole="button"
                    style={[styles.segmentButton, styles.segmentButtonActive]}
                    onPress={() => {
                      void voice.join();
                    }}
                  >
                    <Text style={[styles.segmentText, styles.segmentTextActive]}>
                      {spectator ? 'JOIN LISTEN-ONLY' : 'JOIN VOICE'}
                    </Text>
                  </Pressable>
                )}
                {voice.state.status === 'connected' && voice.state.canPublish ? (
                  <Pressable
                    accessibilityRole="button"
                    style={styles.segmentButton}
                    onPress={() => {
                      void voice.toggleMute();
                    }}
                  >
                    <Text style={styles.segmentText}>{voice.state.muted ? 'UNMUTE MIC' : 'MUTE MIC'}</Text>
                  </Pressable>
                ) : null}
              </View>
              {voice.state.canPublish ? (
                <>
                  <Text style={styles.settingsLabel}>INPUT MODE</Text>
                  <View style={styles.segmentedRow}>
                    <Pressable
                      accessibilityRole="button"
                      style={[styles.segmentButton, voice.state.mode === 'push_to_talk' && styles.segmentButtonActive]}
                      onPress={() => {
                        void voice.setMode('push_to_talk');
                      }}
                    >
                      <Text
                        style={[styles.segmentText, voice.state.mode === 'push_to_talk' && styles.segmentTextActive]}
                      >
                        PUSH TO TALK
                      </Text>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      style={[styles.segmentButton, voice.state.mode === 'open_mic' && styles.segmentButtonActive]}
                      onPress={() => {
                        void voice.setMode('open_mic');
                      }}
                    >
                      <Text style={[styles.segmentText, voice.state.mode === 'open_mic' && styles.segmentTextActive]}>
                        OPEN MIC
                      </Text>
                    </Pressable>
                  </View>
                </>
              ) : null}
              <Pressable accessibilityRole="button" onPress={() => setVoiceVisible(false)} style={styles.segmentButton}>
                <Text style={styles.segmentText}>Close</Text>
              </Pressable>
            </View>
          </View>
        ) : null}

        {/* Room Chat Sheet */}
        {chatVisible && game.phase !== 'finished' ? (
          <View style={styles.overlayBackdrop}>
            <Pressable style={StyleSheet.absoluteFill} onPress={() => setChatVisible(false)} />
            <View style={[styles.chatPanel, { marginBottom: chatKeyboardHeight }]}>
              <View style={styles.sheetHeader}>
                <Text style={styles.modalTitle}>Table Chat</Text>
                <Pressable onPress={() => setChatVisible(false)}>
                  <Text style={styles.sheetClose}>Close</Text>
                </Pressable>
              </View>
              <ScrollView
                ref={chatScrollRef}
                style={styles.chatScroll}
                contentContainerStyle={styles.chatScrollContent}
              >
                {chatTimeline.length === 0 ? (
                  <Text style={styles.chatEmpty}>No messages yet. Say hi to the table!</Text>
                ) : (
                  chatTimeline.map((item) =>
                    item.kind === 'chat' ? (
                      <View key={item.key} style={styles.chatBubble}>
                        <Text style={styles.chatSender}>
                          {item.message.senderId === currentUserId ? 'You' : item.message.senderName}
                        </Text>
                        <Text style={styles.chatText}>{item.message.text}</Text>
                      </View>
                    ) : STICKER_BY_ID[item.sticker.stickerId] ? (
                      <View key={item.key} style={styles.chatBubble}>
                        <Text style={styles.chatSender}>
                          {item.sticker.senderId === currentUserId ? 'You' : item.sticker.senderName}
                        </Text>
                        <Image
                          source={{ uri: STICKER_BY_ID[item.sticker.stickerId].uri }}
                          resizeMode="contain"
                          style={styles.chatStickerImg}
                        />
                      </View>
                    ) : null,
                  )
                )}
              </ScrollView>
              {!spectator ? (
                <View style={styles.chatInputRow}>
                  <TextInput
                    value={chatDraft}
                    onChangeText={(value) => setChatDraft(normalizeChatDraft(value))}
                    placeholder="Type a message…"
                    placeholderTextColor="#7C8BA8"
                    style={styles.chatInput}
                    returnKeyType="send"
                    onSubmitEditing={sendChatDraft}
                  />
                  <Pressable accessibilityRole="button" onPress={sendChatDraft} style={styles.chatSendButton}>
                    <Text style={styles.chatSendText}>Send</Text>
                  </Pressable>
                </View>
              ) : (
                <Text style={styles.chatEmpty}>Spectators can read chat and send reactions.</Text>
              )}
            </View>
          </View>
        ) : null}

        {/* Player Actions Sheet (Long-press opponent) */}
        {actionTargetId ? (
          <View style={styles.overlayBackdrop}>
            <Pressable style={StyleSheet.absoluteFill} onPress={() => setActionTargetId(null)} />
            <View style={styles.sheetPanel}>
              <View style={styles.sheetHandle} />
              <Text style={styles.modalTitle}>{actionTargetName}</Text>
              <View style={styles.segmentedRow}>
                {!spectator ? (
                  <Pressable
                    accessibilityRole="button"
                    style={styles.segmentButton}
                    onPress={() => {
                      onSendInteraction(actionTargetId, 'wave');
                      setActionTargetId(null);
                    }}
                  >
                    <Text style={styles.segmentText}>👋 Wave</Text>
                  </Pressable>
                ) : null}
                <Pressable
                  accessibilityRole="button"
                  style={styles.segmentButton}
                  onPress={() => {
                    onMuteUser(actionTargetId, !actionTargetMuted);
                    setActionTargetId(null);
                  }}
                >
                  <Text style={styles.segmentText}>{actionTargetMuted ? 'Unmute' : 'Mute'}</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  disabled={checkingBlockUserId === actionTargetId}
                  style={styles.segmentButton}
                  onPress={() => {
                    const target = actionTargetId;
                    const nextBlocked = !actionTargetBlocked;
                    setActionTargetId(null);
                    void onBlockUser(target, nextBlocked).catch((err) =>
                      Alert.alert('Privacy update failed', err instanceof Error ? err.message : 'Try again.'),
                    );
                  }}
                >
                  <Text style={styles.segmentText}>{actionTargetBlocked ? 'Unblock' : 'Block'}</Text>
                </Pressable>
              </View>
            </View>
          </View>
        ) : null}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: '#090E1C',
  },
  screenContent: {
    flex: 1,
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    gap: 8,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: '#131C35',
    borderWidth: 1,
    borderColor: 'rgba(214, 179, 106, 0.35)',
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  statusText: {
    color: '#F5DFB0',
    fontSize: 11,
    letterSpacing: 1,
    fontFamily: 'Manrope_800ExtraBold',
  },
  directionChip: {
    color: '#9BA9C6',
    fontSize: 10,
    fontFamily: 'Manrope_700Bold',
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  timerPill: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: '#131C35',
    borderWidth: 1,
    borderColor: 'rgba(214, 179, 106, 0.4)',
  },
  timerPillUrgent: {
    borderColor: '#E5484D',
    backgroundColor: 'rgba(229, 72, 77, 0.22)',
  },
  timerPillText: {
    color: '#F7D774',
    fontSize: 12,
    fontFamily: 'Manrope_800ExtraBold',
  },
  headerIconButton: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#141E38',
    borderWidth: 1,
    borderColor: 'rgba(214, 179, 106, 0.35)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerExitIcon: {
    color: '#E5ECF8',
    fontSize: 14,
    fontFamily: 'Manrope_700Bold',
  },
  opponentsScroll: {
    flexGrow: 0,
  },
  opponentsRow: {
    flexDirection: 'row',
    gap: 8,
    paddingVertical: 2,
  },
  opponentChip: {
    minWidth: 112,
    maxWidth: 148,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: '#111A32',
    borderWidth: 1,
    borderColor: 'rgba(155, 169, 198, 0.22)',
    gap: 5,
  },
  opponentChipActive: {
    borderColor: '#F2C14E',
    backgroundColor: '#19254A',
  },
  opponentChipSpeaking: {
    borderColor: '#4ADE80',
  },
  opponentTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  opponentName: {
    flex: 1,
    color: '#F1F5FF',
    fontSize: 12,
    fontFamily: 'Manrope_700Bold',
  },
  unoBadge: {
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 6,
    backgroundColor: '#E5484D',
  },
  unoBadgeText: {
    color: '#FFFFFF',
    fontSize: 9,
    fontFamily: 'Manrope_800ExtraBold',
  },
  opponentBottomRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  miniCardRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  miniCardBack: {
    width: 11,
    height: 16,
    borderRadius: 3,
    backgroundColor: '#8B1E2E',
    borderWidth: 1,
    borderColor: '#E9C46A',
  },
  miniCardOverlap: {
    marginLeft: -5,
  },
  opponentCount: {
    color: '#9BA9C6',
    fontSize: 11,
    fontFamily: 'Manrope_600SemiBold',
  },
  tableStage: {
    flex: 1,
    justifyContent: 'center',
    position: 'relative',
  },
  feltSurface: {
    flex: 1,
    maxHeight: 330,
    borderRadius: 24,
    backgroundColor: '#101A36',
    borderWidth: 2,
    paddingHorizontal: 16,
    paddingVertical: 14,
    justifyContent: 'space-between',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.45,
    shadowRadius: 18,
    elevation: 10,
  },
  tableMetaRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  activeColorPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: '#0A1022',
    borderWidth: 1,
  },
  activeColorDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  activeColorLabel: {
    fontSize: 11,
    letterSpacing: 0.9,
    fontFamily: 'Manrope_800ExtraBold',
  },
  stackPill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: 'rgba(229, 72, 77, 0.25)',
    borderWidth: 1,
    borderColor: '#E5484D',
  },
  stackPillText: {
    color: '#FF9CA0',
    fontSize: 11,
    letterSpacing: 0.8,
    fontFamily: 'Manrope_800ExtraBold',
  },
  pilesRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 28,
  },
  pileColumn: {
    alignItems: 'center',
    gap: 8,
  },
  pileCaption: {
    color: '#C7D2E9',
    fontSize: 11,
    letterSpacing: 0.8,
    fontFamily: 'Manrope_700Bold',
  },
  passButton: {
    paddingHorizontal: 22,
    paddingVertical: 9,
    borderRadius: 999,
    backgroundColor: 'rgba(242, 193, 78, 0.18)',
    borderWidth: 1.5,
    borderColor: '#F2C14E',
  },
  passButtonText: {
    color: '#F7D774',
    fontSize: 12,
    letterSpacing: 1,
    fontFamily: 'Manrope_800ExtraBold',
  },
  statusBanner: {
    width: '100%',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: 'rgba(9, 14, 28, 0.72)',
    borderWidth: 1,
    borderColor: 'rgba(155, 169, 198, 0.2)',
    alignItems: 'center',
  },
  statusBannerActive: {
    borderColor: 'rgba(242, 193, 78, 0.55)',
    backgroundColor: 'rgba(242, 193, 78, 0.12)',
  },
  statusBannerText: {
    color: '#F1F5FF',
    fontSize: 12,
    textAlign: 'center',
    fontFamily: 'Manrope_700Bold',
  },
  handSection: {
    gap: 6,
  },
  handHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
  },
  handHeaderText: {
    color: '#F5DFB0',
    fontSize: 11,
    letterSpacing: 0.9,
    fontFamily: 'Manrope_800ExtraBold',
  },
  handModeHint: {
    color: '#8E9DBB',
    fontSize: 11,
    fontFamily: 'Manrope_600SemiBold',
  },
  handScrollContent: {
    paddingTop: 18,
    paddingBottom: 6,
    paddingHorizontal: 6,
    alignItems: 'flex-end',
  },
  handCardSlot: {
    zIndex: 1,
  },
  handCardOverlap: {
    marginLeft: -16,
  },
  reactionTray: {
    borderRadius: 16,
    backgroundColor: '#121B35',
    borderWidth: 1,
    borderColor: 'rgba(214, 179, 106, 0.35)',
    padding: 10,
    gap: 8,
  },
  reactionTabRow: {
    flexDirection: 'row',
    gap: 8,
  },
  reactionTab: {
    flex: 1,
    paddingVertical: 6,
    borderRadius: 10,
    alignItems: 'center',
    backgroundColor: '#0C1327',
  },
  reactionTabActive: {
    backgroundColor: 'rgba(242, 193, 78, 0.2)',
    borderWidth: 1,
    borderColor: '#F2C14E',
  },
  reactionTabText: {
    color: '#9BA9C6',
    fontSize: 11,
    fontFamily: 'Manrope_800ExtraBold',
  },
  reactionTabTextActive: {
    color: '#F7D774',
  },
  quickReactionBar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-around',
    gap: 6,
  },
  reactionChoice: {
    padding: 6,
  },
  reactionEmoji: {
    fontSize: 24,
  },
  stickerGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: 8,
  },
  stickerChoice: {
    width: '22%',
    aspectRatio: 1,
    borderRadius: 10,
    backgroundColor: '#0B1124',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 4,
  },
  stickerChoiceImage: {
    width: '100%',
    height: '100%',
  },
  pttPill: {
    alignSelf: 'center',
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 999,
    backgroundColor: '#172344',
    borderWidth: 1,
    borderColor: 'rgba(214, 179, 106, 0.5)',
  },
  pttPillLive: {
    backgroundColor: 'rgba(34, 197, 94, 0.25)',
    borderColor: '#4ADE80',
  },
  pttPillMuted: {
    opacity: 0.65,
  },
  pttPillText: {
    color: '#F1F5FF',
    fontSize: 12,
    fontFamily: 'Manrope_700Bold',
  },
  socialBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingVertical: 6,
    paddingHorizontal: 8,
    borderRadius: 18,
    backgroundColor: '#10182E',
    borderWidth: 1,
    borderColor: 'rgba(214, 179, 106, 0.25)',
  },
  socialButton: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 6,
    borderRadius: 12,
    gap: 2,
  },
  voiceButtonActive: {
    backgroundColor: 'rgba(74, 222, 128, 0.14)',
  },
  socialGlyph: {
    fontSize: 18,
    color: '#E5ECF8',
  },
  socialLabel: {
    color: '#9BA9C6',
    fontSize: 9,
    letterSpacing: 0.8,
    fontFamily: 'Manrope_800ExtraBold',
  },
  unreadBadge: {
    position: 'absolute',
    top: -4,
    right: -10,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: '#E5484D',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
  },
  unreadBadgeText: {
    color: '#FFFFFF',
    fontSize: 9,
    fontFamily: 'Manrope_800ExtraBold',
  },
  reactionToast: {
    position: 'absolute',
    top: 12,
    alignSelf: 'center',
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: 'rgba(13, 20, 40, 0.92)',
    borderWidth: 1,
    borderColor: '#E9C46A',
  },
  reactionToastText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontFamily: 'Manrope_700Bold',
  },
  stickerToast: {
    position: 'absolute',
    alignSelf: 'center',
    top: '28%',
    alignItems: 'center',
    gap: 6,
  },
  stickerToastImage: {
    width: 112,
    height: 112,
  },
  stickerToastBadge: {
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: 'rgba(13, 20, 40, 0.92)',
    borderWidth: 1,
    borderColor: '#E9C46A',
  },
  stickerToastSender: {
    color: '#F7D774',
    fontSize: 11,
    fontFamily: 'Manrope_700Bold',
  },
  interactionToast: {
    position: 'absolute',
    bottom: 12,
    alignSelf: 'center',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: 'rgba(20, 31, 61, 0.92)',
  },
  interactionToastText: {
    color: '#F5DFB0',
    fontSize: 12,
    fontFamily: 'Manrope_700Bold',
  },
  socialErrorToast: {
    position: 'absolute',
    bottom: 12,
    left: 12,
    right: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: 'rgba(139, 30, 46, 0.95)',
    borderWidth: 1,
    borderColor: '#E5484D',
  },
  socialErrorToastText: {
    color: '#FFFFFF',
    fontSize: 12,
    textAlign: 'center',
    fontFamily: 'Manrope_600SemiBold',
  },
  overlayBackdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(5, 8, 18, 0.76)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 18,
  },
  modalCard: {
    width: '100%',
    maxWidth: 360,
    borderRadius: 20,
    backgroundColor: '#121B35',
    borderWidth: 1.5,
    borderColor: 'rgba(214, 179, 106, 0.5)',
    padding: 20,
    alignItems: 'center',
    gap: 14,
  },
  modalTitle: {
    color: '#F7D774',
    fontSize: 18,
    fontFamily: 'Manrope_800ExtraBold',
  },
  wildGrid: {
    width: '100%',
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  wildColorButton: {
    width: '47%',
    paddingVertical: 18,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  wildColorText: {
    color: '#FFFFFF',
    fontSize: 14,
    letterSpacing: 1,
    fontFamily: 'Manrope_800ExtraBold',
  },
  victoryCrown: {
    fontSize: 40,
  },
  standingsList: {
    width: '100%',
    gap: 8,
  },
  standingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 12,
    backgroundColor: '#0C1327',
  },
  standingRank: {
    color: '#F2C14E',
    fontSize: 13,
    fontFamily: 'Manrope_800ExtraBold',
    width: 30,
  },
  standingName: {
    flex: 1,
    color: '#F1F5FF',
    fontSize: 13,
    fontFamily: 'Manrope_700Bold',
  },
  standingCards: {
    color: '#9BA9C6',
    fontSize: 12,
    fontFamily: 'Manrope_700Bold',
  },
  primaryModalButton: {
    width: '100%',
    paddingVertical: 13,
    borderRadius: 12,
    backgroundColor: '#F2C14E',
    alignItems: 'center',
  },
  primaryModalButtonText: {
    color: '#0B1020',
    fontSize: 14,
    fontFamily: 'Manrope_800ExtraBold',
  },
  sheetPanel: {
    width: '100%',
    maxWidth: 420,
    maxHeight: '80%',
    borderRadius: 22,
    backgroundColor: '#121B35',
    borderWidth: 1,
    borderColor: 'rgba(214, 179, 106, 0.45)',
    padding: 18,
    gap: 12,
  },
  sheetHandle: {
    alignSelf: 'center',
    width: 42,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(155, 169, 198, 0.4)',
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sheetClose: {
    color: '#F2C14E',
    fontSize: 13,
    fontFamily: 'Manrope_700Bold',
  },
  sheetScrollContent: {
    gap: 12,
    paddingBottom: 6,
  },
  settingsLabel: {
    color: '#9BA9C6',
    fontSize: 11,
    letterSpacing: 0.9,
    fontFamily: 'Manrope_800ExtraBold',
  },
  segmentedRow: {
    flexDirection: 'row',
    gap: 8,
  },
  segmentButton: {
    flex: 1,
    paddingVertical: 11,
    paddingHorizontal: 10,
    borderRadius: 12,
    backgroundColor: '#0C1327',
    borderWidth: 1,
    borderColor: 'rgba(155, 169, 198, 0.25)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentButtonActive: {
    backgroundColor: 'rgba(242, 193, 78, 0.18)',
    borderColor: '#F2C14E',
  },
  segmentText: {
    color: '#C7D2E9',
    fontSize: 12,
    fontFamily: 'Manrope_700Bold',
    textAlign: 'center',
  },
  segmentTextActive: {
    color: '#F7D774',
  },
  leaveSheetButton: {
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: 'rgba(229, 72, 77, 0.18)',
    borderWidth: 1,
    borderColor: '#E5484D',
    alignItems: 'center',
  },
  leaveSheetButtonText: {
    color: '#FF9CA0',
    fontSize: 13,
    fontFamily: 'Manrope_800ExtraBold',
  },
  voiceStatusMeta: {
    color: '#C7D2E9',
    fontSize: 12,
    fontFamily: 'Manrope_600SemiBold',
  },
  voiceNotice: {
    color: '#9BA9C6',
    fontSize: 12,
    fontFamily: 'Manrope_400Regular',
  },
  chatPanel: {
    width: '100%',
    maxWidth: 420,
    height: '66%',
    borderRadius: 22,
    backgroundColor: '#121B35',
    borderWidth: 1,
    borderColor: 'rgba(214, 179, 106, 0.45)',
    padding: 16,
    gap: 10,
  },
  chatScroll: {
    flex: 1,
  },
  chatScrollContent: {
    gap: 8,
    paddingVertical: 4,
  },
  chatEmpty: {
    color: '#8E9DBB',
    fontSize: 12,
    textAlign: 'center',
    paddingVertical: 16,
  },
  chatBubble: {
    padding: 10,
    borderRadius: 12,
    backgroundColor: '#0C1327',
    gap: 3,
  },
  chatSender: {
    color: '#F2C14E',
    fontSize: 11,
    fontFamily: 'Manrope_700Bold',
  },
  chatText: {
    color: '#F1F5FF',
    fontSize: 13,
    fontFamily: 'Manrope_400Regular',
  },
  chatStickerImg: {
    width: 64,
    height: 64,
  },
  chatInputRow: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
  },
  chatInput: {
    flex: 1,
    minHeight: 42,
    borderRadius: 12,
    backgroundColor: '#0C1327',
    borderWidth: 1,
    borderColor: 'rgba(155, 169, 198, 0.28)',
    color: '#F1F5FF',
    paddingHorizontal: 12,
    fontSize: 13,
  },
  chatSendButton: {
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderRadius: 12,
    backgroundColor: '#F2C14E',
  },
  chatSendText: {
    color: '#0B1020',
    fontSize: 12,
    fontFamily: 'Manrope_800ExtraBold',
  },
});
