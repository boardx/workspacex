/**
 * Bounded, account-isolated offline recovery staging store for registered AIDT Studio users.
 *
 * Storage authority & safety invariants:
 * 1. Cloud PostgreSQL (`aidt_studio_workshops`) is the authoritative primary persistence store
 *    for registered users — this store is strictly a transient offline write buffer
 *    (`storageRole: "transient-offline-buffer-only"`), NEVER local primary storage.
 * 2. Strict account & tenant isolation: every staged delta is keyed by
 *    `(tenantId, userId, workshopId)`. Switching accounts never leaks, reads, flushes, or
 *    purges another account's staged deltas.
 * 3. Bounded scope & lifecycle: every entry carries explicit `stagedAt`, `expiresAt` (TTL),
 *    `baseCloudRevision`, and `consentGranted: boolean`, subject to per-account capacity limits.
 * 4. Authorization gate: refuses to enqueue, read, list, or purge without a valid
 *    authenticated `(tenantId, userId)` and explicit `syncAuthorized === true`.
 * 5. Non-destructive guarantee (`preservePreExistingLocalWorkshops === true`):
 *    staging cleanup ONLY removes confirmed-synced or expired transient buffer entries and
 *    NEVER deletes pre-existing local user workshop files on disk.
 */
import type {
  AidtStorageAuthorityMode,
  AidtStudioWorkshopSyncPayload,
} from "@repo/contracts/local-sync";

export const AIDT_STAGING_STORAGE_ROLE = "transient-offline-buffer-only" as const;
export type AidtStagingStorageRole = typeof AIDT_STAGING_STORAGE_ROLE;

export const DEFAULT_STAGING_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
export const DEFAULT_MAX_STAGED_ENTRIES_PER_ACCOUNT = 200;
export const BROWSER_STAGING_NAMESPACE_PREFIX = "wsx.aidt.staging.v1:" as const;

const STAGING_KEY_PREFIX = "aidt:offline-staging:v1";
const FORBIDDEN_TOKEN_PLACEHOLDERS = new Set(["session-cookie", "guest", "anonymous"]);

export interface AidtAccountScope {
  readonly tenantId: string;
  readonly userId: string;
}

export interface AidtSyncAuthorization extends AidtAccountScope {
  readonly syncAuthorized: boolean;
  /** Optional bearer session token; if supplied, placeholder tokens are rejected. */
  readonly sessionToken?: string | null;
}

export type AidtStagingAuthErrorCode =
  | "UNAUTHORIZED_SCOPE"
  | "SYNC_NOT_AUTHORIZED"
  | "FORBIDDEN_SESSION_TOKEN"
  | "CONSENT_REQUIRED"
  | "STAGING_CAPACITY_EXCEEDED";

export class AidtStagingAuthorizationError extends Error {
  readonly code: AidtStagingAuthErrorCode;

  constructor(code: AidtStagingAuthErrorCode, message: string) {
    super(message);
    this.name = "AidtStagingAuthorizationError";
    this.code = code;
  }
}

export interface StagedAidtDelta {
  readonly storageRole: AidtStagingStorageRole;
  readonly storageAuthority: Extract<AidtStorageAuthorityMode, "offline-recovery-staging">;
  readonly tenantId: string;
  readonly userId: string;
  readonly workshopId: string;
  readonly idempotencyKey: string;
  readonly baseCloudRevision: number | null;
  readonly payload: AidtStudioWorkshopSyncPayload;
  readonly stagedAt: string;
  readonly expiresAt: string;
  readonly consentGranted: boolean;
  readonly sourceDeviceId: string | null;
  readonly attemptCount: number;
  readonly lastErrorCode: string | null;
}

export interface EnqueueStagedDeltaInput {
  readonly workshopId: string;
  readonly baseCloudRevision: number | null;
  readonly payload: AidtStudioWorkshopSyncPayload;
  readonly consentGranted: boolean;
  readonly idempotencyKey?: string;
  readonly ttlMs?: number;
  readonly sourceDeviceId?: string | null;
}

export interface SyncConfirmation {
  readonly workshopId: string;
  readonly idempotencyKey: string;
}

export interface StagingPurgeResult {
  readonly storageRole: AidtStagingStorageRole;
  readonly purgedWorkshopIds: readonly string[];
  readonly skippedMismatchedWorkshopIds: readonly string[];
  readonly preservePreExistingLocalWorkshops: true;
  readonly preExistingLocalWorkshopsDeleted: 0;
  readonly localCleanupRequiresUserAuthorization: true;
}

