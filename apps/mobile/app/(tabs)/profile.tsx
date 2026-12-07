import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'expo-router';
import { ActivityIndicator, Alert, Image, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import { Button } from '@/components/Button';
import { useAuth } from '@/context/AuthContext';
import { supabase } from '@/lib/supabase';
import { validateDisplayName, validateUsername } from '@/lib/profile-validation.js';
import { colors, radii, spacing, typography } from '@/theme';

export default function ProfileScreen() {
  const { session, profile, saveProfile, signOut, deleteAccount } = useAuth();
  const router = useRouter();
  const [displayName, setDisplayName] = useState(profile?.display_name ?? '');
  const [username, setUsername] = useState(profile?.username ?? '');
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setDisplayName(profile?.display_name ?? '');
    setUsername(profile?.username ?? '');
  }, [profile?.display_name, profile?.username]);

  const avatarUrl = useMemo(() => {
    if (!profile?.avatar_path) return null;
    return supabase.storage.from('avatars').getPublicUrl(profile.avatar_path).data.publicUrl;
  }, [profile?.avatar_path]);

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

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.eyebrow}>YOUR IDENTITY</Text>
        <Text style={styles.title}>Player card</Text>
        <View style={styles.avatarPanel}>
          <View style={styles.avatarFrame}>
            {avatarUrl ? (
              <Image source={{ uri: avatarUrl }} accessibilityLabel="Profile avatar" style={styles.avatar} />
            ) : (
              <Text style={styles.avatarInitial}>{(profile?.display_name.trim().charAt(0) ?? 'F').toUpperCase()}</Text>
            )}
          </View>
          <View style={styles.avatarText}>
            <Text style={styles.avatarHeading}>Your avatar</Text>
            <Text style={styles.helper}>JPEG, PNG or WebP · Up to 5 MB</Text>
            <Button variant="secondary" onPress={() => void handleAvatar()} disabled={uploading || deleting}>
              {uploading ? 'Uploading…' : 'Choose photo'}
            </Button>
          </View>
        </View>

        <View style={styles.settingsPanel}>
          <View style={styles.settingsCopy}>
            <Text style={styles.avatarHeading}>Settings</Text>
            <Text style={styles.helper}>App preferences and diagnostic information</Text>
          </View>
          <Button variant="secondary" onPress={() => router.push('/(tabs)/settings')}>
            Open settings
          </Button>
        </View>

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
        <View style={styles.fieldGroup}>
          <Text style={styles.label}>EMAIL</Text>
          <View style={styles.readOnlyField}>
            <Text style={styles.readOnlyText}>{session?.user.email ?? 'Google account'}</Text>
          </View>
        </View>

        {message ? <Text style={styles.success}>{message}</Text> : null}
        {error ? <Text style={styles.error}>{error}</Text> : null}
        <Button onPress={() => void handleSave()} disabled={saving || uploading || deleting}>
          {saving ? 'Saving…' : 'Save changes'}
        </Button>
        {deleting ? (
          <View style={styles.deleting}>
            <ActivityIndicator color={colors.danger} />
            <Text style={styles.helper}>Deleting account…</Text>
          </View>
        ) : (
          <>
            <Button variant="secondary" onPress={() => void signOut()} disabled={saving || uploading}>
              Sign out
            </Button>
            <Button variant="ghost" onPress={handleDelete} disabled={saving || uploading}>
              Delete account
            </Button>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  content: { paddingHorizontal: spacing[5], paddingTop: spacing[4], paddingBottom: spacing[8], gap: spacing[5] },
  eyebrow: { color: colors.gold, fontFamily: 'Manrope_800ExtraBold', fontSize: typography.size.xs, letterSpacing: 1.7 },
  title: { color: colors.text, fontFamily: 'Manrope_800ExtraBold', fontSize: typography.size.heading },
  avatarPanel: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[4],
    padding: spacing[4],
    borderRadius: radii.card,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  avatarFrame: {
    width: 84,
    height: 84,
    borderRadius: 42,
    backgroundColor: colors.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.border,
  },
  avatar: { width: '100%', height: '100%' },
  avatarInitial: { color: colors.gold, fontFamily: 'Manrope_800ExtraBold', fontSize: 34 },
  avatarText: { flex: 1, gap: spacing[2] },
  avatarHeading: { color: colors.text, fontFamily: 'Manrope_800ExtraBold', fontSize: typography.size.body },
  helper: { color: colors.textMuted, fontFamily: 'Manrope_400Regular', fontSize: typography.size.xs },
  settingsPanel: {
    gap: spacing[3],
    padding: spacing[4],
    borderRadius: radii.card,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  settingsCopy: { gap: spacing[1] },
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
});
