/**
 * Project Hub B3-T5 (#4499) -- single redaction rule for observers reading project evidence.
 *
 * `usecases.md` forbids observers from viewing raw transcripts and private chat. Evidence
 * items (`ProjectEvidenceItem`) normalize six source types into speaker + excerpt + locator;
 * `speakerLabel` and the full `excerpt` (<= 280 chars) are redacted for observers, while
 * `locator` and material titles remain visible.
 *
 * ## Wiring (`list-project-evidence.ts` / `get-project-evidence.ts`)
 *
 * Use cases map items once after `authorize()` returns `decision`:
 * `items.map((it) => redactEvidenceForRole(it, decision.projectLayer?.role ?? null))`.
 * Keeping the rule here avoids duplicating `role === "observer"` branches across use cases.
 *
 * ## Pure function in `domain/`
 *
 * No DB or authorization I/O — directly unit-tested in `tests/project/evidence-redaction.test.ts`.
 */
import type { projectEvidence as C } from "@repo/contracts";
import type { z } from "zod";
import type { ProjectRole } from "../identity/roles";

export type ProjectEvidenceItem = z.infer<typeof C.ProjectEvidenceItem>;

/** Maximum visible excerpt length for observers (Unicode code points, not UTF-16 units). */
export const OBSERVER_EXCERPT_LIMIT = 80;

/** Truncation ellipsis (U+2026), consistent with UI truncation. */
export const EXCERPT_ELLIPSIS = "…";

/**
 * Redacts an evidence item for observers: clears `speakerLabel` to `null` and truncates
 * `excerpt` to `OBSERVER_EXCERPT_LIMIT` code points plus ellipsis; `locator` and other fields
 * are unchanged. Non-observers return the same object reference without copying.
 *
 * ⚠ Exactly 80 code points is NOT truncated — ellipsis only appears when text was actually hidden.
 */
export function redactEvidenceForRole(item: ProjectEvidenceItem, role: ProjectRole | null): ProjectEvidenceItem {
  if (role !== "observer") return item;
  return {
    ...item,
    speakerLabel: null,
    excerpt: truncateExcerpt(item.excerpt),
  };
}

function truncateExcerpt(excerpt: string): string {
  const chars = Array.from(excerpt);
  if (chars.length <= OBSERVER_EXCERPT_LIMIT) return excerpt;
  return chars.slice(0, OBSERVER_EXCERPT_LIMIT).join("") + EXCERPT_ELLIPSIS;
}
