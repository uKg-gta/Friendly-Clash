import * as Updates from 'expo-updates';

export type OtaUpdateCheckResult =
  | { readonly status: 'downloaded' }
  | { readonly status: 'up_to_date' }
  | { readonly status: 'disabled' }
  | { readonly status: 'error'; readonly reason: string };

export function isOtaUpdatesEnabled(): boolean {
  try {
    return !__DEV__ && Boolean(Updates.isEnabled);
  } catch {
    return false;
  }
}

export async function checkAndFetchOtaUpdate(): Promise<OtaUpdateCheckResult> {
  if (!isOtaUpdatesEnabled()) {
    return { status: 'disabled' };
  }
  try {
    const check = await Updates.checkForUpdateAsync();
    if (!check.isAvailable) {
      return { status: 'up_to_date' };
    }
    const fetched = await Updates.fetchUpdateAsync();
    return fetched.isNew ? { status: 'downloaded' } : { status: 'up_to_date' };
  } catch (error) {
    return {
      status: 'error',
      reason: error instanceof Error ? error.message : 'Could not check for UI updates.',
    };
  }
}

export async function reloadToApplyOtaUpdate(): Promise<void> {
  if (!isOtaUpdatesEnabled()) return;
  await Updates.reloadAsync();
}
