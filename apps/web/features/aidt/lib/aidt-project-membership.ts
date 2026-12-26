import { project } from "@repo/contracts";
import { apiRequest } from "@/lib/api-client";
import type { NonWorkshopMemberEntry } from "@/lib/live-project-collaborators";
import { isAidtModuleEnabled } from "./aidt-module-config";

export type AidtProjectMembership = {
  role: NonWorkshopMemberEntry["role"] | "admin";
  members: readonly NonWorkshopMemberEntry[];
};

/** The normal Project list includes organization-managed containers. Only its real roster
 * establishes membership in an AIDT learning group; this adapter never grants permissions. */
export async function readAidtProjectMembership(projectId: string, userId: string, sessionToken: string, signal?: AbortSignal): Promise<AidtProjectMembership | null> {
  if (!isAidtModuleEnabled() || !projectId || !userId || !sessionToken || signal?.aborted) throw new Error("AIDT_MEMBERSHIP_CONTEXT_UNAVAILABLE");
  const operation = project.operations.listNonWorkshopMembers;
  const response = operation.out.parse(await apiRequest<unknown>(operation.path.replace(":projectId", encodeURIComponent(projectId)), { method: "GET", sessionToken, signal }));
  if (signal?.aborted) throw new Error("AIDT_MEMBERSHIP_CANCELLED");
  return resolveAidtMembership(response.members, userId);
}

export function resolveAidtMembership(members: AidtProjectMembership["members"], userId: string): AidtProjectMembership | null {
  const matches = members.filter((member) => member.userId === userId);
  if (matches.length > 1) throw new Error("AIDT_MEMBERSHIP_INCONSISTENT");
  const member = matches[0];
  if (!member) return null;
  return {
    role: member.role === "collaborator" && member.aidtAdmin ? "admin" : member.role,
    members,
  };
}
