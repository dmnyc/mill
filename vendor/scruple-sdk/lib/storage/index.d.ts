/**
 * Pluggable async storage adapters for `@scruple/sdk` wallets.
 *
 * Includes universal in-memory storage, atomic Node.js JSON file storage (`0600` mode),
 * browser IndexedDB storage, Chrome extension `chrome.storage.local` adapter, and an
 * Argon2id + ChaCha20-Poly1305 encrypted-at-rest wrapper (`EncryptedStorageAdapter`).
 */
interface StorageAdapter {
    get(key: string): Promise<string | null>;
    set(key: string, value: string): Promise<void>;
    delete(key: string): Promise<void>;
}
/** Ephemeral in-memory adapter — ideal for tests, serverless functions, and hot sessions. */
declare class MemoryStorageAdapter implements StorageAdapter {
    private readonly store;
    get(key: string): Promise<string | null>;
    set(key: string, value: string): Promise<void>;
    delete(key: string): Promise<void>;
    clear(): void;
}
/**
 * Node.js directory-backed file adapter with atomic write-rename and `0600` file permissions.
 * Each key maps to `<dir>/<sanitized-key>.json`.
 */
declare class JsonFileStorageAdapter implements StorageAdapter {
    private readonly dirPath;
    constructor(dirPath: string);
    private sanitizeKey;
    get(key: string): Promise<string | null>;
    set(key: string, value: string): Promise<void>;
    delete(key: string): Promise<void>;
}
/** Browser IndexedDB adapter with zero external dependencies. */
declare class IndexedDbStorageAdapter implements StorageAdapter {
    private readonly dbName;
    private readonly storeName;
    constructor(options?: {
        dbName?: string;
        storeName?: string;
    });
    private openDb;
    get(key: string): Promise<string | null>;
    set(key: string, value: string): Promise<void>;
    delete(key: string): Promise<void>;
}
interface ChromeStorageAreaLike {
    get(keys: string | string[]): Promise<Record<string, unknown>>;
    set(items: Record<string, unknown>): Promise<void>;
    remove(keys: string | string[]): Promise<void>;
}
/** Chrome / WebExtension `chrome.storage.local` adapter. */
declare class ChromeStorageAdapter implements StorageAdapter {
    private readonly area;
    private readonly prefix;
    constructor(area?: ChromeStorageAreaLike, prefix?: string);
    get(key: string): Promise<string | null>;
    set(key: string, value: string): Promise<void>;
    delete(key: string): Promise<void>;
}
/**
 * Decorator wrapping any `StorageAdapter` with Scruple's standard Argon2id + ChaCha20-Poly1305
 * `WalletFileEnvelope` v1 encryption so secrets are never persisted in plaintext.
 *
 * Security invariants (H2):
 * - Strictly rejects plaintext (`encrypted: false`) envelopes on `get()`.
 * - Binds the storage slot `key` into the ChaCha20-Poly1305 AEAD AAD so ciphertext from one
 *   storage slot cannot be replayed into another.
 */
declare class EncryptedStorageAdapter implements StorageAdapter {
    private readonly inner;
    private readonly passphrase;
    constructor(inner: StorageAdapter, passphrase: string);
    get(key: string): Promise<string | null>;
    set(key: string, value: string): Promise<void>;
    delete(key: string): Promise<void>;
}

export { ChromeStorageAdapter, type ChromeStorageAreaLike, EncryptedStorageAdapter, IndexedDbStorageAdapter, JsonFileStorageAdapter, MemoryStorageAdapter, type StorageAdapter };
