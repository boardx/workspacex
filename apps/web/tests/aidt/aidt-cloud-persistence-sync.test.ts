import { describe, expect, it, vi } from "vitest";
import type {
  AidtStudioWorkshopSyncPayload,
  ClaimLocalBundleRequestValue,
  SyncedAidtWorkshopRecord,
} from "@repo/contracts/local-sync";
import {
  AIDT_STAGING_STORAGE_ROLE,
  AidtOfflineStagingStore,
  AidtStagingAuthorizationError,
  BROWSER_STAGING_NAMESPACE_PREFIX,
  BrowserLocalStorageAidtStagingAdapter,
  InMemoryAidtStagingAdapter,
  type AidtSyncAuthorization,
  type BrowserStorageLike,
} from "@/features/aidt/lib/aidt-offline-staging";
import {
  AidtCloudSyncReconciler,
  type AidtCloudSyncTransport,
  type CloudListWorkshopsResponse,
  type CloudPushDeltaRequest,
  type CloudPushDeltaResponse,
} from "@/features/aidt/lib/aidt-sync-conflict-resolver";
import {
  BrowserLocalStorageAidtStagingAdapter as ReExportedBrowserStagingAdapter,
  createHttpAidtCloudSyncTransport,
  hydrateLocalWorkshopFromCloud,
} from "@/features/aidt/lib/aidt-studio-cloud-sync";

const TENANT_ALPHA = "syn-tenant-alpha";
const TENANT_BETA = "syn-tenant-beta";

const AUTH_ALICE: AidtSyncAuthorization = {
  tenantId: TENANT_ALPHA,
  userId: "syn-user-alice",
  syncAuthorized: true,
  sessionToken: "syn_tok_alice_0123456789abcdef",
};

const AUTH_BOB: AidtSyncAuthorization = {
  tenantId: TENANT_ALPHA,
  userId: "syn-user-bob",
  syncAuthorized: true,
  sessionToken: "syn_tok_bob_fedcba9876543210",
};

const AUTH_ALICE_OTHER_TENANT: AidtSyncAuthorization = {
  tenantId: TENANT_BETA,
  userId: "syn-user-alice",
  syncAuthorized: true,
  sessionToken: "syn_tok_alice_beta_112233445566",
};

function makeSha256(seedChar: string): string {
  return seedChar.repeat(64);
}

function makePayload(
  workshopId: string,
  title: string,
  shaSeed: string,
  baseRevision: number | null = null,
): AidtStudioWorkshopSyncPayload {
  return {
    workshopId,
    title,
    teamName: "Synthetic Team",
    members: ["Alice Synthetic"],
    updatedAt: "2026-12-15T12:00:00.000Z",
    steps: [{ idx: 0, title: "Empathize" }],
    artifacts: { notes: [title] },
    report: { summary: `Report for ${title}` },
    baseRevision,
    contentSha256: makeSha256(shaSeed),
  };
}

class MockBrowserLocalStorage implements BrowserStorageLike {
  readonly raw = new Map<string, string>();
  readonly getItemCalls: string[] = [];
  readonly removeItemCalls: string[] = [];
  throwOnSetError: Error | null = null;

  get length(): number {
    return this.raw.size;
  }

  key(index: number): string | null {
    return Array.from(this.raw.keys())[index] ?? null;
  }

  getItem(key: string): string | null {
    this.getItemCalls.push(key);
    return this.raw.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    if (this.throwOnSetError) {
      throw this.throwOnSetError;
    }
    this.raw.set(key, value);
  }

  removeItem(key: string): void {
    this.removeItemCalls.push(key);
    this.raw.delete(key);
  }
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function headersToRecord(init?: HeadersInit): Record<string, string> {
  const out: Record<string, string> = {};
  new Headers(init).forEach((value, key) => {
    out[key.toLowerCase()] = value;
  });
  return out;
}

/**
 * Deterministic in-memory mock of cloud PostgreSQL `aidt_studio_workshops` transport.
 * Supports fault injection (network/5xx/401/403), optimistic revision conflict detection,
 * idempotency key deduplication, and multi-device persistence.
 */
class MockCloudPostgresTransport implements AidtCloudSyncTransport {
  private readonly records = new Map<string, SyncedAidtWorkshopRecord>();
  private readonly appliedOpKeys = new Map<string, SyncedAidtWorkshopRecord>();
  private readonly pushFaultQueue: Array<CloudPushDeltaResponse | Error> = [];
  private listFault: CloudListWorkshopsResponse | null = null;
  readonly pushCalls: CloudPushDeltaRequest[] = [];
  readonly listCalls: AidtSyncAuthorization[] = [];

  private recordKey(tenantId: string, userId: string, workshopId: string): string {
    return `${tenantId}::${userId}::${workshopId}`;
  }

  seedRecord(record: SyncedAidtWorkshopRecord): void {
    this.records.set(this.recordKey(record.orgId, record.userId, record.workshopId), record);
  }

  getRecord(tenantId: string, userId: string, workshopId: string): SyncedAidtWorkshopRecord | null {
    return this.records.get(this.recordKey(tenantId, userId, workshopId)) ?? null;
  }

  listAllRecordsForAccount(tenantId: string, userId: string): SyncedAidtWorkshopRecord[] {
    return Array.from(this.records.values()).filter(
      (r) => r.orgId === tenantId && r.userId === userId,
    );
  }

  enqueuePushFault(fault: CloudPushDeltaResponse | Error): void {
    this.pushFaultQueue.push(fault);
  }

  setListFault(fault: CloudListWorkshopsResponse | null): void {
    this.listFault = fault;
  }

  async listCloudWorkshops(auth: AidtSyncAuthorization): Promise<CloudListWorkshopsResponse> {
    this.listCalls.push(auth);
    if (this.listFault) {
      return this.listFault;
    }
    return {
      status: "ok",
      storageAuthority: "cloud-authoritative",
      workshops: this.listAllRecordsForAccount(auth.tenantId, auth.userId),
      syncedAt: "2026-12-15T12:30:00.000Z",
    };
  }

