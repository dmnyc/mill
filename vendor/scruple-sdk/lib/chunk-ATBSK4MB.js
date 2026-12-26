import { decryptWalletEnvelope, encryptWalletEnvelope } from './chunk-2R6XATUQ.js';
import { StorageError } from './chunk-XNGC5ALW.js';

// src/storage/index.ts
var MemoryStorageAdapter = class {
  store = /* @__PURE__ */ new Map();
  async get(key) {
    return this.store.get(key) ?? null;
  }
  async set(key, value) {
    this.store.set(key, value);
  }
  async delete(key) {
    this.store.delete(key);
  }
  clear() {
    this.store.clear();
  }
};
var JsonFileStorageAdapter = class {
  constructor(dirPath) {
    this.dirPath = dirPath;
  }
  dirPath;
  sanitizeKey(key) {
    const safe = key.replace(/[^a-zA-Z0-9._-]/g, "_");
    if (!safe || safe === "." || safe === "..") {
      throw new StorageError(`Invalid storage key: "${key}"`);
    }
    return `${safe}.json`;
  }
  async get(key) {
    const [{ readFile }, { join }] = await Promise.all([
      import('fs/promises'),
      import('path')
    ]);
    try {
      return await readFile(join(this.dirPath, this.sanitizeKey(key)), "utf8");
    } catch (err) {
      if (err?.code === "ENOENT") return null;
      throw new StorageError(`Failed to read key "${key}"`, err);
    }
  }
  async set(key, value) {
    const [{ mkdir, writeFile, rename, chmod }, { join }] = await Promise.all([
      import('fs/promises'),
      import('path')
    ]);
    try {
      await mkdir(this.dirPath, { recursive: true, mode: 448 });
      const target = join(this.dirPath, this.sanitizeKey(key));
      const tmp = `${target}.tmp.${Date.now()}.${Math.random().toString(16).slice(2)}`;
      await writeFile(tmp, value, { encoding: "utf8", mode: 384 });
      await chmod(tmp, 384).catch(() => void 0);
      await rename(tmp, target);
    } catch (err) {
      throw new StorageError(`Failed to write key "${key}"`, err);
    }
  }
  async delete(key) {
    const [{ unlink }, { join }] = await Promise.all([
      import('fs/promises'),
      import('path')
    ]);
    try {
      await unlink(join(this.dirPath, this.sanitizeKey(key)));
    } catch (err) {
      if (err?.code === "ENOENT") return;
      throw new StorageError(`Failed to delete key "${key}"`, err);
    }
  }
};
var IndexedDbStorageAdapter = class {
  dbName;
  storeName;
  constructor(options) {
    this.dbName = options?.dbName ?? "scruple-sdk";
    this.storeName = options?.storeName ?? "kv";
  }
  openDb() {
    if (typeof indexedDB === "undefined") {
      return Promise.reject(new StorageError("IndexedDB is not available in this runtime"));
    }
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(this.dbName, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(this.storeName)) {
          db.createObjectStore(this.storeName);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(new StorageError("Failed to open IndexedDB", req.error));
    });
  }
  async get(key) {
    const db = await this.openDb();
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(this.storeName, "readonly");
        const req = tx.objectStore(this.storeName).get(key);
        req.onsuccess = () => resolve(typeof req.result === "string" ? req.result : null);
        req.onerror = () => reject(new StorageError(`IndexedDB get("${key}") failed`, req.error));
      });
    } finally {
      db.close();
    }
  }
  async set(key, value) {
    const db = await this.openDb();
    try {
      await new Promise((resolve, reject) => {
        const tx = db.transaction(this.storeName, "readwrite");
        tx.objectStore(this.storeName).put(value, key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(new StorageError(`IndexedDB set("${key}") failed`, tx.error));
      });
    } finally {
      db.close();
    }
  }
  async delete(key) {
    const db = await this.openDb();
    try {
      await new Promise((resolve, reject) => {
        const tx = db.transaction(this.storeName, "readwrite");
        tx.objectStore(this.storeName).delete(key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(new StorageError(`IndexedDB delete("${key}") failed`, tx.error));
      });
    } finally {
      db.close();
    }
  }
};
var ChromeStorageAdapter = class {
  area;
  prefix;
  constructor(area, prefix = "scruple:") {
    const fallback = globalThis.chrome?.storage?.local;
    const resolved = area ?? fallback;
    if (!resolved) {
      throw new StorageError("chrome.storage.local is not available in this runtime");
    }
    this.area = resolved;
    this.prefix = prefix;
  }
  async get(key) {
    const full = `${this.prefix}${key}`;
    const res = await this.area.get(full);
    return typeof res[full] === "string" ? res[full] : null;
  }
  async set(key, value) {
    await this.area.set({ [`${this.prefix}${key}`]: value });
  }
  async delete(key) {
    await this.area.remove(`${this.prefix}${key}`);
  }
};
var EncryptedStorageAdapter = class {
  constructor(inner, passphrase) {
    this.inner = inner;
    this.passphrase = passphrase;
    if (!passphrase) {
      throw new StorageError("EncryptedStorageAdapter requires a non-empty passphrase");
    }
  }
  inner;
  passphrase;
  async get(key) {
    const raw = await this.inner.get(key);
    if (raw === null) return null;
    try {
      return await decryptWalletEnvelope(raw, this.passphrase, key);
    } catch (err) {
      throw new StorageError(`Failed to decrypt stored key "${key}"`, err);
    }
  }
  async set(key, value) {
    try {
      const envelope = await encryptWalletEnvelope(value, this.passphrase, key);
      await this.inner.set(key, envelope);
    } catch (err) {
      throw new StorageError(`Failed to encrypt and store key "${key}"`, err);
    }
  }
  async delete(key) {
    await this.inner.delete(key);
  }
};

export { ChromeStorageAdapter, EncryptedStorageAdapter, IndexedDbStorageAdapter, JsonFileStorageAdapter, MemoryStorageAdapter };
