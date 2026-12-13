import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { PgAgentRunRepository } from "../../src/infrastructure/agent-run/pg-agent-run-repository";
import type { DatabasePort, TenantSession } from "../../src/application/ports/database.port";
import { toOrgId } from "../../src/domain/org-id";

describe("PgAgentRunRepository.readPinnedSkills user RLS context", () => {
  it("sets app.current_user_id when viewer is a requester userId before reading skill_version_files", async () => {
    const queries: Array<{ sql: string; params?: readonly unknown[] }> = [];
    const skillBody = Buffer.from("# Demo Skill\nUse this skill in chat.", "utf8");
    const digest = createHash("sha256").update(skillBody).digest("hex");

    const session: TenantSession = {
      query: vi.fn(async (sql: string, params?: readonly unknown[]) => {
        queries.push({ sql, params });
        if (sql.includes("set_config('app.current_user_id'")) {
          return { rows: [{ set_config: "user-chat-1" }] } as never;
        }
        if (sql.includes("FROM org_memberships")) {
          return { rows: [{ team_id: "team-1" }] } as never;
        }
        if (sql.includes("FROM skill_version_files")) {
          return {
            rows: [
              {
                version_id: "sv-1",
                skill_id: "sk-1",
                content: skillBody,
                stable_name: "demo-skill",
                name: "Demo Skill",
                visibility: "org-wide",
                owner_team_id: null,
                path: "SKILL.md",
                media_type: "text/markdown",
                digest,
              },
            ],
          } as never;
        }
        return { rows: [] } as never;
      }),
    };

    const db: DatabasePort = {
      withTenant: vi.fn(async (_orgId, fn) => fn(session)),
      withPublic: vi.fn(),
      inTx: vi.fn(),
      close: vi.fn(),
    } as unknown as DatabasePort;

    const repo = new PgAgentRunRepository(db);
    const result = await repo.readPinnedSkills(toOrgId("org-1"), ["sv-1"], "user-chat-1");

    expect(result).toHaveLength(1);
    expect(result[0]?.stableName).toBe("demo-skill");
    const setConfigIdx = queries.findIndex((q) => q.sql.includes("set_config('app.current_user_id'"));
    const filesQueryIdx = queries.findIndex((q) => q.sql.includes("FROM skill_version_files"));
    expect(setConfigIdx).toBeGreaterThanOrEqual(0);
    expect(filesQueryIdx).toBeGreaterThan(setConfigIdx);
    expect(queries[setConfigIdx]?.params).toEqual(["user-chat-1"]);
  });
});
