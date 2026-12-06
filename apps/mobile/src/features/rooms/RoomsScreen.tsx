import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Share, StyleSheet, Text, TextInput, View } from 'react-native';
import { CloudflareClient, type CloudflareRoom } from '@/lib/cloudflare-room-client';
import * as SecureStore from 'expo-secure-store';
import type { LudoPublicView } from '@friendly-clash/game-core';
import type { ClientMessage, LobbyView } from '@friendly-clash/protocol';
import { Button, Card, Chip, Screen } from '@/components';
import { useAudioPlayer } from 'expo-audio';
import ludoActionSound from '../../../assets/sounds/ludo-action.wav';
import { confirmFeedback, tapFeedback } from '@/lib/haptics';
import { useReducedMotion } from '@/lib/motion';
import { LudoBoard } from './LudoBoard';
import { useAuth } from '@/context/AuthContext';
import { runtimeConfig } from '@/lib/runtime-config';
import { colors, radii, spacing, typography } from '@/theme';

type LobbySnapshot = LobbyView;
const RECONNECTION_KEY = 'friendlyclash.room.reconnection-token';

export function RoomsScreen() {
  const { session, profile } = useAuth();
  const client = useMemo(
    () => (runtimeConfig.gameServerUrl ? new CloudflareClient(runtimeConfig.gameServerUrl) : null),
    [],
  );
  const roomRef = useRef<CloudflareRoom | null>(null);
  const [room, setRoom] = useState<CloudflareRoom | null>(null);
  const [lobby, setLobby] = useState<LobbySnapshot | null>(null);
  const [game, setGame] = useState<LudoPublicView | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [spectator, setSpectator] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const audioPlayer = useAudioPlayer(ludoActionSound);
  const reducedMotion = useReducedMotion();
  const diceScale = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (reducedMotion || game?.diceValue === null || game?.diceValue === undefined) {
      diceScale.setValue(1);
      return;
    }
    Animated.sequence([
      Animated.timing(diceScale, { toValue: 1.22, duration: 90, useNativeDriver: true }),
      Animated.spring(diceScale, { toValue: 1, speed: 18, bounciness: 8, useNativeDriver: true }),
    ]).start();
  }, [diceScale, game?.diceValue, reducedMotion]);
  const playSound = useCallback(() => {
    if (!soundEnabled) return;
    try {
      audioPlayer.seekTo(0);
      audioPlayer.play();
    } catch {
      // Audio is best-effort; it must never block a server-authoritative action.
    }
  }, [audioPlayer, soundEnabled]);

  const attach = useCallback(
    (joined: CloudflareRoom) => {
      roomRef.current = joined;
      setRoom(joined);
      setLobby(null);
      setGame(null);
      setSpectator(joined.role === 'spectator');
      setError(null);
      setCode(joined.roomId);
      const saveToken = () => {
        void SecureStore.setItemAsync(RECONNECTION_KEY, joined.reconnectionToken);
      };
      saveToken();

      joined.onMessage('lobby_state', (snapshot: LobbySnapshot) => setLobby(snapshot));
      joined.onMessage('game_state', (snapshot: LudoPublicView) => setGame(snapshot));
      joined.onMessage('game_events', ({ events }) => {
        const hasAction = events.some((event) => event.type === 'dice_rolled' || event.type === 'token_moved');
        const hasMilestone = events.some((event) => event.type === 'token_captured' || event.type === 'game_won');
        if (hasAction || hasMilestone) playSound();
        if (hasMilestone) void confirmFeedback();
        else if (hasAction) void tapFeedback();
      });
      joined.onMessage('room_error', (payload: { message: string }) => setError(payload.message));
      joined.onDrop(() => setNotice('Connection lost. Reconnecting…'));
      joined.onReconnect(() => {
        saveToken();
        setNotice('Room connection restored.');
        joined.send({ type: 'sync' });
      });
      joined.onLeave(() => {
        if (roomRef.current !== joined) return;
        roomRef.current = null;
        setRoom(null);
        setLobby(null);
        setGame(null);
        setSpectator(false);
        void SecureStore.deleteItemAsync(RECONNECTION_KEY);
      });
      // The server's onJoin broadcast may arrive before these listeners are registered.
      // Request a fresh per-player snapshot after all listeners are attached.
      joined.send({ type: 'sync' });
    },
    [playSound],
  );

  useEffect(() => {
    let active = true;
    if (!client || !session?.access_token || roomRef.current) {
      return () => {
        active = false;
      };
    }
    client.auth.token = session.access_token;
    void (async () => {
      const token = await SecureStore.getItemAsync(RECONNECTION_KEY);
      if (!active || !token) return;
      setBusy(true);
      try {
        const resumed = await client.reconnect(token);
        if (!active) {
          await resumed.leave();
          return;
        }
        attach(resumed);
        setNotice('Your previous room was restored.');
      } catch {
        await SecureStore.deleteItemAsync(RECONNECTION_KEY);
      } finally {
        if (active) setBusy(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [client, session?.access_token, attach]);

  const createRoom = useCallback(async () => {
    if (!client || !session?.access_token) {
      setError('Sign in and configure the game server first.');
      return;
    }
    setBusy(true);
    setError(null);
    client.auth.token = session.access_token;
    try {
      attach(await client.create('ludo'));
      setNotice('Private room created. Share the code with your friends.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not create a room.');
    } finally {
      setBusy(false);
    }
  }, [attach, client, session?.access_token]);

  const joinRoom = useCallback(
    async (asSpectator = false) => {
      if (!client || !session?.access_token) {
        setError('Sign in and configure the game server first.');
        return;
      }
      if (!code.trim()) {
        setError('Enter a room code.');
        return;
      }
      setBusy(true);
      setError(null);
      client.auth.token = session.access_token;
      try {
        const joined = asSpectator ? await client.joinAsSpectator(code.trim()) : await client.joinById(code.trim());
        attach(joined);
        setNotice(joined.role === 'spectator' ? 'You joined as a spectator.' : 'You joined the private room.');
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : 'Could not join that room.');
      } finally {
        setBusy(false);
      }
    },
    [attach, client, code, session?.access_token],
  );

  const leaveRoom = useCallback(async () => {
    const active = roomRef.current;
    roomRef.current = null;
    setRoom(null);
    setLobby(null);
    setGame(null);
    setSpectator(false);
    if (active) await active.leave();
    await SecureStore.deleteItemAsync(RECONNECTION_KEY);
    setNotice('You left the room.');
  }, []);

  const send = useCallback((message: ClientMessage) => roomRef.current?.send(message), []);
  const isHost = Boolean(session?.user.id && lobby?.hostUserId === session.user.id);
  const self = lobby?.players.find((player) => player.userId === session?.user.id);
  const canStart = Boolean(
    isHost && lobby && lobby.players.length >= 2 && lobby.players.every((player) => player.connected && player.ready),
  );

  return (
    <Screen>
      <View style={styles.header}>
        <Text style={styles.eyebrow}>THE PLAYGROUND</Text>
        <Text style={styles.title}>Private Ludo rooms</Text>
        <Text style={styles.muted}>Create a room for your circle or join with an invite code.</Text>
      </View>

      {!runtimeConfig.gameServerUrl ? (
        <Card>
          <Text style={styles.heading}>Server address needed</Text>
          <Text style={styles.muted}>
            Set EXPO_PUBLIC_GAME_SERVER_URL to the deployed Friendly Clash Cloudflare Worker URL
            (https://your-worker.workers.dev).
          </Text>
        </Card>
      ) : null}
      {!session ? (
        <Card>
          <Text style={styles.muted}>Sign in to create or join a private room.</Text>
        </Card>
      ) : null}

      {!room ? (
        <>
          <Card style={styles.card}>
            <Text style={styles.heading}>Start a new game night</Text>
            <Text style={styles.muted}>You'll be the host. Invite friends with the room code.</Text>
            <Button onPress={() => void createRoom()} disabled={busy || !client || !session}>
              Create private room
            </Button>
          </Card>
          <Card style={styles.card}>
            <Text style={styles.heading}>Join a friend's room</Text>
            <Text style={styles.muted}>Enter the room code your friend shared with you.</Text>
            <TextInput
              value={code}
              onChangeText={setCode}
              autoCapitalize="none"
              autoCorrect={false}
              maxLength={16}
              placeholder="ROOM CODE"
              placeholderTextColor={colors.textMuted}
              style={styles.codeInput}
              accessibilityLabel="Room code"
            />
            <Button variant="secondary" onPress={() => void joinRoom(false)} disabled={busy || !client || !session}>
              Join room
            </Button>
            <Button variant="ghost" onPress={() => void joinRoom(true)} disabled={busy || !client || !session}>
              Watch as spectator
            </Button>
          </Card>
        </>
      ) : (
        <>
          <Card style={styles.roomCard}>
            <Text style={styles.heading}>Your invite code</Text>
            <Text selectable style={styles.roomCode}>
              {room.roomId}
            </Text>
            <Button
              variant="secondary"
              onPress={() =>
                void Share.share({
                  message: `Join my Friendly Clash Ludo room: ${room.roomId}`,
                })
              }
            >
              Share invite
            </Button>
            <Button variant="ghost" onPress={() => void leaveRoom()}>
              Leave room
            </Button>
          </Card>

          {lobby ? (
            <Card style={styles.card}>
              <Text style={styles.heading}>{lobby.phase === 'lobby' ? 'Waiting room' : 'Match status'}</Text>
              <Text style={styles.muted}>
                {lobby.players.length} of {lobby.maxPlayers} players ·
                {lobby.turnTimerSeconds === 0 ? ' No turn timer' : ` ${lobby.turnTimerSeconds}s turns`}
              </Text>
              {lobby.players.map((player) => (
                <View key={player.userId} style={styles.playerRow}>
                  <View style={styles.playerInfo}>
                    <Text style={styles.playerName}>{player.displayName}</Text>
                    <Text style={styles.muted}>
                      @{player.username} · {player.color}
                      {player.userId === lobby.hostUserId ? ' · Host' : ''}
                    </Text>
                  </View>
                  <Text style={[styles.readyState, player.ready && styles.readyOn]}>
                    {player.connected ? (player.ready ? 'READY' : 'NOT READY') : 'OFFLINE'}
                  </Text>
                </View>
              ))}
              {lobby.phase === 'lobby' ? (
                <>
                  {!spectator ? (
                    <Button variant="secondary" onPress={() => send({ type: 'ready', ready: !self?.ready })}>
                      {self?.ready ? 'Cancel ready' : 'I am ready'}
                    </Button>
                  ) : (
                    <Text style={styles.note}>You are watching this room as a spectator.</Text>
                  )}
                  {isHost ? (
                    <View style={styles.options}>
                      <Text style={styles.optionLabel}>Player limit</Text>
                      <View style={styles.chips}>
                        {([2, 3, 4] as const).map((value) => (
                          <Chip
                            key={value}
                            label={String(value)}
                            selected={lobby.maxPlayers === value}
                            onPress={() =>
                              send({ type: 'set_options', maxPlayers: value, turnTimerSeconds: lobby.turnTimerSeconds })
                            }
                          />
                        ))}
                      </View>
                      <Text style={styles.optionLabel}>Turn timer</Text>
                      <View style={styles.chips}>
                        {([0, 30, 45, 60, 90] as const).map((value) => (
                          <Chip
                            key={value}
                            label={value === 0 ? 'Off' : `${value}s`}
                            selected={lobby.turnTimerSeconds === value}
                            onPress={() =>
                              send({ type: 'set_options', maxPlayers: lobby.maxPlayers, turnTimerSeconds: value })
                            }
                          />
                        ))}
                      </View>
                      <Button onPress={() => send({ type: 'start' })} disabled={!canStart}>
                        Start Ludo
                      </Button>
                    </View>
                  ) : null}
                </>
              ) : null}
            </Card>
          ) : (
            <Card>
              <ActivityIndicator color={colors.gold} />
              <Text style={styles.muted}>Loading room…</Text>
            </Card>
          )}

          {game ? (
            <Card style={styles.card}>
              <Text style={styles.heading}>
                {game.phase === 'finished' ? 'Match results' : spectator ? 'Watching Ludo' : 'Ludo match'}
              </Text>
              <Text style={styles.muted}>
                {game.phase === 'finished'
                  ? `Winner: ${lobby?.players.find((player) => player.userId === game.winnerId)?.displayName ?? game.winnerId ?? '—'}`
                  : spectator
                    ? `Current turn: ${lobby?.players.find((player) => player.userId === game.currentPlayerId)?.displayName ?? 'A player'}`
                    : game.currentPlayerId === session?.user.id
                      ? 'Your turn'
                      : `Waiting for ${lobby?.players.find((player) => player.userId === game.currentPlayerId)?.displayName ?? 'opponent'}`}
              </Text>
              <Animated.Text
                accessibilityLabel={`Dice value: ${game.diceValue ?? 'not rolled'}`}
                style={[styles.dice, { transform: [{ scale: diceScale }] }]}
              >
                {game.diceValue === null ? '—' : game.diceValue}
              </Animated.Text>
              <LudoBoard
                game={game}
                currentUserId={session?.user.id ?? ''}
                spectator={spectator}
                reducedMotion={reducedMotion}
                onTokenPress={(tokenIndex) => send({ type: 'game_action', action: { type: 'move_token', tokenIndex } })}
              />
              {game.phase === 'awaiting_roll' && !spectator && game.currentPlayerId === session?.user.id ? (
                <Button onPress={() => send({ type: 'game_action', action: { type: 'roll' } })}>Roll dice</Button>
              ) : null}
              {game.phase === 'awaiting_move' && !spectator && game.currentPlayerId === session?.user.id ? (
                <View style={styles.chips}>
                  <Text style={styles.muted}>Choose a highlighted token, or use these accessible move controls.</Text>
                  {game.legalTokenIndices.map((tokenIndex) => (
                    <Chip
                      key={tokenIndex}
                      label={`Move token ${tokenIndex + 1}`}
                      onPress={() => send({ type: 'game_action', action: { type: 'move_token', tokenIndex } })}
                    />
                  ))}
                </View>
              ) : null}
              {spectator ? (
                <Text style={styles.note}>Spectator mode · You can watch the match but cannot move tokens.</Text>
              ) : null}
              <Button variant="ghost" onPress={() => setSoundEnabled((enabled) => !enabled)}>
                {soundEnabled ? 'Sound on' : 'Sound off'}
              </Button>
              {game.phase === 'finished' ? (
                <>
                  <Text style={styles.note}>Match complete · Captures and wins are recorded by the room server.</Text>
                  <Button variant="secondary" onPress={() => void leaveRoom()}>
                    Return to rooms
                  </Button>
                </>
              ) : null}
            </Card>
          ) : null}
        </>
      )}

      {busy ? <ActivityIndicator color={colors.gold} /> : null}
      {error ? (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      ) : null}
      {notice ? <Text style={styles.notice}>{notice}</Text> : null}
      {profile ? <Text style={styles.footer}>Playing as @{profile.username}</Text> : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { gap: spacing[2] },
  eyebrow: { color: colors.gold, fontSize: typography.size.xs, fontFamily: 'Manrope_800ExtraBold', letterSpacing: 1.5 },
  title: { color: colors.text, fontSize: typography.size.heading, fontFamily: 'Manrope_800ExtraBold' },
  heading: { color: colors.text, fontSize: typography.size.title, fontFamily: 'Manrope_800ExtraBold' },
  muted: { color: colors.textMuted, fontSize: typography.size.sm, lineHeight: 22, fontFamily: 'Manrope_400Regular' },
  card: { gap: spacing[3] },
  codeInput: {
    minHeight: 52,
    borderRadius: radii.control,
    borderWidth: 1,
    borderColor: colors.border,
    color: colors.text,
    backgroundColor: colors.background,
    paddingHorizontal: spacing[4],
    fontSize: typography.size.body,
    letterSpacing: 2,
  },
  roomCard: { alignItems: 'center', gap: spacing[3] },
  roomCode: { color: colors.gold, fontSize: 30, letterSpacing: 4, fontFamily: 'Manrope_800ExtraBold' },
  playerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing[3],
    paddingVertical: spacing[2],
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  playerInfo: { flex: 1, gap: 2 },
  playerName: { color: colors.text, fontSize: typography.size.body, fontFamily: 'Manrope_800ExtraBold' },
  readyState: { color: colors.textMuted, fontSize: 10, fontFamily: 'Manrope_800ExtraBold', letterSpacing: 0.7 },
  readyOn: { color: colors.success },
  options: { gap: spacing[3], paddingTop: spacing[2] },
  optionLabel: { color: colors.text, fontSize: typography.size.sm, fontFamily: 'Manrope_600SemiBold' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing[2] },
  dice: { color: colors.gold, fontSize: 52, fontFamily: 'Manrope_800ExtraBold', textAlign: 'center' },
  note: { color: colors.textMuted, fontSize: typography.size.xs, lineHeight: 18, textAlign: 'center' },
  error: { color: colors.danger, fontSize: typography.size.sm, fontFamily: 'Manrope_600SemiBold' },
  notice: { color: colors.success, fontSize: typography.size.sm, fontFamily: 'Manrope_600SemiBold' },
  footer: { color: colors.textMuted, fontSize: typography.size.xs, textAlign: 'center' },
});
