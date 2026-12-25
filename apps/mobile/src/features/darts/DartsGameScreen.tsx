import { useEffect, useMemo, useRef, useState } from 'react';
import { Image, Modal, Pressable, ScrollView, StatusBar, StyleSheet, Text, TextInput, View } from 'react-native';
import type { DartsPublicView, DartsRuleset } from '@friendly-clash/game-core';
import type { LobbyView, RoomSocialChatMessage, RoomSocialStickerId, ServerPayload } from '@friendly-clash/protocol';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { DartboardCanvas } from './DartboardCanvas';
import { useVoiceChat } from '../rooms/useVoiceChat';
import type { VoiceTokenPayload } from '../../lib/voice-chat-controller';
import { STICKER_BY_ID, STICKER_PACK } from '../rooms/stickers/stickerPack';

const QUICK_REACTIONS = ['🎯', '🔥', '👏', '😮', '😂', '💥', '💯', '❤️', '🙌', '✨'];

function formatRulesetLabel(ruleset: DartsRuleset): string {
  if (ruleset === 'high_score') return 'High Score';
  return ruleset;
}

type Props = {
  visible: boolean;
  game: DartsPublicView;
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
  onThrowDart: (aimX: number, aimY: number, accuracy: number) => boolean | void;
  onExit: () => void;
};

