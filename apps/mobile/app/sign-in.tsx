import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button } from '@/components/Button';
import { useAuth } from '@/context/AuthContext';
import { colors, radii, spacing, typography } from '@/theme';

export default function SignInScreen() {
  const { signInWithGoogle } = useAuth();
  const [signingIn, setSigningIn] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleGoogleSignIn = async () => {
    setSigningIn(true);
    setError(null);
    try {
      const completed = await signInWithGoogle();
      if (!completed) setError('Sign-in was cancelled. You can try again when ready.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Google sign-in could not be completed.');
    } finally {
      setSigningIn(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.content}>
        <View style={styles.brandMark}>
          <Text style={styles.brandGlyph}>FC</Text>
        </View>
        <Text style={styles.eyebrow}>YOUR CREW. YOUR GAME.</Text>
        <Text style={styles.title}>Good games{'\n'}start with friends.</Text>
        <Text style={styles.description}>
          Sign in to set up your player card, invite your friends and get ready to play.
        </Text>
        <View style={styles.actionArea}>
          <Button onPress={() => void handleGoogleSignIn()} disabled={signingIn}>
            {signingIn ? 'Connecting…' : 'Continue with Google'}
          </Button>
          {error ? <Text style={styles.error}>{error}</Text> : null}
          <Text style={styles.legal}>
            By continuing, you agree to use Friendly Clash respectfully with people you know.
          </Text>
        </View>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  content: { flex: 1, justifyContent: 'center', paddingHorizontal: spacing[6], paddingVertical: spacing[8] },
  brandMark: {
    width: 68,
    height: 68,
    borderRadius: radii.card,
    backgroundColor: '#111A33',
    borderWidth: 1.5,
    borderColor: colors.goldBorder,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing[8],
    shadowColor: colors.gold,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.22,
    shadowRadius: 14,
    elevation: 6,
  },
  brandGlyph: { color: colors.gold, fontFamily: 'Manrope_800ExtraBold', fontSize: typography.size.heading },
  eyebrow: {
    color: colors.gold,
    fontFamily: 'Manrope_800ExtraBold',
    fontSize: typography.size.xs,
    letterSpacing: 2.2,
    marginBottom: spacing[3],
  },
  title: { color: colors.text, fontFamily: 'Manrope_800ExtraBold', fontSize: typography.size.display, lineHeight: 44 },
  description: {
    color: colors.textMuted,
    fontFamily: 'Manrope_400Regular',
    fontSize: typography.size.body,
    lineHeight: 25,
    marginTop: spacing[4],
    maxWidth: 320,
  },
  actionArea: { marginTop: spacing[10], gap: spacing[3] },
  error: { color: colors.danger, fontFamily: 'Manrope_600SemiBold', fontSize: typography.size.sm },
  legal: {
    color: colors.textMuted,
    fontFamily: 'Manrope_400Regular',
    fontSize: typography.size.xs,
    lineHeight: 18,
    textAlign: 'center',
    marginTop: spacing[2],
  },
});
