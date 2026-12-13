/**
 * Project Hub B3-T1 -- ports for evidence normalization (contract `projectEvidence`).
 *
 * Read side returns `Guarded<T>`: content can only be unwrapped via `discloseDecided()` after
 * the use case obtains an `authorize()` decision -- same as `project-resource-ports.ts`. Write
 * side `upsertEvidence` is for the ingestion pipeline (B3-T2) only: idempotent, one row per
 * `(orgId, sourceKind, sourceRef)`; `revokeBySource` marks the whole batch `revoked` when a
 * source is deleted or withdrawn.
 *
 * B3-T2's extractor calls `listForIngestion` for evidence "allowed into the project brain and
 * not yet ingested". Allowance is determined in the use case layer via
 * `project_ai_settings.allowed_sources` projected through `PROJECT_EVIDENCE_TO_AI_SOURCE`; the
 * repository only filters by `sourceKind`.
 */
import type { projectEvidence as C } from "@repo/contracts";
import type { z } from "zod";
import type { OrgId } from "../../domain/org-id";
import type { Guarded } from "../security/permission-filter";

export const PROJECT_EVIDENCE_REPOSITORY = Symbol("ProjectEvidenceRepository");

export type ProjectEvidenceSourceKind = z.infer<typeof C.ProjectEvidenceSourceKind>;
export type ProjectEvidenceRow = z.infer<typeof C.ProjectEvidenceItem>;

export interface ProjectEvidenceListFilter {
  readonly sourceKind?: ProjectEvidenceSourceKind;
  readonly includeRevoked?: boolean;
  readonly limit: number;
  readonly cursor?: string;
}

export interface ProjectEvidencePage {
  readonly items: readonly ProjectEvidenceRow[];
  readonly nextCursor: string | null;
  readonly countsBySource: Readonly<Record<ProjectEvidenceSourceKind, number>>;
}

export interface UpsertEvidenceCommand {
  readonly orgId: OrgId;
  readonly projectId: string;
  readonly sourceKind: ProjectEvidenceSourceKind;
  readonly resourceId: string;
  readonly sourceRef: string;
  readonly excerpt: string;
  readonly locator: ProjectEvidenceRow["locator"];
  readonly speakerLabel: string | null;
  readonly resourceTitle: string;
}

export interface ProjectEvidencePort {
  /** `null` = container does not exist (or not in this org); use case maps to NO_PROJECT_ROLE. */
  list(orgId: OrgId, projectId: string, filter: ProjectEvidenceListFilter): Promise<Guarded<ProjectEvidencePage | null>>;
  /** Nonexistent or does not belong to this project => `null` payload. */
  find(orgId: OrgId, projectId: string, evidenceId: string): Promise<Guarded<ProjectEvidenceRow | null>>;
  /** Idempotent write: returns the unit id (if already present, returns existing id and refreshes excerpt/locator). */
  upsert(cmd: UpsertEvidenceCommand): Promise<{ readonly id: string; readonly created: boolean }>;
  /** Source deleted/withdrawn: marks all units from the same source as revoked and returns the count. */
  revokeBySource(orgId: OrgId, sourceKind: ProjectEvidenceSourceKind, resourceId: string): Promise<number>;
  /**
   * B3-T2 ingestion query: evidence for a project in the given source kinds, not yet cited by
   * any claim and not revoked, ordered by creation time ascending, up to `limit` items.
   * Even though content goes to a model rather than human eyes, it is still tenant data --
   * still Guarded, disclosed by the ingestion use case after authorizing as the project principal.
   */
  listForIngestion(orgId: OrgId, projectId: string, sourceKinds: readonly ProjectEvidenceSourceKind[], limit: number): Promise<Guarded<readonly ProjectEvidenceRow[]>>;
}
