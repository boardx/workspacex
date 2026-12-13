/**
 * Two outbound ports for the `files` bundle — **phase-01 contract-first stubs** (F47).
 *
 * The contract itself lives in `OUTBOUND_PORTS` in `files.ts` (**single source of truth**). This
 * file contains only two things:
 *   1. Stub implementations defining behavior before phase-02's 09-kg / 10-report land;
 *   2. `PHASE_02_OUT_OF_SCOPE` — explicit registry of what this feature intentionally does not do.
 *
 * ## Why stubs throw `CascadeTargetUnavailableError` instead of `new Error("not implemented")`
 * An untyped error would be indistinguishable from an unexpected crash in `requestDeletion`'s
 * six-category cascade orchestrator, making "09-kg not yet deployed" look identical to "09-kg
 * crashed" on the deletion receipt. Throwing the declared contract error
 * `CASCADE_TARGET_UNAVAILABLE` (with port name and provider) lets the orchestrator mark item #5
 * `failed`, trigger `DELETION_PARTIAL_FAILURE`, and withhold the receipt (N-17) — "fail red rather
 * than fake green".
 *
 * ## Stubs must NEVER return success
 * A stub returning `{ invalidatedEdgeIds: [] }` would mark item #5 `ok` and issue a receipt while
 * edges still exist in the graph — byte-for-byte identical to genuinely having no related edges
 * (`files.KNOWN_CONTRACT_GAPS.FS13`).
 */
import { z } from "zod";
import { OUTBOUND_PORTS, type OutboundPortName } from "./files";

/**
 * Call signature for an outbound port. Contract shapes are governed by `OUTBOUND_PORTS[port].in/out`;
 * this only specifies an async call that may fail.
 *
 * WARNING: Intentionally typed with `unknown` so contract tests never couple to a concrete
 * implementation type at compile time.
 */
export type OutboundPortImpl = (input: unknown) => Promise<unknown>;

/**
 * Port unavailable. **Declared contract failure**, not an unexpected crash.
 *
 * WARNING: `code` is `CASCADE_TARGET_UNAVAILABLE` from `files.FilesError`; `port` tells callers
 * which cascade category did not complete (`usecases.md`).
 */
export class CascadeTargetUnavailableError extends Error {
  readonly code = "CASCADE_TARGET_UNAVAILABLE" as const;
  constructor(
    readonly port: OutboundPortName,
    readonly providedBy: string,
  ) {
    super(`outbound port \`${port}\` is not implemented in phase-01; provided by ${providedBy}`);
    this.name = "CascadeTargetUnavailableError";
  }
}

/**
 * Input violates the contract. **Distinct from port unavailability** — the former is a caller bug,
 * the latter is a missing external dependency.
 */
export class PortInputInvalidError extends Error {
  readonly code = "PORT_INPUT_INVALID" as const;
  constructor(
    readonly port: OutboundPortName,
    readonly issues: readonly string[],
  ) {
    super(`invalid input for outbound port \`${port}\`: ${issues.join("; ")}`);
    this.name = "PortInputInvalidError";
  }
}

/** Input validation gate run by every implementation (stub or real). `in` is strict, rejecting extra keys. */
export function assertPortInput(port: OutboundPortName, input: unknown): void {
  const schema = OUTBOUND_PORTS[port].in as z.ZodTypeAny;
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    throw new PortInputInvalidError(port, parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`));
  }
}

/**
 * Phase-01 stub implementation.
 *
 * WARNING: **Idempotent** — stateless, so identical inputs always yield the same result (asserted
 * by contract tests because `retryCascade` depends on it).
 * WARNING: Validation runs **before** the unavailable error so invalid caller inputs fail with
 * `PORT_INPUT_INVALID` now rather than suddenly changing error codes when real providers launch.
 */
export function createPhase01Stub(port: OutboundPortName): OutboundPortImpl {
  const { providedBy } = OUTBOUND_PORTS[port];
  return async (input: unknown) => {
    assertPortInput(port, input);
    throw new CascadeTargetUnavailableError(port, providedBy);
  };
}

/** Instantiated stubs for both ports. Names derive from `OUTBOUND_PORTS` without duplication. */
export const phase01OutboundStubs: Record<OutboundPortName, OutboundPortImpl> = {
  invalidateOntologyEdges: createPhase01Stub("invalidateOntologyEdges"),
  annotateWithdrawnEvidence: createPhase01Stub("annotateWithdrawnEvidence"),
};

/**
 * **Explicit registry of work intentionally out of scope for this feature.**
 *
 * Listed here (instead of buried in commit messages) and asserted by
 * `tests/files/outbound-port-conformance.ts` to be non-empty with each entry naming a port or gap.
 */
export const PHASE_02_OUT_OF_SCOPE = {
  /** 09-kg side: identifying related edges, write transaction setting `status=invalidated`, and orphan-node reclamation. */
  KG_EDGE_INVALIDATION_BODY:
    "09-kg (phase-02) owns: which edges count as related, the write transaction setting status=invalidated, and orphan-node reclamation (uc-17-2 line 99). F47 defines only the call shape",
  /** 10-report / 13-deliv side: persisting paragraph annotations, internal-only visibility, and notifying the approver. */
  REPORT_SEGMENT_ANNOTATION_BODY:
    "10-report / 13-deliv (phase-02) owns: persisting the 「证据已撤回」 annotation, its internal-only visibility, and delivering the approver notification. D-19's 「对外不自动改写，需人工确认后替换」 is a downstream workflow, not part of this port",
  /** Whether this is the same operation as phase-00 `artifact.markEvidenceWithdrawn` — to be ruled in coherence review. */
  DUPLICATE_WITH_MARK_EVIDENCE_WITHDRAWN:
    "coverage C-3 / files.KNOWN_CONTRACT_GAPS.FS11: annotateWithdrawnEvidence and the SIGNED artifact.markEvidenceWithdrawn are shape-alike. F47 does NOT rule whether they are the same operation — ruling it would either delete a signed operation or create the N-th duplicate fact. Left红, not silently merged",
  /** `out` cannot distinguish "no related edges" from "did nothing" — see FS13; no ad-hoc field invented here. */
  EMPTY_RESULT_AMBIGUITY:
    "files.KNOWN_CONTRACT_GAPS.FS13: an empty result set is indistinguishable from a no-op. Resolving it means adding a field to 09-kg's response shape, which is phase-02's design",
  /** The six-category cascade orchestrator (`CascadeInvalidator`) belongs to T86/F46, not this feature. */
  CASCADE_ORCHESTRATION:
    "the CascadeInvalidator that calls these ports and maps failures onto DELETION_PARTIAL_FAILURE belongs to F45 (phase-01 deletion propagation, uc-22-4 T86), not to F47",
} as const;

/** Every entry must name a port or a registered gap ID — asserted by contract tests. */
export const PHASE_02_OUT_OF_SCOPE_KEYS = Object.keys(PHASE_02_OUT_OF_SCOPE) as (keyof typeof PHASE_02_OUT_OF_SCOPE)[];
