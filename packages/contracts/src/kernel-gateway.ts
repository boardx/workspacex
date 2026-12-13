/**
 * Contract bundle `kernel-gateway` — signoff artifact #3 (API contract). Phase 14 F01/F02.
 *
 * Design signoff lives in `phases/phase-14-agent-kernel-unification/contracts/kernel-gateway/`
 * (`design-signoff.md` status: pending human signoff). This file translates R3/R4/R6/R7 from
 * `requirements/01-kernel-unification.md` into a Zod single source of truth without adding
 * unspecified fields.
 *
 * ## What this is
 *
 * The **internal** boundary contract between the `apps/api` gateway and the
 * `apps/deep-agent-service` kernel:
 *   1. Gateway forwards user tasks to the kernel (`forwardRun`);
 *   2. Kernel asks the gateway to proxy side-effecting tool calls (`proxyToolExecution`; the
 *      gateway is the sole authority deciding whether execution is permitted, R5).
 * Neither operation is exposed to the frontend (which sees `streaming-transport` events and
 * `agent-runs` resources). Keeping this contract in `packages/contracts` allows `lint-arch-deps`
 * and cross-language conformance tests to enforce R7 (no second planning/loop implementation in
 * `apps/api`).
 *
 * ## Invariants (authoritative in `domain.md`, referenced here)
 *
 * - I-1 Single execution kernel: `forwardRun` is the **only** planning/execution entry allowed in `apps/api`.
 * - I-2 Gateway-proxied execution: `proxyToolExecution` is the **only** path for side-effecting
 *   operations; the kernel must never bypass it to run tools directly (R5).
 */
import { z } from "zod";

/* ── 1. Health check and fail-fast (R4 A1) ───────────────────────────── */

export const KernelHealthStatus = z.enum(["healthy", "unavailable"]);
export type KernelHealthStatus = z.infer<typeof KernelHealthStatus>;

/* ── 2. Gateway forwards run requests to the kernel (R3 steps 1-2) ───── */

export const GatewayForwardRunError = z.enum([
  /** R4 A1: pre-dispatch health check failed; fail fast instead of hanging until timeout. */
  "KERNEL_UNAVAILABLE",
  /** Authorization or org-isolation check failed. */
  "FORBIDDEN",
]);
export type GatewayForwardRunError = z.infer<typeof GatewayForwardRunError>;

export const ForwardRunInput = z.object({
  threadId: z.string().min(1),
  /** User message triggering this forward; F05 continuations of one logical run still reference the same message. */
  messageId: z.string().min(1),
  /** Provided when resuming from a checkpoint; `null` on initial dispatch (R4 E4, shared with bundle 02). */
  resumeFromCheckpointId: z.string().nullable(),
}).strict();
export type ForwardRunInput = z.infer<typeof ForwardRunInput>;

export const ForwardRunOutput = z.object({
  runId: z.string(),
  /** Kernel-side process/graph execution identifier for subsequent event subscriptions and checkpoint correlation. */
  kernelSessionId: z.string(),
}).strict();
export type ForwardRunOutput = z.infer<typeof ForwardRunOutput>;

/* ── 3. Kernel requests gateway-proxied tool execution (R3 steps 4-5, R5) */

export const ProxyToolExecutionError = z.enum([
  /** E2: sandbox failure itself, distinct from model/kernel failures (aligns with `error-observability`). */
  "SANDBOX_UNAVAILABLE",
  /** Tool call is not authorized to execute (permission grading belongs to `plan-permissions`). */
  "EXECUTION_NOT_PERMITTED",
]);
export type ProxyToolExecutionError = z.infer<typeof ProxyToolExecutionError>;

export const ProxyToolExecutionRequest = z.object({
  runId: z.string().min(1),
  toolCallId: z.string().min(1),
  toolName: z.string().min(1),
  /** Full input arguments, not a truncated summary (aligns with bundle 03 R6 postcondition). */
  args: z.record(z.unknown()),
}).strict();
export type ProxyToolExecutionRequest = z.infer<typeof ProxyToolExecutionRequest>;

export const ProxyToolExecutionResult = z.object({
  toolCallId: z.string(),
  ok: z.boolean(),
  /** Full result on success; `null` on failure, with error details in `error`. */
  result: z.unknown().nullable(),
  error: ProxyToolExecutionError.nullable(),
}).strict();
export type ProxyToolExecutionResult = z.infer<typeof ProxyToolExecutionResult>;

/* ── 4. Removed capability flags (F02, one-time deployment check only) ── */

/**
 * The six flag symbols named in the R6 postcondition. **Not a runtime configuration contract** —
 * F02 requires removing these flags from the codebase; this list is only the static-scan target
 * used by verification scripts to confirm all six symbols are gone.
 */
export const DEEP_AGENT_REMOVED_FLAG_NAMES = [
  "DEEP_AGENT_SUBAGENTS_ENABLED",
  "DEEP_AGENT_ASYNC_SUBTASKS_ENABLED",
  "DEEP_AGENT_TASK_AUTO_CLASSIFY",
  "DEEP_AGENT_PRECOMPLETION_CHECKLIST",
  "DEEP_AGENT_HITL_TOOLS",
  "DEEP_AGENT_CHECKPOINT_DB",
] as const;
export type DeepAgentRemovedFlagName = (typeof DEEP_AGENT_REMOVED_FLAG_NAMES)[number];

/* ── 5. Operations ────────────────────────────────────────────────────── */

export const operations = {
  /** R3 steps 1-2: gateway forwards run request to the kernel after auth. Internal operation, not a public HTTP route. */
  forwardRun: {
    in: ForwardRunInput,
    out: ForwardRunOutput,
    err: ["KERNEL_UNAVAILABLE", "FORBIDDEN"] as const,
  },
  /** R3 steps 4-5: kernel requests gateway-proxied execution of a side-effecting tool call. Internal operation. */
  proxyToolExecution: {
    in: ProxyToolExecutionRequest,
    out: ProxyToolExecutionResult,
    err: ["SANDBOX_UNAVAILABLE", "EXECUTION_NOT_PERMITTED"] as const,
  },
  /** R4 A1: pre-dispatch health check. */
  checkKernelHealth: {
    in: z.object({}).strict(),
    out: z.object({ status: KernelHealthStatus }).strict(),
  },
};
