import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import {
  ForbiddenException,
  NotFoundException,
  UnauthorizedException,
  type ExecutionContext,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DatabasePort, QueryResult, TenantSession } from "../src/application/ports/database.port";
import type { OrgId } from "../src/domain/org-id";
import type { Principal } from "../src/domain/principal";
import {
  InMemoryDurableLocalSyncStore,
  LOCAL_SYNC_REPOSITORY as INFRA_LOCAL_SYNC_REPOSITORY,
  PgLocalSyncRepository,
} from "../src/infrastructure/persistence/pg-local-sync-repository";
import {
  LOCAL_SYNC_REPOSITORY as CONTROLLER_LOCAL_SYNC_REPOSITORY,
  LocalSyncController,
} from "../src/interface/controllers/local-sync.controller";
import { PrincipalGuard } from "../src/interface/guards/principal.guard";

const SHA_V1 = "a".repeat(64);
const SHA_V2 = "b".repeat(64);
const SHA_CONFLICT_A = "c".repeat(64);
const SHA_CONFLICT_B = "d".repeat(64);

function makePrincipal(userId: string, orgId: string): Principal {
  return { userId, orgId: orgId as OrgId };
}

function makeWorkshopEntry(overrides?: {
  clientOpId?: string;
  workshopId?: string;
  title?: string;
  baseVersion?: number | null;
  baseRevision?: number | null;
  contentSha256?: string;
  updatedAt?: string;
  operation?: "upsert" | "delete";
}) {
  const workshopId = overrides?.workshopId ?? "syn-ws-001";
  const contentSha256 = overrides?.contentSha256 ?? SHA_V1;
  const updatedAt = overrides?.updatedAt ?? "2026-12-15T10:00:00.000Z";
  const baseRevision =
    overrides && "baseRevision" in overrides ? (overrides.baseRevision ?? null) : null;
  const baseVersion =
    overrides && "baseVersion" in overrides ? (overrides.baseVersion ?? null) : baseRevision;

  return {
    clientOpId: overrides?.clientOpId ?? "syn-op-0001",
    entityKind: "aidt_studio_workshop" as const,
    entityId: workshopId,
    operation: overrides?.operation ?? ("upsert" as const),
    conflictPolicy: "lww-with-copy" as const,
    baseVersion,
    artifactSha256: contentSha256,
    createdAt: updatedAt,
    payload: {
      workshopId,
      title: overrides?.title ?? "Synthetic Design Sprint",
      teamName: "Synthetic Team A",
      members: ["Alice Synthetic", "Bob Synthetic"],
      updatedAt,
      steps: [{ idx: 0, name: "Empathize", notes: "Synthetic interview notes" }],
      artifacts: { empathyMap: { pains: ["Slow onboarding"] } },
      report: { summary: "Synthetic report v1" },
      baseRevision,
      contentSha256,
    },
  };
}

class PgliteTenantDatabasePort implements DatabasePort {
  readonly tenantCalls: string[] = [];

  constructor(private readonly pglite: PGlite) {}

  async withTenant<T>(orgId: OrgId, fn: (session: TenantSession) => Promise<T>): Promise<T> {
    this.tenantCalls.push(orgId);
    await this.pglite.exec("BEGIN");
    try {
      await this.pglite.query("SELECT set_config('app.current_org', $1, true)", [orgId]);
      await this.pglite.exec("SET LOCAL ROLE app_rw");
      const session: TenantSession = {
        query: async <R = Record<string, unknown>>(
          sql: string,
          params: readonly unknown[] = [],
        ): Promise<QueryResult<R>> => {
          const result = await this.pglite.query<R>(sql, [...params]);
          return { rows: result.rows };
        },
      };
      const out = await fn(session);
      await this.pglite.exec("COMMIT");
      return out;
    } catch (error) {
      await this.pglite.exec("ROLLBACK").catch(() => undefined);
      throw error;
    }
  }

