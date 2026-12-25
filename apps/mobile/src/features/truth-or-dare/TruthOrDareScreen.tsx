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
  MAX_CUSTOM_PROMPT_LENGTH,
  MAX_TRUTH_OR_DARE_ANSWER_LENGTH,
  MIN_CUSTOM_PROMPT_LENGTH,
  TRUTH_OR_DARE_INTENSITY_META,
  type TruthOrDareIntensity,
  type TruthOrDareIntensityFilter,
  type TruthOrDarePromptType,
  type TruthOrDarePublicView,
} from '@friendly-clash/game-core';
import type { LobbyView, RoomSocialChatMessage, RoomSocialStickerId, ServerPayload } from '@friendly-clash/protocol';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useVoiceChat } from '../rooms/useVoiceChat';
import type { VoiceTokenPayload } from '../../lib/voice-chat-controller';
import { STICKER_BY_ID, STICKER_PACK } from '../rooms/stickers/stickerPack';

const QUICK_REACTIONS = ['👍', '❤️', '😂', '🔥', '👏', '😱', '🤔', '💯', '🙌', '✨'];

const INTENSITY_FILTERS: readonly {
  readonly id: TruthOrDareIntensityFilter;
  readonly label: string;
  readonly accent: string;
}[] = [
  { id: 'all', label: 'All Tiers', accent: '#f5c451' },
  { id: 'light', label: 'Light', accent: '#34d399' },
  { id: 'medium', label: 'Medium', accent: '#f59e0b' },
  { id: 'spicy', label: 'Spicy', accent: '#f97316' },
];

type Props = {
  visible: boolean;
  game: TruthOrDarePublicView;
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
  onChoosePromptType: (choice: TruthOrDarePromptType) => boolean | void;
  onSubmitAnswer: (text: string, expectedPromptId?: string) => boolean | void;
  onMarkSpoken: (expectedPromptId?: string) => boolean | void;
  onConfirmCompletion: (expectedPromptId?: string, force?: boolean) => boolean | void;
  onPassPrompt: (expectedPromptId?: string) => boolean | void;
  onAddCustomPrompt: (
    promptType: TruthOrDarePromptType,
    intensity: TruthOrDareIntensity,
    text: string,
  ) => boolean | void;
  onSetIntensity: (intensity: TruthOrDareIntensityFilter) => boolean | void;
  onEndSession: () => boolean | void;
  onExit: () => void;
};

