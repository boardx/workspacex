import { expect, it, vi } from "vitest";
import type { DatabasePort } from "../../src/application/ports/database.port";
import { discloseDecided, isDisclosed } from "../../src/application/security/permission-filter";
import { decideGuidedResearchVisibility } from "../../src/domain/research/guided-research-visibility";
import { toOrgId } from "../../src/domain/org-id";
import { PgGuidedResearchSessionRepository } from "../../src/infrastructure/research/pg-guided-research-session-repository";

it("projects interruptions and expired leases without relabeling live retries or saved reports", async () => {
  const base = {
    owner_user_id: "owner", is_collaborator: false, brief_confirmed_at: null,
    stage: "researching", resume_stage: "researching", status: "active", source_count: 18,
    created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-02T00:00:00Z",
  };
  const rows = [
    { ...base, id: "error", runtime_error: "RESEARCH_EXECUTION_INTERRUPTED" },
    { ...base, id: "expired", runtime_lease_until: new Date(Date.now() - 1_000).toISOString() },
    { ...base, id: "retry", runtime_lease_until: new Date(Date.now() + 600_000).toISOString() },
    { ...base, id: "legacy" },
    { ...base, id: "done", status: "completed", report_id: "saved", stage: "report", resume_stage: "report", runtime_error: "FOLLOW_UP_FAILED" },
  ];
  const query = vi.fn().mockResolvedValue({ rows });
  const repository = new PgGuidedResearchSessionRepository({
    withTenant: async (_, run) => run({ query }),
    withoutTenant: vi.fn(),
    close: vi.fn(),
  } satisfies DatabasePort);
  const visible = await repository.listVisible(toOrgId("org-home-test"), "owner");
  const sessions = visible.map(row => {
    const item = discloseDecided(row.item, decideGuidedResearchVisibility({
      decisionId: "home", viewerUserId: "owner", ownerUserId: row.ownerUserId, isExplicitCollaborator: row.isExplicitCollaborator,
    }));
    if (!isDisclosed(item)) throw new Error("Owner should be able to read research history");
    return item.payload;
  });
  expect(query).toHaveBeenCalledTimes(1);
  expect(query).toHaveBeenCalledWith(expect.stringContaining("r.state->>'errorCode' AS runtime_error"), ["org-home-test", "owner"]);
  expect(query).toHaveBeenCalledWith(expect.stringContaining("r.state->>'leaseUntil' AS runtime_lease_until"), ["org-home-test", "owner"]);
  expect(sessions.map(row => row.status)).toEqual(["failed", "failed", "active", "active", "completed"]);
  expect(sessions[0]).toMatchObject({ resumeStage: "researching", sourceCount: 18 });
  expect(sessions[0]).not.toHaveProperty("runtime_error");
});