/**
 * Injectable key-value adapter for deterministic synthetic testing or browser persistence
 * without touching real disk or unrelated storage entries.
 */
export interface AidtStagingStorageAdapter {
  get(key: string): string | null;
  set(key: string, value: string): void;
  delete(key: string): boolean;
  keys(prefix?: string): readonly string[];
}

export class InMemoryAidtStagingAdapter implements AidtStagingStorageAdapter {
  private readonly store = new Map<string, string>();

  get(key: string): string | null {
    return this.store.get(key) ?? null;
  }

  set(key: string, value: string): void {
    this.store.set(key, value);
  }

  delete(key: string): boolean {
    return this.store.delete(key);
  }

  keys(prefix?: string): readonly string[] {
    const all = Array.from(this.store.keys());
    return prefix ? all.filter((k) => k.startsWith(prefix)) : all;
  }

  size(): number {
    return this.store.size;
  }
}

export type BrowserStorageLike = Pick<
  Storage,
  "getItem" | "setItem" | "removeItem" | "key" | "length"
>;

export interface BrowserLocalStorageAidtStagingAdapterOptions {
  readonly storage?: BrowserStorageLike | null;
  readonly namespacePrefix?: string;
}

function isBrowserStorageLike(value: unknown): value is BrowserStorageLike {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.getItem === "function" &&
    typeof candidate.setItem === "function" &&
    typeof candidate.removeItem === "function" &&
    typeof candidate.key === "function" &&
    typeof candidate.length === "number"
  );
}

function resolveDefaultBrowserStorage(): BrowserStorageLike | null {
  try {
    const candidate: unknown =
      typeof globalThis !== "undefined" && "localStorage" in globalThis
        ? globalThis.localStorage
        : null;
    return isBrowserStorageLike(candidate) ? candidate : null;
  } catch {
    // Accessing globalThis.localStorage can throw SecurityError in strict privacy contexts.
    return null;
  }
}

/**
 * Browser `localStorage`-backed offline staging adapter with strict namespace isolation
 * and automatic in-memory `Map` fallback for SSR, `SecurityError`, or `QuotaExceededError`.
 *
 * All keys written to the underlying `Storage` backend are scoped under `namespacePrefix`
 * (default `"wsx.aidt.staging.v1:"`), so `keys()`, `get()`, `set()`, and `delete()` NEVER
 * inspect, modify, or remove unrelated browser `localStorage` entries.
 */
export class BrowserLocalStorageAidtStagingAdapter implements AidtStagingStorageAdapter {
  readonly namespacePrefix: string;
  private readonly storage: BrowserStorageLike | null;
  private readonly fallbackStore = new Map<string, string>();

  constructor(
    storageOrOptions?:
      | BrowserStorageLike
      | BrowserLocalStorageAidtStagingAdapterOptions
      | null,
  ) {
    if (isBrowserStorageLike(storageOrOptions)) {
      this.storage = storageOrOptions;
      this.namespacePrefix = BROWSER_STAGING_NAMESPACE_PREFIX;
      return;
    }
    if (storageOrOptions === null) {
      this.storage = null;
      this.namespacePrefix = BROWSER_STAGING_NAMESPACE_PREFIX;
      return;
    }
    const opts = storageOrOptions ?? {};
    const trimmedPrefix = opts.namespacePrefix?.trim();
    this.namespacePrefix =
      trimmedPrefix && trimmedPrefix.length > 0
        ? trimmedPrefix
        : BROWSER_STAGING_NAMESPACE_PREFIX;
    this.storage =
      opts.storage === undefined ? resolveDefaultBrowserStorage() : opts.storage;
  }

  private toStorageKey(key: string): string {
    return `${this.namespacePrefix}${key}`;
  }

  get(key: string): string | null {
    if (this.fallbackStore.has(key)) {
      return this.fallbackStore.get(key) ?? null;
    }
    if (!this.storage) {
      return null;
    }
    try {
      return this.storage.getItem(this.toStorageKey(key));
    } catch {
      return null;
    }
  }

  set(key: string, value: string): void {
    if (!this.storage) {
      this.fallbackStore.set(key, value);
      return;
    }
    const storageKey = this.toStorageKey(key);
    try {
      this.storage.setItem(storageKey, value);
      this.fallbackStore.delete(key);
    } catch {
      // QuotaExceededError / SecurityError: preserve staged delta in in-memory fallback.
      this.fallbackStore.set(key, value);
    }
  }

