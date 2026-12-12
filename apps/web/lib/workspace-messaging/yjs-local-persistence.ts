/**
 * Phase B: Yjs Local-First 持久化与断网重连增量同步引擎。
 *
 * 将 2D 白板、3D 空间配置、协作草稿的 `Y.Doc` 二进制增量状态持久化至本机 IndexedDB
 * （无 IndexedDB 环境如 Node/Vitest 自动回退内存 Map），记录 `dirty` 与 `pendingUpdates`，
 * 并在网络恢复（`online` 事件）时触发增量合并回调。
 */
import * as Y from "yjs";

const DB_NAME = "wsx-local-first-yjs-v1";
const STORE_NAME = "ydocs";

export interface PersistedYDocRecord {
  readonly docId: string;
  readonly update: Uint8Array;
  readonly dirty: boolean;
  readonly pendingUpdates: number;
  readonly updatedAt: number;
  readonly lastSyncedAt: number | null;
}

const memoryFallback = new Map<string, PersistedYDocRecord>();

function hasIndexedDb(): boolean {
  return typeof indexedDB !== "undefined";
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "docId" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB open failed"));
  });
}

export async function loadYDocRecord(docId: string): Promise<PersistedYDocRecord | null> {
  if (!hasIndexedDb()) {
    return memoryFallback.get(docId) ?? null;
  }
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readonly");
    const req = tx.objectStore(STORE_NAME).get(docId);
    req.onsuccess = () => resolve((req.result as PersistedYDocRecord | undefined) ?? null);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB read failed"));
  });
}

export async function persistYDocState(
  docId: string,
  doc: Y.Doc,
  options: { dirty?: boolean } = {},
): Promise<PersistedYDocRecord> {
  const existing = await loadYDocRecord(docId);
  const dirty = options.dirty ?? true;
  const record: PersistedYDocRecord = {
    docId,
    update: Y.encodeStateAsUpdate(doc),
    dirty,
    pendingUpdates: dirty ? (existing?.pendingUpdates ?? 0) + 1 : 0,
    updatedAt: Date.now(),
    lastSyncedAt: dirty ? (existing?.lastSyncedAt ?? null) : Date.now(),
  };
  if (!hasIndexedDb()) {
    memoryFallback.set(docId, record);
    return record;
  }
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    const req = tx.objectStore(STORE_NAME).put(record);
    req.onsuccess = () => resolve(record);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB write failed"));
  });
}

export async function hydrateYDocFromLocal(docId: string, doc: Y.Doc): Promise<PersistedYDocRecord | null> {
  const rec = await loadYDocRecord(docId);
  if (rec && rec.update.byteLength > 0) {
    Y.applyUpdate(doc, rec.update, "local-persistence");
  }
  return rec;
}

export async function markYDocSynced(docId: string, doc: Y.Doc): Promise<PersistedYDocRecord> {
  return persistYDocState(docId, doc, { dirty: false });
}

export async function listDirtyYDocs(): Promise<readonly PersistedYDocRecord[]> {
  if (!hasIndexedDb()) {
    return Array.from(memoryFallback.values()).filter((r) => r.dirty);
  }
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readonly");
    const req = tx.objectStore(STORE_NAME).getAll();
    req.onsuccess = () => {
      const all = (req.result as PersistedYDocRecord[]) ?? [];
      resolve(all.filter((r) => r.dirty));
    };
    req.onerror = () => reject(req.error ?? new Error("IndexedDB getAll failed"));
  });
}

/** 绑定 Y.Doc 到本机持久化，并在联网恢复时自动回调云端增量同步。 */
export function attachLocalFirstYjsSync(
  docId: string,
  doc: Y.Doc,
  onSyncOnline?: (update: Uint8Array) => Promise<boolean>,
): () => void {
  let saveTimer: ReturnType<typeof setTimeout> | null = null;
  const onUpdate = (_update: Uint8Array, origin: unknown) => {
    if (origin === "local-persistence" || origin === "remote-sync") return;
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      void persistYDocState(docId, doc, { dirty: true });
    }, 250);
  };
  doc.on("update", onUpdate);

  const onOnline = () => {
    if (!onSyncOnline) return;
    void (async () => {
      const rec = await loadYDocRecord(docId);
      if (!rec || !rec.dirty) return;
      const ok = await onSyncOnline(Y.encodeStateAsUpdate(doc));
      if (ok) await markYDocSynced(docId, doc);
    })();
  };

  if (typeof window !== "undefined") {
    window.addEventListener("online", onOnline);
  }

  return () => {
    if (saveTimer) clearTimeout(saveTimer);
    doc.off("update", onUpdate);
    if (typeof window !== "undefined") {
      window.removeEventListener("online", onOnline);
    }
  };
}