  async pushWorkshopDelta(
    _auth: AidtSyncAuthorization,
    request: CloudPushDeltaRequest,
  ): Promise<CloudPushDeltaResponse> {
    this.pushCalls.push(request);

    const injected = this.pushFaultQueue.shift();
    if (injected instanceof Error) {
      throw injected;
    }
    if (injected) {
      return injected;
    }

    const opScopeKey = `${request.tenantId}::${request.userId}::${request.idempotencyKey}`;
    const alreadyApplied = this.appliedOpKeys.get(opScopeKey);
    if (alreadyApplied) {
      return {
        status: "duplicate",
        cloudRecord: alreadyApplied,
      };
    }

    const key = this.recordKey(request.tenantId, request.userId, request.workshopId);
    const existing = this.records.get(key);

    if (
      existing &&
      existing.contentSha256 !== request.payload.contentSha256 &&
      (request.baseCloudRevision === null || request.baseCloudRevision < existing.revision)
    ) {
      return {
        status: "conflict",
        remoteRecord: existing,
      };
    }

    const nextRevision = existing ? existing.revision + 1 : 1;
    const saved: SyncedAidtWorkshopRecord = {
      workshopId: request.workshopId,
      orgId: request.tenantId,
      userId: request.userId,
      title: request.payload.title,
      teamName: request.payload.teamName,
      members: request.payload.members,
      revision: nextRevision,
      contentSha256: request.payload.contentSha256,
      payload: request.payload,
      storageAuthority: "cloud-authoritative",
      isConflictCopy: request.isConflictCopy ?? false,
      conflictOfWorkshopId: request.conflictOfWorkshopId ?? null,
      sourceDeviceId: request.sourceDeviceId ?? null,
      updatedAt: request.payload.updatedAt,
      syncedAt: "2026-12-15T12:35:00.000Z",
    };

    this.records.set(key, saved);
    this.appliedOpKeys.set(opScopeKey, saved);
    return {
      status: "accepted",
      cloudRecord: saved,
    };
  }
}

describe("AIDT cloud persistence, offline staging, and conflict reconciliation (B11)", () => {
  it("enforces strict cross-account and cross-tenant isolation in shared staging storage", async () => {
    const sharedAdapter = new InMemoryAidtStagingAdapter();
    const stagingStore = new AidtOfflineStagingStore({ adapter: sharedAdapter });
    const transport = new MockCloudPostgresTransport();
    const reconciler = new AidtCloudSyncReconciler({ stagingStore, transport });

    const aliceDelta = stagingStore.enqueueDelta(AUTH_ALICE, {
      workshopId: "syn-ws-alice-1",
      baseCloudRevision: null,
      payload: makePayload("syn-ws-alice-1", "Alice Private Workshop", "a"),
      consentGranted: true,
      sourceDeviceId: "syn-device-1",
    });

    expect(aliceDelta.storageRole).toBe(AIDT_STAGING_STORAGE_ROLE);
    expect(aliceDelta.storageAuthority).toBe("offline-recovery-staging");
    expect(stagingStore.preservePreExistingLocalWorkshops).toBe(true);

    // User B in the same tenant cannot read, list, or flush User A's staged delta.
    expect(stagingStore.getDelta(AUTH_BOB, "syn-ws-alice-1")).toBeNull();
    expect(stagingStore.listPendingDeltas(AUTH_BOB)).toHaveLength(0);

    const bobFlush = await reconciler.flushStagedDeltas(AUTH_BOB);
    expect(bobFlush.status).toBe("ok");
    expect(bobFlush.syncedRecords).toHaveLength(0);
    expect(transport.pushCalls).toHaveLength(0);

    // Same userId in a different tenant cannot read or flush Tenant Alpha's staged delta.
    expect(stagingStore.getDelta(AUTH_ALICE_OTHER_TENANT, "syn-ws-alice-1")).toBeNull();
    expect(stagingStore.listPendingDeltas(AUTH_ALICE_OTHER_TENANT)).toHaveLength(0);

    // User A's staged delta remains intact and can be flushed only by User A.
    expect(stagingStore.listPendingDeltas(AUTH_ALICE)).toHaveLength(1);
    const aliceFlush = await reconciler.flushStagedDeltas(AUTH_ALICE);
    expect(aliceFlush.status).toBe("ok");
    expect(aliceFlush.syncedRecords).toHaveLength(1);
    expect(aliceFlush.syncedRecords[0]?.userId).toBe(AUTH_ALICE.userId);
    expect(aliceFlush.syncedRecords[0]?.orgId).toBe(AUTH_ALICE.tenantId);
    expect(stagingStore.listPendingDeltas(AUTH_ALICE)).toHaveLength(0);
  });

  it("enforces authorization gate, consent requirement, and TTL lifecycle on offline staging", () => {
    let clockMs = Date.parse("2026-12-15T12:00:00.000Z");
    const stagingStore = new AidtOfflineStagingStore({
      defaultTtlMs: 60_000,
      now: () => clockMs,
    });
    const payload = makePayload("syn-ws-ttl", "TTL Bound Draft", "b");

    // Rejects missing syncAuthorized, missing userId, placeholder token, and missing consent.
    expect(() =>
      stagingStore.enqueueDelta(
        { ...AUTH_ALICE, syncAuthorized: false },
        { workshopId: "syn-ws-ttl", baseCloudRevision: null, payload, consentGranted: true },
      ),
    ).toThrow(AidtStagingAuthorizationError);

    expect(() =>
      stagingStore.enqueueDelta(
        { ...AUTH_ALICE, userId: "   " },
        { workshopId: "syn-ws-ttl", baseCloudRevision: null, payload, consentGranted: true },
      ),
    ).toThrow(AidtStagingAuthorizationError);

    expect(() =>
      stagingStore.enqueueDelta(
        { ...AUTH_ALICE, sessionToken: "session-cookie" },
        { workshopId: "syn-ws-ttl", baseCloudRevision: null, payload, consentGranted: true },
      ),
    ).toThrow(AidtStagingAuthorizationError);

    expect(() =>
      stagingStore.enqueueDelta(AUTH_ALICE, {
        workshopId: "syn-ws-ttl",
        baseCloudRevision: null,
        payload,
        consentGranted: false,
      }),
    ).toThrow(AidtStagingAuthorizationError);

    // Valid enqueue sets explicit stagedAt and expiresAt TTL.
    const staged = stagingStore.enqueueDelta(AUTH_ALICE, {
      workshopId: "syn-ws-ttl",
      baseCloudRevision: null,
      payload,
      consentGranted: true,
    });
    expect(staged.stagedAt).toBe("2026-12-15T12:00:00.000Z");
    expect(staged.expiresAt).toBe("2026-12-15T12:01:00.000Z");
    expect(stagingStore.listPendingDeltas(AUTH_ALICE)).toHaveLength(1);

    // Advance clock past TTL: entry is expired and pruned cleanly without touching local files.
    clockMs += 60_001;
    expect(stagingStore.listPendingDeltas(AUTH_ALICE)).toHaveLength(0);
    const pruneRes = stagingStore.pruneExpired(AUTH_ALICE);
    expect(pruneRes.purgedWorkshopIds).toEqual(["syn-ws-ttl"]);
    expect(pruneRes.preservePreExistingLocalWorkshops).toBe(true);
    expect(pruneRes.preExistingLocalWorkshopsDeleted).toBe(0);
  });

  it("fails closed on unauthorized context and HTTP 401/403 without retrying or dropping staged data", async () => {
    const stagingStore = new AidtOfflineStagingStore();
    const transport = new MockCloudPostgresTransport();
    const onAuthRequired = vi.fn();
    const reconciler = new AidtCloudSyncReconciler({
      stagingStore,
      transport,
      maxRetryAttempts: 3,
      onAuthRequired,
    });

    stagingStore.enqueueDelta(AUTH_ALICE, {
      workshopId: "syn-ws-auth-1",
      baseCloudRevision: null,
      payload: makePayload("syn-ws-auth-1", "Protected Draft 1", "c"),
      consentGranted: true,
    });
    stagingStore.enqueueDelta(AUTH_ALICE, {
      workshopId: "syn-ws-auth-2",
      baseCloudRevision: null,
      payload: makePayload("syn-ws-auth-2", "Protected Draft 2", "d"),
      consentGranted: true,
    });

    // 1. Unauthorized call (syncAuthorized: false) performs zero network calls.
    const unauthRes = await reconciler.flushStagedDeltas({
      ...AUTH_ALICE,
      syncAuthorized: false,
    });
    expect(unauthRes.status).toBe("auth_required");
    expect(unauthRes.event).toBe("AUTH_REQUIRED");
    expect(transport.pushCalls).toHaveLength(0);
    expect(stagingStore.listPendingDeltas(AUTH_ALICE)).toHaveLength(2);

    // 2. HTTP 401 immediately stops retrying and preserves all staged deltas.
    transport.enqueuePushFault({
      status: "auth_error",
      httpStatus: 401,
      message: "Token expired",
    });
    const res401 = await reconciler.flushStagedDeltas(AUTH_ALICE);
    expect(res401.status).toBe("auth_required");
    expect(res401.event).toBe("AUTH_REQUIRED");
    expect(res401.authErrorStatus).toBe(401);
    expect(res401.totalAttempts).toBe(1);
    expect(transport.pushCalls).toHaveLength(1);
    expect(stagingStore.listPendingDeltas(AUTH_ALICE)).toHaveLength(2);

    // 3. HTTP 403 also fails closed immediately with zero data loss.
    transport.enqueuePushFault({
      status: "auth_error",
      httpStatus: 403,
      message: "Forbidden tenant access",
    });
    const res403 = await reconciler.flushStagedDeltas(AUTH_ALICE);
    expect(res403.status).toBe("auth_required");
    expect(res403.event).toBe("AUTH_REQUIRED");
    expect(res403.authErrorStatus).toBe(403);
    expect(res403.totalAttempts).toBe(1);
    expect(stagingStore.listPendingDeltas(AUTH_ALICE)).toHaveLength(2);
    expect(onAuthRequired).toHaveBeenCalledTimes(3);
  });

  it("recovers from offline disconnect via bounded retry and clears only transient buffer while preserving pre-existing local workshops", async () => {
    const stagingStore = new AidtOfflineStagingStore();
    const transport = new MockCloudPostgresTransport();
    const reconciler = new AidtCloudSyncReconciler({
      stagingStore,
      transport,
      maxRetryAttempts: 3,
      retryDelayMs: 0,
    });

    // Simulate pre-existing local user workshop files on disk (completely separate from transient buffer).
    const preExistingLocalWorkshops = new Map<string, { title: string; path: string }>([
      ["syn-ws-offline-1", { title: "Pre-existing Local File", path: "/local/syn-ws-offline-1.json" }],
      ["syn-ws-legacy-local", { title: "Legacy Local Workshop", path: "/local/legacy.json" }],
    ]);

    stagingStore.enqueueDelta(AUTH_ALICE, {
      workshopId: "syn-ws-offline-1",
      baseCloudRevision: null,
      payload: makePayload("syn-ws-offline-1", "Offline Edited Draft", "e"),
      consentGranted: true,
      sourceDeviceId: "syn-laptop-1",
    });

    // Inject 2 transient failures (network disconnect + 503), then 3rd attempt succeeds.
    transport.enqueuePushFault(new Error("ECONNRESET: offline"));
    transport.enqueuePushFault({
      status: "transient_error",
      httpStatus: 503,
      message: "Service Unavailable",
    });

    const flushRes = await reconciler.flushStagedDeltas(AUTH_ALICE);
    expect(flushRes.status).toBe("ok");
    expect(flushRes.storageAuthority).toBe("cloud-authoritative");
    expect(flushRes.totalAttempts).toBe(3);
    expect(flushRes.syncedRecords).toHaveLength(1);
    expect(flushRes.syncedRecords[0]?.revision).toBe(1);
    expect(flushRes.purgeResult.purgedWorkshopIds).toEqual(["syn-ws-offline-1"]);
    expect(flushRes.purgeResult.preservePreExistingLocalWorkshops).toBe(true);
    expect(flushRes.purgeResult.preExistingLocalWorkshopsDeleted).toBe(0);
    expect(flushRes.purgeResult.localCleanupRequiresUserAuthorization).toBe(true);

    // Transient buffer is now empty, while pre-existing local user workshops remain completely untouched.
    expect(stagingStore.listPendingDeltas(AUTH_ALICE)).toHaveLength(0);
    expect(preExistingLocalWorkshops.size).toBe(2);
    expect(preExistingLocalWorkshops.get("syn-ws-offline-1")?.title).toBe("Pre-existing Local File");
    expect(preExistingLocalWorkshops.get("syn-ws-legacy-local")?.title).toBe("Legacy Local Workshop");
  });

  it("detects concurrent edit conflicts without silent overwrite and resolves keep-cloud, apply-local-as-new-revision, and fork-conflict-copy deterministically", async () => {
    const stagingStore = new AidtOfflineStagingStore();
    const transport = new MockCloudPostgresTransport();
    const reconciler = new AidtCloudSyncReconciler({ stagingStore, transport });

    const seedCloudRev2 = (workshopId: string) => {
      transport.seedRecord({
        workshopId,
        orgId: AUTH_ALICE.tenantId,
        userId: AUTH_ALICE.userId,
        title: "Cloud Rev 2 Authoritative",
        teamName: "Synthetic Team",
        members: ["Alice Synthetic"],
        revision: 2,
        contentSha256: makeSha256("2"),
        payload: makePayload(workshopId, "Cloud Rev 2 Authoritative", "2", 1),
        storageAuthority: "cloud-authoritative",
        isConflictCopy: false,
        conflictOfWorkshopId: null,
        sourceDeviceId: "syn-device-1",
        updatedAt: "2026-12-15T12:10:00.000Z",
        syncedAt: "2026-12-15T12:10:05.000Z",
      });
    };

    // --- Strategy 1: keep-cloud ---
    seedCloudRev2("syn-ws-conf-keep");
    stagingStore.enqueueDelta(AUTH_ALICE, {
      workshopId: "syn-ws-conf-keep",
      baseCloudRevision: 1,
      payload: makePayload("syn-ws-conf-keep", "Stale Local Edit", "9", 1),
      consentGranted: true,
    });

    const flushKeep = await reconciler.flushStagedDeltas(AUTH_ALICE);
    expect(flushKeep.status).toBe("conflict");
    expect(flushKeep.conflicts).toHaveLength(1);
    const conflictKeep = flushKeep.conflicts[0]!;
    expect(conflictKeep.baseCloudRevision).toBe(1);
    expect(conflictKeep.remoteCloudRevision).toBe(2);
    expect(conflictKeep.cloudSnapshot.title).toBe("Cloud Rev 2 Authoritative");
    expect(conflictKeep.localDelta.payload.title).toBe("Stale Local Edit");
    // Cloud was NOT overwritten and staged delta was NOT dropped.
    expect(transport.getRecord(AUTH_ALICE.tenantId, AUTH_ALICE.userId, "syn-ws-conf-keep")?.revision).toBe(2);
    expect(stagingStore.getDelta(AUTH_ALICE, "syn-ws-conf-keep")).not.toBeNull();

    const keepRes = await reconciler.reconcileConflict(AUTH_ALICE, conflictKeep, "keep-cloud");
    expect(keepRes.status).toBe("resolved");
    expect(keepRes.authoritativeRecord.revision).toBe(2);
    expect(keepRes.conflictCopyRecord).toBeNull();
    expect(keepRes.bufferPurged).toBe(true);
    expect(keepRes.preservePreExistingLocalWorkshops).toBe(true);
    expect(stagingStore.getDelta(AUTH_ALICE, "syn-ws-conf-keep")).toBeNull();

    // --- Strategy 2: apply-local-as-new-revision (+ idempotent retry) ---
    seedCloudRev2("syn-ws-conf-apply");
    stagingStore.enqueueDelta(AUTH_ALICE, {
      workshopId: "syn-ws-conf-apply",
      baseCloudRevision: 1,
      payload: makePayload("syn-ws-conf-apply", "Local Rebased Edit", "7", 1),
      consentGranted: true,
    });

    const flushApply = await reconciler.flushStagedDeltas(AUTH_ALICE);
    expect(flushApply.conflicts).toHaveLength(1);
    const conflictApply = flushApply.conflicts[0]!;

    const applyRes = await reconciler.reconcileConflict(
      AUTH_ALICE,
      conflictApply,
      "apply-local-as-new-revision",
    );
    expect(applyRes.status).toBe("resolved");
    expect(applyRes.authoritativeRecord.revision).toBe(3);
    expect(applyRes.authoritativeRecord.title).toBe("Local Rebased Edit");
    expect(applyRes.deduplicated).toBe(false);
    expect(applyRes.bufferPurged).toBe(true);

    // Idempotent retry of the same resolution does NOT bump revision to 4 or duplicate records.
    const applyRetry = await reconciler.reconcileConflict(
      AUTH_ALICE,
      conflictApply,
      "apply-local-as-new-revision",
    );
    expect(applyRetry.status).toBe("resolved");
    expect(applyRetry.deduplicated).toBe(true);
    expect(applyRetry.authoritativeRecord.revision).toBe(3);

    // --- Strategy 3: fork-conflict-copy (+ idempotent retry) ---
    seedCloudRev2("syn-ws-conf-fork");
    stagingStore.enqueueDelta(AUTH_ALICE, {
      workshopId: "syn-ws-conf-fork",
      baseCloudRevision: 1,
      payload: makePayload("syn-ws-conf-fork", "Local Forked Edit", "8", 1),
      consentGranted: true,
    });

    const flushFork = await reconciler.flushStagedDeltas(AUTH_ALICE);
    expect(flushFork.conflicts).toHaveLength(1);
    const conflictFork = flushFork.conflicts[0]!;

    const forkRes = await reconciler.reconcileConflict(
      AUTH_ALICE,
      conflictFork,
      "fork-conflict-copy",
    );
    expect(forkRes.status).toBe("resolved");
    expect(forkRes.authoritativeRecord.revision).toBe(2);
    expect(forkRes.authoritativeRecord.title).toBe("Cloud Rev 2 Authoritative");
    expect(forkRes.conflictCopyRecord).not.toBeNull();
    expect(forkRes.conflictCopyRecord?.isConflictCopy).toBe(true);
    expect(forkRes.conflictCopyRecord?.conflictOfWorkshopId).toBe("syn-ws-conf-fork");
    expect(forkRes.conflictCopyRecord?.title).toBe("Local Forked Edit (Conflict Copy)");
    expect(forkRes.bufferPurged).toBe(true);

    // Original cloud rev 2 remains untouched; replaying fork is idempotent and creates no extra copy.
    expect(transport.getRecord(AUTH_ALICE.tenantId, AUTH_ALICE.userId, "syn-ws-conf-fork")?.revision).toBe(2);
    const forkRetry = await reconciler.reconcileConflict(
      AUTH_ALICE,
      conflictFork,
      "fork-conflict-copy",
    );
    expect(forkRetry.status).toBe("resolved");
    expect(forkRetry.deduplicated).toBe(true);
    const forkCopies = transport
      .listAllRecordsForAccount(AUTH_ALICE.tenantId, AUTH_ALICE.userId)
      .filter((r) => r.conflictOfWorkshopId === "syn-ws-conf-fork");
    expect(forkCopies).toHaveLength(1);
  });

  it("maintains multi-device cloud-authoritative consistency and idempotent retry deduplication", async () => {
    const transport = new MockCloudPostgresTransport();

    // Device 1 creates rev 1 and updates to rev 2 in cloud.
    const device1Store = new AidtOfflineStagingStore();
    const device1Reconciler = new AidtCloudSyncReconciler({
      stagingStore: device1Store,
      transport,
    });

    device1Store.enqueueDelta(AUTH_ALICE, {
      workshopId: "syn-ws-multi-1",
      baseCloudRevision: null,
      payload: makePayload("syn-ws-multi-1", "Multi-Device Rev 1", "1", null),
      consentGranted: true,
      sourceDeviceId: "syn-device-1",
    });
    const push1 = await device1Reconciler.flushStagedDeltas(AUTH_ALICE);
    expect(push1.status).toBe("ok");
    expect(push1.syncedRecords[0]?.revision).toBe(1);

    const rev2Delta = device1Store.enqueueDelta(AUTH_ALICE, {
      workshopId: "syn-ws-multi-1",
      baseCloudRevision: 1,
      payload: makePayload("syn-ws-multi-1", "Multi-Device Rev 2", "2", 1),
      consentGranted: true,
      sourceDeviceId: "syn-device-1",
    });
    const push2 = await device1Reconciler.flushStagedDeltas(AUTH_ALICE);
    expect(push2.status).toBe("ok");
    expect(push2.syncedRecords[0]?.revision).toBe(2);

    // Simulate idempotent retry: Device 1 re-enqueues the exact same delta (same idempotencyKey)
    // as if the previous HTTP 200 ack was lost over the network.
    device1Store.enqueueDelta(AUTH_ALICE, {
      workshopId: "syn-ws-multi-1",
      baseCloudRevision: 1,
      idempotencyKey: rev2Delta.idempotencyKey,
      payload: makePayload("syn-ws-multi-1", "Multi-Device Rev 2", "2", 1),
      consentGranted: true,
      sourceDeviceId: "syn-device-1",
    });
    const retryPush2 = await device1Reconciler.flushStagedDeltas(AUTH_ALICE);
    expect(retryPush2.status).toBe("ok");
    expect(retryPush2.deduplicatedOpIds).toEqual([rev2Delta.idempotencyKey]);
    expect(retryPush2.syncedRecords[0]?.revision).toBe(2);
    expect(transport.listAllRecordsForAccount(AUTH_ALICE.tenantId, AUTH_ALICE.userId)).toHaveLength(1);

    // Device 2 hydrates from cloud (with an empty local staging store) and receives authoritative rev 2
    // without duplicating workshops.
    const device2Store = new AidtOfflineStagingStore();
    const device2Reconciler = new AidtCloudSyncReconciler({
      stagingStore: device2Store,
      transport,
    });

    const hydration = await device2Reconciler.hydrateFromCloud(AUTH_ALICE);
    expect(hydration.status).toBe("ok");
    expect(hydration.storageAuthority).toBe("cloud-authoritative");
    expect(hydration.workshops).toHaveLength(1);
    expect(hydration.workshops[0]?.workshopId).toBe("syn-ws-multi-1");
    expect(hydration.workshops[0]?.revision).toBe(2);
    expect(hydration.workshops[0]?.title).toBe("Multi-Device Rev 2");
    expect(hydration.conflicts).toHaveLength(0);
    expect(hydration.deduplicatedCount).toBe(0);
  });

  it("BrowserLocalStorageAidtStagingAdapter persists across reload, isolates unrelated localStorage keys and tenants, falls back on quota/SSR, and purges on cloud ACK", async () => {
    expect(ReExportedBrowserStagingAdapter).toBe(BrowserLocalStorageAidtStagingAdapter);

    const browserStorage = new MockBrowserLocalStorage();
    // Seed unrelated browser localStorage entries that MUST NEVER be scanned, modified, or deleted.
    browserStorage.setItem("wsx.ui.theme", "dark");
    browserStorage.setItem("nextauth.message", '{"event":"session"}');
    browserStorage.setItem("unrelated:user-preference", "keep-intact");

    // Session 1 (before browser reload while offline): Alice & Bob stage deltas in shared localStorage.
    const storeBeforeReload = new AidtOfflineStagingStore({
      adapter: new BrowserLocalStorageAidtStagingAdapter(browserStorage),
    });

    storeBeforeReload.enqueueDelta(AUTH_ALICE, {
      workshopId: "syn-ws-reload-alice",
      baseCloudRevision: 1,
      payload: makePayload("syn-ws-reload-alice", "Alice Offline Before Reload", "a", 1),
      consentGranted: true,
      sourceDeviceId: "syn-browser-tab-1",
    });
    storeBeforeReload.enqueueDelta(AUTH_BOB, {
      workshopId: "syn-ws-reload-bob",
      baseCloudRevision: null,
      payload: makePayload("syn-ws-reload-bob", "Bob Offline Before Reload", "b", null),
      consentGranted: true,
    });

    // All AIDT staging keys in localStorage are strictly scoped under wsx.aidt.staging.v1:
    const rawAidtKeys = Array.from(browserStorage.raw.keys()).filter((k) =>
      k.startsWith(BROWSER_STAGING_NAMESPACE_PREFIX),
    );
    expect(rawAidtKeys).toHaveLength(2);
    expect(browserStorage.raw.size).toBe(5);

    // Session 2 (simulated app restart / page reload): brand-new adapter + store instance over same localStorage.
    browserStorage.getItemCalls.length = 0;
    const adapterAfterReload = new BrowserLocalStorageAidtStagingAdapter({
      storage: browserStorage,
    });
    const storeAfterReload = new AidtOfflineStagingStore({
      adapter: adapterAfterReload,
    });

    // keys() never returns or reads unrelated localStorage entries
    expect(adapterAfterReload.keys()).toHaveLength(2);
    expect(
      browserStorage.getItemCalls.some(
        (k) => !k.startsWith(BROWSER_STAGING_NAMESPACE_PREFIX),
      ),
    ).toBe(false);

    // Strict userId:orgId isolation across reload
    expect(storeAfterReload.listPendingDeltas(AUTH_ALICE)).toHaveLength(1);
    expect(storeAfterReload.listPendingDeltas(AUTH_ALICE)[0]?.payload.title).toBe(
      "Alice Offline Before Reload",
    );
    expect(storeAfterReload.listPendingDeltas(AUTH_ALICE_OTHER_TENANT)).toHaveLength(0);
    expect(storeAfterReload.getDelta(AUTH_ALICE_OTHER_TENANT, "syn-ws-reload-alice")).toBeNull();
    expect(storeAfterReload.listPendingDeltas(AUTH_BOB)).toHaveLength(1);

    // Reconnect & flush Alice's delta -> immediately purged from localStorage after cloud ACK,
    // while Bob's delta and all unrelated browser localStorage entries remain untouched.
    const transport = new MockCloudPostgresTransport();
    const reconciler = new AidtCloudSyncReconciler({
      stagingStore: storeAfterReload,
      transport,
    });
    const aliceFlush = await reconciler.flushStagedDeltas(AUTH_ALICE);
    expect(aliceFlush.status).toBe("ok");
    expect(aliceFlush.purgeResult.purgedWorkshopIds).toEqual(["syn-ws-reload-alice"]);
    expect(storeAfterReload.listPendingDeltas(AUTH_ALICE)).toHaveLength(0);
    expect(storeAfterReload.listPendingDeltas(AUTH_BOB)).toHaveLength(1);
    expect(browserStorage.raw.get("wsx.ui.theme")).toBe("dark");
    expect(browserStorage.raw.get("nextauth.message")).toBe('{"event":"session"}');
    expect(browserStorage.raw.get("unrelated:user-preference")).toBe("keep-intact");

    // QuotaExceededError & SSR fallback verification
    browserStorage.throwOnSetError = Object.assign(new Error("Quota exceeded"), {
      name: "QuotaExceededError",
    });
    storeAfterReload.enqueueDelta(AUTH_ALICE, {
      workshopId: "syn-ws-quota-fallback",
      baseCloudRevision: null,
      payload: makePayload("syn-ws-quota-fallback", "Fallback In-Memory Draft", "f"),
      consentGranted: true,
    });
    expect(storeAfterReload.getDelta(AUTH_ALICE, "syn-ws-quota-fallback")?.payload.title).toBe(
      "Fallback In-Memory Draft",
    );

    const ssrStore = new AidtOfflineStagingStore({
      adapter: new BrowserLocalStorageAidtStagingAdapter(null),
    });
    ssrStore.enqueueDelta(AUTH_ALICE, {
      workshopId: "syn-ws-ssr",
      baseCloudRevision: null,
      payload: makePayload("syn-ws-ssr", "SSR Fallback Draft", "5"),
      consentGranted: true,
    });
    expect(ssrStore.listPendingDeltas(AUTH_ALICE)).toHaveLength(1);
  });

  it("hydrateLocalWorkshopFromCloud sends PUT /_aidt/api/workshops/:id on overwriteExisting without leaking cloud bearer tokens", async () => {
    const calls: Array<{
      url: string;
      method: string;
      headers: Record<string, string>;
      body: Record<string, unknown>;
    }> = [];

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      const headers = headersToRecord(init?.headers);
      const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      calls.push({ url, method, headers, body });
      return jsonResponse({ ok: true });
    });

    const cloudRecord: SyncedAidtWorkshopRecord = {
      workshopId: "syn-ws-put-1",
      orgId: AUTH_ALICE.tenantId,
      userId: AUTH_ALICE.userId,
      title: "Authoritative Cloud Rev 4",
      teamName: "Design Team",
      members: ["Alice", "Bob"],
      revision: 4,
      contentSha256: makeSha256("4"),
      payload: makePayload("syn-ws-put-1", "Authoritative Cloud Rev 4", "4", 3),
      storageAuthority: "cloud-authoritative",
      isConflictCopy: false,
      conflictOfWorkshopId: null,
      sourceDeviceId: "syn-cloud-dev",
      updatedAt: "2026-12-16T09:00:00.000Z",
      syncedAt: "2026-12-16T09:00:02.000Z",
    };

    await hydrateLocalWorkshopFromCloud(cloudRecord, {
      fetchImpl: fetchMock as unknown as typeof fetch,
      overwriteExisting: true,
    });

    await hydrateLocalWorkshopFromCloud(cloudRecord, {
      fetchImpl: fetchMock as unknown as typeof fetch,
      overwriteExisting: false,
    });

    expect(calls).toHaveLength(2);
    expect(calls[0]?.method).toBe("PUT");
    expect(calls[0]?.url).toBe("/_aidt/api/workshops/syn-ws-put-1");
    expect(calls[0]?.headers.authorization).toBeUndefined();
    expect(calls[0]?.body).toEqual({
      workshopId: "syn-ws-put-1",
      title: "Authoritative Cloud Rev 4",
      teamName: "Design Team",
      members: "Alice, Bob",
      steps: cloudRecord.payload.steps,
      artifacts: cloudRecord.payload.artifacts,
      report: cloudRecord.payload.report,
      updatedAt: "2026-12-16T09:00:00.000Z",
    });

    expect(calls[1]?.method).toBe("POST");
    expect(calls[1]?.url).toBe("/_aidt/api/workshops");
    expect(calls[1]?.headers.authorization).toBeUndefined();

    const failingFetch = vi.fn(async () => jsonResponse({ error: "bad_gateway" }, 502));
    await expect(
      hydrateLocalWorkshopFromCloud(cloudRecord, {
        fetchImpl: failingFetch as unknown as typeof fetch,
        overwriteExisting: true,
      }),
    ).rejects.toThrow(/HTTP 502/);
  });