  delete(key: string): boolean {
    const removedFallback = this.fallbackStore.delete(key);
    if (!this.storage) {
      return removedFallback;
    }
    const storageKey = this.toStorageKey(key);
    try {
      const existedInStorage = this.storage.getItem(storageKey) !== null;
      if (existedInStorage) {
        this.storage.removeItem(storageKey);
      }
      return removedFallback || existedInStorage;
    } catch {
      return removedFallback;
    }
  }

  keys(prefix?: string): readonly string[] {
    const logicalKeys = new Set<string>();
    for (const k of this.fallbackStore.keys()) {
      if (!prefix || k.startsWith(prefix)) {
        logicalKeys.add(k);
      }
    }
    if (this.storage) {
      try {
        const total = this.storage.length;
        for (let i = 0; i < total; i += 1) {
          const rawKey = this.storage.key(i);
          if (!rawKey || !rawKey.startsWith(this.namespacePrefix)) {
            continue;
          }
          const logicalKey = rawKey.slice(this.namespacePrefix.length);
          if (!prefix || logicalKey.startsWith(prefix)) {
            logicalKeys.add(logicalKey);
          }
        }
      } catch {
        // SecurityError on storage iteration safely falls back to in-memory keys.
      }
    }
    return Array.from(logicalKeys);
  }
}

export interface AidtOfflineStagingStoreOptions {
  readonly adapter?: AidtStagingStorageAdapter;
  readonly defaultTtlMs?: number;
  readonly maxEntriesPerAccount?: number;
  readonly now?: () => number;
}

export function buildStagingAccountPrefix(tenantId: string, userId: string): string {
  return `${STAGING_KEY_PREFIX}:${encodeURIComponent(tenantId)}:${encodeURIComponent(userId)}:`;
}

export function buildStagingDeltaKey(
  tenantId: string,
  userId: string,
  workshopId: string,
): string {
  return `${buildStagingAccountPrefix(tenantId, userId)}${encodeURIComponent(workshopId)}`;
}

export function buildDeterministicDeltaIdempotencyKey(
  tenantId: string,
  userId: string,
  workshopId: string,
  baseCloudRevision: number | null,
  contentSha256: string,
): string {
  const safeTenant = tenantId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 24) || "t";
  const safeUser = userId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 24) || "u";
  const safeWs = workshopId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 32) || "ws";
  const revTag = baseCloudRevision === null ? "init" : `r${baseCloudRevision}`;
  return `aidt-delta-${safeTenant}-${safeUser}-${safeWs}-${revTag}-${contentSha256.slice(0, 16)}`;
}

export function validateSyncAuthorization(
  auth: AidtSyncAuthorization | null | undefined,
): { tenantId: string; userId: string } {
  if (!auth) {
    throw new AidtStagingAuthorizationError(
      "UNAUTHORIZED_SCOPE",
      "Missing authorization context for AIDT offline staging.",
    );
  }
  const tenantId = auth.tenantId.trim();
  const userId = auth.userId.trim();
  if (!tenantId || !userId) {
    throw new AidtStagingAuthorizationError(
      "UNAUTHORIZED_SCOPE",
      "Both tenantId and userId are required for AIDT offline staging.",
    );
  }
  if (auth.syncAuthorized !== true) {
    throw new AidtStagingAuthorizationError(
      "SYNC_NOT_AUTHORIZED",
      "Explicit syncAuthorized === true is required before staging or flushing AIDT deltas.",
    );
  }
  if (auth.sessionToken !== undefined && auth.sessionToken !== null) {
    const trimmedToken = auth.sessionToken.trim();
    if (!trimmedToken || FORBIDDEN_TOKEN_PLACEHOLDERS.has(trimmedToken.toLowerCase())) {
      throw new AidtStagingAuthorizationError(
        "FORBIDDEN_SESSION_TOKEN",
        "Placeholder or empty session tokens are forbidden for AIDT cloud sync.",
      );
    }
  }
  return { tenantId, userId };
}

function isValidStagedDelta(value: unknown): value is StagedAidtDelta {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Record<string, unknown>;
  return (
    candidate.storageRole === AIDT_STAGING_STORAGE_ROLE &&
    candidate.storageAuthority === "offline-recovery-staging" &&
    typeof candidate.tenantId === "string" &&
    typeof candidate.userId === "string" &&
    typeof candidate.workshopId === "string" &&
    typeof candidate.idempotencyKey === "string" &&
    typeof candidate.stagedAt === "string" &&
    typeof candidate.expiresAt === "string" &&
    typeof candidate.consentGranted === "boolean" &&
    candidate.payload !== null &&
    typeof candidate.payload === "object"
  );
}

