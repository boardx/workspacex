/**
 * Project Hub B3-T1 (#4495) `listProjectEvidence` -- A project's evidence library (normalized units across 6 source types).
 *
 * Authorization mirrors `list-project-resources.ts`: `authorize(read.published)` on the project itself;
 * any project member (including observers) may read. Denials pass through by `decision.reasonCode`
 * (`ADMIN_NOT_SUPERUSER` has no slot in contract `err` and folds into `NO_PROJECT_ROLE`); auth service
 * outage ⇒ `AUTH_SERVICE_UNAVAILABLE` (fail closed). Missing container and "no role" are externally indistinguishable.
 *
 * Content is unwrapped via `discloseDecided()` -- the repository only returns `Guarded<T>`, making a
 * forgotten auth check a type error rather than an oversight.
 *
 * ⚠ Observer redaction (`speakerLabel` / `excerpt`) lands in B3-T5; in this slice observers and members see the same view.
 */
import { authorize, type AuthorizeDeps } from "../identity/authorize";
import type { OrgId } from "../../domain/org-id";
import type { PermissionDecision } from "../../domain/identity/permission-decision";
import { discloseDecided, isDisclosed } from "../security/permission-filter";
import { redactEvidenceForRole } from "../../domain/project/evidence-redaction";
import { ProjectEvidenceError } from "./evidence-errors";
import type { ProjectEvidenceListFilter, ProjectEvidencePage, ProjectEvidencePort } from "./project-evidence-ports";

/** Same literal as `PROJECT_RESOURCE_READ_ACTION`: asks the same question (can you view this project). */
export const PROJECT_EVIDENCE_READ_ACTION = "read.published";
/** Contract `limit` is optional; default to this (cap of 200 is enforced by the contract). */
export const PROJECT_EVIDENCE_DEFAULT_LIMIT = 50;

export interface ProjectEvidenceDeps {
  readonly auth: AuthorizeDeps;
  readonly evidence: ProjectEvidencePort;
}

export interface ProjectEvidenceViewer {
  readonly userId: string;
  readonly orgId: OrgId;
  readonly projectId: string;
}

export interface ListProjectEvidenceInput extends ProjectEvidenceViewer {
  readonly sourceKind?: ProjectEvidenceListFilter["sourceKind"];
  readonly includeRevoked?: boolean;
  readonly limit?: number;
  readonly cursor?: string;
}

/** Shared project-membership gate for both read use cases; throws `ProjectEvidenceError` and returns the decision for disclosure. */
export async function authorizeProjectEvidenceAccess(
  deps: ProjectEvidenceDeps,
  input: ProjectEvidenceViewer,
): Promise<PermissionDecision> {
  let decision: PermissionDecision;
  try {
    decision = await authorize(deps.auth, {
      userId: input.userId,
      orgId: input.orgId,
      projectId: input.projectId,
      object: { kind: "project", id: input.projectId },
      action: PROJECT_EVIDENCE_READ_ACTION,
    });
  } catch {
    throw new ProjectEvidenceError("AUTH_SERVICE_UNAVAILABLE");
  }
  if (!decision.allowed) throw new ProjectEvidenceError("NO_PROJECT_ROLE");
  return decision;
}

export async function listProjectEvidence(deps: ProjectEvidenceDeps, input: ListProjectEvidenceInput): Promise<ProjectEvidencePage> {
  const decision = await authorizeProjectEvidenceAccess(deps, input);
  const filter: ProjectEvidenceListFilter = {
    limit: input.limit ?? PROJECT_EVIDENCE_DEFAULT_LIMIT,
    ...(input.sourceKind !== undefined ? { sourceKind: input.sourceKind } : {}),
    ...(input.includeRevoked !== undefined ? { includeRevoked: input.includeRevoked } : {}),
    ...(input.cursor !== undefined ? { cursor: input.cursor } : {}),
  };
  const guarded = await deps.evidence.list(input.orgId, input.projectId, filter);
  const d = discloseDecided(guarded, decision);
  // Already threw on `!allowed` above; theoretically unreachable, but fail closed if ever reached.
  if (!isDisclosed(d)) throw new ProjectEvidenceError("NO_PROJECT_ROLE");
  // Missing container ⇒ same error code as "no role" (see `permission-decision.ts` header).
  if (d.payload === null) throw new ProjectEvidenceError("NO_PROJECT_ROLE");
  // B3-T5 (#4499): Redact evidence for observers (blank speaker, truncated excerpt); rules live solely in `domain/project/evidence-redaction.ts`.
  const role = decision.projectLayer?.role ?? null;
  return { ...d.payload, items: d.payload.items.map((it) => redactEvidenceForRole(it, role)) };
}
