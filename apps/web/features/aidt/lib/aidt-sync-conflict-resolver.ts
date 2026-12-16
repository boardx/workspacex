/**
 * Cloud-authoritative AIDT Studio sync reconciler, bounded retry recovery, and
 * non-destructive conflict resolver.
 *
 * Guarantees:
 * 1. Cloud-authoritative hydration (`hydrateFromCloud`): cloud PostgreSQL records are the
 *    authoritative source of truth for registered users; deduplicates by `workshopId`
 *    keeping the highest revision and enforces strict `(tenantId, userId)` isolation.
 * 2. Disconnect + retry recovery (`flushStagedDeltas`): retries transient network / 5xx
 *    failures with bounded attempts; immediately FAILS CLOSED on HTTP 401/403 (stops
 *    retrying, preserves all staged deltas without data loss, emits `AUTH_REQUIRED`).
 * 3. Non-destructive conflict resolution (`reconcileConflict`): when
 *    `staged.baseCloudRevision < remote.revision`, NEVER silently overwrites cloud or
 *    drops local edits. Surfaces a structured `SyncConflictRecord` with explicit
 *    strategies (`'keep-cloud' | 'apply-local-as-new-revision' | 'fork-conflict-copy'`)
 *    and deterministic idempotency keys to prevent duplicate workshops on retry.
 */
import type {
  AidtStorageAuthorityMode,
  AidtStudioWorkshopSyncPayload,
  SyncedAidtWorkshopRecord,
} from "@repo/contracts/local-sync";
import {
  AidtOfflineStagingStore,
  AidtStagingAuthorizationError,
  type AidtSyncAuthorization,
  type StagedAidtDelta,
  type StagingPurgeResult,
  validateSyncAuthorization,
} from "./aidt-offline-staging";

export type SyncConflictResolutionStrategy =
  | "keep-cloud"
  | "apply-local-as-new-revision"
  | "fork-conflict-copy";

export const ALL_CONFLICT_RESOLUTION_STRATEGIES: readonly SyncConflictResolutionStrategy[] = [
  "keep-cloud",
  "apply-local-as-new-revision",
  "fork-conflict-copy",
] as const;

export interface SyncConflictRecord {
  readonly conflictId: string;
  readonly tenantId: string;
  readonly userId: string;
  readonly workshopId: string;
  readonly baseCloudRevision: number | null;
  readonly remoteCloudRevision: number;
  readonly cloudSnapshot: SyncedAidtWorkshopRecord;
  readonly localDelta: StagedAidtDelta;
  readonly detectedAt: string;
  readonly availableStrategies: readonly SyncConflictResolutionStrategy[];
}

export interface CloudPushDeltaRequest {
  readonly tenantId: string;
  readonly userId: string;
  readonly workshopId: string;
  readonly idempotencyKey: string;
  readonly baseCloudRevision: number | null;
  readonly payload: AidtStudioWorkshopSyncPayload;
  readonly isConflictCopy?: boolean;
  readonly conflictOfWorkshopId?: string | null;
  readonly sourceDeviceId?: string | null;
}

export type CloudPushDeltaResponse =
  | {
      readonly status: "accepted";
      readonly cloudRecord: SyncedAidtWorkshopRecord;
    }
  | {
      readonly status: "duplicate";
      readonly cloudRecord: SyncedAidtWorkshopRecord;
    }
  | {
      readonly status: "conflict";
      readonly remoteRecord: SyncedAidtWorkshopRecord;
    }
  | {
      readonly status: "auth_error";
      readonly httpStatus: 401 | 403;
      readonly message?: string;
    }
  | {
      readonly status: "transient_error";
      readonly httpStatus?: number;
      readonly isNetworkError?: boolean;
      readonly message: string;
    };

export type CloudListWorkshopsResponse =
  | {
      readonly status: "ok";
      readonly storageAuthority: AidtStorageAuthorityMode;
      readonly workshops: readonly SyncedAidtWorkshopRecord[];
      readonly syncedAt: string | null;
    }
  | {
      readonly status: "auth_error";
      readonly httpStatus: 401 | 403;
      readonly message?: string;
    }
  | {
      readonly status: "transient_error";
      readonly httpStatus?: number;
      readonly isNetworkError?: boolean;
      readonly message: string;
    };

