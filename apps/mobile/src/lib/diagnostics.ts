import * as SecureStore from 'expo-secure-store';
import {
  MAX_SECURE_STORE_BYTES,
  fitRecordWithinByteLimit,
  utf8ByteLength,
  type CrashRecord,
} from './diagnostics-format.js';

export const LAST_CRASH_STORAGE_KEY = 'friendlyclash.diagnostics.last-crash';
export { MAX_SECURE_STORE_BYTES, fitRecordWithinByteLimit, utf8ByteLength, type CrashRecord };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export async function saveCrashRecord(record: CrashRecord): Promise<void> {
  await SecureStore.setItemAsync(LAST_CRASH_STORAGE_KEY, fitRecordWithinByteLimit(record));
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