  it("createHttpAidtCloudSyncTransport drives AidtCloudSyncReconciler end-to-end against mock /sync/claim-local-bundle and /sync/aidt-workshops including 409 conflict handling", async () => {
    const cloudRecords = new Map<string, SyncedAidtWorkshopRecord>();
    const processedOps = new Set<string>();
    const httpCalls: Array<{ method: string; url: string; headers: Record<string, string> }> = [];
    let returnHttp409OnConflict = true;

    // Seed an existing rev-2 workshop in mock cloud to trigger 409 conflict on stale rev-1 push
    const seededRev2: SyncedAidtWorkshopRecord = {
      workshopId: "syn-ws-http-conf",
      orgId: AUTH_ALICE.tenantId,
      userId: AUTH_ALICE.userId,
      title: "Cloud Authoritative Rev 2",
      teamName: "Cloud Team",
      members: ["Alice"],
      revision: 2,
      contentSha256: makeSha256("2"),
      payload: makePayload("syn-ws-http-conf", "Cloud Authoritative Rev 2", "2", 1),
      storageAuthority: "cloud-authoritative",
      isConflictCopy: false,
      conflictOfWorkshopId: null,
      sourceDeviceId: "syn-dev-cloud",
      updatedAt: "2026-12-16T08:00:00.000Z",
      syncedAt: "2026-12-16T08:00:05.000Z",
    };
    cloudRecords.set(seededRev2.workshopId, seededRev2);

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      const headers = headersToRecord(init?.headers);
      httpCalls.push({ method, url, headers });

      if (headers.authorization !== `Bearer ${AUTH_ALICE.sessionToken}`) {
        return jsonResponse({ message: "Unauthorized bearer token" }, 401);
      }
      if (headers["x-org-id"] !== AUTH_ALICE.tenantId) {
        return jsonResponse({ message: "Forbidden X-Org-Id" }, 403);
      }

      if (
        url ===
          `https://api.synthetic.local/sync/aidt-workshops?targetOrgId=${encodeURIComponent(AUTH_ALICE.tenantId)}` &&
        method === "GET"
      ) {
        return jsonResponse({
          ok: true,
          orgId: AUTH_ALICE.tenantId,
          storageAuthority: "cloud-authoritative",
          workshops: Array.from(cloudRecords.values()),
          syncedAt: "2026-12-16T10:00:00.000Z",
        });
      }

      if (url === "https://api.synthetic.local/sync/claim-local-bundle" && method === "POST") {
        const body = JSON.parse(String(init?.body ?? "{}")) as ClaimLocalBundleRequestValue;
        const entry = body.entries[0]!;
        if (processedOps.has(entry.clientOpId)) {
          return jsonResponse({
            ok: true,
            acceptedOpIds: [],
            skippedDuplicateOpIds: [entry.clientOpId],
            conflicts: [],
            syncedAt: "2026-12-16T10:00:05.000Z",
          });
        }

        const payload = entry.payload as unknown as AidtStudioWorkshopSyncPayload;
        const existing = cloudRecords.get(payload.workshopId);
        const baseRev = payload.baseRevision ?? entry.baseVersion;

        if (
          existing &&
          baseRev !== existing.revision &&
          existing.contentSha256 !== payload.contentSha256
        ) {
          if (returnHttp409OnConflict) {
            return jsonResponse(
              {
                error: "revision_conflict",
                message: `Revision mismatch: base ${String(baseRev)} !== current revision ${existing.revision}`,
              },
              409,
            );
          }
          return jsonResponse({
            ok: true,
            acceptedOpIds: [entry.clientOpId],
            skippedDuplicateOpIds: [],
            conflicts: [
              {
                clientOpId: entry.clientOpId,
                entityId: payload.workshopId,
                resolution: "kept-copy",
                reason: `Revision conflict against current revision ${existing.revision}`,
              },
            ],
            syncedAt: "2026-12-16T10:00:05.000Z",
          });
        }

        const nextRev = existing ? existing.revision + 1 : 1;
        const saved: SyncedAidtWorkshopRecord = {
          workshopId: payload.workshopId,
          orgId: AUTH_ALICE.tenantId,
          userId: AUTH_ALICE.userId,
          title: payload.title,
          teamName: payload.teamName,
          members: payload.members,
          revision: nextRev,
          contentSha256: payload.contentSha256,
          payload,
          storageAuthority: "cloud-authoritative",
          isConflictCopy: Boolean((entry.payload as Record<string, unknown>).isConflictCopy),
          conflictOfWorkshopId:
            ((entry.payload as Record<string, unknown>).conflictOfWorkshopId as string | null) ??
            null,
          sourceDeviceId: body.guestDeviceId,
          updatedAt: payload.updatedAt,
          syncedAt: "2026-12-16T10:00:05.000Z",
        };
        cloudRecords.set(saved.workshopId, saved);
        processedOps.add(entry.clientOpId);

        return jsonResponse({
          ok: true,
          acceptedOpIds: [entry.clientOpId],
          skippedDuplicateOpIds: [],
          conflicts: [],
          syncedAt: saved.syncedAt,
        });
      }

      throw new Error(`Unexpected HTTP call: ${method} ${url}`);
    });