export interface AidtCloudSyncTransport {
  listCloudWorkshops(auth: AidtSyncAuthorization): Promise<CloudListWorkshopsResponse>;
  pushWorkshopDelta(
    auth: AidtSyncAuthorization,
    request: CloudPushDeltaRequest,
  ): Promise<CloudPushDeltaResponse>;
}

export interface HydrateFromCloudResult {
  readonly status: "ok" | "auth_required" | "transient_error";
  readonly event?: "AUTH_REQUIRED";
  readonly authErrorStatus?: 401 | 403;
  readonly errorMessage?: string;
  readonly storageAuthority: AidtStorageAuthorityMode;
  readonly workshops: readonly SyncedAidtWorkshopRecord[];
  readonly conflicts: readonly SyncConflictRecord[];
  readonly deduplicatedCount: number;
  readonly syncedAt: string | null;
}

export interface DeferredDeltaFailure {
  readonly workshopId: string;
  readonly idempotencyKey: string;
  readonly attempts: number;
  readonly retryable: boolean;
  readonly errorMessage: string;
}

export interface FlushStagedDeltasResult {
  readonly status: "ok" | "partial" | "conflict" | "auth_required";
  readonly event?: "AUTH_REQUIRED";
  readonly authErrorStatus?: 401 | 403;
  readonly storageAuthority: AidtStorageAuthorityMode;
  readonly syncedRecords: readonly SyncedAidtWorkshopRecord[];
  readonly deduplicatedOpIds: readonly string[];
  readonly conflicts: readonly SyncConflictRecord[];
  readonly deferredFailures: readonly DeferredDeltaFailure[];
  readonly purgeResult: StagingPurgeResult;
  readonly totalAttempts: number;
}

export interface ReconcileConflictResult {
  readonly status: "resolved" | "auth_required" | "conflict" | "transient_error";
  readonly event?: "AUTH_REQUIRED";
  readonly authErrorStatus?: 401 | 403;
  readonly strategy: SyncConflictResolutionStrategy;
  readonly authoritativeRecord: SyncedAidtWorkshopRecord;
  readonly conflictCopyRecord: SyncedAidtWorkshopRecord | null;
  readonly nextConflict?: SyncConflictRecord;
  readonly idempotencyKey: string;
  readonly deduplicated: boolean;
  readonly bufferPurged: boolean;
  readonly preservePreExistingLocalWorkshops: true;
  readonly preExistingLocalWorkshopsDeleted: 0;
  readonly errorMessage?: string;
}

export interface AidtCloudSyncReconcilerOptions {
  readonly stagingStore: AidtOfflineStagingStore;
  readonly transport: AidtCloudSyncTransport;
  readonly maxRetryAttempts?: number;
  readonly retryDelayMs?: number;
  readonly sleep?: (ms: number) => Promise<void>;
  readonly now?: () => number;
  readonly onAuthRequired?: (detail: {
    readonly tenantId: string;
    readonly userId: string;
    readonly httpStatus?: 401 | 403;
    readonly reason: string;
  }) => void;
}

const DEFAULT_MAX_RETRY_ATTEMPTS = 3;
const DEFAULT_RETRY_DELAY_MS = 0;

function emptyPurgeResult(): StagingPurgeResult {
  return {
    storageRole: "transient-offline-buffer-only",
    purgedWorkshopIds: [],
    skippedMismatchedWorkshopIds: [],
    preservePreExistingLocalWorkshops: true,
    preExistingLocalWorkshopsDeleted: 0,
    localCleanupRequiresUserAuthorization: true,
  };
}

