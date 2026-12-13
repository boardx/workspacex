/**
 * Project Hub B3-T1 (#4495) -- shared shapes and two small helpers used by all four collectors.
 *
 * Collector contract: given the caller's project decision (`PermissionDecision` for `read.published` on `project:<id>`),
 * read the source and `upsert` each item into an evidence unit; if denied => write nothing and return all-zero `CollectResult`.
 * Collectors **do not authorize** -- authorization belongs to the use case (mount use case / B3-T2 graph ingestion), and
 * collectors only consume its decision.
 */
import type { PermissionDecision } from "../../../domain/identity/permission-decision";
import type { OrgId } from "../../../domain/org-id";
import { discloseDecided, isDisclosed, type Guarded } from "../../security/permission-filter";
import type { ProjectEvidencePort, UpsertEvidenceCommand } from "../project-evidence-ports";
import type { ProjectEvidenceSourcePort } from "./ports";

/** Upper length bound for contract `ProjectEvidenceItem.excerpt`. */
export const EVIDENCE_EXCERPT_MAX = 280;

export interface CollectorDeps {
  readonly sources: ProjectEvidenceSourcePort;
  readonly evidence: ProjectEvidencePort;
}

export interface CollectorInput {
  readonly orgId: OrgId;
  readonly projectId: string;
  /** Caller's permission decision for this project; `allowed: false` => collector silently skips collection. */
  readonly decision: PermissionDecision;
}

export interface CollectResult {
  /** Number of candidate items read (including empty-text items that were skipped). */
  readonly scanned: number;
  readonly created: number;
  readonly refreshed: number;
}

export const EMPTY_RESULT: CollectResult = { scanned: 0, created: 0, refreshed: 0 };

/** Compact into a readable excerpt: collapse whitespace, trim ends, truncate to max length. Empty => `""` (caller skips). */
export function clipExcerpt(text: string): string {
  const folded = text.replace(/\s+/g, " ").trim();
  return folded.length <= EVIDENCE_EXCERPT_MAX ? folded : `${folded.slice(0, EVIDENCE_EXCERPT_MAX - 1)}…`;
}

/** Denied ⇒ `null` (collector returns silently on this). */
export function disclosedOrNull<T>(guarded: Guarded<T>, decision: PermissionDecision): T | null {
  const d = discloseDecided(guarded, decision);
  return isDisclosed(d) ? d.payload : null;
}

/** Upsert item by item and accumulate count; skip items with empty excerpts (evidence without content is not evidence). */
export async function upsertAll(
  evidence: ProjectEvidencePort,
  commands: readonly UpsertEvidenceCommand[],
): Promise<CollectResult> {
  let created = 0;
  let refreshed = 0;
  let scanned = 0;
  for (const cmd of commands) {
    scanned += 1;
    if (cmd.excerpt === "") continue;
    const out = await evidence.upsert(cmd);
    if (out.created) created += 1;
    else refreshed += 1;
  }
  return { scanned, created, refreshed };
}

export function sumResults(parts: readonly CollectResult[]): CollectResult {
  return parts.reduce(
    (acc, p) => ({ scanned: acc.scanned + p.scanned, created: acc.created + p.created, refreshed: acc.refreshed + p.refreshed }),
    EMPTY_RESULT,
  );
}
