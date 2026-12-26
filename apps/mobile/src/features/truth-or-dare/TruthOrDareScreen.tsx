import { useEffect, useMemo, useRef, useState } from 'react';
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
import {
  TRUTH_OR_DARE_INITIAL_PASS_TOKENS,
  TRUTH_OR_DARE_INTENSITIES,
  TRUTH_OR_DARE_INTENSITY_FILTERS,
  TRUTH_OR_DARE_MAX_ANSWER_LENGTH,
  TRUTH_OR_DARE_MAX_CUSTOM_PROMPT_LENGTH,
  TRUTH_OR_DARE_MIN_CUSTOM_PROMPT_LENGTH,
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
import { colors, radii, spacing } from '../../theme/tokens';

const QUICK_REACTIONS = ['👍', '❤️', '😂', '🔥', '👏', '😳', '🤔', '💯', '🙌', '✨'];

const INTENSITY_STYLE: Record<TruthOrDareIntensityFilter, { label: string; color: string }> = {
  all: { label: 'ALL MIX', color: colors.gold },
  light: { label: 'LIGHT', color: '#4ADE80' },
  medium: { label: 'MEDIUM', color: '#F2C14E' },
  spicy: { label: 'SPICY', color: '#FB7185' },
};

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
  onChoosePromptType: (promptType: TruthOrDarePromptType) => boolean | void;
  onSubmitAnswer: (text: string, expectedPromptId?: string) => boolean | void;
  onMarkSpoken: (expectedPromptId?: string) => boolean | void;
  onConfirmCompleted: (expectedPromptId?: string, force?: boolean) => boolean | void;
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
  onConfirmCompleted,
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
  const [chatDraft, setChatDraft] = useState('');
  const [answerDraft, setAnswerDraft] = useState('');
  const [customType, setCustomType] = useState<TruthOrDarePromptType>('truth');
  const [customIntensity, setCustomIntensity] = useState<TruthOrDareIntensity>('medium');
  const [customDraft, setCustomDraft] = useState('');
  const [customValidation, setCustomValidation] = useState<string | null>(null);
  const [reactionBanner, setReactionBanner] = useState<string | null>(null);
  const [stickerBanner, setStickerBanner] = useState<{ senderName: string; stickerId: RoomSocialStickerId } | null>(
    null,
  );
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const chatScrollRef = useRef<ScrollView | null>(null);
  const promptOpacity = useRef(new Animated.Value(1)).current;
  const promptTranslateY = useRef(new Animated.Value(0)).current;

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
  }, [game.currentPrompt?.id, game.currentPlayerId]);

  useEffect(() => {
    if (!game.currentPrompt?.id) return;
    promptOpacity.setValue(0);
    promptTranslateY.setValue(12);
    Animated.parallel([
      Animated.timing(promptOpacity, { toValue: 1, duration: 220, useNativeDriver: true }),
      Animated.spring(promptTranslateY, { toValue: 0, useNativeDriver: true, friction: 8, tension: 70 }),
    ]).start();
  }, [game.currentPrompt?.id, promptOpacity, promptTranslateY]);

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
    for (const player of game.players) {
      const lobbyPlayer = lobby?.players.find((p) => p.userId === player.id);
      map.set(player.id, lobbyPlayer?.displayName ?? lobbyPlayer?.username ?? `Player ${player.seat + 1}`);
    }
    return map;
  }, [game.players, lobby?.players]);

  const isHost = !spectator && currentUserId === game.hostId;
  const activePlayerName = playerNames.get(game.currentPlayerId) ?? 'Player';
  const isActivePlayer = !spectator && game.phase !== 'finished' && currentUserId === game.currentPlayerId;
  const myPlayer = useMemo(
    () => game.players.find((p) => p.id === currentUserId) ?? null,
    [currentUserId, game.players],
  );
  const myPassTokens = myPlayer?.passTokensRemaining ?? 0;
  const activePlayerView = useMemo(
    () => game.players.find((p) => p.id === game.currentPlayerId) ?? null,
    [game.currentPlayerId, game.players],
  );
  const activePassTokens = activePlayerView?.passTokensRemaining ?? 0;
  const meConfirmed = game.completedConfirmationIds.includes(currentUserId);
  const intensityBadge = INTENSITY_STYLE[game.intensity];
  const promptBadge = game.currentPrompt ? INTENSITY_STYLE[game.currentPrompt.intensity] : null;
  const activeSticker = stickerBanner ? STICKER_BY_ID[stickerBanner.stickerId] : null;

  const canConfirm =
    !spectator && game.phase === 'awaiting_completion' && !isActivePlayer && game.responseReady && !meConfirmed;
  const canPass = !spectator && isActivePlayer && myPassTokens > 0;
  const canSubmitCustom =
    customDraft.trim().length >= TRUTH_OR_DARE_MIN_CUSTOM_PROMPT_LENGTH &&
    customDraft.trim().length <= TRUTH_OR_DARE_MAX_CUSTOM_PROMPT_LENGTH;

  const handleSendChat = () => {
    const trimmed = chatDraft.trim();
    if (!trimmed) return;
    if (onSendChat(trimmed)) {
      setChatDraft('');
      setTimeout(() => chatScrollRef.current?.scrollToEnd({ animated: true }), 60);
    }
  };

  const handleSubmitAnswer = () => {
    const trimmed = answerDraft.trim();
    if (!trimmed || !game.currentPrompt) return;
    const sent = onSubmitAnswer(trimmed, game.currentPrompt.id);
    if (sent !== false) {
      setAnswerDraft('');
      Keyboard.dismiss();
    }
  };

  const handleSubmitCustomPrompt = () => {
    const normalized = customDraft.replace(/\s+/g, ' ').trim();
    if (
      normalized.length < TRUTH_OR_DARE_MIN_CUSTOM_PROMPT_LENGTH ||
      normalized.length > TRUTH_OR_DARE_MAX_CUSTOM_PROMPT_LENGTH
    ) {
      setCustomValidation(
        `Enter between ${TRUTH_OR_DARE_MIN_CUSTOM_PROMPT_LENGTH} and ${TRUTH_OR_DARE_MAX_CUSTOM_PROMPT_LENGTH} characters.`,
      );
      return;
    }
    const sent = onAddCustomPrompt(customType, customIntensity, normalized);
    if (sent !== false) {
      setCustomDraft('');
      setCustomValidation(null);
      setCustomModalOpen(false);
    }
  };

  const confirmEndSession = () => {
    Alert.alert('End Truth or Dare?', 'This will end the session for everyone in the room.', [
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

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="fullScreen" onRequestClose={onExit}>
      <View style={[styles.root, { paddingTop: Math.max(insets.top, 12) }]}>
        <StatusBar barStyle="light-content" backgroundColor={colors.background} />

        {/* Header */}
        <View style={styles.topBar}>
          <View style={styles.topMeta}>
            <Text style={styles.topEyebrow}>TRUTH OR DARE</Text>
            <View style={styles.topTitleRow}>
              <Text style={styles.topTitle}>
                Round {game.roundNumber} · Turn {game.turnsCompleted + 1}
              </Text>
              <View style={[styles.headerIntensityChip, { borderColor: `${intensityBadge.color}66` }]}>
                <Text style={[styles.headerIntensityText, { color: intensityBadge.color }]}>
                  {intensityBadge.label}
                </Text>
              </View>
            </View>
          </View>
          <Pressable accessibilityRole="button" onPress={onExit} style={styles.exitButton}>
            <Text style={styles.exitText}>Leave</Text>
          </Pressable>
        </View>

        {/* Session Progress */}
        {game.phase !== 'finished' ? (
          <View style={styles.progressBar}>
            <View style={styles.progressItem}>
              <Text style={styles.progressValue}>{game.promptsCompleted}</Text>
              <Text style={styles.progressLabel}>Done</Text>
            </View>
            <View style={styles.progressDivider} />
            <View style={styles.progressItem}>
              <Text style={styles.progressValue}>{game.truthsCompleted}</Text>
              <Text style={styles.progressLabel}>Truths</Text>
            </View>
            <View style={styles.progressDivider} />
            <View style={styles.progressItem}>
              <Text style={styles.progressValue}>{game.daresCompleted}</Text>
              <Text style={styles.progressLabel}>Dares</Text>
            </View>
            <View style={styles.progressDivider} />
            <View style={styles.progressItem}>
              <Text style={styles.progressValue}>{game.promptsPassed}</Text>
              <Text style={styles.progressLabel}>Passed</Text>
            </View>
            {game.customPromptsCount > 0 ? (
              <>
                <View style={styles.progressDivider} />
                <View style={styles.progressItem}>
                  <Text style={[styles.progressValue, { color: colors.gold }]}>{game.customPromptsCount}</Text>
                  <Text style={styles.progressLabel}>Custom</Text>
                </View>
              </>
            ) : null}
          </View>
        ) : null}

        {/* Active Player & Pass Tokens Strip */}
        {game.phase !== 'finished' ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.playersScroll}
            contentContainerStyle={styles.playersStrip}
          >
            {game.players.map((player) => {
              const name = playerNames.get(player.id) ?? `Player ${player.seat + 1}`;
              const isMe = player.id === currentUserId;
              return (
                <View
                  key={player.id}
                  style={[
                    styles.playerChip,
                    player.isCurrentPlayer && styles.playerChipActive,
                    player.confirmedCompleted && styles.playerChipConfirmed,
                  ]}
                >
                  <View style={styles.playerChipTop}>
                    <Text style={styles.playerChipName} numberOfLines={1}>
                      {name}
                      {isMe ? ' (You)' : ''}
                    </Text>
                    {player.confirmedCompleted ? <Text style={styles.confirmCheck}>✓</Text> : null}
                  </View>
                  <View style={styles.tokenRow}>
                    <Text style={styles.tokenLabel}>Pass</Text>
                    <View style={styles.tokenDots}>
                      {Array.from({ length: TRUTH_OR_DARE_INITIAL_PASS_TOKENS }, (_, idx) => (
                        <View
                          key={idx}
                          style={[
                            styles.tokenDot,
                            idx < player.passTokensRemaining ? styles.tokenDotFilled : styles.tokenDotEmpty,
                          ]}
                        />
                      ))}
                    </View>
                    {player.dareRequired ? <Text style={styles.dareLockBadge}>DARE!</Text> : null}
                  </View>
                </View>
              );
            })}
          </ScrollView>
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

        {/* Main Stage */}
        <ScrollView
          style={styles.stageScroll}
          contentContainerStyle={[styles.stage, { paddingBottom: Math.max(keyboardHeight, 24) }]}
          keyboardShouldPersistTaps="handled"
        >
          {game.phase === 'finished' ? (
            <View style={styles.summaryCard}>
              <Text style={styles.summaryGlyph}>✦</Text>
              <Text style={styles.summaryTitle}>Session Complete</Text>
              <Text style={styles.summarySubtitle}>
                {game.promptsCompleted} completed · {game.truthsCompleted} truths · {game.daresCompleted} dares ·{' '}
                {game.promptsPassed} passed
              </Text>
              <Pressable accessibilityRole="button" onPress={onExit} style={styles.primaryAction}>
                <Text style={styles.primaryActionText}>Return to Rooms</Text>
              </Pressable>
            </View>
          ) : game.phase === 'choosing_type' ? (
            <View style={styles.choiceStageCard}>
              <Text style={styles.turnEyebrow}>
                {isActivePlayer ? 'YOUR TURN' : `${activePlayerName.toUpperCase()}'S TURN`}
              </Text>
              <Text style={styles.choiceHeading}>
                {isActivePlayer ? 'Choose Truth or Dare' : `Waiting for ${activePlayerName} to pick`}
              </Text>

              {game.dareRequired ? (
                <View style={styles.dareRequiredBanner}>
                  <Text style={styles.dareRequiredText}>
                    2 Truths in a row reached — Dare is required this turn (or use a Pass token).
                  </Text>
                </View>
              ) : (
                <Text style={styles.choiceHint}>
                  Pass tokens left: {isActivePlayer ? myPassTokens : activePassTokens} /{' '}
                  {TRUTH_OR_DARE_INITIAL_PASS_TOKENS} · Max 2 consecutive Truths
                </Text>
              )}

              {isActivePlayer ? (
                <View style={styles.choiceButtonsRow}>
                  <Pressable
                    accessibilityRole="button"
                    disabled={game.dareRequired}
                    onPress={() => onChoosePromptType('truth')}
                    style={[styles.choiceButton, styles.truthButton, game.dareRequired && styles.actionDisabled]}
                  >
                    <Text style={styles.choiceGlyph}>💬</Text>
                    <Text style={styles.choiceButtonTitle}>TRUTH</Text>
                    <Text style={styles.choiceButtonSub}>
                      {game.dareRequired ? 'Locked after 2 Truths' : `${game.truthDeckRemaining} in deck`}
                    </Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => onChoosePromptType('dare')}
                    style={[styles.choiceButton, styles.dareButton]}
                  >
                    <Text style={styles.choiceGlyph}>🔥</Text>
                    <Text style={styles.choiceButtonTitle}>DARE</Text>
                    <Text style={styles.choiceButtonSub}>
                      {game.dareRequired ? 'Required next' : `${game.dareDeckRemaining} in deck`}
                    </Text>
                  </Pressable>
                </View>
              ) : null}

              {isActivePlayer ? (
                <Pressable
                  accessibilityRole="button"
                  disabled={!canPass}
                  onPress={() => onPassPrompt()}
                  style={[styles.secondaryAction, !canPass && styles.actionDisabled]}
                >
                  <Text style={styles.secondaryActionText}>
                    {myPassTokens > 0 ? `Pass Turn (${myPassTokens} left)` : 'No Pass Tokens Left'}
                  </Text>
                </Pressable>
              ) : null}
            </View>
          ) : game.currentPrompt ? (
            <>
              {/* Prompt Card */}
              <Animated.View
                style={[
                  styles.promptCard,
                  game.currentPrompt.type === 'dare' ? styles.promptCardDare : styles.promptCardTruth,
                  { opacity: promptOpacity, transform: [{ translateY: promptTranslateY }] },
                ]}
              >
                <View style={styles.promptCardHeader}>
                  <View
                    style={[
                      styles.typeBadge,
                      game.currentPrompt.type === 'dare' ? styles.typeBadgeDare : styles.typeBadgeTruth,
                    ]}
                  >
                    <Text
                      style={[
                        styles.typeBadgeText,
                        game.currentPrompt.type === 'dare' ? styles.typeBadgeTextDare : styles.typeBadgeTextTruth,
                      ]}
                    >
                      {game.currentPrompt.type.toUpperCase()}
                    </Text>
                  </View>
                  <View style={styles.promptHeaderRight}>
                    {game.currentPrompt.isCustom ? (
                      <View style={styles.customBadge}>
                        <Text style={styles.customBadgeText}>CUSTOM</Text>
                      </View>
                    ) : null}
                    {promptBadge ? (
                      <View style={[styles.intensityChip, { borderColor: `${promptBadge.color}66` }]}>
                        <Text style={[styles.intensityText, { color: promptBadge.color }]}>{promptBadge.label}</Text>
                      </View>
                    ) : null}
                  </View>
                </View>

                <Text style={styles.promptOwnerText}>{isActivePlayer ? 'Your prompt' : `For ${activePlayerName}`}</Text>
                <Text style={styles.promptText}>{game.currentPrompt.prompt}</Text>

                <View style={styles.promptFooter}>
                  <Text style={styles.promptFooterText}>
                    Decks: {game.truthDeckRemaining} Truth · {game.dareDeckRemaining} Dare
                  </Text>
                  <Text style={styles.promptFooterHint}>Optional via Pass</Text>
                </View>
              </Animated.View>

              {/* Dedicated Answers Tray (separate from Room Chat) */}
              <View style={styles.answersTray}>
                <View style={styles.answersHeader}>
                  <Text style={styles.answersTitle}>Answers Tray</Text>
                  <View style={[styles.statusBadge, game.responseReady && styles.statusBadgeReady]}>
                    <Text style={[styles.statusBadgeText, game.responseReady && styles.statusBadgeTextReady]}>
                      {game.currentAnswer?.mode === 'voice'
                        ? 'Voice Done'
                        : game.currentAnswer?.mode === 'text'
                          ? 'Text Submitted'
                          : 'Waiting'}
                    </Text>
                  </View>
                </View>

                {!game.currentAnswer ? (
                  <Text style={styles.answersEmpty}>
                    {isActivePlayer
                      ? 'Submit a written response below, or complete it on Voice and tap Done Speaking.'
                      : `Waiting for ${activePlayerName} to answer or mark Done Speaking.`}
                  </Text>
                ) : game.currentAnswer.hidden ? (
                  <View style={styles.answerCard}>
                    <Text style={styles.answerAuthor}>{activePlayerName}</Text>
                    <Text style={styles.answerHidden}>Response submitted ✓ · Private to seated players</Text>
                  </View>
                ) : game.currentAnswer.mode === 'voice' ? (
                  <View style={styles.answerCard}>
                    <Text style={styles.answerAuthor}>{activePlayerName}</Text>
                    <Text style={styles.answerVoiceText}>🎙️ Completed via Voice</Text>
                  </View>
                ) : (
                  <View style={styles.answerCard}>
                    <Text style={styles.answerAuthor}>
                      {activePlayerName}
                      {isActivePlayer ? ' (You)' : ''}
                    </Text>
                    <Text style={styles.answerBody}>{game.currentAnswer.text}</Text>
                  </View>
                )}

                {isActivePlayer ? (
                  <>
                    <View style={styles.answerComposer}>
                      <TextInput
                        value={answerDraft}
                        onChangeText={setAnswerDraft}
                        maxLength={TRUTH_OR_DARE_MAX_ANSWER_LENGTH}
                        placeholder={
                          game.currentAnswer?.mode === 'text'
                            ? 'Update your answer...'
                            : 'Write your Truth or Dare response...'
                        }
                        placeholderTextColor="#7C89A6"
                        style={styles.answerInput}
                        returnKeyType="send"
                        onSubmitEditing={handleSubmitAnswer}
                      />
                      <Pressable
                        accessibilityRole="button"
                        disabled={!answerDraft.trim()}
                        onPress={handleSubmitAnswer}
                        style={[styles.answerSubmitBtn, !answerDraft.trim() && styles.actionDisabled]}
                      >
                        <Text style={styles.answerSubmitText}>
                          {game.currentAnswer?.mode === 'text' ? 'Update' : 'Submit'}
                        </Text>
                      </Pressable>
                    </View>

                    <Pressable
                      accessibilityRole="button"
                      onPress={() => onMarkSpoken(game.currentPrompt?.id)}
                      style={[
                        styles.voiceDoneButton,
                        game.currentAnswer?.mode === 'voice' && styles.voiceDoneButtonActive,
                      ]}
                    >
                      <Text style={styles.voiceDoneText}>
                        {game.currentAnswer?.mode === 'voice'
                          ? '🎙️ Marked Done Speaking ✓'
                          : '🎙️ Done Speaking (Voice)'}
                      </Text>
                    </Pressable>
                  </>
                ) : null}

                {/* Confirmations & Pacing */}
                <View style={styles.confirmRow}>
                  <Text style={styles.confirmSummary}>
                    Completed confirmations: {game.completedConfirmationIds.length}/{game.confirmationsRequired}
                  </Text>
                </View>

                {!spectator ? (
                  <View style={styles.controlsRow}>
                    {isActivePlayer ? (
                      <Pressable
                        accessibilityRole="button"
                        disabled={!canPass}
                        onPress={() => onPassPrompt(game.currentPrompt?.id)}
                        style={[styles.secondaryAction, styles.flexAction, !canPass && styles.actionDisabled]}
                      >
                        <Text style={styles.secondaryActionText}>
                          {myPassTokens > 0 ? `Pass (${myPassTokens} left)` : 'No Passes Left'}
                        </Text>
                      </Pressable>
                    ) : (
                      <Pressable
                        accessibilityRole="button"
                        disabled={!canConfirm}
                        onPress={() => onConfirmCompleted(game.currentPrompt?.id)}
                        style={[
                          styles.primaryAction,
                          styles.flexAction,
                          meConfirmed && styles.primaryActionReady,
                          !canConfirm && styles.actionDisabled,
                        ]}
                      >
                        <Text style={styles.primaryActionText}>
                          {meConfirmed ? 'Confirmed ✓' : game.responseReady ? 'Completed ✓' : 'Waiting for Response'}
                        </Text>
                      </Pressable>
                    )}
                  </View>
                ) : (
                  <Text style={styles.spectatorHint}>Viewing as spectator</Text>
                )}

                {isHost ? (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => onConfirmCompleted(game.currentPrompt?.id, true)}
                    style={styles.hostOverrideButton}
                  >
                    <Text style={styles.hostOverrideText}>Host: Advance Turn →</Text>
                  </Pressable>
                ) : null}
              </View>
            </>
          ) : null}
        </ScrollView>

        {/* Shared 4-button fixed bottom social HUD — exact contract */}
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

        {/* Room Chat Modal */}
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
                </View>

                {voiceConnected ? (
                  <Pressable onPress={() => void voice.leave()} style={styles.secondaryAction}>
                    <Text style={styles.secondaryActionText}>Leave Voice Chat</Text>
                  </Pressable>
                ) : null}

                {isHost && game.phase !== 'finished' ? (
                  <>
                    <Text style={styles.sheetSectionLabel}>INTENSITY FILTER</Text>
                    <View style={styles.toggleRow}>
                      {TRUTH_OR_DARE_INTENSITY_FILTERS.map((level) => (
                        <Pressable
                          key={level}
                          onPress={() => {
                            onSetIntensity(level);
                            setMoreOpen(false);
                          }}
                          style={[styles.toggleChip, game.intensity === level && styles.toggleChipSelected]}
                        >
                          <Text
                            style={[styles.toggleChipText, game.intensity === level && styles.toggleChipTextSelected]}
                          >
                            {level === 'all' ? 'All Mix' : level.charAt(0).toUpperCase() + level.slice(1)}
                          </Text>
                        </Pressable>
                      ))}
                    </View>

                    <Pressable
                      onPress={() => {
                        setMoreOpen(false);
                        setCustomValidation(null);
                        setCustomModalOpen(true);
                      }}
                      style={styles.secondaryAction}
                    >
                      <Text style={styles.secondaryActionText}>+ Add Custom Prompt</Text>
                    </Pressable>

                    <Pressable onPress={confirmEndSession} style={styles.dangerButton}>
                      <Text style={styles.dangerButtonText}>End Truth or Dare Session</Text>
                    </Pressable>
                  </>
                ) : null}
              </ScrollView>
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
          <View style={styles.sheetBackdrop}>
            <View style={[styles.sheetCard, { marginBottom: keyboardHeight }]}>
              <View style={styles.sheetHeader}>
                <Text style={styles.sheetTitle}>Add Custom Prompt</Text>
                <Pressable onPress={() => setCustomModalOpen(false)}>
                  <Text style={styles.sheetClose}>Close</Text>
                </Pressable>
              </View>
              <Text style={styles.sheetSectionLabel}>TYPE</Text>
              <View style={styles.toggleRow}>
                {(['truth', 'dare'] as const).map((t) => (
                  <Pressable
                    key={t}
                    onPress={() => setCustomType(t)}
                    style={[styles.toggleChip, customType === t && styles.toggleChipSelected]}
                  >
                    <Text style={[styles.toggleChipText, customType === t && styles.toggleChipTextSelected]}>
                      {t === 'truth' ? 'Truth' : 'Dare'}
                    </Text>
                  </Pressable>
                ))}
              </View>

              <Text style={styles.sheetSectionLabel}>INTENSITY</Text>
              <View style={styles.toggleRow}>
                {TRUTH_OR_DARE_INTENSITIES.map((tier) => (
                  <Pressable
                    key={tier}
                    onPress={() => setCustomIntensity(tier)}
                    style={[styles.toggleChip, customIntensity === tier && styles.toggleChipSelected]}
                  >
                    <Text style={[styles.toggleChipText, customIntensity === tier && styles.toggleChipTextSelected]}>
                      {tier.charAt(0).toUpperCase() + tier.slice(1)}
                    </Text>
                  </Pressable>
                ))}
              </View>

              <TextInput
                value={customDraft}
                onChangeText={(value) => {
                  setCustomDraft(value);
                  if (customValidation) setCustomValidation(null);
                }}
                maxLength={TRUTH_OR_DARE_MAX_CUSTOM_PROMPT_LENGTH}
                multiline
                placeholder="Write a playful, respectful custom prompt (8–200 chars)..."
                placeholderTextColor="#7C89A6"
                style={styles.customInput}
              />
              <Text style={styles.charCounter}>
                {customDraft.trim().length} / {TRUTH_OR_DARE_MAX_CUSTOM_PROMPT_LENGTH}
              </Text>
              {customValidation ? <Text style={styles.errorText}>{customValidation}</Text> : null}

              <Pressable
                accessibilityRole="button"
                disabled={!canSubmitCustom}
                onPress={handleSubmitCustomPrompt}
                style={[styles.primaryAction, !canSubmitCustom && styles.actionDisabled]}
              >
                <Text style={styles.primaryActionText}>Add Prompt to Deck</Text>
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
    backgroundColor: colors.background,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255, 255, 255, 0.08)',
  },
  topMeta: { flex: 1, gap: 3 },
  topEyebrow: {
    color: colors.gold,
    fontSize: 11,
    fontFamily: 'Manrope_800ExtraBold',
    letterSpacing: 1.4,
  },
  topTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  topTitle: {
    color: colors.text,
    fontSize: 15,
    fontFamily: 'Manrope_700Bold',
  },
  headerIntensityChip: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radii.pill,
    borderWidth: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.04)',
  },
  headerIntensityText: {
    fontSize: 10,
    fontFamily: 'Manrope_800ExtraBold',
    letterSpacing: 0.7,
  },
  exitButton: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.16)',
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
  },
  exitText: {
    color: colors.text,
    fontSize: 13,
    fontFamily: 'Manrope_700Bold',
  },
  progressBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    marginHorizontal: 18,
    marginTop: 10,
    paddingVertical: 8,
    borderRadius: radii.control,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  progressItem: { alignItems: 'center', paddingHorizontal: 8 },
  progressValue: {
    color: colors.text,
    fontSize: 15,
    fontFamily: 'Manrope_800ExtraBold',
  },
  progressLabel: {
    color: colors.textMuted,
    fontSize: 10,
    fontFamily: 'Manrope_600SemiBold',
  },
  progressDivider: {
    width: 1,
    height: 22,
    backgroundColor: colors.border,
  },
  playersScroll: { flexGrow: 0, marginTop: 10 },
  playersStrip: {
    paddingHorizontal: 18,
    gap: 8,
  },
  playerChip: {
    minWidth: 112,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radii.control,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 4,
  },
  playerChipActive: {
    borderColor: colors.gold,
    backgroundColor: colors.goldSoft,
  },
  playerChipConfirmed: {
    borderColor: 'rgba(74, 222, 128, 0.5)',
  },
  playerChipTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6 },
  playerChipName: {
    color: colors.text,
    fontSize: 12,
    fontFamily: 'Manrope_700Bold',
    flexShrink: 1,
  },
  confirmCheck: {
    color: colors.success,
    fontSize: 13,
    fontFamily: 'Manrope_800ExtraBold',
  },
  tokenRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  tokenLabel: {
    color: colors.textMuted,
    fontSize: 10,
    fontFamily: 'Manrope_600SemiBold',
  },
  tokenDots: { flexDirection: 'row', gap: 4 },
  tokenDot: { width: 8, height: 8, borderRadius: 4 },
  tokenDotFilled: { backgroundColor: colors.gold },
  tokenDotEmpty: { backgroundColor: 'rgba(148, 160, 196, 0.25)' },
  dareLockBadge: {
    color: '#FB7185',
    fontSize: 9,
    fontFamily: 'Manrope_800ExtraBold',
    letterSpacing: 0.4,
  },
  toastBanner: {
    alignSelf: 'center',
    marginTop: 8,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: radii.pill,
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
    color: colors.text,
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
  stageScroll: { flex: 1 },
  stage: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 18,
    paddingTop: 14,
    gap: 14,
  },
  choiceStageCard: {
    width: '100%',
    borderRadius: radii.card,
    padding: 22,
    backgroundColor: colors.surface,
    borderWidth: 1.5,
    borderColor: colors.goldBorder,
    gap: 16,
    alignItems: 'center',
  },
  turnEyebrow: {
    color: colors.gold,
    fontSize: 12,
    fontFamily: 'Manrope_800ExtraBold',
    letterSpacing: 1.6,
  },
  choiceHeading: {
    color: colors.text,
    fontSize: 22,
    fontFamily: 'Manrope_800ExtraBold',
    textAlign: 'center',
  },
  choiceHint: {
    color: colors.textMuted,
    fontSize: 12,
    fontFamily: 'Manrope_600SemiBold',
    textAlign: 'center',
  },
  dareRequiredBanner: {
    width: '100%',
    padding: 10,
    borderRadius: radii.control,
    backgroundColor: 'rgba(251, 113, 133, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(251, 113, 133, 0.45)',
  },
  dareRequiredText: {
    color: '#FECDD3',
    fontSize: 12,
    fontFamily: 'Manrope_700Bold',
    textAlign: 'center',
  },
  choiceButtonsRow: {
    width: '100%',
    flexDirection: 'row',
    gap: 12,
  },
  choiceButton: {
    flex: 1,
    minHeight: 132,
    borderRadius: 20,
    borderWidth: 1.5,
    padding: 16,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  truthButton: {
    backgroundColor: 'rgba(74, 222, 128, 0.12)',
    borderColor: 'rgba(74, 222, 128, 0.5)',
  },
  dareButton: {
    backgroundColor: 'rgba(251, 113, 133, 0.14)',
    borderColor: 'rgba(251, 113, 133, 0.55)',
  },
  choiceGlyph: { fontSize: 28 },
  choiceButtonTitle: {
    color: colors.text,
    fontSize: 18,
    fontFamily: 'Manrope_800ExtraBold',
    letterSpacing: 1,
  },
  choiceButtonSub: {
    color: colors.textMuted,
    fontSize: 11,
    fontFamily: 'Manrope_600SemiBold',
    textAlign: 'center',
  },
  promptCard: {
    width: '100%',
    minHeight: 220,
    borderRadius: 26,
    borderWidth: 1.5,
    backgroundColor: '#11182E',
    padding: 20,
    justifyContent: 'space-between',
    gap: 14,
  },
  promptCardTruth: { borderColor: 'rgba(74, 222, 128, 0.45)' },
  promptCardDare: { borderColor: 'rgba(251, 113, 133, 0.5)' },
  promptCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  typeBadge: {
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: radii.pill,
  },
  typeBadgeTruth: { backgroundColor: 'rgba(74, 222, 128, 0.18)' },
  typeBadgeDare: { backgroundColor: 'rgba(251, 113, 133, 0.2)' },
  typeBadgeText: {
    fontSize: 11,
    fontFamily: 'Manrope_800ExtraBold',
    letterSpacing: 1.1,
  },
  typeBadgeTextTruth: { color: '#86EFAC' },
  typeBadgeTextDare: { color: '#FDA4AF' },
  promptHeaderRight: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  customBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radii.pill,
    backgroundColor: colors.goldSoft,
    borderWidth: 1,
    borderColor: colors.goldBorder,
  },
  customBadgeText: {
    color: colors.gold,
    fontSize: 9,
    fontFamily: 'Manrope_800ExtraBold',
    letterSpacing: 0.7,
  },
  intensityChip: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: radii.pill,
    borderWidth: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.04)',
  },
  intensityText: {
    fontSize: 10,
    fontFamily: 'Manrope_800ExtraBold',
    letterSpacing: 0.7,
  },
  promptOwnerText: {
    color: colors.textMuted,
    fontSize: 12,
    fontFamily: 'Manrope_700Bold',
    textAlign: 'center',
  },
  promptText: {
    color: colors.text,
    fontSize: 21,
    lineHeight: 30,
    fontFamily: 'Manrope_700Bold',
    textAlign: 'center',
    paddingVertical: 8,
  },
  promptFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.08)',
    paddingTop: 10,
  },
  promptFooterText: {
    color: colors.textMuted,
    fontSize: 11,
    fontFamily: 'Manrope_600SemiBold',
  },
  promptFooterHint: {
    color: colors.gold,
    fontSize: 11,
    fontFamily: 'Manrope_700Bold',
  },
  answersTray: {
    width: '100%',
    borderRadius: 18,
    padding: 14,
    backgroundColor: '#10182E',
    borderWidth: 1,
    borderColor: colors.border,
    gap: 10,
  },
  answersHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  answersTitle: {
    color: colors.text,
    fontSize: 14,
    fontFamily: 'Manrope_800ExtraBold',
  },
  statusBadge: {
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: radii.pill,
    backgroundColor: 'rgba(255, 255, 255, 0.07)',
  },
  statusBadgeReady: { backgroundColor: 'rgba(74, 222, 128, 0.18)' },
  statusBadgeText: {
    color: colors.textMuted,
    fontSize: 10,
    fontFamily: 'Manrope_700Bold',
  },
  statusBadgeTextReady: { color: colors.success },
  answersEmpty: {
    color: colors.textMuted,
    fontSize: 12,
    lineHeight: 18,
    fontFamily: 'Manrope_400Regular',
  },
  answerCard: {
    borderRadius: 12,
    padding: 12,
    backgroundColor: colors.surfaceRaised,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 4,
  },
  answerAuthor: {
    color: colors.gold,
    fontSize: 11,
    fontFamily: 'Manrope_800ExtraBold',
  },
  answerBody: {
    color: colors.text,
    fontSize: 14,
    lineHeight: 20,
    fontFamily: 'Manrope_600SemiBold',
  },
  answerVoiceText: {
    color: '#86EFAC',
    fontSize: 13,
    fontFamily: 'Manrope_700Bold',
  },
  answerHidden: {
    color: colors.textMuted,
    fontSize: 12,
    fontStyle: 'italic',
    fontFamily: 'Manrope_400Regular',
  },
  answerComposer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  answerInput: {
    flex: 1,
    minHeight: 42,
    borderRadius: 12,
    paddingHorizontal: 12,
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    color: colors.text,
    fontSize: 13,
    fontFamily: 'Manrope_400Regular',
  },
  answerSubmitBtn: {
    paddingHorizontal: 14,
    minHeight: 42,
    borderRadius: 12,
    backgroundColor: colors.gold,
    alignItems: 'center',
    justifyContent: 'center',
  },
  answerSubmitText: {
    color: colors.background,
    fontSize: 13,
    fontFamily: 'Manrope_800ExtraBold',
  },
  voiceDoneButton: {
    width: '100%',
    minHeight: 42,
    borderRadius: 12,
    backgroundColor: 'rgba(242, 193, 78, 0.14)',
    borderWidth: 1,
    borderColor: colors.goldBorder,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  voiceDoneButtonActive: {
    backgroundColor: 'rgba(74, 222, 128, 0.18)',
    borderColor: 'rgba(74, 222, 128, 0.5)',
  },
  voiceDoneText: {
    color: colors.text,
    fontSize: 13,
    fontFamily: 'Manrope_700Bold',
  },
  confirmRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 2,
  },
  confirmSummary: {
    color: colors.textMuted,
    fontSize: 12,
    fontFamily: 'Manrope_600SemiBold',
  },
  controlsRow: { flexDirection: 'row', gap: 10 },
  flexAction: { flex: 1 },
  primaryAction: {
    minHeight: 44,
    paddingHorizontal: 18,
    borderRadius: radii.control,
    backgroundColor: colors.gold,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryActionReady: { backgroundColor: colors.success },
  primaryActionText: {
    color: colors.background,
    fontSize: 14,
    fontFamily: 'Manrope_800ExtraBold',
  },
  secondaryAction: {
    minHeight: 44,
    paddingHorizontal: 18,
    borderRadius: radii.control,
    backgroundColor: colors.surfaceRaised,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryActionText: {
    color: colors.text,
    fontSize: 13,
    fontFamily: 'Manrope_700Bold',
  },
  hostOverrideButton: {
    minHeight: 38,
    borderRadius: radii.control,
    backgroundColor: 'rgba(242, 193, 78, 0.1)',
    borderWidth: 1,
    borderColor: colors.goldBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hostOverrideText: {
    color: colors.gold,
    fontSize: 12,
    fontFamily: 'Manrope_700Bold',
  },
  actionDisabled: { opacity: 0.45 },
  spectatorHint: {
    color: colors.textMuted,
    fontSize: 12,
    fontFamily: 'Manrope_600SemiBold',
    textAlign: 'center',
  },
  summaryCard: {
    width: '100%',
    borderRadius: radii.card,
    padding: 28,
    backgroundColor: colors.surface,
    borderWidth: 1.5,
    borderColor: colors.goldBorder,
    alignItems: 'center',
    gap: 12,
  },
  summaryGlyph: { color: colors.gold, fontSize: 32 },
  summaryTitle: { color: colors.text, fontSize: 24, fontFamily: 'Manrope_800ExtraBold' },
  summarySubtitle: {
    color: colors.textMuted,
    fontSize: 13,
    fontFamily: 'Manrope_600SemiBold',
    textAlign: 'center',
  },
  bottomHud: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingTop: 10,
    paddingHorizontal: 12,
    backgroundColor: '#0A1020',
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.08)',
  },
  hudButton: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 6,
    borderRadius: 14,
    gap: 2,
  },
  hudButtonActive: { backgroundColor: 'rgba(242, 193, 78, 0.16)' },
  hudGlyph: { fontSize: 18 },
  hudLabel: { color: colors.text, fontSize: 11, fontFamily: 'Manrope_700Bold' },
  unreadDot: {
    position: 'absolute',
    top: 2,
    right: 16,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 4,
    backgroundColor: colors.danger,
    alignItems: 'center',
    justifyContent: 'center',
  },
  unreadText: { color: '#FFFFFF', fontSize: 10, fontFamily: 'Manrope_800ExtraBold' },
  sheetBackdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: colors.overlay,
  },
  sheetCard: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radii.sheet,
    borderTopRightRadius: radii.sheet,
    padding: spacing[5],
    maxHeight: '80%',
    gap: 12,
    borderTopWidth: 1,
    borderColor: colors.border,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sheetTitle: { color: colors.text, fontSize: 18, fontFamily: 'Manrope_800ExtraBold' },
  sheetClose: { color: colors.gold, fontSize: 14, fontFamily: 'Manrope_700Bold' },
  sheetSectionLabel: {
    color: colors.textMuted,
    fontSize: 11,
    fontFamily: 'Manrope_800ExtraBold',
    letterSpacing: 1.2,
    marginTop: 4,
  },
  chatList: { maxHeight: 260 },
  chatListContent: { gap: 8, paddingVertical: 6 },
  chatBubble: {
    padding: 10,
    borderRadius: 12,
    backgroundColor: colors.surfaceRaised,
    gap: 2,
  },
  chatSender: { color: colors.gold, fontSize: 11, fontFamily: 'Manrope_800ExtraBold' },
  chatText: { color: colors.text, fontSize: 13, fontFamily: 'Manrope_400Regular' },
  chatComposer: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  chatInput: {
    flex: 1,
    minHeight: 42,
    borderRadius: 12,
    paddingHorizontal: 12,
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    color: colors.text,
    fontSize: 13,
  },
  chatSendBtn: {
    minHeight: 42,
    paddingHorizontal: 16,
    borderRadius: 12,
    backgroundColor: colors.gold,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chatSendText: { color: colors.background, fontSize: 13, fontFamily: 'Manrope_800ExtraBold' },
  emptySheetText: {
    color: colors.textMuted,
    fontSize: 13,
    textAlign: 'center',
    paddingVertical: 18,
    fontFamily: 'Manrope_400Regular',
  },
  emojiGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'center' },
  emojiTile: {
    width: 48,
    height: 48,
    borderRadius: 14,
    backgroundColor: colors.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emojiText: { fontSize: 22 },
  stickerGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, justifyContent: 'space-between', marginTop: 6 },
  stickerTile: {
    width: '22%',
    alignItems: 'center',
    padding: 6,
    borderRadius: 12,
    backgroundColor: colors.surfaceRaised,
    gap: 4,
  },
  stickerImg: { width: 46, height: 46 },
  stickerLabel: { color: colors.textMuted, fontSize: 9, fontFamily: 'Manrope_700Bold' },
  moreScroll: { maxHeight: 360 },
  moreContent: { gap: 12 },
  toggleRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  toggleChip: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: radii.pill,
    backgroundColor: colors.surfaceRaised,
    borderWidth: 1,
    borderColor: colors.border,
  },
  toggleChipSelected: {
    backgroundColor: colors.goldSoft,
    borderColor: colors.gold,
  },
  toggleChipText: { color: colors.text, fontSize: 12, fontFamily: 'Manrope_700Bold' },
  toggleChipTextSelected: { color: colors.gold },
  dangerButton: {
    minHeight: 44,
    borderRadius: radii.control,
    backgroundColor: 'rgba(248, 113, 113, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(248, 113, 113, 0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  dangerButtonText: { color: '#FCA5A5', fontSize: 13, fontFamily: 'Manrope_800ExtraBold' },
  customInput: {
    minHeight: 96,
    borderRadius: 14,
    padding: 12,
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    color: colors.text,
    fontSize: 14,
    textAlignVertical: 'top',
    fontFamily: 'Manrope_400Regular',
  },
  charCounter: {
    color: colors.textMuted,
    fontSize: 11,
    fontFamily: 'Manrope_600SemiBold',
    textAlign: 'right',
  },
});
