import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Modal, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Button } from '@/components/Button';
import {
  cancelApkDownload,
  checkForInstalledAppUpdate,
  downloadAndInstallApk,
  formatBytes,
  getInstalledAppVersion,
  getInstalledVersionCode,
  hasNativeApkUpdater,
  openReleaseInBrowser,
  type ApkDownloadProgress,
  type AppUpdateInfo,
} from '@/lib/app-updater';
import { checkAndFetchOtaUpdate, reloadToApplyOtaUpdate } from '@/lib/ota-updates';
import { colors, radii, spacing, typography } from '@/theme';

type DownloadState = 'idle' | 'downloading' | 'permission_required' | 'error';

type AppUpdateContextValue = {
  readonly currentVersion: string;
  readonly currentVersionCode: number;
  readonly checking: boolean;
  readonly availableUpdate: AppUpdateInfo | null;
  readonly lastCheckedAt: number | null;
  readonly checkError: string | null;
  readonly downloadState: DownloadState;
  readonly downloadProgress: ApkDownloadProgress | null;
  readonly downloadError: string | null;
  readonly otaReady: boolean;
  readonly checkNow: (options?: { readonly silent?: boolean }) => Promise<void>;
  readonly openUpdateModal: () => void;
  readonly applyOtaUpdate: () => Promise<void>;
};

const AppUpdateContext = createContext<AppUpdateContextValue | null>(null);