export function detectSyncConflict(
  staged: StagedAidtDelta,
  remote: SyncedAidtWorkshopRecord,
  nowIso?: string,
): SyncConflictRecord | null {
  if (staged.workshopId !== remote.workshopId) {
    return null;
  }
  if (staged.payload.contentSha256 === remote.contentSha256) {
    return null;
  }
  const hasDivergedRevision =
    (staged.baseCloudRevision !== null && staged.baseCloudRevision < remote.revision) ||
    (staged.baseCloudRevision === null && remote.revision >= 1);

  if (!hasDivergedRevision) {
    return null;
  }

  const baseTag = staged.baseCloudRevision === null ? "null" : String(staged.baseCloudRevision);
  return {
    conflictId: `conflict:${staged.tenantId}:${staged.userId}:${staged.workshopId}:b${baseTag}-r${remote.revision}:${staged.payload.contentSha256.slice(0, 12)}`,
    tenantId: staged.tenantId,
    userId: staged.userId,
    workshopId: staged.workshopId,
    baseCloudRevision: staged.baseCloudRevision,
    remoteCloudRevision: remote.revision,
    cloudSnapshot: remote,
    localDelta: staged,
    detectedAt: nowIso ?? new Date().toISOString(),
    availableStrategies: ALL_CONFLICT_RESOLUTION_STRATEGIES,
  };
}

export function buildConflictCopyWorkshopId(conflict: SyncConflictRecord): string {
  const shortHash = conflict.localDelta.payload.contentSha256.slice(0, 8);
  const raw = `${conflict.workshopId}--conflict-r${conflict.remoteCloudRevision}-${shortHash}`;
  return raw.slice(0, 128);
}

export class AidtCloudSyncReconciler {
  readonly preservePreExistingLocalWorkshops = true as const;

  private readonly stagingStore: AidtOfflineStagingStore;
  private readonly transport: AidtCloudSyncTransport;
  private readonly maxRetryAttempts: number;
  private readonly retryDelayMs: number;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly now: () => number;
  private readonly onAuthRequired?: AidtCloudSyncReconcilerOptions["onAuthRequired"];

  constructor(options: AidtCloudSyncReconcilerOptions) {
    this.stagingStore = options.stagingStore;
    this.transport = options.transport;
    this.maxRetryAttempts =
      options.maxRetryAttempts !== undefined && options.maxRetryAttempts >= 1
        ? options.maxRetryAttempts
        : DEFAULT_MAX_RETRY_ATTEMPTS;
    this.retryDelayMs =
      options.retryDelayMs !== undefined && options.retryDelayMs >= 0
        ? options.retryDelayMs
        : DEFAULT_RETRY_DELAY_MS;
    this.sleep =
      options.sleep ??
      ((ms: number) =>
        ms <= 0 ? Promise.resolve() : new Promise((resolve) => setTimeout(resolve, ms)));
    this.now = options.now ?? (() => Date.now());
    this.onAuthRequired = options.onAuthRequired;
  }

  /**
   * Cloud-authoritative hydration: pulls the registered user's authoritative cloud
   * workshops, enforces strict `(tenantId, userId)` isolation, deduplicates by
   * `workshopId` (highest revision wins), and detects any diverged staged deltas
   * without silently overwriting cloud or dropping local edits.
   */
  async hydrateFromCloud(auth: AidtSyncAuthorization): Promise<HydrateFromCloudResult> {
    const scope = this.tryValidateAuth(auth);
    if (!scope) {
      this.emitAuthRequired(auth, undefined, "sync_not_authorized_or_invalid_scope");
      return {
        status: "auth_required",
        event: "AUTH_REQUIRED",
        storageAuthority: "offline-recovery-staging",
        workshops: [],
        conflicts: [],
        deduplicatedCount: 0,
        syncedAt: null,
      };
    }

    const response = await this.transport.listCloudWorkshops(auth);
    if (response.status === "auth_error") {
      this.emitAuthRequired(
        auth,
        response.httpStatus,
        response.message ?? `HTTP ${response.httpStatus}`,
      );
      return {
        status: "auth_required",
        event: "AUTH_REQUIRED",
        authErrorStatus: response.httpStatus,
        errorMessage: response.message,
        storageAuthority: "offline-recovery-staging",
        workshops: [],
        conflicts: [],
        deduplicatedCount: 0,
        syncedAt: null,
      };
    }
    if (response.status === "transient_error") {
      return {
        status: "transient_error",
        errorMessage: response.message,
        storageAuthority: "offline-recovery-staging",
        workshops: [],
        conflicts: [],
        deduplicatedCount: 0,
        syncedAt: null,
      };
    }

    // Strict account & tenant isolation + deduplication by workshopId (highest revision wins).
    const byWorkshopId = new Map<string, SyncedAidtWorkshopRecord>();
    let deduplicatedCount = 0;
    for (const record of response.workshops) {
      if (record.orgId !== scope.tenantId || record.userId !== scope.userId) {
        continue;
      }
      const existing = byWorkshopId.get(record.workshopId);
      if (!existing) {
        byWorkshopId.set(record.workshopId, record);
      } else {
        deduplicatedCount += 1;
        if (record.revision > existing.revision) {
          byWorkshopId.set(record.workshopId, record);
        }
      }
    }

    const authoritativeWorkshops = Array.from(byWorkshopId.values());
    const stagedDeltas = this.stagingStore.listPendingDeltas(auth);
    const conflicts: SyncConflictRecord[] = [];
    const nowIso = new Date(this.now()).toISOString();

    for (const staged of stagedDeltas) {
      const remote = byWorkshopId.get(staged.workshopId);
      if (!remote) continue;
      const conflict = detectSyncConflict(staged, remote, nowIso);
      if (conflict) {
        conflicts.push(conflict);
      }
    }

    return {
      status: "ok",
      storageAuthority: "cloud-authoritative",
      workshops: authoritativeWorkshops,
      conflicts,
      deduplicatedCount,
      syncedAt: response.syncedAt,
    };
  }

