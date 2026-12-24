/**
 * Host-side AIDT Studio Cloud Sync.
 *
 * Storage authority semantics (registered/authenticated users):
 * - Cloud PostgreSQL (`aidt_studio_workshops`) is the **authoritative primary persistence
 *   target** for registered users' AIDT workshops, steps, artifacts, and reports — NOT
 *   local-primary with an optional cloud mirror.
 * - Offline-recovery staging boundary:
 *   1. Scope: only pending outbox operations / unacknowledged edits while offline, or
 *      pre-registration local workshops awaiting one-time cloud claim.
 *   2. Lifecycle: ephemeral staging until cloud `POST /sync/claim-local-bundle` returns a
 *      durable revision ack; once online and authenticated, cloud is authoritative
 *      (`pullCloudAidtWorkshopsToLocal` hydrates from cloud; staging outbox entries are
 *      purged only AFTER cloud ack).
 *   3. Authorization & Safety: NEVER silently deletes pre-existing local user data on disk
 *      (`crates/aidt-engine` local JSON files are never auto-deleted; any local cleanup
 *      requires explicit user authorization after verified cloud persistence).
 *
 * Security invariants:
 * - No-op when unauthenticated (`!sessionToken || !orgId`).
 * - Rejects placeholder `"session-cookie"` tokens.
 * - Never appends auth tokens to iframe or fetch URLs; sends credentials strictly
 *   in `Authorization: Bearer <token>` and `X-Org-Id` headers to cloud endpoints only.
 * - Never forwards cloud session tokens to local `/_aidt/api/*` requests.
 */
import {
  AidtStudioWorkshopSyncPayloadSchema,
  ClaimLocalBundleResponse,
  ListSyncedAidtWorkshopsResponseSchema,
  SyncedAidtWorkshopRecordSchema,
  type AidtStudioWorkshopSyncPayload,
  type ClaimLocalBundleRequestValue,
  type ClaimLocalBundleResponseValue,
  type LocalSyncOutboxEntryValue,
  type SyncedAidtWorkshopRecord,
} from "@repo/contracts/local-sync";
import type { AidtSyncAuthorization } from "./aidt-offline-staging";
import type {
  AidtCloudSyncTransport,
  CloudListWorkshopsResponse,
  CloudPushDeltaRequest,
  CloudPushDeltaResponse,
} from "./aidt-sync-conflict-resolver";

const FORBIDDEN_TOKEN_PLACEHOLDERS = new Set(["session-cookie", "guest", "anonymous"]);
const DEFAULT_LOCAL_AIDT_API_BASE = "/_aidt/api";
const DEFAULT_CLOUD_API_BASE = "";

export interface AidtCloudSyncAuthContext {
  readonly sessionToken?: string | null;
  readonly orgId?: string | null;
  readonly guestDeviceId?: string;
  readonly localApiBase?: string;
  readonly cloudApiBase?: string;
  readonly fetchImpl?: typeof fetch;
}

export interface SyncLocalAidtWorkshopsOptions extends AidtCloudSyncAuthContext {
  /** Optional map of workshopId -> last known cloud revision for optimistic concurrency. */
  readonly knownRevisions?: ReadonlyMap<string, number> | Readonly<Record<string, number>>;
}

export interface SyncLocalAidtWorkshopsResult {
  readonly skipped: boolean;
  readonly reason?: "unauthenticated" | "no_local_workshops";
  readonly storageAuthority: "cloud-authoritative" | "offline-recovery-staging";
  /** Pre-existing local disk files are never auto-deleted without explicit user authorization. */
  readonly localCleanupPerformed: false;
  readonly localCleanupRequiresUserAuthorization: true;
  readonly entriesSubmitted: number;
  readonly syncedCount: number;
  readonly skippedDuplicateCount: number;
  readonly acceptedOpIds: readonly string[];
  readonly skippedDuplicateOpIds: readonly string[];
  readonly conflicts: ClaimLocalBundleResponseValue["conflicts"];
  readonly syncedAt: string | null;
}

export interface HydrateLocalWorkshopFromCloudOptions {
  readonly localApiBase?: string;
  readonly fetchImpl?: typeof fetch;
  readonly overwriteExisting?: boolean;
}

export interface PullCloudAidtWorkshopsOptions extends AidtCloudSyncAuthContext {
  /**
   * When true (default), compares cloud workshops against local `/_aidt/api/workshops`
   * and hydrates missing workshops into the local AIDT engine (or invokes `onHydrateWorkshop`).
   */
  readonly hydrateLocal?: boolean;
  /**
   * When true (default false), also overwrites existing local workshops via `PUT /workshops/:id`
   * whenever local `updatedAt` differs from cloud `updatedAt` or cloud `revision` is newer.
   */
  readonly overwriteStaleLocal?: boolean;
  /** Optional map of workshopId -> last known local/cloud revision for staleness checks. */
  readonly knownRevisions?: ReadonlyMap<string, number> | Readonly<Record<string, number>>;
  readonly onHydrateWorkshop?: (workshop: SyncedAidtWorkshopRecord) => Promise<void> | void;
}

