import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocalSearchParams } from 'expo-router';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { CloudflareClient, type CloudflareRoom } from '@/lib/cloudflare-room-client';
import * as SecureStore from 'expo-secure-store';
import {
  getConversationPackMeta,
  TRUTH_OR_DARE_INTENSITY_FILTERS,
  type CarromPublicView,
  type ConversationCardsPublicView,
  type ConversationIntensityFilter,
  type ConversationPackId,
  type ConversationCardsRuleset,
  type DartsPublicView,
  type DartsRuleset,
  type GuessThePersonPublicView,
  type LudoPublicView,
  type PenFightPublicView,
  type PenFightRuleset,
  type PenFightSkin,
  type ScribblePublicView,
  type ScribbleRuleset,
  type ScribbleStroke,
  type TruthOrDareIntensity,
  type TruthOrDareIntensityFilter,
  type TruthOrDarePromptType,
  type TruthOrDarePublicView,
  type UnoColor,
  type UnoPublicView,
} from '@friendly-clash/game-core';
import {
  parseCarromGameView,
  parseConversationCardsGameView,
  parseDartsGameView,
  parseGuessThePersonGameView,
  parseLudoGameView,
  parsePenFightGameView,
  parseScribbleGameView,
  parseTruthOrDareGameView,
  parseUnoGameView,
  type ClientMessage,
  type LobbyView,
  type LudoRuleset,
  type ServerPayload,
} from '@friendly-clash/protocol';
import { Button, Card, Chip, ComingSoonControl, Screen } from '@/components';
import { featureAvailability } from '@/features/featureAvailability';
import { pickSoundForGameEvents } from '../../lib/sound-events';
import { useGameSounds } from '../../lib/useGameSounds';
import { confirmFeedback, tapFeedback } from '@/lib/haptics';
import { LudoGameScreen } from './LudoGameScreen';
import { UnoGameScreen } from './UnoGameScreen';
import { CarromGameScreen } from './CarromGameScreen';
import { ConversationCardsScreen, QuestionPackSelector } from '../conversation-cards';
import { ScribbleGameScreen } from '../scribble';
import { GuessThePersonGameScreen } from '../guess-the-person';
import { DartsGameScreen } from '../darts';
import { TruthOrDareScreen } from '../truth-or-dare';
import { PenFightGameScreen } from '../pen-fight';
import { extractDiceRollFromEvents, type DiceRollRecord } from './diceRollHelper';
import { reconnectionStorageKey, useAuth } from '@/context/AuthContext';
import { supabase } from '@/lib/supabase';
import { buildRoomShareMessage } from '@/lib/notifications-helper';
import { runtimeConfig } from '@/lib/runtime-config';
import { colors, radii, spacing, typography } from '@/theme';

let loggedFirstGameViewShape = false;

type LobbySnapshot = LobbyView;

