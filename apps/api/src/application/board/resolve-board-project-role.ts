import type { OrgId } from "../../domain/org-id";
import type { IdentityRepository } from "../identity/ports";

export async function resolveBoardProjectRole(
  identity: Pick<IdentityRepository, "findOrgMembership" | "findProjectMembership">,
  orgId: OrgId,
  userId: string,
  projectId: string,
) {
  const [org, membership] = await Promise.all([
    identity.findOrgMembership(userId, orgId),
    identity.findProjectMembership(userId, projectId, orgId),
  ]);
  if (!membership) return { ok: false, code: "NO_PROJECT_ROLE" } as const;
  if (membership.projectRole === "observer") {
    return { ok: false, code: "OBSERVER_CANNOT_VIEW_BOARD" } as const;
  }
  const privileged = membership.projectRole === "facilitator" || org?.orgRole === "admin" || org?.orgRole === "lead";
  return {
    ok: true,
    role: privileged ? "org-wide-admin" as const : membership.projectRole,
    groupId: membership.groupId,
  } as const;
}
