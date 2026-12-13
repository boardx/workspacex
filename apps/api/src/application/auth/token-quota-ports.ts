import type {MemberCreditQuotaRepository} from "./member-credit-quota-port";
/**
 * F160 / F161 -- Read/write port for token quotas and usage.
 *
 * ## Why quotas and usage live in the same port
 *
 * Every row on the "Member Quotas" screen must answer two things together: **how much was allocated**
 * (`member_token_quota`) and **how much was used** (current month's aggregation of `token_usage_events`).
 * Splitting into two repositories would force the controller to join two `userId`-aligned lists by hand --
 * the classic start of "one screen's data queried half in two places, inevitably drifting".
 * The read side returns everything in one go; the write side only touches quota tables.
 *
 * ⚠ **This port never writes `token_usage_events`.** The sole writer for usage is `TokenUsageMeterPort`
 *   (F159); this port is read-only for usage, enforcing the single-writer invariant.
 */
import type { z } from "zod";
import { orgAdmin as C } from "@repo/contracts";
import type { OrgId } from "../../domain/org-id";

/** One member's row on the "Member Quotas" screen: identity + allocated + used. */
export interface MemberQuotaRow {
  readonly userId: string;
  readonly displayName: string;
  readonly email: string;
  readonly orgRole: string;
  readonly teamId: string | null;
  /** `null` = no quota allocated yet. **Not 0** -- 0 means "allocated 0". */
  readonly monthlyLimit: number | null;
  /** Used in the current calendar month (aggregated from metering events). Genuine 0 when no calls occurred. */
  readonly usedTokens: number;
}

export interface OrgQuotaSnapshot {
  /** `null` = org budget not set ⇒ unlimited, non-blocking (delta §1.2, pending human sign-off). */
  readonly orgBudget: number | null;
  /** Sum of all per-member allocations. */
  readonly allocated: number;
  /** Org-wide usage for the current calendar month. */
  readonly orgUsed: number;
  readonly members: readonly MemberQuotaRow[];
}

export interface TokenQuotaRepository {
  /** Additive credit policy; legacy token-only adapters remain compatible. */
  readonly creditQuotas?: MemberCreditQuotaRepository;
  /** Read the full screen: org budget + per-member quotas + per-member monthly usage in one shot. */
  readSnapshot(orgId: OrgId): Promise<OrgQuotaSnapshot>;

  /**
   * Set a member's monthly quota. **Within the same transaction**, lock the org's budget row first
   * before checking I-Q1 (sum of member quotas <= org budget), preventing two concurrent admins from
   * both passing and over-allocating. Throws `QuotaOverallocatedError` without writing on violation.
   */
  setMemberQuota(
    orgId: OrgId,
    input: { readonly userId: string; readonly monthlyLimit: number; readonly updatedBy: string },
  ): Promise<{ readonly allocated: number; readonly orgBudget: number | null }>;

  /**
   * Set the org's monthly budget. Lowering it below the sum of allocations throws `BudgetBelowAllocatedError`
   * without writing -- never silently truncate anyone's quota; that decision belongs to the admin.
   */
  setOrgBudget(
    orgId: OrgId,
    input: { readonly monthlyBudget: number; readonly updatedBy: string },
  ): Promise<{ readonly allocated: number }>;

  /** Whether this `userId` belongs to the org. Checked before setting a quota -- assigning to an outsider must error, not insert a row. */
  isOrgMember(orgId: OrgId, userId: string): Promise<boolean>;
}

/** ⚠ `remainingTokens` is a required part of the response body (O-29(5): every block must include an actionable next step). */
export class QuotaOverallocatedError extends Error {
  constructor(readonly remainingTokens: number) {
    super("QUOTA_OVERALLOCATED");
    this.name = "QuotaOverallocatedError";
  }
}

export class BudgetBelowAllocatedError extends Error {
  constructor(readonly allocated: number) {
    super("BUDGET_BELOW_ALLOCATED");
    this.name = "BudgetBelowAllocatedError";
  }
}

export class MemberNotFoundError extends Error {
  constructor() {
    super("MEMBER_NOT_FOUND");
    this.name = "MemberNotFoundError";
  }
}

/* ── F161 Usage Monitoring ──────────────────────────────────────────────────────── */