export function RoomsScreen() {
  const { session, profile } = useAuth();
  const routeParams = useLocalSearchParams<{ mode?: string; code?: string; game?: string }>();
  const [gamesMode, setGamesMode] = useState<'host' | 'join'>(routeParams.mode === 'join' ? 'join' : 'host');
  const [rulesBookOpen, setRulesBookOpen] = useState(false);
  const [hostGame, setHostGame] = useState<
    | 'ludo'
    | 'uno'
    | 'carrom'
    | 'conversation_cards'
    | 'scribble'
    | 'guess_the_person'
    | 'darts'
    | 'truth_or_dare'
    | 'pen_fight'
  >(
    routeParams.game === 'pen_fight' && featureAvailability.penFight
      ? 'pen_fight'
      : routeParams.game === 'truth_or_dare' && featureAvailability.truthOrDare
        ? 'truth_or_dare'
        : routeParams.game === 'darts' && featureAvailability.darts
          ? 'darts'
          : routeParams.game === 'guess_the_person' && featureAvailability.guessThePerson
            ? 'guess_the_person'
            : routeParams.game === 'scribble' && featureAvailability.scribble
              ? 'scribble'
              : routeParams.game === 'conversation_cards' && featureAvailability.conversationCards
                ? 'conversation_cards'
                : routeParams.game === 'carrom' && featureAvailability.carrom
                  ? 'carrom'
                  : routeParams.game === 'uno' && featureAvailability.uno
                    ? 'uno'
                    : 'ludo',
  );
  const [hostRuleset, setHostRuleset] = useState<LudoRuleset>('classic');
  const [hostCarromRuleset, setHostCarromRuleset] = useState<'classic' | 'freestyle'>('classic');
  const [hostScribbleRuleset, setHostScribbleRuleset] = useState<ScribbleRuleset>('classic');
  const [hostDartsRuleset, setHostDartsRuleset] = useState<DartsRuleset>('301');
  const [hostPenFightRuleset, setHostPenFightRuleset] = useState<PenFightRuleset>('best_of_3');
  const [hostTodIntensity, setHostTodIntensity] = useState<TruthOrDareIntensityFilter>('light');
  const [hostConversationCardsRuleset, setHostConversationCardsRuleset] =
    useState<ConversationCardsRuleset>('group_discussion');
  const [hostPackId, setHostPackId] = useState<ConversationPackId>('deep_talks');
  const [hostIntensity, setHostIntensity] = useState<ConversationIntensityFilter>('all');
  const [hostAllowSpectators, setHostAllowSpectators] = useState(
    !(
      (routeParams.game === 'conversation_cards' && featureAvailability.conversationCards) ||
      (routeParams.game === 'truth_or_dare' && featureAvailability.truthOrDare)
    ),
  );
  const [hostVisibility, setHostVisibility] = useState<'friends' | 'invite_only'>('friends');
  useEffect(() => {
    if (routeParams.mode === 'host' || routeParams.mode === 'join') setGamesMode(routeParams.mode);
    if (routeParams.game === 'pen_fight' && featureAvailability.penFight) {
      setHostGame('pen_fight');
    } else if (routeParams.game === 'truth_or_dare' && featureAvailability.truthOrDare) {
      setHostGame('truth_or_dare');
      setHostAllowSpectators(false);
    } else if (routeParams.game === 'darts' && featureAvailability.darts) {
      setHostGame('darts');
    } else if (routeParams.game === 'guess_the_person' && featureAvailability.guessThePerson) {
      setHostGame('guess_the_person');
    } else if (routeParams.game === 'scribble' && featureAvailability.scribble) {
      setHostGame('scribble');
    } else if (routeParams.game === 'conversation_cards' && featureAvailability.conversationCards) {
      setHostGame('conversation_cards');
      setHostAllowSpectators(false);
    } else if (routeParams.game === 'carrom' && featureAvailability.carrom) setHostGame('carrom');
    else if (routeParams.game === 'uno' && featureAvailability.uno) setHostGame('uno');
    else if (routeParams.game === 'ludo') setHostGame('ludo');
    if (typeof routeParams.code === 'string' && routeParams.code.trim()) {
      setCode(routeParams.code.trim().toLowerCase());
      setGamesMode('join');
    }
  }, [routeParams.mode, routeParams.code, routeParams.game]);
  const client = useMemo(
    () => (runtimeConfig.gameServerUrl ? new CloudflareClient(runtimeConfig.gameServerUrl) : null),
    [],
  );
  const roomRef = useRef<CloudflareRoom | null>(null);
  const [room, setRoom] = useState<CloudflareRoom | null>(null);
  const [lobby, setLobby] = useState<LobbySnapshot | null>(null);
  const [game, setGame] = useState<
    | LudoPublicView
    | UnoPublicView
    | CarromPublicView
    | ConversationCardsPublicView
    | ScribblePublicView
    | GuessThePersonPublicView
    | DartsPublicView
    | TruthOrDarePublicView
    | PenFightPublicView
    | null
  >(null);
  const [turnTimer, setTurnTimer] = useState<ServerPayload<'turn_timer'> | null>(null);
  const [diceRollSequence, setDiceRollSequence] = useState(0);
  const diceRollSeqRef = useRef(0);
  const [lastDiceRoll, setLastDiceRoll] = useState<DiceRollRecord | null>(null);
  const [chatMessages, setChatMessages] = useState<import('@friendly-clash/protocol').RoomSocialChatMessage[]>([]);
  const [unreadChatCount, setUnreadChatCount] = useState(0);
  const [mutedUserIds, setMutedUserIds] = useState<string[]>([]);
  const [reactionQueue, setReactionQueue] = useState<{ sequence: number; payload: ServerPayload<'reaction'> }[]>([]);
  const reactionSequenceRef = useRef(0);
  const latestReaction = reactionQueue[0]?.payload ?? null;
  const [stickerQueue, setStickerQueue] = useState<{ sequence: number; payload: ServerPayload<'sticker'> }[]>([]);
  const [stickerHistory, setStickerHistory] = useState<
    { readonly id: number; readonly payload: ServerPayload<'sticker'> }[]
  >([]);
  const stickerSequenceRef = useRef(0);
  const latestSticker = stickerQueue[0]?.payload ?? null;
  const [latestInteraction, setLatestInteraction] = useState<ServerPayload<'interaction'> | null>(null);
  const [socialError, setSocialError] = useState<string | null>(null);
  const [gameScreenVisible, setGameScreenVisible] = useState(true);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [autoReconnecting, setAutoReconnecting] = useState(false);
  const connectionAttemptRef = useRef(0);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [spectator, setSpectator] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [hapticsEnabled, setHapticsEnabled] = useState(true);
  const soundEnabledRef = useRef(soundEnabled);
  const hapticsEnabledRef = useRef(hapticsEnabled);
  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
  }, [soundEnabled]);
  useEffect(() => {
    hapticsEnabledRef.current = hapticsEnabled;
  }, [hapticsEnabled]);
  const playGameSound = useGameSounds(soundEnabledRef);

  const attach = useCallback(
    (joined: CloudflareRoom) => {
      roomRef.current = joined;
      setGameScreenVisible(true);
      setRoom(joined);
      setLobby(null);
      setGame(null);
      setTurnTimer(null);
      setDiceRollSequence(0);
      diceRollSeqRef.current = 0;
      setLastDiceRoll(null);
      setChatMessages([]);
      setUnreadChatCount(0);
      setMutedUserIds([]);
      setReactionQueue([]);
      setStickerQueue([]);
      setStickerHistory([]);
      setLatestInteraction(null);
      setSocialError(null);
      setSpectator(joined.role === 'spectator');
      setError(null);
      setCode(joined.roomId);
      const reconnectionKey = session?.user.id ? reconnectionStorageKey(session.user.id) : null;
      const saveToken = () => {
        if (reconnectionKey) void SecureStore.setItemAsync(reconnectionKey, joined.reconnectionToken);
      };
      saveToken();

      joined.onMessage('lobby_state', (snapshot: LobbySnapshot) => setLobby(snapshot));
      joined.onMessage('game_state', (snapshot: unknown) => {
        const snapshotGameId =
          typeof snapshot === 'object' && snapshot !== null ? (snapshot as { gameId?: unknown }).gameId : undefined;
        const parsed =
          snapshotGameId === 'uno'
            ? parseUnoGameView(snapshot)
            : snapshotGameId === 'carrom'
              ? parseCarromGameView(snapshot)
              : snapshotGameId === 'conversation_cards'
                ? parseConversationCardsGameView(snapshot)
                : snapshotGameId === 'scribble'
                  ? parseScribbleGameView(snapshot)
                  : snapshotGameId === 'guess_the_person'
                    ? parseGuessThePersonGameView(snapshot)
                    : snapshotGameId === 'darts'
                      ? parseDartsGameView(snapshot)
                      : snapshotGameId === 'truth_or_dare'
                        ? parseTruthOrDareGameView(snapshot)
                        : snapshotGameId === 'pen_fight'
                          ? parsePenFightGameView(snapshot)
                          : parseLudoGameView(snapshot);
        const parsedShape =
          'shape' in parsed
            ? parsed.shape
            : {
                gameId:
                  snapshotGameId === 'uno'
                    ? 'uno'
                    : snapshotGameId === 'carrom'
                      ? 'carrom'
                      : snapshotGameId === 'conversation_cards'
                        ? 'conversation_cards'
                        : snapshotGameId === 'scribble'
                          ? 'scribble'
                          : snapshotGameId === 'guess_the_person'
                            ? 'guess_the_person'
                            : snapshotGameId === 'darts'
                              ? 'darts'
                              : snapshotGameId === 'truth_or_dare'
                                ? 'truth_or_dare'
                                : snapshotGameId === 'pen_fight'
                                  ? 'pen_fight'
                                  : 'ludo',
              };
        if (!loggedFirstGameViewShape) {
          loggedFirstGameViewShape = true;
          console.info('[Friendly Clash diagnostics] First game_state shape and required-field checks', {
            shape: parsedShape,
            missingOrInvalidFields: parsed.ok ? [] : parsed.issues,
          });
        }
        if (!parsed.ok) {
          console.error('[Friendly Clash diagnostics] Rejected game_state', {
            message: parsed.message,
            shape: parsedShape,
          });
          setError(parsed.message);
          return;
        }
        setGame(parsed.value);
      });
      joined.onMessage('chat_history', ({ messages }) => {
        setChatMessages([...messages].slice(-50));
        setUnreadChatCount(0);
      });
      joined.onMessage('chat_message', ({ message }) => {
        setChatMessages((current) => [...current.filter((item) => item.id !== message.id), message].slice(-50));
        if (message.senderId !== session?.user.id) setUnreadChatCount((count) => count + 1);
      });
      joined.onMessage('reaction', (payload) => {
        const sequence = ++reactionSequenceRef.current;
        setReactionQueue((current) => [...current, { sequence, payload }].slice(-8));
        playGameSound('social_pop');
        if (hapticsEnabledRef.current) void tapFeedback();
      });
      joined.onMessage('sticker', (payload) => {
        const sequence = ++stickerSequenceRef.current;
        setStickerQueue((current) => [...current, { sequence, payload }].slice(-6));
        setStickerHistory((current) => [...current, { id: sequence, payload }].slice(-30));
        playGameSound('social_pop');
        if (hapticsEnabledRef.current) void tapFeedback();
      });
      joined.onMessage('interaction', (payload) => {
        setLatestInteraction(payload);
        if (hapticsEnabledRef.current) void tapFeedback();
      });

      joined.onMessage('turn_timer', (payload) => setTurnTimer(payload));
      joined.onMessage('turn_timed_out', () => setTurnTimer(null));
      joined.onMessage('game_events', ({ events }) => {
        if (events.some((event) => event.type === 'dice_rolled')) setDiceRollSequence((sequence) => sequence + 1);
        const extractedRoll = extractDiceRollFromEvents(events, diceRollSeqRef.current + 1);
        if (extractedRoll) {
          diceRollSeqRef.current = extractedRoll.sequence;
          setLastDiceRoll(extractedRoll);
        }
        const hasAction = events.some(
          (event) =>
            event.type === 'dice_rolled' ||
            event.type === 'token_moved' ||
            event.type === 'card_played' ||
            event.type === 'cards_drawn' ||
            event.type === 'turn_passed' ||
            event.type === 'shot_taken' ||
            event.type === 'card_advanced' ||
            event.type === 'card_skipped' ||
            event.type === 'pack_changed' ||
            event.type === 'word_chosen' ||
            event.type === 'hint_revealed' ||
            event.type === 'prompt_drawn' ||
            event.type === 'prompt_passed' ||
            event.type === 'custom_prompt_added' ||
            event.type === 'tod_intensity_changed',
        );
        const hasMilestone = events.some(
          (event) =>
            event.type === 'token_captured' ||
            event.type === 'uno_shouted' ||
            event.type === 'queen_covered' ||
            event.type === 'foul_committed' ||
            event.type === 'word_guessed' ||
            event.type === 'match_finished' ||
            event.type === 'game_won' ||
            event.type === 'session_ended' ||
            event.type === 'turn_completed' ||
            event.type === 'tod_session_ended',
        );
        const soundKey = pickSoundForGameEvents(events);
        if (soundKey) playGameSound(soundKey);
        if (hapticsEnabledRef.current) {
          if (hasMilestone) void confirmFeedback();
          else if (hasAction) void tapFeedback();
        }
      });
      joined.onMessage('room_error', (payload: { message: string; retryAfterMs?: number }) => {
        const detail = payload.retryAfterMs
          ? `${payload.message} Try again in ${Math.ceil(payload.retryAfterMs / 1000)}s.`
          : payload.message;
        setError(detail);
        setSocialError(detail);
      });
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
        setTurnTimer(null);
        setLastDiceRoll(null);
        setGameScreenVisible(false);
        setSpectator(false);
        if (reconnectionKey) void SecureStore.deleteItemAsync(reconnectionKey);
      });
      // The server's onJoin broadcast may arrive before these listeners are registered.
      // Request a fresh per-player snapshot after all listeners are attached.
      joined.send({ type: 'sync' });
    },
    [playGameSound, session?.user.id],
  );

  useEffect(() => {
    let active = true;
    if (!client || !session?.access_token) {
      return () => {
        active = false;
      };
    }
    client.auth.token = session.access_token;
    if (roomRef.current || !session.user.id) {
      return () => {
        active = false;
      };
    }
    const reconnectionKey = reconnectionStorageKey(session.user.id);
    const attemptId = ++connectionAttemptRef.current;
    void (async () => {
      const token = await SecureStore.getItemAsync(reconnectionKey);
      if (!active || !token || connectionAttemptRef.current !== attemptId) return;
      setAutoReconnecting(true);
      try {
        const resumed = await client.reconnect(token);
        if (!active || connectionAttemptRef.current !== attemptId || roomRef.current) {
          await resumed.leave();
          return;
        }
        attach(resumed);
        setNotice('Your previous room was restored.');
      } catch {
        if (connectionAttemptRef.current === attemptId) {
          await SecureStore.deleteItemAsync(reconnectionKey).catch(() => undefined);
        }
      } finally {
        if (active) setAutoReconnecting(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [client, session?.access_token, session?.user.id, attach]);

  const createRoom = useCallback(async () => {
    if (!client || !session?.access_token) {
      setError('Sign in and configure the game server first.');
      return;
    }
    connectionAttemptRef.current += 1;
    setAutoReconnecting(false);
    setBusy(true);
    setError(null);
    client.auth.token = session.access_token;
    if (session.user.id) {
      void SecureStore.deleteItemAsync(reconnectionStorageKey(session.user.id)).catch(() => undefined);
    }
    try {
      const options =
        hostGame === 'uno'
          ? { maxPlayers: 4 as const, allowSpectators: hostAllowSpectators }
          : hostGame === 'carrom'
            ? { maxPlayers: 4 as const, ruleset: hostCarromRuleset, allowSpectators: hostAllowSpectators }
            : hostGame === 'conversation_cards'
              ? {
                  maxPlayers: 2 as const,
                  turnTimerSeconds: 0 as const,
                  ruleset: hostConversationCardsRuleset,
                  packId: hostPackId,
                  intensity: hostIntensity,
                  allowSpectators: hostAllowSpectators,
                }
              : hostGame === 'scribble'
                ? {
                    maxPlayers: 6 as const,
                    turnTimerSeconds: 60 as const,
                    ruleset: hostScribbleRuleset,
                    allowSpectators: hostAllowSpectators,
                  }
                : hostGame === 'guess_the_person'
                  ? {
                      maxPlayers: 2 as const,
                      turnTimerSeconds: 60 as const,
                      ruleset: 'classic' as const,
                      allowSpectators: hostAllowSpectators,
                    }
                  : hostGame === 'darts'
                    ? {
                        maxPlayers: 2 as const,
                        turnTimerSeconds: 45 as const,
                        ruleset: hostDartsRuleset,
                        allowSpectators: hostAllowSpectators,
                      }
                    : hostGame === 'truth_or_dare'
                      ? {
                          maxPlayers: 4 as const,
                          turnTimerSeconds: 0 as const,
                          ruleset: 'round_robin' as const,
                          todIntensity: hostTodIntensity,
                          allowSpectators: hostAllowSpectators,
                        }
                      : hostGame === 'pen_fight'
                        ? {
                            maxPlayers: 4 as const,
                            turnTimerSeconds: 45 as const,
                            ruleset: hostPenFightRuleset,
                            allowSpectators: hostAllowSpectators,
                          }
                        : { ruleset: hostRuleset, allowSpectators: hostAllowSpectators };
      attach(await client.create(hostGame, options));
      const gameLabel =
        hostGame === 'uno'
          ? 'UNO'
          : hostGame === 'carrom'
            ? 'Carrom'
            : hostGame === 'conversation_cards'
              ? 'Conversation Cards'
              : hostGame === 'scribble'
                ? 'Scribble'
                : hostGame === 'guess_the_person'
                  ? 'Guess the Person'
                  : hostGame === 'darts'
                    ? 'Darts'
                    : hostGame === 'truth_or_dare'
                      ? 'Truth or Dare'
                      : hostGame === 'pen_fight'
                        ? 'Pen Fight'
                        : 'Ludo';
      setNotice(`Private ${gameLabel} room created. Share the code with your friends.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not create a room.');
    } finally {
      setBusy(false);
    }
  }, [
    attach,
    client,
    hostAllowSpectators,
    hostCarromRuleset,
    hostConversationCardsRuleset,
    hostGame,
    hostIntensity,
    hostPackId,
    hostRuleset,
    hostDartsRuleset,
    hostPenFightRuleset,
    hostScribbleRuleset,
    hostTodIntensity,
    session?.access_token,
    session?.user.id,
  ]);

  const joinRoom = useCallback(
    async (asSpectator = false, explicitCode?: string) => {
      if (!client || !session?.access_token) {
        setError('Sign in and configure the game server first.');
        return;
      }
      const targetCode = (explicitCode ?? code).trim().toLowerCase();
      if (!targetCode) {
        setError('Enter a room code.');
        return;
      }
      connectionAttemptRef.current += 1;
      setAutoReconnecting(false);
      setBusy(true);
      setError(null);
      client.auth.token = session.access_token;
      if (session.user.id) {
        void SecureStore.deleteItemAsync(reconnectionStorageKey(session.user.id)).catch(() => undefined);
      }
      try {
        const joined = asSpectator ? await client.joinAsSpectator(targetCode) : await client.joinById(targetCode);
        attach(joined);
        setNotice(joined.role === 'spectator' ? 'You joined as a spectator.' : 'You joined the private room.');
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : 'Could not join that room.');
      } finally {
        setBusy(false);
      }
    },
    [attach, client, code, session?.access_token, session?.user.id],
  );

  const leaveRoom = useCallback(async () => {
    const active = roomRef.current;
    roomRef.current = null;
    setRoom(null);
    setLobby(null);
    setGame(null);
    setGameScreenVisible(false);
    setSpectator(false);
    if (active) {
      void supabase.rpc('remove_live_room', { p_room_code: active.roomId });
      await active.leave();
    }
    void supabase.rpc('touch_my_activity', { p_activity_status: 'online' });
    if (session?.user.id) await SecureStore.deleteItemAsync(reconnectionStorageKey(session.user.id));
    setNotice('You left the room.');
  }, [session?.user.id]);

  useEffect(() => {
    if (!latestReaction) return;
    const timeout = setTimeout(() => setReactionQueue((current) => current.slice(1)), 2_200);
    return () => clearTimeout(timeout);
  }, [reactionQueue[0]?.sequence]);

  useEffect(() => {
    if (!latestSticker) return;
    const timeout = setTimeout(() => setStickerQueue((current) => current.slice(1)), 2_600);
    return () => clearTimeout(timeout);
  }, [stickerQueue[0]?.sequence]);

  useEffect(() => {
    if (!socialError) return;
    const timeout = setTimeout(() => setSocialError(null), 3_500);
    return () => clearTimeout(timeout);
  }, [socialError]);

  useEffect(() => {
    if (!latestInteraction) return;
    const timeout = setTimeout(() => setLatestInteraction(null), 2_200);
    return () => clearTimeout(timeout);
  }, [latestInteraction]);

  useEffect(() => {
    if (!room || !lobby || !session?.user.id) return;
    const activity = lobby.phase === 'playing' ? 'in_match' : 'in_lobby';
    void supabase.rpc('touch_my_activity', { p_activity_status: activity });
    if (lobby.hostUserId === session.user.id) {
      void supabase.rpc('sync_live_room', {
        p_room_code: room.roomId,
        p_ruleset: lobby.ruleset,
        p_visibility: hostVisibility,
        p_phase: lobby.phase,
        p_player_count: lobby.players.length,
        p_max_players: lobby.maxPlayers,
        p_allow_spectators: lobby.allowSpectators,
        p_game: lobby.gameId,
      });
    }
  }, [room, lobby, hostVisibility, session?.user.id]);

  const send = useCallback((message: ClientMessage) => Boolean(roomRef.current?.send(message)), []);
  const isHost = Boolean(session?.user.id && lobby?.hostUserId === session.user.id);
  const self = lobby?.players.find((player) => player.userId === session?.user.id);
  const hasValidPlayerCount =
    lobby?.gameId === 'carrom'
      ? lobby.players.length === 2 || lobby.players.length === 4
      : (lobby?.players.length ?? 0) >= 2;
  const canStart = Boolean(
    isHost && lobby && hasValidPlayerCount && lobby.players.every((player) => player.connected && player.ready),
  );

  return (
    <Screen>
      <View style={styles.header}>
        <View style={styles.headerTopRow}>
          <View style={styles.headerCopy}>
            <Text style={styles.eyebrow}>THE PLAYGROUND</Text>
            <Text style={styles.title}>Game Rooms</Text>
          </View>
          <Button variant="secondary" style={styles.rulesBookButton} onPress={() => setRulesBookOpen(true)}>
            Rules Book
          </Button>
        </View>
        <Text style={styles.muted}>Host a room or join with a code shared by your circle.</Text>
      </View>

      {!room ? (
        <>
          {autoReconnecting ? <Text style={styles.note}>Checking previous room in background…</Text> : null}
          <View style={styles.modeSwitch}>
            <Button
              style={styles.modeButton}
              variant={gamesMode === 'host' ? 'primary' : 'secondary'}
              onPress={() => setGamesMode('host')}
            >
              Host a Room
            </Button>
            <Button
              style={styles.modeButton}
              variant={gamesMode === 'join' ? 'primary' : 'secondary'}
              onPress={() => setGamesMode('join')}
            >
              Join by Code
            </Button>
          </View>
          {gamesMode === 'host' ? (
            <>
              <Card featured style={styles.hostCard}>
                <View style={styles.sectionLabelRow}>
                  <Text style={styles.optionLabel}>SELECT GAME</Text>
                  <Text style={styles.swipeHint}>Swipe →</Text>
                </View>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.gameOptions}
                >
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ selected: hostGame === 'ludo' }}
                    onPress={() => setHostGame('ludo')}
                    style={[styles.gameTile, hostGame === 'ludo' && styles.gameTileSelected]}
                  >
                    <View style={styles.gameTileTop}>
                      <Text style={styles.gameTileGlyph}>⚄</Text>
                      <Text style={styles.gameTag}>LIVE</Text>
                    </View>
                    <Text style={styles.gameTileTitle}>3D Ludo</Text>
                    <Text style={styles.gameTileCaption}>2–4 players · Classic &amp; Quick</Text>
                  </Pressable>
                  {featureAvailability.uno ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityState={{ selected: hostGame === 'uno' }}
                      onPress={() => setHostGame('uno')}
                      style={[styles.gameTile, hostGame === 'uno' && styles.gameTileSelected]}
                    >
                      <View style={styles.gameTileTop}>
                        <Text style={styles.gameTileGlyph}>🃏</Text>
                        <Text style={styles.gameTag}>LIVE</Text>
                      </View>
                      <Text style={styles.gameTileTitle}>UNO</Text>
                      <Text style={styles.gameTileCaption}>2–10 players · Royal Lounge</Text>
                    </Pressable>
                  ) : (
                    <ComingSoonControl
                      label="UNO"
                      description="Card game"
                      available={featureAvailability.uno}
                      appearance="chip"
                      style={styles.gameTileSoon}
                    />
                  )}
                  {featureAvailability.carrom ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityState={{ selected: hostGame === 'carrom' }}
                      onPress={() => setHostGame('carrom')}
                      style={[styles.gameTile, hostGame === 'carrom' && styles.gameTileSelected]}
                    >
                      <View style={styles.gameTileTop}>
                        <Text style={styles.gameTileGlyph}>◎</Text>
                        <Text style={styles.gameTag}>LIVE</Text>
                      </View>
                      <Text style={styles.gameTileTitle}>3D Carrom</Text>
                      <Text style={styles.gameTileCaption}>2 or 4 players · 3D &amp; 2.5D</Text>
                    </Pressable>
                  ) : (
                    <ComingSoonControl
                      label="Carrom"
                      description="Board game"
                      available={featureAvailability.carrom}
                      appearance="chip"
                      style={styles.gameTileSoon}
                    />
                  )}
                  {featureAvailability.conversationCards ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityState={{ selected: hostGame === 'conversation_cards' }}
                      onPress={() => {
                        setHostGame('conversation_cards');
                        setHostAllowSpectators(false);
                      }}
                      style={[styles.gameTile, hostGame === 'conversation_cards' && styles.gameTileSelected]}
                    >
                      <View style={styles.gameTileTop}>
                        <Text style={styles.gameTileGlyph}>✳</Text>
                        <Text style={styles.gameTag}>LIVE</Text>
                      </View>
                      <Text style={styles.gameTileTitle}>Conversation Cards</Text>
                      <Text style={styles.gameTileCaption}>2–10 players · Talk &amp; connect</Text>
                    </Pressable>
                  ) : (
                    <ComingSoonControl
                      label="Conversation Cards"
                      description="Social deck"
                      available={featureAvailability.conversationCards}
                      appearance="chip"
                      style={styles.gameTileSoon}
                    />
                  )}
                  {featureAvailability.scribble ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityState={{ selected: hostGame === 'scribble' }}
                      onPress={() => setHostGame('scribble')}
                      style={[styles.gameTile, hostGame === 'scribble' && styles.gameTileSelected]}
                    >
                      <View style={styles.gameTileTop}>
                        <Text style={styles.gameTileGlyph}>✏️</Text>
                        <Text style={styles.gameTag}>LIVE</Text>
                      </View>
                      <Text style={styles.gameTileTitle}>Scribble</Text>
                      <Text style={styles.gameTileCaption}>2–10 players · Draw &amp; guess</Text>
                    </Pressable>
                  ) : (
                    <ComingSoonControl
                      label="Scribble"
                      description="Draw & guess"
                      available={featureAvailability.scribble}
                      appearance="chip"
                      style={styles.gameTileSoon}
                    />
                  )}
                  {featureAvailability.guessThePerson ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityState={{ selected: hostGame === 'guess_the_person' }}
                      onPress={() => setHostGame('guess_the_person')}
                      style={[styles.gameTile, hostGame === 'guess_the_person' && styles.gameTileSelected]}
                    >
                      <View style={styles.gameTileTop}>
                        <Text style={styles.gameTileGlyph}>🕵️</Text>
                        <Text style={styles.gameTag}>LIVE</Text>
                      </View>
                      <Text style={styles.gameTileTitle}>Guess the Person</Text>
                      <Text style={styles.gameTileCaption}>2 players · 24-face deduction</Text>
                    </Pressable>
                  ) : (
                    <ComingSoonControl
                      label="Guess the Person"
                      description="2P deduction"
                      available={featureAvailability.guessThePerson}
                      appearance="chip"
                      style={styles.gameTileSoon}
                    />
                  )}
                  {featureAvailability.darts ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityState={{ selected: hostGame === 'darts' }}
                      onPress={() => setHostGame('darts')}
                      style={[styles.gameTile, hostGame === 'darts' && styles.gameTileSelected]}
                    >
                      <View style={styles.gameTileTop}>
                        <Text style={styles.gameTileGlyph}>🎯</Text>
                        <Text style={styles.gameTag}>LIVE</Text>
                      </View>
                      <Text style={styles.gameTileTitle}>Darts</Text>
                      <Text style={styles.gameTileCaption}>2 players · 301 / 501 / High Score</Text>
                    </Pressable>
                  ) : (
                    <ComingSoonControl
                      label="Darts"
                      description="2P arcade"
                      available={featureAvailability.darts}
                      appearance="chip"
                      style={styles.gameTileSoon}
                    />
                  )}
                  {featureAvailability.truthOrDare ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityState={{ selected: hostGame === 'truth_or_dare' }}
                      onPress={() => {
                        setHostGame('truth_or_dare');
                        setHostAllowSpectators(false);
                      }}
                      style={[styles.gameTile, hostGame === 'truth_or_dare' && styles.gameTileSelected]}
                    >
                      <View style={styles.gameTileTop}>
                        <Text style={styles.gameTileGlyph}>🔥</Text>
                        <Text style={styles.gameTag}>LIVE</Text>
                      </View>
                      <Text style={styles.gameTileTitle}>Truth or Dare</Text>
                      <Text style={styles.gameTileCaption}>2–10 players · Light / Medium / Spicy</Text>
                    </Pressable>
                  ) : (
                    <ComingSoonControl
                      label="Truth or Dare"
                      description="Party game"
                      available={featureAvailability.truthOrDare}
                      appearance="chip"
                      style={styles.gameTileSoon}
                    />
                  )}
                  {featureAvailability.penFight ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityState={{ selected: hostGame === 'pen_fight' }}
                      onPress={() => setHostGame('pen_fight')}
                      style={[styles.gameTile, hostGame === 'pen_fight' && styles.gameTileSelected]}
                    >
                      <View style={styles.gameTileTop}>
                        <Text style={styles.gameTileGlyph}>🖊️</Text>
                        <Text style={styles.gameTag}>LIVE</Text>
                      </View>
                      <Text style={styles.gameTileTitle}>Pen Fight</Text>
                      <Text style={styles.gameTileCaption}>2–4 players · Best of 3 / 5</Text>
                    </Pressable>
                  ) : (
                    <ComingSoonControl
                      label="Pen Fight"
                      description="Desk physics"
                      available={featureAvailability.penFight}
                      appearance="chip"
                      style={styles.gameTileSoon}
                    />
                  )}
                  <ComingSoonControl
                    label="+ More"
                    description="Roadmap"
                    available={featureAvailability.moreGames}
                    appearance="chip"
                    style={styles.gameTileSoon}
                  />
                </ScrollView>

                <View style={styles.ruleDivider} />
                <View style={styles.roomSettingsHeading}>
                  <View style={styles.roomSettingsCopy}>
                    <Text style={styles.heading}>
                      {hostGame === 'uno'
                        ? 'UNO Room Settings'
                        : hostGame === 'carrom'
                          ? '3D Carrom Room Settings'
                          : hostGame === 'conversation_cards'
                            ? 'Conversation Cards Settings'
                            : hostGame === 'scribble'
                              ? 'Scribble Room Settings'
                              : hostGame === 'guess_the_person'
                                ? 'Guess the Person Settings'
                                : hostGame === 'darts'
                                  ? 'Darts Room Settings'
                                  : hostGame === 'truth_or_dare'
                                    ? 'Truth or Dare Settings'
                                    : hostGame === 'pen_fight'
                                      ? 'Pen Fight Room Settings'
                                      : '3D Ludo Room Settings'}
                    </Text>
                    <Text style={styles.muted}>Private invite-only room for your circle.</Text>
                  </View>
                  <Text style={styles.gameTag}>
                    {hostGame === 'uno'
                      ? 'UNO'
                      : hostGame === 'carrom'
                        ? '3D CARROM'
                        : hostGame === 'conversation_cards'
                          ? 'CONVERSATION'
                          : hostGame === 'scribble'
                            ? 'SCRIBBLE'
                            : hostGame === 'guess_the_person'
                              ? 'GUESS PERSON'
                              : hostGame === 'darts'
                                ? 'DARTS'
                                : hostGame === 'truth_or_dare'
                                  ? 'TRUTH OR DARE'
                                  : hostGame === 'pen_fight'
                                    ? 'PEN FIGHT'
                                    : '3D LUDO'}
                  </Text>
                </View>
                {hostGame === 'ludo' ? (
                  <>
                    <Text style={styles.optionLabel}>RULESET</Text>
                    <View style={styles.rulesRow}>
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => setHostRuleset('classic')}
                        style={[styles.ruleTile, hostRuleset === 'classic' && styles.ruleTileSelected]}
                      >
                        <Text style={styles.ruleTileTitle}>Classic</Text>
                      </Pressable>
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => setHostRuleset('quick_clash')}
                        style={[styles.ruleTile, hostRuleset === 'quick_clash' && styles.ruleTileSelected]}
                      >
                        <Text style={styles.ruleTileTitle}>Quick Clash</Text>
                      </Pressable>
                    </View>
                  </>
                ) : hostGame === 'carrom' ? (
                  <>
                    <Text style={styles.optionLabel}>RULESET</Text>
                    <View style={styles.rulesRow}>
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => setHostCarromRuleset('classic')}
                        style={[styles.ruleTile, hostCarromRuleset === 'classic' && styles.ruleTileSelected]}
                      >
                        <Text style={styles.ruleTileTitle}>Classic</Text>
                      </Pressable>
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => setHostCarromRuleset('freestyle')}
                        style={[styles.ruleTile, hostCarromRuleset === 'freestyle' && styles.ruleTileSelected]}
                      >
                        <Text style={styles.ruleTileTitle}>Freestyle</Text>
                      </Pressable>
                    </View>
                  </>
                ) : hostGame === 'conversation_cards' ? (
                  <>
                    <Text style={styles.optionLabel}>MODE</Text>
                    <View style={styles.rulesRow}>
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => setHostConversationCardsRuleset('group_discussion')}
                        style={[
                          styles.ruleTile,
                          hostConversationCardsRuleset === 'group_discussion' && styles.ruleTileSelected,
                        ]}
                      >
                        <Text style={styles.ruleTileTitle}>Group Discussion</Text>
                      </Pressable>
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => setHostConversationCardsRuleset('round_robin')}
                        style={[
                          styles.ruleTile,
                          hostConversationCardsRuleset === 'round_robin' && styles.ruleTileSelected,
                        ]}
                      >
                        <Text style={styles.ruleTileTitle}>Round Robin</Text>
                      </Pressable>
                    </View>
                    <QuestionPackSelector
                      selectedPack={hostPackId}
                      selectedIntensity={hostIntensity}
                      onSelectPack={setHostPackId}
                      onSelectIntensity={setHostIntensity}
                      compact
                    />
                  </>
                ) : hostGame === 'scribble' ? (
                  <>
                    <Text style={styles.optionLabel}>WORD PACK</Text>
                    <View style={styles.rulesRow}>
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => setHostScribbleRuleset('classic')}
                        style={[styles.ruleTile, hostScribbleRuleset === 'classic' && styles.ruleTileSelected]}
                      >
                        <Text style={styles.ruleTileTitle}>Classic</Text>
                      </Pressable>
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => setHostScribbleRuleset('indian_mix')}
                        style={[styles.ruleTile, hostScribbleRuleset === 'indian_mix' && styles.ruleTileSelected]}
                      >
                        <Text style={styles.ruleTileTitle}>Indian Mix</Text>
                      </Pressable>
                    </View>
                  </>
                ) : hostGame === 'darts' ? (
                  <>
                    <Text style={styles.optionLabel}>MODE</Text>
                    <View style={styles.rulesRow}>
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => setHostDartsRuleset('301')}
                        style={[styles.ruleTile, hostDartsRuleset === '301' && styles.ruleTileSelected]}
                      >
                        <Text style={styles.ruleTileTitle}>301</Text>
                      </Pressable>
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => setHostDartsRuleset('501')}
                        style={[styles.ruleTile, hostDartsRuleset === '501' && styles.ruleTileSelected]}
                      >
                        <Text style={styles.ruleTileTitle}>501</Text>
                      </Pressable>
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => setHostDartsRuleset('high_score')}
                        style={[styles.ruleTile, hostDartsRuleset === 'high_score' && styles.ruleTileSelected]}
                      >
                        <Text style={styles.ruleTileTitle}>High Score</Text>
                      </Pressable>
                    </View>
                  </>
                ) : hostGame === 'truth_or_dare' ? (
                  <>
                    <Text style={styles.optionLabel}>INTENSITY</Text>
                    <View style={styles.chips}>
                      {TRUTH_OR_DARE_INTENSITY_FILTERS.map((level) => (
                        <Chip
                          key={level}
                          label={level === 'all' ? 'All Mix' : level.charAt(0).toUpperCase() + level.slice(1)}
                          selected={hostTodIntensity === level}
                          onPress={() => setHostTodIntensity(level)}
                        />
                      ))}
                    </View>
                    <Text style={styles.note}>
                      Round Robin turns · Max 2 consecutive Truths · 2 Pass tokens per player.
                    </Text>
                  </>
                ) : hostGame === 'pen_fight' ? (
                  <>
                    <Text style={styles.optionLabel}>MODE</Text>
                    <View style={styles.rulesRow}>
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => setHostPenFightRuleset('best_of_3')}
                        style={[styles.ruleTile, hostPenFightRuleset === 'best_of_3' && styles.ruleTileSelected]}
                      >
                        <Text style={styles.ruleTileTitle}>Best of 3</Text>
                      </Pressable>
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => setHostPenFightRuleset('best_of_5')}
                        style={[styles.ruleTile, hostPenFightRuleset === 'best_of_5' && styles.ruleTileSelected]}
                      >
                        <Text style={styles.ruleTileTitle}>Best of 5</Text>
                      </Pressable>
                    </View>
                  </>
                ) : null}
                <Text style={styles.optionLabel}>VISIBILITY</Text>
                <View style={styles.chips}>
                  <Chip
                    label="Friends circle"
                    selected={hostVisibility === 'friends'}
                    onPress={() => setHostVisibility('friends')}
                  />
                  <Chip
                    label="Invite only"
                    selected={hostVisibility === 'invite_only'}
                    onPress={() => setHostVisibility('invite_only')}
                  />
                </View>
                <View style={styles.switchRow}>
                  <View style={styles.switchCopy}>
                    <Text style={styles.ruleTileTitle}>Allow spectators</Text>
                  </View>
                  <Switch
                    accessibilityLabel="Allow spectators"
                    value={hostAllowSpectators}
                    onValueChange={setHostAllowSpectators}
                    trackColor={{ false: colors.border, true: colors.gold }}
                    thumbColor={colors.text}
                  />
                </View>
                <Text style={styles.note}>
                  Player limit and turn timer are configured in the room lobby after creation.
                </Text>
                {!runtimeConfig.gameServerUrl ? (
                  <Text style={styles.error}>The room server is not configured for this build.</Text>
                ) : null}
                <Button onPress={() => void createRoom()} disabled={busy || !client || !session}>
                  Create Private Room
                </Button>
              </Card>
            </>
          ) : (
            <Card style={styles.card}>
              <Text style={styles.heading}>Join a friend's room</Text>
              <Text style={styles.muted}>Enter the room code your host shared with you.</Text>
              <TextInput
                value={code}
                onChangeText={setCode}
                autoCapitalize="characters"
                autoCorrect={false}
                maxLength={16}
                placeholder="ROOM CODE"
                placeholderTextColor={colors.textMuted}
                style={styles.codeInput}
                accessibilityLabel="Room code"
              />
              <Button
                variant="primary"
                onPress={() => void joinRoom(false)}
                disabled={busy || !client || !session || !code.trim()}
              >
                Join Room
              </Button>
              <Button
                variant="secondary"
                onPress={() => void joinRoom(true)}
                disabled={busy || !client || !session || !code.trim()}
              >
                Watch as Spectator
              </Button>
            </Card>
          )}
        </>
      ) : (
        <>
          <Card featured style={styles.roomCard}>
            <Text style={styles.optionLabel}>YOUR INVITE CODE</Text>
            <View style={styles.roomCodeBox}>
              <Text selectable style={styles.roomCode}>
                {room.roomId}
              </Text>
            </View>
            <Button
              variant="secondary"
              onPress={() =>
                void Share.share({
                  message: buildRoomShareMessage(room.roomId),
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
                {lobby.gameId === 'uno'
                  ? 'UNO (Royal Lounge)'
                  : lobby.gameId === 'carrom'
                    ? lobby.ruleset === 'freestyle'
                      ? 'Carrom · Freestyle'
                      : 'Carrom · Classic'
                    : lobby.gameId === 'conversation_cards'
                      ? `Conversation Cards · ${lobby.ruleset === 'round_robin' ? 'Round Robin' : 'Group Discussion'} · ${getConversationPackMeta(lobby.packId ?? 'deep_talks').title}`
                      : lobby.gameId === 'scribble'
                        ? lobby.ruleset === 'indian_mix'
                          ? 'Scribble · Indian Mix'
                          : 'Scribble · Classic'
                        : lobby.gameId === 'guess_the_person'
                          ? 'Guess the Person · Classic'
                          : lobby.gameId === 'darts'
                            ? `Darts · ${lobby.ruleset === 'high_score' ? 'High Score' : lobby.ruleset}`
                            : lobby.gameId === 'truth_or_dare'
                              ? `Truth or Dare · ${(lobby.todIntensity ?? 'light') === 'all' ? 'All Mix' : (lobby.todIntensity ?? 'light').charAt(0).toUpperCase() + (lobby.todIntensity ?? 'light').slice(1)}`
                              : lobby.gameId === 'pen_fight'
                                ? `Pen Fight · ${lobby.ruleset === 'best_of_5' ? 'Best of 5' : 'Best of 3'}`
                                : lobby.ruleset === 'quick_clash'
                                  ? 'Quick Clash (2 tokens)'
                                  : 'Classic (4 tokens)'}{' '}
                · {lobby.players.length} of {lobby.maxPlayers} players
                {lobby.gameId === 'conversation_cards' || lobby.gameId === 'truth_or_dare'
                  ? ''
                  : lobby.turnTimerSeconds === 0
                    ? ' · No turn timer'
                    : ` · ${lobby.turnTimerSeconds}s turns`}{' '}
                · {lobby.allowSpectators ? 'Spectators on' : 'Spectators off'}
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
                        {(lobby.gameId === 'uno' ||
                        lobby.gameId === 'conversation_cards' ||
                        lobby.gameId === 'scribble' ||
                        lobby.gameId === 'truth_or_dare'
                          ? ([2, 3, 4, 5, 6, 8, 10] as const)
                          : lobby.gameId === 'guess_the_person' || lobby.gameId === 'darts'
                            ? ([2] as const)
                            : lobby.gameId === 'carrom'
                              ? ([2, 4] as const)
                              : ([2, 3, 4] as const)
                        ).map((value) => (
                          <Chip
                            key={value}
                            label={String(value)}
                            selected={lobby.maxPlayers === value}
                            onPress={() =>
                              send({
                                type: 'set_options',
                                maxPlayers: value,
                                turnTimerSeconds: lobby.turnTimerSeconds,
                                ...(lobby.gameId === 'conversation_cards'
                                  ? {
                                      ruleset: lobby.ruleset,
                                      allowSpectators: lobby.allowSpectators,
                                      packId: lobby.packId ?? 'deep_talks',
                                      intensity: lobby.intensity ?? 'all',
                                    }
                                  : lobby.gameId === 'truth_or_dare'
                                    ? {
                                        ruleset: 'round_robin' as const,
                                        allowSpectators: lobby.allowSpectators,
                                        todIntensity: lobby.todIntensity ?? 'light',
                                      }
                                    : {}),
                              })
                            }
                          />
                        ))}
                      </View>
                      {lobby.gameId !== 'conversation_cards' && lobby.gameId !== 'truth_or_dare' ? (
                        <>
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
                        </>
                      ) : null}
                      {lobby.gameId === 'truth_or_dare' ? (
                        <>
                          <Text style={styles.optionLabel}>Intensity</Text>
                          <View style={styles.chips}>
                            {TRUTH_OR_DARE_INTENSITY_FILTERS.map((level) => (
                              <Chip
                                key={level}
                                label={level === 'all' ? 'All Mix' : level.charAt(0).toUpperCase() + level.slice(1)}
                                selected={(lobby.todIntensity ?? 'light') === level}
                                onPress={() =>
                                  send({
                                    type: 'set_options',
                                    maxPlayers: lobby.maxPlayers,
                                    turnTimerSeconds: 0,
                                    ruleset: 'round_robin',
                                    allowSpectators: lobby.allowSpectators,
                                    todIntensity: level,
                                  })
                                }
                              />
                            ))}
                          </View>
                        </>
                      ) : null}
                      {lobby.gameId === 'conversation_cards' ? (
                        <>
                          <Text style={styles.optionLabel}>Mode</Text>
                          <View style={styles.chips}>
                            <Chip
                              label="Group Discussion"
                              selected={lobby.ruleset === 'group_discussion'}
                              onPress={() =>
                                send({
                                  type: 'set_options',
                                  maxPlayers: lobby.maxPlayers,
                                  turnTimerSeconds: 0,
                                  ruleset: 'group_discussion',
                                  allowSpectators: lobby.allowSpectators,
                                  packId: lobby.packId ?? 'deep_talks',
                                  intensity: lobby.intensity ?? 'all',
                                })
                              }
                            />
                            <Chip
                              label="Round Robin"
                              selected={lobby.ruleset === 'round_robin'}
                              onPress={() =>
                                send({
                                  type: 'set_options',
                                  maxPlayers: lobby.maxPlayers,
                                  turnTimerSeconds: 0,
                                  ruleset: 'round_robin',
                                  allowSpectators: lobby.allowSpectators,
                                  packId: lobby.packId ?? 'deep_talks',
                                  intensity: lobby.intensity ?? 'all',
                                })
                              }
                            />
                          </View>
                          <QuestionPackSelector
                            selectedPack={lobby.packId ?? 'deep_talks'}
                            selectedIntensity={lobby.intensity ?? 'all'}
                            onSelectPack={(nextPack) =>
                              send({
                                type: 'set_options',
                                maxPlayers: lobby.maxPlayers,
                                turnTimerSeconds: 0,
                                ruleset: lobby.ruleset,
                                allowSpectators: lobby.allowSpectators,
                                packId: nextPack,
                                intensity: lobby.intensity ?? 'all',
                              })
                            }
                            onSelectIntensity={(nextIntensity) =>
                              send({
                                type: 'set_options',
                                maxPlayers: lobby.maxPlayers,
                                turnTimerSeconds: 0,
                                ruleset: lobby.ruleset,
                                allowSpectators: lobby.allowSpectators,
                                packId: lobby.packId ?? 'deep_talks',
                                intensity: nextIntensity,
                              })
                            }
                            compact
                          />
                        </>
                      ) : null}
                      {lobby.gameId === 'scribble' ? (
                        <>
                          <Text style={styles.optionLabel}>Word Pack</Text>
                          <View style={styles.chips}>
                            <Chip
                              label="Classic"
                              selected={lobby.ruleset === 'classic'}
                              onPress={() =>
                                send({
                                  type: 'set_options',
                                  maxPlayers: lobby.maxPlayers,
                                  turnTimerSeconds: lobby.turnTimerSeconds,
                                  ruleset: 'classic',
                                  allowSpectators: lobby.allowSpectators,
                                })
                              }
                            />
                            <Chip
                              label="Indian Mix"
                              selected={lobby.ruleset === 'indian_mix'}
                              onPress={() =>
                                send({
                                  type: 'set_options',
                                  maxPlayers: lobby.maxPlayers,
                                  turnTimerSeconds: lobby.turnTimerSeconds,
                                  ruleset: 'indian_mix',
                                  allowSpectators: lobby.allowSpectators,
                                })
                              }
                            />
                          </View>
                        </>
                      ) : null}
                      {lobby.gameId === 'pen_fight' ? (
                        <>
                          <Text style={styles.optionLabel}>Pen Fight Mode</Text>
                          <View style={styles.chips}>
                            {(['best_of_3', 'best_of_5'] as const).map((mode) => (
                              <Chip
                                key={mode}
                                label={mode === 'best_of_5' ? 'Best of 5' : 'Best of 3'}
                                selected={lobby.ruleset === mode}
                                onPress={() =>
                                  send({
                                    type: 'set_options',
                                    maxPlayers: lobby.maxPlayers,
                                    turnTimerSeconds: lobby.turnTimerSeconds,
                                    ruleset: mode,
                                    allowSpectators: lobby.allowSpectators,
                                  })
                                }
                              />
                            ))}
                          </View>
                        </>
                      ) : null}
                      {lobby.gameId === 'darts' ? (
                        <>
                          <Text style={styles.optionLabel}>Darts Mode</Text>
                          <View style={styles.chips}>
                            {(['301', '501', 'high_score'] as const).map((mode) => (
                              <Chip
                                key={mode}
                                label={mode === 'high_score' ? 'High Score' : mode}
                                selected={lobby.ruleset === mode}
                                onPress={() =>
                                  send({
                                    type: 'set_options',
                                    maxPlayers: 2,
                                    turnTimerSeconds: lobby.turnTimerSeconds,
                                    ruleset: mode,
                                    allowSpectators: lobby.allowSpectators,
                                  })
                                }
                              />
                            ))}
                          </View>
                        </>
                      ) : null}
                      {lobby.gameId === 'ludo' || lobby.gameId === 'carrom' ? (
                        <>
                          <Text style={styles.optionLabel}>Ruleset</Text>
                          <View style={styles.chips}>
                            <Chip
                              label="Classic"
                              selected={lobby.ruleset === 'classic'}
                              onPress={() =>
                                send({
                                  type: 'set_options',
                                  maxPlayers: lobby.maxPlayers,
                                  turnTimerSeconds: lobby.turnTimerSeconds,
                                  ruleset: 'classic',
                                  allowSpectators: lobby.allowSpectators,
                                })
                              }
                            />
                            {lobby.gameId === 'carrom' ? (
                              <Chip
                                label="Freestyle"
                                selected={lobby.ruleset === 'freestyle'}
                                onPress={() =>
                                  send({
                                    type: 'set_options',
                                    maxPlayers: lobby.maxPlayers,
                                    turnTimerSeconds: lobby.turnTimerSeconds,
                                    ruleset: 'freestyle',
                                    allowSpectators: lobby.allowSpectators,
                                  })
                                }
                              />
                            ) : (
                              <Chip
                                label="Quick Clash"
                                selected={lobby.ruleset === 'quick_clash'}
                                onPress={() =>
                                  send({
                                    type: 'set_options',
                                    maxPlayers: lobby.maxPlayers,
                                    turnTimerSeconds: lobby.turnTimerSeconds,
                                    ruleset: 'quick_clash',
                                    allowSpectators: lobby.allowSpectators,
                                  })
                                }
                              />
                            )}
                          </View>
                        </>
                      ) : null}
                      <Text style={styles.optionLabel}>Spectators</Text>
                      <View style={styles.chips}>
                        <Chip
                          label="Allowed"
                          selected={lobby.allowSpectators}
                          onPress={() =>
                            send({
                              type: 'set_options',
                              maxPlayers: lobby.maxPlayers,
                              turnTimerSeconds: lobby.turnTimerSeconds,
                              ruleset: lobby.ruleset,
                              allowSpectators: true,
                              ...(lobby.gameId === 'conversation_cards'
                                ? { packId: lobby.packId ?? 'deep_talks', intensity: lobby.intensity ?? 'all' }
                                : lobby.gameId === 'truth_or_dare'
                                  ? { todIntensity: lobby.todIntensity ?? 'light' }
                                  : {}),
                            })
                          }
                        />
                        <Chip
                          label="Disabled"
                          selected={!lobby.allowSpectators}
                          onPress={() =>
                            send({
                              type: 'set_options',
                              maxPlayers: lobby.maxPlayers,
                              turnTimerSeconds: lobby.turnTimerSeconds,
                              ruleset: lobby.ruleset,
                              allowSpectators: false,
                              ...(lobby.gameId === 'conversation_cards'
                                ? { packId: lobby.packId ?? 'deep_talks', intensity: lobby.intensity ?? 'all' }
                                : lobby.gameId === 'truth_or_dare'
                                  ? { todIntensity: lobby.todIntensity ?? 'light' }
                                  : {}),
                            })
                          }
                        />
                      </View>
                      {lobby.gameId === 'carrom' && lobby.players.length === 3 ? (
                        <Text style={styles.note}>Carrom requires 2 (1v1) or 4 (2v2) players to start.</Text>
                      ) : null}
                      <Button onPress={() => send({ type: 'start' })} disabled={!canStart}>
                        {lobby.gameId === 'uno'
                          ? 'Start UNO'
                          : lobby.gameId === 'carrom'
                            ? 'Start Carrom'
                            : lobby.gameId === 'conversation_cards'
                              ? 'Start Conversation'
                              : lobby.gameId === 'scribble'
                                ? 'Start Scribble'
                                : lobby.gameId === 'guess_the_person'
                                  ? 'Start Guess the Person'
                                  : lobby.gameId === 'darts'
                                    ? 'Start Darts'
                                    : lobby.gameId === 'truth_or_dare'
                                      ? 'Start Truth or Dare'
                                      : lobby.gameId === 'pen_fight'
                                        ? 'Start Pen Fight'
                                        : 'Start Ludo'}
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
          {lobby && lobby.phase !== 'lobby' && game && !gameScreenVisible ? (
            <Button variant="secondary" onPress={() => setGameScreenVisible(true)}>
              Return to match
            </Button>
          ) : null}
        </>
      )}

      {room && lobby && lobby.phase !== 'lobby' && game && game.gameId === 'uno' ? (
        <UnoGameScreen
          visible={gameScreenVisible}
          game={game}
          lobby={lobby}
          turnTimer={turnTimer}
          currentUserId={session?.user.id ?? ''}
          spectator={spectator}
          chatMessages={chatMessages}
          unreadChatCount={unreadChatCount}
          mutedUserIds={mutedUserIds}
          latestReaction={latestReaction}
          latestSticker={latestSticker}
          stickerHistory={stickerHistory}
          latestInteraction={latestInteraction}
          socialError={socialError}
          onChatRead={() => setUnreadChatCount(0)}
          onRequestVoiceToken={() => room.requestVoiceToken()}
          onSendChat={(text) => {
            const sent = send({ type: 'send_chat', text });
            if (!sent) {
              setSocialError('Reconnecting to room… Your message was not sent yet. Try again in a moment.');
              return false;
            }
            if (hapticsEnabledRef.current) void tapFeedback();
            return true;
          }}
          onSendReaction={(emoji) => {
            send({ type: 'send_reaction', emoji });
            if (hapticsEnabledRef.current) void tapFeedback();
          }}
          onSendSticker={(stickerId) => {
            send({ type: 'send_sticker', stickerId });
            if (hapticsEnabledRef.current) void tapFeedback();
          }}
          onSendInteraction={(targetPlayerId, interaction) => {
            send({ type: 'send_interaction', targetPlayerId, interaction });
            if (hapticsEnabledRef.current) void tapFeedback();
          }}
          onMuteUser={(targetUserId, muted) => {
            setMutedUserIds((current) =>
              muted ? [...new Set([...current, targetUserId])] : current.filter((id) => id !== targetUserId),
            );
            send({ type: 'set_mute', targetUserId, muted });
            if (hapticsEnabledRef.current) void tapFeedback();
          }}
          onBlockUser={(targetUserId, blocked) => {
            const activeRoom = roomRef.current;
            if (!activeRoom) return Promise.reject(new Error('The room connection is no longer active.'));
            return activeRoom.setBlockedUser(targetUserId, blocked).then(() => {
              if (hapticsEnabledRef.current) void tapFeedback();
            });
          }}
          onCheckBlockedUser={(targetUserId) => {
            const activeRoom = roomRef.current;
            return activeRoom
              ? activeRoom.isBlockedUser(targetUserId)
              : Promise.reject(new Error('The room connection is no longer active.'));
          }}
          soundEnabled={soundEnabled}
          hapticsEnabled={hapticsEnabled}
          onToggleSound={() => setSoundEnabled((enabled) => !enabled)}
          onToggleHaptics={() => setHapticsEnabled((enabled) => !enabled)}
          onPlayCard={(cardId: string, chosenColor?: UnoColor) => {
            const sent = send({
              type: 'game_action',
              action: { type: 'play_card', cardId, ...(chosenColor ? { chosenColor } : {}) },
            });
            if (!sent) {
              setSocialError('Reconnecting to room… Tap your card again in a moment.');
              return false;
            }
            if (hapticsEnabledRef.current) void tapFeedback();
            return true;
          }}
          onDrawCard={() => {
            const sent = send({ type: 'game_action', action: { type: 'draw_card' } });
            if (!sent) {
              setSocialError('Reconnecting to room… Tap the deck again in a moment.');
              return false;
            }
            if (hapticsEnabledRef.current) void tapFeedback();
            return true;
          }}
          onPassTurn={() => {
            const sent = send({ type: 'game_action', action: { type: 'pass_turn' } });
            if (!sent) {
              setSocialError('Reconnecting to room… Tap Pass again in a moment.');
              return false;
            }
            if (hapticsEnabledRef.current) void tapFeedback();
            return true;
          }}
          onExit={() => void leaveRoom()}
        />
      ) : null}

      {room && lobby && lobby.phase !== 'lobby' && game && game.gameId === 'carrom' ? (
        <CarromGameScreen
          visible={gameScreenVisible}
          game={game}
          lobby={lobby}
          turnTimer={turnTimer}
          currentUserId={session?.user.id ?? ''}
          spectator={spectator}
          chatMessages={chatMessages}
          unreadChatCount={unreadChatCount}
          mutedUserIds={mutedUserIds}
          latestReaction={latestReaction}
          latestSticker={latestSticker}
          socialError={socialError}
          onChatRead={() => setUnreadChatCount(0)}
          onRequestVoiceToken={() => room.requestVoiceToken()}
          onSendChat={(text) => {
            const sent = send({ type: 'send_chat', text });
            if (!sent) {
              setSocialError('Reconnecting to room… Your message was not sent yet. Try again in a moment.');
              return false;
            }
            if (hapticsEnabledRef.current) void tapFeedback();
            return true;
          }}
          onSendReaction={(emoji) => {
            send({ type: 'send_reaction', emoji });
            if (hapticsEnabledRef.current) void tapFeedback();
          }}
          onSendSticker={(stickerId) => {
            send({ type: 'send_sticker', stickerId });
            if (hapticsEnabledRef.current) void tapFeedback();
          }}
          soundEnabled={soundEnabled}
          hapticsEnabled={hapticsEnabled}
          onToggleSound={() => setSoundEnabled((enabled) => !enabled)}
          onToggleHaptics={() => setHapticsEnabled((enabled) => !enabled)}
          onShoot={(strikerPos: number, angle: number, power: number) => {
            const sent = send({
              type: 'game_action',
              action: { type: 'shoot', strikerPos, angle, power },
            });
            if (!sent) {
              setSocialError('Reconnecting to room… Try your shot again in a moment.');
              return false;
            }
            playGameSound('carrom_strike');
            if (hapticsEnabledRef.current) void confirmFeedback();
            return true;
          }}
          onExit={() => void leaveRoom()}
        />
      ) : null}

      {room && lobby && lobby.phase !== 'lobby' && game && game.gameId === 'conversation_cards' ? (
        <ConversationCardsScreen
          visible={gameScreenVisible}
          game={game}
          lobby={lobby}
          currentUserId={session?.user.id ?? ''}
          spectator={spectator}
          chatMessages={chatMessages}
          unreadChatCount={unreadChatCount}
          mutedUserIds={mutedUserIds}
          latestReaction={latestReaction}
          latestSticker={latestSticker}
          socialError={socialError}
          onChatRead={() => setUnreadChatCount(0)}
          onRequestVoiceToken={() => room.requestVoiceToken()}
          onSendChat={(text) => {
            const sent = send({ type: 'send_chat', text });
            if (!sent) {
              setSocialError('Reconnecting to room… Your message was not sent yet. Try again in a moment.');
              return false;
            }
            if (hapticsEnabledRef.current) void tapFeedback();
            return true;
          }}
          onSendReaction={(emoji) => {
            send({ type: 'send_reaction', emoji });
            if (hapticsEnabledRef.current) void tapFeedback();
          }}
          onSendSticker={(stickerId) => {
            send({ type: 'send_sticker', stickerId });
            if (hapticsEnabledRef.current) void tapFeedback();
          }}
          soundEnabled={soundEnabled}
          hapticsEnabled={hapticsEnabled}
          onToggleSound={() => setSoundEnabled((enabled) => !enabled)}
          onToggleHaptics={() => setHapticsEnabled((enabled) => !enabled)}
          onSubmitAnswer={(text: string, expectedCardId?: string) => {
            const sent = send({
              type: 'game_action',
              action: { type: 'submit_answer', text, ...(expectedCardId ? { expectedCardId } : {}) },
            });
            if (!sent) {
              setSocialError('Reconnecting to room… Your answer was not submitted yet. Try again in a moment.');
              return false;
            }
            if (hapticsEnabledRef.current) void tapFeedback();
            return true;
          }}
          onMarkSpoken={(expectedCardId?: string) => {
            const sent = send({
              type: 'game_action',
              action: { type: 'mark_spoken', ...(expectedCardId ? { expectedCardId } : {}) },
            });
            if (!sent) {
              setSocialError('Reconnecting to room… Try marking done speaking again in a moment.');
              return false;
            }
            if (hapticsEnabledRef.current) void tapFeedback();
            return true;
          }}
          onSetBlindReveal={(enabled: boolean) => {
            const sent = send({
              type: 'game_action',
              action: { type: 'set_blind_reveal', enabled },
            });
            if (!sent) {
              setSocialError('Reconnecting to room… Try changing Blind Reveal again in a moment.');
              return false;
            }
            if (hapticsEnabledRef.current) void tapFeedback();
            return true;
          }}
          onNextCard={(expectedCardId?: string, force?: boolean) => {
            const sent = send({
              type: 'game_action',
              action: {
                type: 'next_card',
                ...(expectedCardId ? { expectedCardId } : {}),
                ...(force ? { force: true } : {}),
              },
            });
            if (!sent) {
              setSocialError('Reconnecting to room… Try moving to the next card again in a moment.');
              return false;
            }
            if (hapticsEnabledRef.current) void tapFeedback();
            return true;
          }}
          onSkipCard={(expectedCardId?: string) => {
            const sent = send({
              type: 'game_action',
              action: { type: 'skip_card', ...(expectedCardId ? { expectedCardId } : {}) },
            });
            if (!sent) {
              setSocialError('Reconnecting to room… Try skipping again in a moment.');
              return false;
            }
            if (hapticsEnabledRef.current) void tapFeedback();
            return true;
          }}
          onChangePack={(packId: ConversationPackId, intensity: ConversationIntensityFilter) => {
            const sent = send({
              type: 'game_action',
              action: { type: 'change_pack', packId, intensity },
            });
            if (!sent) {
              setSocialError('Reconnecting to room… Try switching packs again in a moment.');
              return false;
            }
            if (hapticsEnabledRef.current) void tapFeedback();
            return true;
          }}
          onEndSession={() => {
            const sent = send({
              type: 'game_action',
              action: { type: 'end_session' },
            });
            if (!sent) {
              setSocialError('Reconnecting to room… Try ending the session again in a moment.');
              return false;
            }
            if (hapticsEnabledRef.current) void confirmFeedback();
            return true;
          }}
          onExit={() => void leaveRoom()}
        />
      ) : null}

      {room && lobby && lobby.phase !== 'lobby' && game && game.gameId === 'scribble' ? (
        <ScribbleGameScreen
          visible={gameScreenVisible}
          game={game}
          lobby={lobby}
          turnTimer={turnTimer}
          currentUserId={session?.user.id ?? ''}
          spectator={spectator}
          chatMessages={chatMessages}
          unreadChatCount={unreadChatCount}
          mutedUserIds={mutedUserIds}
          latestReaction={latestReaction}
          latestSticker={latestSticker}
          socialError={socialError}
          onChatRead={() => setUnreadChatCount(0)}
          onRequestVoiceToken={() => room.requestVoiceToken()}
          onSendChat={(text) => {
            const sent = send({ type: 'send_chat', text });
            if (!sent) {
              setSocialError('Reconnecting to room… Your message was not sent yet. Try again in a moment.');
              return false;
            }
            if (hapticsEnabledRef.current) void tapFeedback();
            return true;
          }}
          onSendReaction={(emoji) => {
            send({ type: 'send_reaction', emoji });
            if (hapticsEnabledRef.current) void tapFeedback();
          }}
          onSendSticker={(stickerId) => {
            send({ type: 'send_sticker', stickerId });
            if (hapticsEnabledRef.current) void tapFeedback();
          }}
          soundEnabled={soundEnabled}
          hapticsEnabled={hapticsEnabled}
          onToggleSound={() => setSoundEnabled((enabled) => !enabled)}
          onToggleHaptics={() => setHapticsEnabled((enabled) => !enabled)}
          onChooseWord={(wordIndex: number) => {
            const sent = send({ type: 'game_action', action: { type: 'choose_word', wordIndex } });
            if (!sent) {
              setSocialError('Reconnecting to room… Try choosing your word again in a moment.');
              return false;
            }
            if (hapticsEnabledRef.current) void confirmFeedback();
            return true;
          }}
          onCommitStroke={(stroke: ScribbleStroke) => {
            const sent = send({ type: 'game_action', action: { type: 'draw_stroke', stroke } });
            if (!sent) {
              setSocialError('Reconnecting to room… That stroke was not synced yet.');
              return false;
            }
            return true;
          }}
          onUndoStroke={() => {
            const sent = send({ type: 'game_action', action: { type: 'undo_stroke' } });
            if (!sent) return false;
            if (hapticsEnabledRef.current) void tapFeedback();
            return true;
          }}
          onClearCanvas={() => {
            const sent = send({ type: 'game_action', action: { type: 'clear_canvas' } });
            if (!sent) return false;
            if (hapticsEnabledRef.current) void tapFeedback();
            return true;
          }}
          onSubmitGuess={(text: string) => {
            const sent = send({ type: 'game_action', action: { type: 'submit_guess', text } });
            if (!sent) {
              setSocialError('Reconnecting to room… Your guess was not sent yet.');
              return false;
            }
            if (hapticsEnabledRef.current) void tapFeedback();
            return true;
          }}
          onAdvanceTurn={() => {
            const sent = send({ type: 'game_action', action: { type: 'advance_turn' } });
            if (!sent) return false;
            if (hapticsEnabledRef.current) void tapFeedback();
            return true;
          }}
          onExit={() => void leaveRoom()}
        />
      ) : null}

      {room && lobby && lobby.phase !== 'lobby' && game && game.gameId === 'guess_the_person' ? (
        <GuessThePersonGameScreen
          visible={gameScreenVisible}
          game={game}
          lobby={lobby}
          turnTimer={turnTimer}
          currentUserId={session?.user.id ?? ''}
          spectator={spectator}
          chatMessages={chatMessages}
          unreadChatCount={unreadChatCount}
          mutedUserIds={mutedUserIds}
          latestReaction={latestReaction}
          latestSticker={latestSticker}
          socialError={socialError}
          onChatRead={() => setUnreadChatCount(0)}
          onRequestVoiceToken={() => room.requestVoiceToken()}
          onSendChat={(text) => {
            const sent = send({ type: 'send_chat', text });
            if (!sent) {
              setSocialError('Reconnecting to room… Your message was not sent yet. Try again in a moment.');
              return false;
            }
            if (hapticsEnabledRef.current) void tapFeedback();
            return true;
          }}
          onSendReaction={(emoji) => {
            send({ type: 'send_reaction', emoji });
            if (hapticsEnabledRef.current) void tapFeedback();
          }}
          onSendSticker={(stickerId) => {
            send({ type: 'send_sticker', stickerId });
            if (hapticsEnabledRef.current) void tapFeedback();
          }}
          soundEnabled={soundEnabled}
          hapticsEnabled={hapticsEnabled}
          onToggleSound={() => setSoundEnabled((enabled) => !enabled)}
          onToggleHaptics={() => setHapticsEnabled((enabled) => !enabled)}
          onSelectSecret={(characterId: string) => {
            const sent = send({ type: 'game_action', action: { type: 'select_secret', characterId } });
            if (!sent) return false;
            if (hapticsEnabledRef.current) void confirmFeedback();
            return true;
          }}
          onAskQuestion={(text: string) => {
            const sent = send({ type: 'game_action', action: { type: 'ask_question', text } });
            if (!sent) {
              setSocialError('Reconnecting to room… Your question was not sent yet.');
              return false;
            }
            if (hapticsEnabledRef.current) void tapFeedback();
            return true;
          }}
          onAnswerQuestion={(answer: 'yes' | 'no') => {
            const sent = send({ type: 'game_action', action: { type: 'answer_question', answer } });
            if (!sent) return false;
            if (hapticsEnabledRef.current) void confirmFeedback();
            return true;
          }}
          onToggleFlip={(characterId: string) => {
            const sent = send({ type: 'game_action', action: { type: 'toggle_flip', characterId } });
            if (!sent) return false;
            if (hapticsEnabledRef.current) void tapFeedback();
            return true;
          }}
          onGuessPerson={(characterId: string) => {
            const sent = send({ type: 'game_action', action: { type: 'guess_person', characterId } });
            if (!sent) return false;
            if (hapticsEnabledRef.current) void confirmFeedback();
            return true;
          }}
          onExit={() => void leaveRoom()}
        />
      ) : null}

      {room && lobby && lobby.phase !== 'lobby' && game && game.gameId === 'darts' ? (
        <DartsGameScreen
          visible={gameScreenVisible}
          game={game}
          lobby={lobby}
          turnTimer={turnTimer}
          currentUserId={session?.user.id ?? ''}
          spectator={spectator}
          chatMessages={chatMessages}
          unreadChatCount={unreadChatCount}
          mutedUserIds={mutedUserIds}
          latestReaction={latestReaction}
          latestSticker={latestSticker}
          socialError={socialError}
          onChatRead={() => setUnreadChatCount(0)}
          onRequestVoiceToken={() => room.requestVoiceToken()}
          onSendChat={(text) => {
            const sent = send({ type: 'send_chat', text });
            if (!sent) {
              setSocialError('Reconnecting to room… Your message was not sent yet. Try again in a moment.');
              return false;
            }
            if (hapticsEnabledRef.current) void tapFeedback();
            return true;
          }}
          onSendReaction={(emoji) => {
            send({ type: 'send_reaction', emoji });
            if (hapticsEnabledRef.current) void tapFeedback();
          }}
          onSendSticker={(stickerId) => {
            send({ type: 'send_sticker', stickerId });
            if (hapticsEnabledRef.current) void tapFeedback();
          }}
          soundEnabled={soundEnabled}
          hapticsEnabled={hapticsEnabled}
          onToggleSound={() => setSoundEnabled((enabled) => !enabled)}
          onToggleHaptics={() => setHapticsEnabled((enabled) => !enabled)}
          onThrowDart={(aimX: number, aimY: number, accuracy: number) => {
            const sent = send({ type: 'game_action', action: { type: 'throw_dart', aimX, aimY, accuracy } });
            if (!sent) {
              setSocialError('Reconnecting to room… Your throw was not sent yet.');
              return false;
            }
            if (hapticsEnabledRef.current) void confirmFeedback();
            return true;
          }}
          onExit={() => void leaveRoom()}
        />
      ) : null}

      {room && lobby && lobby.phase !== 'lobby' && game && game.gameId === 'pen_fight' ? (
        <PenFightGameScreen
          visible={gameScreenVisible}
          game={game}
          lobby={lobby}
          turnTimer={turnTimer}
          currentUserId={session?.user.id ?? ''}
          spectator={spectator}
          chatMessages={chatMessages}
          unreadChatCount={unreadChatCount}
          mutedUserIds={mutedUserIds}
          latestReaction={latestReaction}
          latestSticker={latestSticker}
          socialError={socialError}
          onChatRead={() => setUnreadChatCount(0)}
          onRequestVoiceToken={() => room.requestVoiceToken()}
          onSendChat={(text) => {
            const sent = send({ type: 'send_chat', text });
            if (!sent) {
              setSocialError('Reconnecting to room… Your message was not sent yet. Try again in a moment.');
              return false;
            }
            if (hapticsEnabledRef.current) void tapFeedback();
            return true;
          }}
          onSendReaction={(emoji) => {
            send({ type: 'send_reaction', emoji });
            if (hapticsEnabledRef.current) void tapFeedback();
          }}
          onSendSticker={(stickerId) => {
            send({ type: 'send_sticker', stickerId });
            if (hapticsEnabledRef.current) void tapFeedback();
          }}
          soundEnabled={soundEnabled}
          hapticsEnabled={hapticsEnabled}
          onToggleSound={() => setSoundEnabled((enabled) => !enabled)}
          onToggleHaptics={() => setHapticsEnabled((enabled) => !enabled)}
          onFlickPen={(contactOffset: number, angle: number, power: number) => {
            const sent = send({
              type: 'game_action',
              action: { type: 'flick_pen', contactOffset, angle, power },
            });
            if (!sent) {
              setSocialError('Reconnecting to room… Your flick was not sent yet.');
              return false;
            }
            if (hapticsEnabledRef.current) void confirmFeedback();
            return true;
          }}
          onSelectPenSkin={(skin: PenFightSkin) => {
            const sent = send({ type: 'game_action', action: { type: 'select_pen_skin', skin } });
            if (!sent) {
              setSocialError('Reconnecting to room… Your pen style change was not sent yet.');
              return false;
            }
            if (hapticsEnabledRef.current) void tapFeedback();
            return true;
          }}
          onExit={() => void leaveRoom()}
        />
      ) : null}

      {room && lobby && lobby.phase !== 'lobby' && game && game.gameId === 'truth_or_dare' ? (
        <TruthOrDareScreen
          visible={gameScreenVisible}
          game={game}
          lobby={lobby}
          currentUserId={session?.user.id ?? ''}
          spectator={spectator}
          chatMessages={chatMessages}
          unreadChatCount={unreadChatCount}
          mutedUserIds={mutedUserIds}
          latestReaction={latestReaction}
          latestSticker={latestSticker}
          socialError={socialError}
          onChatRead={() => setUnreadChatCount(0)}
          onRequestVoiceToken={() => room.requestVoiceToken()}
          onSendChat={(text) => {
            const sent = send({ type: 'send_chat', text });
            if (!sent) {
              setSocialError('Reconnecting to room… Your message was not sent yet. Try again in a moment.');
              return false;
            }
            if (hapticsEnabledRef.current) void tapFeedback();
            return true;
          }}
          onSendReaction={(emoji) => {
            send({ type: 'send_reaction', emoji });
            if (hapticsEnabledRef.current) void tapFeedback();
          }}
          onSendSticker={(stickerId) => {
            send({ type: 'send_sticker', stickerId });
            if (hapticsEnabledRef.current) void tapFeedback();
          }}
          soundEnabled={soundEnabled}
          hapticsEnabled={hapticsEnabled}
          onToggleSound={() => setSoundEnabled((enabled) => !enabled)}
          onToggleHaptics={() => setHapticsEnabled((enabled) => !enabled)}
          onChoosePromptType={(promptType: TruthOrDarePromptType) => {
            const sent = send({ type: 'game_action', action: { type: 'choose_prompt_type', promptType } });
            if (!sent) {
              setSocialError('Reconnecting to room… Try choosing Truth or Dare again in a moment.');
              return false;
            }
            if (hapticsEnabledRef.current) void tapFeedback();
            return true;
          }}
          onSubmitAnswer={(text: string, expectedPromptId?: string) => {
            const sent = send({
              type: 'game_action',
              action: { type: 'submit_answer', text, ...(expectedPromptId ? { expectedPromptId } : {}) },
            });
            if (!sent) {
              setSocialError('Reconnecting to room… Your response was not submitted yet.');
              return false;
            }
            if (hapticsEnabledRef.current) void tapFeedback();
            return true;
          }}
          onMarkSpoken={(expectedPromptId?: string) => {
            const sent = send({
              type: 'game_action',
              action: { type: 'mark_spoken', ...(expectedPromptId ? { expectedPromptId } : {}) },
            });
            if (!sent) {
              setSocialError('Reconnecting to room… Try marking done speaking again in a moment.');
              return false;
            }
            if (hapticsEnabledRef.current) void tapFeedback();
            return true;
          }}
          onConfirmCompleted={(expectedPromptId?: string, force?: boolean) => {
            const sent = send({
              type: 'game_action',
              action: {
                type: 'confirm_completed',
                ...(expectedPromptId ? { expectedPromptId } : {}),
                ...(force ? { force: true } : {}),
              },
            });
            if (!sent) {
              setSocialError('Reconnecting to room… Try confirming completion again in a moment.');
              return false;
            }
            if (hapticsEnabledRef.current) void confirmFeedback();
            return true;
          }}
          onPassPrompt={(expectedPromptId?: string) => {
            const sent = send({
              type: 'game_action',
              action: { type: 'pass_prompt', ...(expectedPromptId ? { expectedPromptId } : {}) },
            });
            if (!sent) {
              setSocialError('Reconnecting to room… Try passing again in a moment.');
              return false;
            }
            if (hapticsEnabledRef.current) void tapFeedback();
            return true;
          }}
          onAddCustomPrompt={(promptType: TruthOrDarePromptType, intensity: TruthOrDareIntensity, text: string) => {
            const sent = send({
              type: 'game_action',
              action: { type: 'add_custom_prompt', promptType, intensity, text },
            });
            if (!sent) {
              setSocialError('Reconnecting to room… Your custom prompt was not added yet.');
              return false;
            }
            if (hapticsEnabledRef.current) void confirmFeedback();
            return true;
          }}
          onSetIntensity={(intensity: TruthOrDareIntensityFilter) => {
            const sent = send({ type: 'game_action', action: { type: 'set_tod_intensity', intensity } });
            if (!sent) {
              setSocialError('Reconnecting to room… Try changing intensity again in a moment.');
              return false;
            }
            if (hapticsEnabledRef.current) void tapFeedback();
            return true;
          }}
          onEndSession={() => {
            const sent = send({ type: 'game_action', action: { type: 'end_session' } });
            if (!sent) {
              setSocialError('Reconnecting to room… Try ending the session again in a moment.');
              return false;
            }
            if (hapticsEnabledRef.current) void confirmFeedback();
            return true;
          }}
          onExit={() => void leaveRoom()}
        />
      ) : null}

      {room && lobby && lobby.phase !== 'lobby' && game && game.gameId === 'ludo' ? (
        <LudoGameScreen
          visible={gameScreenVisible}
          game={game}
          lobby={lobby}
          turnTimer={turnTimer}
          diceRollSequence={diceRollSequence}
          lastDiceRoll={lastDiceRoll}
          currentUserId={session?.user.id ?? ''}
          spectator={spectator}
          chatMessages={chatMessages}
          unreadChatCount={unreadChatCount}
          mutedUserIds={mutedUserIds}
          latestReaction={latestReaction}
          latestSticker={latestSticker}
          stickerHistory={stickerHistory}
          latestInteraction={latestInteraction}
          socialError={socialError}
          onChatRead={() => setUnreadChatCount(0)}
          onRequestVoiceToken={() => room.requestVoiceToken()}
          onSendChat={(text) => {
            const sent = send({ type: 'send_chat', text });
            if (!sent) {
              setSocialError('Reconnecting to room… Your message was not sent yet. Try again in a moment.');
              return false;
            }
            if (hapticsEnabledRef.current) void tapFeedback();
            return true;
          }}
          onSendReaction={(emoji) => {
            send({ type: 'send_reaction', emoji });
            if (hapticsEnabledRef.current) void tapFeedback();
          }}
          onSendSticker={(stickerId) => {
            send({ type: 'send_sticker', stickerId });
            if (hapticsEnabledRef.current) void tapFeedback();
          }}
          onSendInteraction={(targetPlayerId, interaction) => {
            send({ type: 'send_interaction', targetPlayerId, interaction });
            if (hapticsEnabledRef.current) void tapFeedback();
          }}
          onMuteUser={(targetUserId, muted) => {
            setMutedUserIds((current) =>
              muted ? [...new Set([...current, targetUserId])] : current.filter((id) => id !== targetUserId),
            );
            send({ type: 'set_mute', targetUserId, muted });
            if (hapticsEnabledRef.current) void tapFeedback();
          }}
          onBlockUser={(targetUserId, blocked) => {
            const activeRoom = roomRef.current;
            if (!activeRoom) return Promise.reject(new Error('The room connection is no longer active.'));
            return activeRoom.setBlockedUser(targetUserId, blocked).then(() => {
              if (hapticsEnabledRef.current) void tapFeedback();
            });
          }}
          onCheckBlockedUser={(targetUserId) => {
            const activeRoom = roomRef.current;
            return activeRoom
              ? activeRoom.isBlockedUser(targetUserId)
              : Promise.reject(new Error('The room connection is no longer active.'));
          }}
          soundEnabled={soundEnabled}
          hapticsEnabled={hapticsEnabled}
          onToggleSound={() => setSoundEnabled((enabled) => !enabled)}
          onToggleHaptics={() => setHapticsEnabled((enabled) => !enabled)}
          onRoll={() => {
            const sent = send({ type: 'game_action', action: { type: 'roll' } });
            if (!sent) {
              setSocialError('Reconnecting to room… Tap Roll again in a moment.');
              return false;
            }
            return true;
          }}
          onMove={(tokenIndex) => {
            const sent = send({ type: 'game_action', action: { type: 'move_token', tokenIndex } });
            if (!sent) {
              setSocialError('Reconnecting to room… Tap your token again in a moment.');
              return false;
            }
            if (hapticsEnabledRef.current) void tapFeedback();
            return true;
          }}
          onExit={() => void leaveRoom()}
          onBackToRoom={() => setGameScreenVisible(false)}
        />
      ) : null}
      {busy ? <ActivityIndicator color={colors.gold} /> : null}
      {error ? (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      ) : null}
      {notice ? <Text style={styles.notice}>{notice}</Text> : null}
      {profile ? <Text style={styles.footer}>Playing as @{profile.username}</Text> : null}

      <Modal visible={rulesBookOpen} transparent animationType="fade" onRequestClose={() => setRulesBookOpen(false)}>
        <View style={styles.rulesModalBackdrop}>
          <Card style={styles.rulesModalCard}>
            <View style={styles.rulesModalHeader}>
              <View style={styles.headerCopy}>
                <Text style={styles.eyebrow}>THE PLAYGROUND</Text>
                <Text style={styles.heading}>Rules Book</Text>
              </View>
              <Button variant="secondary" style={styles.rulesBookButton} onPress={() => setRulesBookOpen(false)}>
                Close
              </Button>
            </View>
            <ScrollView style={styles.rulesScroll} contentContainerStyle={styles.rulesScrollContent}>
              <View style={styles.rulesSection}>
                <Text style={styles.rulesGameTitle}>3D Ludo (2–4 players)</Text>
                <Text style={styles.rulesBody}>
                  • Objective: Move your tokens from the yard around the 52-square outer track and up your home stretch
                  into the center home triangle.
                </Text>
                <Text style={styles.rulesBody}>
                  • Classic vs. Quick Clash: Classic requires getting all 4 tokens home to win. Quick Clash is a faster
                  match where the first player to get 2 tokens home wins.
                </Text>
                <Text style={styles.rulesBody}>
                  • Turns &amp; Bonus Rolls: Roll a 6 to bring a token out of the yard. Rolling a 6, capturing an
                  opponent&apos;s token, or reaching home grants a bonus roll (three consecutive 6s forfeit the turn).
                </Text>
                <Text style={styles.rulesBody}>
                  • Safe Squares &amp; Captures: Landing on an opponent&apos;s token outside safe star and start squares
                  sends it back to its yard.
                </Text>
              </View>

              <View style={styles.rulesSection}>
                <Text style={styles.rulesGameTitle}>UNO (2–10 players)</Text>
                <Text style={styles.rulesBody}>• Setup: Standard 108-card deck; each player is dealt 7 cards.</Text>
                <Text style={styles.rulesBody}>
                  • Playing Cards: Match the top discard card by color, number, or symbol, or play a Wild / Wild Draw
                  Four. If you have no playable card, draw 1 card (playable immediately if it matches).
                </Text>
                <Text style={styles.rulesBody}>
                  • Action Cards: Skip, Reverse (acts as Skip in 2-player), Draw Two (+2), Wild, and Wild Draw Four
                  (+4).
                </Text>
                <Text style={styles.rulesBody}>
                  • Stacking &amp; Auto-UNO: Same-tier +2/+4 stacking is enabled (+2 on +2, +4 on +4). Auto-UNO triggers
                  when you drop to 1 card. First player to empty their hand wins.
                </Text>
              </View>

              <View style={styles.rulesSection}>
                <Text style={styles.rulesGameTitle}>3D Carrom (2 or 4 players)</Text>
                <Text style={styles.rulesBody}>
                  • Turns &amp; Striker: Slide the striker along your baseline and drag to aim and shoot. Pocketing your
                  own coin or covering the Queen keeps your turn.
                </Text>
                <Text style={styles.rulesBody}>
                  • Classic: Team 1 plays White coins and Team 2 plays Black coins. Pocket all of your assigned coins
                  first (with the Queen covered) to win.
                </Text>
                <Text style={styles.rulesBody}>
                  • Freestyle: Any coin can be pocketed for points (White = 10 pts, Black = 20 pts, Queen = 50 pts).
                  First player or team to 120 points wins.
                </Text>
                <Text style={styles.rulesBody}>
                  • Queen &amp; Fouls: Pocketing the red Queen requires pocketing a valid coin on the same shot or the
                  next shot to cover it; otherwise, it returns to the center. Pocketing the striker is a foul (10-point
                  penalty in Freestyle, or coin returned in Classic) and ends your turn.
                </Text>
              </View>

              <View style={styles.rulesSection}>
                <Text style={styles.rulesGameTitle}>Conversation Cards (2–10 players)</Text>
                <Text style={styles.rulesBody}>
                  • Six Original Packs: Deep Talks, Getting to Know, Friendship, Relationships, Would You Rather, and
                  Midnight Talks — 300 bundled questions across Light, Medium, and Deep intensity tiers.
                </Text>
                <Text style={styles.rulesBody}>
                  • Card Answers &amp; Blind Reveal: Answer each prompt directly in the Card Answers tray (keeping Room
                  Chat clean). Blind Reveal is on by default so answers reveal together once everyone submits; the host
                  can toggle it off anytime.
                </Text>
                <Text style={styles.rulesBody}>
                  • Distinct Next &amp; Skip: In Group Discussion, Next is a ready check and Skip requires a mutual vote
                  (2/2 in 2P or majority in 3+P). In Round Robin, the active speaker answers (or taps Done Speaking for
                  voice) to unlock Next, and each player gets 3 Pass tokens to skip tough prompts.
                </Text>
                <Text style={styles.rulesBody}>
                  • No Scores or Timers: Pure conversation using your room&apos;s built-in voice chat, text chat, and
                  reactions. Hosts can switch packs anytime or end the session from the More menu.
                </Text>
              </View>

              <View style={styles.rulesSection}>
                <Text style={styles.rulesGameTitle}>Scribble (2–10 players)</Text>
                <Text style={styles.rulesBody}>
                  • Draw &amp; Guess: On your turn, pick 1 of 3 secret words and sketch it on the shared canvas while
                  everyone else guesses in the dedicated Guess tray.
                </Text>
                <Text style={styles.rulesBody}>
                  • Classic vs. Indian Mix: Choose Classic for 120 universal words or Indian Mix to blend in 60 Indian
                  &amp; Hinglish pop-culture prompts.
                </Text>
                <Text style={styles.rulesBody}>
                  • Hints &amp; Close Guesses: Progressive letters unlock automatically as the timer ticks down, and
                  near-miss typos trigger a private “So close!” cue.
                </Text>
                <Text style={styles.rulesBody}>
                  • Scoring: Faster guesses earn more points plus a first-guesser bonus, and the drawer earns bonus
                  points for every player who guesses correctly.
                </Text>
              </View>

              <View style={styles.rulesSection}>
                <Text style={styles.rulesGameTitle}>Guess the Person (2 players)</Text>
                <Text style={styles.rulesBody}>
                  • Secret Pick: Both players secretly pick 1 of 24 illustrated characters on the board.
                </Text>
                <Text style={styles.rulesBody}>
                  • Ask &amp; Flip: Take turns asking yes/no questions using quick chips or your own wording, then tap
                  portraits to flip eliminated characters face-down.
                </Text>
                <Text style={styles.rulesBody}>
                  • Final Guess: When you know your opponent’s secret character, lock in a Final Guess. A correct guess
                  wins immediately; a wrong guess hands the win to your opponent.
                </Text>
              </View>

              <View style={styles.rulesSection}>
                <Text style={styles.rulesGameTitle}>Darts (2 players)</Text>
                <Text style={styles.rulesBody}>
                  • Modes: Play 301 or 501 countdown (exact zero to win; going below zero busts and restores your
                  turn-start score) or 3-round High Score.
                </Text>
                <Text style={styles.rulesBody}>
                  • Aim &amp; Throw: Drag the gold reticle on the dartboard, time the precision bar near center, and
                  throw 3 darts per visit.
                </Text>
              </View>

              <View style={styles.rulesSection}>
                <Text style={styles.rulesGameTitle}>Truth or Dare (2–10 players)</Text>
                <Text style={styles.rulesBody}>
                  • Intensity &amp; Turns: Choose Light, Medium, Spicy, or All Mix. The server rotates players in Round
                  Robin order. After 2 consecutive completed Truths, a player’s next turn requires Dare.
                </Text>
                <Text style={styles.rulesBody}>
                  • Answers Tray: Respond in the dedicated Answers Tray by text or via Voice with Done Speaking. Once
                  the group confirms Completed ✓ (or the host overrides), the turn advances.
                </Text>
                <Text style={styles.rulesBody}>
                  • Pass Tokens &amp; Custom Prompts: Every player gets 2 non-replenishing Pass tokens for the session.
                  Hosts can also add validated custom prompts from the More menu.
                </Text>
              </View>

              <View style={styles.rulesSection}>
                <Text style={styles.rulesGameTitle}>Pen Fight (2–4 players)</Text>
                <Text style={styles.rulesBody}>
                  • Modes: Play Best of 3 (first to 2 rounds) or Best of 5 (first to 3 rounds) on a wall-less wooden
                  school desk.
                </Text>
                <Text style={styles.rulesBody}>
                  • Flick &amp; Spin: Pick a strike point (Tail Whip, Center Drive, or Tip Whip), drag back on the desk
                  to set direction and power, and release to flick. Off-center flicks whip and spin the pen; dead-center
                  flicks drive straight.
                </Text>
                <Text style={styles.rulesBody}>
                  • Knockout &amp; Fair Play: Knock every rival pen off the desk edge to win the round. All four pen
                  styles (Ballpoint, Gel, Fountain, Heavy Metal) are purely cosmetic with identical physics.
                </Text>
              </View>
            </ScrollView>
          </Card>
        </View>
      </Modal>
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { gap: spacing[2] },
  headerTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing[3] },
  headerCopy: { flex: 1, gap: spacing[1] },
  rulesBookButton: { minHeight: 40, paddingHorizontal: spacing[3] },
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
  roomCard: { alignItems: 'center', gap: spacing[3], paddingVertical: spacing[5] },
  roomCodeBox: {
    width: '100%',
    alignItems: 'center',
    paddingVertical: spacing[3],
    paddingHorizontal: spacing[4],
    borderRadius: radii.control,
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.goldBorder,
  },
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
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing[2] },
  note: { color: colors.textMuted, fontSize: typography.size.xs, lineHeight: 18, textAlign: 'center' },
  optionLabel: { color: colors.text, fontSize: typography.size.sm, fontFamily: 'Manrope_600SemiBold' },
  error: { color: colors.danger, fontSize: typography.size.sm, fontFamily: 'Manrope_600SemiBold' },
  notice: { color: colors.success, fontSize: typography.size.sm, fontFamily: 'Manrope_600SemiBold' },
  footer: { color: colors.textMuted, fontSize: typography.size.xs, textAlign: 'center' },
  sectionLabelRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  swipeHint: { color: colors.textMuted, fontSize: 11, fontFamily: 'Manrope_600SemiBold' },
  modeSwitch: {
    flexDirection: 'row',
    gap: spacing[2],
    padding: 5,
    borderRadius: radii.card,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  modeButton: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: radii.control },
  modeButtonActive: { backgroundColor: '#1B2748', borderWidth: 1, borderColor: colors.goldBorder },
  modeText: { color: colors.textMuted, fontSize: typography.size.xs, fontFamily: 'Manrope_600SemiBold' },
  modeTextActive: { color: colors.gold },
  hostCard: { gap: spacing[3], borderColor: colors.goldBorder, backgroundColor: '#101933' },
  gameOptions: { flexDirection: 'row', gap: spacing[3], paddingRight: spacing[2] },
  gameTile: {
    width: 168,
    minHeight: 92,
    justifyContent: 'space-between',
    padding: spacing[3],
    borderRadius: radii.control,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  gameTileSoon: { width: 152, minHeight: 92 },
  gameTileTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 },
  gameTileGlyph: { color: colors.gold, fontSize: 20 },
  gameTileSelected: { borderColor: colors.gold, backgroundColor: 'rgba(242,193,78,0.11)' },
  gameTileTitle: { color: colors.gold, fontSize: typography.size.sm, fontFamily: 'Manrope_800ExtraBold' },
  gameTileCaption: { color: colors.textMuted, fontSize: 11, marginTop: 2, fontFamily: 'Manrope_400Regular' },
  ruleDivider: { height: 1, backgroundColor: colors.border, marginVertical: spacing[1] },
  roomSettingsHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing[2] },
  roomSettingsCopy: { flex: 1, gap: 3 },
  gameTag: {
    color: colors.success,
    fontSize: 9,
    letterSpacing: 0.8,
    fontFamily: 'Manrope_800ExtraBold',
    backgroundColor: 'rgba(74,222,128,0.12)',
    borderWidth: 1,
    borderColor: 'rgba(74,222,128,0.28)',
    paddingHorizontal: spacing[2],
    paddingVertical: 4,
    borderRadius: radii.pill,
    overflow: 'hidden',
  },
  rulesRow: { flexDirection: 'row', gap: spacing[2] },
  ruleTile: {
    flex: 1,
    minHeight: 72,
    justifyContent: 'center',
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[2],
    borderRadius: radii.control,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    gap: 2,
  },
  ruleTileSelected: { borderColor: colors.gold, backgroundColor: 'rgba(242,193,78,0.12)' },
  ruleTileTitle: { color: colors.text, fontSize: typography.size.sm, fontFamily: 'Manrope_800ExtraBold' },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing[3] },
  switchCopy: { flex: 1, gap: 2 },
  rulesModalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(7, 11, 22, 0.82)',
    justifyContent: 'center',
    paddingHorizontal: spacing[4],
    paddingVertical: spacing[6],
  },
  rulesModalCard: { maxHeight: '86%', gap: spacing[3] },
  rulesModalHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing[3] },
  rulesScroll: { flexGrow: 0 },
  rulesScrollContent: { gap: spacing[4], paddingBottom: spacing[2] },
  rulesSection: {
    gap: spacing[2],
    padding: spacing[3],
    borderRadius: radii.control,
    backgroundColor: colors.surfaceRaised,
    borderWidth: 1,
    borderColor: colors.border,
  },
  rulesGameTitle: { color: colors.gold, fontSize: typography.size.body, fontFamily: 'Manrope_800ExtraBold' },
  rulesBody: {
    color: colors.textMuted,
    fontSize: typography.size.xs,
    lineHeight: 19,
    fontFamily: 'Manrope_400Regular',
  },
});