  async withoutTenant<T>(): Promise<T> {
    throw new Error("withoutTenant must never be called by PgLocalSyncRepository");
  }

  async close(): Promise<void> {}
}

describe("PgLocalSyncRepository + LocalSyncController against real PGlite SQL engine", () => {
  let pglite: PGlite;
  let dbPort: PgliteTenantDatabasePort;

  const orgLifecycleSql = readFileSync(
    new URL("../migrations/0014-f22-org-lifecycle.sql", import.meta.url),
    "utf8",
  );
  const localSyncMigrationSql = readFileSync(
    new URL("../migrations/20261215_local_sync_aidt_workshops.sql", import.meta.url),
    "utf8",
  );

  beforeAll(async () => {
    pglite = await PGlite.create();
    await pglite.exec(`
      CREATE ROLE migration_owner NOBYPASSRLS;
      CREATE ROLE app_rw NOBYPASSRLS;
      GRANT USAGE, CREATE ON SCHEMA public TO migration_owner;
      GRANT USAGE ON SCHEMA public TO app_rw;
      SET ROLE migration_owner;
      CREATE TABLE organizations (
        id text PRIMARY KEY,
        name text NOT NULL DEFAULT ''
      );
      GRANT SELECT ON organizations TO app_rw;
    `);
    await pglite.exec(orgLifecycleSql);
    await pglite.exec("SET ROLE migration_owner");
    // Apply twice to prove migration replay idempotency on real PGlite
    await pglite.exec(localSyncMigrationSql);
    await pglite.exec(localSyncMigrationSql);
    await pglite.exec(`
      INSERT INTO organizations (id, name, status)
      VALUES
        ('syn-org-1', 'Org One', 'active'),
        ('syn-org-2', 'Org Two', 'active'),
        ('syn-org-frozen', 'Frozen Org', 'active');
      RESET ROLE;
    `);
    dbPort = new PgliteTenantDatabasePort(pglite);
  });

  afterAll(async () => {
    await pglite?.close();
  });

  it("wires identical DI token across controller & repository and enforces ENABLE + FORCE RLS in pg_class", async () => {
    expect(CONTROLLER_LOCAL_SYNC_REPOSITORY).toBe(INFRA_LOCAL_SYNC_REPOSITORY);

    const rlsCheck = await pglite.query<{
      relname: string;
      relrowsecurity: boolean;
      relforcerowsecurity: boolean;
    }>(
      `SELECT relname, relrowsecurity, relforcerowsecurity
         FROM pg_class c
         JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public'
          AND relname IN ('aidt_studio_workshops', 'local_sync_outbox_receipts')
        ORDER BY relname`,
    );
    expect(rlsCheck.rows).toEqual([
      { relname: "aidt_studio_workshops", relrowsecurity: true, relforcerowsecurity: true },
      { relname: "local_sync_outbox_receipts", relrowsecurity: true, relforcerowsecurity: true },
    ]);
  });

  it("persists cloud-authoritative workshops in real PGlite across controller reinstantiation and deduplicates clientOpId", async () => {
    const principal = makePrincipal("pglite-user-1", "syn-org-1");
    const controller1 = new LocalSyncController(new PgLocalSyncRepository(dbPort));

    const bundle = {
      guestDeviceId: "pglite-device-mac-1",
      targetOrgId: "syn-org-1",
      entries: [
        makeWorkshopEntry({
          clientOpId: "pglite-op-0001",
          workshopId: "pglite-ws-001",
          contentSha256: SHA_V1,
        }),
      ],
    };

    const first = await controller1.claimLocalBundle(principal, bundle);
    expect(first.ok).toBe(true);
    expect(first.acceptedOpIds).toEqual(["pglite-op-0001"]);
    expect(first.skippedDuplicateOpIds).toEqual([]);
    expect(first.conflicts).toEqual([]);

    // Brand-new repository & controller instances reading directly from PGlite
    const controller2 = new LocalSyncController(new PgLocalSyncRepository(dbPort));
    const replay = await controller2.claimLocalBundle(principal, bundle);
    expect(replay.acceptedOpIds).toEqual([]);
    expect(replay.skippedDuplicateOpIds).toEqual(["pglite-op-0001"]);

    const listed = await controller2.listAidtWorkshops(principal);
    expect(listed.ok).toBe(true);
    expect(listed.orgId).toBe("syn-org-1");
    expect(listed.storageAuthority).toBe("cloud-authoritative");
    expect(listed.workshops).toHaveLength(1);
    expect(listed.workshops[0]).toMatchObject({
      workshopId: "pglite-ws-001",
      orgId: "syn-org-1",
      userId: "pglite-user-1",
      revision: 1,
      contentSha256: SHA_V1,
      storageAuthority: "cloud-authoritative",
      isConflictCopy: false,
      conflictOfWorkshopId: null,
      sourceDeviceId: "pglite-device-mac-1",
    });

    const detail = await controller2.getAidtWorkshop(principal, "pglite-ws-001");
    expect(detail.ok).toBe(true);
    expect(detail.workshop.storageAuthority).toBe("cloud-authoritative");
    expect(detail.workshop.title).toBe("Synthetic Design Sprint");

    const status = await controller2.claimStatus(principal);
    expect(status).toMatchObject({
      ok: true,
      claimedCount: 1,
      deviceCount: 1,
    });
    expect(status.lastSyncedAt).not.toBeNull();
  });

  it("enforces optimistic concurrency (baseRevision & baseVersion) on real PGlite, incrementing revision and preserving conflict copies", async () => {
    const principal = makePrincipal("pglite-user-occ", "syn-org-1");
    const controller = new LocalSyncController(new PgLocalSyncRepository(dbPort));

    // Initial revision 1
    await controller.claimLocalBundle(principal, {
      guestDeviceId: "pglite-dev-a",
      targetOrgId: "syn-org-1",
      entries: [
        makeWorkshopEntry({
          clientOpId: "pglite-occ-op-1",
          workshopId: "pglite-ws-occ",
          contentSha256: SHA_V1,
        }),
      ],
    });

    // Valid update with matching baseRevision = 1 -> increments revision to 2
    const rev2Res = await controller.claimLocalBundle(principal, {
      guestDeviceId: "pglite-dev-a",
      targetOrgId: "syn-org-1",
      entries: [
        makeWorkshopEntry({
          clientOpId: "pglite-occ-op-2",
          workshopId: "pglite-ws-occ",
          title: "AIDT Workshop v2",
          baseRevision: 1,
          contentSha256: SHA_V2,
          updatedAt: "2026-12-15T11:00:00.000Z",
        }),
      ],
    });
    expect(rev2Res.conflicts).toEqual([]);
    const afterV2 = await controller.getAidtWorkshop(principal, "pglite-ws-occ");
    expect(afterV2.workshop.revision).toBe(2);
    expect(afterV2.workshop.title).toBe("AIDT Workshop v2");

    // Same contentSha256 under a new clientOpId keeps revision 2 without false conflict
    const sameHashRes = await controller.claimLocalBundle(principal, {
      guestDeviceId: "pglite-dev-a",
      targetOrgId: "syn-org-1",
      entries: [
        makeWorkshopEntry({
          clientOpId: "pglite-occ-op-2b",
          workshopId: "pglite-ws-occ",
          title: "AIDT Workshop v2",
          baseRevision: 1,
          contentSha256: SHA_V2,
          updatedAt: "2026-12-15T11:00:00.000Z",
        }),
      ],
    });
    expect(sameHashRes.conflicts).toEqual([]);
    expect((await controller.getAidtWorkshop(principal, "pglite-ws-occ")).workshop.revision).toBe(2);

    // Stale baseRevision = 1 with different contentSha256 -> kept-copy conflict
    const conflictA = await controller.claimLocalBundle(principal, {
      guestDeviceId: "pglite-dev-b",
      targetOrgId: "syn-org-1",
      entries: [
        makeWorkshopEntry({
          clientOpId: "pglite-occ-stale-rev",
          workshopId: "pglite-ws-occ",
          title: "Offline Device B Draft",
          baseRevision: 1,
          contentSha256: SHA_CONFLICT_A,
          updatedAt: "2026-12-15T11:05:00.000Z",
        }),
      ],
    });
    expect(conflictA.conflicts).toHaveLength(1);
    expect(conflictA.conflicts[0]).toMatchObject({
      clientOpId: "pglite-occ-stale-rev",
      entityId: "pglite-ws-occ",
      resolution: "kept-copy",
    });

    // Stale entry.baseVersion = 1 (when payload.baseRevision is null) -> also detects conflict
    const conflictB = await controller.claimLocalBundle(principal, {
      guestDeviceId: "pglite-dev-c",
      targetOrgId: "syn-org-1",
      entries: [
        makeWorkshopEntry({
          clientOpId: "pglite-occ-stale-ver",
          workshopId: "pglite-ws-occ",
          title: "Offline Device C Draft",
          baseRevision: null,
          baseVersion: 1,
          contentSha256: SHA_CONFLICT_B,
          updatedAt: "2026-12-15T11:06:00.000Z",
        }),
      ],
    });
    expect(conflictB.conflicts).toHaveLength(1);
    expect(conflictB.conflicts[0]).toMatchObject({
      clientOpId: "pglite-occ-stale-ver",
      entityId: "pglite-ws-occ",
      resolution: "kept-copy",
    });

    const listed = await controller.listAidtWorkshops(principal);
    expect(listed.workshops).toHaveLength(3);
    const primary = listed.workshops.find((w) => w.workshopId === "pglite-ws-occ");
    const copies = listed.workshops.filter((w) => w.isConflictCopy);
    expect(primary?.revision).toBe(2);
    expect(primary?.contentSha256).toBe(SHA_V2);
    expect(copies).toHaveLength(2);
    expect(copies.every((c) => c.conflictOfWorkshopId === "pglite-ws-occ")).toBe(true);
    expect(copies.every((c) => c.title.includes("(Conflict Copy)"))).toBe(true);

    // Verify receipt rows in PostgreSQL `local_sync_outbox_receipts`
    const receiptCheck = await pglite.query<{
      client_op_id: string;
      conflict_resolution: string | null;
    }>(
      `SELECT client_op_id, conflict_resolution
         FROM local_sync_outbox_receipts
        WHERE org_id = 'syn-org-1' AND user_id = 'pglite-user-occ'
        ORDER BY client_op_id`,
    );
    expect(receiptCheck.rows).toEqual([
      { client_op_id: "pglite-occ-op-1", conflict_resolution: null },
      { client_op_id: "pglite-occ-op-2", conflict_resolution: null },
      { client_op_id: "pglite-occ-op-2b", conflict_resolution: null },
      { client_op_id: "pglite-occ-stale-rev", conflict_resolution: "kept-copy" },
      { client_op_id: "pglite-occ-stale-ver", conflict_resolution: "kept-copy" },
    ]);

    // Delete operation removes workshop while recording outbox receipt
    const delRes = await controller.claimLocalBundle(principal, {
      guestDeviceId: "pglite-dev-a",
      targetOrgId: "syn-org-1",
      entries: [
        makeWorkshopEntry({
          clientOpId: "pglite-occ-delete-primary",
          workshopId: "pglite-ws-occ",
          operation: "delete",
        }),
      ],
    });
    expect(delRes.acceptedOpIds).toEqual(["pglite-occ-delete-primary"]);
    await expect(controller.getAidtWorkshop(principal, "pglite-ws-occ")).rejects.toThrow(
      NotFoundException,
    );
  });

  it("enforces 401 unauthenticated, 403 cross-org targetOrgId mismatch, user isolation, and PostgreSQL FORCE RLS + F22 org freeze", async () => {
    const controller = new LocalSyncController(new PgLocalSyncRepository(dbPort));

    // 1. Unauthenticated fails closed with 401 at PrincipalGuard AND controller boundary
    const guard = new PrincipalGuard(
      { resolve: async () => null },
      { getAllAndOverride: () => false } as unknown as Reflector,
    );
    const fakeCtx = {
      getHandler: () => ({}),
      getClass: () => ({}),
      switchToHttp: () => ({ getRequest: () => ({ headers: {} }) }),
    } as unknown as ExecutionContext;

    await expect(guard.canActivate(fakeCtx)).rejects.toSatisfy(
      (err: unknown) => err instanceof UnauthorizedException && err.getStatus() === 401,
    );

    const missingPrincipal = undefined as unknown as Principal;
    await expect(
      controller.claimLocalBundle(missingPrincipal, {
        guestDeviceId: "pglite-dev-anon",
        targetOrgId: "syn-org-1",
        entries: [],
      }),
    ).rejects.toSatisfy(
      (err: unknown) => err instanceof UnauthorizedException && err.getStatus() === 401,
    );
    await expect(controller.claimStatus(missingPrincipal)).rejects.toSatisfy(
      (err: unknown) => err instanceof UnauthorizedException && err.getStatus() === 401,
    );
    await expect(controller.listAidtWorkshops(missingPrincipal)).rejects.toSatisfy(
      (err: unknown) => err instanceof UnauthorizedException && err.getStatus() === 401,
    );
    await expect(controller.getAidtWorkshop(missingPrincipal, "any-ws")).rejects.toSatisfy(
      (err: unknown) => err instanceof UnauthorizedException && err.getStatus() === 401,
    );

    // 2. Seed private workshop for user-a in syn-org-1
    const userAOrg1 = makePrincipal("pglite-iso-user-a", "syn-org-1");
    const userBOrg1 = makePrincipal("pglite-iso-user-b", "syn-org-1");
    const userAOrg2 = makePrincipal("pglite-iso-user-a", "syn-org-2");

    await controller.claimLocalBundle(userAOrg1, {
      guestDeviceId: "pglite-dev-iso",
      targetOrgId: "syn-org-1",
      entries: [
        makeWorkshopEntry({
          clientOpId: "pglite-iso-op-1",
          workshopId: "pglite-ws-secret",
        }),
      ],
    });

    // 3. Cross-org targetOrgId mismatch fails closed with 403 ForbiddenException across all routes
    await expect(
      controller.claimLocalBundle(userAOrg1, {
        guestDeviceId: "pglite-dev-iso",
        targetOrgId: "syn-org-2",
        entries: [],
      }),
    ).rejects.toSatisfy(
      (err: unknown) => err instanceof ForbiddenException && err.getStatus() === 403,
    );
    await expect(controller.claimStatus(userAOrg1, "syn-org-2")).rejects.toSatisfy(
      (err: unknown) => err instanceof ForbiddenException && err.getStatus() === 403,
    );
    await expect(controller.listAidtWorkshops(userAOrg1, "syn-org-2")).rejects.toSatisfy(
      (err: unknown) => err instanceof ForbiddenException && err.getStatus() === 403,
    );
    await expect(
      controller.getAidtWorkshop(userAOrg1, "pglite-ws-secret", "syn-org-2"),
    ).rejects.toSatisfy(
      (err: unknown) => err instanceof ForbiddenException && err.getStatus() === 403,
    );

    // 4. Different user in same org and same user in different org cannot access private workshop
    expect((await controller.listAidtWorkshops(userBOrg1)).workshops).toHaveLength(0);
    await expect(controller.getAidtWorkshop(userBOrg1, "pglite-ws-secret")).rejects.toThrow(
      NotFoundException,
    );
    expect((await controller.listAidtWorkshops(userAOrg2)).workshops).toHaveLength(0);
    await expect(controller.getAidtWorkshop(userAOrg2, "pglite-ws-secret")).rejects.toThrow(
      NotFoundException,
    );

    // 5. Raw SQL as `app_rw` with NO WHERE clause proves database FORCE RLS blocks cross-org & empty-tenant reads
    await pglite.exec("BEGIN");
    try {
      await pglite.query("SELECT set_config('app.current_org', 'syn-org-2', true)");
      await pglite.exec("SET LOCAL ROLE app_rw");
      const crossOrgWorkshops = await pglite.query("SELECT * FROM aidt_studio_workshops");
      const crossOrgReceipts = await pglite.query("SELECT * FROM local_sync_outbox_receipts");
      expect(crossOrgWorkshops.rows).toHaveLength(0);
      expect(crossOrgReceipts.rows).toHaveLength(0);
    } finally {
      await pglite.exec("ROLLBACK");
    }

    await pglite.exec("BEGIN");
    try {
      await pglite.query("SELECT set_config('app.current_org', '', true)");
      await pglite.exec("SET LOCAL ROLE app_rw");
      const unsetTenantWorkshops = await pglite.query("SELECT * FROM aidt_studio_workshops");
      expect(unsetTenantWorkshops.rows).toHaveLength(0);
    } finally {
      await pglite.exec("ROLLBACK");
    }

    // 6. Disabled/frozen organization allows reads but rejects writes via kernel_apply_org_freeze_policies()
    const frozenPrincipal = makePrincipal("pglite-frozen-user", "syn-org-frozen");
    await controller.claimLocalBundle(frozenPrincipal, {
      guestDeviceId: "pglite-dev-frozen",
      targetOrgId: "syn-org-frozen",
      entries: [
        makeWorkshopEntry({
          clientOpId: "pglite-frozen-op-before",
          workshopId: "pglite-ws-frozen",
        }),
      ],
    });

    await pglite.exec(`
      UPDATE organizations
         SET status = 'disabled',
             disabled_at = now(),
             retention_until = now() + interval '30 days'
       WHERE id = 'syn-org-frozen';
    `);

    // Reads still succeed while org is disabled
    const frozenList = await controller.listAidtWorkshops(frozenPrincipal);
    expect(frozenList.workshops).toHaveLength(1);

    // Writes are rejected at the PostgreSQL RESTRICTIVE RLS policy layer
    await expect(
      controller.claimLocalBundle(frozenPrincipal, {
        guestDeviceId: "pglite-dev-frozen",
        targetOrgId: "syn-org-frozen",
        entries: [
          makeWorkshopEntry({
            clientOpId: "pglite-frozen-op-after",
            workshopId: "pglite-ws-frozen-2",
          }),
        ],
      }),
    ).rejects.toThrow(/row-level security/i);
  });

  it("fails closed in production when no LOCAL_SYNC_REPOSITORY is injected and preserves InMemoryDurableLocalSyncStore parity", async () => {
    const prevNodeEnv = process.env.NODE_ENV;
    try {
      process.env.NODE_ENV = "production";
      expect(() => new LocalSyncController()).toThrow(
        /requires an injected LOCAL_SYNC_REPOSITORY.*in-memory/i,
      );
    } finally {
      if (prevNodeEnv === undefined) {
        delete process.env.NODE_ENV;
      } else {
        process.env.NODE_ENV = prevNodeEnv;
      }
    }

    const memStore = new InMemoryDurableLocalSyncStore();
    const memController = new LocalSyncController(memStore);
    const principal = makePrincipal("mem-user-1", "syn-org-1");
    const res = await memController.claimLocalBundle(principal, {
      guestDeviceId: "mem-dev-1",
      targetOrgId: "syn-org-1",
      entries: [makeWorkshopEntry({ clientOpId: "mem-op-1", workshopId: "mem-ws-1" })],
    });
    expect(res.acceptedOpIds).toEqual(["mem-op-1"]);
    const listed = await memController.listAidtWorkshops(principal);
    expect(listed.storageAuthority).toBe("cloud-authoritative");
    expect(listed.workshops[0]?.storageAuthority).toBe("cloud-authoritative");
  });
});
