import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Clipboard, Image, Share, StyleSheet, Text, TextInput, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import { Avatar, Button, Card, Screen } from '@/components';
import { reconnectionStorageKey, useAuth } from '@/context/AuthContext';
import { useLowDataMode } from '@/context/LowDataModeContext';
import { retryFriendPresence, useFriendPresence } from '@/features/friends/useFriendPresence';
import { isFriendEffectivelyOnline } from '@/lib/presence-helper.js';
import { normalizeFriendLookup } from '@/lib/friend-validation.js';
import { supabase } from '@/lib/supabase';
import type {
  FriendConnection,
  FriendSearchResult,
  FriendSocialDetail,
  FriendsLeaderboardEntry,
  RoomInvitation,
} from '@/lib/database.types';
import { colors, radii, spacing, typography } from '@/theme';

function initials(name: string | null | undefined) {
  return (
    String(name ?? '')
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? '')
      .join('') || '?'
  );
}

function avatarUrl(path: string | null | undefined) {
  if (!path) return null;
  return supabase.storage.from('avatars').getPublicUrl(path).data.publicUrl;
}

function formatLastSeen(iso: string | null | undefined): string {
  if (!iso) return 'Offline';
  const diffMs = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(diffMs) || diffMs < 60_000) return 'Last seen just now';
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 60) return `Last seen ${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `Last seen ${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `Last seen ${days}d ago`;
}

function describeFriendStatus(online: boolean, detail: FriendSocialDetail | undefined): string {
  if (isFriendEffectivelyOnline(online, detail?.last_seen_at)) {
    if (detail?.activity_status === 'in_match') return 'In match';
    if (detail?.activity_status === 'in_lobby') return 'In lobby';
    return 'Online';
  }
  return formatLastSeen(detail?.last_seen_at);
}

