import type { OrgId } from "../../domain/org-id";
import { visibleThread, type KnowledgeReadDeps } from "../knowledge-graph/read-thread-knowledge";
import type { ProjectSourceReader } from "./project-source-reader";

interface Source {
  readonly artifactId: string;
  readonly versionId: string;
  readonly sha256: string;
}

interface Input {
  readonly orgId: OrgId;
  readonly userId: string;
  readonly projectId: string;
  readonly threadId: string;
  readonly sources: readonly Source[];
}

type Status = "project-upload-sources-current" | "rejected-precheck";

/** Read-side portion of W006 P2 for project uploads; callers still require a trusted G1 receipt and a staging effect. */
export async function precheckW006ProjectUploads(
  deps: KnowledgeReadDeps & { readonly projectSources: ProjectSourceReader },
  input: Input,
): Promise<{ readonly status: Status; readonly writes: false }> {
  const rejected = { status: "rejected-precheck", writes: false } as const;
  const { orgId, userId, projectId, threadId, sources } = input;
  if (!projectId || !threadId || !sources.length || sources.length > 50 ||
      new Set(sources.map(source => source.versionId)).size !== sources.length ||
      new Set(sources.map(source => source.artifactId)).size !== sources.length ||
      sources.some(source => !source.artifactId || !source.versionId || !/^[a-f0-9]{64}$/.test(source.sha256))) return rejected;

  try {
    const thread = await visibleThread(deps, { orgId, userId }, threadId);
    if (thread.facts.projectId !== projectId) return rejected;
    if (thread.facts.createdBy !== userId) {
      const membership = await deps.repo.findProjectMembership(userId, projectId, orgId);
      if (membership?.projectRole !== "facilitator") return rejected;
    }

    const expectedByVersion = new Map(sources.map(source => [source.versionId, source]));
    const observed = await deps.projectSources.read(
      orgId, userId, projectId, sources.map(source => ({ versionId: source.versionId, expectedSha256: source.sha256 })),
      { requireCurrentSources: true },
    );
    if (observed.length !== sources.length || new Set(observed.map(source => source.versionId)).size !== sources.length ||
        observed.some(source => {
          const expected = expectedByVersion.get(source.versionId);
          return !expected || expected.artifactId !== source.artifactId || expected.sha256 !== source.contentHash;
        })) return rejected;
    return { status: "project-upload-sources-current", writes: false };
  } catch {
    return rejected;
  }
}