export function AppUpdateProvider({ children }: { readonly children: ReactNode }) {
  const currentVersion = getInstalledAppVersion();
  const currentVersionCode = getInstalledVersionCode();
  const [checking, setChecking] = useState(false);
  const [availableUpdate, setAvailableUpdate] = useState<AppUpdateInfo | null>(null);
  const [lastCheckedAt, setLastCheckedAt] = useState<number | null>(null);
  const [checkError, setCheckError] = useState<string | null>(null);
  const [modalVisible, setModalVisible] = useState(false);
  const [downloadState, setDownloadState] = useState<DownloadState>('idle');
  const [downloadProgress, setDownloadProgress] = useState<ApkDownloadProgress | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [otaReady, setOtaReady] = useState(false);
  const [otaModalVisible, setOtaModalVisible] = useState(false);
  const dismissedVersionRef = useRef<number | null>(null);

  const checkNow = useCallback(async (options?: { readonly silent?: boolean }) => {
    setChecking(true);
    if (!options?.silent) setCheckError(null);
    try {
      const result = await checkForInstalledAppUpdate();
      setLastCheckedAt(Date.now());
      if (result.status === 'update_available') {
        setAvailableUpdate(result.update);
        setCheckError(null);
        if (!options?.silent || dismissedVersionRef.current !== result.update.versionCode) {
          setModalVisible(true);
        }
      } else if (result.status === 'up_to_date') {
        setAvailableUpdate(null);
        setCheckError(null);
        const otaResult = await checkAndFetchOtaUpdate();
        if (otaResult.status === 'downloaded') {
          setOtaReady(true);
          setOtaModalVisible(true);
        } else if (otaResult.status === 'error' && !options?.silent) {
          setCheckError(otaResult.reason);
        }
      } else {
        const otaResult = await checkAndFetchOtaUpdate();
        if (otaResult.status === 'downloaded') {
          setOtaReady(true);
          setOtaModalVisible(true);
          setCheckError(null);
        } else if (!options?.silent) {
          setCheckError(result.reason);
        }
      }
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const timer = setTimeout(() => {
      void checkNow({ silent: true });
    }, 2_500);
    return () => clearTimeout(timer);
  }, [checkNow]);

  const startUpdate = useCallback(async () => {
    if (!availableUpdate || downloadState === 'downloading') return;
    setDownloadError(null);
    setDownloadProgress(null);
    setDownloadState('downloading');
    try {
      const outcome = await downloadAndInstallApk(availableUpdate.apkUrl, (progress) => {
        setDownloadProgress(progress);
      });
      if (outcome === 'permission_required') {
        setDownloadState('permission_required');
      } else if (outcome === 'cancelled') {
        setDownloadState('idle');
        setDownloadProgress(null);
      } else {
        setDownloadState('idle');
      }
    } catch (error) {
      setDownloadState('error');
      setDownloadError(error instanceof Error ? error.message : 'Download failed. Try again or download in browser.');
    }
  }, [availableUpdate, downloadState]);

  const cancelUpdate = useCallback(() => {
    cancelApkDownload();
    setDownloadState('idle');
    setDownloadProgress(null);
  }, []);

  const dismissModal = useCallback(() => {
    if (downloadState === 'downloading') return;
    if (availableUpdate) dismissedVersionRef.current = availableUpdate.versionCode;
    setModalVisible(false);
  }, [availableUpdate, downloadState]);

  const openUpdateModal = useCallback(() => {
    if (availableUpdate) {
      setDownloadError(null);
      setModalVisible(true);
    } else if (otaReady) {
      setOtaModalVisible(true);
    }
  }, [availableUpdate, otaReady]);

  const applyOtaUpdate = useCallback(async () => {
    setOtaModalVisible(false);
    await reloadToApplyOtaUpdate();
  }, []);

  const value = useMemo<AppUpdateContextValue>(
    () => ({
      currentVersion,
      currentVersionCode,
      checking,
      availableUpdate,
      lastCheckedAt,
      checkError,
      downloadState,
      downloadProgress,
      downloadError,
      otaReady,
      checkNow,
      openUpdateModal,
      applyOtaUpdate,
    }),
    [
      applyOtaUpdate,
      availableUpdate,
      checkError,
      checkNow,
      checking,
      currentVersion,
      currentVersionCode,
      downloadError,
      downloadProgress,
      downloadState,
      lastCheckedAt,
      openUpdateModal,
      otaReady,
    ],
  );

  const percent =
    downloadProgress && downloadProgress.progress >= 0 ? Math.round(downloadProgress.progress * 100) : null;

  return (
    <AppUpdateContext.Provider value={value}>
      {children}
      <Modal
        visible={modalVisible && availableUpdate !== null}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={dismissModal}
      >
        <View style={styles.backdrop}>
          <Pressable style={StyleSheet.absoluteFill} onPress={dismissModal} />
          {availableUpdate ? (
            <View style={styles.card}>
              <Text style={styles.eyebrow}>NEW UPDATE AVAILABLE</Text>
              <Text style={styles.title}>{availableUpdate.title}</Text>
              <View style={styles.metaRow}>
                <Text style={styles.metaBadge}>
                  Build {currentVersionCode} → Build {availableUpdate.versionCode}
                </Text>
                <Text style={styles.metaSize}>{formatBytes(availableUpdate.apkSizeBytes)}</Text>
              </View>
              <Text style={styles.notes} numberOfLines={4}>
                {availableUpdate.releaseNotes}
              </Text>

              {downloadState === 'downloading' ? (
                <View style={styles.progressSection}>
                  <View style={styles.progressTrack}>
                    <View style={[styles.progressFill, { width: `${percent ?? 15}%` }]} />
                  </View>
                  <Text style={styles.progressLabel}>
                    {percent !== null ? `${percent}%` : 'Downloading…'}
                    {downloadProgress && downloadProgress.bytesWritten > 0
                      ? ` · ${formatBytes(downloadProgress.bytesWritten)} / ${formatBytes(
                          downloadProgress.totalBytes > 0 ? downloadProgress.totalBytes : availableUpdate.apkSizeBytes,
                        )}`
                      : ''}
                  </Text>
                </View>
              ) : null}

              {downloadState === 'permission_required' ? (
                <View style={styles.callout}>
                  <Text style={styles.calloutText}>
                    Enable &quot;Allow from this source&quot; for Friendly Clash in Android Settings, then return here
                    and tap Update Now again.
                  </Text>
                </View>
              ) : null}

              {downloadError ? <Text style={styles.error}>{downloadError}</Text> : null}

              <View style={styles.actions}>
                {downloadState === 'downloading' ? (
                  <Button variant="secondary" onPress={cancelUpdate}>
                    Cancel Download
                  </Button>
                ) : (
                  <>
                    <Button onPress={() => void startUpdate()}>
                      {hasNativeApkUpdater() ? 'Update Now' : 'Download APK'}
                    </Button>
                    <Button variant="secondary" onPress={dismissModal}>
                      Later
                    </Button>
                    {downloadState === 'error' ? (
                      <Button variant="ghost" onPress={() => void openReleaseInBrowser(availableUpdate.apkUrl)}>
                        Open in Browser
                      </Button>
                    ) : null}
                  </>
                )}
              </View>
            </View>
          ) : null}
        </View>
      </Modal>
      <Modal
        visible={otaModalVisible && otaReady && availableUpdate === null}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => setOtaModalVisible(false)}
      >
        <View style={styles.backdrop}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setOtaModalVisible(false)} />
          <View style={styles.card}>
            <Text style={styles.eyebrow}>UI UPDATE READY</Text>
            <Text style={styles.title}>Quick update downloaded</Text>
            <Text style={styles.notes}>
              A lightweight update is ready to apply without downloading a full APK. Restart Friendly Clash to use the
              latest fixes.
            </Text>
            <View style={styles.actions}>
              <Button onPress={() => void applyOtaUpdate()}>Restart Now</Button>
              <Button variant="secondary" onPress={() => setOtaModalVisible(false)}>
                Later
              </Button>
            </View>
          </View>
        </View>
      </Modal>
    </AppUpdateContext.Provider>
  );
}