/** Alias for the contract enum without re-declaring values (ADR-020: contract is the single source of truth). */
export type UsageWindowKey = z.infer<typeof C.UsageStatWindow>;

/** One cell: usage for a given member × model within the window. The use case lays out the matrix from these cells. */
export interface UsageCell {
  readonly userId: string;
  readonly displayName: string;
  readonly modelId: string;
  readonly tokens: number;
}

export interface UsageAggregate {
  readonly totalTokens: number;
  readonly callCount: number;
  readonly failedCallCount: number;
  readonly cells: readonly UsageCell[];
}

export interface UsageAggregateRepository {
  /**
   * Aggregate by window. **One real query per window** -- do not load all data and slice in memory,
   * which would make "last 5 hours" degrade as data grows, even though it is the most frequently refreshed window.
   */
  readUsage(orgId: OrgId, window: UsageWindowKey): Promise<UsageAggregate>;
}

export const TOKEN_QUOTA_REPOSITORY = Symbol("TokenQuotaRepository");

/* ── F162 Limit Policies ──────────────────────────────────────────────────────── */

export type LimitScopeKind = z.infer<typeof C.LimitScopeKind>;
export type LimitWindowKind = z.infer<typeof C.LimitWindowKind>;
export type LimitAction = z.infer<typeof C.LimitAction>;

export interface LimitRuleRow {
  readonly ruleId: string;
  readonly scopeKind: LimitScopeKind;
  readonly scopeRef: string;
  readonly modelId: string | null;
  readonly windowKind: LimitWindowKind;
  readonly thresholdTokens: number;
  readonly action: LimitAction;
  readonly degradeToModelId: string | null;
  readonly enabled: boolean;
  /** Observed usage within this rule's **own window** (see the ⚠ note on contract `listLimitRules`). */
  readonly observedTokens: number;
}

export interface LimitEventRow {
  readonly eventId: string;
  readonly occurredAt: string;
  readonly ruleId: string;
  readonly scopeKind: LimitScopeKind;
  readonly subjectRef: string;
  readonly actionTaken: LimitAction;
  readonly observedTokens: number;
  readonly thresholdTokens: number;
}

export interface CreateLimitRuleInput {
  readonly scopeKind: LimitScopeKind;
  readonly scopeRef: string;
  readonly modelId: string | null;
  readonly windowKind: LimitWindowKind;
  readonly thresholdTokens: number;
  readonly action: LimitAction;
  readonly degradeToModelId: string | null;
}

export interface UpdateLimitRuleInput {
  readonly thresholdTokens?: number;
  readonly action?: LimitAction;
  readonly degradeToModelId?: string | null;
  readonly enabled?: boolean;
}

export interface LimitRuleRepository {
  /** Rules plus each rule's observed usage in its own window, returned in one shot. */
  listRules(orgId: OrgId): Promise<readonly LimitRuleRow[]>;
  createRule(orgId: OrgId, input: CreateLimitRuleInput): Promise<string>;
  updateRule(orgId: OrgId, ruleId: string, input: UpdateLimitRuleInput): Promise<void>;
  deleteRule(orgId: OrgId, ruleId: string): Promise<void>;
  listEvents(orgId: OrgId, limit: number): Promise<readonly LimitEventRow[]>;
  /** Record a trigger event. **Append-only**, following the same discipline as `token_usage_events`. */
  recordEvent(
    orgId: OrgId,
    input: {
      readonly ruleId: string; readonly scopeKind: LimitScopeKind; readonly subjectRef: string;
      readonly actionTaken: LimitAction; readonly observedTokens: number;
      readonly thresholdTokens: number;
    },
  ): Promise<string>;
}

export class LimitRuleNotFoundError extends Error {
  constructor() {
    super("LIMIT_RULE_NOT_FOUND");
    this.name = "LimitRuleNotFoundError";
  }
}

/** ⚠ "Degrade" without specifying the target = silent runtime model swap, the opposite of I-28. Therefore rejected, not defaulted. */
export class DegradeTargetRequiredError extends Error {
  constructor() {
    super("DEGRADE_TARGET_REQUIRED");
    this.name = "DegradeTargetRequiredError";
  }
}

export const LIMIT_RULE_REPOSITORY = Symbol("LimitRuleRepository");