export interface PullCloudAidtWorkshopsResult {
  readonly skipped: boolean;
  readonly reason?: "unauthenticated";
  readonly storageAuthority: "cloud-authoritative" | "offline-recovery-staging";
  readonly workshops: readonly SyncedAidtWorkshopRecord[];
  readonly hydratedCount: number;
  readonly existingLocalCount: number;
  readonly syncedAt: string | null;
}

function validateAuthContext(
  ctx: AidtCloudSyncAuthContext,
): { sessionToken: string; orgId: string } | null {
  const token = ctx.sessionToken?.trim() ?? "";
  const orgId = ctx.orgId?.trim() ?? "";
  if (!token || !orgId) {
    return null;
  }
  if (FORBIDDEN_TOKEN_PLACEHOLDERS.has(token.toLowerCase())) {
    return null;
  }
  return { sessionToken: token, orgId };
}

function trimTrailingSlash(url: string): string {
  return url.endsWith("/") ? url.slice(0, -1) : url;
}

function canonicalizeValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonicalizeValue);
  }
  if (value !== null && typeof value === "object") {
    const record = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(record).sort()) {
      const entry = record[key];
      if (entry !== undefined) {
        sorted[key] = canonicalizeValue(entry);
      }
    }
    return sorted;
  }
  return value;
}

export function canonicalJsonStringify(value: unknown): string {
  return JSON.stringify(canonicalizeValue(value));
}

