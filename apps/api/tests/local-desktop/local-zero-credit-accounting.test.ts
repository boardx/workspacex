import { describe, expect, it } from "vitest";
import {
  createLocalZeroCreditReceipt,
  shouldSkipCloudCreditDeduction,
} from "../../src/application/agent-run/local-zero-credit-accounting";

describe("local-zero-credit-accounting (RT2-103)", () => {
  it("skips cloud credit deduction strictly for local-zero-credit billing mode", () => {
    expect(shouldSkipCloudCreditDeduction("local-zero-credit")).toBe(true);
    expect(shouldSkipCloudCreditDeduction("cloud-credit")).toBe(false);
  });

  it("produces a validated zero-credit receipt with cloudCreditDelta=0", () => {
    const receipt = createLocalZeroCreditReceipt({
      runId: "run-local-001",
      capability: "text.generate",
      modelId: "qwen3.5:4b",
      backend: "ollama",
      securityMode: "local-only",
      inputTokens: 120,
      outputTokens: 240,
      latencyMs: 842,
      recordedAt: "2026-12-13T15:00:00.000Z",
    });

    expect(receipt.billingMode).toBe("local-zero-credit");
    expect(receipt.cloudCreditDelta).toBe(0);
    expect(receipt.modelId).toBe("qwen3.5:4b");
    expect(receipt.latencyMs).toBe(842);
  });
});
