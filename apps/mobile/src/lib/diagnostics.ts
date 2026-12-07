import * as SecureStore from 'expo-secure-store';

export const LAST_CRASH_STORAGE_KEY = 'friendlyclash.diagnostics.last-crash';

export type CrashRecord = {
  message: string;
  stack: string | null;
  timestamp: string;
  isFatal: boolean;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export async function saveCrashRecord(record: CrashRecord): Promise<void> {
  await SecureStore.setItemAsync(LAST_CRASH_STORAGE_KEY, JSON.stringify(record));
}

export async function readCrashRecord(): Promise<CrashRecord | null> {
  const stored = await SecureStore.getItemAsync(LAST_CRASH_STORAGE_KEY);
  if (!stored) return null;

  try {
    const parsed: unknown = JSON.parse(stored);
    if (!isRecord(parsed) || typeof parsed.message !== 'string' || typeof parsed.timestamp !== 'string') {
      return null;
    }
    return {
      message: parsed.message,
      stack: typeof parsed.stack === 'string' ? parsed.stack : null,
      timestamp: parsed.timestamp,
      isFatal: parsed.isFatal === true,
    };
  } catch {
    return null;
  }
}

export async function clearCrashRecord(): Promise<void> {
  await SecureStore.deleteItemAsync(LAST_CRASH_STORAGE_KEY);
}


export type LudoGraphicsDiagnostics = {
  readonly drawCalls: number;
  readonly frameTimeMs: number;
  readonly graphicsQuality: 'high' | 'standard';
  readonly recordedAt: number;
};

type LudoGraphicsDiagnosticsListener = (value: LudoGraphicsDiagnostics) => void;

let latestLudoGraphicsDiagnostics: LudoGraphicsDiagnostics | null = null;
const ludoGraphicsDiagnosticsListeners = new Set<LudoGraphicsDiagnosticsListener>();

export function readLudoGraphicsDiagnostics(): LudoGraphicsDiagnostics | null {
  return latestLudoGraphicsDiagnostics ? { ...latestLudoGraphicsDiagnostics } : null;
}

export function publishLudoGraphicsDiagnostics(
  value: Omit<LudoGraphicsDiagnostics, 'recordedAt'>,
): void {
  latestLudoGraphicsDiagnostics = { ...value, recordedAt: Date.now() };
  const snapshot = readLudoGraphicsDiagnostics()!;
  ludoGraphicsDiagnosticsListeners.forEach((listener) => listener(snapshot));
}

export function subscribeLudoGraphicsDiagnostics(
  listener: LudoGraphicsDiagnosticsListener,
): () => void {
  ludoGraphicsDiagnosticsListeners.add(listener);
  return () => ludoGraphicsDiagnosticsListeners.delete(listener);
}