export async function computeCanonicalSha256(value: unknown): Promise<string> {
  const canonical = canonicalJsonStringify(value);
  const bytes = new TextEncoder().encode(canonical);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function lookupKnownRevision(
  knownRevisions: SyncLocalAidtWorkshopsOptions["knownRevisions"],
  workshopId: string,
): number | null {
  if (!knownRevisions) return null;
  if (knownRevisions instanceof Map) {
    const rev = knownRevisions.get(workshopId);
    return typeof rev === "number" ? rev : null;
  }
  const rev = (knownRevisions as Readonly<Record<string, number>>)[workshopId];
  return typeof rev === "number" ? rev : null;
}

interface RawLocalWorkshop {
  readonly id?: string;
  readonly workshopId?: string;
  readonly title?: string;
  readonly teamName?: string;
  readonly members?: string | string[];
  readonly updatedAt?: string;
  readonly revision?: number;
  readonly steps?: unknown;
  readonly artifacts?: unknown;
  readonly report?: unknown;
}

export async function buildAidtWorkshopSyncPayload(
  raw: RawLocalWorkshop,
  baseRevision: number | null = null,
): Promise<AidtStudioWorkshopSyncPayload> {
  const workshopId = (raw.workshopId ?? raw.id ?? "").trim();
  if (!workshopId) {
    throw new Error("Local AIDT workshop is missing id/workshopId");
  }
  const title = (raw.title ?? "").trim() || `Workshop ${workshopId}`;
  const teamName = typeof raw.teamName === "string" ? raw.teamName : "";
  const members =
    typeof raw.members === "string" || Array.isArray(raw.members) ? raw.members : "";
  const updatedAt =
    typeof raw.updatedAt === "string" && raw.updatedAt.trim().length > 0
      ? raw.updatedAt
      : new Date().toISOString();
  const steps =
    Array.isArray(raw.steps) || (raw.steps !== null && typeof raw.steps === "object")
      ? (raw.steps as unknown[] | Record<string, unknown>)
      : [];
  const artifacts =
    Array.isArray(raw.artifacts) ||
    (raw.artifacts !== null && typeof raw.artifacts === "object")
      ? (raw.artifacts as unknown[] | Record<string, unknown>)
      : {};
  const report =
    typeof raw.report === "string" ||
    raw.report === null ||
    (raw.report !== undefined && typeof raw.report === "object" && !Array.isArray(raw.report))
      ? (raw.report as Record<string, unknown> | string | null)
      : null;

  const contentSha256 = await computeCanonicalSha256({
    workshopId,
    title,
    teamName,
    members,
    steps,
    artifacts,
    report,
  });

  return AidtStudioWorkshopSyncPayloadSchema.parse({
    workshopId,
    title,
    teamName,
    members,
    updatedAt,
    steps,
    artifacts,
    report,
    baseRevision,
    contentSha256,
  });
}

// A legacy studio already renders saved[i] when drafts[i] is null. Keep saved,
// distinct drafts and all other data readable even without a new decoder.
export function compactDesktopWorkshop(payload: AidtStudioWorkshopSyncPayload): AidtStudioWorkshopSyncPayload {
  const { artifacts } = payload;
  if (Array.isArray(artifacts)) return payload;
  const { drafts, saved } = artifacts;
  if (!Array.isArray(drafts) || !Array.isArray(saved)) return payload;
  if (new TextEncoder().encode(JSON.stringify(payload)).byteLength <= 96 * 1024) return payload;
  // Keep pre-existing empty drafts distinct. If neither legacy fallback
  // value is unambiguous, leave the whole workshop untouched.
  const empty = drafts.some((draft, i) => draft === null && hasHtml(saved[i])) ? "" : null;
  if (empty === "" && drafts.some((draft, i) => draft === "" && hasHtml(saved[i]))) return payload;
  const compact = drafts.map((draft, i) => hasHtml(draft) && draft === saved[i] ? empty : draft);
  return { ...payload, artifacts: { ...artifacts, drafts: compact } };
}

function hasHtml(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

// The server changes the ID/title of conflict copies while retaining the
// original content digest. Validate against that exact source identity only.
export async function matchesWorkshopDigest(
  record: SyncedAidtWorkshopRecord, content: AidtStudioWorkshopSyncPayload,
): Promise<boolean> {
  if (record.contentSha256 !== record.payload.contentSha256 ||
      record.workshopId !== content.workshopId || record.title !== content.title ||
      record.teamName !== content.teamName || JSON.stringify(record.members) !== JSON.stringify(content.members)) return false;
  if (content.contentSha256 === record.contentSha256) return true;
  const original = record.conflictOfWorkshopId;
  if (!record.isConflictCopy || !original || !record.title.includes("(Conflict Copy)")) return false;
  const suffix = /--conflict-[\w-]{1,24}$/.exec(record.workshopId)?.[0];
  if (!suffix || record.workshopId !== original.slice(0, 128 - suffix.length) + suffix) return false;
  const source = { ...content, workshopId: original, title: content.title.replace(/ \(Conflict Copy\)$/, "") };
  if ((await buildAidtWorkshopSyncPayload(source)).contentSha256 === record.contentSha256) return true;
  return source.title !== content.title &&
    (await buildAidtWorkshopSyncPayload({ ...source, title: content.title })).contentSha256 === record.contentSha256;
}

async function expandWorkshop(record: SyncedAidtWorkshopRecord): Promise<SyncedAidtWorkshopRecord> {
  const { payload } = record;
  const { artifacts } = payload;
  if (Array.isArray(artifacts)) return record;
  const { saved, drafts } = artifacts;
  if (!Array.isArray(saved) || !Array.isArray(drafts)) return record;

  // Older clients can write legitimate empty drafts (including when they
  // re-uploaded the compact form with a new digest). Never guess in that case.
  for (const empty of [null, ""]) {
    if (!drafts.some((draft, i) => draft === empty && hasHtml(saved[i]))) continue;
    const restored = drafts.map((draft, i) => draft === empty && hasHtml(saved[i]) ? saved[i] : draft);
    const candidate = { ...payload, artifacts: { ...artifacts, drafts: restored } };
    const content = await buildAidtWorkshopSyncPayload(candidate);
    if (await matchesWorkshopDigest(record, content)) return { ...record, payload: candidate };
  }
  return record;
}

function buildDeterministicClientOpId(workshopId: string, contentSha256: string): string {
  const safeId = workshopId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64) || "ws";
  return `aidt-ws-${safeId}-${contentSha256.slice(0, 16)}`;
}

function extractWorkshopList(body: unknown): RawLocalWorkshop[] {
  if (Array.isArray(body)) {
    return body as RawLocalWorkshop[];
  }
  if (body && typeof body !== null && typeof body === "object") {
    const record = body as Record<string, unknown>;
    if (Array.isArray(record.workshops)) {
      return record.workshops as RawLocalWorkshop[];
    }
  }
  return [];
}

function extractSingleWorkshop(body: unknown): RawLocalWorkshop | null {
  if (!body || typeof body !== "object") return null;
  const record = body as Record<string, unknown>;
  if (record.workshop && typeof record.workshop === "object") {
    return record.workshop as RawLocalWorkshop;
  }
  return record as RawLocalWorkshop;
}

/**
 * Hydrates a cloud `SyncedAidtWorkshopRecord` into the local AIDT Rust engine (`/_aidt/api`).
 *
 * - When `overwriteExisting` is `true` (used by `keep-cloud` conflict resolution or newer cloud
 *   revisions), sends `PUT ${localBase}/workshops/${encodeURIComponent(workshop.workshopId)}`.
 * - When `overwriteExisting` is `false`/omitted, sends `POST ${localBase}/workshops`.
 * - Never forwards any cloud bearer session token to local loopback requests.
 */
export async function hydrateLocalWorkshopFromCloud(
  workshop: SyncedAidtWorkshopRecord,
  options: HydrateLocalWorkshopFromCloudOptions = {},
): Promise<void> {
  const fetchFn = options.fetchImpl ?? globalThis.fetch;
  const localBase = trimTrailingSlash(options.localApiBase ?? DEFAULT_LOCAL_AIDT_API_BASE);
  workshop = await expandWorkshop(workshop);
  const overwriteExisting = options.overwriteExisting === true;
  const method = overwriteExisting ? "PUT" : "POST";
  const url = overwriteExisting
    ? `${localBase}/workshops/${encodeURIComponent(workshop.workshopId)}`
    : `${localBase}/workshops`;

  const response = await fetchFn(url, {
    method,
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({
      workshopId: workshop.workshopId,
      title: workshop.title,
      teamName: workshop.teamName,
      members: Array.isArray(workshop.members)
        ? workshop.members.join(", ")
        : workshop.members,
      steps: workshop.payload.steps,
      artifacts: workshop.payload.artifacts,
      report: workshop.payload.report,
      updatedAt: workshop.updatedAt,
    }),
  });

  if (!response.ok) {
    throw new Error(
      `Failed to hydrate cloud workshop '${workshop.workshopId}' locally (${method}): HTTP ${response.status}`,
    );
  }
}

export async function syncLocalAidtWorkshopsToCloud(
  options: SyncLocalAidtWorkshopsOptions,
): Promise<SyncLocalAidtWorkshopsResult> {
  const auth = validateAuthContext(options);
  if (!auth) {
    return {
      skipped: true,
      reason: "unauthenticated",
      storageAuthority: "offline-recovery-staging",
      localCleanupPerformed: false,
      localCleanupRequiresUserAuthorization: true,
      entriesSubmitted: 0,
      syncedCount: 0,
      skippedDuplicateCount: 0,
      acceptedOpIds: [],
      skippedDuplicateOpIds: [],
      conflicts: [],
      syncedAt: null,
    };
  }

  const fetchFn = options.fetchImpl ?? globalThis.fetch;
  const localBase = trimTrailingSlash(options.localApiBase ?? DEFAULT_LOCAL_AIDT_API_BASE);
  const cloudBase = trimTrailingSlash(options.cloudApiBase ?? DEFAULT_CLOUD_API_BASE);
  const guestDeviceId = (options.guestDeviceId?.trim() || "wsx-aidt-web-host").slice(0, 128);

  const listResponse = await fetchFn(`${localBase}/workshops`, {
    method: "GET",
    headers: { Accept: "application/json" },
  });
  if (!listResponse.ok) {
    throw new Error(`Failed to list local AIDT workshops: HTTP ${listResponse.status}`);
  }
  const summaries = extractWorkshopList(await listResponse.json());
  if (summaries.length === 0) {
    return {
      skipped: true,
      reason: "no_local_workshops",
      storageAuthority: "cloud-authoritative",
      localCleanupPerformed: false,
      localCleanupRequiresUserAuthorization: true,
      entriesSubmitted: 0,
      syncedCount: 0,
      skippedDuplicateCount: 0,
      acceptedOpIds: [],
      skippedDuplicateOpIds: [],
      conflicts: [],
      syncedAt: null,
    };
  }

  const entries: LocalSyncOutboxEntryValue[] = [];
  for (const summary of summaries) {
    const workshopId = (summary.workshopId ?? summary.id ?? "").trim();
    if (!workshopId) continue;

    const detailResponse = await fetchFn(
      `${localBase}/workshops/${encodeURIComponent(workshopId)}`,
      {
        method: "GET",
        headers: { Accept: "application/json" },
      },
    );
    if (!detailResponse.ok) {
      throw new Error(
        `Failed to load local AIDT workshop '${workshopId}': HTTP ${detailResponse.status}`,
      );
    }
    const detail = extractSingleWorkshop(await detailResponse.json()) ?? summary;
    const baseRevision = lookupKnownRevision(options.knownRevisions, workshopId);
    const payload = await buildAidtWorkshopSyncPayload(
      { ...summary, ...detail, id: workshopId },
      baseRevision,
    );

    entries.push({
      clientOpId: buildDeterministicClientOpId(payload.workshopId, payload.contentSha256),
      entityKind: "aidt_studio_workshop",
      entityId: payload.workshopId,
      operation: "upsert",
      conflictPolicy: "lww-with-copy",
      baseVersion: baseRevision,
      payload: payload as unknown as Record<string, unknown>,
      artifactSha256: payload.contentSha256,
      createdAt: payload.updatedAt,
    });
  }

  if (entries.length === 0) {
    return {
      skipped: true,
      reason: "no_local_workshops",
      storageAuthority: "cloud-authoritative",
      localCleanupPerformed: false,
      localCleanupRequiresUserAuthorization: true,
      entriesSubmitted: 0,
      syncedCount: 0,
      skippedDuplicateCount: 0,
      acceptedOpIds: [],
      skippedDuplicateOpIds: [],
      conflicts: [],
      syncedAt: null,
    };
  }

  const requestBody: ClaimLocalBundleRequestValue = {
    guestDeviceId,
    targetOrgId: auth.orgId,
    entries,
  };

  const claimResponse = await fetchFn(`${cloudBase}/sync/claim-local-bundle`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      Authorization: `Bearer ${auth.sessionToken}`,
      "X-Org-Id": auth.orgId,
    },
    body: JSON.stringify(requestBody),
  });
  if (!claimResponse.ok) {
    throw new Error(`Cloud sync claim failed: HTTP ${claimResponse.status}`);
  }

  const parsed = ClaimLocalBundleResponse.parse(await claimResponse.json());
  return {
    skipped: false,
    storageAuthority: "cloud-authoritative",
    localCleanupPerformed: false,
    localCleanupRequiresUserAuthorization: true,
    entriesSubmitted: entries.length,
    syncedCount: parsed.acceptedOpIds.length,
    skippedDuplicateCount: parsed.skippedDuplicateOpIds.length,
    acceptedOpIds: parsed.acceptedOpIds,
    skippedDuplicateOpIds: parsed.skippedDuplicateOpIds,
    conflicts: parsed.conflicts,
    syncedAt: parsed.syncedAt,
  };
}

