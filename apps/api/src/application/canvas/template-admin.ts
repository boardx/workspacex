import { canMutateCapabilities } from "../../domain/identity/capability-listing";
import { isPlatformOwned, type OrgId } from "../../domain/org-id";
import type { IdentityRepository, OrgMembershipRow } from "../identity/ports";
import { isRequestorPlatformOperator } from "../system/platform-operator-check";
import { CanvasError } from "./errors";

export type CanvasTemplateAdminDeps =
  | { readonly operator: Parameters<typeof isRequestorPlatformOperator>[0] }
  | { readonly backfill: IdentityRepository };

/**
 * The platform library is independent of the operator's current organization.
 * Only offline seed scripts get the backfill dependency. A request cannot select
 * that path or supply the destination tenant, actor or team.
 */
export async function requireTemplateAdmin(
  deps: CanvasTemplateAdminDeps,
  input: { readonly userId: string; readonly orgId: OrgId },
): Promise<OrgMembershipRow> {
  try {
    if ("operator" in deps) {
      if (isPlatformOwned(input.orgId) && await isRequestorPlatformOperator(deps.operator, input.userId)) {
        // Effective scope for capability disclosure only. Never add an org membership.
        return { orgRole: "admin", teamId: null };
      }
    } else {
      const member = await deps.backfill.findOrgMembership(input.userId, input.orgId);
      if (member && canMutateCapabilities(member.orgRole)) return member;
    }
  } catch {
    throw new CanvasError("DEPENDENCY_UNAVAILABLE");
  }
  throw new CanvasError("ROLE_INSUFFICIENT");
}

/**
 * 读路径的前置判定：必须是本组织成员。
 *
 * 普通列表保留 NO_PROJECT_ROLE，管理列表的准入失败返回 ROLE_INSUFFICIENT。
 */
export async function requireOrgMember(
  deps: { readonly identity: IdentityRepository },
  input: { readonly userId: string; readonly orgId: OrgId },
): Promise<OrgMembershipRow> {
  let membership: OrgMembershipRow | null;
  try {
    membership = await deps.identity.findOrgMembership(input.userId, input.orgId);
  } catch {
    throw new CanvasError("DEPENDENCY_UNAVAILABLE");
  }
  if (membership === null) throw new CanvasError("NO_PROJECT_ROLE");
  return membership;
}
