/**
 * `PublishAsset` (F137) -- `uc-23-4` R3 step 5 / R7 rules 1-2 / R9, domain I-5 / I-10 /
 * `PublishAsset`'s own contract comment.
 *
 * ## Three independent blockers -- omitting any one misses a path
 *
 * `GATE_NOT_PASSED` (I-5, `AssetGateStatusPort`; see its header for the 6 gates) ·
 * `GOVERNANCE_INCOMPLETE` (I-10, governance record never configured) ·
 * `PREFLIGHT_HAS_BLOCKING_ITEM` (preflight checklist still has a red blocking item). All three are
 * **three independent `if` checks, each triggerable and returning its own code**, never collapsed into
 * a generic "publish conditions not met".
 *
 * ⚠ **`GOVERNANCE_INCOMPLETE` and `PREFLIGHT_HAS_BLOCKING_ITEM` overlap on today's data shape**
 * (F136's preflight checklist is derived **entirely** from the 4 governance fields; `uc-23-5` trial-run
 * findings were deferred to phase-2 by Q-0 and are not yet wired in) -- for an asset with no governance,
 * both `assetGovernanceMissingFields` and `assetPreflightItems` report incomplete. To keep both codes
 * independently triggerable rather than shrugging that they go red together, each is pinned to a distinct predicate:
 *   1. `GOVERNANCE_INCOMPLETE` checks only "this asset has **never** been governed" (`governance.get()`
 *      returns `null`, matching `GetAssetGovernance`'s `null` semantics in `ports.ts`). The normal write
 *      path (`setAssetGovernance`) validates completeness before writing and cannot leave an incomplete row,
 *      so this code corresponds precisely to "never written".
 *   2. `PREFLIGHT_HAS_BLOCKING_ITEM` re-runs `assetPreflightItems` on an **existing** record. Today it is
 *      always green on normal flows, but it is not dead code: F136's checklist is a **derived view**, and
 *      once `uc-23-5` trial-run findings wire in, a fully governed asset can still carry a red item --
 *      anchoring the predicate to the persisted record now ensures the two codes are already separated.
 * That is why `publish-three-independent-blockers.test.ts` can test `GOVERNANCE_INCOMPLETE` (never
 * configured) and `PREFLIGHT_HAS_BLOCKING_ITEM` (bypassing `setAssetGovernance` via repository to seed
 * an existing record with cleared fields, simulating future trial-run blockers) independently.
 *
 * ## Audit (R9 / E6)
 *
 * Successful publish writes `asset-published`; `GATE_NOT_PASSED` denial also writes an audit entry
 * (`unauthorized-attempt`, following `reveal-contact.ts`: "denied attempts leave a trace") -- `uc-23-4` E6
 * requires "must reject and audit", not just on success. `GOVERNANCE_INCOMPLETE` /
 * `PREFLIGHT_HAS_BLOCKING_ITEM` denials do not emit extra audit events: both are incomplete caller setup
 * (not unauthorized attempts), and F136/F134 write paths are already the sole source of completeness checks.
 *
 * ## `reviewDueAt` (invariant)
 *
 * Delegated to `domain/asset/asset-review-clock.ts` (whose header explains why this is not a duplicate
 * "30 days" declaration of Q-7).
 *
 * ⚠ `mode: "staged"` (canary) semantics await Q-3: this use case accepts the parameter but **does not
 *   branch on it** -- direct and staged publish run the same logic; differentiating them would decide Q-3 for humans.
 *
 * ## `reviewClocks` (added in F138, starting point of `uc-23-6` R3 state machine)
 *
 * After publish succeeds, this function writes the newly computed `reviewDueAt` with `state: "active"` to
 * `ReviewClockRepository` -- the sole birth point of F138 `ReviewClock` records (no expirable clock exists
 * before publish). `reviewClocks` is an **optional dependency** so the three existing F137 test suites
 * (`publish-*.test.ts`) still compile and behave unchanged without rewriting their deps literals -- not
 * because clock creation is optional; the real composition root (`kernel.module.ts`) always provides it.
 */
import { assetGovernance as C } from "@repo/contracts";
import type { z } from "zod";
import { assetPreflightItems } from "../../domain/asset/asset-preflight";
import { GOVERNANCE_FIELDS, type AssetGovernanceDraft } from "../../domain/asset/asset-governance";
import { deriveReviewDueAt } from "../../domain/asset/asset-review-clock";
import type { OrgId } from "../../domain/org-id";
import type { Clock } from "../auth/ports";
import type { IdentityRepository } from "../identity/ports";
import type { ProvenanceWriter } from "../provenance/ports";
import type { AssetGateStatusPort, AssetGovernanceRepository, ReviewClockRepository } from "./ports";
import { AssetOrgScopeDeniedError } from "./get-asset-directory";
import { GovernanceIncompleteError } from "./set-asset-governance";