export class AidtOfflineStagingStore {
  /**
   * Non-destructive invariant: staging cleanup NEVER deletes pre-existing local user
   * workshop files on disk; it only manages transient unsynced buffer entries.
   */
  readonly preservePreExistingLocalWorkshops = true as const;
  readonly storageRole: AidtStagingStorageRole = AIDT_STAGING_STORAGE_ROLE;

  private readonly adapter: AidtStagingStorageAdapter;
  private readonly defaultTtlMs: number;
  private readonly maxEntriesPerAccount: number;
  private readonly now: () => number;

  constructor(options: AidtOfflineStagingStoreOptions = {}) {
    this.adapter = options.adapter ?? new InMemoryAidtStagingAdapter();
    this.defaultTtlMs =
      options.defaultTtlMs !== undefined && options.defaultTtlMs > 0
        ? options.defaultTtlMs
        : DEFAULT_STAGING_TTL_MS;
    this.maxEntriesPerAccount =
      options.maxEntriesPerAccount !== undefined && options.maxEntriesPerAccount > 0
        ? options.maxEntriesPerAccount
        : DEFAULT_MAX_STAGED_ENTRIES_PER_ACCOUNT;
    this.now = options.now ?? (() => Date.now());
  }

  enqueueDelta(auth: AidtSyncAuthorization, input: EnqueueStagedDeltaInput): StagedAidtDelta {
    const scope = validateSyncAuthorization(auth);
    if (input.consentGranted !== true) {
      throw new AidtStagingAuthorizationError(
        "CONSENT_REQUIRED",
        "Explicit user consent (consentGranted === true) is required for transient offline staging.",
      );
    }

    const workshopId = input.workshopId.trim();
    if (!workshopId) {
      throw new Error("workshopId is required to stage an AIDT delta.");
    }
    if (input.payload.workshopId !== workshopId) {
      throw new Error(
        `Payload workshopId '${input.payload.workshopId}' does not match staged workshopId '${workshopId}'.`,
      );
    }

    const key = buildStagingDeltaKey(scope.tenantId, scope.userId, workshopId);
    const existing = this.readVerifiedEntry(key, scope);
    if (!existing) {
      const currentCount = this.listPendingDeltas(auth, { includeExpired: false }).length;
      if (currentCount >= this.maxEntriesPerAccount) {
        throw new AidtStagingAuthorizationError(
          "STAGING_CAPACITY_EXCEEDED",
          `Offline staging buffer reached capacity (${this.maxEntriesPerAccount}) for account.`,
        );
      }
    }

    const nowMs = this.now();
    const ttlMs = input.ttlMs !== undefined && input.ttlMs > 0 ? input.ttlMs : this.defaultTtlMs;
    const idempotencyKey =
      input.idempotencyKey?.trim() ||
      buildDeterministicDeltaIdempotencyKey(
        scope.tenantId,
        scope.userId,
        workshopId,
        input.baseCloudRevision,
        input.payload.contentSha256,
      );

    const entry: StagedAidtDelta = {
      storageRole: AIDT_STAGING_STORAGE_ROLE,
      storageAuthority: "offline-recovery-staging",
      tenantId: scope.tenantId,
      userId: scope.userId,
      workshopId,
      idempotencyKey,
      baseCloudRevision: input.baseCloudRevision,
      payload: {
        ...input.payload,
        baseRevision: input.baseCloudRevision,
      },
      stagedAt: new Date(nowMs).toISOString(),
      expiresAt: new Date(nowMs + ttlMs).toISOString(),
      consentGranted: true,
      sourceDeviceId: input.sourceDeviceId ?? null,
      attemptCount: 0,
      lastErrorCode: null,
    };

    this.adapter.set(key, JSON.stringify(entry));
    return entry;
  }

  getDelta(
    auth: AidtSyncAuthorization,
    workshopId: string,
    options?: { readonly includeExpired?: boolean },
  ): StagedAidtDelta | null {
    const scope = validateSyncAuthorization(auth);
    const trimmedWorkshopId = workshopId.trim();
    if (!trimmedWorkshopId) return null;

    const key = buildStagingDeltaKey(scope.tenantId, scope.userId, trimmedWorkshopId);
    const entry = this.readVerifiedEntry(key, scope);
    if (!entry) return null;
    if (!options?.includeExpired && this.isExpired(entry)) {
      return null;
    }
    return entry;
  }

