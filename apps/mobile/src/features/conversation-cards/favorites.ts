import * as SecureStore from 'expo-secure-store';

const FAVORITES_STORAGE_KEY = 'fc_conversation_favorites_v1';

export async function loadFavoriteCardIds(): Promise<string[]> {
  try {
    const raw = await SecureStore.getItemAsync(FAVORITES_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === 'string');
  } catch {
    return [];
  }
}

export async function saveFavoriteCardIds(ids: readonly string[]): Promise<void> {
  try {
    await SecureStore.setItemAsync(FAVORITES_STORAGE_KEY, JSON.stringify([...new Set(ids)]));
  } catch {
    // Non-fatal on platforms without secure storage.
  }
}