export function useAppUpdate(): AppUpdateContextValue {
  const context = useContext(AppUpdateContext);
  if (!context) {
    throw new Error('useAppUpdate must be used inside AppUpdateProvider.');
  }
  return context;
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(5, 7, 14, 0.78)',
    justifyContent: 'center',
    padding: spacing[5],
  },
  card: {
    backgroundColor: '#101725',
    borderRadius: radii.card,
    borderWidth: 1,
    borderColor: colors.goldBorder,
    padding: spacing[5],
    gap: spacing[3],
  },
  eyebrow: {
    color: colors.gold,
    fontSize: typography.size.xs,
    fontFamily: 'Manrope_800ExtraBold',
    letterSpacing: 1.5,
  },
  title: {
    color: colors.text,
    fontSize: typography.size.title,
    fontFamily: 'Manrope_800ExtraBold',
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing[2],
  },
  metaBadge: {
    color: colors.gold,
    fontSize: typography.size.xs,
    fontFamily: 'Manrope_800ExtraBold',
    backgroundColor: 'rgba(242, 193, 78, 0.14)',
    borderWidth: 1,
    borderColor: colors.goldBorder,
    borderRadius: radii.pill,
    paddingHorizontal: spacing[3],
    paddingVertical: 4,
    overflow: 'hidden',
  },
  metaSize: {
    color: colors.textMuted,
    fontSize: typography.size.xs,
    fontFamily: 'Manrope_600SemiBold',
  },
  notes: {
    color: colors.textMuted,
    fontSize: typography.size.sm,
    lineHeight: 20,
    fontFamily: 'Manrope_400Regular',
  },
  progressSection: {
    gap: spacing[2],
    paddingTop: spacing[1],
  },
  progressTrack: {
    height: 8,
    borderRadius: radii.pill,
    backgroundColor: '#1D2944',
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: radii.pill,
    backgroundColor: colors.gold,
  },
  progressLabel: {
    color: colors.text,
    fontSize: typography.size.xs,
    fontFamily: 'Manrope_600SemiBold',
    textAlign: 'center',
  },
  callout: {
    backgroundColor: 'rgba(242, 193, 78, 0.12)',
    borderWidth: 1,
    borderColor: colors.goldBorder,
    borderRadius: radii.control,
    padding: spacing[3],
  },
  calloutText: {
    color: colors.text,
    fontSize: typography.size.xs,
    lineHeight: 18,
    fontFamily: 'Manrope_600SemiBold',
  },
  error: {
    color: colors.danger,
    fontSize: typography.size.xs,
    fontFamily: 'Manrope_600SemiBold',
  },
  actions: {
    gap: spacing[2],
    paddingTop: spacing[1],
  },
});
