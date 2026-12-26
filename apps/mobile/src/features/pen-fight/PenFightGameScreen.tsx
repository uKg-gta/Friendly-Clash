import { useEffect, useMemo, useRef, useState } from 'react';
import { Image, Modal, Pressable, ScrollView, StatusBar, StyleSheet, Text, TextInput, View } from 'react-native';
import {
  PEN_FIGHT_SKINS,
  type PenFightPublicView,
  type PenFightRuleset,
  type PenFightSkin,
} from '@friendly-clash/game-core';
import type { LobbyView, RoomSocialChatMessage, RoomSocialStickerId, ServerPayload } from '@friendly-clash/protocol';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PenFightDeskCanvas } from './PenFightDeskCanvas';
import { useVoiceChat } from '../rooms/useVoiceChat';
import type { VoiceTokenPayload } from '../../lib/voice-chat-controller';
import { STICKER_BY_ID, STICKER_PACK } from '../rooms/stickers/stickerPack';

const QUICK_REACTIONS = ['🖊️', '💥', '🔥', '👏', '😂', '😮', '💯', '❤️', '🙌', '✨'];

const SEAT_HEX_BY_COLOR: Readonly<Record<string, string>> = {
  red: '#EF4444',
  green: '#22C55E',
  yellow: '#F59E0B',
  blue: '#3B82F6',
};

const SKIN_LABELS: Readonly<Record<PenFightSkin, string>> = {
  ballpoint: 'Ballpoint',
  gel: 'Gel',
  fountain: 'Fountain',
  heavy_metal: 'Heavy Metal',
};

function formatRulesetLabel(ruleset: PenFightRuleset): string {
  return ruleset === 'best_of_5' ? 'Best of 5' : 'Best of 3';
}

type Props = {
  visible: boolean;
  game: PenFightPublicView;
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
  onFlickPen: (contactOffset: number, angle: number, power: number) => boolean | void;
  onSelectPenSkin: (skin: PenFightSkin) => boolean | void;
  onExit: () => void;
};

