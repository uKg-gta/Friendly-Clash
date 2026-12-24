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
import type { ScribblePublicView, ScribbleStroke } from '@friendly-clash/game-core';
import type { LobbyView, RoomSocialChatMessage, RoomSocialStickerId, ServerPayload } from '@friendly-clash/protocol';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ScribbleCanvas } from './ScribbleCanvas';
import { useVoiceChat } from '../rooms/useVoiceChat';
import type { VoiceTokenPayload } from '../../lib/voice-chat-controller';
import { STICKER_BY_ID, STICKER_PACK } from '../rooms/stickers/stickerPack';

const QUICK_REACTIONS = ['🎨', '👏', '😂', '🔥', '😮', '💡', '❤️', '💯', '🙌', '✨'];

type Props = {
  visible: boolean;
  game: ScribblePublicView;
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
  onChooseWord: (wordIndex: number) => boolean | void;
  onCommitStroke: (stroke: ScribbleStroke) => boolean | void;
  onUndoStroke: () => boolean | void;
  onClearCanvas: () => boolean | void;
  onSubmitGuess: (text: string) => boolean | void;
  onAdvanceTurn: () => boolean | void;
  onExit: () => void;
};

export function ScribbleGameScreen({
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
  onChooseWord,
  onCommitStroke,
  onUndoStroke,
  onClearCanvas,
  onSubmitGuess,
  onAdvanceTurn,
  onExit,
}: Props) {
  const insets = useSafeAreaInsets();
  const [chatOpen, setChatOpen] = useState(false);
  const [reactionsOpen, setReactionsOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [chatDraft, setChatDraft] = useState('');
  const [guessDraft, setGuessDraft] = useState('');
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [reactionBanner, setReactionBanner] = useState<string | null>(null);
  const [stickerBanner, setStickerBanner] = useState<{ senderName: string; stickerId: RoomSocialStickerId } | null>(
    null,
  );
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const chatScrollRef = useRef<ScrollView | null>(null);
  const guessScrollRef = useRef<ScrollView | null>(null);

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
    setGuessDraft('');
  }, [game.turnNumber, game.phase]);

  useEffect(() => {
    setTimeout(() => guessScrollRef.current?.scrollToEnd({ animated: true }), 40);
  }, [game.guesses.length]);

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
    for (let i = 0; i < game.players.length; i += 1) {
      const player = game.players[i]!;
      const lobbyPlayer = lobby?.players.find((p) => p.userId === player.id);
      map.set(player.id, lobbyPlayer?.displayName ?? lobbyPlayer?.username ?? `Player ${i + 1}`);
    }
    return map;
  }, [game.players, lobby?.players]);

  const drawerName = playerNames.get(game.currentPlayerId) ?? 'Drawer';
  const myPlayer = useMemo(
    () => game.players.find((p) => p.id === currentUserId) ?? null,
    [currentUserId, game.players],
  );
  const isHost = !spectator && Boolean(lobby?.hostUserId && lobby.hostUserId === currentUserId);
  const canDraw = !spectator && game.isViewerDrawer && game.phase === 'drawing';
  const canGuess = !spectator && !game.isViewerDrawer && game.phase === 'drawing' && !myPlayer?.hasGuessed;
  const canAdvanceEarly = !spectator && game.phase === 'round_summary' && (game.isViewerDrawer || isHost);

  const secondsLeft = useMemo(() => {
    if (!turnTimer?.enabled || !turnTimer.expiresAt) return null;
    return Math.max(0, Math.ceil((turnTimer.expiresAt - nowMs) / 1000));
  }, [turnTimer?.enabled, turnTimer?.expiresAt, nowMs]);

  const handleSendChat = () => {
    const trimmed = chatDraft.trim();
    if (!trimmed) return;
    if (onSendChat(trimmed)) {
      setChatDraft('');
      setTimeout(() => chatScrollRef.current?.scrollToEnd({ animated: true }), 60);
    }
  };

  const handleSubmitGuess = () => {
    const trimmed = guessDraft.trim();
    if (!trimmed || !canGuess) return;
    const sent = onSubmitGuess(trimmed);
    if (sent !== false) {
      setGuessDraft('');
    }
  };

  const confirmLeave = () => {
    Alert.alert('Leave Scribble room?', 'You will exit this match and return to the Games tab.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Leave',
        style: 'destructive',
        onPress: () => {
          setMoreOpen(false);
          onExit();
        },
      },
    ]);
  };

  const activeSticker = stickerBanner ? STICKER_BY_ID[stickerBanner.stickerId] : null;
  const wordLengthBadge = game.wordLengthHint.length > 0 ? `(${game.wordLengthHint.join('-')})` : '';

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="fullScreen" onRequestClose={confirmLeave}>
      <StatusBar barStyle="light-content" backgroundColor="#07101F" />
      <View style={[styles.container, { paddingTop: Math.max(insets.top, 12) }]}>
        {/* Top Header */}
        <View style={styles.header}>
          <View style={styles.headerLeft}>
            <Text style={styles.roundPill}>
              ROUND {game.roundNumber}/{game.totalRounds}
            </Text>
            <Text style={styles.rulesetBadge}>{game.ruleset === 'indian_mix' ? 'INDIAN MIX' : 'CLASSIC'}</Text>
          </View>
          <View style={styles.headerRight}>
            {secondsLeft !== null && game.phase !== 'finished' ? (
              <View style={[styles.timerPill, secondsLeft <= 10 && styles.timerPillUrgent]}>
                <Text style={[styles.timerText, secondsLeft <= 10 && styles.timerTextUrgent]}>⏱ {secondsLeft}s</Text>
              </View>
            ) : null}
          </View>
        </View>

        {/* Word / Prompt Strip */}
        {game.phase !== 'finished' ? (
          <View style={styles.wordStrip}>
            {game.phase === 'choosing_word' ? (
              <Text style={styles.wordPromptText}>
                {game.isViewerDrawer ? 'Pick a word to draw!' : `${drawerName} is choosing a word…`}
              </Text>
            ) : game.phase === 'drawing' ? (
              <View style={styles.wordDisplayRow}>
                <Text style={styles.wordRoleTag}>{game.isViewerDrawer ? 'DRAW:' : 'GUESS:'}</Text>
                <Text style={styles.wordMainText} numberOfLines={1} adjustsFontSizeToFit>
                  {game.isViewerDrawer ? (game.secretWord ?? '') : (game.maskedWord ?? '')}
                </Text>
                {!game.isViewerDrawer && wordLengthBadge ? (
                  <Text style={styles.wordLengthText}>{wordLengthBadge}</Text>
                ) : null}
              </View>
            ) : (
              <View style={styles.wordDisplayRow}>
                <Text style={styles.wordRoleTag}>WORD:</Text>
                <Text style={styles.wordMainText}>{game.secretWord ?? ''}</Text>
              </View>
            )}
          </View>
        ) : null}

        {/* Compact Scoreboard Strip */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.scoreboardScroll}
          contentContainerStyle={styles.scoreboardContent}
        >
          {game.players.map((player) => {
            const name = playerNames.get(player.id) ?? 'Player';
            const isMe = player.id === currentUserId;
            return (
              <View
                key={player.id}
                style={[
                  styles.scorePill,
                  player.isDrawer && styles.scorePillDrawer,
                  player.hasGuessed && styles.scorePillGuessed,
                  isMe && styles.scorePillMe,
                ]}
              >
                <Text style={styles.scoreName} numberOfLines={1}>
                  {player.isDrawer ? '✏️ ' : player.hasGuessed ? '✓ ' : ''}
                  {name}
                </Text>
                <Text style={styles.scorePts}>{player.score}</Text>
              </View>
            );
          })}
        </ScrollView>

        {/* Floating Social Feedback */}
        {reactionBanner ? (
          <View pointerEvents="none" style={styles.floatingBanner}>
            <Text style={styles.floatingBannerText}>{reactionBanner}</Text>
          </View>
        ) : null}
        {stickerBanner && activeSticker ? (
          <View pointerEvents="none" style={styles.floatingSticker}>
            <Image source={{ uri: activeSticker.uri }} style={styles.floatingStickerImg} resizeMode="contain" />
            <Text style={styles.floatingBannerText}>{stickerBanner.senderName}</Text>
          </View>
        ) : null}
        {socialError ? (
          <View style={styles.errorBanner}>
            <Text style={styles.errorBannerText}>{socialError}</Text>
          </View>
        ) : null}

        {/* Main Content */}
        <ScrollView
          style={styles.mainScroll}
          contentContainerStyle={[styles.mainContent, { paddingBottom: Math.max(16, keyboardHeight) }]}
          keyboardShouldPersistTaps="handled"
        >
          {game.phase === 'finished' ? (
            <View style={styles.podiumCard}>
              <Text style={styles.podiumEyebrow}>SCRIBBLE COMPLETE</Text>
              <Text style={styles.podiumTitle}>🏆 {playerNames.get(game.winnerId ?? '') ?? 'Winner'} Wins!</Text>
              <View style={styles.standingsList}>
                {game.standings.map((entry) => (
                  <View
                    key={entry.playerId}
                    style={[styles.standingRow, entry.placement === 1 && styles.standingRowWinner]}
                  >
                    <Text style={styles.standingRank}>#{entry.placement}</Text>
                    <View style={styles.standingCopy}>
                      <Text style={styles.standingName}>{playerNames.get(entry.playerId) ?? 'Player'}</Text>
                      <Text style={styles.standingMeta}>{entry.correctGuesses} guessed</Text>
                    </View>
                    <Text style={styles.standingScore}>{entry.score} pts</Text>
                  </View>
                ))}
              </View>
              <Pressable accessibilityRole="button" onPress={onExit} style={styles.primaryBtn}>
                <Text style={styles.primaryBtnText}>Back to Games</Text>
              </Pressable>
            </View>
          ) : (
            <>
              {game.phase === 'choosing_word' ? (
                <View style={styles.choiceCard}>
                  {game.isViewerDrawer ? (
                    <>
                      <Text style={styles.choiceEyebrow}>YOUR TURN TO DRAW</Text>
                      <Text style={styles.choiceHeading}>Choose a secret word</Text>
                      <View style={styles.choiceList}>
                        {game.wordChoices.map((word, index) => (
                          <Pressable
                            key={word}
                            accessibilityRole="button"
                            onPress={() => onChooseWord(index)}
                            style={styles.wordChoiceBtn}
                          >
                            <Text style={styles.wordChoiceText}>{word}</Text>
                          </Pressable>
                        ))}
                      </View>
                    </>
                  ) : (
                    <>
                      <Text style={styles.choiceEyebrow}>GET READY TO GUESS</Text>
                      <Text style={styles.choiceHeading}>{drawerName} is picking a word…</Text>
                      <Text style={styles.choiceSub}>Watch the canvas closely — faster guesses earn more points!</Text>
                    </>
                  )}
                </View>
              ) : (
                <ScribbleCanvas
                  strokes={game.strokes}
                  canDraw={canDraw}
                  onCommitStroke={onCommitStroke}
                  onUndo={onUndoStroke}
                  onClear={onClearCanvas}
                />
              )}

              {game.phase === 'round_summary' ? (
                <View style={styles.summaryCard}>
                  <Text style={styles.summaryEyebrow}>
                    {game.turnEndReason === 'all_guessed' ? 'EVERYONE GUESSED IT!' : 'TIME’S UP!'}
                  </Text>
                  <Text style={styles.summaryWord}>The word was “{game.secretWord}”</Text>
                  <View style={styles.summaryPointsList}>
                    {game.players
                      .filter((p) => p.roundPoints > 0)
                      .map((p) => (
                        <Text key={p.id} style={styles.summaryPointLine}>
                          • {playerNames.get(p.id) ?? 'Player'}: +{p.roundPoints} pts
                        </Text>
                      ))}
                  </View>
                  {canAdvanceEarly ? (
                    <Pressable accessibilityRole="button" onPress={onAdvanceTurn} style={styles.primaryBtn}>
                      <Text style={styles.primaryBtnText}>Next Turn →</Text>
                    </Pressable>
                  ) : (
                    <Text style={styles.summaryWait}>Next turn starting shortly…</Text>
                  )}
                </View>
              ) : null}

              {/* Dedicated Guess Tray (separate from Room Chat) */}
              {game.phase === 'drawing' || game.phase === 'round_summary' ? (
                <View style={styles.guessTray}>
                  <View style={styles.guessTrayHeader}>
                    <Text style={styles.guessTrayTitle}>Guesses</Text>
                    {myPlayer?.hasGuessed ? (
                      <Text style={styles.guessedPill}>✓ Guessed!</Text>
                    ) : game.isViewerDrawer ? (
                      <Text style={styles.drawerPill}>Drawing</Text>
                    ) : spectator ? (
                      <Text style={styles.spectatorPill}>Spectating</Text>
                    ) : null}
                  </View>

                  <ScrollView
                    ref={guessScrollRef}
                    style={styles.guessList}
                    contentContainerStyle={styles.guessListContent}
                    nestedScrollEnabled
                  >
                    {game.guesses.length === 0 ? (
                      <Text style={styles.emptyGuessText}>
                        {game.isViewerDrawer
                          ? 'Guesses from other players will appear here.'
                          : 'Type your guess below!'}
                      </Text>
                    ) : (
                      game.guesses.map((entry) => {
                        const name = playerNames.get(entry.playerId) ?? 'Player';
                        if (entry.status === 'correct') {
                          return (
                            <View key={entry.id} style={styles.guessRowCorrect}>
                              <Text style={styles.guessTextCorrect}>
                                ✓ {name} guessed the word!
                                {entry.pointsAwarded ? ` (+${entry.pointsAwarded})` : ''}
                              </Text>
                            </View>
                          );
                        }
                        if (entry.status === 'close') {
                          const isOwn = entry.playerId === currentUserId;
                          return (
                            <View key={entry.id} style={styles.guessRowClose}>
                              <Text style={styles.guessTextClose}>
                                {isOwn ? `🔥 You guessed “${entry.text}” — So close!` : `🔥 ${name} is super close!`}
                              </Text>
                            </View>
                          );
                        }
                        return (
                          <View key={entry.id} style={styles.guessRowWrong}>
                            <Text style={styles.guessSender}>{name}: </Text>
                            <Text style={styles.guessTextWrong}>{entry.text}</Text>
                          </View>
                        );
                      })
                    )}
                  </ScrollView>

                  {canGuess ? (
                    <View style={styles.guessComposer}>
                      <TextInput
                        value={guessDraft}
                        onChangeText={setGuessDraft}
                        placeholder="Type your guess…"
                        placeholderTextColor="#7C89A6"
                        style={styles.guessInput}
                        autoCapitalize="none"
                        autoCorrect={false}
                        maxLength={64}
                        returnKeyType="send"
                        onSubmitEditing={handleSubmitGuess}
                      />
                      <Pressable accessibilityRole="button" onPress={handleSubmitGuess} style={styles.guessSendBtn}>
                        <Text style={styles.guessSendText}>Guess</Text>
                      </Pressable>
                    </View>
                  ) : null}
                </View>
              ) : null}
            </>
          )}
        </ScrollView>

        {/* Unchanged Shared 4-Button Fixed Bottom Social HUD */}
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
                  <Text style={styles.emptySheetText}>
                    No messages yet. Use the Guess tray below the canvas to guess!
                  </Text>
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
                    placeholder="Type a chat message..."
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
                <Text style={styles.sheetTitle}>Reactions &amp; Stickers</Text>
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
                <Text style={styles.sheetTitle}>Match Settings</Text>
                <Pressable onPress={() => setMoreOpen(false)}>
                  <Text style={styles.sheetClose}>Close</Text>
                </Pressable>
              </View>
              <View style={styles.toggleRow}>
                <Pressable onPress={onToggleSound} style={styles.toggleChip}>
                  <Text style={styles.toggleChipText}>Sound: {soundEnabled ? 'On' : 'Off'}</Text>
                </Pressable>
                <Pressable onPress={onToggleHaptics} style={styles.toggleChip}>
                  <Text style={styles.toggleChipText}>Haptics: {hapticsEnabled ? 'On' : 'Off'}</Text>
                </Pressable>
              </View>
              <Pressable onPress={confirmLeave} style={styles.dangerBtn}>
                <Text style={styles.dangerBtnText}>Leave Room</Text>
              </Pressable>
            </View>
          </View>
        </Modal>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#07101F',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingBottom: 6,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  roundPill: {
    color: '#E5B84B',
    fontSize: 11,
    letterSpacing: 1.4,
    fontFamily: 'Manrope_800ExtraBold',
  },
  rulesetBadge: {
    color: '#94A3B8',
    fontSize: 10,
    letterSpacing: 1.1,
    fontFamily: 'Manrope_700Bold',
    backgroundColor: '#11203B',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  timerPill: {
    backgroundColor: '#13223F',
    borderWidth: 1,
    borderColor: '#25395E',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  timerPillUrgent: {
    backgroundColor: 'rgba(220, 38, 38, 0.22)',
    borderColor: '#F87171',
  },
  timerText: {
    color: '#F8FAFC',
    fontSize: 12,
    fontFamily: 'Manrope_800ExtraBold',
  },
  timerTextUrgent: {
    color: '#FCA5A5',
  },
  wordStrip: {
    marginHorizontal: 14,
    marginBottom: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 14,
    backgroundColor: '#0E1A2F',
    borderWidth: 1,
    borderColor: '#243554',
    alignItems: 'center',
  },
  wordPromptText: {
    color: '#E2E8F0',
    fontSize: 14,
    fontFamily: 'Manrope_700Bold',
  },
  wordDisplayRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    maxWidth: '100%',
  },
  wordRoleTag: {
    color: '#E5B84B',
    fontSize: 11,
    letterSpacing: 1.2,
    fontFamily: 'Manrope_800ExtraBold',
  },
  wordMainText: {
    color: '#FFFFFF',
    fontSize: 18,
    letterSpacing: 2,
    fontFamily: 'Manrope_800ExtraBold',
    flexShrink: 1,
  },
  wordLengthText: {
    color: '#94A3B8',
    fontSize: 12,
    fontFamily: 'Manrope_700Bold',
  },
  scoreboardScroll: {
    maxHeight: 42,
    marginBottom: 8,
  },
  scoreboardContent: {
    paddingHorizontal: 14,
    gap: 8,
    alignItems: 'center',
  },
  scorePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 12,
    backgroundColor: '#0E1A2F',
    borderWidth: 1,
    borderColor: '#1E2D4A',
  },
  scorePillDrawer: {
    borderColor: '#E5B84B',
    backgroundColor: '#18243E',
  },
  scorePillGuessed: {
    borderColor: '#22C55E',
    backgroundColor: 'rgba(34, 197, 94, 0.14)',
  },
  scorePillMe: {
    borderWidth: 1.5,
  },
  scoreName: {
    color: '#E2E8F0',
    fontSize: 12,
    maxWidth: 96,
    fontFamily: 'Manrope_700Bold',
  },
  scorePts: {
    color: '#E5B84B',
    fontSize: 12,
    fontFamily: 'Manrope_800ExtraBold',
  },
  floatingBanner: {
    alignSelf: 'center',
    backgroundColor: 'rgba(229, 184, 75, 0.2)',
    borderColor: '#E5B84B',
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 16,
    marginBottom: 6,
  },
  floatingSticker: {
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#11203B',
    borderColor: '#E5B84B',
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    marginBottom: 6,
  },
  floatingStickerImg: {
    width: 32,
    height: 32,
  },
  floatingBannerText: {
    color: '#FEF3C7',
    fontSize: 12,
    fontFamily: 'Manrope_700Bold',
  },
  errorBanner: {
    marginHorizontal: 14,
    marginBottom: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: 'rgba(220, 38, 38, 0.2)',
    borderWidth: 1,
    borderColor: '#F87171',
  },
  errorBannerText: {
    color: '#FECACA',
    fontSize: 12,
    fontFamily: 'Manrope_600SemiBold',
  },
  mainScroll: {
    flex: 1,
  },
  mainContent: {
    paddingHorizontal: 14,
    gap: 10,
  },
  choiceCard: {
    backgroundColor: '#0E1A2F',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#243554',
    padding: 18,
    gap: 12,
    alignItems: 'center',
  },
  choiceEyebrow: {
    color: '#E5B84B',
    fontSize: 11,
    letterSpacing: 1.5,
    fontFamily: 'Manrope_800ExtraBold',
  },
  choiceHeading: {
    color: '#FFFFFF',
    fontSize: 20,
    fontFamily: 'Manrope_800ExtraBold',
    textAlign: 'center',
  },
  choiceSub: {
    color: '#94A3B8',
    fontSize: 13,
    textAlign: 'center',
    fontFamily: 'Manrope_400Regular',
  },
  choiceList: {
    width: '100%',
    gap: 10,
  },
  wordChoiceBtn: {
    width: '100%',
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 14,
    backgroundColor: '#162542',
    borderWidth: 1.5,
    borderColor: '#E5B84B',
    alignItems: 'center',
  },
  wordChoiceText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontFamily: 'Manrope_800ExtraBold',
  },
  summaryCard: {
    backgroundColor: '#10203B',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E5B84B',
    padding: 14,
    gap: 8,
    alignItems: 'center',
  },
  summaryEyebrow: {
    color: '#E5B84B',
    fontSize: 11,
    letterSpacing: 1.4,
    fontFamily: 'Manrope_800ExtraBold',
  },
  summaryWord: {
    color: '#FFFFFF',
    fontSize: 18,
    fontFamily: 'Manrope_800ExtraBold',
  },
  summaryPointsList: {
    alignSelf: 'stretch',
    gap: 3,
  },
  summaryPointLine: {
    color: '#CBD5E1',
    fontSize: 13,
    fontFamily: 'Manrope_600SemiBold',
  },
  summaryWait: {
    color: '#94A3B8',
    fontSize: 12,
    fontFamily: 'Manrope_600SemiBold',
  },
  guessTray: {
    backgroundColor: '#0E1A2F',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#1E2D4A',
    padding: 10,
    gap: 8,
  },
  guessTrayHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  guessTrayTitle: {
    color: '#E5B84B',
    fontSize: 11,
    letterSpacing: 1.3,
    textTransform: 'uppercase',
    fontFamily: 'Manrope_800ExtraBold',
  },
  guessedPill: {
    color: '#86EFAC',
    fontSize: 11,
    fontFamily: 'Manrope_800ExtraBold',
  },
  drawerPill: {
    color: '#FDE68A',
    fontSize: 11,
    fontFamily: 'Manrope_800ExtraBold',
  },
  spectatorPill: {
    color: '#94A3B8',
    fontSize: 11,
    fontFamily: 'Manrope_700Bold',
  },
  guessList: {
    maxHeight: 118,
  },
  guessListContent: {
    gap: 5,
  },
  emptyGuessText: {
    color: '#7C89A6',
    fontSize: 12,
    fontFamily: 'Manrope_400Regular',
  },
  guessRowCorrect: {
    backgroundColor: 'rgba(34, 197, 94, 0.16)',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 5,
  },
  guessTextCorrect: {
    color: '#86EFAC',
    fontSize: 12,
    fontFamily: 'Manrope_700Bold',
  },
  guessRowClose: {
    backgroundColor: 'rgba(245, 158, 11, 0.16)',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 5,
  },
  guessTextClose: {
    color: '#FDE68A',
    fontSize: 12,
    fontFamily: 'Manrope_700Bold',
  },
  guessRowWrong: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: 4,
    paddingVertical: 2,
  },
  guessSender: {
    color: '#94A3B8',
    fontSize: 12,
    fontFamily: 'Manrope_700Bold',
  },
  guessTextWrong: {
    color: '#E2E8F0',
    fontSize: 12,
    fontFamily: 'Manrope_400Regular',
  },
  guessComposer: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
  },
  guessInput: {
    flex: 1,
    minHeight: 42,
    borderRadius: 12,
    backgroundColor: '#07101F',
    borderWidth: 1,
    borderColor: '#243554',
    color: '#FFFFFF',
    paddingHorizontal: 12,
    fontSize: 14,
    fontFamily: 'Manrope_600SemiBold',
  },
  guessSendBtn: {
    minHeight: 42,
    paddingHorizontal: 16,
    borderRadius: 12,
    backgroundColor: '#E5B84B',
    alignItems: 'center',
    justifyContent: 'center',
  },
  guessSendText: {
    color: '#07101F',
    fontSize: 13,
    fontFamily: 'Manrope_800ExtraBold',
  },
  podiumCard: {
    backgroundColor: '#0E1A2F',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#E5B84B',
    padding: 20,
    gap: 14,
  },
  podiumEyebrow: {
    color: '#E5B84B',
    fontSize: 11,
    letterSpacing: 1.6,
    fontFamily: 'Manrope_800ExtraBold',
    textAlign: 'center',
  },
  podiumTitle: {
    color: '#FFFFFF',
    fontSize: 22,
    fontFamily: 'Manrope_800ExtraBold',
    textAlign: 'center',
  },
  standingsList: {
    gap: 8,
  },
  standingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: 12,
    backgroundColor: '#13223F',
  },
  standingRowWinner: {
    borderWidth: 1,
    borderColor: '#E5B84B',
    backgroundColor: '#1A2B4C',
  },
  standingRank: {
    color: '#E5B84B',
    fontSize: 15,
    fontFamily: 'Manrope_800ExtraBold',
    width: 30,
  },
  standingCopy: {
    flex: 1,
  },
  standingName: {
    color: '#FFFFFF',
    fontSize: 14,
    fontFamily: 'Manrope_700Bold',
  },
  standingMeta: {
    color: '#94A3B8',
    fontSize: 12,
    fontFamily: 'Manrope_400Regular',
  },
  standingScore: {
    color: '#E5B84B',
    fontSize: 15,
    fontFamily: 'Manrope_800ExtraBold',
  },
  primaryBtn: {
    width: '100%',
    minHeight: 46,
    borderRadius: 14,
    backgroundColor: '#E5B84B',
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnText: {
    color: '#07101F',
    fontSize: 14,
    fontFamily: 'Manrope_800ExtraBold',
  },
  bottomHud: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingTop: 10,
    paddingHorizontal: 10,
    backgroundColor: '#0A1427',
    borderTopWidth: 1,
    borderTopColor: '#1E2D4A',
  },
  hudButton: {
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 68,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 12,
    position: 'relative',
  },
  hudButtonActive: {
    backgroundColor: 'rgba(229, 184, 75, 0.16)',
  },
  hudGlyph: {
    fontSize: 18,
  },
  hudLabel: {
    color: '#CBD5E1',
    fontSize: 11,
    marginTop: 2,
    fontFamily: 'Manrope_700Bold',
  },
  unreadDot: {
    position: 'absolute',
    top: 2,
    right: 8,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: '#EF4444',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  unreadText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontFamily: 'Manrope_800ExtraBold',
  },
  sheetBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(2, 6, 23, 0.72)',
    justifyContent: 'flex-end',
  },
  sheetCard: {
    backgroundColor: '#0E1A2F',
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    borderWidth: 1,
    borderColor: '#243554',
    padding: 16,
    gap: 12,
    maxHeight: '72%',
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sheetTitle: {
    color: '#FFFFFF',
    fontSize: 16,
    fontFamily: 'Manrope_800ExtraBold',
  },
  sheetClose: {
    color: '#E5B84B',
    fontSize: 14,
    fontFamily: 'Manrope_700Bold',
  },
  chatList: {
    maxHeight: 240,
  },
  chatListContent: {
    gap: 8,
  },
  emptySheetText: {
    color: '#94A3B8',
    fontSize: 13,
    fontFamily: 'Manrope_400Regular',
  },
  chatBubble: {
    backgroundColor: '#13223F',
    borderRadius: 12,
    padding: 10,
    gap: 2,
  },
  chatSender: {
    color: '#E5B84B',
    fontSize: 11,
    fontFamily: 'Manrope_700Bold',
  },
  chatText: {
    color: '#F8FAFC',
    fontSize: 13,
    fontFamily: 'Manrope_400Regular',
  },
  chatComposer: {
    flexDirection: 'row',
    gap: 8,
  },
  chatInput: {
    flex: 1,
    minHeight: 42,
    borderRadius: 12,
    backgroundColor: '#07101F',
    borderWidth: 1,
    borderColor: '#243554',
    color: '#FFFFFF',
    paddingHorizontal: 12,
    fontSize: 14,
  },
  chatSendBtn: {
    minHeight: 42,
    paddingHorizontal: 16,
    borderRadius: 12,
    backgroundColor: '#E5B84B',
    alignItems: 'center',
    justifyContent: 'center',
  },
  chatSendText: {
    color: '#07101F',
    fontSize: 13,
    fontFamily: 'Manrope_800ExtraBold',
  },
  emojiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  emojiTile: {
    width: 48,
    height: 44,
    borderRadius: 12,
    backgroundColor: '#13223F',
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
  stickerTile: {
    width: 72,
    padding: 6,
    borderRadius: 12,
    backgroundColor: '#13223F',
    alignItems: 'center',
    gap: 4,
  },
  stickerImg: {
    width: 42,
    height: 42,
  },
  stickerLabel: {
    color: '#CBD5E1',
    fontSize: 10,
    fontFamily: 'Manrope_600SemiBold',
  },
  toggleRow: {
    flexDirection: 'row',
    gap: 8,
    flexWrap: 'wrap',
  },
  toggleChip: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: '#13223F',
    borderWidth: 1,
    borderColor: '#243554',
  },
  toggleChipText: {
    color: '#F8FAFC',
    fontSize: 13,
    fontFamily: 'Manrope_700Bold',
  },
  dangerBtn: {
    minHeight: 44,
    borderRadius: 12,
    backgroundColor: 'rgba(220, 38, 38, 0.18)',
    borderWidth: 1,
    borderColor: '#F87171',
    alignItems: 'center',
    justifyContent: 'center',
  },
  dangerBtnText: {
    color: '#FCA5A5',
    fontSize: 14,
    fontFamily: 'Manrope_800ExtraBold',
  },
});
