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
  GUESS_THE_PERSON_MAX_QUESTION_LENGTH,
  GUESS_THE_PERSON_QUICK_QUESTIONS,
  type GuessThePersonCharacter,
  type GuessThePersonPublicView,
} from '@friendly-clash/game-core';
import type { LobbyView, RoomSocialChatMessage, RoomSocialStickerId, ServerPayload } from '@friendly-clash/protocol';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CharacterAvatar } from './CharacterAvatar';
import { useVoiceChat } from '../rooms/useVoiceChat';
import type { VoiceTokenPayload } from '../../lib/voice-chat-controller';
import { STICKER_BY_ID, STICKER_PACK } from '../rooms/stickers/stickerPack';

const QUICK_REACTIONS = ['🕵️', '🤔', '😂', '😮', '👏', '🔥', '💡', '❤️', '🙌', '✨'];

type Props = {
  visible: boolean;
  game: GuessThePersonPublicView;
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
  onSelectSecret: (characterId: string) => boolean | void;
  onAskQuestion: (text: string) => boolean | void;
  onAnswerQuestion: (answer: 'yes' | 'no') => boolean | void;
  onToggleFlip: (characterId: string) => boolean | void;
  onGuessPerson: (characterId: string) => boolean | void;
  onExit: () => void;
};

