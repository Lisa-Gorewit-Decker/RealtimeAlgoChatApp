import { decodeBase64 } from "tweetnacl-util";

const DATABASE_NAME = "devstudio-keys";
const DATABASE_VERSION = 1;
const OBJECT_STORE_NAME = "keys";
const STORAGE_KEY_NAME = "web-storage-key-v1";
const LEGACY_KEY_MATERIAL_NAME = "devstudio_web_storage_key_v1";

interface WebKeyStore {
  get(): Promise<CryptoKey | null>;
  addIfAbsent(key: CryptoKey): Promise<{ key: CryptoKey; inserted: boolean }>;
}

interface LegacyKeyStorage {
  getItem(key: string): string | null;
  removeItem(key: string): void;
}

function webCrypto(): Crypto {
  const cryptoApi = globalThis.crypto;
  if (!cryptoApi?.subtle) throw new Error("Web Crypto API is unavailable.");
  return cryptoApi;
}

function asArrayBuffer(bytes: Uint8Array<ArrayBufferLike>): ArrayBuffer {
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  return buffer;
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error("IndexedDB request failed."));
  });
}

function transactionResult(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () =>
      reject(transaction.error ?? new Error("IndexedDB transaction aborted."));
  });
}

let databasePromise: Promise<IDBDatabase> | null = null;

function openDatabase(): Promise<IDBDatabase> {
  if (!globalThis.indexedDB) {
    return Promise.reject(new Error("IndexedDB is unavailable."));
  }
  if (!databasePromise) {
    const opening = new Promise<IDBDatabase>((resolve, reject) => {
      const request = globalThis.indexedDB.open(
        DATABASE_NAME,
        DATABASE_VERSION,
      );
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains(OBJECT_STORE_NAME)) {
          request.result.createObjectStore(OBJECT_STORE_NAME);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () =>
        reject(request.error ?? new Error("Could not open IndexedDB."));
      request.onblocked = () =>
        reject(new Error("IndexedDB upgrade is blocked."));
    });
    databasePromise = opening.catch((error: unknown) => {
      databasePromise = null;
      throw error;
    });
  }
  return (
    databasePromise ?? Promise.reject(new Error("Could not open IndexedDB."))
  );
}

const indexedDbKeyStore: WebKeyStore = {
  async get() {
    const database = await openDatabase();
    const transaction = database.transaction(OBJECT_STORE_NAME, "readonly");
    const complete = transactionResult(transaction);
    const result = await requestResult(
      transaction.objectStore(OBJECT_STORE_NAME).get(STORAGE_KEY_NAME),
    );
    await complete;
    return (result as CryptoKey | undefined) ?? null;
  },
  async addIfAbsent(key) {
    const database = await openDatabase();
    const transaction = database.transaction(OBJECT_STORE_NAME, "readwrite");
    const complete = transactionResult(transaction);
    const store = transaction.objectStore(OBJECT_STORE_NAME);
    let inserted = false;
    const addRequest = store.add(key, STORAGE_KEY_NAME);
    addRequest.onsuccess = () => {
      inserted = true;
    };
    addRequest.onerror = (event) => {
      // Another tab may have created the key first; keep this transaction alive
      // so the following read returns the first writer's CryptoKey.
      event.preventDefault();
      event.stopPropagation();
    };
    const result = await requestResult(store.get(STORAGE_KEY_NAME));
    await complete;
    const storedKey = (result as CryptoKey | undefined) ?? null;
    if (!storedKey) throw new Error("Could not persist the web storage key.");
    return { key: storedKey, inserted };
  },
};

export function createWebStorageKeyProvider(
  store: WebKeyStore,
  getLegacyStorage: () => LegacyKeyStorage | null,
  getCrypto: () => Crypto = webCrypto,
): () => Promise<CryptoKey> {
  let keyPromise: Promise<CryptoKey> | null = null;

  return () => {
    if (!keyPromise) {
      keyPromise = (async () => {
        const existing = await store.get();
        if (existing) return existing;

        const storage = getLegacyStorage();
        const legacyKeyMaterial =
          storage?.getItem(LEGACY_KEY_MATERIAL_NAME) ?? null;
        const cryptoApi = getCrypto();
        const candidate = legacyKeyMaterial
          ? await cryptoApi.subtle.importKey(
              "raw",
              asArrayBuffer(decodeBase64(legacyKeyMaterial)),
              "AES-GCM",
              false,
              ["encrypt", "decrypt"],
            )
          : await cryptoApi.subtle.generateKey(
              { name: "AES-GCM", length: 256 },
              false,
              ["encrypt", "decrypt"],
            );
        const saved = await store.addIfAbsent(candidate);
        if (legacyKeyMaterial && saved.inserted) {
          try {
            storage?.removeItem(LEGACY_KEY_MATERIAL_NAME);
          } catch {
            // The IndexedDB copy is durable; a blocked localStorage cleanup
            // must not make already-encrypted data inaccessible.
          }
        }
        return saved.key;
      })().catch((error: unknown) => {
        keyPromise = null;
        throw error;
      });
    }
    return keyPromise;
  };
}

const getWebStorageKey = createWebStorageKeyProvider(
  indexedDbKeyStore,
  () => globalThis.localStorage ?? null,
);

export { getWebStorageKey };