export async function pullCloudAidtWorkshopsToLocal(
  options: PullCloudAidtWorkshopsOptions,
): Promise<PullCloudAidtWorkshopsResult> {
  const auth = validateAuthContext(options);
  if (!auth) {
    return {
      skipped: true,
      reason: "unauthenticated",
      storageAuthority: "offline-recovery-staging",
      workshops: [],
      hydratedCount: 0,
      existingLocalCount: 0,
      syncedAt: null,
    };
  }

  const fetchFn = options.fetchImpl ?? globalThis.fetch;
  const localBase = trimTrailingSlash(options.localApiBase ?? DEFAULT_LOCAL_AIDT_API_BASE);
  const cloudBase = trimTrailingSlash(options.cloudApiBase ?? DEFAULT_CLOUD_API_BASE);

  const cloudUrl = `${cloudBase}/sync/aidt-workshops?targetOrgId=${encodeURIComponent(auth.orgId)}`;
  const cloudResponse = await fetchFn(cloudUrl, {
    method: "GET",
    headers: {
      Accept: "application/json",
      Authorization: `Bearer ${auth.sessionToken}`,
      "X-Org-Id": auth.orgId,
    },
  });
  if (!cloudResponse.ok) {
    throw new Error(`Failed to fetch synced AIDT workshops from cloud: HTTP ${cloudResponse.status}`);
  }

  const parsed = ListSyncedAidtWorkshopsResponseSchema.parse(await cloudResponse.json());
  parsed.workshops = await Promise.all(parsed.workshops.map(expandWorkshop));
  if (options.hydrateLocal === false || parsed.workshops.length === 0) {
    return {
      skipped: false,
      storageAuthority: parsed.storageAuthority,
      workshops: parsed.workshops,
      hydratedCount: 0,
      existingLocalCount: 0,
      syncedAt: parsed.syncedAt,
    };
  }

  const localById = new Map<string, RawLocalWorkshop>();
  const localListResponse = await fetchFn(`${localBase}/workshops`, {
    method: "GET",
    headers: { Accept: "application/json" },
  });
  if (localListResponse.ok) {
    const localList = extractWorkshopList(await localListResponse.json());
    for (const item of localList) {
      const id = (item.workshopId ?? item.id ?? "").trim();
      if (id) localById.set(id, item);
    }
  }

  const overwriteStaleLocal = options.overwriteStaleLocal === true;
  let hydratedCount = 0;
  for (const workshop of parsed.workshops) {
    const existingLocal = localById.get(workshop.workshopId);
    if (existingLocal) {
      if (!overwriteStaleLocal) {
        continue;
      }
      const knownRev = lookupKnownRevision(options.knownRevisions, workshop.workshopId);
      const localRev =
        typeof existingLocal.revision === "number" ? existingLocal.revision : knownRev;
      const isCloudRevisionNewer = localRev !== null && workshop.revision > localRev;
      const localUpdatedAt =
        typeof existingLocal.updatedAt === "string" ? existingLocal.updatedAt.trim() : "";
      const isUpdatedAtDifferent = localUpdatedAt !== workshop.updatedAt.trim();

      if (!isCloudRevisionNewer && !isUpdatedAtDifferent) {
        continue;
      }
      if (options.onHydrateWorkshop) {
        await options.onHydrateWorkshop(workshop);
      } else {
        await hydrateLocalWorkshopFromCloud(workshop, {
          localApiBase: localBase,
          fetchImpl: fetchFn,
          overwriteExisting: true,
        });
      }
      hydratedCount += 1;
      continue;
    }

    if (options.onHydrateWorkshop) {
      await options.onHydrateWorkshop(workshop);
      hydratedCount += 1;
      continue;
    }
    await hydrateLocalWorkshopFromCloud(workshop, {
      localApiBase: localBase,
      fetchImpl: fetchFn,
      overwriteExisting: false,
    });
    hydratedCount += 1;
  }

  return {
    skipped: false,
    storageAuthority: parsed.storageAuthority,
    workshops: parsed.workshops,
    hydratedCount,
    existingLocalCount: localById.size,
    syncedAt: parsed.syncedAt,
  };
}

