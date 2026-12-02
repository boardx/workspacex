import * as auth from "@repo/contracts/auth";
import * as identity from "@repo/contracts/identity";
import type { z } from "zod";
import { apiRequest } from "./api-client";

export type ResolvedIdentity = z.infer<typeof identity.operations.resolveIdentity.out>;

export async function resolveIdentity(orgId: string, sessionToken: string, includeSessionOrg = false): Promise<ResolvedIdentity> {
  return apiRequest<ResolvedIdentity>(identity.operations.resolveIdentity.path, {
    query: { orgId, includeSessionOrg: includeSessionOrg ? "true" : undefined },
    sessionToken,
  });
}

/**
 * Organization switching must use the auth operation: it updates the bearer session's
 * currentOrgId and delegates identity context clearing server-side. The identity endpoint is
 * then read once to obtain the new role/context; no second switching semantic is introduced.
 */
export async function switchCurrentOrganization(
  toOrgId: string,
  sessionToken: string,
): Promise<ResolvedIdentity> {
  await apiRequest(auth.operations.switchOrgAtLogin.path, {
    method: "POST",
    body: { toOrgId },
    sessionToken,
  });
  const resolved = await resolveIdentity(toOrgId, sessionToken, true);
  if (resolved.sessionOrgId !== undefined && resolved.sessionOrgId !== toOrgId) {
    throw new Error("session_organization_changed");
  }
  return resolved;
}

export async function createOrganizationRequest(orgName: string, requestId: string, sessionToken: string) {
  return apiRequest<{ orgId: string; orgName: string }>(auth.operations.createOrganization.path, {
    method: "POST", body: { orgName, requestId }, sessionToken,
  });
}
