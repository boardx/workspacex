import { describe, expect, it, vi } from "vitest";
import { PgMcpExecutionSnapshot } from "../../src/infrastructure/mcp/pg-mcp-execution-snapshot";
import type { DatabasePort, QueryResult, TenantSession } from "../../src/application/ports/database.port";
import type { ToolAuthorityReader, ToolExecutionAuthority } from "../../src/application/agent-run/tool-execution-authority";
import type { ResolveVisibilityDeps } from "../../src/application/chat/resolve-visibility";
import { toOrgId } from "../../src/domain/org-id";

describe("PgMcpExecutionSnapshot requester RLS context", () => {
  it("sets app.current_user_id to requester_id before reading agents in facts()", async () => {
    const queries: Array<{ sql: string; params?: readonly unknown[] }> = [];
    let currentUserId: string | null = null;
    const orgId = toOrgId("org-demo");
    const requesterId = "usr-author-1";

    const session: TenantSession = {
      async query<T>(sql: string, params?: readonly unknown[]): Promise<QueryResult<T>> {
        queries.push({ sql, params });
        if (sql.includes("set_config('app.current_user_id',m.author_id,true)")) {
          currentUserId = requesterId;
          return { rows: [] as T[] };
        }
        if (sql.includes("JOIN agents a ON a.id=r.agent_id")) {
          // PostgreSQL RLS enforces UPDATE policies on `FOR SHARE OF a`, which
          // hides platform agents (`org_id IS NULL`) from non-platform orgs.
          if (/FOR\s+(?:KEY\s+)?(?:SHARE|UPDATE)\s+OF\s+a\b/i.test(sql)) return { rows: [] as T[] };
          // Simulate agents_tenant RLS requiring app.current_user_id = creator_id.
          if (currentUserId !== requesterId) return { rows: [] as T[] };
          return {
            rows: [{
              agent_id: "agt-1",
              agent_version_id: "ver-1",
              requester_id: requesterId,
              thread_id: "thr-1",
              project_id: null,
              updated_at: "2026-12-14T00:00:00.000Z",
              tool_whitelist: [],
            } as T],
          };
        }
        if (sql.includes("FROM mcp_run_snapshots")) {
          return {
            rows: [{
              snapshot_id: "00000000-0000-4000-8000-000000000001",
              digest: "4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945",
              tools: [],
              agent_id: "agt-1",
              agent_version_id: "ver-1",
              requester_id: requesterId,
            } as T],
          };
        }
        return { rows: [] as T[] };
      },
    };

    const db: DatabasePort = {
      withTenant: async (_org, fn) => fn(session),
    } as DatabasePort;

    const reader: ToolAuthorityReader = {
      withSnapshot: async (_ctx, fn) => fn({
        active: true,
        cancelRequested: false,
        leaseValid: true,
        attemptId: "att-1",
        explicitlyDenied: false,
        skillVersionIds: [],
      }),
    } as ToolAuthorityReader;

    const visibility: ResolveVisibilityDeps = {
      repo: {
        findOrganization: vi.fn().mockResolvedValue({ id: orgId, kind: "organization", status: "active" }),
        findOrgMembership: vi.fn().mockResolvedValue({ orgRole: "owner", teamId: null }),
        findBindings: vi.fn().mockResolvedValue(new Map()),
        findProjectMembership: vi.fn().mockResolvedValue(null),
      },
      ids: { next: () => "dec-1" },
      chat: {
        findThreadFacts: vi.fn().mockResolvedValue({
          id: "thr-1",
          orgId,
          projectId: null,
          createdBy: requesterId,
          archived: false,
          deletedAt: null,
        }),
      },
    } as unknown as ResolveVisibilityDeps;

    const snapshot = new PgMcpExecutionSnapshot(
      db,
      reader,
      {} as ToolExecutionAuthority,
      visibility,
      vi.fn(),
    );

    const view = await snapshot.capture({
      orgId,
      parentRunId: "run-1",
      attemptId: "att-1",
      leaseEpoch: 1,
    });

    expect(view.ref.snapshotId).toBe("00000000-0000-4000-8000-000000000001");
    expect(view.tools).toEqual([]);
    const setConfigIdx = queries.findIndex(q => q.sql.includes("set_config('app.current_user_id',m.author_id,true)"));
    const factsIdx = queries.findIndex(q => q.sql.includes("JOIN agents a ON a.id=r.agent_id"));
    expect(setConfigIdx).toBeGreaterThanOrEqual(0);
    expect(factsIdx).toBeGreaterThan(setConfigIdx);
    expect(queries[factsIdx]?.sql).not.toMatch(/FOR\s+(?:KEY\s+)?(?:SHARE|UPDATE)\s+OF\s+a\b/i);
    expect(queries[setConfigIdx]?.params).toEqual([orgId, "run-1"]);
  });
});
