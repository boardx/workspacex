/**
 * Project Hub B3-T1 (#4495) `getProjectEvidence` -- single-evidence backlink (jumping from a
 * conclusion's evidence anchor back to raw source material).
 *
 * Same gate as `listProjectEvidence` (members including observers can read; non-member / missing
 * container ⇒ `NO_PROJECT_ROLE`).
 * Evidence not found or not belonging to this project ⇒ same `EVIDENCE_NOT_FOUND` -- never leaks
 * the existence of an id in another project.
 * Revoked units are still returned (anchors still point to them; UI marks them as `revoked`).
 */
import { discloseDecided, isDisclosed } from "../security/permission-filter";
import { redactEvidenceForRole } from "../../domain/project/evidence-redaction";
import { ProjectEvidenceError } from "./evidence-errors";
import { authorizeProjectEvidenceAccess, type ProjectEvidenceDeps, type ProjectEvidenceViewer } from "./list-project-evidence";
import type { ProjectEvidenceRow } from "./project-evidence-ports";

export interface GetProjectEvidenceInput extends ProjectEvidenceViewer {
  readonly evidenceId: string;
}

export async function getProjectEvidence(deps: ProjectEvidenceDeps, input: GetProjectEvidenceInput): Promise<ProjectEvidenceRow> {
  const decision = await authorizeProjectEvidenceAccess(deps, input);
  const guarded = await deps.evidence.find(input.orgId, input.projectId, input.evidenceId);
  const d = discloseDecided(guarded, decision);
  if (!isDisclosed(d)) throw new ProjectEvidenceError("NO_PROJECT_ROLE");
  if (d.payload === null) throw new ProjectEvidenceError("EVIDENCE_NOT_FOUND");
  return redactEvidenceForRole(d.payload, decision.projectLayer?.role ?? null);
}
