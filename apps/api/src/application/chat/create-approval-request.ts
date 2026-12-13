/**
 * `createApprovalRequest` (F112 · uc-8-2 · Approval gate step 1: pause + 6 disclosures).
 *
 * ## Error code mapping -- the contract defines only four; how cases map onto them
 *
 * `createApprovalRequest.err` = `["MODEL_POLICY_VIOLATION", "REGISTRY_UNAVAILABLE",
 * "BUDGET_EXHAUSTED", "RISK_TABLE_MISSING"]`. The contract has no "unknown model id" code,
 * so this use case folds it into `REGISTRY_UNAVAILABLE` -- matching the contract rationale
 * ("REGISTRY_UNAVAILABLE ⇒ do not render card, never fall back to hardcoded pricing"): if the
 * registry cannot supply pricing/hosting for an id, the consequence is identical to an unavailable
 * registry (no trusted data source). This is a **documented judgment call**, also noted in the PR.
 *
 * `BUDGET_EXHAUSTED` and `RISK_TABLE_MISSING` are **structurally unreachable** in this implementation:
 * the former needs a per-turn budget cap absent from contract `in`; the latter needs a high-impact
 * action table explicitly marked **missing** in `design-signoff.md` section (3) (uc-8-2 R10 [TBD]).
 * Both remain in `err` per the contract; this file does not fabricate dead branches just to reference them.
 *
 * ## Which definition I-32 uses -- see `domain/chat/approval-gate.ts` header
 *
 * Delegates to `modelPolicyViolation` without duplicating the check.
 *
 * ## Known simplification of `callChain`
 *
 * Contract `createApprovalRequest.in` only carries `{threadId, agentId, action, dataScope,
 * proposedModels, estimatedTokens}` with **no caller chain** -- O-36 ("agent-to-agent call depth
 * cap of 2") requires knowing who called whom, which is not yet provided by orchestration
 * (cross-slice dependency). This implementation always sets `callChain` to `[agentId]`,
 * satisfying I-28 (non-empty) thinly; tracked as a known simplification, not a complete implementation.
 */
import type { OrgId } from "../../domain/org-id";
import {
  budgetFromRegistry,
  modelPolicyViolation,
  sixFieldsDisclosed,
  type ApprovalDataScopeT,
  type ApprovalModelRow,
} from "../../domain/chat/approval-gate";
import type { ChatRepository } from "./ports";
import type { ApprovalModelRegistryReader } from "./approval-model-registry";
import type { ProvenanceWriter } from "../provenance/ports";
import type { IdFactory } from "../artifact/ports";
import type { Clock } from "../auth/ports";

/** Constant three exits -- contract `ApprovalExit` is a closed 3-value enum, not hardcoded business data. */
const EXITS = ["approve", "reparam", "decline"] as const;

/** O-36: Default timeout. **Value is not written into the contract**; uses the async tier (24h) as a uniform default --
 *  in-person vs. async detection (F110 `AgentPresence`) is not yet wired into this use case.
 *  ⚠ Placeholder value: `design-signoff.md` explicitly notes the three O-36 numbers are not finalized;
 *  assertions must check only "exists and is in the future", never this exact minute count.
 */
const DEFAULT_TIMEOUT_MINUTES = 24 * 60;

/** Default estimated return minutes after approval moves to background -- placeholder, see `design-signoff.md` [TBD]. */
export const DEFAULT_ETA_MINUTES = 15;

export class RegistryUnavailableError extends Error {
  constructor() {
    super("registry_unavailable");
  }
}

export class ModelPolicyViolationError extends Error {
  constructor(readonly detail: string) {
    super("model_policy_violation");
  }
}

export interface CreateApprovalRequestDeps {
  readonly chat: ChatRepository;
  readonly registry: ApprovalModelRegistryReader;
  readonly provenance: ProvenanceWriter;
  readonly ids: IdFactory;
  readonly clock: Clock;
}

export interface CreateApprovalRequestInput {
  readonly orgId: OrgId;
  readonly threadId: string;
  readonly agentId: string;
  readonly action: string;
  readonly dataScope: readonly ApprovalDataScopeT[];
  readonly proposedModels: readonly string[];
  readonly estimatedTokens: number;
}

export interface CreateApprovalRequestResult {
  readonly requestId: string;
  readonly status: "paused";
  readonly callChain: readonly string[];
  readonly models: readonly string[];
  readonly budget: { readonly tokens: number; readonly amount: number; readonly currency: string };
  readonly dataScope: readonly ApprovalDataScopeT[];
  readonly exits: readonly ("approve" | "reparam" | "decline")[];
  readonly expiresAt: string;
  readonly backgroundHint: string;
}

export async function createApprovalRequest(
  deps: CreateApprovalRequestDeps,
  input: CreateApprovalRequestInput,
): Promise<CreateApprovalRequestResult> {
  const rows = await deps.registry.findModels(input.orgId, input.proposedModels);
  const byId = new Map(rows.map((r) => [r.modelId, r] as const));
  const models: ApprovalModelRow[] = [];
  for (const id of input.proposedModels) {
    const row = byId.get(id);
    // Registry cannot supply data for this id ⇒ `REGISTRY_UNAVAILABLE` (see file header mapping note).
    if (row === undefined) throw new RegistryUnavailableError();
    models.push(row);
  }
  if (models.length === 0) throw new RegistryUnavailableError();

  const violation = modelPolicyViolation(input.dataScope, models);
  if (violation !== null) throw new ModelPolicyViolationError(violation);

  const budget = budgetFromRegistry(input.estimatedTokens, models);
  const callChain = [input.agentId];
  const requestId = deps.ids.next("appr");
  const now = deps.clock.now();
  const expiresAt = new Date(now.getTime() + DEFAULT_TIMEOUT_MINUTES * 60_000).toISOString();
  const backgroundHint = `批准后转后台任务，预计 ${DEFAULT_ETA_MINUTES} 分钟内回归`;

  const card = {
    title: input.action,
    callChain,
    models: models.map((m) => ({ modelId: m.modelId })),
    budget,
    dataScope: input.dataScope,
    exits: EXITS,
  };
  // Mechanical enforcement of I-28: if any of the six disclosures is empty, reject upfront so no half-baked card is persisted.
  if (!sixFieldsDisclosed(card)) throw new RegistryUnavailableError();

  await deps.chat.createApprovalRequest(input.orgId, {
    id: requestId,
    threadId: input.threadId,
    agentId: input.agentId,
    action: input.action,
    callChain,
    proposedModels: input.proposedModels,
    dataScope: input.dataScope,
    estimatedTokens: input.estimatedTokens,
    expiresAt,
  });

  // Audit trail for I-27: writing audit does not mean the target action executed—this event records that a high-impact action was
  // intercepted and an approval card was created, not that the action completed. Target borrows `thread` (same convention as F111).
  await deps.provenance.append({
    orgId: input.orgId,
    type: "approval-requested",
    actorId: input.agentId,
    target: { kind: "thread", id: input.threadId },
    detail: { requestId, action: input.action, models: input.proposedModels },
  });

  return {
    requestId,
    status: "paused",
    callChain,
    models: input.proposedModels,
    budget,
    dataScope: input.dataScope,
    exits: EXITS,
    expiresAt,
    backgroundHint,
  };
}
