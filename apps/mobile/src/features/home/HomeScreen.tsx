import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Image, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { Avatar, Button, Card, EmptyCollection, Screen } from '@/components';
import { useAuth } from '@/context/AuthContext';
import { useLowDataMode } from '@/context/LowDataModeContext';
import { retryFriendPresence, useFriendPresence } from '@/features/friends/useFriendPresence';
import { isFriendEffectivelyOnline } from '@/lib/presence-helper.js';
import { supabase } from '@/lib/supabase';
import type { FriendConnection, FriendSocialDetail, RoomInvitation } from '@/lib/database.types';
import { colors, radii, spacing, typography } from '@/theme';

function initials(name: string | null | undefined) {
  return (
    String(name ?? '')
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? '')
      .join('') || 'P'
  );
}

function avatarUrl(path: string | null | undefined) {
  if (!path) return null;
  return supabase.storage.from('avatars').getPublicUrl(path).data.publicUrl;
}

export default function HomeScreen() {
  const router = useRouter();
  const { profile } = useAuth();
  const { lowDataMode } = useLowDataMode();
  const [friends, setFriends] = useState<FriendConnection[]>([]);
  const [socialDetails, setSocialDetails] = useState<Record<string, FriendSocialDetail>>({});
  const [loadingFriends, setLoadingFriends] = useState(true);
  const [friendsLoadError, setFriendsLoadError] = useState(false);
  const [invitations, setInvitations] = useState<RoomInvitation[]>([]);
  const [inviteAlertsEnabled, setInviteAlertsEnabled] = useState(true);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      const load = async () => {
        try {
          void retryFriendPresence();
          const [friendsRes, prefsRes, invitesRes, detailsRes] = await Promise.all([
            supabase.rpc('get_friend_connections'),
            supabase.rpc('get_my_notification_preferences'),
            supabase.rpc('get_my_room_invitations'),
            supabase.rpc('get_friend_social_details'),
          ]);
          if (friendsRes.error) throw friendsRes.error;
          if (active) {
            setFriends(
              (Array.isArray(friendsRes.data) ? friendsRes.data : []).filter((item) => item.status === 'accepted'),
            );
            setFriendsLoadError(false);
            if (!prefsRes.error && Array.isArray(prefsRes.data) && prefsRes.data[0]) {
              setInviteAlertsEnabled(Boolean(prefsRes.data[0].room_invite_alerts));
            }
            if (!invitesRes.error && Array.isArray(invitesRes.data)) {
              setInvitations(invitesRes.data);
            }
            if (!detailsRes.error && Array.isArray(detailsRes.data)) {
              const mapped: Record<string, FriendSocialDetail> = {};
              for (const item of detailsRes.data) mapped[item.friend_id] = item;
              setSocialDetails(mapped);
            }
          }
        } catch {
          if (active) {
            setFriends([]);
            setFriendsLoadError(true);
          }
        } finally {
          if (active) setLoadingFriends(false);
        }
      };
      void load();
      return () => {
        active = false;
      };
    }, []),
  );

  const respondInvite = async (invite: RoomInvitation, accept: boolean) => {
    try {
      const { error } = await supabase.rpc('respond_room_invitation', {
        p_invitation_id: invite.id,
        p_accept: accept,
      });
      if (error) throw error;
      setInvitations((current) => current.filter((item) => item.id !== invite.id));
      if (accept) {
        router.push({ pathname: '/(tabs)/games', params: { mode: 'join', code: invite.room_code } });
      }
    } catch {
      // Ignore expired/stale invite errors on dismiss.
      setInvitations((current) => current.filter((item) => item.id !== invite.id));
    }
  };

  const friendIds = useMemo(() => friends.map((friend) => friend.user_id), [friends]);
  const realtimeOnlineIds = useFriendPresence(friendIds);
  const onlineIds = useMemo(() => {
    const merged = new Set(realtimeOnlineIds);
    for (const id of friendIds) {
      if (isFriendEffectivelyOnline(false, socialDetails[id]?.last_seen_at)) {
        merged.add(id);
      }
    }
    return merged;
  }, [realtimeOnlineIds, friendIds, socialDetails]);
  const firstName = profile?.display_name?.trim().split(/\s+/)[0] || 'Player';
  const selfAvatarUrl = lowDataMode ? null : avatarUrl(profile?.avatar_path);
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';

  return (
    <Screen>
      <View style={styles.top}>
        <View style={styles.topCopy}>
          <Text style={styles.eyebrow}>FRIENDLY CLASH</Text>
          <Text style={styles.heading}>
            {greeting}, {firstName}
          </Text>
          <Text style={styles.sub}>Your people. Your games. Your moment.</Text>
        </View>
        {selfAvatarUrl ? (
          <View style={styles.selfAvatarRing}>
            <Image source={{ uri: selfAvatarUrl }} style={styles.selfAvatar} />
          </View>
        ) : (
          <Avatar initials={initials(profile?.display_name ?? 'Player')} preset={profile?.avatar_preset} size={54} />
        )}
      </View>

      {inviteAlertsEnabled && invitations.length > 0 ? (
        <Card featured style={styles.inviteBanner}>
          <Text style={styles.kicker}>✦ ROOM INVITATION</Text>
          <Text style={styles.inviteText}>
            {invitations[0]!.sender_display_name} invited you to{' '}
            {invitations[0]!.game === 'uno'
              ? 'UNO'
              : invitations[0]!.game === 'carrom'
                ? invitations[0]!.ruleset === 'freestyle'
                  ? 'Freestyle Carrom'
                  : 'Classic Carrom'
                : invitations[0]!.ruleset === 'quick_clash'
                  ? 'Quick Clash Ludo'
                  : 'Classic Ludo'}{' '}
            ({invitations[0]!.room_code})
          </Text>
          <View style={styles.heroActions}>
            <Button style={styles.createButton} onPress={() => void respondInvite(invitations[0]!, true)}>
              Accept &amp; Join
            </Button>
            <Button variant="ghost" onPress={() => void respondInvite(invitations[0]!, false)}>
              Decline
            </Button>
          </View>
        </Card>
      ) : null}

      <Card featured style={styles.hero}>
        <View style={styles.heroTop}>
          <View style={styles.kickerPill}>
            <Text style={styles.kicker}>✦ GAME NIGHT</Text>
          </View>
          <View style={styles.onlinePill}>
            <View style={[styles.onlineDot, friendsLoadError && styles.offlineDot]} />
            <Text style={[styles.onlineCount, friendsLoadError && styles.presenceUnavailable]}>
              {loadingFriends ? 'Checking…' : friendsLoadError ? 'Unavailable' : `${onlineIds.size} online`}
            </Text>
          </View>
        </View>
        <Text style={styles.heroTitle}>Game night{'\n'}starts here.</Text>
        <Text style={styles.heroBody}>Create a private room for your circle or join a table with a code.</Text>
        <View style={styles.heroActions}>
          <Button
            style={styles.createButton}
            onPress={() => router.push({ pathname: '/(tabs)/games', params: { mode: 'host' } })}
          >
            Create a room
          </Button>
          <Button
            variant="secondary"
            style={styles.joinButton}
            onPress={() => router.push({ pathname: '/(tabs)/games', params: { mode: 'join' } })}
          >
            Join code
          </Button>
        </View>
        <View pointerEvents="none" style={styles.boardMotif}>
          <View style={styles.boardInner} />
        </View>
      </Card>

      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>Pick your game</Text>
        <View style={styles.liveTagPill}>
          <Text style={styles.sectionLink}>3 games live</Text>
        </View>
      </View>
      <View style={styles.gameRow}>
        <Card featured style={styles.gameCard}>
          <View style={styles.gameCardTop}>
            <View style={styles.gameIcon}>
              <Text style={styles.gameIconText}>⚄</Text>
            </View>
            <Text style={styles.readyBadge}>LIVE</Text>
          </View>
          <View style={styles.gameCardBody}>
            <Text style={styles.gameTitle}>3D Ludo</Text>
            <Text style={styles.muted}>Classic &amp; Quick Clash · 2–4 players</Text>
          </View>
          <Button
            variant="secondary"
            onPress={() => router.push({ pathname: '/(tabs)/games', params: { mode: 'host' } })}
          >
            Play now
          </Button>
        </Card>
        <Card featured style={styles.gameCard}>
          <View style={styles.gameCardTop}>
            <View style={styles.gameIcon}>
              <Text style={styles.gameIconText}>🃏</Text>
            </View>
            <Text style={styles.readyBadge}>LIVE</Text>
          </View>
          <View style={styles.gameCardBody}>
            <Text style={styles.gameTitle}>UNO</Text>
            <Text style={styles.muted}>Royal Lounge · 2–10 players</Text>
          </View>
          <Button
            variant="secondary"
            onPress={() => router.push({ pathname: '/(tabs)/games', params: { mode: 'host', game: 'uno' } })}
          >
            Play now
          </Button>
        </Card>
      </View>
      <Card featured style={styles.featuredGameCard}>
        <View style={styles.gameCardTop}>
          <View style={styles.featuredGameHeader}>
            <View style={styles.gameIcon}>
              <Text style={styles.gameIconText}>◎</Text>
            </View>
            <View style={styles.featuredGameCopy}>
              <Text style={styles.gameTitle}>3D Carrom</Text>
              <Text style={styles.muted}>Classic &amp; Freestyle · 2 or 4 players · 3D &amp; 2.5D</Text>
            </View>
          </View>
          <Text style={styles.readyBadge}>LIVE</Text>
        </View>
        <Button
          variant="secondary"
          onPress={() => router.push({ pathname: '/(tabs)/games', params: { mode: 'host', game: 'carrom' } })}
        >
          Play Carrom
        </Button>
      </Card>

      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>Your circle</Text>
        <Text style={[styles.onlineCount, friendsLoadError && styles.presenceUnavailable]}>
          {loadingFriends ? 'Loading…' : friendsLoadError ? 'Presence unavailable' : `${onlineIds.size} online now`}
        </Text>
      </View>
      {loadingFriends ? (
        <Card style={styles.loadingCard}>
          <ActivityIndicator color={colors.gold} />
        </Card>
      ) : friendsLoadError ? (
        <EmptyCollection
          title="Your circle is unavailable"
          description="Your friends could not be loaded. Open the Friends tab and refresh to try again."
        />
      ) : friends.length === 0 ? (
        <EmptyCollection
          title="Your circle starts here"
          description="Add friends to see their real online status here."
        />
      ) : (
        <Card style={styles.circleCard}>
          {friends.slice(0, 3).map((friend, index) => {
            const online = onlineIds.has(friend.user_id);
            const friendAvatar = lowDataMode ? null : avatarUrl(friend.avatar_path);
            const isLast = index === Math.min(friends.length, 3) - 1;
            return (
              <View key={friend.user_id} style={[styles.friendRow, !isLast && styles.friendRowDivider]}>
                {friendAvatar ? (
                  <View style={styles.friendAvatarWrap}>
                    <Image source={{ uri: friendAvatar }} style={styles.friendAvatar} />
                    {online ? <View style={styles.friendOnlineDot} /> : null}
                  </View>
                ) : (
                  <Avatar initials={initials(friend.display_name)} size={42} online={online} />
                )}
                <View style={styles.friendCopy}>
                  <Text style={styles.friendName}>{friend.display_name}</Text>
                  <Text style={[styles.friendStatus, online ? styles.online : styles.offline]}>
                    {online ? 'Online' : 'Offline'}
                  </Text>
                </View>
                <View style={[styles.statusBadge, online ? styles.statusBadgeOnline : styles.statusBadgeOffline]}>
                  <Text style={[styles.statusBadgeText, online ? styles.online : styles.offline]}>
                    {online ? 'ACTIVE' : 'AWAY'}
                  </Text>
                </View>
              </View>
            );
          })}
          <Button variant="secondary" onPress={() => router.push('/(tabs)/friends')}>
            View friends
          </Button>
        </Card>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing[3] },
  topCopy: { flex: 1, gap: 3 },
  selfAvatarRing: {
    padding: 2,
    borderRadius: 30,
    borderWidth: 1.5,
    borderColor: colors.goldBorder,
    backgroundColor: colors.surface,
  },
  selfAvatar: { width: 52, height: 52, borderRadius: 26 },
  eyebrow: { color: colors.gold, fontSize: 11, letterSpacing: 2.2, fontFamily: 'Manrope_800ExtraBold' },
  heading: { color: colors.text, fontSize: typography.size.heading, fontFamily: 'Manrope_800ExtraBold', marginTop: 4 },
  sub: { color: colors.textMuted, fontSize: typography.size.sm, fontFamily: 'Manrope_400Regular' },
  inviteBanner: { gap: spacing[3], borderColor: colors.gold, backgroundColor: '#131E3A' },
  inviteText: { color: colors.text, fontSize: typography.size.sm, fontFamily: 'Manrope_600SemiBold', lineHeight: 20 },
  hero: {
    position: 'relative',
    overflow: 'hidden',
    gap: spacing[3],
    padding: spacing[5],
    borderColor: 'rgba(242,193,78,0.34)',
    backgroundColor: '#101933',
  },
  heroTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing[2] },
  kickerPill: {
    paddingHorizontal: spacing[2],
    paddingVertical: 4,
    borderRadius: radii.pill,
    backgroundColor: colors.goldSoft,
    borderWidth: 1,
    borderColor: 'rgba(242,193,78,0.24)',
  },
  kicker: { color: colors.gold, fontSize: 10, letterSpacing: 1.3, fontFamily: 'Manrope_800ExtraBold' },
  onlinePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: spacing[3],
    paddingVertical: 5,
    borderRadius: radii.pill,
    backgroundColor: 'rgba(74,222,128,0.10)',
    borderWidth: 1,
    borderColor: 'rgba(74,222,128,0.24)',
  },
  onlineDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.success },
  offlineDot: { backgroundColor: colors.textMuted },
  onlineCount: { color: colors.success, fontSize: typography.size.xs, fontFamily: 'Manrope_600SemiBold' },
  presenceUnavailable: { color: colors.textMuted },
  heroTitle: { color: colors.text, fontSize: 33, lineHeight: 38, fontFamily: 'Manrope_800ExtraBold', maxWidth: 240 },
  heroBody: { color: colors.textMuted, fontSize: typography.size.sm, lineHeight: 21, maxWidth: 260 },
  heroActions: { flexDirection: 'row', gap: spacing[2], marginTop: spacing[1] },
  createButton: { flex: 1, zIndex: 1 },
  joinButton: { minWidth: 114, zIndex: 1 },
  boardMotif: {
    position: 'absolute',
    width: 146,
    height: 146,
    borderRadius: 32,
    borderWidth: 1,
    borderColor: 'rgba(242,193,78,0.20)',
    right: -34,
    top: 24,
    transform: [{ rotate: '45deg' }],
    alignItems: 'center',
    justifyContent: 'center',
  },
  boardInner: { width: 70, height: 70, borderRadius: 40, borderWidth: 1, borderColor: 'rgba(242,193,78,0.28)' },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing[2] },
  sectionTitle: { color: colors.text, fontSize: typography.size.title, fontFamily: 'Manrope_800ExtraBold' },
  liveTagPill: {
    paddingHorizontal: spacing[2],
    paddingVertical: 4,
    borderRadius: radii.pill,
    backgroundColor: colors.goldSoft,
  },
  sectionLink: { color: colors.gold, fontSize: typography.size.xs, fontFamily: 'Manrope_600SemiBold' },
  gameRow: { flexDirection: 'row', alignItems: 'stretch', gap: spacing[3] },
  gameCard: {
    flex: 1,
    minWidth: 0,
    minHeight: 190,
    justifyContent: 'space-between',
    gap: spacing[3],
    padding: spacing[3],
  },
  gameCardTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  gameCardBody: { flex: 1, gap: 4 },
  featuredGameCard: { gap: spacing[3], padding: spacing[4] },
  featuredGameHeader: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing[3] },
  featuredGameCopy: { flex: 1, gap: 2 },
  gameIcon: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
    backgroundColor: colors.goldSoft,
    borderWidth: 1,
    borderColor: colors.goldBorder,
  },
  gameIconText: { color: colors.gold, fontSize: 24 },
  readyBadge: {
    color: colors.success,
    backgroundColor: 'rgba(74,222,128,0.12)',
    borderColor: 'rgba(74,222,128,0.28)',
    borderWidth: 1,
    paddingHorizontal: spacing[2],
    paddingVertical: 3,
    borderRadius: radii.pill,
    overflow: 'hidden',
    fontSize: 9,
    letterSpacing: 0.8,
    fontFamily: 'Manrope_800ExtraBold',
  },
  gameTitle: { color: colors.text, fontSize: typography.size.title, fontFamily: 'Manrope_800ExtraBold' },
  muted: { color: colors.textMuted, fontSize: typography.size.xs, fontFamily: 'Manrope_400Regular', lineHeight: 17 },
  circleCard: { gap: spacing[3] },
  loadingCard: { minHeight: 96, justifyContent: 'center', alignItems: 'center' },
  friendRow: { minHeight: 58, flexDirection: 'row', alignItems: 'center', gap: spacing[3], paddingVertical: 4 },
  friendRowDivider: { borderBottomWidth: 1, borderBottomColor: colors.border, paddingBottom: spacing[3] },
  friendAvatarWrap: { width: 42, height: 42 },
  friendAvatar: { width: 42, height: 42, borderRadius: 21, borderColor: colors.goldBorder, borderWidth: 1.5 },
  friendOnlineDot: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: colors.success,
    borderWidth: 2,
    borderColor: colors.background,
  },
  friendCopy: { flex: 1, gap: 2 },
  friendName: { color: colors.text, fontSize: typography.size.sm, fontFamily: 'Manrope_800ExtraBold' },
  friendStatus: { fontSize: typography.size.xs, fontFamily: 'Manrope_600SemiBold' },
  statusBadge: {
    paddingHorizontal: spacing[2],
    paddingVertical: 4,
    borderRadius: radii.pill,
    borderWidth: 1,
  },
  statusBadgeOnline: {
    backgroundColor: 'rgba(74,222,128,0.10)',
    borderColor: 'rgba(74,222,128,0.24)',
  },
  statusBadgeOffline: {
    backgroundColor: colors.surfaceRaised,
    borderColor: colors.border,
  },
  statusBadgeText: { fontSize: 9, letterSpacing: 0.7, fontFamily: 'Manrope_800ExtraBold' },
  online: { color: colors.success },
  offline: { color: colors.textMuted },
});
