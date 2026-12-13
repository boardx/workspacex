/**
 * `GetAssetOrphanStatus` (F140) -- `uc-23-6` R7 rule 7 + E1 surface, domain I-14.
 *
 * 🔴 **Only expresses E1; does not decide the fallback owner** (E1 `[TBD]`, per `uc-23-6`: "must
 * have a fallback takeover owner (candidates: platform admin / org admin) -> `[TBD]`"). This function
 * answers "is this asset currently in the degraded + disabled-owner state?"; `takeoverEntryPoint: true`
 * only declares the boolean fact "the UI should expose an entry point" -- the takeover rules behind
 * that entry point are a human Q to decide, not invented here.
 *
 * ⚠ **Not a lazy mutation**: like everything else in F138/F139, this is purely a read -- it changes
 *   no state and does not depend on call timing (unlike the converse of R7 rule 7, "nobody can see it",
 *   which requires active scanning to repair; this function simply reads and combines two already-occurred
 *   facts: degradation and account deactivation).
 */
import type { OrgId } from "../../domain/org-id";
import type { AssetGovernanceRepository, AssetKind, AssetOwnerStatusPort, ReviewClockRepository } from "./ports";

export interface GetAssetOrphanStatusResult {
  readonly orphaned: boolean;
  /** `null` unless `orphaned` -- mirrors `ReviewClock.downgradeDueAt`'s "only meaningful in one state" shape. */
  readonly code: "ASSET_DOWNGRADED_OWNER_MISSING" | null;
  /** ⚠ Only declares that the entry point should be visible; does not implement the takeover flow behind it (E1 `[TBD]`). */
  readonly takeoverEntryPoint: boolean;
}

export interface GetAssetOrphanStatusDeps {
  readonly reviewClocks: ReviewClockRepository;
  readonly governance: AssetGovernanceRepository;
  readonly ownerStatus: AssetOwnerStatusPort;
}

export interface GetAssetOrphanStatusInput {
  readonly assetKind: AssetKind;
  readonly assetId: string;
  readonly orgId?: OrgId;
}

const NOT_ORPHANED: GetAssetOrphanStatusResult = { orphaned: false, code: null, takeoverEntryPoint: false };

export async function getAssetOrphanStatus(
  deps: GetAssetOrphanStatusDeps,
  input: GetAssetOrphanStatusInput,
): Promise<GetAssetOrphanStatusResult> {
  const clock = await deps.reviewClocks.get(input.assetKind, input.assetId, input.orgId);
  if (clock === null || clock.state !== "downgraded") return NOT_ORPHANED;

  const governance = await deps.governance.get(input.assetKind, input.assetId, input.orgId);
  // No governance on record for a downgraded clock should not happen (mirrors scan-review-clocks'
  // own reasoning) -- treat as "nothing to report" rather than fabricating an owner-missing verdict.
  if (governance === null) return NOT_ORPHANED;

  const deactivated = await deps.ownerStatus.isOwnerDeactivated(governance.ownerId, input.orgId);
  if (!deactivated) return NOT_ORPHANED;

  return { orphaned: true, code: "ASSET_DOWNGRADED_OWNER_MISSING", takeoverEntryPoint: true };
}