async function normalizeClientOpId(idempotencyKey: string): Promise<string> {
  const trimmed = idempotencyKey.trim();
  if (trimmed.length >= 8 && trimmed.length <= 128) {
    return trimmed;
  }
  if (trimmed.length < 8) {
    return `aidt-op-${trimmed || "default"}`.slice(0, 128);
  }
  const digest = (await computeCanonicalSha256(trimmed)).slice(0, 24);
  return `${trimmed.slice(0, 100)}-${digest}`;
}

async function readResponseErrorMessage(response: Response): Promise<string> {
  try {
    const raw = await response.text();
    if (!raw) return `HTTP ${response.status}`;
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      if (typeof parsed.message === "string" && parsed.message.trim()) {
        return parsed.message.trim();
      }
      if (typeof parsed.error === "string" && parsed.error.trim()) {
        return parsed.error.trim();
      }
    } catch {
      // Plain text error body
    }
    return raw.slice(0, 300);
  } catch {
    return `HTTP ${response.status}`;
  }
}

function tryExtractWorkshopRecord(
  body: unknown,
  workshopId: string,
): SyncedAidtWorkshopRecord | null {
  if (!body || typeof body !== "object") return null;
  const record = body as Record<string, unknown>;
  for (const field of ["remoteRecord", "cloudRecord", "currentRecord", "workshop"]) {
    const candidate = record[field];
    if (candidate && typeof candidate === "object") {
      const parsed = SyncedAidtWorkshopRecordSchema.safeParse(candidate);
      if (parsed.success && parsed.data.workshopId === workshopId) {
        return parsed.data;
      }
    }
  }
  if (Array.isArray(record.workshops)) {
    for (const item of record.workshops) {
      const parsed = SyncedAidtWorkshopRecordSchema.safeParse(item);
      if (parsed.success && parsed.data.workshopId === workshopId) {
        return parsed.data;
      }
    }
  }
  if (Array.isArray(record.conflicts)) {
    for (const item of record.conflicts) {
      if (item && typeof item === "object") {
        const conf = item as Record<string, unknown>;
        const nested = conf.remoteRecord ?? conf.workshop ?? conf.currentRecord;
        if (nested && typeof nested === "object") {
          const parsed = SyncedAidtWorkshopRecordSchema.safeParse(nested);
          if (parsed.success && parsed.data.workshopId === workshopId) {
            return parsed.data;
          }
        }
      }
    }
  }
  return null;
}

