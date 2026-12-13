/**
 * Failure surface for the `projectEvidence` bundle -- one class carrying a member of the contract
 * `projectEvidence.ProjectEvidenceReason`.
 *
 * Does not reuse `ProjectError`: its codes are the closed enum `project.ProjectReason`, whereas
 * `EVIDENCE_NOT_FOUND` is declared only in `projectEvidence` (contract header: every member must
 * appear in some operation's `err`). Two bundles, two enums, two classes; the interface layer maps
 * both to the same `{ reasonCode }` response shape.
 */
import type { projectEvidence as C } from "@repo/contracts";
import type { z } from "zod";

export type ProjectEvidenceReasonCode = z.infer<typeof C.ProjectEvidenceReason>;

export class ProjectEvidenceError extends Error {
  readonly reasonCode: ProjectEvidenceReasonCode;

  constructor(reasonCode: ProjectEvidenceReasonCode) {
    // Message goes to logs only (`lint-error-leak` forbids reading `.message` in the interface layer).
    super(reasonCode);
    this.reasonCode = reasonCode;
    this.name = "ProjectEvidenceError";
  }
}
