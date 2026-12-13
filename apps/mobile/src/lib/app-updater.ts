import Constants from 'expo-constants';
import { Linking, NativeEventEmitter, NativeModules, Platform } from 'react-native';
import { checkForAppUpdate, type AppUpdateCheckResult } from './app-updater-core';

export {
  GITHUB_RELEASES_API_URL,
  buildRawAppConfigUrl,
  checkForAppUpdate,
  formatBytes,
  parseCommitShaFromBody,
  parseExplicitVersionCode,
  selectLatestApkRelease,
  type AppUpdateCheckResult,
  type AppUpdateInfo,
} from './app-updater-core';

export type ApkDownloadProgress = {
  readonly bytesWritten: number;
  readonly totalBytes: number;
  readonly progress: number;
};

export type ApkInstallOutcome = 'installer_opened' | 'permission_required' | 'cancelled' | 'browser_opened';

type NativeApkUpdaterModule = {
  downloadAndInstall(url: string): Promise<{ status?: string }>;
  cancelDownload(): void;
  canRequestPackageInstalls(): Promise<boolean>;
  openInstallPermissionSettings(): Promise<boolean>;
  addListener(eventName: string): void;
  removeListeners(count: number): void;
};

function getNativeModule(): NativeApkUpdaterModule | null {
  if (Platform.OS !== 'android') return null;
  const candidate = NativeModules.ApkUpdater as NativeApkUpdaterModule | undefined;
  return candidate && typeof candidate.downloadAndInstall === 'function' ? candidate : null;
}

export function getInstalledVersionCode(): number {
  const value = Constants.expoConfig?.android?.versionCode;
  return typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : 0;
}

export function getInstalledAppVersion(): string {
  return Constants.expoConfig?.version ?? '0.1.0';
}

export function hasNativeApkUpdater(): boolean {
  return getNativeModule() !== null;
}

export async function checkForInstalledAppUpdate(): Promise<AppUpdateCheckResult> {
  if (Platform.OS !== 'android') {
    return { status: 'unavailable', reason: 'In-app APK updates are supported on Android.' };
  }
  return checkForAppUpdate({ currentVersionCode: getInstalledVersionCode() });
}

export async function downloadAndInstallApk(
  apkUrl: string,
  onProgress?: (progress: ApkDownloadProgress) => void,
): Promise<ApkInstallOutcome> {
  const nativeModule = getNativeModule();
  if (!nativeModule) {
    await Linking.openURL(apkUrl);
    return 'browser_opened';
  }

  const emitter = new NativeEventEmitter(nativeModule);
  const subscription = onProgress
    ? emitter.addListener('ApkUpdaterProgress', (event: Partial<ApkDownloadProgress>) => {
        onProgress({
          bytesWritten: typeof event.bytesWritten === 'number' ? event.bytesWritten : 0,
          totalBytes: typeof event.totalBytes === 'number' ? event.totalBytes : -1,
          progress: typeof event.progress === 'number' ? event.progress : -1,
        });
      })
    : null;

  try {
    const result = await nativeModule.downloadAndInstall(apkUrl);
    if (result?.status === 'permission_required') return 'permission_required';
    if (result?.status === 'cancelled') return 'cancelled';
    return 'installer_opened';
  } finally {
    subscription?.remove();
  }
}

export function cancelApkDownload(): void {
  getNativeModule()?.cancelDownload();
}

export async function openReleaseInBrowser(url: string): Promise<void> {
  await Linking.openURL(url);
}