function parseRevisionHint(body: unknown, reason?: string): number | null {
  if (body && typeof body === "object") {
    const rec = body as Record<string, unknown>;
    for (const key of ["remoteRevision", "currentRevision", "revision"]) {
      const val = rec[key];
      if (typeof val === "number" && Number.isInteger(val) && val >= 1) {
        return val;
      }
    }
  }
  if (reason) {
    const match = /current revision\s+(\d+)/i.exec(reason) ?? /revision\s+(\d+)/i.exec(reason);
    if (match?.[1]) {
      const parsed = Number.parseInt(match[1], 10);
      if (Number.isInteger(parsed) && parsed >= 1) {
        return parsed;
      }
    }
  }
  return null;
}

/**
 * Live HTTP implementation of `AidtCloudSyncTransport` against cloud `/sync/claim-local-bundle`
 * and `/sync/aidt-workshops`, allowing `AidtStudioFrame` (Round 09) to drive
 * `AidtCloudSyncReconciler` directly over authenticated HTTP.
 */
export function createHttpAidtCloudSyncTransport(
  options: AidtCloudSyncAuthContext = {},
): AidtCloudSyncTransport {
  const fetchFn = options.fetchImpl ?? globalThis.fetch;
  const cloudBase = trimTrailingSlash(options.cloudApiBase ?? DEFAULT_CLOUD_API_BASE);
  const configuredOrgId = options.orgId?.trim() ?? "";

  function resolveCredentials(
    auth: AidtSyncAuthorization,
  ):
    | { readonly ok: true; readonly sessionToken: string; readonly orgId: string; readonly userId: string }
    | { readonly ok: false; readonly httpStatus: 401 | 403; readonly message: string } {
    const tenantId = auth.tenantId.trim();
    const userId = auth.userId.trim();
    if (auth.syncAuthorized !== true || !userId) {
      return {
        ok: false,
        httpStatus: 401,
        message: "Sync authorization context is missing userId or syncAuthorized !== true.",
      };
    }
    if (configuredOrgId && tenantId && configuredOrgId !== tenantId) {
      return {
        ok: false,
        httpStatus: 403,
        message: "Tenant orgId mismatch between HTTP transport context and sync authorization.",
      };
    }
    const orgId = tenantId || configuredOrgId;
    const rawToken = (auth.sessionToken ?? options.sessionToken ?? "").trim();
    if (!orgId || !rawToken || FORBIDDEN_TOKEN_PLACEHOLDERS.has(rawToken.toLowerCase())) {
      return {
        ok: false,
        httpStatus: 401,
        message: "Missing or forbidden session token for AIDT cloud sync.",
      };
    }
    return { ok: true, sessionToken: rawToken, orgId, userId };
  }

  async function listCloudWorkshops(
    auth: AidtSyncAuthorization,
  ): Promise<CloudListWorkshopsResponse> {
    const creds = resolveCredentials(auth);
    if (!creds.ok) {
      return {
        status: "auth_error",
        httpStatus: creds.httpStatus,
        message: creds.message,
      };
    }

    const url = `${cloudBase}/sync/aidt-workshops?targetOrgId=${encodeURIComponent(creds.orgId)}`;
    let response: Response;
    try {
      response = await fetchFn(url, {
        method: "GET",
        headers: {
          Accept: "application/json",
          Authorization: `Bearer ${creds.sessionToken}`,
          "X-Org-Id": creds.orgId,
        },
      });
    } catch (error) {
      return {
        status: "transient_error",
        isNetworkError: true,
        message: error instanceof Error ? error.message : String(error),
      };
    }

    if (response.status === 401 || response.status === 403) {
      return {
        status: "auth_error",
        httpStatus: response.status,
        message: await readResponseErrorMessage(response),
      };
    }
    if (!response.ok) {
      return {
        status: "transient_error",
        httpStatus: response.status,
        message: await readResponseErrorMessage(response),
      };
    }

    let rawJson: unknown;
    try {
      rawJson = await response.json();
    } catch (error) {
      return {
        status: "transient_error",
        httpStatus: response.status,
        message: `Invalid JSON from /sync/aidt-workshops: ${error instanceof Error ? error.message : String(error)}`,
      };
    }

    const parsed = ListSyncedAidtWorkshopsResponseSchema.safeParse(rawJson);
    if (!parsed.success) {
      return {
        status: "transient_error",
        httpStatus: response.status,
        message: `Malformed /sync/aidt-workshops payload: ${parsed.error.message}`,
      };
    }

    return {
      status: "ok",
      storageAuthority: parsed.data.storageAuthority,
      workshops: await Promise.all(parsed.data.workshops.map(expandWorkshop)),
      syncedAt: parsed.data.syncedAt,
    };
  }

  async function resolveConflictRemoteRecord(
    auth: AidtSyncAuthorization,
    creds: { readonly orgId: string; readonly userId: string },
    request: CloudPushDeltaRequest,
    rawBody: unknown,
    conflictReason?: string,
  ): Promise<
    | { readonly kind: "record"; readonly record: SyncedAidtWorkshopRecord }
    | { readonly kind: "auth_error"; readonly httpStatus: 401 | 403; readonly message?: string }
  > {
    const inline = tryExtractWorkshopRecord(rawBody, request.workshopId);
    if (inline) {
      return { kind: "record", record: await expandWorkshop(inline) };
    }

    const listed = await listCloudWorkshops(auth);
    if (listed.status === "auth_error") {
      return {
        kind: "auth_error",
        httpStatus: listed.httpStatus,
        message: listed.message,
      };
    }
    if (listed.status === "ok") {
      const match = listed.workshops.find((w) => w.workshopId === request.workshopId);
      if (match) {
        return { kind: "record", record: match };
      }
    }

    // Fallback synthetic remote snapshot if cloud returned 409/conflict without listing endpoint
    const hintedRevision =
      parseRevisionHint(rawBody, conflictReason) ??
      Math.max(1, (request.baseCloudRevision ?? 0) + 1);
    const remoteSha = await computeCanonicalSha256({
      conflictFallbackFor: request.workshopId,
      revision: hintedRevision,
    });
    const nowIso = new Date().toISOString();
    return {
      kind: "record",
      record: {
        workshopId: request.workshopId,
        orgId: creds.orgId,
        userId: creds.userId,
        title: request.payload.title,
        teamName: request.payload.teamName,
        members: request.payload.members,
        revision: hintedRevision,
        contentSha256: remoteSha,
        payload: {
          ...request.payload,
          baseRevision: hintedRevision - 1 > 0 ? hintedRevision - 1 : null,
          contentSha256: remoteSha,
        },
        storageAuthority: "cloud-authoritative",
        isConflictCopy: false,
        conflictOfWorkshopId: null,
        sourceDeviceId: null,
        updatedAt: nowIso,
        syncedAt: nowIso,
      },
    };
  }

  async function pushWorkshopDelta(
    auth: AidtSyncAuthorization,
    request: CloudPushDeltaRequest,
  ): Promise<CloudPushDeltaResponse> {
    const creds = resolveCredentials(auth);
    if (!creds.ok) {
      return {
        status: "auth_error",
        httpStatus: creds.httpStatus,
        message: creds.message,
      };
    }

    const clientOpId = await normalizeClientOpId(request.idempotencyKey);
    const rawDevice = (
      request.sourceDeviceId ??
      options.guestDeviceId ??
      "wsx-aidt-web-host"
    ).trim();
    const guestDeviceId = (rawDevice.length >= 4 ? rawDevice : "wsx-aidt-web-host").slice(0, 128);

    const entry: LocalSyncOutboxEntryValue = {
      clientOpId,
      entityKind: "aidt_studio_workshop",
      entityId: request.workshopId,
      operation: "upsert",
      conflictPolicy: "lww-with-copy",
      baseVersion: request.baseCloudRevision,
      payload: {
        ...request.payload,
        workshopId: request.workshopId,
        baseRevision: request.baseCloudRevision,
        ...(request.isConflictCopy
          ? {
              isConflictCopy: true,
              conflictOfWorkshopId: request.conflictOfWorkshopId ?? null,
            }
          : {}),
      } as unknown as Record<string, unknown>,
      artifactSha256: request.payload.contentSha256,
      createdAt: request.payload.updatedAt,
    };

    const requestBody: ClaimLocalBundleRequestValue = {
      guestDeviceId,
      targetOrgId: creds.orgId,
      entries: [entry],
    };

    let response: Response;
    try {
      response = await fetchFn(`${cloudBase}/sync/claim-local-bundle`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          Authorization: `Bearer ${creds.sessionToken}`,
          "X-Org-Id": creds.orgId,
        },
        body: JSON.stringify(requestBody),
      });
    } catch (error) {
      return {
        status: "transient_error",
        isNetworkError: true,
        message: error instanceof Error ? error.message : String(error),
      };
    }

    if (response.status === 401 || response.status === 403) {
      return {
        status: "auth_error",
        httpStatus: response.status,
        message: await readResponseErrorMessage(response),
      };
    }

    if (response.status === 409) {
      let rawConflictBody: unknown = null;
      try {
        rawConflictBody = await response.json();
      } catch {
        rawConflictBody = null;
      }
      const resolved = await resolveConflictRemoteRecord(
        auth,
        creds,
        request,
        rawConflictBody,
      );
      if (resolved.kind === "auth_error") {
        return {
          status: "auth_error",
          httpStatus: resolved.httpStatus,
          message: resolved.message,
        };
      }
      return {
        status: "conflict",
        remoteRecord: resolved.record,
      };
    }

    if (!response.ok) {
      return {
        status: "transient_error",
        httpStatus: response.status,
        message: await readResponseErrorMessage(response),
      };
    }

    let rawJson: unknown;
    try {
      rawJson = await response.json();
    } catch (error) {
      return {
        status: "transient_error",
        httpStatus: response.status,
        message: `Invalid JSON from /sync/claim-local-bundle: ${error instanceof Error ? error.message : String(error)}`,
      };
    }

    const parsed = ClaimLocalBundleResponse.safeParse(rawJson);
    if (!parsed.success) {
      return {
        status: "transient_error",
        httpStatus: response.status,
        message: `Malformed /sync/claim-local-bundle payload: ${parsed.error.message}`,
      };
    }

    // Check conflicts FIRST because lww-with-copy responses also list clientOpId in acceptedOpIds.
    const matchingConflict = parsed.data.conflicts.find(
      (c) => c.clientOpId === clientOpId || c.entityId === request.workshopId,
    );
    if (matchingConflict) {
      const resolved = await resolveConflictRemoteRecord(
        auth,
        creds,
        request,
        rawJson,
        matchingConflict.reason,
      );
      if (resolved.kind === "auth_error") {
        return {
          status: "auth_error",
          httpStatus: resolved.httpStatus,
          message: resolved.message,
        };
      }
      return {
        status: "conflict",
        remoteRecord: resolved.record,
      };
    }

    const inlineRecord = tryExtractWorkshopRecord(rawJson, request.workshopId);
    const synthesizedRecord: SyncedAidtWorkshopRecord = inlineRecord ? await expandWorkshop(inlineRecord) : {
      workshopId: request.workshopId,
      orgId: creds.orgId,
      userId: creds.userId,
      title: request.payload.title,
      teamName: request.payload.teamName,
      members: request.payload.members,
      revision: Math.max(1, (request.baseCloudRevision ?? 0) + 1),
      contentSha256: request.payload.contentSha256,
      payload: request.payload,
      storageAuthority: "cloud-authoritative",
      isConflictCopy: request.isConflictCopy ?? false,
      conflictOfWorkshopId: request.conflictOfWorkshopId ?? null,
      sourceDeviceId: request.sourceDeviceId ?? guestDeviceId,
      updatedAt: request.payload.updatedAt,
      syncedAt: parsed.data.syncedAt,
    };

    if (parsed.data.skippedDuplicateOpIds.includes(clientOpId)) {
      return {
        status: "duplicate",
        cloudRecord: synthesizedRecord,
      };
    }

    if (parsed.data.acceptedOpIds.includes(clientOpId)) {
      return {
        status: "accepted",
        cloudRecord: synthesizedRecord,
      };
    }

    return {
      status: "transient_error",
      httpStatus: response.status,
      message: `Cloud /sync/claim-local-bundle response did not acknowledge op '${clientOpId}'.`,
    };
  }

  return {
    listCloudWorkshops,
    pushWorkshopDelta,
  };
}

