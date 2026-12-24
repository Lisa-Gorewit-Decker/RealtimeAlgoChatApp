import { encodeBase64 } from "tweetnacl-util";
import { createWebStorageKeyProvider } from "./webKeyStore";

const LEGACY_KEY_NAME = "devstudio_web_storage_key_v1";

class MemoryLegacyStorage {
  private readonly values = new Map<string, string>();

  getItem(key: string) {
    return this.values.get(key) ?? null;
  }

  removeItem(key: string) {
    this.values.delete(key);
  }

  setItem(key: string, value: string) {
    this.values.set(key, value);
  }
}

function createMemoryKeyStore() {
  let storedKey: CryptoKey | null = null;
  return {
    store: {
      get: async () => storedKey,
      addIfAbsent: async (key: CryptoKey) => {
        if (storedKey) return { key: storedKey, inserted: false };
        storedKey = key;
        return { key, inserted: true };
      },
    },
    getStoredKey: () => storedKey,
  };
}

describe("web storage key provider", () => {
  it("migrates the legacy key material to non-extractable storage", async () => {
    const storage = new MemoryLegacyStorage();
    const legacyRawKey = new Uint8Array(32).fill(27);
    storage.setItem(LEGACY_KEY_NAME, encodeBase64(legacyRawKey));
    const memoryStore = createMemoryKeyStore();
    const getKey = createWebStorageKeyProvider(
      memoryStore.store,
      () => storage,
    );

    const key = await getKey();

    expect(key.extractable).toBe(false);
    expect(key).toBe(memoryStore.getStoredKey());
    expect(storage.getItem(LEGACY_KEY_NAME)).toBeNull();
  });

  it("returns the first key when separate callers race to initialize storage", async () => {
    const storage = new MemoryLegacyStorage();
    const memoryStore = createMemoryKeyStore();
    const firstProvider = createWebStorageKeyProvider(
      memoryStore.store,
      () => storage,
    );
    const secondProvider = createWebStorageKeyProvider(
      memoryStore.store,
      () => storage,
    );

    const [firstKey, secondKey] = await Promise.all([
      firstProvider(),
      secondProvider(),
    ]);

    expect(firstKey).toBe(secondKey);
    expect(firstKey).toBe(memoryStore.getStoredKey());
    expect(firstKey.extractable).toBe(false);
  });
});
