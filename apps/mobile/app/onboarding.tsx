import { useMemo, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button } from '@/components/Button';
import { useAuth } from '@/context/AuthContext';
import { validateDisplayName, validateUsername } from '@/lib/profile-validation.js';
import { colors, radii, spacing, typography } from '@/theme';

export default function OnboardingScreen() {
  const { session, saveProfile, signOut } = useAuth();
  const metadata = session?.user.user_metadata;
  const suggestedName =
    typeof metadata?.full_name === 'string'
      ? metadata.full_name
      : typeof metadata?.name === 'string'
        ? metadata.name
        : '';
  const emailPrefix = session?.user.email?.split('@')[0] ?? 'player';
  const suggestedUsername = useMemo(
    () =>
      emailPrefix
        .toLowerCase()
        .replace(/[^a-z0-9_]/g, '')
        .slice(0, 20) || 'player',
    [emailPrefix],
  );
  const [displayName, setDisplayName] = useState(suggestedName);
  const [username, setUsername] = useState(suggestedUsername);
  const [saving, setSaving] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleContinue = async () => {
    const validName = validateDisplayName(displayName);
    const validUsername = validateUsername(username);
    if (!validName.ok) return setError(validName.message);
    if (!validUsername.ok) return setError(validUsername.message);

    setSaving(true);
    setError(null);
    try {
      await saveProfile({ username: validUsername.value, display_name: validName.value, avatar_path: null });
    } catch (cause) {
      const detail = cause instanceof Error ? cause.message : 'Your player card could not be saved.';
      setError(
        detail.toLowerCase().includes('duplicate') || detail.toLowerCase().includes('unique')
          ? 'That username is already taken. Try another one.'
          : detail,
      );
    } finally {
      setSaving(false);
    }
  };

  const handleSignOut = async () => {
    setSigningOut(true);
    setError(null);
    try {
      await signOut();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not sign out right now.');
    } finally {
      setSigningOut(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <Text style={styles.eyebrow}>FIRST, YOUR PLAYER CARD</Text>
          <Text style={styles.title}>What should friends call you?</Text>
          <Text style={styles.description}>Pick a display name and a unique username. You can change both later.</Text>
          <View style={styles.fieldGroup}>
            <Text style={styles.label}>DISPLAY NAME</Text>
            <TextInput
              accessibilityLabel="Display name"
              value={displayName}
              onChangeText={setDisplayName}
              placeholder="Your name"
              placeholderTextColor={colors.textMuted}
              maxLength={40}
              autoCapitalize="words"
              returnKeyType="next"
              style={styles.input}
            />
          </View>
          <View style={styles.fieldGroup}>
            <Text style={styles.label}>USERNAME</Text>
            <TextInput
              accessibilityLabel="Username"
              value={username}
              onChangeText={setUsername}
              placeholder="your_username"
              placeholderTextColor={colors.textMuted}
              maxLength={20}
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="username"
              returnKeyType="done"
              style={styles.input}
            />
            <Text style={styles.hint}>3–20 characters · letters, numbers and underscores</Text>
          </View>
          {error ? <Text style={styles.error}>{error}</Text> : null}
          <View style={styles.bottom}>
            <Button onPress={() => void handleContinue()} disabled={saving || signingOut}>
              {saving ? 'Saving player card…' : "Let's go"}
            </Button>
            <Button variant="ghost" onPress={() => void handleSignOut()} disabled={saving || signingOut}>
              {signingOut ? 'Signing out…' : 'Use a different account'}
            </Button>
            <Text style={styles.email}>{session?.user.email ?? ''}</Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  flex: { flex: 1 },
  content: { flexGrow: 1, padding: spacing[6], paddingTop: spacing[8] },
  eyebrow: { color: colors.gold, fontFamily: 'Manrope_800ExtraBold', letterSpacing: 1.8, fontSize: typography.size.xs },
  title: {
    color: colors.text,
    fontFamily: 'Manrope_800ExtraBold',
    fontSize: typography.size.heading,
    lineHeight: 34,
    marginTop: spacing[3],
  },
  description: {
    color: colors.textMuted,
    fontFamily: 'Manrope_400Regular',
    fontSize: typography.size.sm,
    lineHeight: 22,
    marginTop: spacing[3],
    marginBottom: spacing[8],
  },
  fieldGroup: { gap: spacing[2], marginBottom: spacing[5] },
  label: {
    color: colors.textMuted,
    fontFamily: 'Manrope_800ExtraBold',
    fontSize: typography.size.xs,
    letterSpacing: 1,
  },
  input: {
    minHeight: 52,
    backgroundColor: colors.surface,
    color: colors.text,
    borderRadius: radii.control,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing[4],
    fontFamily: 'Manrope_600SemiBold',
    fontSize: typography.size.body,
  },
  hint: { color: colors.textMuted, fontFamily: 'Manrope_400Regular', fontSize: typography.size.xs },
  error: { color: colors.danger, fontFamily: 'Manrope_600SemiBold', fontSize: typography.size.sm },
  bottom: { marginTop: 'auto', gap: spacing[3], paddingTop: spacing[5], paddingBottom: spacing[3] },
  email: {
    color: colors.textMuted,
    fontFamily: 'Manrope_400Regular',
    fontSize: typography.size.xs,
    textAlign: 'center',
  },
});