  /**
   * Flushes staged offline deltas for the authenticated account only.
   * - Transient network / 5xx errors: retries up to `maxRetryAttempts`.
   * - HTTP 401 / 403: immediately fails closed, stops retrying, preserves staged deltas,
   *   and emits `AUTH_REQUIRED`.
   * - Revision conflicts: surfaces `SyncConflictRecord` without overwriting cloud or
   *   dropping staged deltas.
   * - Confirmed synced / idempotent duplicate acks: purges ONLY the confirmed transient
   *   buffer entry, preserving all pre-existing local user workshops.
   */
  async flushStagedDeltas(auth: AidtSyncAuthorization): Promise<FlushStagedDeltasResult> {
    const scope = this.tryValidateAuth(auth);
    if (!scope) {
      this.emitAuthRequired(auth, undefined, "sync_not_authorized_or_invalid_scope");
      return {
        status: "auth_required",
        event: "AUTH_REQUIRED",
        storageAuthority: "offline-recovery-staging",
        syncedRecords: [],
        deduplicatedOpIds: [],
        conflicts: [],
        deferredFailures: [],
        purgeResult: emptyPurgeResult(),
        totalAttempts: 0,
      };
    }

    const pending = this.stagingStore.listPendingDeltas(auth);
    if (pending.length === 0) {
      return {
        status: "ok",
        storageAuthority: "cloud-authoritative",
        syncedRecords: [],
        deduplicatedOpIds: [],
        conflicts: [],
        deferredFailures: [],
        purgeResult: emptyPurgeResult(),
        totalAttempts: 0,
      };
    }

    const syncedRecords: SyncedAidtWorkshopRecord[] = [];
    const deduplicatedOpIds: string[] = [];
    const conflicts: SyncConflictRecord[] = [];
    const deferredFailures: DeferredDeltaFailure[] = [];
    const confirmations: Array<{ workshopId: string; idempotencyKey: string }> = [];
    let totalAttempts = 0;

    for (const delta of pending) {
      let attempt = 0;
      let resolvedDelta = false;

      while (attempt < this.maxRetryAttempts && !resolvedDelta) {
        attempt += 1;
        totalAttempts += 1;

        const response = await this.safePush(auth, {
          tenantId: scope.tenantId,
          userId: scope.userId,
          workshopId: delta.workshopId,
          idempotencyKey: delta.idempotencyKey,
          baseCloudRevision: delta.baseCloudRevision,
          payload: delta.payload,
          sourceDeviceId: delta.sourceDeviceId,
        });

        if (response.status === "auth_error") {
          // Fail closed immediately on 401/403: stop retrying, keep staged deltas intact,
          // purge only deltas already confirmed before this auth error.
          this.stagingStore.recordAttemptFailure(
            auth,
            delta.workshopId,
            `HTTP_${response.httpStatus}`,
          );
          const purgeResult =
            confirmations.length > 0
              ? this.stagingStore.confirmSyncedAndPurge(auth, confirmations)
              : emptyPurgeResult();
          this.emitAuthRequired(
            auth,
            response.httpStatus,
            response.message ?? `HTTP ${response.httpStatus}`,
          );
          return {
            status: "auth_required",
            event: "AUTH_REQUIRED",
            authErrorStatus: response.httpStatus,
            storageAuthority: "offline-recovery-staging",
            syncedRecords,
            deduplicatedOpIds,
            conflicts,
            deferredFailures,
            purgeResult,
            totalAttempts,
          };
        }

        if (response.status === "accepted") {
          syncedRecords.push(response.cloudRecord);
          confirmations.push({
            workshopId: delta.workshopId,
            idempotencyKey: delta.idempotencyKey,
          });
          resolvedDelta = true;
          break;
        }

        if (response.status === "duplicate") {
          syncedRecords.push(response.cloudRecord);
          deduplicatedOpIds.push(delta.idempotencyKey);
          confirmations.push({
            workshopId: delta.workshopId,
            idempotencyKey: delta.idempotencyKey,
          });
          resolvedDelta = true;
          break;
        }

        if (response.status === "conflict") {
          const conflictRecord =
            detectSyncConflict(delta, response.remoteRecord, new Date(this.now()).toISOString()) ??
            {
              conflictId: `conflict:${scope.tenantId}:${scope.userId}:${delta.workshopId}:r${response.remoteRecord.revision}:${delta.payload.contentSha256.slice(0, 12)}`,
              tenantId: scope.tenantId,
              userId: scope.userId,
              workshopId: delta.workshopId,
              baseCloudRevision: delta.baseCloudRevision,
              remoteCloudRevision: response.remoteRecord.revision,
              cloudSnapshot: response.remoteRecord,
              localDelta: delta,
              detectedAt: new Date(this.now()).toISOString(),
              availableStrategies: ALL_CONFLICT_RESOLUTION_STRATEGIES,
            };
          conflicts.push(conflictRecord);
          resolvedDelta = true;
          break;
        }

        // Transient network / 5xx error
        this.stagingStore.recordAttemptFailure(
          auth,
          delta.workshopId,
          response.httpStatus ? `HTTP_${response.httpStatus}` : "NETWORK_ERROR",
        );
        if (attempt < this.maxRetryAttempts) {
          await this.sleep(this.retryDelayMs * attempt);
        } else {
          deferredFailures.push({
            workshopId: delta.workshopId,
            idempotencyKey: delta.idempotencyKey,
            attempts: attempt,
            retryable: true,
            errorMessage: response.message,
          });
        }
      }
    }

    const purgeResult =
      confirmations.length > 0
        ? this.stagingStore.confirmSyncedAndPurge(auth, confirmations)
        : emptyPurgeResult();

    const status: FlushStagedDeltasResult["status"] =
      conflicts.length > 0
        ? "conflict"
        : deferredFailures.length > 0
          ? "partial"
          : "ok";

    return {
      status,
      storageAuthority:
        deferredFailures.length === 0 && conflicts.length === 0
          ? "cloud-authoritative"
          : "offline-recovery-staging",
      syncedRecords,
      deduplicatedOpIds,
      conflicts,
      deferredFailures,
      purgeResult,
      totalAttempts,
    };
  }

