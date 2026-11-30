import { z } from "zod";
import type { DesignCommentRepositoryFactory } from "../design-workbench/design-comments";
import type { DesignProjectRepositoryFactory } from "../design-workbench/project-ports";
import type { GetContentInstanceOutputDeps } from "./get-content-instance-output";
import { resolveNativePrdReference } from "./resolve-native-prd-reference";

const id = z.string().min(1).max(160);
const reference = z.object({
  prd: z.object({ documentId: id, versionId: id }).strict(),
  design: z.object({ designProjectId: id, prototypeVersionId: id }).strict(),
}).strict();

interface S076SourceDeps {
  readonly prd: GetContentInstanceOutputDeps;
  readonly projects: DesignProjectRepositoryFactory;
  readonly comments: DesignCommentRepositoryFactory;
}

export class S076SourceUnavailableError extends Error {
  readonly code = "S076_SOURCE_UNAVAILABLE";
  constructor() {
    super("S076_SOURCE_UNAVAILABLE");
    this.name = "S076SourceUnavailableError";
  }
}

/** Session identity and trigger references must come from an already-authorized W030 instance.
 *  This builds read-only source material. Design visibility follows the existing member/org model.
 */
export async function resolveS076Source(
  deps: S076SourceDeps,
  actor: { readonly orgId: string; readonly userId: string },
  rawReference: unknown,
) {
  const parsed = reference.safeParse(rawReference);
  if (!parsed.success || !actor.orgId || !actor.userId) throw new S076SourceUnavailableError();

  const { prd, design } = parsed.data;
  try {
    const source = await resolveNativePrdReference(deps.prd, actor.orgId, actor.userId, prd);
    if (source.approval?.status !== "approved_current") throw new S076SourceUnavailableError();

    const projects = deps.projects.forOrg(actor.orgId);
    const version = await projects.getVersion(design.designProjectId, design.prototypeVersionId);
    if (version?.projectId !== design.designProjectId || version.id !== design.prototypeVersionId) {
      throw new S076SourceUnavailableError();
    }

    const comments = await deps.comments.forOrg(actor.orgId).listComments(design.designProjectId);
    if (comments.some(comment => comment.projectId !== design.designProjectId)) {
      throw new S076SourceUnavailableError();
    }

    return {
      mode: "read-only-native-source" as const,
      prd: source,
      design: {
        reference: design,
        version,
        currentProjectComments: comments.map(({ id, nodeId, frameIndex, text, resolved }) => ({
          id, nodeId, frameIndex, text, resolved,
        })),
      },
    };
  } catch {
    throw new S076SourceUnavailableError();
  }
}
