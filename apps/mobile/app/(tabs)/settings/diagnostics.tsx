import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Constants from 'expo-constants';
import { Button } from '@/components/Button';
import {
  clearCrashRecord,
  readCrashRecord,
  readLudoGraphicsDiagnostics,
  subscribeLudoGraphicsDiagnostics,
  type CrashRecord,
  type LudoGraphicsDiagnostics,
} from '@/lib/diagnostics';
import { runtimeConfig } from '@/lib/runtime-config';
import { colors, radii, spacing, typography } from '@/theme';

type WorkerHealth = {
  status?: string;
  version?: string;
  gitCommitSha?: string;
};

export default function DiagnosticsScreen() {
  const [crash, setCrash] = useState<CrashRecord | null>(null);
  const [ludoGraphics, setLudoGraphics] = useState<LudoGraphicsDiagnostics | null>(() => readLudoGraphicsDiagnostics());
  const [workerVersion, setWorkerVersion] = useState('Not checked');
  const [workerStatus, setWorkerStatus] = useState<string | null>(null);
  const [workerError, setWorkerError] = useState<string | null>(null);
  const [loadingWorker, setLoadingWorker] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const refreshWorker = useCallback(async () => {
    if (!runtimeConfig.gameServerUrl) {
      setWorkerVersion('Not configured');
      setWorkerStatus(null);
      setWorkerError('No Worker URL is configured in this app build.');
      return;
    }

    setLoadingWorker(true);
    setWorkerError(null);
    try {
      const baseUrl = runtimeConfig.gameServerUrl.replace(/\/+$/, '');
      const response = await fetch(`${baseUrl}/health`, { headers: { Accept: 'application/json' } });
      if (!response.ok) throw new Error(`Worker /health returned HTTP ${response.status}`);
      const health = (await response.json()) as WorkerHealth;
      setWorkerStatus(health.status ?? 'Unknown');
      setWorkerVersion(health.version ?? health.gitCommitSha ?? 'Unknown');
    } catch (cause) {
      setWorkerStatus(null);
      setWorkerError(cause instanceof Error ? cause.message : 'Could not read Worker /health.');
      setWorkerVersion('Unavailable');
    } finally {
      setLoadingWorker(false);
    }
  }, []);

  const refreshCrash = useCallback(async () => {
    try {
      setCrash(await readCrashRecord());
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : 'Could not read the saved crash record.');
    }
  }, []);

  useEffect(() => {
    void refreshWorker();
    void refreshCrash();
  }, [refreshWorker, refreshCrash]);

  useEffect(() => subscribeLudoGraphicsDiagnostics(setLudoGraphics), []);

  const clearSavedCrash = async () => {
    setClearing(true);
    setMessage(null);
    try {
      await clearCrashRecord();
      setCrash(null);
      setMessage('Saved crash record cleared.');
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : 'Could not clear the saved crash record.');
    } finally {
      setClearing(false);
    }
  };

  const appVersion = Constants.expoConfig?.version ?? 'Unknown';
  const androidVersionCode = Constants.expoConfig?.android?.versionCode ?? 'Unknown';

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.section}>
          <Text style={styles.eyebrow}>APPLICATION</Text>
          <Text style={styles.label}>App version</Text>
          <Text selectable style={styles.value}>
            {appVersion}
          </Text>
          <Text style={styles.label}>Android versionCode</Text>
          <Text selectable style={styles.value}>
            {String(androidVersionCode)}
          </Text>
        </View>

        <View style={styles.section}>
          <Text style={styles.eyebrow}>LUDO GRAPHICS</Text>
          {ludoGraphics ? (
            <>
              <Text style={styles.label}>Graphics quality</Text>
              <Text selectable style={styles.value}>
                {ludoGraphics.graphicsQuality === 'high' ? 'High · shadows enabled' : 'Standard · shadows disabled'}
              </Text>
              <Text style={styles.label}>Draw calls</Text>
              <Text selectable style={styles.value}>{ludoGraphics.drawCalls}</Text>
              <Text style={styles.label}>Average frame time</Text>
              <Text selectable style={styles.value}>{ludoGraphics.frameTimeMs.toFixed(1)} ms</Text>
              <Text style={styles.helper}>Last sampled {new Date(ludoGraphics.recordedAt).toLocaleTimeString()}</Text>
            </>
          ) : (
            <Text style={styles.helper}>
              No 3D scene sample yet. Open a 3D Ludo match to collect renderer diagnostics.
            </Text>
          )}
        </View>

        <View style={styles.section}>
          <Text style={styles.eyebrow}>ROOM SERVER</Text>
          <Text style={styles.label}>Worker /health version</Text>
          <Text selectable style={styles.value}>
            {workerVersion}
          </Text>
          {workerStatus ? <Text style={styles.helper}>Status: {workerStatus}</Text> : null}
          {workerError ? <Text style={styles.error}>{workerError}</Text> : null}
          {loadingWorker ? <ActivityIndicator color={colors.gold} /> : null}
          <Button variant="secondary" onPress={() => void refreshWorker()} disabled={loadingWorker}>
            Refresh Worker version
          </Button>
        </View>

        <View style={styles.section}>
          <Text style={styles.eyebrow}>LAST SAVED CRASH</Text>
          {crash ? (
            <>
              <Text style={styles.label}>Timestamp</Text>
              <Text selectable style={styles.value}>
                {new Date(crash.timestamp).toLocaleString()}
              </Text>
              <Text style={styles.label}>Fatal</Text>
              <Text style={styles.value}>{crash.isFatal ? 'Yes' : 'No'}</Text>
              <Text style={styles.label}>Message</Text>
              <Text selectable style={styles.message}>
                {crash.message}
              </Text>
              <Text style={styles.label}>Stack</Text>
              <Text selectable style={styles.stack}>
                {crash.stack ?? 'No stack was recorded.'}
              </Text>
              <Button variant="ghost" onPress={() => void clearSavedCrash()} disabled={clearing}>
                {clearing ? 'Clearing…' : 'Clear saved crash'}
              </Button>
            </>
          ) : (
            <>
              <Text style={styles.value}>No saved crash record.</Text>
              <Button variant="ghost" onPress={() => void clearSavedCrash()} disabled={clearing}>
                Clear
              </Button>
            </>
          )}
          <Text style={styles.warning}>
            Crash saving is best-effort. SecureStore writes are asynchronous, so a fatal JavaScript error can terminate
            the process before the write finishes. The app starts the write before invoking the default fatal-error
            handler, but persistence cannot be guaranteed.
          </Text>
          {message ? <Text style={styles.helper}>{message}</Text> : null}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing[5], paddingBottom: spacing[8], gap: spacing[4] },
  section: {
    gap: spacing[2],
    padding: spacing[4],
    borderRadius: radii.card,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  eyebrow: { color: colors.gold, fontFamily: 'Manrope_800ExtraBold', fontSize: typography.size.xs, letterSpacing: 1.4 },
  label: {
    color: colors.textMuted,
    fontFamily: 'Manrope_600SemiBold',
    fontSize: typography.size.xs,
    marginTop: spacing[1],
  },
  value: { color: colors.text, fontFamily: 'Manrope_600SemiBold', fontSize: typography.size.body },
  message: { color: colors.text, fontFamily: 'Manrope_600SemiBold', fontSize: typography.size.sm, lineHeight: 21 },
  stack: { color: colors.textMuted, fontFamily: 'monospace', fontSize: 11, lineHeight: 16 },
  helper: { color: colors.textMuted, fontFamily: 'Manrope_400Regular', fontSize: typography.size.xs },
  error: { color: colors.danger, fontFamily: 'Manrope_600SemiBold', fontSize: typography.size.xs },
  warning: { color: colors.gold, fontFamily: 'Manrope_400Regular', fontSize: typography.size.xs, lineHeight: 18 },
});
