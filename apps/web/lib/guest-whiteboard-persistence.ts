/**
 * RT2-502: 免登录本地白板持久化与登录后一键认领（`POST /sync/claim-local-bundle`）。
 *
 * 确保桌面端免登录创建的白板、便利贴与连接线在应用关闭重开后 100% 保留，
 * 并在用户登录云端账号后幂等认领至个人/组织云端空间。
 */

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
  readonly claimedOrgId?: string | null;
}

export interface KeyValueStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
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