export function GuessThePersonGameScreen({
  visible,
  game,
  lobby,
  turnTimer,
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
  onSelectSecret,
  onAskQuestion,
  onAnswerQuestion,
  onToggleFlip,
  onGuessPerson,
  onExit,
}: Props) {
  const insets = useSafeAreaInsets();
  const [chatOpen, setChatOpen] = useState(false);
  const [reactionsOpen, setReactionsOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [guessModalOpen, setGuessModalOpen] = useState(false);
  const [selectedGuessId, setSelectedGuessId] = useState<string | null>(null);
  const [chatDraft, setChatDraft] = useState('');
  const [questionDraft, setQuestionDraft] = useState('');
  const [nowMs, setNowMs] = useState(() => Date.now());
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
    const interval = setInterval(() => setNowMs(Date.now()), 500);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const showSub = Keyboard.addListener(showEvent, (event) => {
      setKeyboardHeight(event.endCoordinates?.height ?? 0);
    });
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
    if (chatOpen) {
      onChatRead();
      setTimeout(() => chatScrollRef.current?.scrollToEnd({ animated: true }), 80);
    }
  }, [chatOpen, chatMessages.length, onChatRead]);

  const playerNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of lobby?.players ?? []) {
      map.set(p.userId, p.displayName);
    }
    return map;
  }, [lobby?.players]);

  const characterById = useMemo(() => {
    const map = new Map<string, GuessThePersonCharacter>();
    for (const c of game.characters) {
      map.set(c.id, c);
    }
    return map;
  }, [game.characters]);

  const flippedSet = useMemo(() => new Set(game.viewerFlippedIds), [game.viewerFlippedIds]);

  const viewerPlayer = game.players.find((p) => p.id === currentUserId) ?? null;
  const opponentPlayer = game.players.find((p) => p.id !== currentUserId) ?? null;
  const viewerSecretCharacter = game.viewerSecretCharacterId
    ? (characterById.get(game.viewerSecretCharacterId) ?? null)
    : null;

  const isMyTurnToAsk =
    !spectator &&
    game.phase === 'playing' &&
    game.turnStage === 'ask_or_guess' &&
    game.currentPlayerId === currentUserId;
  const isMyTurnToAnswer =
    !spectator &&
    game.phase === 'playing' &&
    game.turnStage === 'answer_question' &&
    game.activeResponderId === currentUserId;

  const remainingSeconds =
    turnTimer?.enabled && turnTimer.expiresAt ? Math.max(0, Math.ceil((turnTimer.expiresAt - nowMs) / 1000)) : null;

  const activeName = playerNameById.get(game.currentPlayerId) ?? 'Player';
  const responderName = game.activeResponderId ? (playerNameById.get(game.activeResponderId) ?? 'Opponent') : '';
  const winnerName = game.winnerId ? (playerNameById.get(game.winnerId) ?? 'Winner') : 'Winner';

  const handleAskSubmit = () => {
    const trimmed = questionDraft.trim();
    if (!trimmed || !isMyTurnToAsk) return;
    if (onAskQuestion(trimmed) !== false) {
      setQuestionDraft('');
      Keyboard.dismiss();
    }
  };

  const handleChatSend = () => {
    const trimmed = chatDraft.trim();
    if (!trimmed) return;
    if (onSendChat(trimmed)) {
      setChatDraft('');
    }
  };

  const handleConfirmGuess = () => {
    if (!selectedGuessId) return;
    const candidate = characterById.get(selectedGuessId);
    Alert.alert(
      `Guess ${candidate?.name ?? 'this character'}?`,
      'A correct guess wins immediately. A wrong guess hands the victory to your opponent.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Lock In Guess',
          style: 'destructive',
          onPress: () => {
            onGuessPerson(selectedGuessId);
            setGuessModalOpen(false);
            setSelectedGuessId(null);
          },
        },
      ],
    );
  };

  const activeStickerEntry = stickerBanner ? STICKER_BY_ID[stickerBanner.stickerId] : null;
  const remainingCount = game.characters.length - flippedSet.size;

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="fullScreen" onRequestClose={onExit}>
      <StatusBar barStyle="light-content" backgroundColor="#080F1D" />
      <View
        style={[
          styles.root,
          {
            paddingTop: Math.max(insets.top, 12),
            paddingBottom: Math.max(insets.bottom, 10),
          },
        ]}
      >
        {/* Top bar */}
        <View style={styles.topBar}>
          <Pressable onPress={onExit} style={styles.backButton}>
            <Text style={styles.backButtonText}>‹ Room</Text>
          </Pressable>
          <View style={styles.titleBlock}>
            <Text style={styles.gameTitle}>Guess the Person</Text>
            <Text style={styles.subtitleText}>
              {game.phase === 'choosing_secret'
                ? 'Pick your secret character'
                : game.phase === 'finished'
                  ? `Match Finished · ${winnerName} won`
                  : game.turnStage === 'answer_question'
                    ? `${responderName} answering`
                    : `${activeName}'s turn · Turn ${game.turnNumber}`}
            </Text>
          </View>
          {remainingSeconds !== null && game.phase === 'playing' ? (
            <View style={[styles.timerPill, remainingSeconds <= 10 && styles.timerPillUrgent]}>
              <Text style={styles.timerText}>{remainingSeconds}s</Text>
            </View>
          ) : (
            <View style={styles.badgePill}>
              <Text style={styles.badgeText}>{remainingCount}/24</Text>
            </View>
          )}
        </View>

        {/* Reaction / Sticker banners */}
        {reactionBanner ? (
          <View style={styles.toastBanner}>
            <Text style={styles.toastBannerText}>{reactionBanner}</Text>
          </View>
        ) : null}
        {stickerBanner && activeStickerEntry ? (
          <View style={styles.stickerToast}>
            <Image source={{ uri: activeStickerEntry.uri }} style={styles.stickerToastImg} />
            <Text style={styles.toastBannerText}>{stickerBanner.senderName}</Text>
          </View>
        ) : null}

        {/* Secret character status strip */}
        {game.phase !== 'finished' ? (
          <View style={styles.statusStrip}>
            <View style={styles.secretSummary}>
              {viewerSecretCharacter ? (
                <CharacterAvatar character={viewerSecretCharacter} size={40} />
              ) : (
                <View style={styles.secretPlaceholder}>
                  <Text style={styles.secretPlaceholderText}>?</Text>
                </View>
              )}
              <View style={styles.secretMeta}>
                <Text style={styles.secretLabel}>YOUR SECRET</Text>
                <Text style={styles.secretName}>
                  {spectator ? 'Spectating' : (viewerSecretCharacter?.name ?? 'Tap a face below')}
                </Text>
              </View>
            </View>
            {opponentPlayer ? (
              <View style={styles.opponentBox}>
                <Text style={styles.opponentLabel}>{playerNameById.get(opponentPlayer.id) ?? 'Opponent'}</Text>
                <Text style={styles.opponentStat}>
                  {game.phase === 'choosing_secret'
                    ? opponentPlayer.hasSelectedSecret
                      ? 'Ready ✓'
                      : 'Choosing…'
                    : `${opponentPlayer.remainingCount} left`}
                </Text>
              </View>
            ) : null}
          </View>
        ) : null}

        {/* Finished reveal panel */}
        {game.phase === 'finished' ? (
          <ScrollView contentContainerStyle={styles.finishedContainer}>
            <View style={styles.winnerCard}>
              <Text style={styles.winnerEyebrow}>
                {game.finishReason === 'wrong_guess' ? 'WRONG FINAL GUESS' : 'MATCH COMPLETE'}
              </Text>
              <Text style={styles.winnerTitle}>{winnerName} Wins!</Text>
              {game.lastGuess ? (
                <Text style={styles.winnerSub}>
                  {playerNameById.get(game.lastGuess.guesserId) ?? 'Player'} guessed{' '}
                  {characterById.get(game.lastGuess.guessedCharacterId)?.name ?? game.lastGuess.guessedCharacterId} (
                  {game.lastGuess.correct ? 'Correct!' : 'Incorrect'})
                </Text>
              ) : null}

              <View style={styles.revealRow}>
                {game.players.map((p) => {
                  const secret = p.secretCharacterId ? characterById.get(p.secretCharacterId) : null;
                  return (
                    <View key={p.id} style={styles.revealCard}>
                      <Text style={styles.revealPlayerName}>{playerNameById.get(p.id) ?? 'Player'}</Text>
                      {secret ? <CharacterAvatar character={secret} size={76} /> : null}
                      <Text style={styles.revealCharName}>{secret?.name ?? 'Unknown'}</Text>
                      <Text style={styles.revealTag}>Secret Character</Text>
                    </View>
                  );
                })}
              </View>

              <Pressable onPress={onExit} style={styles.primaryButton}>
                <Text style={styles.primaryButtonText}>Back to Room</Text>
              </Pressable>
            </View>
          </ScrollView>
        ) : (
          <View style={styles.bodyContainer}>
            {/* Character Board (24 tiles, 4 columns) */}
            <ScrollView style={styles.boardScroll} contentContainerStyle={styles.boardGrid}>
              {game.characters.map((character) => {
                const isFlipped = flippedSet.has(character.id);
                const isMySecret = game.viewerSecretCharacterId === character.id;
                const canPickSecret =
                  !spectator && game.phase === 'choosing_secret' && !viewerPlayer?.hasSelectedSecret;
                const canFlip = !spectator && game.phase === 'playing';
                return (
                  <Pressable
                    key={character.id}
                    onPress={() => {
                      if (canPickSecret) {
                        onSelectSecret(character.id);
                      } else if (canFlip) {
                        onToggleFlip(character.id);
                      }
                    }}
                    style={[
                      styles.characterTile,
                      isFlipped && styles.characterTileFlipped,
                      isMySecret && styles.characterTileSecret,
                    ]}
                  >
                    <CharacterAvatar character={character} size={50} dimmed={isFlipped} />
                    <Text numberOfLines={1} style={[styles.characterName, isFlipped && styles.characterNameFlipped]}>
                      {character.name}
                    </Text>
                    {isFlipped ? (
                      <View style={styles.eliminatedPill}>
                        <Text style={styles.eliminatedText}>OUT</Text>
                      </View>
                    ) : null}
                  </Pressable>
                );
              })}
            </ScrollView>

            {/* Dedicated Deduction / Q&A Tray */}
            <View
              style={[styles.deductionTray, keyboardHeight > 0 && { marginBottom: Math.max(0, keyboardHeight - 64) }]}
            >
              {game.phase === 'choosing_secret' ? (
                <View style={styles.promptBanner}>
                  <Text style={styles.promptBannerText}>
                    {spectator
                      ? 'Waiting for both players to pick their secret characters.'
                      : viewerPlayer?.hasSelectedSecret
                        ? 'Secret locked in! Waiting for your opponent to choose theirs.'
                        : 'Tap any of the 24 portraits above to lock in your secret character.'}
                  </Text>
                </View>
              ) : isMyTurnToAnswer && game.pendingQuestion ? (
                <View style={styles.answerCard}>
                  <Text style={styles.answerEyebrow}>OPPONENT ASKS</Text>
                  <Text style={styles.answerQuestion}>“{game.pendingQuestion.text}”</Text>
                  <View style={styles.answerButtonsRow}>
                    <Pressable onPress={() => onAnswerQuestion('yes')} style={[styles.answerBtn, styles.yesBtn]}>
                      <Text style={styles.answerBtnText}>YES</Text>
                    </Pressable>
                    <Pressable onPress={() => onAnswerQuestion('no')} style={[styles.answerBtn, styles.noBtn]}>
                      <Text style={styles.answerBtnText}>NO</Text>
                    </Pressable>
                  </View>
                </View>
              ) : isMyTurnToAsk ? (
                <View style={styles.askBlock}>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.quickChipsRow}
                  >
                    {GUESS_THE_PERSON_QUICK_QUESTIONS.map((q) => (
                      <Pressable key={q} onPress={() => onAskQuestion(q)} style={styles.quickChip}>
                        <Text style={styles.quickChipText}>{q}</Text>
                      </Pressable>
                    ))}
                  </ScrollView>
                  <View style={styles.askInputRow}>
                    <TextInput
                      value={questionDraft}
                      onChangeText={setQuestionDraft}
                      placeholder="Ask a yes/no question…"
                      placeholderTextColor="#94A3B8"
                      maxLength={GUESS_THE_PERSON_MAX_QUESTION_LENGTH}
                      style={styles.askInput}
                      returnKeyType="send"
                      onSubmitEditing={handleAskSubmit}
                    />
                    <Pressable onPress={handleAskSubmit} style={styles.askSendBtn}>
                      <Text style={styles.askSendText}>Ask</Text>
                    </Pressable>
                    <Pressable
                      onPress={() => {
                        setSelectedGuessId(null);
                        setGuessModalOpen(true);
                      }}
                      style={styles.guessTriggerBtn}
                    >
                      <Text style={styles.guessTriggerText}>Guess</Text>
                    </Pressable>
                  </View>
                </View>
              ) : (
                <View style={styles.waitingStrip}>
                  <Text style={styles.waitingStripText}>
                    {game.turnStage === 'answer_question' && game.pendingQuestion
                      ? `Waiting for ${responderName} to answer: “${game.pendingQuestion.text}”`
                      : `Waiting for ${activeName} to ask a question or make a guess… Tap faces to flip!`}
                  </Text>
                </View>
              )}

              {/* Compact Q&A Log */}
              {game.questionLog.length > 0 ? (
                <ScrollView style={styles.qaLog} contentContainerStyle={styles.qaLogContent}>
                  {game.questionLog.slice(-4).map((entry) => (
                    <View key={entry.id} style={styles.qaRow}>
                      <Text style={styles.qaAsker}>{playerNameById.get(entry.askerId) ?? 'Player'}:</Text>
                      <Text numberOfLines={1} style={styles.qaText}>
                        {entry.text}
                      </Text>
                      <View
                        style={[
                          styles.qaAnswerBadge,
                          entry.answer === 'yes'
                            ? styles.qaYesBadge
                            : entry.answer === 'no'
                              ? styles.qaNoBadge
                              : styles.qaPendingBadge,
                        ]}
                      >
                        <Text style={styles.qaAnswerText}>{entry.answer ? entry.answer.toUpperCase() : '…'}</Text>
                      </View>
                    </View>
                  ))}
                </ScrollView>
              ) : null}
            </View>
          </View>
        )}

        {/* Fixed 4-button Social HUD: Chat | React | Voice | More */}
        <View style={styles.socialHud}>
          <Pressable
            onPress={() => {
              setChatOpen(true);
              onChatRead();
            }}
            style={styles.hudButton}
          >
            <Text style={styles.hudButtonLabel}>Chat{unreadChatCount > 0 ? ` (${unreadChatCount})` : ''}</Text>
          </Pressable>
          <Pressable onPress={() => setReactionsOpen(true)} style={styles.hudButton}>
            <Text style={styles.hudButtonLabel}>React</Text>
          </Pressable>
          <Pressable
            onPress={() => {
              if (voiceConnected) {
                voice.toggleMute();
              } else {
                void voice.join();
              }
            }}
            style={[styles.hudButton, voiceConnected && !voiceMuted && styles.hudButtonActive]}
          >
            <Text style={styles.hudButtonLabel}>
              {voiceConnected ? (voiceMuted ? 'Voice (Muted)' : 'Voice (Live)') : 'Voice'}
            </Text>
          </Pressable>
          <Pressable onPress={() => setMoreOpen(true)} style={styles.hudButton}>
            <Text style={styles.hudButtonLabel}>More</Text>
          </Pressable>
        </View>

        {/* Final Guess Modal */}
        <Modal
          visible={guessModalOpen}
          transparent
          animationType="fade"
          onRequestClose={() => setGuessModalOpen(false)}
        >
          <View style={styles.modalBackdrop}>
            <View style={styles.modalCard}>
              <Text style={styles.modalTitle}>Make Your Final Guess</Text>
              <Text style={styles.modalSubtitle}>
                Select who you think your opponent picked. Wrong guess loses immediately.
              </Text>
              <ScrollView style={styles.guessPickerScroll} contentContainerStyle={styles.guessPickerGrid}>
                {game.characters.map((c) => {
                  const selected = selectedGuessId === c.id;
                  const eliminated = flippedSet.has(c.id);
                  return (
                    <Pressable
                      key={c.id}
                      onPress={() => setSelectedGuessId(c.id)}
                      style={[
                        styles.guessPickerTile,
                        selected && styles.guessPickerTileSelected,
                        eliminated && !selected && { opacity: 0.45 },
                      ]}
                    >
                      <CharacterAvatar character={c} size={44} />
                      <Text numberOfLines={1} style={styles.guessPickerName}>
                        {c.name}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
              <View style={styles.modalActionRow}>
                <Pressable onPress={() => setGuessModalOpen(false)} style={styles.secondaryButton}>
                  <Text style={styles.secondaryButtonText}>Cancel</Text>
                </Pressable>
                <Pressable
                  onPress={handleConfirmGuess}
                  disabled={!selectedGuessId}
                  style={[styles.primaryButton, !selectedGuessId && { opacity: 0.45 }]}
                >
                  <Text style={styles.primaryButtonText}>Confirm Guess</Text>
                </Pressable>
              </View>
            </View>
          </View>
        </Modal>

        {/* Room Chat Modal */}
        <Modal visible={chatOpen} transparent animationType="slide" onRequestClose={() => setChatOpen(false)}>
          <View style={styles.modalBackdrop}>
            <View style={styles.modalCard}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>Room Chat</Text>
                <Pressable onPress={() => setChatOpen(false)}>
                  <Text style={styles.closeText}>Close</Text>
                </Pressable>
              </View>
              {socialError ? <Text style={styles.errorText}>{socialError}</Text> : null}
              <ScrollView ref={chatScrollRef} style={styles.chatList}>
                {chatMessages.length === 0 ? (
                  <Text style={styles.emptyChatText}>No messages yet.</Text>
                ) : (
                  chatMessages.map((msg) => (
                    <View key={msg.id} style={styles.chatBubble}>
                      <Text style={styles.chatSender}>{msg.senderName}</Text>
                      <Text style={styles.chatBody}>{msg.text}</Text>
                    </View>
                  ))
                )}
              </ScrollView>
              <View style={styles.chatComposer}>
                <TextInput
                  value={chatDraft}
                  onChangeText={setChatDraft}
                  placeholder="Say something to the room…"
                  placeholderTextColor="#94A3B8"
                  style={styles.chatInput}
                  onSubmitEditing={handleChatSend}
                />
                <Pressable onPress={handleChatSend} style={styles.chatSendBtn}>
                  <Text style={styles.chatSendText}>Send</Text>
                </Pressable>
              </View>
            </View>
          </View>
        </Modal>

        {/* Reactions & Stickers Modal */}
        <Modal visible={reactionsOpen} transparent animationType="fade" onRequestClose={() => setReactionsOpen(false)}>
          <View style={styles.modalBackdrop}>
            <View style={styles.modalCard}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>React</Text>
                <Pressable onPress={() => setReactionsOpen(false)}>
                  <Text style={styles.closeText}>Close</Text>
                </Pressable>
              </View>
              <View style={styles.reactionsRow}>
                {QUICK_REACTIONS.map((emoji) => (
                  <Pressable
                    key={emoji}
                    onPress={() => {
                      onSendReaction(emoji);
                      setReactionsOpen(false);
                    }}
                    style={styles.reactionChip}
                  >
                    <Text style={styles.reactionEmoji}>{emoji}</Text>
                  </Pressable>
                ))}
              </View>
              {onSendSticker ? (
                <View style={styles.stickersGrid}>
                  {STICKER_PACK.slice(0, 6).map((item) => (
                    <Pressable
                      key={item.id}
                      onPress={() => {
                        onSendSticker(item.id);
                        setReactionsOpen(false);
                      }}
                      style={styles.stickerCell}
                    >
                      <Image source={{ uri: item.uri }} style={styles.stickerImg} />
                    </Pressable>
                  ))}
                </View>
              ) : null}
            </View>
          </View>
        </Modal>

        {/* More / Settings Modal */}
        <Modal visible={moreOpen} transparent animationType="fade" onRequestClose={() => setMoreOpen(false)}>
          <View style={styles.modalBackdrop}>
            <View style={styles.modalCard}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>Match Options</Text>
                <Pressable onPress={() => setMoreOpen(false)}>
                  <Text style={styles.closeText}>Close</Text>
                </Pressable>
              </View>
              <Pressable onPress={onToggleSound} style={styles.optionRow}>
                <Text style={styles.optionText}>Sound Effects</Text>
                <Text style={styles.optionValue}>{soundEnabled ? 'On' : 'Off'}</Text>
              </Pressable>
              <Pressable onPress={onToggleHaptics} style={styles.optionRow}>
                <Text style={styles.optionText}>Haptics</Text>
                <Text style={styles.optionValue}>{hapticsEnabled ? 'On' : 'Off'}</Text>
              </Pressable>
              {voiceConnected ? (
                <Pressable
                  onPress={() => {
                    voice.leave();
                    setMoreOpen(false);
                  }}
                  style={styles.optionRow}
                >
                  <Text style={[styles.optionText, { color: '#F87171' }]}>Disconnect Voice</Text>
                </Pressable>
              ) : null}
              <Pressable
                onPress={() => {
                  setMoreOpen(false);
                  onExit();
                }}
                style={[styles.optionRow, { borderBottomWidth: 0 }]}
              >
                <Text style={[styles.optionText, { color: '#F87171' }]}>Leave Match View</Text>
              </Pressable>
            </View>
          </View>
        </Modal>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#080F1D', paddingHorizontal: 12 },
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  backButton: { paddingVertical: 6, paddingHorizontal: 10, borderRadius: 10, backgroundColor: '#13203B' },
  backButtonText: { color: '#E2E8F0', fontSize: 13, fontWeight: '700' },
  titleBlock: { flex: 1, alignItems: 'center', paddingHorizontal: 8 },
  gameTitle: { color: '#F8FAFC', fontSize: 16, fontWeight: '800' },
  subtitleText: { color: '#94A3B8', fontSize: 11, fontWeight: '600', marginTop: 1 },
  timerPill: { backgroundColor: '#1E293B', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999 },
  timerPillUrgent: { backgroundColor: '#991B1B' },
  timerText: { color: '#F8FAFC', fontSize: 12, fontWeight: '800' },
  badgePill: { backgroundColor: '#172554', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999 },
  badgeText: { color: '#93C5FD', fontSize: 12, fontWeight: '800' },
  toastBanner: {
    alignSelf: 'center',
    backgroundColor: 'rgba(15,23,42,0.92)',
    borderWidth: 1,
    borderColor: '#38BDF8',
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 5,
    marginBottom: 6,
  },
  stickerToast: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'center',
    gap: 8,
    backgroundColor: 'rgba(15,23,42,0.94)',
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 6,
    marginBottom: 6,
  },
  stickerToastImg: { width: 32, height: 32, resizeMode: 'contain' },
  toastBannerText: { color: '#F8FAFC', fontSize: 12, fontWeight: '700' },
  statusStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#101B33',
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: 'rgba(148,163,184,0.2)',
    marginBottom: 8,
  },
  secretSummary: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  secretPlaceholder: {
    width: 40,
    height: 40,
    borderRadius: 10,
    backgroundColor: '#1E293B',
    alignItems: 'center',
    justifyContent: 'center',
  },
  secretPlaceholderText: { color: '#F59E0B', fontSize: 18, fontWeight: '800' },
  secretMeta: { justifyContent: 'center' },
  secretLabel: { color: '#94A3B8', fontSize: 10, fontWeight: '800', letterSpacing: 0.7 },
  secretName: { color: '#F8FAFC', fontSize: 14, fontWeight: '800' },
  opponentBox: { alignItems: 'flex-end' },
  opponentLabel: { color: '#CBD5E1', fontSize: 11, fontWeight: '700' },
  opponentStat: { color: '#38BDF8', fontSize: 12, fontWeight: '800', marginTop: 1 },
  bodyContainer: { flex: 1 },
  boardScroll: { flex: 1 },
  boardGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    paddingBottom: 8,
  },
  characterTile: {
    width: '23.8%',
    backgroundColor: '#111C35',
    borderRadius: 12,
    paddingVertical: 6,
    paddingHorizontal: 4,
    marginBottom: 7,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(148,163,184,0.18)',
    position: 'relative',
  },
  characterTileFlipped: {
    backgroundColor: '#0A1020',
    borderColor: 'rgba(100,116,139,0.15)',
  },
  characterTileSecret: {
    borderColor: '#F59E0B',
    borderWidth: 1.5,
  },
  characterName: { color: '#F1F5F9', fontSize: 11, fontWeight: '700', marginTop: 4 },
  characterNameFlipped: { color: '#64748B', textDecorationLine: 'line-through' },
  eliminatedPill: {
    position: 'absolute',
    top: 4,
    right: 4,
    backgroundColor: 'rgba(239,68,68,0.85)',
    borderRadius: 6,
    paddingHorizontal: 4,
    paddingVertical: 1,
  },
  eliminatedText: { color: '#FFFFFF', fontSize: 8, fontWeight: '900' },
  deductionTray: {
    backgroundColor: '#0F1A30',
    borderRadius: 16,
    padding: 10,
    borderWidth: 1,
    borderColor: 'rgba(148,163,184,0.2)',
    marginTop: 4,
    marginBottom: 8,
  },
  promptBanner: { paddingVertical: 6 },
  promptBannerText: { color: '#E2E8F0', fontSize: 12, fontWeight: '600', textAlign: 'center' },
  answerCard: { backgroundColor: '#1E293B', borderRadius: 12, padding: 10, borderWidth: 1, borderColor: '#F59E0B' },
  answerEyebrow: { color: '#FBBF24', fontSize: 10, fontWeight: '800', letterSpacing: 0.7 },
  answerQuestion: { color: '#F8FAFC', fontSize: 14, fontWeight: '800', marginVertical: 6 },
  answerButtonsRow: { flexDirection: 'row', gap: 10 },
  answerBtn: { flex: 1, paddingVertical: 10, borderRadius: 10, alignItems: 'center' },
  yesBtn: { backgroundColor: '#16A34A' },
  noBtn: { backgroundColor: '#DC2626' },
  answerBtnText: { color: '#FFFFFF', fontSize: 14, fontWeight: '900' },
  askBlock: { gap: 8 },
  quickChipsRow: { gap: 6, paddingRight: 8 },
  quickChip: {
    backgroundColor: '#1E293B',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: 'rgba(56,189,248,0.35)',
  },
  quickChipText: { color: '#BAE6FD', fontSize: 11, fontWeight: '700' },
  askInputRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  askInput: {
    flex: 1,
    backgroundColor: '#091124',
    color: '#F8FAFC',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 13,
    borderWidth: 1,
    borderColor: 'rgba(148,163,184,0.25)',
  },
  askSendBtn: { backgroundColor: '#2563EB', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 9 },
  askSendText: { color: '#FFFFFF', fontSize: 13, fontWeight: '800' },
  guessTriggerBtn: { backgroundColor: '#D97706', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 9 },
  guessTriggerText: { color: '#FFFFFF', fontSize: 13, fontWeight: '800' },
  waitingStrip: { paddingVertical: 6 },
  waitingStripText: { color: '#CBD5E1', fontSize: 12, fontWeight: '600', textAlign: 'center' },
  qaLog: { maxHeight: 74, marginTop: 8, borderTopWidth: 1, borderTopColor: 'rgba(148,163,184,0.16)', paddingTop: 6 },
  qaLogContent: { gap: 4 },
  qaRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  qaAsker: { color: '#94A3B8', fontSize: 11, fontWeight: '700' },
  qaText: { flex: 1, color: '#E2E8F0', fontSize: 11 },
  qaAnswerBadge: { borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 },
  qaYesBadge: { backgroundColor: '#15803D' },
  qaNoBadge: { backgroundColor: '#B91C1C' },
  qaPendingBadge: { backgroundColor: '#475569' },
  qaAnswerText: { color: '#FFFFFF', fontSize: 10, fontWeight: '800' },
  finishedContainer: { flexGrow: 1, justifyContent: 'center', paddingVertical: 16 },
  winnerCard: {
    backgroundColor: '#101B33',
    borderRadius: 20,
    padding: 18,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(245,158,11,0.4)',
  },
  winnerEyebrow: { color: '#FBBF24', fontSize: 11, fontWeight: '800', letterSpacing: 1 },
  winnerTitle: { color: '#F8FAFC', fontSize: 24, fontWeight: '900', marginTop: 4 },
  winnerSub: { color: '#CBD5E1', fontSize: 13, marginTop: 6, textAlign: 'center' },
  revealRow: { flexDirection: 'row', gap: 12, marginVertical: 18, width: '100%' },
  revealCard: {
    flex: 1,
    backgroundColor: '#0A1224',
    borderRadius: 14,
    padding: 12,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(148,163,184,0.2)',
  },
  revealPlayerName: { color: '#94A3B8', fontSize: 11, fontWeight: '700', marginBottom: 8 },
  revealCharName: { color: '#F8FAFC', fontSize: 15, fontWeight: '800', marginTop: 8 },
  revealTag: { color: '#38BDF8', fontSize: 10, fontWeight: '700', marginTop: 2 },
  socialHud: {
    flexDirection: 'row',
    gap: 8,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: 'rgba(148,163,184,0.16)',
  },
  hudButton: {
    flex: 1,
    backgroundColor: '#13203B',
    borderRadius: 12,
    paddingVertical: 10,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(148,163,184,0.2)',
  },
  hudButtonActive: { backgroundColor: '#065F46', borderColor: '#34D399' },
  hudButtonLabel: { color: '#F1F5F9', fontSize: 12, fontWeight: '800' },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(2,6,23,0.75)',
    justifyContent: 'center',
    padding: 16,
  },
  modalCard: {
    backgroundColor: '#0F1A30',
    borderRadius: 18,
    padding: 16,
    borderWidth: 1,
    borderColor: 'rgba(148,163,184,0.25)',
    maxHeight: '84%',
  },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  modalTitle: { color: '#F8FAFC', fontSize: 17, fontWeight: '800' },
  modalSubtitle: { color: '#94A3B8', fontSize: 12, marginTop: 4, marginBottom: 12 },
  closeText: { color: '#38BDF8', fontSize: 13, fontWeight: '700' },
  guessPickerScroll: { maxHeight: 340 },
  guessPickerGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 6 },
  guessPickerTile: {
    width: '23%',
    backgroundColor: '#13203B',
    borderRadius: 10,
    padding: 6,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(148,163,184,0.2)',
  },
  guessPickerTileSelected: { borderColor: '#F59E0B', borderWidth: 2, backgroundColor: '#1E293B' },
  guessPickerName: { color: '#F8FAFC', fontSize: 10, fontWeight: '700', marginTop: 4 },
  modalActionRow: { flexDirection: 'row', gap: 10, marginTop: 14 },
  primaryButton: {
    flex: 1,
    backgroundColor: '#D97706',
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 16,
    alignItems: 'center',
  },
  primaryButtonText: { color: '#FFFFFF', fontSize: 14, fontWeight: '800' },
  secondaryButton: {
    flex: 1,
    backgroundColor: '#1E293B',
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 16,
    alignItems: 'center',
  },
  secondaryButtonText: { color: '#E2E8F0', fontSize: 14, fontWeight: '700' },
  chatList: { maxHeight: 260, marginBottom: 10 },
  emptyChatText: { color: '#64748B', fontSize: 13, textAlign: 'center', paddingVertical: 24 },
  chatBubble: { backgroundColor: '#172544', borderRadius: 10, padding: 8, marginBottom: 6 },
  chatSender: { color: '#38BDF8', fontSize: 11, fontWeight: '800' },
  chatBody: { color: '#F1F5F9', fontSize: 13, marginTop: 2 },
  chatComposer: { flexDirection: 'row', gap: 8 },
  chatInput: {
    flex: 1,
    backgroundColor: '#091124',
    color: '#F8FAFC',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 13,
  },
  chatSendBtn: { backgroundColor: '#2563EB', borderRadius: 10, paddingHorizontal: 14, justifyContent: 'center' },
  chatSendText: { color: '#FFFFFF', fontSize: 13, fontWeight: '800' },
  errorText: { color: '#F87171', fontSize: 12, marginBottom: 8 },
  reactionsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'center' },
  reactionChip: { backgroundColor: '#1E293B', borderRadius: 12, padding: 10 },
  reactionEmoji: { fontSize: 22 },
  stickersGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, justifyContent: 'center', marginTop: 12 },
  stickerCell: { backgroundColor: '#1E293B', borderRadius: 12, padding: 8 },
  stickerImg: { width: 52, height: 52, resizeMode: 'contain' },
  optionRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(148,163,184,0.16)',
  },
  optionText: { color: '#F8FAFC', fontSize: 14, fontWeight: '700' },
  optionValue: { color: '#38BDF8', fontSize: 14, fontWeight: '800' },
});
