import { project } from "@repo/contracts";
import { deriveReadOnlyReason } from "../../domain/project/readonly-reason";
import type { ProjectKind } from "../../domain/project/create-project-rules";
import type { OrgId } from "../../domain/org-id";
import type { IdentityRepository } from "../identity/ports";
import { ProjectError } from "./errors";
import type { ProjectListRepository, ProjectListRow } from "./ports";

export interface ListProjectsDeps {
  /** ⚠ `ProjectListRepository`, not `ProjectRepository` -- see the comment in `ports.ts`:
   *  each repo's `lint-permission-paths` exemption only holds in its own file. */
  readonly repo: ProjectListRepository;
  readonly identity: IdentityRepository;
}

export interface ListProjectsInput {
  readonly includeAidtCover?: boolean;
  readonly orgId: OrgId;
  readonly actorId: string;
}

export interface ProjectListItemOutput {
  readonly aidtCover?: string;
  readonly members?: ProjectListRow["members"];
  readonly id: string;
  readonly name: string;
  readonly kind: ProjectKind;
  readonly status: "active" | "archived";
  readonly readOnlyReason: "archived" | "org-disabled" | null;
  readonly tags: readonly string[];
}

export type ListProjectsOutput = readonly ProjectListItemOutput[];

function toItem(row: ProjectListRow, includeAidtCover: boolean): ProjectListItemOutput {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind,
    status: row.status,
    readOnlyReason: deriveReadOnlyReason({ projectStatus: row.status, orgStatus: row.orgStatus }),
    tags: row.tags,
    ...(includeAidtCover && row.kind === "general" && row.tags.includes(project.PROJECT_CREATION_PROFILE_TAGS.aidt) && row.aidtCover
      ? { aidtCover: row.aidtCover } : {}),
    ...(row.members ? { members: row.members } : {}),
  };
}

export async function listProjects(
  deps: ListProjectsDeps,
  input: ListProjectsInput,
): Promise<ListProjectsOutput> {
  let membership: Awaited<ReturnType<IdentityRepository["findOrgMembership"]>>;
  try {
    membership = await deps.identity.findOrgMembership(input.actorId, input.orgId);
  } catch {
    // ⚠ When the authz service is unavailable, **always deny, never fail-open** -- same discipline as `createProject`
    //   (`AUTH_SERVICE_UNAVAILABLE` is the **only** error code in this operation's contract).
    throw new ProjectError("AUTH_SERVICE_UNAVAILABLE");
  }

  if (!membership) return [];

  const rows = [...await deps.repo.listForActor(input)];
  rows.sort((a, b) => {
    const aTime = a.updatedAt?.getTime() ?? Number.NEGATIVE_INFINITY;
    const bTime = b.updatedAt?.getTime() ?? Number.NEGATIVE_INFINITY;
    if (aTime !== bTime) return aTime > bTime ? -1 : 1;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
  return rows.map(row => toItem(row, input.includeAidtCover === true));
}
