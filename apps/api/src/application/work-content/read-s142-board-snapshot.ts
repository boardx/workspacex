import { createHash } from "node:crypto";
import { listTasks, type ListTasksDeps } from "../board/list-tasks";
import { resolveBoardProjectRole } from "../board/resolve-board-project-role";
import type { IdentityRepository } from "../identity/ports";
import type { OrgId } from "../../domain/org-id";

type Deps = Pick<ListTasksDeps, "db" | "tasks"> & {
  identity: Pick<IdentityRepository, "findOrgMembership" | "findProjectMembership">;
};

interface S142BoardSnapshotRequest {
  readonly actor: { readonly orgId: OrgId; readonly userId: string };
  readonly projectId: string;
  readonly now: Date;
}

/** Read the same task visibility as the product Board. The caller supplies authenticated actor
 * and server-bound project context. No workflow approval or origin ledger is inferred here.
 */
export async function readS142BoardSnapshot(deps: Deps, { actor, projectId, now }: S142BoardSnapshotRequest) {
  if (!actor.userId || !projectId || !Number.isFinite(now.getTime())) return { status: "unavailable" } as const;
  const { orgId, userId } = actor;
  const access = await resolveBoardProjectRole(deps.identity, orgId, userId, projectId);
  if (!access.ok) return { status: "unavailable" } as const;

  const { cards } = await listTasks(deps, {
    orgId, userId, projectId, scope: "project", now, role: access.role, groupId: access.groupId,
  });
  if (cards.some(card => card.projectId !== projectId) || new Set(cards.map(card => card.id)).size !== cards.length) {
    return { status: "unavailable" } as const;
  }

  const items = cards.map(({ id, title, status, ownerUserId, updatedAt }) => ({
    taskId: id, projectId, title, status, ownerUserId, updatedAt,
  })).sort((a, b) => a.taskId < b.taskId ? -1 : a.taskId > b.taskId ? 1 : 0);
  const sha256 = createHash("sha256").update(JSON.stringify([orgId, userId, projectId, items])).digest("hex");
  return {
    status: "read",
    source: { projectId, sha256, observedAt: now.toISOString(), originRefs: "unavailable" },
    items,
  } as const;
}
