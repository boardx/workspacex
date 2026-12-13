/**
 * Read port between approval cards and the model registry (F112 · I-31).
 *
 * ⚠ **Not** a second implementation of `agent-runtime` bundle's (F48–F51) `ModelPoolRepository` --
 * it reads the same `models` table (migration `0019-f48-model-pool.sql`), just much more narrowly:
 * approval cards only need `kind` (local/cloud criterion, D-U1) and `unitPrice` (I-31 cost estimate),
 * not credentials, capability tags, or composite members returned by `ModelPoolRepository.listForOrg`.
 * Narrowing an existing repository's read with a dedicated port is clearer than adding a "give me
 * only these three fields" method to `ModelPoolRepository`, which would mislead callers into thinking
 * the contract layer already defines an "approval-card-specific view" when it does not.
 *
 * `ModelKind` is derived from `domain/model/registry.ts` rather than redeclared -- avoiding another
 * "local/cloud" enum drifting from F48's existing definition.
 */
import type { OrgId } from "../../domain/org-id";
import type { ModelKind } from "../../domain/model/registry";
import type { ApprovalModelRow } from "../../domain/chat/approval-gate";

export interface ApprovalModelRegistryReader {
  /**
   * Returns only rows that **actually exist in this org's registry**; any requested id not found
   * is omitted from the result -- the caller (`create-approval-request.ts`) determines
   * `REGISTRY_UNAVAILABLE` by checking whether the result set covers all requested ids, while the
   * repository itself does not make that judgment (same "return all candidates, judge elsewhere"
   * discipline as F109 `listProjectThreads`).
   */
  findModels(orgId: OrgId, modelIds: readonly string[]): Promise<readonly ApprovalModelRow[]>;
}

export const APPROVAL_MODEL_REGISTRY_READER = Symbol("ApprovalModelRegistryReader");

export type { ModelKind };
