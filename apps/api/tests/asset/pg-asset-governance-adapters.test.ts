/**
 * TD-012 (#8248): Unit tests for the four PostgreSQL-backed asset governance adapters:
 *   - `PgAssetGovernanceRepository`
 *   - `PgReviewClockRepository`
 *   - `PgAssetOwnerStatus`
 *   - `PgAssetGateStatus`
 */
import { describe, expect, it, vi } from "vitest";
import type { DatabasePort, QueryResult, TenantSession } from "../../src/application/ports/database.port";
import { toOrgId, type OrgId } from "../../src/domain/org-id";
import { PgAssetGovernanceRepository } from "../../src/infrastructure/asset/pg-asset-governance-repository";
import { PgReviewClockRepository } from "../../src/infrastructure/asset/pg-review-clock-repository";
import { PgAssetOwnerStatus } from "../../src/infrastructure/asset/pg-asset-owner-status";
import { PgAssetGateStatus } from "../../src/infrastructure/asset/pg-asset-gate-status";

interface RecordedQuery {
  readonly orgId: OrgId;
  readonly sql: string;
  readonly params: readonly unknown[] | undefined;
}

function createFakeDb(
  handler: (sql: string, params: readonly unknown[] | undefined, orgId: OrgId) => QueryResult<unknown>,
): { db: DatabasePort; queries: RecordedQuery[] } {
  const queries: RecordedQuery[] = [];
  const db: DatabasePort = {
    async withTenant<T>(orgId: OrgId, fn: (session: TenantSession) => Promise<T>): Promise<T> {
      const session: TenantSession = {
        async query<R = Record<string, unknown>>(sql: string, params?: readonly unknown[]): Promise<QueryResult<R>> {
          queries.push({ orgId, sql, params });
          return handler(sql, params, orgId) as QueryResult<R>;
        },
      };
      return fn(session);
    },
    withoutTenant: vi.fn(async () => {
      throw new Error("withoutTenant must never be called");
    }),
    close: vi.fn(async () => undefined),
  };
  return { db, queries };
}

const ORG_A = toOrgId("org-alpha");

describe("PgAssetGovernanceRepository", () => {
  it("fails closed when orgId is omitted", async () => {
    const { db } = createFakeDb(() => ({ rows: [] }));
    const repo = new PgAssetGovernanceRepository(db);

    await expect(repo.get("skill", "s-1")).rejects.toThrow("requires orgId");
    await expect(
      repo.set("skill", "s-1", {
        visibility: "whole-org",
        teamIds: [],
        editableBy: ["u-1"],
        ownerId: "u-1",
        reviewCycle: "12m",
      }),
    ).rejects.toThrow("requires orgId");
  });

  it("reads and upserts governance metadata inside withTenant(orgId)", async () => {
    const { db, queries } = createFakeDb((sql) => {
      if (sql.includes("SELECT")) {
        return {
          rows: [
            {
              visibility: "specified-teams",
              team_ids: ["team-1", "team-2"],
              editable_by: ["u-owner", "u-editor"],
              owner_id: "u-owner",
              review_cycle: "6m",
            },
          ],
        };
      }
      return { rows: [] };
    });

    const repo = new PgAssetGovernanceRepository(db);
    await repo.set(
      "agent",
      "ag-42",
      {
        visibility: "specified-teams",
        teamIds: ["team-1", "team-2"],
        editableBy: ["u-owner", "u-editor"],
        ownerId: "u-owner",
        reviewCycle: "6m",
      },
      ORG_A,
    );

    const fetched = await repo.get("agent", "ag-42", ORG_A);
    expect(fetched).toEqual({
      visibility: "specified-teams",
      teamIds: ["team-1", "team-2"],
      editableBy: ["u-owner", "u-editor"],
      ownerId: "u-owner",
      reviewCycle: "6m",
    });

    expect(queries).toHaveLength(2);
    expect(queries[0]?.orgId).toBe(ORG_A);
    expect(queries[0]?.sql).toContain("INSERT INTO asset_governance");
    expect(queries[0]?.sql).toContain("ON CONFLICT (org_id, asset_kind, asset_id)");
    expect(queries[0]?.params).toEqual([
      ORG_A,
      "agent",
      "ag-42",
      "specified-teams",
      ["team-1", "team-2"],
      ["u-owner", "u-editor"],
      "u-owner",
      "6m",
    ]);
    expect(queries[1]?.orgId).toBe(ORG_A);
    expect(queries[1]?.params).toEqual([ORG_A, "agent", "ag-42"]);
  });

  it("returns null when no governance record exists", async () => {
    const { db } = createFakeDb(() => ({ rows: [] }));
    const repo = new PgAssetGovernanceRepository(db);

    expect(await repo.get("blueprint", "bp-missing", ORG_A)).toBeNull();
  });
});

