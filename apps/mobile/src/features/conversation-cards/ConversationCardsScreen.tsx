import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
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
import {
  CONVERSATION_QUESTION_BANK,
  getConversationPackMeta,
  type ConversationCardsPublicView,
  type ConversationIntensityFilter,
  type ConversationPackId,
} from '@friendly-clash/game-core';
import type { LobbyView, RoomSocialChatMessage, RoomSocialStickerId, ServerPayload } from '@friendly-clash/protocol';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ConversationCard } from './ConversationCard';
import { QuestionPackSelector } from './QuestionPackSelector';
import { loadFavoriteCardIds, saveFavoriteCardIds } from './favorites';
import { useVoiceChat } from '../rooms/useVoiceChat';
import type { VoiceTokenPayload } from '../../lib/voice-chat-controller';
import { STICKER_BY_ID, STICKER_PACK } from '../rooms/stickers/stickerPack';

const QUICK_REACTIONS = ['👍', '❤️', '😂', '🔥', '👏', '🥹', '🤔', '💯', '🙌', '✨'];

type Props = {
  visible: boolean;
  game: ConversationCardsPublicView;
  lobby: LobbyView | null;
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
  onNextCard: (expectedCardId?: string) => boolean | void;
  onSkipCard: (expectedCardId?: string) => boolean | void;
  onChangePack: (packId: ConversationPackId, intensity: ConversationIntensityFilter) => boolean | void;
  onEndSession: () => boolean | void;
  onExit: () => void;
};

