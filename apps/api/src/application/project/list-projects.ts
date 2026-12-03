import { deriveReadOnlyReason } from "../../domain/project/readonly-reason";
import type { ProjectKind } from "../../domain/project/create-project-rules";
import type { OrgId } from "../../domain/org-id";
import type { IdentityRepository } from "../identity/ports";
import { ProjectError } from "./errors";
import type { ProjectListRepository, ProjectListRow } from "./ports";

export interface ListProjectsDeps {
  /** ⚠ `ProjectListRepository`，不是 `ProjectRepository`——见 `ports.ts` 上那条注释：
   *  两个仓储各自的 `lint-permission-paths` 豁免只在各自文件里成立。 */
  readonly repo: ProjectListRepository;
  readonly identity: IdentityRepository;
}

export interface ListProjectsInput {
  readonly orgId: OrgId;
  readonly actorId: string;
}

export interface ProjectListItemOutput {
  readonly members?: ProjectListRow["members"];
  readonly id: string;
  readonly name: string;
  readonly kind: ProjectKind;
  readonly status: "active" | "archived";
  readonly readOnlyReason: "archived" | "org-disabled" | null;
  readonly tags: readonly string[];
}

export type ListProjectsOutput = readonly ProjectListItemOutput[];

function toItem(row: ProjectListRow): ProjectListItemOutput {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind,
    status: row.status,
    readOnlyReason: deriveReadOnlyReason({ projectStatus: row.status, orgStatus: row.orgStatus }),
    tags: row.tags,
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
    // ⚠ 判定服务不可用**一律拒绝，不得降级放行**——与 `createProject` 同一条纪律
    //   （`AUTH_SERVICE_UNAVAILABLE` 是本操作契约里**唯一**的失败码）。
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
  return rows.map(toItem);
}