  /**
   * Explicitly resolves a detected conflict using one of the three non-destructive
   * strategies, with deterministic idempotency keys so retries never duplicate workshops.
   */
  async reconcileConflict(
    auth: AidtSyncAuthorization,
    conflict: SyncConflictRecord,
    strategy: SyncConflictResolutionStrategy,
  ): Promise<ReconcileConflictResult> {
    const scope = this.tryValidateAuth(auth);
    if (!scope || scope.tenantId !== conflict.tenantId || scope.userId !== conflict.userId) {
      this.emitAuthRequired(auth, undefined, "conflict_scope_mismatch_or_unauthorized");
      return {
        status: "auth_required",
        event: "AUTH_REQUIRED",
        strategy,
        authoritativeRecord: conflict.cloudSnapshot,
        conflictCopyRecord: null,
        idempotencyKey: "",
        deduplicated: false,
        bufferPurged: false,
        preservePreExistingLocalWorkshops: true,
        preExistingLocalWorkshopsDeleted: 0,
      };
    }

    if (strategy === "keep-cloud") {
      const purge = this.stagingStore.confirmSyncedAndPurge(auth, [
        {
          workshopId: conflict.workshopId,
          idempotencyKey: conflict.localDelta.idempotencyKey,
        },
      ]);
      return {
        status: "resolved",
        strategy,
        authoritativeRecord: conflict.cloudSnapshot,
        conflictCopyRecord: null,
        idempotencyKey: `keep-cloud:${conflict.conflictId}`,
        deduplicated: false,
        bufferPurged: purge.purgedWorkshopIds.includes(conflict.workshopId),
        preservePreExistingLocalWorkshops: true,
        preExistingLocalWorkshopsDeleted: 0,
      };
    }

    if (strategy === "apply-local-as-new-revision") {
      const idempotencyKey = `resolve-rebase:${conflict.conflictId}:r${conflict.cloudSnapshot.revision}`;
      const rebasedPayload: AidtStudioWorkshopSyncPayload = {
        ...conflict.localDelta.payload,
        baseRevision: conflict.cloudSnapshot.revision,
      };

      const response = await this.safePush(auth, {
        tenantId: scope.tenantId,
        userId: scope.userId,
        workshopId: conflict.workshopId,
        idempotencyKey,
        baseCloudRevision: conflict.cloudSnapshot.revision,
        payload: rebasedPayload,
        sourceDeviceId: conflict.localDelta.sourceDeviceId,
      });

      if (response.status === "auth_error") {
        this.emitAuthRequired(
          auth,
          response.httpStatus,
          response.message ?? `HTTP ${response.httpStatus}`,
        );
        return {
          status: "auth_required",
          event: "AUTH_REQUIRED",
          authErrorStatus: response.httpStatus,
          strategy,
          authoritativeRecord: conflict.cloudSnapshot,
          conflictCopyRecord: null,
          idempotencyKey,
          deduplicated: false,
          bufferPurged: false,
          preservePreExistingLocalWorkshops: true,
          preExistingLocalWorkshopsDeleted: 0,
          errorMessage: response.message,
        };
      }

      if (response.status === "conflict") {
        const nextConflict =
          detectSyncConflict(
            conflict.localDelta,
            response.remoteRecord,
            new Date(this.now()).toISOString(),
          ) ?? {
            ...conflict,
            remoteCloudRevision: response.remoteRecord.revision,
            cloudSnapshot: response.remoteRecord,
          };
        return {
          status: "conflict",
          strategy,
          authoritativeRecord: response.remoteRecord,
          conflictCopyRecord: null,
          nextConflict,
          idempotencyKey,
          deduplicated: false,
          bufferPurged: false,
          preservePreExistingLocalWorkshops: true,
          preExistingLocalWorkshopsDeleted: 0,
        };
      }

      if (response.status === "transient_error") {
        return {
          status: "transient_error",
          strategy,
          authoritativeRecord: conflict.cloudSnapshot,
          conflictCopyRecord: null,
          idempotencyKey,
          deduplicated: false,
          bufferPurged: false,
          preservePreExistingLocalWorkshops: true,
          preExistingLocalWorkshopsDeleted: 0,
          errorMessage: response.message,
        };
      }

      const purge = this.stagingStore.confirmSyncedAndPurge(auth, [
        {
          workshopId: conflict.workshopId,
          idempotencyKey: conflict.localDelta.idempotencyKey,
        },
      ]);
      return {
        status: "resolved",
        strategy,
        authoritativeRecord: response.cloudRecord,
        conflictCopyRecord: null,
        idempotencyKey,
        deduplicated: response.status === "duplicate",
        bufferPurged: purge.purgedWorkshopIds.includes(conflict.workshopId),
        preservePreExistingLocalWorkshops: true,
        preExistingLocalWorkshopsDeleted: 0,
      };
    }

    // strategy === "fork-conflict-copy"
    const copyWorkshopId = buildConflictCopyWorkshopId(conflict);
    const idempotencyKey = `resolve-fork:${conflict.conflictId}:${copyWorkshopId}`;
    const forkPayload: AidtStudioWorkshopSyncPayload = {
      ...conflict.localDelta.payload,
      workshopId: copyWorkshopId,
      title: `${conflict.localDelta.payload.title} (Conflict Copy)`,
      baseRevision: null,
    };

    const response = await this.safePush(auth, {
      tenantId: scope.tenantId,
      userId: scope.userId,
      workshopId: copyWorkshopId,
      idempotencyKey,
      baseCloudRevision: null,
      payload: forkPayload,
      isConflictCopy: true,
      conflictOfWorkshopId: conflict.workshopId,
      sourceDeviceId: conflict.localDelta.sourceDeviceId,
    });

    if (response.status === "auth_error") {
      this.emitAuthRequired(
        auth,
        response.httpStatus,
        response.message ?? `HTTP ${response.httpStatus}`,
      );
      return {
        status: "auth_required",
        event: "AUTH_REQUIRED",
        authErrorStatus: response.httpStatus,
        strategy,
        authoritativeRecord: conflict.cloudSnapshot,
        conflictCopyRecord: null,
        idempotencyKey,
        deduplicated: false,
        bufferPurged: false,
        preservePreExistingLocalWorkshops: true,
        preExistingLocalWorkshopsDeleted: 0,
        errorMessage: response.message,
      };
    }

    if (response.status === "transient_error") {
      return {
        status: "transient_error",
        strategy,
        authoritativeRecord: conflict.cloudSnapshot,
        conflictCopyRecord: null,
        idempotencyKey,
        deduplicated: false,
        bufferPurged: false,
        preservePreExistingLocalWorkshops: true,
        preExistingLocalWorkshopsDeleted: 0,
        errorMessage: response.message,
      };
    }

    if (response.status === "conflict") {
      return {
        status: "conflict",
        strategy,
        authoritativeRecord: conflict.cloudSnapshot,
        conflictCopyRecord: response.remoteRecord,
        idempotencyKey,
        deduplicated: false,
        bufferPurged: false,
        preservePreExistingLocalWorkshops: true,
        preExistingLocalWorkshopsDeleted: 0,
      };
    }

    const purge = this.stagingStore.confirmSyncedAndPurge(auth, [
      {
        workshopId: conflict.workshopId,
        idempotencyKey: conflict.localDelta.idempotencyKey,
      },
    ]);

    return {
      status: "resolved",
      strategy,
      authoritativeRecord: conflict.cloudSnapshot,
      conflictCopyRecord: response.cloudRecord,
      idempotencyKey,
      deduplicated: response.status === "duplicate",
      bufferPurged: purge.purgedWorkshopIds.includes(conflict.workshopId),
      preservePreExistingLocalWorkshops: true,
      preExistingLocalWorkshopsDeleted: 0,
    };
  }

  private tryValidateAuth(
    auth: AidtSyncAuthorization | null | undefined,
  ): { tenantId: string; userId: string } | null {
    try {
      return validateSyncAuthorization(auth);
    } catch (error) {
      if (error instanceof AidtStagingAuthorizationError) {
        return null;
      }
      throw error;
    }
  }

  private async safePush(
    auth: AidtSyncAuthorization,
    request: CloudPushDeltaRequest,
  ): Promise<CloudPushDeltaResponse> {
    try {
      return await this.transport.pushWorkshopDelta(auth, request);
    } catch (error) {
      return {
        status: "transient_error",
        isNetworkError: true,
        message: error instanceof Error ? error.message : String(error),
      };
    }
  }

  private emitAuthRequired(
    auth: AidtSyncAuthorization | null | undefined,
    httpStatus: 401 | 403 | undefined,
    reason: string,
  ): void {
    this.onAuthRequired?.({
      tenantId: auth?.tenantId ?? "",
      userId: auth?.userId ?? "",
      httpStatus,
      reason,
    });
  }
}