export function ConversationCardsScreen({
  visible,
  game,
  lobby,
  currentUserId,
  spectator,
  chatMessages,
  unreadChatCount,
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
  onNextCard,
  onSkipCard,
  onChangePack,
  onEndSession,
  onExit,
}: Props) {
  const insets = useSafeAreaInsets();
  const [chatOpen, setChatOpen] = useState(false);
  const [reactionsOpen, setReactionsOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [favoritesOpen, setFavoritesOpen] = useState(false);
  const [chatDraft, setChatDraft] = useState('');
  const [favoriteIds, setFavoriteIds] = useState<string[]>([]);
  const [reactionBanner, setReactionBanner] = useState<string | null>(null);
  const [stickerBanner, setStickerBanner] = useState<{ senderName: string; stickerId: RoomSocialStickerId } | null>(
    null,
  );
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const chatScrollRef = useRef<ScrollView | null>(null);

  const voice = useVoiceChat({
    roomCode: visible && game.phase !== 'finished' ? (lobby?.roomCode ?? null) : null,
    spectator,
    fetchToken: async () => {
      if (!onRequestVoiceToken) {
        const err = new Error('Voice chat is unavailable in this room. Text chat remains available.') as Error & {
          code?: string;
        };
        err.code = 'VOICE_NOT_CONFIGURED';
        throw err;
      }
      return onRequestVoiceToken();
    },
  });
  const voiceConnected = voice.state.status === 'connected';
  const voiceMuted = voice.state.muted;

  useEffect(() => {
    void loadFavoriteCardIds().then(setFavoriteIds);
  }, []);

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const showSub = Keyboard.addListener(showEvent, (e) => setKeyboardHeight(e.endCoordinates.height));
    const hideSub = Keyboard.addListener(hideEvent, () => setKeyboardHeight(0));
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  useEffect(() => {
    if (!latestReaction) return;
    setReactionBanner(`${latestReaction.senderName} ${latestReaction.emoji}`);
    const timer = setTimeout(() => setReactionBanner(null), 2600);
    return () => clearTimeout(timer);
  }, [latestReaction]);

  useEffect(() => {
    if (!latestSticker) return;
    setStickerBanner({ senderName: latestSticker.senderName, stickerId: latestSticker.stickerId });
    const timer = setTimeout(() => setStickerBanner(null), 2800);
    return () => clearTimeout(timer);
  }, [latestSticker]);

  useEffect(() => {
    if (chatOpen) onChatRead();
  }, [chatOpen, chatMessages.length, onChatRead]);

  const packMeta = getConversationPackMeta(game.packId);
  const isHost = !spectator && currentUserId === game.hostId;
  const activeSpeaker = useMemo(() => {
    if (game.ruleset !== 'round_robin') return null;
    const speaker = game.players[game.currentSpeakerIndex];
    if (!speaker) return null;
    const lobbyPlayer = lobby?.players.find((p) => p.userId === speaker.id);
    return {
      id: speaker.id,
      name: lobbyPlayer?.displayName ?? lobbyPlayer?.username ?? `Player ${speaker.seat + 1}`,
    };
  }, [game.currentSpeakerIndex, game.players, game.ruleset, lobby?.players]);

  const canAdvance =
    !spectator &&
    game.phase === 'discussing' &&
    Boolean(game.currentCard) &&
    (game.ruleset === 'group_discussion' || isHost || activeSpeaker?.id === currentUserId);

  const favoriteCards = useMemo(
    () => CONVERSATION_QUESTION_BANK.filter((card) => favoriteIds.includes(card.id)),
    [favoriteIds],
  );

  const toggleFavorite = (cardId: string) => {
    setFavoriteIds((prev) => {
      const next = prev.includes(cardId) ? prev.filter((id) => id !== cardId) : [...prev, cardId];
      void saveFavoriteCardIds(next);
      return next;
    });
  };

  const handleSendChat = () => {
    const trimmed = chatDraft.trim();
    if (!trimmed) return;
    if (onSendChat(trimmed)) {
      setChatDraft('');
      setTimeout(() => chatScrollRef.current?.scrollToEnd({ animated: true }), 60);
    }
  };

  const confirmEndSession = () => {
    Alert.alert('End conversation?', 'This will end the session for everyone in the room.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'End Session',
        style: 'destructive',
        onPress: () => {
          setMoreOpen(false);
          onEndSession();
        },
      },
    ]);
  };

  const activeSticker = stickerBanner ? STICKER_BY_ID[stickerBanner.stickerId] : null;

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="fullScreen" onRequestClose={onExit}>
      <View style={[styles.root, { paddingTop: Math.max(insets.top, 12) }]}>
        <StatusBar barStyle="light-content" backgroundColor="#070B16" />

        <View style={styles.topBar}>
          <View style={styles.topMeta}>
            <Text style={styles.topEyebrow}>CONVERSATION CARDS</Text>
            <Text style={styles.topTitle}>
              {packMeta.title} · {game.ruleset === 'round_robin' ? 'Round Robin' : 'Group Discussion'}
            </Text>
          </View>
          <Pressable accessibilityRole="button" onPress={onExit} style={styles.exitButton}>
            <Text style={styles.exitText}>Leave</Text>
          </Pressable>
        </View>

        {game.ruleset === 'round_robin' && activeSpeaker && game.phase === 'discussing' ? (
          <View style={styles.speakerBanner}>
            <Text style={styles.speakerBannerText}>
              {activeSpeaker.id === currentUserId
                ? 'Your turn to answer this card'
                : `${activeSpeaker.name}'s turn to answer`}
            </Text>
          </View>
        ) : null}

        {reactionBanner ? (
          <View style={styles.toastBanner}>
            <Text style={styles.toastText}>{reactionBanner}</Text>
          </View>
        ) : null}

        {activeSticker && stickerBanner ? (
          <View style={styles.stickerToast}>
            <Image source={{ uri: activeSticker.uri }} style={styles.stickerToastImg} resizeMode="contain" />
            <Text style={styles.toastText}>{stickerBanner.senderName}</Text>
          </View>
        ) : null}

        {socialError ? (
          <View style={styles.errorBanner}>
            <Text style={styles.errorText}>{socialError}</Text>
          </View>
        ) : null}

        <View style={styles.stage}>
          {game.phase === 'finished' || !game.currentCard ? (
            <View style={styles.summaryCard}>
              <Text style={styles.summaryGlyph}>✦</Text>
              <Text style={styles.summaryTitle}>Session Complete</Text>
              <Text style={styles.summarySubtitle}>
                {game.cardsDiscussed} cards discussed · {game.cardsSkipped} skipped
              </Text>
              <Pressable accessibilityRole="button" onPress={onExit} style={styles.primaryAction}>
                <Text style={styles.primaryActionText}>Return to Rooms</Text>
              </Pressable>
            </View>
          ) : (
            <>
              <ConversationCard
                card={game.currentCard}
                position={game.cardPosition}
                total={game.totalCards}
                isFavorite={favoriteIds.includes(game.currentCard.id)}
                canSwipe={canAdvance}
                onToggleFavorite={toggleFavorite}
                onSwipeNext={() => onNextCard(game.currentCard?.id)}
              />

              {!spectator ? (
                <View style={styles.controlsRow}>
                  <Pressable
                    accessibilityRole="button"
                    disabled={!canAdvance}
                    onPress={() => onSkipCard(game.currentCard?.id)}
                    style={[styles.secondaryAction, !canAdvance && styles.actionDisabled]}
                  >
                    <Text style={styles.secondaryActionText}>Skip</Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    disabled={!canAdvance}
                    onPress={() => onNextCard(game.currentCard?.id)}
                    style={[styles.primaryAction, !canAdvance && styles.actionDisabled]}
                  >
                    <Text style={styles.primaryActionText}>Next Card →</Text>
                  </Pressable>
                </View>
              ) : (
                <Text style={styles.spectatorHint}>Viewing as spectator</Text>
              )}
            </>
          )}
        </View>

        {/* Shared 4-button fixed bottom social HUD */}
        <View style={[styles.bottomHud, { paddingBottom: Math.max(insets.bottom, 12) }]}>
          <Pressable accessibilityRole="button" onPress={() => setChatOpen(true)} style={styles.hudButton}>
            <Text style={styles.hudGlyph}>💬</Text>
            <Text style={styles.hudLabel}>Chat</Text>
            {unreadChatCount > 0 ? (
              <View style={styles.unreadDot}>
                <Text style={styles.unreadText}>{unreadChatCount > 9 ? '9+' : unreadChatCount}</Text>
              </View>
            ) : null}
          </Pressable>

          <Pressable accessibilityRole="button" onPress={() => setReactionsOpen(true)} style={styles.hudButton}>
            <Text style={styles.hudGlyph}>✨</Text>
            <Text style={styles.hudLabel}>React</Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            onPress={() => {
              if (!voiceConnected) {
                void voice.join();
              } else {
                void voice.toggleMute();
              }
            }}
            style={[styles.hudButton, voiceConnected && !voiceMuted && styles.hudButtonActive]}
          >
            <Text style={styles.hudGlyph}>{voiceConnected ? (voiceMuted ? '🔇' : '🎙️') : '🎧'}</Text>
            <Text style={styles.hudLabel}>{voiceConnected ? (voiceMuted ? 'Muted' : 'Voice On') : 'Voice'}</Text>
          </Pressable>

          <Pressable accessibilityRole="button" onPress={() => setMoreOpen(true)} style={styles.hudButton}>
            <Text style={styles.hudGlyph}>⋯</Text>
            <Text style={styles.hudLabel}>More</Text>
          </Pressable>
        </View>

        {/* Chat Modal */}
        <Modal visible={chatOpen} transparent animationType="slide" onRequestClose={() => setChatOpen(false)}>
          <View style={styles.sheetBackdrop}>
            <View style={[styles.sheetCard, { marginBottom: keyboardHeight }]}>
              <View style={styles.sheetHeader}>
                <Text style={styles.sheetTitle}>Room Chat</Text>
                <Pressable onPress={() => setChatOpen(false)}>
                  <Text style={styles.sheetClose}>Close</Text>
                </Pressable>
              </View>
              <ScrollView ref={chatScrollRef} style={styles.chatList} contentContainerStyle={styles.chatListContent}>
                {chatMessages.length === 0 ? (
                  <Text style={styles.emptySheetText}>No messages yet. Say hello to your circle.</Text>
                ) : (
                  chatMessages.map((msg) => (
                    <View key={msg.id} style={styles.chatBubble}>
                      <Text style={styles.chatSender}>{msg.senderName}</Text>
                      <Text style={styles.chatText}>{msg.text}</Text>
                    </View>
                  ))
                )}
              </ScrollView>
              {!spectator ? (
                <View style={styles.chatComposer}>
                  <TextInput
                    value={chatDraft}
                    onChangeText={setChatDraft}
                    placeholder="Type a message..."
                    placeholderTextColor="#7C89A6"
                    style={styles.chatInput}
                    returnKeyType="send"
                    onSubmitEditing={handleSendChat}
                  />
                  <Pressable onPress={handleSendChat} style={styles.chatSendBtn}>
                    <Text style={styles.chatSendText}>Send</Text>
                  </Pressable>
                </View>
              ) : null}
            </View>
          </View>
        </Modal>

        {/* Reactions & Stickers Modal */}
        <Modal visible={reactionsOpen} transparent animationType="fade" onRequestClose={() => setReactionsOpen(false)}>
          <View style={styles.sheetBackdrop}>
            <View style={styles.sheetCard}>
              <View style={styles.sheetHeader}>
                <Text style={styles.sheetTitle}>Reactions & Stickers</Text>
                <Pressable onPress={() => setReactionsOpen(false)}>
                  <Text style={styles.sheetClose}>Close</Text>
                </Pressable>
              </View>
              <View style={styles.emojiGrid}>
                {QUICK_REACTIONS.map((emoji) => (
                  <Pressable
                    key={emoji}
                    onPress={() => {
                      onSendReaction(emoji);
                      setReactionsOpen(false);
                    }}
                    style={styles.emojiTile}
                  >
                    <Text style={styles.emojiText}>{emoji}</Text>
                  </Pressable>
                ))}
              </View>
              {onSendSticker ? (
                <View style={styles.stickerGrid}>
                  {STICKER_PACK.map((sticker) => (
                    <Pressable
                      key={sticker.id}
                      onPress={() => {
                        onSendSticker(sticker.id);
                        setReactionsOpen(false);
                      }}
                      style={styles.stickerTile}
                    >
                      <Image source={{ uri: sticker.uri }} style={styles.stickerImg} resizeMode="contain" />
                      <Text style={styles.stickerLabel} numberOfLines={1}>
                        {sticker.label}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              ) : null}
            </View>
          </View>
        </Modal>

        {/* More Menu Modal */}
        <Modal visible={moreOpen} transparent animationType="slide" onRequestClose={() => setMoreOpen(false)}>
          <View style={styles.sheetBackdrop}>
            <View style={styles.sheetCard}>
              <View style={styles.sheetHeader}>
                <Text style={styles.sheetTitle}>Session Settings</Text>
                <Pressable onPress={() => setMoreOpen(false)}>
                  <Text style={styles.sheetClose}>Close</Text>
                </Pressable>
              </View>
              <ScrollView style={styles.moreScroll} contentContainerStyle={styles.moreContent}>
                <View style={styles.toggleRow}>
                  <Pressable onPress={onToggleSound} style={styles.toggleChip}>
                    <Text style={styles.toggleChipText}>Sound: {soundEnabled ? 'On' : 'Off'}</Text>
                  </Pressable>
                  <Pressable onPress={onToggleHaptics} style={styles.toggleChip}>
                    <Text style={styles.toggleChipText}>Haptics: {hapticsEnabled ? 'On' : 'Off'}</Text>
                  </Pressable>
                  <Pressable
                    onPress={() => {
                      setMoreOpen(false);
                      setFavoritesOpen(true);
                    }}
                    style={styles.toggleChip}
                  >
                    <Text style={styles.toggleChipText}>Favorites ({favoriteIds.length})</Text>
                  </Pressable>
                </View>

                {voiceConnected ? (
                  <Pressable onPress={() => void voice.leave()} style={styles.secondaryAction}>
                    <Text style={styles.secondaryActionText}>Leave Voice Chat</Text>
                  </Pressable>
                ) : null}

                {isHost && game.phase === 'discussing' ? (
                  <View style={styles.packSwitchWrap}>
                    <QuestionPackSelector
                      selectedPack={game.packId}
                      selectedIntensity={game.intensity}
                      compact
                      onSelectPack={(packId) => {
                        onChangePack(packId, game.intensity);
                        setMoreOpen(false);
                      }}
                      onSelectIntensity={(intensity) => {
                        onChangePack(game.packId, intensity);
                        setMoreOpen(false);
                      }}
                    />
                  </View>
                ) : null}

                {isHost && game.phase === 'discussing' ? (
                  <Pressable onPress={confirmEndSession} style={styles.dangerButton}>
                    <Text style={styles.dangerButtonText}>End Conversation Session</Text>
                  </Pressable>
                ) : null}
              </ScrollView>
            </View>
          </View>
        </Modal>

        {/* Local Favorites Modal */}
        <Modal visible={favoritesOpen} transparent animationType="slide" onRequestClose={() => setFavoritesOpen(false)}>
          <View style={styles.sheetBackdrop}>
            <View style={styles.sheetCard}>
              <View style={styles.sheetHeader}>
                <Text style={styles.sheetTitle}>Saved Favorite Cards</Text>
                <Pressable onPress={() => setFavoritesOpen(false)}>
                  <Text style={styles.sheetClose}>Close</Text>
                </Pressable>
              </View>
              <ScrollView style={styles.moreScroll} contentContainerStyle={styles.moreContent}>
                {favoriteCards.length === 0 ? (
                  <Text style={styles.emptySheetText}>Tap the heart icon on any card to save it locally.</Text>
                ) : (
                  favoriteCards.map((card) => (
                    <View key={card.id} style={styles.favoriteRow}>
                      <Text style={styles.favoritePrompt}>{card.prompt}</Text>
                      <Pressable onPress={() => toggleFavorite(card.id)}>
                        <Text style={styles.removeFavorite}>Remove</Text>
                      </Pressable>
                    </View>
                  ))
                )}
              </ScrollView>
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
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255, 255, 255, 0.08)',
  },
  topMeta: { flex: 1, gap: 2 },
  topEyebrow: {
    color: '#E5B95C',
    fontSize: 11,
    fontFamily: 'Manrope_800ExtraBold',
    letterSpacing: 1.4,
  },
  topTitle: {
    color: '#F7F9FF',
    fontSize: 15,
    fontFamily: 'Manrope_700Bold',
  },
  exitButton: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.16)',
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
  },
  exitText: {
    color: '#F7F9FF',
    fontSize: 13,
    fontFamily: 'Manrope_700Bold',
  },
  speakerBanner: {
    marginHorizontal: 18,
    marginTop: 12,
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 999,
    backgroundColor: 'rgba(229, 185, 92, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(229, 185, 92, 0.45)',
    alignSelf: 'center',
  },
  speakerBannerText: {
    color: '#F4D58D',
    fontSize: 12,
    fontFamily: 'Manrope_800ExtraBold',
  },
  toastBanner: {
    alignSelf: 'center',
    marginTop: 8,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: 'rgba(24, 34, 62, 0.92)',
  },
  stickerToast: {
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 8,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 16,
    backgroundColor: 'rgba(24, 34, 62, 0.92)',
  },
  stickerToastImg: { width: 34, height: 34 },
  toastText: {
    color: '#F7F9FF',
    fontSize: 13,
    fontFamily: 'Manrope_700Bold',
  },
  errorBanner: {
    marginHorizontal: 18,
    marginTop: 8,
    padding: 10,
    borderRadius: 12,
    backgroundColor: 'rgba(229, 72, 77, 0.16)',
  },
  errorText: {
    color: '#FF9DA0',
    fontSize: 12,
    fontFamily: 'Manrope_700Bold',
    textAlign: 'center',
  },
  stage: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 20,
    gap: 20,
  },
  controlsRow: {
    flexDirection: 'row',
    width: '100%',
    gap: 12,
  },
  primaryAction: {
    flex: 2,
    minHeight: 52,
    borderRadius: 16,
    backgroundColor: '#E5B95C',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 18,
  },
  primaryActionText: {
    color: '#070B16',
    fontSize: 15,
    fontFamily: 'Manrope_800ExtraBold',
  },
  secondaryAction: {
    flex: 1,
    minHeight: 52,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.16)',
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
  },
  secondaryActionText: {
    color: '#F7F9FF',
    fontSize: 14,
    fontFamily: 'Manrope_700Bold',
  },
  actionDisabled: {
    opacity: 0.4,
  },
  spectatorHint: {
    color: '#9BA8C7',
    fontSize: 13,
    fontFamily: 'Manrope_700Bold',
  },
  summaryCard: {
    width: '100%',
    padding: 28,
    borderRadius: 24,
    backgroundColor: '#11182E',
    borderWidth: 1,
    borderColor: 'rgba(229, 185, 92, 0.4)',
    alignItems: 'center',
    gap: 12,
  },
  summaryGlyph: { fontSize: 32, color: '#E5B95C' },
  summaryTitle: { color: '#F7F9FF', fontSize: 22, fontFamily: 'Manrope_800ExtraBold' },
  summarySubtitle: { color: '#9BA8C7', fontSize: 14, fontFamily: 'Manrope_700Bold', marginBottom: 8 },
  bottomHud: {
    flexDirection: 'row',
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.08)',
    backgroundColor: '#0A1021',
    paddingTop: 10,
    paddingHorizontal: 12,
    gap: 8,
  },
  hudButton: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    borderRadius: 14,
    backgroundColor: 'rgba(255, 255, 255, 0.04)',
    position: 'relative',
  },
  hudButtonActive: {
    backgroundColor: 'rgba(229, 185, 92, 0.18)',
    borderWidth: 1,
    borderColor: 'rgba(229, 185, 92, 0.45)',
  },
  hudGlyph: { fontSize: 18 },
  hudLabel: { color: '#D3DCF2', fontSize: 11, fontFamily: 'Manrope_700Bold', marginTop: 2 },
  unreadDot: {
    position: 'absolute',
    top: 4,
    right: 10,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: '#E5484D',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  unreadText: { color: '#FFFFFF', fontSize: 10, fontFamily: 'Manrope_800ExtraBold' },
  sheetBackdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(5, 8, 18, 0.72)',
  },
  sheetCard: {
    backgroundColor: '#0F162B',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    maxHeight: '80%',
    gap: 14,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sheetTitle: { color: '#F7F9FF', fontSize: 17, fontFamily: 'Manrope_800ExtraBold' },
  sheetClose: { color: '#E5B95C', fontSize: 14, fontFamily: 'Manrope_700Bold' },
  chatList: { maxHeight: 280 },
  chatListContent: { gap: 10, paddingBottom: 8 },
  chatBubble: {
    padding: 10,
    borderRadius: 12,
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    gap: 2,
  },
  chatSender: { color: '#E5B95C', fontSize: 11, fontFamily: 'Manrope_800ExtraBold' },
  chatText: { color: '#F7F9FF', fontSize: 14, fontFamily: 'Manrope_400Regular' },
  chatComposer: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  chatInput: {
    flex: 1,
    minHeight: 44,
    borderRadius: 12,
    paddingHorizontal: 12,
    backgroundColor: 'rgba(255, 255, 255, 0.07)',
    color: '#F7F9FF',
    fontFamily: 'Manrope_400Regular',
  },
  chatSendBtn: {
    paddingHorizontal: 16,
    minHeight: 44,
    borderRadius: 12,
    backgroundColor: '#E5B95C',
    alignItems: 'center',
    justifyContent: 'center',
  },
  chatSendText: { color: '#070B16', fontSize: 13, fontFamily: 'Manrope_800ExtraBold' },
  emptySheetText: {
    color: '#9BA8C7',
    fontSize: 13,
    fontFamily: 'Manrope_400Regular',
    textAlign: 'center',
    padding: 16,
  },
  emojiGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  emojiTile: {
    width: 48,
    height: 48,
    borderRadius: 14,
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  emojiText: { fontSize: 24 },
  stickerGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  stickerTile: {
    width: '22%',
    alignItems: 'center',
    padding: 6,
    borderRadius: 12,
    backgroundColor: 'rgba(255, 255, 255, 0.04)',
    gap: 4,
  },
  stickerImg: { width: 44, height: 44 },
  stickerLabel: { color: '#9BA8C7', fontSize: 10, fontFamily: 'Manrope_700Bold' },
  moreScroll: { maxHeight: 460 },
  moreContent: { gap: 14, paddingBottom: 16 },
  toggleRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  toggleChip: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
  },
  toggleChipText: { color: '#F7F9FF', fontSize: 12, fontFamily: 'Manrope_700Bold' },
  packSwitchWrap: {
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.08)',
  },
  dangerButton: {
    minHeight: 48,
    borderRadius: 14,
    backgroundColor: 'rgba(229, 72, 77, 0.18)',
    borderWidth: 1,
    borderColor: 'rgba(229, 72, 77, 0.5)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  dangerButtonText: { color: '#FF9DA0', fontSize: 14, fontFamily: 'Manrope_800ExtraBold' },
  favoriteRow: {
    padding: 12,
    borderRadius: 12,
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    gap: 6,
  },
  favoritePrompt: { color: '#F7F9FF', fontSize: 14, lineHeight: 20, fontFamily: 'Manrope_600SemiBold' },
  removeFavorite: { color: '#FF9DA0', fontSize: 12, fontFamily: 'Manrope_700Bold' },
});
