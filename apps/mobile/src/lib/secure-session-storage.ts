import * as SecureStore from "expo-secure-store";

const CHUNK_SIZE = 1800;
const countKey = (key: string) => `${key}.__chunk_count`;
const chunkKey = (key: string, index: number) => `${key}.__chunk_${index}`;

export const secureSessionStorage = {
  async getItem(key: string): Promise<string | null> {
    const countValue = await SecureStore.getItemAsync(countKey(key));
    if (countValue === null) return SecureStore.getItemAsync(key);

    const count = Number.parseInt(countValue, 10);
    if (!Number.isInteger(count) || count < 1 || count > 100) return null;

    const chunks = await Promise.all(
      Array.from({ length: count }, (_, index) => SecureStore.getItemAsync(chunkKey(key, index))),
    );
    if (chunks.some((chunk) => chunk === null)) return null;
    return (chunks as string[]).join("");
  },

  async setItem(key: string, value: string): Promise<void> {
    const previousCount = Number.parseInt((await SecureStore.getItemAsync(countKey(key))) ?? "0", 10);
    const chunks = Array.from(
      { length: Math.max(1, Math.ceil(value.length / CHUNK_SIZE)) },
      (_, index) => value.slice(index * CHUNK_SIZE, (index + 1) * CHUNK_SIZE),
    );

    await Promise.all(chunks.map((chunk, index) => SecureStore.setItemAsync(chunkKey(key, index), chunk)));
    await SecureStore.setItemAsync(countKey(key), String(chunks.length));
    await SecureStore.deleteItemAsync(key);

    if (Number.isInteger(previousCount) && previousCount > chunks.length && previousCount <= 100) {
      await Promise.all(
        Array.from({ length: previousCount - chunks.length }, (_, offset) =>
          SecureStore.deleteItemAsync(chunkKey(key, chunks.length + offset)),
        ),
      );
    }
  },

  async removeItem(key: string): Promise<void> {
    const count = Number.parseInt((await SecureStore.getItemAsync(countKey(key))) ?? "0", 10);
    if (Number.isInteger(count) && count > 0 && count <= 100) {
      await Promise.all(
        Array.from({ length: count }, (_, index) => SecureStore.deleteItemAsync(chunkKey(key, index))),
      );
    }
    await SecureStore.deleteItemAsync(countKey(key));
    await SecureStore.deleteItemAsync(key);
  },
};