export {
  AIDT_STAGING_STORAGE_ROLE,
  AidtOfflineStagingStore,
  AidtStagingAuthorizationError,
  BROWSER_STAGING_NAMESPACE_PREFIX,
  BrowserLocalStorageAidtStagingAdapter,
  DEFAULT_MAX_STAGED_ENTRIES_PER_ACCOUNT,
  DEFAULT_STAGING_TTL_MS,
  InMemoryAidtStagingAdapter,
  buildDeterministicDeltaIdempotencyKey,
  buildStagingAccountPrefix,
  buildStagingDeltaKey,
  validateSyncAuthorization,
  type AidtAccountScope,
  type AidtOfflineStagingStoreOptions,
  type AidtStagingAuthErrorCode,
  type AidtStagingStorageAdapter,
  type AidtStagingStorageRole,
  type AidtSyncAuthorization,
  type BrowserLocalStorageAidtStagingAdapterOptions,
  type BrowserStorageLike,
  type EnqueueStagedDeltaInput,
  type StagedAidtDelta,
  type StagingPurgeResult,
  type SyncConfirmation,
} from "./aidt-offline-staging";

export {
  ALL_CONFLICT_RESOLUTION_STRATEGIES,
  AidtCloudSyncReconciler,
  buildConflictCopyWorkshopId,
  detectSyncConflict,
  type AidtCloudSyncReconcilerOptions,
  type AidtCloudSyncTransport,
  type CloudListWorkshopsResponse,
  type CloudPushDeltaRequest,
  type CloudPushDeltaResponse,
  type DeferredDeltaFailure,
  type FlushStagedDeltasResult,
  type HydrateFromCloudResult,
  type ReconcileConflictResult,
  type SyncConflictRecord,
  type SyncConflictResolutionStrategy,
} from "./aidt-sync-conflict-resolver";