export function FriendsScreen() {
  const router = useRouter();
  const { session, profile } = useAuth();
  const { lowDataMode } = useLowDataMode();
  const [connections, setConnections] = useState<FriendConnection[]>([]);
  const [socialDetails, setSocialDetails] = useState<Record<string, FriendSocialDetail>>({});
  const [invitations, setInvitations] = useState<RoomInvitation[]>([]);
  const [leaderboard, setLeaderboard] = useState<FriendsLeaderboardEntry[]>([]);
  const [lookup, setLookup] = useState('');
  const [searchResult, setSearchResult] = useState<FriendSearchResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [searching, setSearching] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [invitingFriendId, setInvitingFriendId] = useState<string | null>(null);
  const [inviteRoomCode, setInviteRoomCode] = useState('');
  const [friendCode, setFriendCode] = useState(profile?.friend_code ?? '');
  const [copiedCode, setCopiedCode] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const friendIds = useMemo(
    () => connections.filter((item) => item.status === 'accepted').map((item) => item.user_id),
    [connections],
  );
  const onlineIds = useFriendPresence(friendIds);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    void retryFriendPresence();
    try {
      const [connectionsResult, codeResult, leaderboardResult, detailsResult, invitesResult] = await Promise.all([
        supabase.rpc('get_friend_connections'),
        supabase.rpc('get_my_friend_code'),
        supabase.rpc('get_friends_leaderboard', { p_limit: 20 }),
        supabase.rpc('get_friend_social_details'),
        supabase.rpc('get_my_room_invitations'),
      ]);
      if (connectionsResult.error) throw connectionsResult.error;
      if (codeResult.error) throw codeResult.error;
      if (leaderboardResult.error) throw leaderboardResult.error;
      setConnections(Array.isArray(connectionsResult.data) ? connectionsResult.data : []);
      setFriendCode(typeof codeResult.data === 'string' ? codeResult.data : '');
      setLeaderboard(Array.isArray(leaderboardResult.data) ? leaderboardResult.data : []);
      if (!detailsResult.error && Array.isArray(detailsResult.data)) {
        const mapped: Record<string, FriendSocialDetail> = {};
        for (const item of detailsResult.data) mapped[item.friend_id] = item;
        setSocialDetails(mapped);
      }
      if (!invitesResult.error && Array.isArray(invitesResult.data)) {
        setInvitations(invitesResult.data);
      }
      if (session?.user.id) {
        const stored = await SecureStore.getItemAsync(reconnectionStorageKey(session.user.id)).catch(() => null);
        if (stored) {
          const cleanCode = stored.startsWith('spectator:') ? stored.slice('spectator:'.length) : stored;
          if (/^[0-9a-z]{10}$/.test(cleanCode)) setInviteRoomCode((prev) => prev || cleanCode);
        }
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load your friends.');
    } finally {
      setLoading(false);
    }
  }, [session?.user.id]);

  useFocusEffect(
    useCallback(() => {
      void refresh();
    }, [refresh]),
  );

  const runLookup = async () => {
    const validated = normalizeFriendLookup(lookup);
    if (!validated.ok) {
      setError(validated.error);
      setSearchResult(null);
      return;
    }
    setSearching(true);
    setError(null);
    setSearchResult(null);
    try {
      const { data, error: rpcError } = await supabase.rpc('search_friend_profiles', { p_query: validated.value });
      if (rpcError) throw rpcError;
      const results = Array.isArray(data) ? data : [];
      setSearchResult(results[0] ?? null);
      if (!results.length) setError('No player found. Check the username or share code.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Search failed. Please try again.');
    } finally {
      setSearching(false);
    }
  };

  const runAction = async (
    id: string,
    action: () => PromiseLike<{ error: { message: string } | null }>,
    successMessage: string,
  ) => {
    if (busyId !== null) return;
    setBusyId(id);
    setError(null);
    try {
      const result = await action();
      if (result.error) throw new Error(result.error.message);
      setSearchResult(null);
      await refresh();
      Alert.alert('Friendly Clash', successMessage);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'That action could not be completed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleSendRoomInvite = async (friend: FriendConnection) => {
    const normalized = inviteRoomCode.trim().toLowerCase();
    if (!/^[0-9a-z]{10}$/.test(normalized)) {
      setError('Enter a valid 10-character room code before sending an invite.');
      return;
    }
    await runAction(
      friend.user_id,
      async () => {
        const result = await supabase.rpc('send_room_invitation', {
          p_recipient_id: friend.user_id,
          p_room_code: normalized,
          p_ruleset: 'classic',
        });
        if (!result.error) {
          void supabase.functions
            .invoke('send-push-notification', {
              body: { recipientUserId: friend.user_id, type: 'room_invite', roomCode: normalized },
            })
            .catch(() => undefined);
        }
        return result;
      },
      `Room invitation sent to @${friend.username}.`,
    );
    setInvitingFriendId(null);
  };

  const handleRespondRoomInvite = async (invite: RoomInvitation, accept: boolean) => {
    if (busyId !== null) return;
    setBusyId(invite.id);
    setError(null);
    try {
      const { error: rpcError } = await supabase.rpc('respond_room_invitation', {
        p_invitation_id: invite.id,
        p_accept: accept,
      });
      if (rpcError) throw rpcError;
      setInvitations((current) => current.filter((item) => item.id !== invite.id));
      if (accept) {
        router.push({ pathname: '/(tabs)/games', params: { mode: 'join', code: invite.room_code } });
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not respond to that invitation.');
    } finally {
      setBusyId(null);
    }
  };

  const copyFriendCode = () => {
    if (!friendCode) return;
    Clipboard.setString(friendCode);
    setCopiedCode(true);
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => setCopiedCode(false), 2000);
  };

  const shareInvite = async () => {
    if (!friendCode || !profile) return;
    const message = [
      'Join me on Friendly Clash!',
      `Find me by username @${profile.username} or use my friend code: ${friendCode}`,
      'Install Friendly Clash and add me from the Friends tab.',
    ].join('\n');
    try {
      await Share.share({ message, title: 'Invite a friend to Friendly Clash' });
    } catch {
      setError('Could not open the share menu.');
    }
  };

  const confirmAction = (title: string, message: string, action: () => void) => {
    Alert.alert(title, message, [
      { text: 'Cancel', style: 'cancel' },
      { text: title, style: 'destructive', onPress: action },
    ]);
  };

  const incoming = connections.filter((item) => item.status === 'pending' && item.direction === 'incoming');
  const outgoing = connections.filter((item) => item.status === 'pending' && item.direction === 'outgoing');
  const friends = connections.filter((item) => item.status === 'accepted');
  const blocked = connections.filter((item) => item.status === 'blocked');

  const personRow = (
    person: Pick<FriendConnection, 'user_id' | 'username' | 'display_name' | 'avatar_path'>,
    status?: string,
    detail?: FriendSocialDetail,
  ) => {
    const url = lowDataMode ? null : avatarUrl(person.avatar_path);
    const displayName = person.display_name || person.username || 'Player';
    const isActiveStatus = status === 'Online' || status === 'In lobby' || status === 'In match';
    return (
      <View style={styles.person} key={person.user_id}>
        {url ? (
          <Image source={{ uri: url }} style={styles.avatar} />
        ) : (
          <Avatar initials={initials(displayName)} preset={detail?.avatar_preset} size={46} online={isActiveStatus} />
        )}
        <View style={styles.personText}>
          <View style={styles.nameRow}>
            <Text style={styles.personName}>{displayName}</Text>
            {detail?.is_verified === true ? <Text style={styles.verifiedTag}>✓</Text> : null}
          </View>
          <Text style={styles.personHandle}>
            @{person.username ?? 'player'}
            {detail && detail.mutual_friends_count > 0
              ? ` · ${detail.mutual_friends_count} mutual ${detail.mutual_friends_count === 1 ? 'friend' : 'friends'}`
              : ''}
          </Text>
        </View>
        {status ? (
          <View style={[styles.statusPill, isActiveStatus ? styles.statusPillOnline : styles.statusPillMuted]}>
            <Text
              style={[
                styles.status,
                isActiveStatus ? styles.online : status === 'Offline' ? styles.offline : styles.neutralStatus,
              ]}
            >
              {status}
            </Text>
          </View>
        ) : null}
      </View>
    );
  };

  return (
    <Screen>
      <View style={styles.header}>
        <View>
          <Text style={styles.eyebrow}>YOUR CIRCLE</Text>
          <Text style={styles.title}>Friends</Text>
        </View>
        <Button variant="secondary" onPress={() => void refresh()} disabled={loading}>
          Refresh
        </Button>
      </View>

      {invitations.length > 0 ? (
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Room invitations · {invitations.length}</Text>
          {invitations.map((invite) => (
            <Card key={invite.id} style={styles.inviteItemCard}>
              <Text style={styles.personName}>
                {invite.sender_display_name} (@{invite.sender_username})
              </Text>
              <Text style={styles.muted}>
                Invited you to{' '}
                {invite.game === 'uno'
                  ? 'UNO'
                  : invite.game === 'carrom'
                    ? invite.ruleset === 'freestyle'
                      ? 'Freestyle Carrom'
                      : 'Classic Carrom'
                    : invite.game === 'conversation_cards'
                      ? invite.ruleset === 'round_robin'
                        ? 'Conversation Cards (Round Robin)'
                        : 'Conversation Cards'
                      : invite.game === 'scribble'
                        ? invite.ruleset === 'indian_mix'
                          ? 'Scribble (Indian Mix)'
                          : 'Scribble'
                        : invite.game === 'guess_the_person'
                          ? 'Guess the Person'
                          : invite.game === 'darts'
                            ? invite.ruleset === 'high_score'
                              ? 'Darts (High Score)'
                              : `Darts (${invite.ruleset})`
                            : invite.game === 'truth_or_dare'
                              ? 'Truth or Dare'
                              : invite.game === 'pen_fight'
                                ? invite.ruleset === 'best_of_5'
                                  ? 'Pen Fight (Best of 5)'
                                  : 'Pen Fight (Best of 3)'
                                : invite.ruleset === 'quick_clash'
                                  ? 'Quick Clash Ludo'
                                  : 'Classic Ludo'}{' '}
                · Room {invite.room_code}
              </Text>
              <View style={styles.actions}>
                <Button
                  style={styles.actionButton}
                  disabled={busyId === invite.id}
                  onPress={() => void handleRespondRoomInvite(invite, true)}
                >
                  Accept &amp; Join
                </Button>
                <Button
                  style={styles.actionButton}
                  variant="ghost"
                  disabled={busyId === invite.id}
                  onPress={() => void handleRespondRoomInvite(invite, false)}
                >
                  Decline
                </Button>
              </View>
            </Card>
          ))}
        </View>
      ) : null}

      <Card featured style={styles.inviteCard}>
        <Text style={styles.sectionTitle}>Your friend code</Text>
        <View style={styles.codeRow}>
          <View style={styles.codeBox}>
            <Text selectable style={styles.code}>
              {friendCode || '••••••••••••••••'}
            </Text>
          </View>
          <Button variant="secondary" style={styles.copyButton} onPress={copyFriendCode} disabled={!friendCode}>
            {copiedCode ? 'Copied' : 'Copy'}
          </Button>
        </View>
        <Button style={styles.inviteButton} onPress={() => void shareInvite()} disabled={!friendCode}>
          Invite friends
        </Button>
      </Card>

      <Card style={styles.leaderboardCard}>
        <Text style={styles.sectionTitle}>Friends leaderboard</Text>
        {leaderboard.length === 0 ? (
          <Text style={styles.muted}>Accepted friends with match results will appear here.</Text>
        ) : (
          leaderboard.map((player, index) => (
            <View
              style={[styles.leaderboardRow, index === leaderboard.length - 1 && styles.leaderboardRowLast]}
              key={player.user_id}
            >
              <View style={[styles.rankBadge, index === 0 && styles.rankBadgeTop]}>
                <Text style={[styles.leaderboardRank, index === 0 && styles.leaderboardRankTop]}>{index + 1}</Text>
              </View>
              <View style={styles.leaderboardCopy}>
                <Text style={styles.personName}>{player.display_name || player.username || 'Player'}</Text>
                <Text style={styles.muted}>
                  {player.won ?? 0} wins · {Number(player.win_rate ?? 0).toFixed(1)}% · {player.played ?? 0} played
                </Text>
              </View>
              <View style={styles.streakPill}>
                <Text style={styles.leaderboardStreak}>🔥 {player.current_streak ?? 0}</Text>
              </View>
            </View>
          ))
        )}
      </Card>

      <Card style={styles.searchCard}>
        <Text style={styles.sectionTitle}>Find a player</Text>
        <Text style={styles.muted}>Search by exact username or 16-character friend code.</Text>
        <TextInput
          value={lookup}
          onChangeText={setLookup}
          autoCapitalize="none"
          autoCorrect={false}
          placeholder="@username or friend code"
          placeholderTextColor={colors.textMuted}
          returnKeyType="search"
          onSubmitEditing={() => void runLookup()}
          style={styles.input}
          accessibilityLabel="Search players by username or friend code"
        />
        <Button onPress={() => void runLookup()} disabled={searching || !lookup.trim()}>
          {searching ? 'Searching…' : 'Search'}
        </Button>
        {searchResult ? (
          <View style={styles.result}>
            {personRow(searchResult)}
            {searchResult.friendship_status === 'accepted' ? (
              <Text style={styles.muted}>You are already friends.</Text>
            ) : searchResult.friendship_status === 'pending' ? (
              <Text style={styles.muted}>
                {searchResult.request_direction === 'incoming'
                  ? 'They sent you a request. Accept it below.'
                  : 'Friend request already sent.'}
              </Text>
            ) : (
              <View style={styles.actions}>
                <Button
                  style={styles.actionButton}
                  onPress={() =>
                    void runAction(
                      searchResult.user_id,
                      () => supabase.rpc('send_friend_request', { p_target_user_id: searchResult.user_id }),
                      'Friend request sent.',
                    )
                  }
                  disabled={busyId === searchResult.user_id}
                >
                  {busyId === searchResult.user_id ? 'Sending…' : 'Add friend'}
                </Button>
                <Button
                  style={styles.actionButton}
                  variant="ghost"
                  disabled={busyId === searchResult.user_id}
                  onPress={() =>
                    confirmAction(
                      'Block player?',
                      `Block @${searchResult.username}? They will not be able to send you friend requests.`,
                      () =>
                        void runAction(
                          searchResult.user_id,
                          () => supabase.rpc('block_user', { p_target_user_id: searchResult.user_id }),
                          'Player blocked.',
                        ),
                    )
                  }
                >
                  Block
                </Button>
              </View>
            )}
          </View>
        ) : null}
      </Card>

      {error ? (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      ) : null}
      {loading ? <ActivityIndicator color={colors.gold} /> : null}

      {!loading ? (
        <>
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Friend requests</Text>
            {incoming.length === 0 && outgoing.length === 0 ? (
              <Text style={styles.muted}>No pending requests.</Text>
            ) : null}
            {incoming.map((item) => (
              <Card key={item.user_id} style={styles.personCard}>
                {personRow(item, 'Wants to connect')}
                <View style={styles.actions}>
                  <Button
                    style={styles.actionButton}
                    disabled={busyId === item.user_id}
                    onPress={() =>
                      void runAction(
                        item.user_id,
                        () =>
                          supabase.rpc('respond_friend_request', { p_requester_user_id: item.user_id, p_accept: true }),
                        'Friend request accepted.',
                      )
                    }
                  >
                    Accept
                  </Button>
                  <Button
                    style={styles.actionButton}
                    variant="ghost"
                    disabled={busyId === item.user_id}
                    onPress={() =>
                      void runAction(
                        item.user_id,
                        () =>
                          supabase.rpc('respond_friend_request', {
                            p_requester_user_id: item.user_id,
                            p_accept: false,
                          }),
                        'Friend request declined.',
                      )
                    }
                  >
                    Decline
                  </Button>
                  <Button
                    style={styles.actionButton}
                    variant="ghost"
                    disabled={busyId === item.user_id}
                    onPress={() =>
                      confirmAction(
                        'Block player?',
                        `Block @${item.username} and remove this request?`,
                        () =>
                          void runAction(
                            item.user_id,
                            () => supabase.rpc('block_user', { p_target_user_id: item.user_id }),
                            'Player blocked.',
                          ),
                      )
                    }
                  >
                    Block
                  </Button>
                </View>
              </Card>
            ))}
            {outgoing.map((item) => (
              <Card key={item.user_id} style={styles.personCard}>
                {personRow(item, 'Request sent')}
                <Button
                  variant="ghost"
                  disabled={busyId === item.user_id}
                  onPress={() =>
                    confirmAction(
                      'Cancel request?',
                      'This friend request will be withdrawn.',
                      () =>
                        void runAction(
                          item.user_id,
                          () => supabase.rpc('remove_friend', { p_other_user_id: item.user_id }),
                          'Friend request cancelled.',
                        ),
                    )
                  }
                >
                  Cancel request
                </Button>
              </Card>
            ))}
          </View>

          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Your friends · {friends.length}</Text>
            {friends.length === 0 ? (
              <Text style={styles.muted}>Your friends will appear here when they accept your requests.</Text>
            ) : null}
            {friends.map((item) => {
              const detail = socialDetails[item.user_id];
              const statusLabel = describeFriendStatus(onlineIds.has(item.user_id), detail);
              const isInviting = invitingFriendId === item.user_id;
              return (
                <Card key={item.user_id} style={styles.personCard}>
                  {personRow(item, statusLabel, detail)}
                  <View style={styles.actions}>
                    <Button
                      style={styles.actionButton}
                      variant="secondary"
                      disabled={busyId === item.user_id}
                      onPress={() => setInvitingFriendId(isInviting ? null : item.user_id)}
                    >
                      {isInviting ? 'Cancel invite' : 'Invite to room'}
                    </Button>
                    <Button
                      style={styles.actionButton}
                      variant="ghost"
                      disabled={busyId === item.user_id}
                      onPress={() =>
                        confirmAction(
                          'Remove friend?',
                          `Remove @${item.username} from your friends?`,
                          () =>
                            void runAction(
                              item.user_id,
                              () => supabase.rpc('remove_friend', { p_other_user_id: item.user_id }),
                              'Friend removed.',
                            ),
                        )
                      }
                    >
                      Remove
                    </Button>
                    <Button
                      style={styles.actionButton}
                      variant="ghost"
                      disabled={busyId === item.user_id}
                      onPress={() =>
                        confirmAction(
                          'Block player?',
                          `Block @${item.username}? This removes the friendship and prevents new requests.`,
                          () =>
                            void runAction(
                              item.user_id,
                              () => supabase.rpc('block_user', { p_target_user_id: item.user_id }),
                              'Player blocked.',
                            ),
                        )
                      }
                    >
                      Block
                    </Button>
                  </View>
                  {isInviting ? (
                    <View style={styles.inviteComposer}>
                      <TextInput
                        value={inviteRoomCode}
                        onChangeText={setInviteRoomCode}
                        autoCapitalize="none"
                        autoCorrect={false}
                        maxLength={10}
                        placeholder="10-character room code"
                        placeholderTextColor={colors.textMuted}
                        style={styles.input}
                        accessibilityLabel="Room code for invitation"
                      />
                      <Button
                        disabled={busyId === item.user_id || inviteRoomCode.trim().length !== 10}
                        onPress={() => void handleSendRoomInvite(item)}
                      >
                        Send invite
                      </Button>
                    </View>
                  ) : null}
                </Card>
              );
            })}
          </View>

          {blocked.length ? (
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Blocked players</Text>
              {blocked.map((item) => (
                <Card key={item.user_id} style={styles.personCard}>
                  {personRow(item, 'Blocked')}
                  <Button
                    variant="ghost"
                    disabled={busyId === item.user_id}
                    onPress={() =>
                      confirmAction(
                        'Unblock player?',
                        `Allow @${item.username} to send you a friend request again?`,
                        () =>
                          void runAction(
                            item.user_id,
                            () => supabase.rpc('unblock_user', { p_target_user_id: item.user_id }),
                            'Player unblocked.',
                          ),
                      )
                    }
                  >
                    Unblock
                  </Button>
                </Card>
              ))}
            </View>
          ) : null}
        </>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  eyebrow: {
    color: colors.gold,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 2,
    fontFamily: 'Manrope_800ExtraBold',
  },
  title: {
    color: colors.text,
    fontSize: typography.size.display,
    fontWeight: '800',
    marginTop: spacing[2],
    fontFamily: 'Manrope_800ExtraBold',
  },
  sectionTitle: {
    color: colors.text,
    fontSize: typography.size.title,
    fontWeight: '800',
    fontFamily: 'Manrope_800ExtraBold',
  },
  inviteItemCard: { gap: spacing[2], borderColor: colors.gold },
  inviteCard: { gap: spacing[2], padding: spacing[3] },
  codeRow: { flexDirection: 'row', alignItems: 'center', gap: spacing[2] },
  leaderboardCard: { gap: spacing[3] },
  leaderboardRow: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[3],
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    paddingVertical: spacing[2],
  },
  leaderboardRowLast: { borderBottomWidth: 0, paddingBottom: 0 },
  rankBadge: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: colors.surfaceRaised,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rankBadgeTop: {
    backgroundColor: colors.goldSoft,
    borderColor: colors.goldBorder,
  },
  leaderboardRank: {
    color: colors.textMuted,
    fontSize: typography.size.sm,
    fontFamily: 'Manrope_800ExtraBold',
  },
  leaderboardRankTop: { color: colors.gold },
  leaderboardCopy: { flex: 1, gap: spacing[1] },
  streakPill: {
    paddingHorizontal: spacing[2],
    paddingVertical: 4,
    borderRadius: radii.pill,
    backgroundColor: colors.goldSoft,
    borderWidth: 1,
    borderColor: 'rgba(242,193,78,0.24)',
  },
  leaderboardStreak: { color: colors.gold, fontSize: typography.size.xs, fontFamily: 'Manrope_800ExtraBold' },
  searchCard: { gap: spacing[3] },
  codeBox: {
    flex: 1,
    minHeight: 42,
    justifyContent: 'center',
    paddingVertical: spacing[2],
    paddingHorizontal: spacing[3],
    borderRadius: radii.control,
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.goldBorder,
    alignItems: 'center',
  },
  code: { color: colors.gold, fontSize: 16, letterSpacing: 1.5, fontWeight: '800', fontFamily: 'Manrope_800ExtraBold' },
  copyButton: { minHeight: 42, paddingHorizontal: spacing[3] },
  inviteButton: { minHeight: 44 },
  muted: { color: colors.textMuted, fontSize: typography.size.sm, lineHeight: 21, fontFamily: 'Manrope_400Regular' },
  input: {
    minHeight: 50,
    color: colors.text,
    backgroundColor: colors.background,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radii.control,
    paddingHorizontal: spacing[4],
    fontFamily: 'Manrope_400Regular',
  },
  result: { gap: spacing[3], paddingTop: spacing[2] },
  person: { flexDirection: 'row', alignItems: 'center', gap: spacing[3], minHeight: 48 },
  avatar: { width: 46, height: 46, borderRadius: 23, borderColor: colors.border, borderWidth: 1 },
  personText: { flex: 1, gap: 2 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  verifiedTag: { color: colors.gold, fontSize: typography.size.xs, fontFamily: 'Manrope_800ExtraBold' },
  personName: {
    color: colors.text,
    fontSize: typography.size.body,
    fontWeight: '700',
    fontFamily: 'Manrope_800ExtraBold',
  },
  personHandle: { color: colors.textMuted, fontSize: typography.size.xs, fontFamily: 'Manrope_400Regular' },
  statusPill: {
    paddingHorizontal: spacing[2],
    paddingVertical: 4,
    borderRadius: radii.pill,
    borderWidth: 1,
  },
  statusPillOnline: {
    backgroundColor: 'rgba(74,222,128,0.10)',
    borderColor: 'rgba(74,222,128,0.24)',
  },
  statusPillMuted: {
    backgroundColor: colors.surfaceRaised,
    borderColor: colors.border,
  },
  status: { color: colors.success, fontSize: 11, fontFamily: 'Manrope_600SemiBold' },
  error: { color: colors.danger, fontSize: typography.size.sm, fontFamily: 'Manrope_600SemiBold' },
  section: { gap: spacing[3] },
  personCard: { gap: spacing[3], padding: spacing[3] },
  actions: { flexDirection: 'row', gap: spacing[2] },
  actionButton: { flex: 1 },
  inviteComposer: { gap: spacing[2], paddingTop: spacing[1] },
  online: { color: colors.success },
  offline: { color: colors.textMuted },
  neutralStatus: { color: colors.textMuted },
});
