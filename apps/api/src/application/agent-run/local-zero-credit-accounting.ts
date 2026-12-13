/**
 * RT2-103: Agent Harness 零积分本地推理计费辅助层。
 *
 * 当推理执行目标为 `local-runtime` 时，强制走 `local-zero-credit`：
 * - 跳过云端 Credit 扣减（`cloudCreditDelta === 0`）；
 * - 生成可审计的 `LocalInferenceUsageReceipt`，供本地 Benchmark 账本记录。
 */
import { localAiRuntime } from "@repo/contracts";

export function shouldSkipCloudCreditDeduction(
  billingMode: localAiRuntime.ChatBillingModeValue,
): boolean {
  return billingMode === "local-zero-credit";
}

export function createLocalZeroCreditReceipt(input: {
  readonly runId: string;
  readonly capability: localAiRuntime.StandardCapabilityIdValue;
  readonly modelId: string;
  readonly backend: localAiRuntime.InferenceBackendKindValue;
  readonly securityMode: localAiRuntime.RuntimeSecurityModeValue;
  readonly inputTokens?: number;
  readonly outputTokens?: number;
  readonly latencyMs: number;
  readonly recordedAt?: string;
}): localAiRuntime.LocalInferenceUsageReceiptValue {
  return localAiRuntime.buildLocalZeroCreditReceipt(input);
}