export function TruthOrDareScreen({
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
  onChoosePromptType,
  onSubmitAnswer,
  onMarkSpoken,
  onConfirmCompletion,
  onPassPrompt,
  onAddCustomPrompt,
  onSetIntensity,
  onEndSession,
  onExit,
}: Props) {
  const insets = useSafeAreaInsets();
  const [chatOpen, setChatOpen] = useState(false);
  const [reactionsOpen, setReactionsOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [customModalOpen, setCustomModalOpen] = useState(false);
  const [customType, setCustomType] = useState<TruthOrDarePromptType>('truth');
  const [customIntensity, setCustomIntensity] = useState<TruthOrDareIntensity>('medium');
  const [customText, setCustomText] = useState('');
  const [customError, setCustomError] = useState<string | null>(null);
  const [chatDraft, setChatDraft] = useState('');
  const [answerDraft, setAnswerDraft] = useState('');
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
    setAnswerDraft('');
  }, [game.currentPrompt?.id, game.turnNumber]);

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

  const playerNames = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of lobby?.players ?? []) {
      map.set(p.userId, p.displayName || p.username);
    }
    return map;
  }, [lobby]);

  const nameFor = (userId: string | null | undefined) => {
    if (!userId) return 'Player';
    if (userId === currentUserId) return 'You';
    return playerNames.get(userId) ?? 'Player';
  };

  const isHost = !spectator && game.hostId === currentUserId;
  const isActivePlayer = !spectator && game.currentPlayerId === currentUserId;
  const viewerPlayer = useMemo(
    () => game.players.find((p) => p.id === currentUserId) ?? null,
    [currentUserId, game.players],
  );
  const viewerConfirmed = game.confirmedByIds.includes(currentUserId);
  const activePlayerName = nameFor(game.currentPlayerId);
  const activeIntensityLabel = INTENSITY_FILTERS.find((item) => item.id === game.intensity)?.label ?? 'All Tiers';
  const promptIntensityMeta = game.currentPrompt
    ? (TRUTH_OR_DARE_INTENSITY_META.find((m) => m.id === game.currentPrompt?.intensity) ?? null)
    : null;

  const handleSendChat = () => {
    const trimmed = chatDraft.trim();
    if (!trimmed) return;
    if (onSendChat(trimmed)) {
      setChatDraft('');
    }
  };

  const handleSubmitAnswer = () => {
    const trimmed = answerDraft.trim();
    if (!trimmed || !game.currentPrompt) return;
    onSubmitAnswer(trimmed, game.currentPrompt.id);
    setAnswerDraft('');
  };

  const handleAddCustomPrompt = () => {
    const trimmed = customText.trim();
    if (trimmed.length < MIN_CUSTOM_PROMPT_LENGTH) {
      setCustomError(`Prompt must be at least ${MIN_CUSTOM_PROMPT_LENGTH} characters.`);
      return;
    }
    if (trimmed.length > MAX_CUSTOM_PROMPT_LENGTH) {
      setCustomError(`Prompt must be ${MAX_CUSTOM_PROMPT_LENGTH} characters or fewer.`);
      return;
    }
    setCustomError(null);
    onAddCustomPrompt(customType, customIntensity, trimmed);
    setCustomText('');
    setCustomModalOpen(false);
  };

  const confirmEndSession = () => {
    Alert.alert('End Truth or Dare Session?', 'This will wrap up the session for everyone in the room.', [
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

  const confirmLeave = () => {
    Alert.alert('Leave Room?', 'You can reconnect within 2 minutes if the session is still active.', [
      { text: 'Stay', style: 'cancel' },
      { text: 'Leave', style: 'destructive', onPress: onExit },
    ]);
  };

  if (!visible) return null;

  return (
    <Modal visible={visible} animationType="fade" statusBarTranslucent onRequestClose={confirmLeave}>
      <StatusBar barStyle="light-content" backgroundColor="#070a14" />
      <View style={[styles.root, { paddingTop: Math.max(insets.top, 12), paddingBottom: Math.max(insets.bottom, 8) }]}>
        {/* Header */}
        <View style={styles.header}>
          <Pressable style={styles.backBtn} onPress={confirmLeave} accessibilityLabel="Leave room">
            <Text style={styles.backBtnText}>←</Text>
          </Pressable>
          <View style={styles.headerCenter}>
            <Text style={styles.headerTitle}>TRUTH OR DARE</Text>
            <Text style={styles.headerSubtitle}>
              Turn {game.turnNumber} • {game.turnsCompleted} Done • {game.turnsPassed} Passed • {activeIntensityLabel}
            </Text>
          </View>
          <View style={styles.intensityPill}>
            <Text style={styles.intensityPillText}>{activeIntensityLabel}</Text>
          </View>
        </View>

        {socialError ? (
          <View style={styles.errorBanner}>
            <Text style={styles.errorBannerText}>{socialError}</Text>
          </View>
        ) : null}

        {reactionBanner ? (
          <View style={styles.reactionToast}>
            <Text style={styles.reactionToastText}>{reactionBanner}</Text>
          </View>
        ) : null}

        {stickerBanner && STICKER_BY_ID[stickerBanner.stickerId] ? (
          <View style={styles.stickerToast}>
            <Image source={{ uri: STICKER_BY_ID[stickerBanner.stickerId].uri }} style={styles.stickerToastImg} />
            <Text style={styles.stickerToastText}>{stickerBanner.senderName}</Text>
          </View>
        ) : null}

        {/* Main scrollable game surface */}
        <ScrollView style={styles.body} contentContainerStyle={styles.bodyContent} keyboardShouldPersistTaps="handled">
          {/* Round Robin Player Strip with Pass Tokens & Streak Indicators */}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.playerStrip}>
            {game.players.map((p) => {
              const active = p.id === game.currentPlayerId && game.phase !== 'finished';
              return (
                <View key={p.id} style={[styles.playerChip, active && styles.playerChipActive]}>
                  <View style={styles.playerChipTop}>
                    <Text style={[styles.playerChipName, active && styles.playerChipNameActive]} numberOfLines={1}>
                      {nameFor(p.id)}
                      {p.isHost ? ' ★' : ''}
                    </Text>
                    {p.hasConfirmedCompletion ? <Text style={styles.confirmDot}>✓</Text> : null}
                  </View>
                  <View style={styles.playerChipMeta}>
                    <Text style={styles.tokenBadge}>🎟 {p.passTokensRemaining}</Text>
                    {p.mustChooseDare ? (
                      <Text style={styles.dareLockBadge}>Dare Next</Text>
                    ) : p.consecutiveTruths > 0 ? (
                      <Text style={styles.streakBadge}>T×{p.consecutiveTruths}</Text>
                    ) : null}
                  </View>
                </View>
              );
            })}
          </ScrollView>

          {game.phase === 'finished' ? (
            <View style={styles.finishedCard}>
              <Text style={styles.finishedEyebrow}>SESSION COMPLETE</Text>
              <Text style={styles.finishedTitle}>Great Round, Crew!</Text>
              <Text style={styles.finishedBody}>
                {game.turnsCompleted} prompts completed • {game.turnsPassed} passed • {game.customPromptCount} custom
                prompts added.
              </Text>
              <Pressable style={styles.primaryGoldBtn} onPress={onExit}>
                <Text style={styles.primaryGoldBtnText}>Back to Rooms</Text>
              </Pressable>
            </View>
          ) : game.phase === 'choosing_type' ? (
            <View style={styles.stageCard}>
              <Text style={styles.stageEyebrow}>ROUND ROBIN • TURN {game.turnNumber}</Text>
              <Text style={styles.stageTitle}>{isActivePlayer ? "It's Your Turn!" : `${activePlayerName}'s Turn`}</Text>
              <Text style={styles.stageSubtitle}>
                {game.mustChooseDare
                  ? `${isActivePlayer ? 'You chose' : `${activePlayerName} chose`} 2 Truths in a row — Dare is required this turn.`
                  : isActivePlayer
                    ? 'Choose Truth or Dare to draw your prompt.'
                    : `Waiting for ${activePlayerName} to pick Truth or Dare...`}
              </Text>

              {isActivePlayer ? (
                <View style={styles.choiceRow}>
                  <Pressable
                    style={[styles.choiceBtn, styles.truthBtn, game.mustChooseDare && styles.choiceBtnDisabled]}
                    disabled={game.mustChooseDare}
                    onPress={() => onChoosePromptType('truth')}
                  >
                    <Text style={styles.choiceIcon}>💬</Text>
                    <Text style={styles.choiceLabel}>TRUTH</Text>
                    <Text style={styles.choiceHint}>
                      {game.mustChooseDare ? 'Locked (2 in a row)' : 'Answer honestly'}
                    </Text>
                  </Pressable>

                  <Pressable
                    style={[styles.choiceBtn, styles.dareBtn, game.mustChooseDare && styles.dareBtnRequired]}
                    onPress={() => onChoosePromptType('dare')}
                  >
                    <Text style={styles.choiceIcon}>⚡</Text>
                    <Text style={styles.choiceLabel}>DARE</Text>
                    <Text style={styles.choiceHint}>
                      {game.mustChooseDare ? 'Required this turn' : 'Take the challenge'}
                    </Text>
                  </Pressable>
                </View>
              ) : null}

              {spectator ? (
                <Text style={styles.spectatorHint}>Spectator view — private text answers stay hidden.</Text>
              ) : null}
            </View>
          ) : (
            <>
              {/* Active Prompt Card */}
              {game.currentPrompt ? (
                <View
                  style={[
                    styles.promptCard,
                    game.currentPrompt.type === 'dare' ? styles.promptCardDare : styles.promptCardTruth,
                  ]}
                >
                  <View style={styles.promptCardHeader}>
                    <View
                      style={[
                        styles.typeBadge,
                        game.currentPrompt.type === 'dare' ? styles.typeBadgeDare : styles.typeBadgeTruth,
                      ]}
                    >
                      <Text style={styles.typeBadgeText}>{game.currentPrompt.type.toUpperCase()}</Text>
                    </View>
                    <View style={styles.promptBadgesRight}>
                      {game.currentPrompt.isCustom ? (
                        <View style={styles.customBadge}>
                          <Text style={styles.customBadgeText}>HOST CUSTOM</Text>
                        </View>
                      ) : null}
                      {promptIntensityMeta ? (
                        <View style={[styles.tierBadge, { borderColor: promptIntensityMeta.accentColor }]}>
                          <Text style={[styles.tierBadgeText, { color: promptIntensityMeta.accentColor }]}>
                            {promptIntensityMeta.label}
                          </Text>
                        </View>
                      ) : null}
                    </View>
                  </View>

                  <Text style={styles.promptActiveLabel}>For {activePlayerName}</Text>
                  <Text style={styles.promptText}>{game.currentPrompt.prompt}</Text>
                </View>
              ) : null}

              {/* Dedicated Answers Tray (separate from Room Chat) */}
              <View style={styles.answersTray}>
                <View style={styles.answersTrayHeader}>
                  <Text style={styles.answersTrayTitle}>ANSWERS TRAY</Text>
                  <Text style={styles.answersTraySubtitle}>Separate from Room Chat</Text>
                </View>

                {game.responseSubmitted ? (
                  <View style={styles.answerDisplayBox}>
                    {game.responseMode === 'voice' ? (
                      <Text style={styles.answerVoiceText}>
                        🎙️ {activePlayerName} marked this prompt done via Voice.
                      </Text>
                    ) : game.currentAnswer?.hidden ? (
                      <Text style={styles.answerHiddenText}>
                        🔒 Private text answer submitted (hidden for spectators).
                      </Text>
                    ) : (
                      <>
                        <Text style={styles.answerAuthor}>{activePlayerName} answered:</Text>
                        <Text style={styles.answerBodyText}>{game.currentAnswer?.text}</Text>
                      </>
                    )}
                  </View>
                ) : isActivePlayer ? (
                  <View style={styles.answerComposer}>
                    <TextInput
                      style={styles.answerInput}
                      value={answerDraft}
                      onChangeText={setAnswerDraft}
                      placeholder="Type your response here..."
                      placeholderTextColor="#7b86a3"
                      multiline
                      maxLength={MAX_TRUTH_OR_DARE_ANSWER_LENGTH}
                    />
                    <View style={styles.answerActionsRow}>
                      <Pressable
                        style={[styles.primaryGoldBtn, styles.flexBtn, !answerDraft.trim() && styles.btnDisabled]}
                        disabled={!answerDraft.trim()}
                        onPress={handleSubmitAnswer}
                      >
                        <Text style={styles.primaryGoldBtnText}>Submit Text</Text>
                      </Pressable>
                      <Pressable
                        style={[styles.voiceDoneBtn, styles.flexBtn]}
                        onPress={() => onMarkSpoken(game.currentPrompt?.id)}
                      >
                        <Text style={styles.voiceDoneBtnText}>
                          {voiceConnected ? '🎙️ Done Speaking' : '🎙️ Spoke Live'}
                        </Text>
                      </Pressable>
                    </View>
                    {viewerPlayer ? (
                      <Pressable
                        style={[styles.passBtn, viewerPlayer.passTokensRemaining <= 0 && styles.btnDisabled]}
                        disabled={viewerPlayer.passTokensRemaining <= 0}
                        onPress={() => onPassPrompt(game.currentPrompt?.id)}
                      >
                        <Text style={styles.passBtnText}>
                          {viewerPlayer.passTokensRemaining > 0
                            ? `Pass Prompt (🎟 ${viewerPlayer.passTokensRemaining} token${viewerPlayer.passTokensRemaining === 1 ? '' : 's'} left)`
                            : 'No Pass Tokens Left (🎟 0)'}
                        </Text>
                      </Pressable>
                    ) : null}
                  </View>
                ) : (
                  <Text style={styles.waitingText}>
                    Waiting for {activePlayerName} to answer by text, speak via Voice, or use a Pass token...
                  </Text>
                )}

                {/* Group Completion Confirmations + Host Override */}
                <View style={styles.confirmBox}>
                  <View style={styles.confirmHeader}>
                    <Text style={styles.confirmTitle}>
                      Group Completed ✓ ({game.confirmedByIds.length}/{game.confirmationsRequired})
                    </Text>
                    <Text style={styles.confirmHint}>
                      {game.responseSubmitted ? 'Confirm to advance turn' : 'Waiting for response'}
                    </Text>
                  </View>

                  {!spectator && !isActivePlayer ? (
                    <Pressable
                      style={[styles.confirmBtn, (!game.responseSubmitted || viewerConfirmed) && styles.btnDisabled]}
                      disabled={!game.responseSubmitted || viewerConfirmed}
                      onPress={() => onConfirmCompletion(game.currentPrompt?.id, false)}
                    >
                      <Text style={styles.confirmBtnText}>{viewerConfirmed ? 'Confirmed ✓' : 'Mark Completed ✓'}</Text>
                    </Pressable>
                  ) : null}

                  {isHost ? (
                    <Pressable
                      style={styles.hostOverrideBtn}
                      onPress={() => onConfirmCompletion(game.currentPrompt?.id, true)}
                    >
                      <Text style={styles.hostOverrideBtnText}>Host Override → Next Turn</Text>
                    </Pressable>
                  ) : null}
                </View>
              </View>
            </>
          )}
        </ScrollView>

        {/* Preserved Shared 4-Button HUD: Chat | React | Voice | More */}
        <View style={styles.hudBar}>
          <Pressable style={styles.hudBtn} onPress={() => setChatOpen(true)}>
            <Text style={styles.hudIcon}>💬</Text>
            <Text style={styles.hudLabel}>Chat</Text>
            {unreadChatCount > 0 ? (
              <View style={styles.hudBadge}>
                <Text style={styles.hudBadgeText}>{unreadChatCount > 9 ? '9+' : unreadChatCount}</Text>
              </View>
            ) : null}
          </Pressable>

          <Pressable style={styles.hudBtn} onPress={() => setReactionsOpen(true)}>
            <Text style={styles.hudIcon}>✨</Text>
            <Text style={styles.hudLabel}>React</Text>
          </Pressable>

          <Pressable
            style={[styles.hudBtn, voiceConnected && styles.hudBtnActive]}
            onPress={() => {
              if (!voiceConnected) {
                void voice.join();
              } else {
                void voice.toggleMute();
              }
            }}
            onLongPress={() => {
              if (voiceConnected) void voice.leave();
            }}
          >
            <Text style={styles.hudIcon}>{voiceConnected ? (voiceMuted ? '🔇' : '🎙️') : '🎧'}</Text>
            <Text style={styles.hudLabel}>{voiceConnected ? (voiceMuted ? 'Muted' : 'Voice') : 'Voice'}</Text>
          </Pressable>

          <Pressable style={styles.hudBtn} onPress={() => setMoreOpen(true)}>
            <Text style={styles.hudIcon}>⋯</Text>
            <Text style={styles.hudLabel}>More</Text>
          </Pressable>
        </View>

        {/* Room Chat Modal */}
        <Modal visible={chatOpen} transparent animationType="slide" onRequestClose={() => setChatOpen(false)}>
          <View style={[styles.modalBackdrop, { paddingBottom: keyboardHeight }]}>
            <View style={styles.sheetCard}>
              <View style={styles.sheetHeader}>
                <Text style={styles.sheetTitle}>Room Chat</Text>
                <Pressable onPress={() => setChatOpen(false)}>
                  <Text style={styles.sheetClose}>Close</Text>
                </Pressable>
              </View>
              <ScrollView
                ref={chatScrollRef}
                style={styles.chatList}
                onContentSizeChange={() => chatScrollRef.current?.scrollToEnd({ animated: true })}
              >
                {chatMessages.length === 0 ? (
                  <Text style={styles.emptySheetText}>No room chat messages yet.</Text>
                ) : (
                  chatMessages.map((msg) => (
                    <View key={msg.id} style={styles.chatRow}>
                      <Text style={styles.chatSender}>{msg.senderName}</Text>
                      <Text style={styles.chatBody}>{msg.text}</Text>
                    </View>
                  ))
                )}
              </ScrollView>
              {!spectator ? (
                <View style={styles.chatComposer}>
                  <TextInput
                    style={styles.chatInput}
                    value={chatDraft}
                    onChangeText={setChatDraft}
                    placeholder="Say something to the room..."
                    placeholderTextColor="#7b86a3"
                    maxLength={200}
                    onSubmitEditing={handleSendChat}
                  />
                  <Pressable style={styles.chatSendBtn} onPress={handleSendChat}>
                    <Text style={styles.chatSendBtnText}>Send</Text>
                  </Pressable>
                </View>
              ) : null}
            </View>
          </View>
        </Modal>

        {/* Reactions & Stickers Modal */}
        <Modal visible={reactionsOpen} transparent animationType="fade" onRequestClose={() => setReactionsOpen(false)}>
          <Pressable style={styles.modalBackdrop} onPress={() => setReactionsOpen(false)}>
            <View style={styles.sheetCard}>
              <Text style={styles.sheetTitle}>Quick Reactions</Text>
              <View style={styles.emojiGrid}>
                {QUICK_REACTIONS.map((emoji) => (
                  <Pressable
                    key={emoji}
                    style={styles.emojiBtn}
                    onPress={() => {
                      onSendReaction(emoji);
                      setReactionsOpen(false);
                    }}
                  >
                    <Text style={styles.emojiText}>{emoji}</Text>
                  </Pressable>
                ))}
              </View>
              {onSendSticker ? (
                <>
                  <Text style={[styles.sheetTitle, { marginTop: 12 }]}>Stickers</Text>
                  <View style={styles.stickerGrid}>
                    {STICKER_PACK.map((sticker) => (
                      <Pressable
                        key={sticker.id}
                        style={styles.stickerBtn}
                        onPress={() => {
                          onSendSticker(sticker.id);
                          setReactionsOpen(false);
                        }}
                      >
                        <Image source={{ uri: sticker.uri }} style={styles.stickerThumb} />
                      </Pressable>
                    ))}
                  </View>
                </>
              ) : null}
            </View>
          </Pressable>
        </Modal>

        {/* More Menu Modal */}
        <Modal visible={moreOpen} transparent animationType="slide" onRequestClose={() => setMoreOpen(false)}>
          <View style={styles.modalBackdrop}>
            <View style={styles.sheetCard}>
              <View style={styles.sheetHeader}>
                <Text style={styles.sheetTitle}>Session Options</Text>
                <Pressable onPress={() => setMoreOpen(false)}>
                  <Text style={styles.sheetClose}>Close</Text>
                </Pressable>
              </View>

              <Pressable style={styles.menuRow} onPress={onToggleSound}>
                <Text style={styles.menuRowText}>Sound Effects</Text>
                <Text style={styles.menuRowValue}>{soundEnabled ? 'On' : 'Off'}</Text>
              </Pressable>

              <Pressable style={styles.menuRow} onPress={onToggleHaptics}>
                <Text style={styles.menuRowText}>Haptics</Text>
                <Text style={styles.menuRowValue}>{hapticsEnabled ? 'On' : 'Off'}</Text>
              </Pressable>

              {voiceConnected ? (
                <Pressable
                  style={styles.menuRow}
                  onPress={() => {
                    void voice.leave();
                    setMoreOpen(false);
                  }}
                >
                  <Text style={styles.menuRowText}>Disconnect Voice Chat</Text>
                  <Text style={styles.menuRowDanger}>Leave</Text>
                </Pressable>
              ) : null}

              {isHost ? (
                <>
                  <Text style={styles.menuSectionLabel}>INTENSITY FILTER (HOST)</Text>
                  <View style={styles.intensityRow}>
                    {INTENSITY_FILTERS.map((item) => {
                      const selected = game.intensity === item.id;
                      return (
                        <Pressable
                          key={item.id}
                          style={[styles.intensityOption, selected && styles.intensityOptionActive]}
                          onPress={() => onSetIntensity(item.id)}
                        >
                          <Text style={[styles.intensityOptionText, selected && styles.intensityOptionTextActive]}>
                            {item.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>

                  <Pressable
                    style={styles.primaryGoldBtn}
                    onPress={() => {
                      setMoreOpen(false);
                      setCustomError(null);
                      setCustomModalOpen(true);
                    }}
                  >
                    <Text style={styles.primaryGoldBtnText}>+ Add Custom Prompt</Text>
                  </Pressable>

                  <Pressable style={styles.dangerOutlineBtn} onPress={confirmEndSession}>
                    <Text style={styles.dangerOutlineBtnText}>End Session for Everyone</Text>
                  </Pressable>
                </>
              ) : null}
            </View>
          </View>
        </Modal>

        {/* Host Custom Prompt Modal */}
        <Modal
          visible={customModalOpen}
          transparent
          animationType="slide"
          onRequestClose={() => setCustomModalOpen(false)}
        >
          <View style={[styles.modalBackdrop, { paddingBottom: keyboardHeight }]}>
            <View style={styles.sheetCard}>
              <View style={styles.sheetHeader}>
                <Text style={styles.sheetTitle}>Add Custom Prompt</Text>
                <Pressable onPress={() => setCustomModalOpen(false)}>
                  <Text style={styles.sheetClose}>Cancel</Text>
                </Pressable>
              </View>

              <Text style={styles.menuSectionLabel}>TYPE</Text>
              <View style={styles.intensityRow}>
                {(['truth', 'dare'] as const).map((pt) => (
                  <Pressable
                    key={pt}
                    style={[styles.intensityOption, customType === pt && styles.intensityOptionActive]}
                    onPress={() => setCustomType(pt)}
                  >
                    <Text style={[styles.intensityOptionText, customType === pt && styles.intensityOptionTextActive]}>
                      {pt === 'truth' ? 'Truth' : 'Dare'}
                    </Text>
                  </Pressable>
                ))}
              </View>

              <Text style={styles.menuSectionLabel}>INTENSITY</Text>
              <View style={styles.intensityRow}>
                {(['light', 'medium', 'spicy'] as const).map((tier) => (
                  <Pressable
                    key={tier}
                    style={[styles.intensityOption, customIntensity === tier && styles.intensityOptionActive]}
                    onPress={() => setCustomIntensity(tier)}
                  >
                    <Text
                      style={[styles.intensityOptionText, customIntensity === tier && styles.intensityOptionTextActive]}
                    >
                      {TRUTH_OR_DARE_INTENSITY_META.find((m) => m.id === tier)?.label ?? tier}
                    </Text>
                  </Pressable>
                ))}
              </View>

              <TextInput
                style={styles.answerInput}
                value={customText}
                onChangeText={setCustomText}
                placeholder={`Write a playful ${customIntensity} ${customType} (${MIN_CUSTOM_PROMPT_LENGTH}-${MAX_CUSTOM_PROMPT_LENGTH} chars)...`}
                placeholderTextColor="#7b86a3"
                multiline
                maxLength={MAX_CUSTOM_PROMPT_LENGTH}
              />
              {customError ? <Text style={styles.customErrorText}>{customError}</Text> : null}

              <Pressable style={styles.primaryGoldBtn} onPress={handleAddCustomPrompt}>
                <Text style={styles.primaryGoldBtnText}>Save to Session Deck</Text>
              </Pressable>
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
    backgroundColor: '#070a14',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(245, 196, 81, 0.14)',
    gap: 10,
  },
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#12182b',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(245, 196, 81, 0.25)',
  },
  backBtnText: {
    color: '#f5c451',
    fontSize: 18,
    fontWeight: '700',
  },
  headerCenter: {
    flex: 1,
  },
  headerTitle: {
    color: '#f8fafc',
    fontSize: 15,
    fontWeight: '800',
    letterSpacing: 1.2,
  },
  headerSubtitle: {
    color: '#94a3b8',
    fontSize: 11,
    marginTop: 2,
  },
  intensityPill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: 'rgba(245, 196, 81, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(245, 196, 81, 0.4)',
  },
  intensityPillText: {
    color: '#f5c451',
    fontSize: 11,
    fontWeight: '700',
  },
  errorBanner: {
    marginHorizontal: 14,
    marginTop: 8,
    padding: 10,
    borderRadius: 10,
    backgroundColor: 'rgba(239, 68, 68, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(239, 68, 68, 0.45)',
  },
  errorBannerText: {
    color: '#fca5a5',
    fontSize: 12,
    fontWeight: '600',
  },
  reactionToast: {
    alignSelf: 'center',
    marginTop: 8,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: '#172038',
    borderWidth: 1,
    borderColor: 'rgba(245, 196, 81, 0.35)',
  },
  reactionToastText: {
    color: '#f8fafc',
    fontSize: 13,
    fontWeight: '700',
  },
  stickerToast: {
    alignSelf: 'center',
    marginTop: 8,
    alignItems: 'center',
    padding: 8,
    borderRadius: 14,
    backgroundColor: '#172038',
    borderWidth: 1,
    borderColor: 'rgba(245, 196, 81, 0.35)',
  },
  stickerToastImg: {
    width: 64,
    height: 64,
    resizeMode: 'contain',
  },
  stickerToastText: {
    color: '#cbd5e1',
    fontSize: 11,
    fontWeight: '600',
    marginTop: 4,
  },
  body: {
    flex: 1,
  },
  bodyContent: {
    padding: 14,
    gap: 14,
  },
  playerStrip: {
    gap: 8,
    paddingVertical: 2,
  },
  playerChip: {
    backgroundColor: '#101628',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    minWidth: 104,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.18)',
  },
  playerChipActive: {
    backgroundColor: '#18213a',
    borderColor: '#f5c451',
  },
  playerChipTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  playerChipName: {
    color: '#cbd5e1',
    fontSize: 12,
    fontWeight: '700',
    maxWidth: 88,
  },
  playerChipNameActive: {
    color: '#f5c451',
  },
  confirmDot: {
    color: '#34d399',
    fontSize: 12,
    fontWeight: '800',
  },
  playerChipMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 4,
  },
  tokenBadge: {
    color: '#94a3b8',
    fontSize: 11,
    fontWeight: '600',
  },
  streakBadge: {
    color: '#60a5fa',
    fontSize: 10,
    fontWeight: '700',
  },
  dareLockBadge: {
    color: '#fb923c',
    fontSize: 10,
    fontWeight: '800',
  },
  stageCard: {
    backgroundColor: '#101628',
    borderRadius: 18,
    padding: 20,
    borderWidth: 1,
    borderColor: 'rgba(245, 196, 81, 0.25)',
    alignItems: 'center',
  },
  stageEyebrow: {
    color: '#f5c451',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1.4,
  },
  stageTitle: {
    color: '#f8fafc',
    fontSize: 22,
    fontWeight: '800',
    marginTop: 8,
    textAlign: 'center',
  },
  stageSubtitle: {
    color: '#94a3b8',
    fontSize: 13,
    marginTop: 6,
    textAlign: 'center',
    lineHeight: 19,
  },
  choiceRow: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 18,
    width: '100%',
  },
  choiceBtn: {
    flex: 1,
    borderRadius: 16,
    paddingVertical: 18,
    paddingHorizontal: 12,
    alignItems: 'center',
    borderWidth: 1.5,
  },
  truthBtn: {
    backgroundColor: 'rgba(59, 130, 246, 0.14)',
    borderColor: 'rgba(96, 165, 250, 0.5)',
  },
  dareBtn: {
    backgroundColor: 'rgba(249, 115, 22, 0.14)',
    borderColor: 'rgba(251, 146, 60, 0.55)',
  },
  dareBtnRequired: {
    borderColor: '#f5c451',
    backgroundColor: 'rgba(245, 196, 81, 0.18)',
  },
  choiceBtnDisabled: {
    opacity: 0.4,
  },
  choiceIcon: {
    fontSize: 24,
  },
  choiceLabel: {
    color: '#f8fafc',
    fontSize: 16,
    fontWeight: '800',
    marginTop: 6,
    letterSpacing: 1,
  },
  choiceHint: {
    color: '#cbd5e1',
    fontSize: 11,
    marginTop: 4,
    textAlign: 'center',
  },
  spectatorHint: {
    color: '#94a3b8',
    fontSize: 12,
    marginTop: 14,
  },
  promptCard: {
    borderRadius: 18,
    padding: 18,
    borderWidth: 1.5,
    backgroundColor: '#11182d',
  },
  promptCardTruth: {
    borderColor: 'rgba(96, 165, 250, 0.5)',
  },
  promptCardDare: {
    borderColor: 'rgba(249, 115, 22, 0.55)',
  },
  promptCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  typeBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  typeBadgeTruth: {
    backgroundColor: 'rgba(59, 130, 246, 0.25)',
  },
  typeBadgeDare: {
    backgroundColor: 'rgba(249, 115, 22, 0.25)',
  },
  typeBadgeText: {
    color: '#f8fafc',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1,
  },
  promptBadgesRight: {
    flexDirection: 'row',
    gap: 6,
  },
  customBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: 'rgba(245, 196, 81, 0.2)',
  },
  customBadgeText: {
    color: '#f5c451',
    fontSize: 10,
    fontWeight: '800',
  },
  tierBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 1,
  },
  tierBadgeText: {
    fontSize: 10,
    fontWeight: '700',
  },
  promptActiveLabel: {
    color: '#94a3b8',
    fontSize: 12,
    fontWeight: '700',
    marginTop: 12,
  },
  promptText: {
    color: '#f8fafc',
    fontSize: 19,
    fontWeight: '700',
    lineHeight: 27,
    marginTop: 6,
  },
  answersTray: {
    backgroundColor: '#0e1425',
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: 'rgba(245, 196, 81, 0.2)',
    gap: 12,
  },
  answersTrayHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  answersTrayTitle: {
    color: '#f5c451',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1.2,
  },
  answersTraySubtitle: {
    color: '#64748b',
    fontSize: 11,
  },
  answerDisplayBox: {
    backgroundColor: '#151e35',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.2)',
  },
  answerAuthor: {
    color: '#f5c451',
    fontSize: 12,
    fontWeight: '700',
    marginBottom: 4,
  },
  answerBodyText: {
    color: '#f8fafc',
    fontSize: 14,
    lineHeight: 20,
  },
  answerVoiceText: {
    color: '#34d399',
    fontSize: 13,
    fontWeight: '700',
  },
  answerHiddenText: {
    color: '#94a3b8',
    fontSize: 13,
    fontStyle: 'italic',
  },
  answerComposer: {
    gap: 10,
  },
  answerInput: {
    backgroundColor: '#151d33',
    borderRadius: 12,
    padding: 12,
    color: '#f8fafc',
    fontSize: 14,
    minHeight: 72,
    textAlignVertical: 'top',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.24)',
  },
  answerActionsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  flexBtn: {
    flex: 1,
  },
  primaryGoldBtn: {
    backgroundColor: '#f5c451',
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryGoldBtnText: {
    color: '#0b1020',
    fontSize: 13,
    fontWeight: '800',
  },
  voiceDoneBtn: {
    backgroundColor: 'rgba(52, 211, 153, 0.16)',
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(52, 211, 153, 0.45)',
  },
  voiceDoneBtnText: {
    color: '#6ee7b7',
    fontSize: 13,
    fontWeight: '700',
  },
  passBtn: {
    backgroundColor: 'rgba(148, 163, 184, 0.12)',
    borderRadius: 12,
    paddingVertical: 10,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.28)',
  },
  passBtnText: {
    color: '#cbd5e1',
    fontSize: 12,
    fontWeight: '700',
  },
  waitingText: {
    color: '#94a3b8',
    fontSize: 13,
    lineHeight: 19,
  },
  confirmBox: {
    borderTopWidth: 1,
    borderTopColor: 'rgba(148, 163, 184, 0.14)',
    paddingTop: 12,
    gap: 8,
  },
  confirmHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  confirmTitle: {
    color: '#e2e8f0',
    fontSize: 13,
    fontWeight: '700',
  },
  confirmHint: {
    color: '#64748b',
    fontSize: 11,
  },
  confirmBtn: {
    backgroundColor: '#10b981',
    borderRadius: 12,
    paddingVertical: 11,
    alignItems: 'center',
  },
  confirmBtnText: {
    color: '#06281e',
    fontSize: 13,
    fontWeight: '800',
  },
  hostOverrideBtn: {
    backgroundColor: 'rgba(245, 196, 81, 0.12)',
    borderRadius: 12,
    paddingVertical: 10,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(245, 196, 81, 0.35)',
  },
  hostOverrideBtnText: {
    color: '#f5c451',
    fontSize: 12,
    fontWeight: '700',
  },
  btnDisabled: {
    opacity: 0.45,
  },
  finishedCard: {
    backgroundColor: '#101628',
    borderRadius: 18,
    padding: 22,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(245, 196, 81, 0.35)',
    gap: 10,
  },
  finishedEyebrow: {
    color: '#f5c451',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1.4,
  },
  finishedTitle: {
    color: '#f8fafc',
    fontSize: 22,
    fontWeight: '800',
  },
  finishedBody: {
    color: '#cbd5e1',
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 20,
  },
  hudBar: {
    flexDirection: 'row',
    borderTopWidth: 1,
    borderTopColor: 'rgba(245, 196, 81, 0.16)',
    backgroundColor: '#0a0f1e',
    paddingHorizontal: 8,
    paddingTop: 8,
    gap: 6,
  },
  hudBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: '#12192e',
    position: 'relative',
  },
  hudBtnActive: {
    backgroundColor: 'rgba(52, 211, 153, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(52, 211, 153, 0.45)',
  },
  hudIcon: {
    fontSize: 16,
  },
  hudLabel: {
    color: '#cbd5e1',
    fontSize: 11,
    fontWeight: '700',
    marginTop: 2,
  },
  hudBadge: {
    position: 'absolute',
    top: 4,
    right: 10,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: '#ef4444',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  hudBadgeText: {
    color: '#ffffff',
    fontSize: 10,
    fontWeight: '800',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(2, 6, 23, 0.72)',
    justifyContent: 'flex-end',
  },
  sheetCard: {
    backgroundColor: '#101628',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 16,
    borderTopWidth: 1,
    borderColor: 'rgba(245, 196, 81, 0.24)',
    gap: 12,
    maxHeight: '80%',
  },
  sheetHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  sheetTitle: {
    color: '#f8fafc',
    fontSize: 16,
    fontWeight: '800',
  },
  sheetClose: {
    color: '#f5c451',
    fontSize: 13,
    fontWeight: '700',
  },
  chatList: {
    maxHeight: 260,
  },
  emptySheetText: {
    color: '#64748b',
    fontSize: 13,
    textAlign: 'center',
    paddingVertical: 20,
  },
  chatRow: {
    marginBottom: 10,
  },
  chatSender: {
    color: '#f5c451',
    fontSize: 11,
    fontWeight: '700',
  },
  chatBody: {
    color: '#e2e8f0',
    fontSize: 13,
    marginTop: 2,
  },
  chatComposer: {
    flexDirection: 'row',
    gap: 8,
  },
  chatInput: {
    flex: 1,
    backgroundColor: '#151d33',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    color: '#f8fafc',
    fontSize: 13,
  },
  chatSendBtn: {
    backgroundColor: '#f5c451',
    borderRadius: 10,
    paddingHorizontal: 14,
    justifyContent: 'center',
  },
  chatSendBtnText: {
    color: '#0b1020',
    fontWeight: '800',
    fontSize: 13,
  },
  emojiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  emojiBtn: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: '#18213a',
    alignItems: 'center',
    justifyContent: 'center',
  },
  emojiText: {
    fontSize: 22,
  },
  stickerGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  stickerBtn: {
    width: 64,
    height: 64,
    borderRadius: 12,
    backgroundColor: '#18213a',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 4,
  },
  stickerThumb: {
    width: 52,
    height: 52,
    resizeMode: 'contain',
  },
  menuRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(148, 163, 184, 0.12)',
  },
  menuRowText: {
    color: '#e2e8f0',
    fontSize: 14,
    fontWeight: '600',
  },
  menuRowValue: {
    color: '#f5c451',
    fontSize: 13,
    fontWeight: '700',
  },
  menuRowDanger: {
    color: '#f87171',
    fontSize: 13,
    fontWeight: '700',
  },
  menuSectionLabel: {
    color: '#94a3b8',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1,
    marginTop: 4,
  },
  intensityRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  intensityOption: {
    flex: 1,
    minWidth: 70,
    paddingVertical: 9,
    paddingHorizontal: 10,
    borderRadius: 10,
    backgroundColor: '#18213a',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.2)',
  },
  intensityOptionActive: {
    backgroundColor: 'rgba(245, 196, 81, 0.18)',
    borderColor: '#f5c451',
  },
  intensityOptionText: {
    color: '#cbd5e1',
    fontSize: 12,
    fontWeight: '700',
  },
  intensityOptionTextActive: {
    color: '#f5c451',
  },
  dangerOutlineBtn: {
    borderRadius: 12,
    paddingVertical: 11,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(248, 113, 113, 0.5)',
    backgroundColor: 'rgba(239, 68, 68, 0.1)',
  },
  dangerOutlineBtnText: {
    color: '#fca5a5',
    fontSize: 13,
    fontWeight: '700',
  },
  customErrorText: {
    color: '#fca5a5',
    fontSize: 12,
    fontWeight: '600',
  },
});
