import { createHash } from "node:crypto";
import { StatusUpdateCandidateInput } from "@repo/contracts/status-update-candidate";
import { resolveBoardProjectRole } from "../board/resolve-board-project-role";
import { listTasks, type ListTasksDeps } from "../board/list-tasks";
import type { IdentityRepository } from "../identity/ports";
import type { OrgId } from "../../domain/org-id";

type BoardSnapshotDeps = Pick<ListTasksDeps, "db" | "tasks"> & {
  identity: Pick<IdentityRepository, "findOrgMembership" | "findProjectMembership">;
};

export async function readActionItemStatusSnapshot(
  deps: BoardSnapshotDeps,
  request: { orgId: OrgId; userId: string; projectId: string; taskId: string; now: Date },
) {
  const { orgId, userId, projectId, now } = request;
  const access = await resolveBoardProjectRole(deps.identity, orgId, userId, projectId);
  if (!access.ok) return { status: "unavailable" } as const;
  const { cards } = await listTasks(deps, {
    orgId, userId, projectId, scope: "project", now, role: access.role, groupId: access.groupId,
  });
  const task = cards.find(card => card.id === request.taskId && card.projectId === projectId);
  if (!task) return { status: "unavailable" } as const;

  const facts = { status: task.status, dueAt: task.dueAt, needsOwner: task.ownerUserId === null };
  const sha256 = createHash("sha256")
    .update(JSON.stringify([orgId, projectId, task.id, task.updatedAt, facts]))
    .digest("hex");
  return {
    status: "read", facts,
    source: {
      projectId, taskId: task.id, updatedAt: task.updatedAt, sha256,
      observedAt: now.toISOString(), grain: "utc-calendar-day",
    },
  } as const;
}

/** Isolated candidate adapter. A board read does not establish S142 closure evidence. */
export async function prepareSyntheticActionItemStatus(
  deps: BoardSnapshotDeps,
  request: Parameters<typeof readActionItemStatusSnapshot>[1] & {
    expectedSha256: string; holidays: string[]; toleranceWorkingDays: number | null;
  },
) {
  const snapshot = await readActionItemStatusSnapshot(deps, request);
  if (snapshot.status !== "read") return snapshot;
  if (snapshot.source.sha256 !== request.expectedSha256) return { status: "stale" } as const;
  if (snapshot.facts.status === "done") return { status: "closure-evidence-unavailable" } as const;

  const input = StatusUpdateCandidateInput.parse({
    syntheticOnly: true,
    asOf: snapshot.source.observedAt.slice(0, 10),
    toleranceWorkingDays: request.toleranceWorkingDays,
    holidays: request.holidays,
    item: {
      state: "snapshot", id: snapshot.source.taskId, evidenceRef: "sha256:" + snapshot.source.sha256,
      status: snapshot.facts.status, dueAt: snapshot.facts.dueAt?.slice(0, 10) ?? null,
      needsOwner: snapshot.facts.needsOwner, findings: [],
    },
  });
  return { status: "ready", input, source: snapshot.source } as const;
}