export function DartsGameScreen({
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
  onThrowDart,
  onExit,
}: Props) {
  const insets = useSafeAreaInsets();
  const [chatOpen, setChatOpen] = useState(false);
  const [reactionsOpen, setReactionsOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [chatDraft, setChatDraft] = useState('');
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [reactionBanner, setReactionBanner] = useState<string | null>(null);
  const [stickerBanner, setStickerBanner] = useState<{ senderName: string; stickerId: RoomSocialStickerId } | null>(
    null,
  );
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

  const isMyTurn = !spectator && game.phase === 'playing' && game.currentPlayerId === currentUserId;
  const remainingSeconds =
    turnTimer?.enabled && turnTimer.expiresAt ? Math.max(0, Math.ceil((turnTimer.expiresAt - nowMs) / 1000)) : null;

  const activeName = playerNameById.get(game.currentPlayerId) ?? 'Player';
  const winnerName = game.winnerId ? (playerNameById.get(game.winnerId) ?? 'Winner') : null;
  const activeStickerEntry = stickerBanner ? STICKER_BY_ID[stickerBanner.stickerId] : null;

  const handleChatSend = () => {
    const trimmed = chatDraft.trim();
    if (!trimmed) return;
    if (onSendChat(trimmed)) {
      setChatDraft('');
    }
  };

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
            <Text style={styles.gameTitle}>Darts · {formatRulesetLabel(game.ruleset)}</Text>
            <Text style={styles.subtitleText}>
              {game.phase === 'finished'
                ? game.isTie
                  ? 'Match Drawn'
                  : `${winnerName ?? 'Winner'} won`
                : game.maxRounds
                  ? `Round ${game.round}/${game.maxRounds} · ${activeName}'s turn`
                  : `Round ${game.round} · ${activeName}'s turn`}
            </Text>
          </View>
          {remainingSeconds !== null && game.phase === 'playing' ? (
            <View style={[styles.timerPill, remainingSeconds <= 10 && styles.timerPillUrgent]}>
              <Text style={styles.timerText}>{remainingSeconds}s</Text>
            </View>
          ) : (
            <View style={styles.badgePill}>
              <Text style={styles.badgeText}>{game.dartsLeftInTurn}🎯</Text>
            </View>
          )}
        </View>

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

        {/* Dual Scoreboard */}
        <View style={styles.scoreboardRow}>
          {game.players.map((player) => {
            const active = game.phase === 'playing' && game.currentPlayerId === player.id;
            const isWinner = game.phase === 'finished' && game.winnerId === player.id;
            return (
              <View
                key={player.id}
                style={[styles.scoreCard, active && styles.scoreCardActive, isWinner && styles.scoreCardWinner]}
              >
                <Text numberOfLines={1} style={styles.playerName}>
                  {playerNameById.get(player.id) ?? 'Player'}
                  {player.id === currentUserId ? ' (You)' : ''}
                </Text>
                <Text style={styles.playerScore}>{player.score}</Text>
                <Text style={styles.playerMeta}>
                  {player.dartsThrown} darts · Best {player.highestTurn}
                </Text>
              </View>
            );
          })}
        </View>

        {game.phase === 'finished' ? (
          <ScrollView contentContainerStyle={styles.finishedContainer}>
            <View style={styles.winnerCard}>
              <Text style={styles.winnerEyebrow}>
                {game.isTie ? 'HIGH SCORE DRAW' : `${formatRulesetLabel(game.ruleset).toUpperCase()} COMPLETE`}
              </Text>
              <Text style={styles.winnerTitle}>{game.isTie ? 'It’s a Tie!' : `${winnerName ?? 'Winner'} Wins!`}</Text>
              {game.lastThrow ? (
                <Text style={styles.winnerSub}>
                  Final dart: {game.lastThrow.label} ({game.lastThrow.points} pts)
                </Text>
              ) : null}
              <Pressable onPress={onExit} style={styles.primaryButton}>
                <Text style={styles.primaryButtonText}>Back to Room</Text>
              </Pressable>
            </View>
          </ScrollView>
        ) : (
          <ScrollView contentContainerStyle={styles.playArea}>
            {/* Current visit chips */}
            <View style={styles.visitRow}>
              {[0, 1, 2].map((slot) => {
                const dart = game.currentTurnThrows[slot] ?? null;
                return (
                  <View key={slot} style={[styles.visitChip, dart?.busted && styles.visitChipBust]}>
                    <Text style={styles.visitChipTitle}>Dart {slot + 1}</Text>
                    <Text style={styles.visitChipValue}>
                      {dart ? (dart.busted ? 'BUST' : `${dart.label} · ${dart.points}`) : '—'}
                    </Text>
                  </View>
                );
              })}
            </View>

            {/* Last throw callout */}
            {game.lastThrow ? (
              <View style={[styles.calloutPill, game.lastThrow.busted && styles.calloutPillBust]}>
                <Text style={styles.calloutText}>
                  {playerNameById.get(game.lastThrow.playerId) ?? 'Player'}:{' '}
                  {game.lastThrow.busted
                    ? 'BUST! Score restored'
                    : `${game.lastThrow.label} (+${game.lastThrow.points})`}
                </Text>
              </View>
            ) : null}

            {/* Interactive Skia Dartboard */}
            <DartboardCanvas
              canThrow={isMyTurn}
              dartsLeftInTurn={game.dartsLeftInTurn}
              currentTurnThrows={game.currentTurnThrows}
              lastThrow={game.lastThrow}
              onThrowDart={(aimX, aimY, accuracy) => {
                onThrowDart(aimX, aimY, accuracy);
              }}
            />
          </ScrollView>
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
  scoreboardRow: { flexDirection: 'row', gap: 10, marginBottom: 8 },
  scoreCard: {
    flex: 1,
    backgroundColor: '#101B33',
    borderRadius: 14,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: 'rgba(148,163,184,0.2)',
    alignItems: 'center',
  },
  scoreCardActive: { borderColor: '#F59E0B', backgroundColor: '#162444' },
  scoreCardWinner: { borderColor: '#22C55E', backgroundColor: '#0C2D22' },
  playerName: { color: '#CBD5E1', fontSize: 12, fontWeight: '700' },
  playerScore: { color: '#F8FAFC', fontSize: 28, fontWeight: '900', marginVertical: 2 },
  playerMeta: { color: '#94A3B8', fontSize: 10, fontWeight: '600' },
  playArea: { alignItems: 'center', paddingBottom: 12 },
  visitRow: { flexDirection: 'row', gap: 8, width: '100%', marginBottom: 8 },
  visitChip: {
    flex: 1,
    backgroundColor: '#111C35',
    borderRadius: 10,
    paddingVertical: 6,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(148,163,184,0.2)',
  },
  visitChipBust: { borderColor: '#EF4444', backgroundColor: '#3B1117' },
  visitChipTitle: { color: '#94A3B8', fontSize: 10, fontWeight: '700' },
  visitChipValue: { color: '#F8FAFC', fontSize: 12, fontWeight: '800', marginTop: 2 },
  calloutPill: {
    backgroundColor: '#172554',
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 5,
    marginBottom: 8,
  },
  calloutPillBust: { backgroundColor: '#7F1D1D' },
  calloutText: { color: '#E0F2FE', fontSize: 12, fontWeight: '800' },
  finishedContainer: { flexGrow: 1, justifyContent: 'center', paddingVertical: 16 },
  winnerCard: {
    backgroundColor: '#101B33',
    borderRadius: 20,
    padding: 20,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(245,158,11,0.4)',
  },
  winnerEyebrow: { color: '#FBBF24', fontSize: 11, fontWeight: '800', letterSpacing: 1 },
  winnerTitle: { color: '#F8FAFC', fontSize: 24, fontWeight: '900', marginTop: 4 },
  winnerSub: { color: '#CBD5E1', fontSize: 13, marginTop: 6, marginBottom: 16 },
  primaryButton: {
    backgroundColor: '#D97706',
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 24,
    alignItems: 'center',
  },
  primaryButtonText: { color: '#FFFFFF', fontSize: 14, fontWeight: '800' },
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
  closeText: { color: '#38BDF8', fontSize: 13, fontWeight: '700' },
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
