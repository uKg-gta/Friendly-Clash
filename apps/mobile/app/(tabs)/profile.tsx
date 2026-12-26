import { useCallback, useEffect, useMemo, useState } from 'react';
import { useFocusEffect, useRouter } from 'expo-router';
import {
  ActivityIndicator,
  Alert,
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import { Avatar, Button, Card } from '@/components';
import { useAuth } from '@/context/AuthContext';
import { useLowDataMode } from '@/context/LowDataModeContext';
import { AVATAR_PRESETS, type AvatarPresetId } from '@/lib/avatar-presets';
import { supabase } from '@/lib/supabase';
import { validateDisplayName, validateUsername } from '@/lib/profile-validation.js';
import type { Json, MatchHistoryEntry, MatchStats } from '@/lib/database.types';
import { appendUniqueMatchHistory, getNextMatchHistoryCursor } from '@/lib/match-history';
import { colors, radii, spacing, typography } from '@/theme';

function describeMatchStats(value: Json, game?: string): string {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return 'Stats unavailable';
  if (game === 'uno') {
    const stats = value as {
      cardsPlayed?: number;
      cardsDrawn?: number;
      drawPenaltiesInflicted?: number;
    };
    return `${stats.cardsPlayed ?? 0} played · ${stats.cardsDrawn ?? 0} drawn · +${stats.drawPenaltiesInflicted ?? 0} dealt`;
  }
  if (game === 'carrom') {
    const stats = value as {
      shotsTaken?: number;
      coinsPocketed?: number;
      pointsScored?: number;
    };
    return `${stats.shotsTaken ?? 0} shots · ${stats.coinsPocketed ?? 0} pocketed · ${stats.pointsScored ?? 0} pts`;
  }
  if (game === 'scribble') {
    const stats = value as {
      pointsScored?: number;
      correctGuesses?: number;
      wordsDrawn?: number;
    };
    return `${stats.pointsScored ?? 0} pts · ${stats.correctGuesses ?? 0} guessed · ${stats.wordsDrawn ?? 0} drawn`;
  }
  if (game === 'guess_the_person') {
    const stats = value as {
      questionsAsked?: number;
      charactersFlipped?: number;
      correctGuess?: number;
    };
    return `${stats.questionsAsked ?? 0} questions · ${stats.charactersFlipped ?? 0} flipped · ${stats.correctGuess ? 'guessed it' : 'deduced'}`;
  }
  if (game === 'darts') {
    const stats = value as {
      dartsThrown?: number;
      totalPoints?: number;
      bullseyes?: number;
      highestTurn?: number;
    };
    return `${stats.totalPoints ?? 0} pts · ${stats.dartsThrown ?? 0} darts · ${stats.bullseyes ?? 0} bulls · best ${stats.highestTurn ?? 0}`;
  }
  if (game === 'pen_fight') {
    const stats = value as {
      roundsWon?: number;
      knockoffs?: number;
      flicks?: number;
    };
    return `${stats.roundsWon ?? 0} rounds · ${stats.knockoffs ?? 0} knockoffs · ${stats.flicks ?? 0} flicks`;
  }
  const stats = value as { rolls?: number; sixes?: number; captures?: number };
  return `${stats.rolls ?? 0} rolls · ${stats.sixes ?? 0} sixes · ${stats.captures ?? 0} captures`;
}

function describeMatchTitle(entry: MatchHistoryEntry): string {
  if (entry.game === 'uno') return 'UNO';
  if (entry.game === 'carrom') {
    if (
      typeof entry.result_summary === 'object' &&
      entry.result_summary !== null &&
      !Array.isArray(entry.result_summary)
    ) {
      const ruleset = (entry.result_summary as { ruleset?: unknown }).ruleset;
      if (ruleset === 'freestyle') return 'Freestyle Carrom';
    }
    return 'Classic Carrom';
  }
  if (entry.game === 'scribble') {
    if (
      typeof entry.result_summary === 'object' &&
      entry.result_summary !== null &&
      !Array.isArray(entry.result_summary)
    ) {
      const ruleset = (entry.result_summary as { ruleset?: unknown }).ruleset;
      if (ruleset === 'indian_mix') return 'Scribble (Indian Mix)';
    }
    return 'Scribble';
  }
  if (entry.game === 'guess_the_person') return 'Guess the Person';
  if (entry.game === 'darts') {
    if (
      typeof entry.result_summary === 'object' &&
      entry.result_summary !== null &&
      !Array.isArray(entry.result_summary)
    ) {
      const ruleset = (entry.result_summary as { ruleset?: unknown }).ruleset;
      if (ruleset === '501') return 'Darts (501)';
      if (ruleset === 'high_score') return 'Darts (High Score)';
    }
    return 'Darts (301)';
  }
  if (entry.game === 'pen_fight') {
    if (
      typeof entry.result_summary === 'object' &&
      entry.result_summary !== null &&
      !Array.isArray(entry.result_summary)
    ) {
      const ruleset = (entry.result_summary as { ruleset?: unknown }).ruleset;
      if (ruleset === 'best_of_5') return 'Pen Fight (Best of 5)';
    }
    return 'Pen Fight (Best of 3)';
  }
  if (entry.game !== 'ludo') return entry.game;
  if (
    typeof entry.result_summary === 'object' &&
    entry.result_summary !== null &&
    !Array.isArray(entry.result_summary)
  ) {
    const ruleset = (entry.result_summary as { ruleset?: unknown }).ruleset;
    if (ruleset === 'quick_clash') return 'Quick Clash Ludo';
  }
  return 'Classic Ludo';
}

export default function ProfileScreen() {
  const { session, profile, saveProfile, reloadProfile, signOut, deleteAccount } = useAuth();
  const { lowDataMode } = useLowDataMode();
  const router = useRouter();
  const [displayName, setDisplayName] = useState(profile?.display_name ?? '');
  const [username, setUsername] = useState(profile?.username ?? '');
  const [saving, setSaving] = useState(false);
  const [savingPreset, setSavingPreset] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [matchStats, setMatchStats] = useState<MatchStats | null>(null);
  const [friendsCount, setFriendsCount] = useState<number | null>(null);
  const [matchHistory, setMatchHistory] = useState<MatchHistoryEntry[]>([]);
  const [historyCursor, setHistoryCursor] = useState<ReturnType<typeof getNextMatchHistoryCursor>>(null);
  const [statsLoading, setStatsLoading] = useState(false);
  const [historyLoadingMore, setHistoryLoadingMore] = useState(false);
  const [hasMoreHistory, setHasMoreHistory] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [editOpen, setEditOpen] = useState(false);

  useEffect(() => {
    setDisplayName(profile?.display_name ?? '');
    setUsername(profile?.username ?? '');
  }, [profile?.display_name, profile?.username]);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      if (!session?.user.id) {
        setMatchStats(null);
        setFriendsCount(null);
        setMatchHistory([]);
        setHistoryCursor(null);
        setHasMoreHistory(false);
        return () => {
          active = false;
        };
      }

      const loadMatchData = async () => {
        setStatsLoading(true);
        setHistoryError(null);
        try {
          const [statsResult, historyResult, friendsResult] = await Promise.all([
            supabase.rpc('get_my_match_stats'),
            supabase.rpc('get_my_match_history', {
              p_limit: 3,
              p_before_ended_at: null,
              p_before_match_id: null,
            }),
            supabase.rpc('get_friend_connections'),
          ]);
          if (statsResult.error) throw statsResult.error;
          if (historyResult.error) throw historyResult.error;
          if (!active) return;
          const page = historyResult.data ?? [];
          setMatchStats(statsResult.data?.[0] ?? null);
          setFriendsCount(
            friendsResult.error ? null : (friendsResult.data ?? []).filter((item) => item.status === 'accepted').length,
          );
          setMatchHistory(page);
          setHistoryCursor(getNextMatchHistoryCursor(page));
          setHasMoreHistory(page.length === 3);
        } catch (cause) {
          if (active) setHistoryError(cause instanceof Error ? cause.message : 'Match stats could not be loaded.');
        } finally {
          if (active) setStatsLoading(false);
        }
      };

      void loadMatchData();
      return () => {
        active = false;
      };
    }, [session?.user.id]),
  );

  const loadMoreHistory = async () => {
    if (!historyCursor || historyLoadingMore || !hasMoreHistory) return;
    setHistoryLoadingMore(true);
    setHistoryError(null);
    try {
      const { data, error: historyLoadError } = await supabase.rpc('get_my_match_history', {
        p_limit: 15,
        ...historyCursor,
      });
      if (historyLoadError) throw historyLoadError;
      const page = data ?? [];
      setMatchHistory((current) => appendUniqueMatchHistory(current, page));
      const nextCursor = getNextMatchHistoryCursor(page);
      if (nextCursor) setHistoryCursor(nextCursor);
      setHasMoreHistory(false);
    } catch (cause) {
      setHistoryError(cause instanceof Error ? cause.message : 'More match history could not be loaded.');
    } finally {
      setHistoryLoadingMore(false);
    }
  };

  const avatarUrl = useMemo(() => {
    if (lowDataMode || !profile?.avatar_path) return null;
    return supabase.storage.from('avatars').getPublicUrl(profile.avatar_path).data.publicUrl;
  }, [lowDataMode, profile?.avatar_path]);

  const handleSave = async () => {
    const validName = validateDisplayName(displayName);
    const validUsername = validateUsername(username);
    if (!validName.ok) return setError(validName.message);
    if (!validUsername.ok) return setError(validUsername.message);

    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      await saveProfile({ username: validUsername.value, display_name: validName.value });
      setMessage('Your player card is up to date.');
      setEditOpen(false);
    } catch (cause) {
      const detail = cause instanceof Error ? cause.message : 'Profile could not be updated.';
      setError(
        detail.toLowerCase().includes('duplicate') || detail.toLowerCase().includes('unique')
          ? 'That username is already taken. Try another one.'
          : detail,
      );
    } finally {
      setSaving(false);
    }
  };

  const handleSelectPreset = async (preset: AvatarPresetId | null) => {
    setSavingPreset(true);
    setError(null);
    setMessage(null);
    try {
      const { error: presetError } = await supabase.rpc('set_my_avatar_preset', { p_preset: preset });
      if (presetError) throw presetError;
      await reloadProfile();
      setMessage(preset ? 'Avatar preset updated.' : 'Avatar preset cleared.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not update avatar preset.');
    } finally {
      setSavingPreset(false);
    }
  };

  const handleAvatar = async () => {
    setUploading(true);
    setError(null);
    setMessage(null);
    let newPath: string | null = null;

    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.82,
      });
      if (result.canceled || !result.assets[0]) return;

      const asset = result.assets[0];
      if (asset.fileSize && asset.fileSize > 5 * 1024 * 1024) {
        throw new Error('Choose an image smaller than 5 MB.');
      }
      const mimeType = asset.mimeType ?? 'image/jpeg';
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(mimeType)) {
        throw new Error('Choose a JPEG, PNG or WebP image.');
      }
      const extension = mimeType === 'image/png' ? 'png' : mimeType === 'image/webp' ? 'webp' : 'jpg';
      const response = await fetch(asset.uri);
      if (!response.ok) throw new Error('The selected image could not be read.');
      const imageData = await response.arrayBuffer();
      if (imageData.byteLength > 5 * 1024 * 1024) {
        throw new Error('Choose an image smaller than 5 MB.');
      }
      const suffix = Math.random().toString(36).slice(2, 8);
      newPath = `${session?.user.id}/${Date.now()}-${suffix}.${extension}`;

      const { error: uploadError } = await supabase.storage.from('avatars').upload(newPath, imageData, {
        contentType: mimeType,
        cacheControl: '3600',
        upsert: false,
      });
      if (uploadError) throw uploadError;

      const previousPath = profile?.avatar_path ?? null;
      await saveProfile({
        username: profile?.username ?? username,
        display_name: profile?.display_name ?? displayName,
        avatar_path: newPath,
      });
      newPath = null;
      if (previousPath) await supabase.storage.from('avatars').remove([previousPath]);
      setMessage('Avatar updated.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Avatar upload failed.');
      if (newPath) await supabase.storage.from('avatars').remove([newPath]);
    } finally {
      setUploading(false);
    }
  };

  const handleDelete = () => {
    Alert.alert(
      'Delete your account?',
      'This permanently deletes your Friendly Clash account, player card and avatar files. This cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete account',
          style: 'destructive',
          onPress: () => {
            setDeleting(true);
            setError(null);
            void deleteAccount().catch((cause) => {
              setError(cause instanceof Error ? cause.message : 'Account deletion failed.');
              setDeleting(false);
            });
          },
        },
      ],
    );
  };

  const initialLetter = (profile?.display_name.trim().charAt(0) ?? 'F').toUpperCase();

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.eyebrow}>YOUR IDENTITY</Text>
        <View style={styles.titleRow}>
          <Text style={styles.title}>Player card</Text>
          {profile?.is_verified === true ? (
            <View style={styles.verifiedBadge}>
              <Text style={styles.verifiedText}>✓ VERIFIED PLAYER</Text>
            </View>
          ) : null}
        </View>
        <View style={styles.avatarPanel}>
          <View style={styles.avatarFrame}>
            {avatarUrl ? (
              <Image source={{ uri: avatarUrl }} accessibilityLabel="Profile avatar" style={styles.avatar} />
            ) : (
              <Avatar initials={initialLetter} preset={profile?.avatar_preset} size={84} />
            )}
          </View>
          <View style={styles.avatarText}>
            <Text style={styles.avatarHeading}>{profile?.display_name || 'Player'}</Text>
            <Text style={styles.avatarHandle}>@{profile?.username || 'player'}</Text>
            <Button
              variant="secondary"
              style={styles.editButton}
              onPress={() => {
                setError(null);
                setMessage(null);
                setDisplayName(profile?.display_name ?? '');
                setUsername(profile?.username ?? '');
                setEditOpen(true);
              }}
              disabled={deleting}
            >
              Edit
            </Button>
          </View>
        </View>

        <Card style={styles.presetPanel}>
          <View style={styles.presetHeader}>
            <Text style={styles.avatarHeading}>Avatar presets</Text>
            {profile?.avatar_preset ? (
              <Pressable onPress={() => void handleSelectPreset(null)} disabled={savingPreset}>
                <Text style={styles.clearPreset}>Clear</Text>
              </Pressable>
            ) : null}
          </View>
          <Text style={styles.helper}>Pick a crest for your player card when no photo is shown.</Text>
          <View style={styles.presetGrid}>
            {AVATAR_PRESETS.map((preset) => {
              const selected = profile?.avatar_preset === preset.id;
              return (
                <Pressable
                  key={preset.id}
                  disabled={savingPreset}
                  onPress={() => void handleSelectPreset(preset.id)}
                  accessibilityRole="button"
                  accessibilityLabel={`${preset.label} avatar preset`}
                  style={[
                    styles.presetTile,
                    { backgroundColor: preset.background, borderColor: selected ? preset.accent : colors.border },
                  ]}
                >
                  <Text style={[styles.presetGlyph, { color: preset.accent }]}>{preset.glyph}</Text>
                  <Text style={styles.presetLabel}>{preset.label}</Text>
                </Pressable>
              );
            })}
          </View>
        </Card>

        <View style={styles.statsPanel}>
          <Text style={styles.avatarHeading}>Match stats</Text>
          {statsLoading ? (
            <ActivityIndicator color={colors.gold} />
          ) : (
            <View style={styles.statsGrid}>
              {[
                { label: 'MATCHES', value: matchStats ? String(matchStats.played) : '—' },
                { label: 'WIN RATE', value: matchStats ? `${Number(matchStats.win_rate).toFixed(1)}%` : '—' },
                { label: 'FRIENDS', value: friendsCount === null ? '—' : String(friendsCount) },
                { label: 'WINS', value: matchStats ? String(matchStats.won) : '—' },
                { label: 'CURRENT STREAK', value: matchStats ? String(matchStats.current_streak) : '—' },
                { label: 'BEST STREAK', value: matchStats ? String(matchStats.best_streak) : '—' },
              ].map((item) => (
                <View style={styles.statsTile} key={item.label}>
                  <Text style={styles.statsValue}>{item.value}</Text>
                  <Text style={styles.statsLabel}>{item.label}</Text>
                </View>
              ))}
            </View>
          )}
        </View>

        <View style={styles.historyPanel}>
          <Text style={styles.avatarHeading}>Match history</Text>
          {matchHistory.length === 0 && !statsLoading ? (
            <Text style={styles.helper}>Your completed and abandoned matches will appear here.</Text>
          ) : null}
          {matchHistory.map((entry) => (
            <View style={styles.historyRow} key={entry.match_id}>
              <View style={styles.historyText}>
                <Text style={styles.historyTitle}>{describeMatchTitle(entry)}</Text>
                <Text style={styles.helper}>
                  {new Date(entry.ended_at).toLocaleDateString()} ·{' '}
                  {entry.status === 'abandoned' ? 'Abandoned' : entry.won ? 'Victory' : 'Finished'}
                </Text>
                <Text style={styles.helper}>{describeMatchStats(entry.stats, entry.game)}</Text>
              </View>
              <View
                style={[
                  styles.outcomePill,
                  entry.won && styles.outcomePillWon,
                  entry.status === 'abandoned' && styles.outcomePillMuted,
                ]}
              >
                <Text
                  style={[
                    styles.historyOutcome,
                    entry.won && styles.historyOutcomeWon,
                    entry.status === 'abandoned' && styles.historyOutcomeMuted,
                  ]}
                >
                  {entry.status === 'abandoned' ? 'ABANDONED' : entry.won ? 'WON' : `PLACE ${entry.placement ?? 2}`}
                </Text>
              </View>
            </View>
          ))}
          {historyError ? <Text style={styles.error}>{historyError}</Text> : null}
          {hasMoreHistory ? (
            <Button variant="secondary" onPress={() => void loadMoreHistory()} disabled={historyLoadingMore}>
              {historyLoadingMore ? 'Loading…' : 'Load more matches'}
            </Button>
          ) : null}
        </View>

        <View style={styles.fieldGroup}>
          <Text style={styles.label}>EMAIL</Text>
          <View style={styles.readOnlyField}>
            <Text style={styles.readOnlyText}>{session?.user.email ?? 'Google account'}</Text>
          </View>
        </View>

        {message ? <Text style={styles.success}>{message}</Text> : null}
        {error ? <Text style={styles.error}>{error}</Text> : null}
        {deleting ? (
          <View style={styles.deleting}>
            <ActivityIndicator color={colors.danger} />
            <Text style={styles.helper}>Deleting account…</Text>
          </View>
        ) : (
          <>
            <Button
              variant="secondary"
              onPress={() => {
                setError(null);
                void signOut().catch((cause) => {
                  setError(cause instanceof Error ? cause.message : 'Could not sign out right now.');
                });
              }}
              disabled={saving || uploading}
            >
              Sign out
            </Button>
            <Button variant="ghost" onPress={handleDelete} disabled={saving || uploading}>
              Delete account
            </Button>
          </>
        )}

        <View style={styles.settingsPanel}>
          <View style={styles.settingsCopy}>
            <Text style={styles.avatarHeading}>Settings</Text>
            <Text style={styles.helper}>App preferences, privacy, and diagnostic information</Text>
          </View>
          <Button variant="secondary" onPress={() => router.push('/(tabs)/settings')}>
            Open settings
          </Button>
        </View>
      </ScrollView>

      <Modal visible={editOpen} transparent animationType="fade" onRequestClose={() => setEditOpen(false)}>
        <View style={styles.modalBackdrop}>
          <Card style={styles.modalCard}>
            <Text style={styles.modalTitle}>Edit player card</Text>
            <Button variant="secondary" onPress={() => void handleAvatar()} disabled={uploading || saving}>
              {uploading ? 'Uploading…' : 'Change photo'}
            </Button>
            <View style={styles.fieldGroup}>
              <Text style={styles.label}>DISPLAY NAME</Text>
              <TextInput
                accessibilityLabel="Display name"
                value={displayName}
                onChangeText={setDisplayName}
                maxLength={40}
                autoCapitalize="words"
                placeholder="Your name"
                placeholderTextColor={colors.textMuted}
                style={styles.input}
              />
            </View>
            <View style={styles.fieldGroup}>
              <Text style={styles.label}>USERNAME</Text>
              <TextInput
                accessibilityLabel="Username"
                value={username}
                onChangeText={setUsername}
                maxLength={20}
                autoCapitalize="none"
                autoCorrect={false}
                placeholder="your_username"
                placeholderTextColor={colors.textMuted}
                style={styles.input}
              />
              <Text style={styles.helper}>Unique · 3–20 letters, numbers or underscores</Text>
            </View>
            {error ? <Text style={styles.error}>{error}</Text> : null}
            <View style={styles.modalActions}>
              <Button
                style={styles.modalActionButton}
                variant="ghost"
                onPress={() => setEditOpen(false)}
                disabled={saving || uploading}
              >
                Cancel
              </Button>
              <Button style={styles.modalActionButton} onPress={() => void handleSave()} disabled={saving || uploading}>
                {saving ? 'Saving…' : 'Save'}
              </Button>
            </View>
          </Card>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  content: { paddingHorizontal: spacing[5], paddingTop: spacing[4], paddingBottom: spacing[8], gap: spacing[5] },
  eyebrow: { color: colors.gold, fontFamily: 'Manrope_800ExtraBold', fontSize: typography.size.xs, letterSpacing: 1.7 },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing[2] },
  title: { color: colors.text, fontFamily: 'Manrope_800ExtraBold', fontSize: typography.size.heading },
  verifiedBadge: {
    paddingHorizontal: spacing[3],
    paddingVertical: 6,
    borderRadius: radii.pill,
    backgroundColor: 'rgba(242,193,78,0.16)',
    borderWidth: 1,
    borderColor: colors.gold,
  },
  verifiedText: { color: colors.gold, fontFamily: 'Manrope_800ExtraBold', fontSize: 10, letterSpacing: 0.9 },
  avatarPanel: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[4],
    padding: spacing[4],
    borderRadius: radii.card,
    borderWidth: 1,
    borderColor: colors.goldBorder,
    backgroundColor: '#101933',
  },
  avatarFrame: {
    width: 84,
    height: 84,
    borderRadius: 42,
    backgroundColor: colors.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderWidth: 1.5,
    borderColor: colors.goldBorder,
  },
  avatar: { width: '100%', height: '100%' },
  avatarText: { flex: 1, gap: spacing[1] },
  avatarHeading: { color: colors.text, fontFamily: 'Manrope_800ExtraBold', fontSize: typography.size.body },
  avatarHandle: { color: colors.textMuted, fontFamily: 'Manrope_600SemiBold', fontSize: typography.size.xs },
  editButton: { minHeight: 40, marginTop: spacing[1] },
  helper: { color: colors.textMuted, fontFamily: 'Manrope_400Regular', fontSize: typography.size.xs },
  presetPanel: { gap: spacing[2], padding: spacing[3] },
  presetHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  clearPreset: { color: colors.gold, fontFamily: 'Manrope_600SemiBold', fontSize: typography.size.xs },
  presetGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  presetTile: {
    width: '23%',
    minHeight: 36,
    borderRadius: radii.control,
    borderWidth: 1.5,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: 4,
    paddingHorizontal: 4,
  },
  presetGlyph: { fontSize: 14 },
  presetLabel: { color: colors.text, fontFamily: 'Manrope_600SemiBold', fontSize: 10 },
  settingsPanel: {
    gap: spacing[3],
    padding: spacing[4],
    borderRadius: radii.card,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  settingsCopy: { gap: spacing[1] },
  statsPanel: {
    gap: spacing[3],
    padding: spacing[4],
    borderRadius: radii.card,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  statsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing[2] },
  statsTile: {
    width: '31.5%',
    minHeight: 70,
    justifyContent: 'center',
    gap: spacing[1],
    padding: spacing[3],
    borderRadius: radii.control,
    backgroundColor: colors.surfaceRaised,
    borderWidth: 1,
    borderColor: colors.border,
  },
  statsValue: { color: colors.gold, fontFamily: 'Manrope_800ExtraBold', fontSize: typography.size.title },
  statsLabel: { color: colors.textMuted, fontFamily: 'Manrope_800ExtraBold', fontSize: typography.size.xs },
  historyPanel: {
    gap: spacing[3],
    padding: spacing[4],
    borderRadius: radii.card,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  historyRow: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing[3],
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    paddingVertical: spacing[2],
  },
  historyText: { flex: 1, gap: spacing[1] },
  historyTitle: { color: colors.text, fontFamily: 'Manrope_600SemiBold', fontSize: typography.size.sm },
  outcomePill: {
    paddingHorizontal: spacing[2],
    paddingVertical: 5,
    borderRadius: radii.pill,
    backgroundColor: colors.goldSoft,
    borderWidth: 1,
    borderColor: colors.goldBorder,
  },
  outcomePillWon: {
    backgroundColor: 'rgba(74,222,128,0.12)',
    borderColor: 'rgba(74,222,128,0.30)',
  },
  outcomePillMuted: {
    backgroundColor: colors.surfaceRaised,
    borderColor: colors.border,
  },
  historyOutcome: { color: colors.gold, fontFamily: 'Manrope_800ExtraBold', fontSize: 10, letterSpacing: 0.6 },
  historyOutcomeWon: { color: colors.success },
  historyOutcomeMuted: { color: colors.textMuted },
  fieldGroup: { gap: spacing[2] },
  label: {
    color: colors.textMuted,
    fontFamily: 'Manrope_800ExtraBold',
    fontSize: typography.size.xs,
    letterSpacing: 1,
  },
  input: {
    minHeight: 50,
    backgroundColor: colors.surface,
    color: colors.text,
    borderRadius: radii.control,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing[4],
    fontFamily: 'Manrope_600SemiBold',
    fontSize: typography.size.body,
  },
  readOnlyField: {
    minHeight: 50,
    justifyContent: 'center',
    borderRadius: radii.control,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    paddingHorizontal: spacing[4],
  },
  readOnlyText: { color: colors.textMuted, fontFamily: 'Manrope_600SemiBold', fontSize: typography.size.sm },
  success: { color: colors.success, fontFamily: 'Manrope_600SemiBold', fontSize: typography.size.sm },
  error: { color: colors.danger, fontFamily: 'Manrope_600SemiBold', fontSize: typography.size.sm },
  deleting: { alignItems: 'center', gap: spacing[2], paddingVertical: spacing[2] },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(7, 11, 22, 0.78)',
    justifyContent: 'center',
    paddingHorizontal: spacing[5],
  },
  modalCard: { gap: spacing[3] },
  modalTitle: { color: colors.text, fontFamily: 'Manrope_800ExtraBold', fontSize: typography.size.title },
  modalActions: { flexDirection: 'row', gap: spacing[2], paddingTop: spacing[1] },
  modalActionButton: { flex: 1 },
});