describe("PgReviewClockRepository", () => {
  it("fails closed when orgId is omitted", async () => {
    const { db } = createFakeDb(() => ({ rows: [] }));
    const repo = new PgReviewClockRepository(db);

    await expect(repo.get("skill", "s-1")).rejects.toThrow("requires orgId");
    await expect(repo.listActive()).rejects.toThrow("requires orgId");
    await expect(repo.listPendingReview()).rejects.toThrow("requires orgId");
  });

  it("saves, fetches, and lists active and pending-review clocks with ISO timestamps", async () => {
    const publishedAt = new Date("2026-01-01T00:00:00.000Z");
    const reviewDueAt = new Date("2026-07-01T00:00:00.000Z");
    const downgradeDueAt = new Date("2026-07-31T00:00:00.000Z");

    const { db, queries } = createFakeDb((sql) => {
      if (sql.includes("state = 'active'")) {
        return {
          rows: [
            {
              asset_kind: "skill",
              asset_id: "sk-1",
              state: "active",
              published_at: publishedAt,
              review_due_at: reviewDueAt,
              downgrade_due_at: null,
              last_reviewed_at: null,
              last_reviewed_by: null,
            },
          ],
        };
      }
      if (sql.includes("state = 'pending-review'")) {
        return {
          rows: [
            {
              asset_kind: "mcp",
              asset_id: "mcp-9",
              state: "pending-review",
              published_at: publishedAt,
              review_due_at: reviewDueAt,
              downgrade_due_at: downgradeDueAt,
              last_reviewed_at: null,
              last_reviewed_by: null,
            },
          ],
        };
      }
      if (sql.includes("WHERE org_id = $1 AND asset_kind = $2")) {
        return {
          rows: [
            {
              asset_kind: "skill",
              asset_id: "sk-1",
              state: "active",
              published_at: publishedAt,
              review_due_at: reviewDueAt,
              downgrade_due_at: null,
              last_reviewed_at: null,
              last_reviewed_by: null,
            },
          ],
        };
      }
      return { rows: [] };
    });

    const repo = new PgReviewClockRepository(db);
    await repo.save(
      {
        assetKind: "skill",
        assetId: "sk-1",
        state: "active",
        publishedAt: publishedAt.toISOString(),
        reviewDueAt: reviewDueAt.toISOString(),
        downgradeDueAt: null,
        lastReviewedAt: null,
        lastReviewedBy: null,
      },
      ORG_A,
    );

    const fetched = await repo.get("skill", "sk-1", ORG_A);
    expect(fetched).toEqual({
      assetKind: "skill",
      assetId: "sk-1",
      state: "active",
      publishedAt: "2026-01-01T00:00:00.000Z",
      reviewDueAt: "2026-07-01T00:00:00.000Z",
      downgradeDueAt: null,
      lastReviewedAt: null,
      lastReviewedBy: null,
    });

    const active = await repo.listActive(ORG_A);
    expect(active).toHaveLength(1);
    expect(active[0]?.assetId).toBe("sk-1");

    const pending = await repo.listPendingReview(ORG_A);
    expect(pending).toHaveLength(1);
    expect(pending[0]?.assetId).toBe("mcp-9");
    expect(pending[0]?.downgradeDueAt).toBe("2026-07-31T00:00:00.000Z");

    expect(queries.every((q) => q.orgId === ORG_A)).toBe(true);
  });
});

describe("PgAssetOwnerStatus", () => {
  it("fails closed when orgId is omitted", async () => {
    const { db } = createFakeDb(() => ({ rows: [] }));
    const port = new PgAssetOwnerStatus(db);

    await expect(port.isOwnerDeactivated("u-1")).rejects.toThrow("requires orgId");
  });

  it("returns false when owner has an active org_memberships row and true when absent", async () => {
    const activeMembers = new Set(["u-active"]);
    const { db, queries } = createFakeDb((_sql, params) => {
      const userId = String(params?.[1] ?? "");
      return { rows: [{ is_active: activeMembers.has(userId) }] };
    });

    const port = new PgAssetOwnerStatus(db);
    expect(await port.isOwnerDeactivated("u-active", ORG_A)).toBe(false);
    expect(await port.isOwnerDeactivated("u-removed", ORG_A)).toBe(true);
    expect(queries).toHaveLength(2);
    expect(queries[0]?.sql).toContain("FROM org_memberships");
    expect(queries[0]?.params).toEqual([ORG_A, "u-active"]);
  });
});

describe("PgAssetGateStatus", () => {
  it("fails closed when orgId is omitted", async () => {
    const { db } = createFakeDb(() => ({ rows: [] }));
    const port = new PgAssetGateStatus(db);

    await expect(port.hasBlockingGate("skill", "sk-1")).rejects.toThrow("requires orgId");
  });

  it("returns true when a blocking verdict exists and false otherwise", async () => {
    const blockedAssets = new Set(["skill:sk-blocked"]);
    const { db, queries } = createFakeDb((_sql, params) => {
      const key = `${String(params?.[1] ?? "")}:${String(params?.[2] ?? "")}`;
      return { rows: [{ has_blocking: blockedAssets.has(key) }] };
    });

    const port = new PgAssetGateStatus(db);
    expect(await port.hasBlockingGate("skill", "sk-blocked", ORG_A)).toBe(true);
    expect(await port.hasBlockingGate("skill", "sk-clean", ORG_A)).toBe(false);
    expect(queries).toHaveLength(2);
    expect(queries[0]?.sql).toContain("FROM asset_gate_verdicts");
    expect(queries[0]?.sql).toContain("verdict = 'block'");
    expect(queries[0]?.params).toEqual([ORG_A, "skill", "sk-blocked"]);
  });
});
