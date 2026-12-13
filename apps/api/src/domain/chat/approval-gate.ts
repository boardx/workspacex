/**
 * Approval gate -- core trust boundary (F112 · uc-8-2 · chat bundle `domain.md` group E).
 *
 * Pure functions, no I/O: checks six-field disclosure completeness, D-U1 model policy
 * compliance, and budget estimation from registry rows. Application layer handles fetching
 * and persistence (`create-approval-request.ts` / `decide-approval.ts`).
 *
 * ## I-32 interpretation adopted here (pending ruling in `domain.md`)
 *
 * Two readings exist: (1) D-U1 / `feature_list.json`: confidential data => entire turn must
 * use self-hosted models only; (2) prototype `ui-preview/README.md` S-01: confidential routed
 * locally while cloud handles non-confidential parts. We follow (1) to stay consistent with
 * `domain/model/route-call.ts` (`CONFIDENTIAL_ROUTE_VIOLATION`); if a human ruling selects
 * (2), update both places together.
 */
import type { z } from "zod";
import { chat as C } from "@repo/contracts";
import type { ModelKind } from "../model/registry";

export type ApprovalDataScopeT = z.infer<typeof C.ApprovalDataScope>;
export type ApprovalExitT = z.infer<typeof C.ApprovalExit>;

/** Ordered six disclosure fields from contract `createApprovalRequest.out` and `domain.md` I-28. */
export const SIX_DISCLOSURE_FIELDS = [
  "title",
  "callChain",
  "models",
  "budget",
  "dataScope",
  "exits",
] as const;

/** Minimal shape of an approval card required for non-empty disclosure checks. */
export interface ApprovalCardDisclosure {
  readonly title: string;
  readonly callChain: readonly string[];
  readonly models: readonly { readonly modelId: string }[];
  readonly budget: { readonly tokens: number; readonly amount: number; readonly currency: string };
  readonly dataScope: readonly ApprovalDataScopeT[];
  readonly exits: readonly ApprovalExitT[];
}

/**
 * I-28: all six disclosure fields must be non-empty.
 * ⚠ `exits` is asserted to have exact length 3 (matching closed `ApprovalExit`) rather than
 *   just non-empty so future enum expansion cannot silently weaken the check.
 */
export function sixFieldsDisclosed(card: ApprovalCardDisclosure): boolean {
  return (
    card.title.length > 0 &&
    card.callChain.length > 0 &&
    card.models.length > 0 &&
    card.budget.tokens >= 0 &&
    card.budget.amount >= 0 &&
    card.budget.currency.length > 0 &&
    card.dataScope.length > 0 &&
    card.exits.length === 3
  );
}

export function hasConfidential(scope: readonly ApprovalDataScopeT[]): boolean {
  return scope.some((d) => d.confidential);
}

/** Model registry row subset needed for policy checks and budget estimation. */
export interface ApprovalModelRow {
  readonly modelId: string;
  readonly kind: ModelKind;
  readonly displayName: string;
  /** Unit price from model registry (CNY per 1k tokens; O-37: manually maintained). */
  readonly unitPrice: number;
}

/**
 * D-U1 / I-32 (reading #1, see header): confidential data => no model with `kind !== "self-hosted"`.
 * Returns `null` when compliant, or a human-readable detail string for `MODEL_POLICY_VIOLATION`.
 *
 * ⚠ Does not check empty `models` here — that is already caught by I-28 (`sixFieldsDisclosed`).
 */
export function modelPolicyViolation(
  dataScope: readonly ApprovalDataScopeT[],
  models: readonly Pick<ApprovalModelRow, "modelId" | "kind">[],
): string | null {
  if (!hasConfidential(dataScope)) return null;
  const cloud = models.filter((m) => m.kind !== "self-hosted");
  if (cloud.length === 0) return null;
  return `本轮含机密数据，按「全程本地」规则（D-U1）不得混入非本地模型：${cloud
    .map((m) => m.modelId)
    .join("、")}`;
}

export interface ApprovalBudget {
  readonly tokens: number;
  readonly amount: number;
  readonly currency: string;
}

/**
 * I-31: model IDs, unit prices, and estimated cost come exclusively from model registry rows
 * supplied by the caller (no hardcoded model names or price tables).
 *
 * ⚠ Multi-model pricing formula is marked `[TBD]` in `design-signoff.md` section 3. We take
 *   a conservative worst-case estimate (highest unit price among candidates) so actual bills
 *   do not exceed the pre-approved disclosure. Update only here once a formula is finalized.
 */
export function budgetFromRegistry(
  tokens: number,
  models: readonly Pick<ApprovalModelRow, "unitPrice">[],
): ApprovalBudget {
  const maxUnitPrice = models.reduce((max, m) => Math.max(max, m.unitPrice), 0);
  // Unit price basis: CNY per 1,000 tokens (see `migrations/0019-f48-model-pool.sql`;
  // unit is not formally defined there, so standard per-1k-token pricing is assumed).
  const amount = Math.round((tokens / 1000) * maxUnitPrice * 100) / 100;
  return { tokens, amount, currency: "CNY" };
}