  listPendingDeltas(
    auth: AidtSyncAuthorization,
    options?: { readonly includeExpired?: boolean },
  ): readonly StagedAidtDelta[] {
    const scope = validateSyncAuthorization(auth);
    const prefix = buildStagingAccountPrefix(scope.tenantId, scope.userId);
    const includeExpired = options?.includeExpired ?? false;
    const results: StagedAidtDelta[] = [];

    for (const key of this.adapter.keys(prefix)) {
      if (!key.startsWith(prefix)) continue;
      const entry = this.readVerifiedEntry(key, scope);
      if (!entry) continue;
      if (!includeExpired && this.isExpired(entry)) continue;
      results.push(entry);
    }

    results.sort((a, b) => a.stagedAt.localeCompare(b.stagedAt));
    return results;
  }

  recordAttemptFailure(
    auth: AidtSyncAuthorization,
    workshopId: string,
    errorCode: string,
  ): StagedAidtDelta | null {
    const scope = validateSyncAuthorization(auth);
    const key = buildStagingDeltaKey(scope.tenantId, scope.userId, workshopId.trim());
    const entry = this.readVerifiedEntry(key, scope);
    if (!entry) return null;

    const updated: StagedAidtDelta = {
      ...entry,
      attemptCount: entry.attemptCount + 1,
      lastErrorCode: errorCode,
    };
    this.adapter.set(key, JSON.stringify(updated));
    return updated;
  }

  /**
   * Purges ONLY transient staging buffer entries whose `(workshopId, idempotencyKey)`
   * have been confirmed persisted to cloud. Never touches pre-existing local user files.
   */
  confirmSyncedAndPurge(
    auth: AidtSyncAuthorization,
    confirmations: readonly SyncConfirmation[],
  ): StagingPurgeResult {
    const scope = validateSyncAuthorization(auth);
    const purgedWorkshopIds: string[] = [];
    const skippedMismatchedWorkshopIds: string[] = [];

    for (const confirmation of confirmations) {
      const wsId = confirmation.workshopId.trim();
      if (!wsId) continue;
      const key = buildStagingDeltaKey(scope.tenantId, scope.userId, wsId);
      const entry = this.readVerifiedEntry(key, scope);
      if (!entry) continue;

      if (entry.idempotencyKey !== confirmation.idempotencyKey) {
        // A newer edit superseded this delta while it was in flight — do NOT drop it.
        skippedMismatchedWorkshopIds.push(wsId);
        continue;
      }

      if (this.adapter.delete(key)) {
        purgedWorkshopIds.push(wsId);
      }
    }

    return {
      storageRole: AIDT_STAGING_STORAGE_ROLE,
      purgedWorkshopIds,
      skippedMismatchedWorkshopIds,
      preservePreExistingLocalWorkshops: true,
      preExistingLocalWorkshopsDeleted: 0,
      localCleanupRequiresUserAuthorization: true,
    };
  }

  /**
   * Removes expired transient buffer entries for the authenticated account only.
   * Never touches other accounts or pre-existing local user workshops.
   */
  pruneExpired(auth: AidtSyncAuthorization): StagingPurgeResult {
    const scope = validateSyncAuthorization(auth);
    const prefix = buildStagingAccountPrefix(scope.tenantId, scope.userId);
    const purgedWorkshopIds: string[] = [];

    for (const key of this.adapter.keys(prefix)) {
      if (!key.startsWith(prefix)) continue;
      const entry = this.readVerifiedEntry(key, scope);
      if (!entry) continue;
      if (this.isExpired(entry) && this.adapter.delete(key)) {
        purgedWorkshopIds.push(entry.workshopId);
      }
    }

    return {
      storageRole: AIDT_STAGING_STORAGE_ROLE,
      purgedWorkshopIds,
      skippedMismatchedWorkshopIds: [],
      preservePreExistingLocalWorkshops: true,
      preExistingLocalWorkshopsDeleted: 0,
      localCleanupRequiresUserAuthorization: true,
    };
  }

  private isExpired(entry: StagedAidtDelta): boolean {
    const expiresAtMs = Date.parse(entry.expiresAt);
    if (Number.isNaN(expiresAtMs)) return true;
    return this.now() >= expiresAtMs;
  }

  private readVerifiedEntry(key: string, scope: AidtAccountScope): StagedAidtDelta | null {
    const raw = this.adapter.get(key);
    if (!raw) return null;
    try {
      const parsed: unknown = JSON.parse(raw);
      if (!isValidStagedDelta(parsed)) return null;
      // Defense-in-depth: verify payload scope matches requested account scope.
      if (parsed.tenantId !== scope.tenantId || parsed.userId !== scope.userId) {
        return null;
      }
      return parsed;
    } catch {
      return null;
    }
  }
}
