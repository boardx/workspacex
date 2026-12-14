/**
 * RT2-502: 免登录本地白板持久化与登录后一键认领（`POST /sync/claim-local-bundle`）。
 *
 * 确保桌面端免登录创建的白板（含完整 Y.Doc 状态）、便利贴与连接线在应用关闭重开后 100% 保留，
 * 并在用户登录云端账号后幂等认领至个人/组织云端空间。
 */
import * as Y from "yjs";
import type { Board } from "@/lib/live-whiteboard";

export const GUEST_BOARDS_STORAGE_KEY = "workspacex:guest-whiteboards:v1";

export interface GuestStickyNode {
  readonly id: string;
  readonly text: string;
  readonly x: number;
  readonly y: number;
  readonly color: string;
}

export interface GuestConnectorEdge {
  readonly id: string;
  readonly fromId: string;
  readonly toId: string;
}

export interface GuestWhiteboardRecord {
  readonly id: string;
  readonly title: string;
  readonly updatedAt: string;
  readonly stickies: readonly GuestStickyNode[];
  readonly connectors: readonly GuestConnectorEdge[];
  readonly ydocUpdateBase64?: string;
  readonly claimedOrgId?: string | null;
}

export interface KeyValueStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== "undefined") {
    return Buffer.from(bytes).toString("base64");
  }
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToBytes(base64: string): Uint8Array {
  if (typeof Buffer !== "undefined") {
    return new Uint8Array(Buffer.from(base64, "base64"));
  }
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function encodeYDocUpdateBase64(doc: Y.Doc): string {
  return bytesToBase64(Y.encodeStateAsUpdate(doc));
}

export function applyYDocUpdateBase64(
  doc: Y.Doc,
  updateBase64?: string | null,
): boolean {
  if (!updateBase64) return false;
  try {
    const bytes = base64ToBytes(updateBase64);
    if (bytes.byteLength === 0) return false;
    Y.applyUpdate(doc, bytes, "guest-local-hydration");
    return true;
  } catch {
    return false;
  }
}

export function isGuestBoardId(boardId: string): boolean {
  return boardId.startsWith("local-") || boardId.startsWith("guest-");
}

export function loadGuestWhiteboards(storage: KeyValueStorageLike): GuestWhiteboardRecord[] {
  try {
    const raw = storage.getItem(GUEST_BOARDS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as GuestWhiteboardRecord[]) : [];
  } catch {
    return [];
  }
}

export function getGuestWhiteboard(
  storage: KeyValueStorageLike,
  boardId: string,
): GuestWhiteboardRecord | null {
  return loadGuestWhiteboards(storage).find((b) => b.id === boardId) ?? null;
}

export function saveGuestWhiteboard(
  storage: KeyValueStorageLike,
  board: GuestWhiteboardRecord,
): GuestWhiteboardRecord[] {
  const existing = loadGuestWhiteboards(storage);
  const idx = existing.findIndex(item => item.id === board.id);
  const next =
    idx >= 0
      ? [...existing.slice(0, idx), board, ...existing.slice(idx + 1)]
      : [board, ...existing];
  storage.setItem(GUEST_BOARDS_STORAGE_KEY, JSON.stringify(next));
  return next;
}

export function createGuestWhiteboard(
  storage: KeyValueStorageLike,
  title = "未命名本地白板",
): GuestWhiteboardRecord {
  const id = `local-${typeof crypto !== "undefined" && typeof crypto.randomUUID === "function" ? crypto.randomUUID() : String(Date.now())}`;
  const record: GuestWhiteboardRecord = {
    id,
    title: title.trim() || "未命名本地白板",
    updatedAt: new Date().toISOString(),
    stickies: [],
    connectors: [],
  };
  saveGuestWhiteboard(storage, record);
  return record;
}

export function renameGuestWhiteboard(
  storage: KeyValueStorageLike,
  boardId: string,
  title: string,
): GuestWhiteboardRecord | null {
  const existing = getGuestWhiteboard(storage, boardId);
  if (!existing) return null;
  const next: GuestWhiteboardRecord = {
    ...existing,
    title: title.trim() || existing.title,
    updatedAt: new Date().toISOString(),
  };
  saveGuestWhiteboard(storage, next);
  return next;
}

export function deleteGuestWhiteboard(
  storage: KeyValueStorageLike,
  boardId: string,
): GuestWhiteboardRecord[] {
  const next = loadGuestWhiteboards(storage).filter((b) => b.id !== boardId);
  storage.setItem(GUEST_BOARDS_STORAGE_KEY, JSON.stringify(next));
  return next;
}

export function saveGuestWhiteboardYDoc(
  storage: KeyValueStorageLike,
  boardId: string,
  doc: Y.Doc,
  title?: string,
): GuestWhiteboardRecord {
  const existing = getGuestWhiteboard(storage, boardId);
  const next: GuestWhiteboardRecord = {
    id: boardId,
    title: title?.trim() || existing?.title || "本地离线白板",
    updatedAt: new Date().toISOString(),
    stickies: existing?.stickies ?? [],
    connectors: existing?.connectors ?? [],
    ydocUpdateBase64: encodeYDocUpdateBase64(doc),
    claimedOrgId: existing?.claimedOrgId ?? null,
  };
  saveGuestWhiteboard(storage, next);
  return next;
}

export function toGuestBoardSummary(record: GuestWhiteboardRecord): Board {
  return {
    id: record.id,
    name: record.title,
    ownerId: "guest-local-user",
    role: "owner",
    archived: false,
    lifecycleRevision: 1,
    coverRegion: null,
    tagIds: [],
    tagsRevision: 1,
    createdAt: record.updatedAt,
    updatedAt: record.updatedAt,
  };
}

export async function claimGuestWhiteboardsToCloud(input: {
  readonly storage: KeyValueStorageLike;
  readonly orgId: string;
  readonly apiBaseUrl?: string;
  readonly authToken?: string;
  readonly fetchImpl?: typeof fetch;
}): Promise<{ readonly claimedCount: number; readonly skippedCount: number }> {
  const boards = loadGuestWhiteboards(input.storage);
  const pending = boards.filter(b => !b.claimedOrgId);
  if (pending.length === 0) {
    return { claimedCount: 0, skippedCount: boards.length };
  }

  const fetchFn = input.fetchImpl ?? globalThis.fetch;
  const endpoint = `${(input.apiBaseUrl ?? "").replace(/\/$/, "")}/sync/claim-local-bundle`;
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (input.authToken) {
    headers["Authorization"] = `Bearer ${input.authToken}`;
  }

  const resp = await fetchFn(endpoint, {
    method: "POST",
    headers,
    body: JSON.stringify({
      orgId: input.orgId,
      bundleKind: "guest-whiteboards",
      items: pending,
    }),
  });
  if (!resp.ok) {
    throw new Error(`CLAIM_LOCAL_BUNDLE_HTTP_${resp.status}`);
  }

  const claimedIds = new Set(pending.map(b => b.id));
  const updated = boards.map(b =>
    claimedIds.has(b.id) ? { ...b, claimedOrgId: input.orgId } : b,
  );
  input.storage.setItem(GUEST_BOARDS_STORAGE_KEY, JSON.stringify(updated));

  return {
    claimedCount: pending.length,
    skippedCount: boards.length - pending.length,
  };
}
