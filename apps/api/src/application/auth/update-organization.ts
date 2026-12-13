/**
 * `updateOrganization` (#363 delta) -- edit organization profile (name / description / avatar commit),
 * **org admin only** (delta §2, consistent with `mutateTeam` precedent).
 *
 * ⚠ Description is plain text (delta §4② ruling): no markdown/HTML processing here; stored verbatim.
 */
import { OrgAdminError } from "./org-invite-errors";
import type { OrgId } from "../../domain/org-id";
import type { OrgProfile, OrgProfileRepository, UpdateOrganizationInput } from "./org-profile-ports";

export interface UpdateOrganizationDeps {
  readonly repo: OrgProfileRepository;
}

export interface UpdateOrganizationUseCaseInput extends UpdateOrganizationInput {
  readonly orgId: OrgId;
  readonly actorOrgRole: string;
}

export async function updateOrganization(
  deps: UpdateOrganizationDeps,
  input: UpdateOrganizationUseCaseInput,
): Promise<OrgProfile> {
  if (input.actorOrgRole !== "admin") throw new OrgAdminError("PROJECT_ROLE_INSUFFICIENT");

  const result = await deps.repo.updateOrganization(input.orgId, {
    name: input.name,
    description: input.description,
    avatarArtifactId: input.avatarArtifactId,
  });
  if (!result.ok) throw new OrgAdminError("AVATAR_ARTIFACT_NOT_OWNED");
  return result.profile;
}