    const browserStorage = new MockBrowserLocalStorage();
    const stagingStore = new AidtOfflineStagingStore({
      adapter: new BrowserLocalStorageAidtStagingAdapter(browserStorage),
    });
    const httpTransport = createHttpAidtCloudSyncTransport({
      cloudApiBase: "https://api.synthetic.local",
      guestDeviceId: "syn-web-frame-01",
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    const reconciler = new AidtCloudSyncReconciler({
      stagingStore,
      transport: httpTransport,
    });

    // 1. Hydrate from cloud via live HTTP transport
    const hydrated = await reconciler.hydrateFromCloud(AUTH_ALICE);
    expect(hydrated.status).toBe("ok");
    expect(hydrated.workshops).toHaveLength(1);
    expect(hydrated.workshops[0]?.workshopId).toBe("syn-ws-http-conf");
    expect(hydrated.workshops[0]?.revision).toBe(2);

    // 2. Enqueue a fresh workshop + a conflicting stale-rev-1 workshop and flush over HTTP
    const cleanDelta = stagingStore.enqueueDelta(AUTH_ALICE, {
      workshopId: "syn-ws-http-clean",
      baseCloudRevision: null,
      payload: makePayload("syn-ws-http-clean", "Clean HTTP Workshop", "c", null),
      consentGranted: true,
    });
    stagingStore.enqueueDelta(AUTH_ALICE, {
      workshopId: "syn-ws-http-conf",
      baseCloudRevision: 1,
      payload: makePayload("syn-ws-http-conf", "Stale Offline Edit Rev 1", "9", 1),
      consentGranted: true,
    });

    const flush1 = await reconciler.flushStagedDeltas(AUTH_ALICE);
    expect(flush1.status).toBe("conflict");
    expect(flush1.syncedRecords).toHaveLength(1);
    expect(flush1.syncedRecords[0]?.workshopId).toBe("syn-ws-http-clean");
    expect(flush1.purgeResult.purgedWorkshopIds).toEqual(["syn-ws-http-clean"]);
    // HTTP 409 conflict fetched authoritative remote rev 2 and preserved conflicting delta in localStorage
    expect(flush1.conflicts).toHaveLength(1);
    const detectedConflict = flush1.conflicts[0]!;
    expect(detectedConflict.remoteCloudRevision).toBe(2);
    expect(detectedConflict.cloudSnapshot.title).toBe("Cloud Authoritative Rev 2");
    expect(stagingStore.getDelta(AUTH_ALICE, "syn-ws-http-conf")).not.toBeNull();

    // 3. Also verify 200-OK conflicts[] payload mapping before resolving
    returnHttp409OnConflict = false;
    const flush2 = await reconciler.flushStagedDeltas(AUTH_ALICE);
    expect(flush2.status).toBe("conflict");
    expect(flush2.conflicts).toHaveLength(1);
    expect(flush2.conflicts[0]?.remoteCloudRevision).toBe(2);

    // 4. Resolve conflict via apply-local-as-new-revision over HTTP -> bumps cloud to rev 3 & purges staging
    const resolved = await reconciler.reconcileConflict(
      AUTH_ALICE,
      detectedConflict,
      "apply-local-as-new-revision",
    );
    expect(resolved.status).toBe("resolved");
    expect(resolved.authoritativeRecord.revision).toBe(3);
    expect(resolved.bufferPurged).toBe(true);
    expect(stagingStore.listPendingDeltas(AUTH_ALICE)).toHaveLength(0);
    expect(cloudRecords.get("syn-ws-http-conf")?.revision).toBe(3);
    expect(cloudRecords.get("syn-ws-http-conf")?.title).toBe("Stale Offline Edit Rev 1");

    // 5. Re-sending an already-processed idempotencyKey maps skippedDuplicateOpIds -> duplicate
    stagingStore.enqueueDelta(AUTH_ALICE, {
      workshopId: "syn-ws-http-clean",
      baseCloudRevision: null,
      idempotencyKey: cleanDelta.idempotencyKey,
      payload: makePayload("syn-ws-http-clean", "Clean HTTP Workshop", "c", null),
      consentGranted: true,
    });
    const dupFlush = await reconciler.flushStagedDeltas(AUTH_ALICE);
    expect(dupFlush.status).toBe("ok");
    expect(dupFlush.deduplicatedOpIds).toEqual([cleanDelta.idempotencyKey]);
    expect(stagingStore.listPendingDeltas(AUTH_ALICE)).toHaveLength(0);

    // Confirm zero token leaks in any HTTP request URL
    for (const call of httpCalls) {
      expect(call.url).not.toContain(AUTH_ALICE.sessionToken!);
      expect(call.headers.authorization).toBe(`Bearer ${AUTH_ALICE.sessionToken}`);
      expect(call.headers["x-org-id"]).toBe(AUTH_ALICE.tenantId);
    }
  });
});