export type PublishAssetResult = z.infer<typeof C.operations.publishAsset.out>;

/** I-5: a landing-gate verdict for this asset is currently blocking. */
export class GateNotPassedError extends Error {
  readonly code = "GATE_NOT_PASSED" as const;
  constructor() {
    super("GATE_NOT_PASSED");
  }
}

/** The third independent blocker: the derived preflight checklist still has a red item. */
export class PreflightHasBlockingItemError extends Error {
  readonly code = "PREFLIGHT_HAS_BLOCKING_ITEM" as const;
  constructor(readonly blockingCount: number) {
    super(`PREFLIGHT_HAS_BLOCKING_ITEM: ${blockingCount}`);
  }
}

export interface PublishAssetDeps {
  readonly repo: Pick<IdentityRepository, "findOrgMembership">;
  readonly governance: AssetGovernanceRepository;
  readonly gates: AssetGateStatusPort;
  readonly provenance: ProvenanceWriter;
  readonly clock: Clock;
  /** F138 -- see file header. Optional so existing F137 deps literals keep compiling. */
  readonly reviewClocks?: ReviewClockRepository;
}

export interface PublishAssetInput {
  readonly userId: string;
  readonly orgId: OrgId;
  readonly assetKind: z.infer<typeof C.AssetKind>;
  readonly assetId: string;
  readonly mode: z.infer<typeof C.PublishMode>;
}

export async function publishAsset(
  deps: PublishAssetDeps,
  input: PublishAssetInput,
): Promise<PublishAssetResult> {
  const membership = await deps.repo.findOrgMembership(input.userId, input.orgId);
  if (membership === null) throw new AssetOrgScopeDeniedError();

  // ① GATE_NOT_PASSED (I-5) -- checked first because, per E6, a blocked-gate publish attempt
  // must ALSO be denied even if governance/preflight would otherwise be clean; it is refused
  // and audited regardless of the other two conditions' state.
  if (await deps.gates.hasBlockingGate(input.assetKind, input.assetId, input.orgId)) {
    await deps.provenance.append({
      orgId: input.orgId,
      type: "unauthorized-attempt",
      actorId: input.userId,
      target: { kind: "asset", id: input.assetId },
      detail: { action: "asset.publishAsset", reasonCode: "GATE_NOT_PASSED", assetKind: input.assetKind },
    });
    throw new GateNotPassedError();
  }

  // ② GOVERNANCE_INCOMPLETE (I-10) -- "never configured", see file header on why this is the
  // narrower judgement rather than re-running the missing-fields check on a record that, by
  // construction of the only write path (`setAssetGovernance`), cannot exist half-filled.
  const record = await deps.governance.get(input.assetKind, input.assetId, input.orgId);
  if (record === null) throw new GovernanceIncompleteError([...GOVERNANCE_FIELDS]);

  // ③ PREFLIGHT_HAS_BLOCKING_ITEM -- re-derived from whatever IS persisted, independent of ②'s
  // null check (see file header).
  const draft: AssetGovernanceDraft = {
    visibility: record.visibility,
    teamIds: [...record.teamIds],
    editableBy: [...record.editableBy],
    ownerId: record.ownerId,
    reviewCycle: record.reviewCycle,
  };
  const items = assetPreflightItems(draft);
  const blockingCount = items.filter((item) => item.blocking && !item.passed).length;
  if (blockingCount > 0) throw new PreflightHasBlockingItemError(blockingCount);

  const publishedAt = deps.clock.now().toISOString();
  const reviewDueAt = deriveReviewDueAt(publishedAt, record.reviewCycle);

  const auditEventId = await deps.provenance.append({
    orgId: input.orgId,
    type: "asset-published",
    actorId: input.userId,
    target: { kind: "asset", id: input.assetId },
    detail: {
      assetKind: input.assetKind,
      visibility: record.visibility,
      mode: input.mode,
      publishedAt,
      reviewDueAt,
    },
  });

  // F138: (re-)publishing (re)starts the review clock -- `active`, freshly derived `reviewDueAt`,
  // no pending/downgrade markers. This is the ONLY place a `ReviewClockRecord` first comes into
  // existence; `review-asset.ts` (T3) and `scan-review-clocks.ts` (T1) both operate on records
  // that started life here.
  await deps.reviewClocks?.save({
    assetKind: input.assetKind,
    assetId: input.assetId,
    state: "active",
    publishedAt,
    reviewDueAt,
    downgradeDueAt: null,
    lastReviewedAt: null,
    lastReviewedBy: null,
  }, input.orgId);

  return { publishedAt, publishedBy: input.userId, reviewDueAt, auditEventId };
}
