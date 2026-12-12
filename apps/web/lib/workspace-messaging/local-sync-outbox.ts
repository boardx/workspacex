/**
 * Phase C: 客户端 Local-First Outbox 队列与免登录访客资产一键认领上云引擎。
 */
import type {
  ClaimLocalBundleRequestValue,
  ClaimLocalBundleResponseValue,
  LocalSyncOutboxEntryValue,
  SyncConflictPolicyValue,
  SyncEntityKindValue,
} from "@repo/contracts/local-sync";

const OUTBOX_STORAGE_KEY = "wsx.localSync.outbox.v1";
const DEVICE_ID_STORAGE_KEY = "wsx.localSync.deviceId.v1";

let memoryOutbox: LocalSyncOutboxEntryValue[] = [];

function canUseLocalStorage(): boolean {
  try {
    return typeof localStorage !== "undefined";
  } catch {
    return false;
  }
}

export function getOrCreateGuestDeviceId(): string {
  if (!canUseLocalStorage()) return "guest-device-ephemeral";
  const existing = localStorage.getItem(DEVICE_ID_STORAGE_KEY);
  if (existing) return existing;
  const id =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? `wsx-dev-${crypto.randomUUID()}`
      : `wsx-dev-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  localStorage.setItem(DEVICE_ID_STORAGE_KEY, id);
  return id;
}

export function readPendingOutbox(): readonly LocalSyncOutboxEntryValue[] {
  if (!canUseLocalStorage()) return memoryOutbox;
  try {
    const raw = localStorage.getItem(OUTBOX_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as LocalSyncOutboxEntryValue[]) : [];
  } catch {
    return [];
  }
}

function writeOutbox(entries: readonly LocalSyncOutboxEntryValue[]): void {
  if (!canUseLocalStorage()) {
    memoryOutbox = [...entries];
    return;
  }
  localStorage.setItem(OUTBOX_STORAGE_KEY, JSON.stringify(entries));
}

export function defaultConflictPolicyFor(kind: SyncEntityKindValue): SyncConflictPolicyValue {
  if (kind === "chat_message" || kind === "personal_memory") return "append-only";
  if (kind === "whiteboard_snapshot" || kind === "spatial_office_config") return "crdt-merge";
  return "lww-with-copy";
}

export function enqueueLocalSyncOp(input: {
  readonly entityKind: SyncEntityKindValue;
  readonly entityId: string;
  readonly operation: "upsert" | "append" | "delete";
  readonly payload: Record<string, unknown>;
  readonly baseVersion?: number | null;
  readonly artifactSha256?: string;
  readonly clientOpId?: string;
}): LocalSyncOutboxEntryValue {
  const opId =
    input.clientOpId ??
    (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `op-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`);

  const entry: LocalSyncOutboxEntryValue = {
    clientOpId: opId,
    entityKind: input.entityKind,
    entityId: input.entityId,
    operation: input.operation,
    conflictPolicy: defaultConflictPolicyFor(input.entityKind),
    baseVersion: input.baseVersion ?? null,
    payload: input.payload,
    ...(input.artifactSha256 ? { artifactSha256: input.artifactSha256 } : {}),
    createdAt: new Date().toISOString(),
  };

  const current = readPendingOutbox();
  if (current.some((e) => e.clientOpId === entry.clientOpId)) {
    return entry;
  }
  writeOutbox([...current, entry]);
  return entry;
}

export function buildGuestClaimBundle(targetOrgId: string): ClaimLocalBundleRequestValue {
  return {
    guestDeviceId: getOrCreateGuestDeviceId(),
    targetOrgId,
    entries: [...readPendingOutbox()],
  };
}

/** 将本机 Outbox 队列幂等推送至云端（支持自动去重与已确认条目清理）。 */
export async function flushOutboxToCloud(input: {
  readonly apiBaseUrl: string;
  readonly sessionToken: string;
  readonly targetOrgId: string;
  readonly fetchImpl?: typeof fetch;
}): Promise<ClaimLocalBundleResponseValue> {
  const bundle = buildGuestClaimBundle(input.targetOrgId);
  if (bundle.entries.length === 0) {
    return {
      ok: true,
      acceptedOpIds: [],
      skippedDuplicateOpIds: [],
      conflicts: [],
      syncedAt: new Date().toISOString(),
    };
  }
  const doFetch = input.fetchImpl ?? fetch;
  const resp = await doFetch(`${input.apiBaseUrl.replace(/\/$/, "")}/sync/claim-local-bundle`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${input.sessionToken}`,
    },
    body: JSON.stringify(bundle),
  });
  if (!resp.ok) {
    throw new Error(`Sync failed with HTTP ${resp.status}`);
  }
  const result = (await resp.json()) as ClaimLocalBundleResponseValue;
  const settled = new Set([...result.acceptedOpIds, ...result.skippedDuplicateOpIds]);
  if (settled.size > 0) {
    writeOutbox(readPendingOutbox().filter((e) => !settled.has(e.clientOpId)));
  }
  return result;
}

export function clearPendingOutbox(): void {
  writeOutbox([]);
}