export function PenFightGameScreen({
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
  onFlickPen,
  onSelectPenSkin,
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

  const seatColorByPlayerId = useMemo(() => {
    const record: Record<string, string> = {};
    for (const p of lobby?.players ?? []) {
      record[p.userId] = SEAT_HEX_BY_COLOR[p.color] ?? '#F59E0B';
    }
    return record;
  }, [lobby?.players]);

  const isMyTurn = !spectator && game.phase === 'playing' && game.currentPlayerId === currentUserId;
  const remainingSeconds =
    turnTimer?.enabled && turnTimer.expiresAt ? Math.max(0, Math.ceil((turnTimer.expiresAt - nowMs) / 1000)) : null;

  const activeName = playerNameById.get(game.currentPlayerId) ?? 'Player';
  const winnerName = game.winnerId ? (playerNameById.get(game.winnerId) ?? 'Winner') : null;
  const activeStickerEntry = stickerBanner ? STICKER_BY_ID[stickerBanner.stickerId] : null;
  const myPlayer = game.players.find((player) => player.id === currentUserId) ?? null;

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
            <Text style={styles.gameTitle}>Pen Fight · {formatRulesetLabel(game.ruleset)}</Text>
            <Text style={styles.subtitleText}>
              {game.phase === 'finished'
                ? `${winnerName ?? 'Winner'} won the desk`
                : `Round ${game.roundNumber} · First to ${game.targetWins} · ${activeName}'s turn`}
            </Text>
          </View>
          {remainingSeconds !== null && game.phase === 'playing' ? (
            <View style={[styles.timerPill, remainingSeconds <= 10 && styles.timerPillUrgent]}>
              <Text style={styles.timerText}>{remainingSeconds}s</Text>
            </View>
          ) : (
            <View style={styles.badgePill}>
              <Text style={styles.badgeText}>R{game.roundNumber}</Text>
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

        {/* Round Scoreboard */}
        <View style={styles.scoreboardRow}>
          {game.players.map((player) => {
            const active = game.phase === 'playing' && game.currentPlayerId === player.id;
            const isWinner = game.phase === 'finished' && game.winnerId === player.id;
            const pen = game.pens.find((item) => item.playerId === player.id);
            const seatHex = seatColorByPlayerId[player.id] ?? '#F59E0B';
            return (
              <View
                key={player.id}
                style={[styles.scoreCard, active && styles.scoreCardActive, isWinner && styles.scoreCardWinner]}
              >
                <View style={styles.playerNameRow}>
                  <View style={[styles.seatDot, { backgroundColor: seatHex }]} />
                  <Text numberOfLines={1} style={styles.playerName}>
                    {playerNameById.get(player.id) ?? 'Player'}
                    {player.id === currentUserId ? ' (You)' : ''}
                  </Text>
                </View>
                <Text style={styles.playerScore}>
                  {player.roundWins}/{game.targetWins}
                </Text>
                <Text style={styles.playerMeta}>
                  {SKIN_LABELS[player.skin]} · {pen?.onDesk ? 'On desk' : 'Knocked off'}
                </Text>
              </View>
            );
          })}
        </View>

        {game.phase === 'finished' ? (
          <ScrollView contentContainerStyle={styles.finishedContainer}>
            <View style={styles.winnerCard}>
              <Text style={styles.winnerEyebrow}>{formatRulesetLabel(game.ruleset).toUpperCase()} COMPLETE</Text>
              <Text style={styles.winnerTitle}>{winnerName ?? 'Winner'} Wins!</Text>
              <View style={styles.standingsList}>
                {game.stats.map((stat) => (
                  <View key={stat.playerId} style={styles.standingRow}>
                    <Text style={styles.standingName}>{playerNameById.get(stat.playerId) ?? 'Player'}</Text>
                    <Text style={styles.standingMeta}>
                      {stat.roundsWon}R · {stat.knockoffs} KO · {stat.flicks} flicks
                    </Text>
                  </View>
                ))}
              </View>
              <Pressable onPress={onExit} style={styles.primaryButton}>
                <Text style={styles.primaryButtonText}>Back to Room</Text>
              </Pressable>
            </View>
          </ScrollView>
        ) : (
          <ScrollView contentContainerStyle={styles.playArea}>
            {/* Last flick callout */}
            {game.lastFlick ? (
              <View style={styles.calloutPill}>
                <Text style={styles.calloutText}>
                  {playerNameById.get(game.lastFlick.flickedBy) ?? 'Player'} flicked ·{' '}
                  {game.lastFlick.knockedOffIds.length > 0
                    ? `${game.lastFlick.knockedOffIds.length} knocked off!`
                    : game.lastFlick.collisions > 0
                      ? `${game.lastFlick.collisions} pen clash${game.lastFlick.collisions > 1 ? 'es' : ''}`
                      : 'Clean slide'}
                </Text>
              </View>
            ) : null}

            {/* Interactive Skia Wooden Desk */}
            <PenFightDeskCanvas
              canFlick={isMyTurn}
              currentUserId={currentUserId}
              activePlayerId={game.currentPlayerId}
              pens={game.pens}
              lastFlick={game.lastFlick}
              seatColorByPlayerId={seatColorByPlayerId}
              onFlickPen={(contactOffset, angle, power) => {
                onFlickPen(contactOffset, angle, power);
              }}
            />

            {/* Cosmetic Pen Skin Picker (Fair Play: identical physics across all skins) */}
            {!spectator && myPlayer ? (
              <View style={styles.skinBar}>
                <Text style={styles.skinTitle}>Pen Style (Cosmetic)</Text>
                <View style={styles.skinRow}>
                  {PEN_FIGHT_SKINS.map((skin) => {
                    const selected = myPlayer.skin === skin;
                    return (
                      <Pressable
                        key={skin}
                        onPress={() => onSelectPenSkin(skin)}
                        style={[styles.skinChip, selected && styles.skinChipSelected]}
                      >
                        <Text style={[styles.skinChipText, selected && styles.skinChipTextSelected]}>
                          {SKIN_LABELS[skin]}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            ) : null}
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
  subtitleText: { color: '#94A3B8', fontSize: 12, marginTop: 2 },
  timerPill: {
    minWidth: 46,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 10,
    backgroundColor: '#172542',
    alignItems: 'center',
  },
  timerPillUrgent: { backgroundColor: '#7F1D1D' },
  timerText: { color: '#F8FAFC', fontSize: 13, fontWeight: '800' },
  badgePill: {
    minWidth: 46,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 10,
    backgroundColor: '#172542',
    alignItems: 'center',
  },
  badgeText: { color: '#F5C451', fontSize: 13, fontWeight: '800' },
  toastBanner: {
    alignSelf: 'center',
    backgroundColor: '#1E293B',
    paddingVertical: 5,
    paddingHorizontal: 12,
    borderRadius: 999,
    marginBottom: 6,
  },
  stickerToast: {
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#1E293B',
    paddingVertical: 4,
    paddingHorizontal: 12,
    borderRadius: 999,
    marginBottom: 6,
  },
  stickerToastImg: { width: 28, height: 28, resizeMode: 'contain' },
  toastBannerText: { color: '#F8FAFC', fontSize: 12, fontWeight: '700' },
  scoreboardRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 8 },
  scoreCard: {
    flexGrow: 1,
    flexBasis: '46%',
    backgroundColor: '#101A30',
    borderRadius: 12,
    padding: 8,
    borderWidth: 1,
    borderColor: '#1E293B',
  },
  scoreCardActive: { borderColor: '#F5C451', backgroundColor: '#182442' },
  scoreCardWinner: { borderColor: '#22C55E', backgroundColor: '#122923' },
  playerNameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  seatDot: { width: 8, height: 8, borderRadius: 4 },
  playerName: { flex: 1, color: '#E2E8F0', fontSize: 12, fontWeight: '700' },
  playerScore: { color: '#F5C451', fontSize: 20, fontWeight: '900', marginTop: 2 },
  playerMeta: { color: '#94A3B8', fontSize: 11, marginTop: 1 },
  playArea: { gap: 10, paddingBottom: 12 },
  calloutPill: {
    alignSelf: 'center',
    backgroundColor: '#172542',
    borderRadius: 999,
    paddingVertical: 5,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: '#253559',
  },
  calloutText: { color: '#E2E8F0', fontSize: 12, fontWeight: '700' },
  skinBar: {
    backgroundColor: '#101A30',
    borderRadius: 14,
    padding: 10,
    borderWidth: 1,
    borderColor: '#1E293B',
    gap: 8,
  },
  skinTitle: { color: '#94A3B8', fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.8 },
  skinRow: { flexDirection: 'row', gap: 6 },
  skinChip: {
    flex: 1,
    paddingVertical: 7,
    borderRadius: 9,
    backgroundColor: '#172542',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#253559',
  },
  skinChipSelected: { backgroundColor: '#3B2F12', borderColor: '#F5C451' },
  skinChipText: { color: '#CBD5E1', fontSize: 11, fontWeight: '700' },
  skinChipTextSelected: { color: '#FDE68A' },
  finishedContainer: { flexGrow: 1, justifyContent: 'center', paddingVertical: 16 },
  winnerCard: {
    backgroundColor: '#101A30',
    borderRadius: 18,
    padding: 20,
    borderWidth: 1,
    borderColor: '#F5C451',
    alignItems: 'center',
    gap: 12,
  },
  winnerEyebrow: { color: '#F5C451', fontSize: 11, fontWeight: '800', letterSpacing: 1.4 },
  winnerTitle: { color: '#F8FAFC', fontSize: 24, fontWeight: '900' },
  standingsList: { width: '100%', gap: 6 },
  standingRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    backgroundColor: '#172542',
    borderRadius: 10,
    paddingVertical: 8,
    paddingHorizontal: 12,
  },
  standingName: { color: '#F8FAFC', fontSize: 13, fontWeight: '700' },
  standingMeta: { color: '#94A3B8', fontSize: 12, fontWeight: '600' },
  primaryButton: {
    marginTop: 4,
    backgroundColor: '#F5C451',
    paddingVertical: 12,
    paddingHorizontal: 24,
    borderRadius: 12,
  },
  primaryButtonText: { color: '#080F1D', fontSize: 14, fontWeight: '800' },
  socialHud: {
    flexDirection: 'row',
    gap: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#1E293B',
  },
  hudButton: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: '#13203B',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#253559',
  },
  hudButtonActive: { backgroundColor: '#1E3A2F', borderColor: '#22C55E' },
  hudButtonLabel: { color: '#F8FAFC', fontSize: 12, fontWeight: '700' },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.65)', justifyContent: 'flex-end' },
  modalCard: {
    backgroundColor: '#0F172A',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 16,
    borderWidth: 1,
    borderColor: '#1E293B',
    maxHeight: '72%',
  },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  modalTitle: { color: '#F8FAFC', fontSize: 16, fontWeight: '800' },
  closeText: { color: '#F5C451', fontSize: 14, fontWeight: '700' },
  errorText: { color: '#F87171', fontSize: 12, marginBottom: 8 },
  chatList: { maxHeight: 240, marginBottom: 10 },
  emptyChatText: { color: '#64748B', fontSize: 13, textAlign: 'center', paddingVertical: 20 },
  chatBubble: { backgroundColor: '#1E293B', borderRadius: 10, padding: 8, marginBottom: 6 },
  chatSender: { color: '#F5C451', fontSize: 11, fontWeight: '700' },
  chatBody: { color: '#F8FAFC', fontSize: 13, marginTop: 2 },
  chatComposer: { flexDirection: 'row', gap: 8 },
  chatInput: {
    flex: 1,
    backgroundColor: '#1E293B',
    color: '#F8FAFC',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 13,
  },
  chatSendBtn: { backgroundColor: '#F5C451', borderRadius: 10, paddingHorizontal: 14, justifyContent: 'center' },
  chatSendText: { color: '#080F1D', fontSize: 13, fontWeight: '800' },
  reactionsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 },
  reactionChip: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: '#1E293B',
    alignItems: 'center',
    justifyContent: 'center',
  },
  reactionEmoji: { fontSize: 22 },
  stickersGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  stickerCell: {
    width: '30%',
    aspectRatio: 1,
    borderRadius: 12,
    backgroundColor: '#1E293B',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 8,
  },
  stickerImg: { width: '100%', height: '100%', resizeMode: 'contain' },
  optionRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#1E293B',
  },
  optionText: { color: '#F8FAFC', fontSize: 14, fontWeight: '700' },
  optionValue: { color: '#F5C451', fontSize: 14, fontWeight: '700' },
});
