/**
 * F114 -- pure rules for landing chat outputs as artifacts (chat bundle `domain.md` group F,
 * uc-8-3 UC-20 / I-33 / I-37).
 *
 * ## Scope
 *
 * Actual versioning (object storage, `artifact_versions`, three-mode transitions) lives in
 * phase-00 `artifact` (F04/F05/F06) and is not re-implemented here (D-38). This file decides:
 *   1. `hasSource`: whether citations are attached (`citationCount > 0`), single source for I-37.
 *   2. Mode eligibility given current evidence:
 *      - I-33: any mode other than `draft` requires non-empty provenance (`citationCount > 0`).
 *      - V4d: `pinned` additionally requires 100% locatable citations; otherwise only `draft`.
 *
 * ## Why reject instead of silently downgrading to `draft`
 *
 * `usecases.md` models both as errors (`MISSING_PROVENANCE_BACKLINK` /
 * `CITATION_UNRESOLVABLE_REQUIRES_DRAFT`). Silently downgrading a `pinned` request to `draft`
 * under 200 OK would violate R4 E1 ("failures must not be presented as success").
 */

export type LandingModeName = "draft" | "live" | "pinned";

export interface LandingRequest {
  readonly requestedMode: LandingModeName;
  /** Number of citations attached to this message. */
  readonly citationCount: number;
  /** Only evaluated when `requestedMode === "pinned"` (see check order below). */
  readonly allCitationsLocatable: boolean;
}

export type LandingVerdict =
  | { readonly kind: "ok"; readonly mode: LandingModeName; readonly hasSource: boolean }
  /** I-33 / AC3: ungrounded conclusions cannot land as `live`/`pinned` — must explicitly use `draft`. */
  | { readonly kind: "missing-provenance-backlink" }
  /** V4d: citations exist but at least one is unlocatable — `pinned` rejected; use `draft`. */
  | { readonly kind: "citation-unresolvable-requires-draft" };

/** Single source of truth for I-37: whether this conclusion has attached citations. */
export function hasSource(citationCount: number): boolean {
  return citationCount > 0;
}

export function decideLanding(req: LandingRequest): LandingVerdict {
  const grounded = hasSource(req.citationCount);

  if (req.requestedMode !== "draft" && !grounded) {
    return { kind: "missing-provenance-backlink" };
  }
  if (req.requestedMode === "pinned" && !req.allCitationsLocatable) {
    return { kind: "citation-unresolvable-requires-draft" };
  }
  return { kind: "ok", mode: req.requestedMode, hasSource: grounded };
}

/**
 * I-34: all four downstream citation uses require `mode === "pinned"`.
 * Sole predicate used by `check-downstream-eligibility.ts`.
 */
export function isEligibleForDownstream(mode: LandingModeName): boolean {
  return mode === "pinned";
}
