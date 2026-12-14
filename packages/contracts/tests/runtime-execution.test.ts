import { describe, expect, it } from "vitest";
import {
  ExecutionModeSchema,
  ExecutionProvenanceSchema,
  ExecutionTargetSchema,
  MODEL_COST_TIER_BADGES,
  MODEL_POLICY_PRESETS,
  ModelCapabilitySlotIdSchema,
  ModelRoutingPolicySchema,
  UnifiedCapabilityInvokeRequestSchema,
  UnifiedCapabilityInvokeResponseSchema,
  createDefaultPolicyForPreset,
  evaluateExecutionPolicy,
  maskApiKey,
  resolvePolicyCapabilitySlot,
  resolveSlotPolicy,
} from "../src/runtime-execution";

describe("runtime-execution schemas", () => {
  it("validates execution modes and targets strictly", () => {
    expect(ExecutionModeSchema.parse("local-only")).toBe("local-only");
    expect(ExecutionModeSchema.parse("hybrid-ai")).toBe("hybrid-ai");
    expect(ExecutionModeSchema.parse("private-ai")).toBe("private-ai");
    expect(ExecutionModeSchema.parse("cloud-only")).toBe("cloud-only");
    expect(() => ExecutionModeSchema.parse("invalid-mode")).toThrow();

    expect(ExecutionTargetSchema.parse("local")).toBe("local");
    expect(ExecutionTargetSchema.parse("cloud")).toBe("cloud");
    expect(ExecutionTargetSchema.parse("private")).toBe("private");
    expect(() => ExecutionTargetSchema.parse("remote")).toThrow();
  });

  it("applies safe defaults and rejects unknown fields on request schema", () => {
    const parsed = UnifiedCapabilityInvokeRequestSchema.parse({
      capability: "text.generate",
    });
    expect(parsed).toEqual({
      capability: "text.generate",
      executionMode: "local-only",
      cloudAuthorized: false,
      input: {},
    });

    expect(() =>
      UnifiedCapabilityInvokeRequestSchema.parse({
        capability: "text.generate",
        unexpectedField: true,
      }),
    ).toThrow();
  });

  it("validates provenance and response schemas strictly", () => {
    const provenance = ExecutionProvenanceSchema.parse({
      timestamp: "1734114000",
      executionMode: "hybrid-ai",
      actualTarget: "cloud",
      fallbackTriggered: true,
      cloudAuthorized: true,
      modelId: "gpt-4o-mini",
      modelVersion: "cloud",
      backend: "cloud-openai-compat",
    });

    const response = UnifiedCapabilityInvokeResponseSchema.parse({
      ok: true,
      capability: "text.generate",
      output: { text: "hello" },
      provenance,
      latencyMs: 42,
    });
    expect(response.ok).toBe(true);
    expect(response.provenance?.actualTarget).toBe("cloud");

    expect(() =>
      UnifiedCapabilityInvokeResponseSchema.parse({
        ok: true,
        capability: "text.generate",
        latencyMs: 10,
        extraField: "nope",
      }),
    ).toThrow();
  });
});

describe("evaluateExecutionPolicy", () => {
  it("blocks cloud egress in local-only mode even when cloudAuthorized is true", () => {
    const d1 = evaluateExecutionPolicy("local-only", true, true);
    expect(d1.allowLocal).toBe(true);
    expect(d1.allowCloudEgress).toBe(false);
    expect(d1.primaryTarget).toBe("local");
    expect(d1.fallbackTarget).toBeNull();
    expect(d1.reason).toBe("LOCAL_ONLY_ZERO_EGRESS");

    const d2 = evaluateExecutionPolicy("local-only", false, false);
    expect(d2.allowCloudEgress).toBe(false);
    expect(d2.reason).toBe("LOCAL_ONLY_ZERO_EGRESS");
  });

  it("enforces local-first and explicit authorization in hybrid-ai mode", () => {
    const unauthorized = evaluateExecutionPolicy("hybrid-ai", false, true);
    expect(unauthorized.allowLocal).toBe(true);
    expect(unauthorized.allowCloudEgress).toBe(false);
    expect(unauthorized.fallbackTarget).toBeNull();
    expect(unauthorized.reason).toBe("CLOUD_AUTHORIZATION_REQUIRED");

    const unconfigured = evaluateExecutionPolicy("hybrid-ai", true, false);
    expect(unconfigured.allowLocal).toBe(true);
    expect(unconfigured.allowCloudEgress).toBe(false);
    expect(unconfigured.fallbackTarget).toBeNull();
    expect(unconfigured.reason).toBe("CLOUD_ENDPOINT_UNCONFIGURED");

    const authorized = evaluateExecutionPolicy("hybrid-ai", true, true);
    expect(authorized.allowLocal).toBe(true);
    expect(authorized.allowCloudEgress).toBe(true);
    expect(authorized.primaryTarget).toBe("local");
    expect(authorized.fallbackTarget).toBe("cloud");
    expect(authorized.reason).toBe("HYBRID_LOCAL_FIRST_WITH_FALLBACK");
  });

  it("routes private-ai directly when endpoint is configured", () => {
    const missing = evaluateExecutionPolicy("private-ai", false, false);
    expect(missing.allowed).toBe(false);
    expect(missing.allowCloudEgress).toBe(false);
    expect(missing.reason).toBe("CLOUD_ENDPOINT_UNCONFIGURED");

    const configured = evaluateExecutionPolicy("private-ai", false, true);
    expect(configured.allowed).toBe(true);
    expect(configured.primaryTarget).toBe("private");
    expect(configured.allowLocal).toBe(false);
    expect(configured.allowCloudEgress).toBe(true);
    expect(configured.reason).toBe("PRIVATE_AI_DIRECT");
  });

  it("requires both authorization and endpoint in cloud-only mode", () => {
    const unauthorized = evaluateExecutionPolicy("cloud-only", false, true);
    expect(unauthorized.allowed).toBe(false);
    expect(unauthorized.allowCloudEgress).toBe(false);
    expect(unauthorized.reason).toBe("CLOUD_AUTHORIZATION_REQUIRED");

    const unconfigured = evaluateExecutionPolicy("cloud-only", true, false);
    expect(unconfigured.allowed).toBe(false);
    expect(unconfigured.allowCloudEgress).toBe(false);
    expect(unconfigured.reason).toBe("CLOUD_ENDPOINT_UNCONFIGURED");

    const ok = evaluateExecutionPolicy("cloud-only", true, true);
    expect(ok.allowed).toBe(true);
    expect(ok.primaryTarget).toBe("cloud");
    expect(ok.allowLocal).toBe(false);
    expect(ok.allowCloudEgress).toBe(true);
    expect(ok.reason).toBe("CLOUD_ONLY_DIRECT");
  });
});

describe("ModelRoutingPolicy & resolveSlotPolicy", () => {
  it("defines 4 presets, 6 capability slots, and 3 cost multiplier tiers", () => {
    expect(MODEL_POLICY_PRESETS.map(p => p.id)).toEqual([
      "local-only",
      "hybrid-cn",
      "hybrid-flagship",
      "custom",
    ]);
    expect(ModelCapabilitySlotIdSchema.options).toEqual([
      "chat.fast",
      "chat.reasoning",
      "audio.asr",
      "embedding",
      "vision.ocr",
      "image.generate",
    ]);
    expect(MODEL_COST_TIER_BADGES).toEqual({
      free: "本机免费",
      standard: "标准计费 1x-2x",
      flagship: "旗舰计费 8x-15x",
    });

    const defaultLocal = createDefaultPolicyForPreset("local-only");
    expect(ModelRoutingPolicySchema.parse(defaultLocal).preset).toBe("local-only");
    expect(defaultLocal.slots["chat.reasoning"].costBadge).toBe("本机免费");
  });

  it("enforces zero cloud egress in local-only even when cloudAuthorized is true", () => {
    const policy = createDefaultPolicyForPreset("local-only");
    const res = resolveSlotPolicy({
      policy,
      slotId: "chat.reasoning",
      cloudAuthorized: true,
      hasCloudEndpoint: true,
      isLocalAvailable: false,
    });
    expect(res.target).toBe("local");
    expect(res.allowCloudEgress).toBe(false);
    expect(res.allowed).toBe(false);
    expect(res.reason).toBe("LOCAL_ONLY_ZERO_EGRESS");
  });

  it("forces local execution when local attachment privacy lock is active", () => {
    const policy = createDefaultPolicyForPreset("hybrid-flagship");
    const res = resolveSlotPolicy({
      policy,
      slotId: "chat.reasoning",
      hasLocalAttachment: true,
      cloudAuthorized: true,
      hasCloudEndpoint: true,
      isLocalAvailable: true,
    });
    expect(res.target).toBe("local");
    expect(res.allowCloudEgress).toBe(false);
    expect(res.privacyLocked).toBe(true);
    expect(res.costBadge).toBe("本机免费");
    expect(res.reason).toBe("PRIVACY_LOCK_FORCED_LOCAL");

    const blocked = resolveSlotPolicy({
      policy,
      slotId: "chat.reasoning",
      hasLocalAttachment: true,
      cloudAuthorized: true,
      hasCloudEndpoint: true,
      isLocalAvailable: false,
    });
    expect(blocked.allowed).toBe(false);
    expect(blocked.errorCode).toBe("PRIVACY_LOCK_CLOUD_BLOCKED");
  });

  it("auto-downgrades cloud slots to local on monthly budget exhaustion and rolls over on new month", () => {
    const base = createDefaultPolicyForPreset("hybrid-cn", new Date("2026-12-01T00:00:00Z"));
    const exhausted = {
      ...base,
      budget: {
        limitTokens: 1000,
        usedTokens: 1000,
        resetMonth: "2026-12",
        autoDowngradeToLocal: true,
      },
    };
    const downgraded = resolveSlotPolicy({
      policy: exhausted,
      slotId: "chat.reasoning",
      cloudAuthorized: true,
      hasCloudEndpoint: true,
      isLocalAvailable: true,
      currentMonth: "2026-12",
    });
    expect(downgraded.target).toBe("local");
    expect(downgraded.budgetDowngraded).toBe(true);
    expect(downgraded.costTier).toBe("free");
    expect(downgraded.reason).toBe("BUDGET_EXHAUSTED_DOWNGRADED_TO_LOCAL");

    // Next month resets usedTokens logically to 0, restoring cloud flagship/standard routing
    const nextMonth = resolveSlotPolicy({
      policy: exhausted,
      slotId: "chat.reasoning",
      cloudAuthorized: true,
      hasCloudEndpoint: true,
      isLocalAvailable: true,
      currentMonth: "2027-01",
    });
    expect(nextMonth.target).toBe("cloud");
    expect(nextMonth.budgetDowngraded).toBe(false);
    expect(nextMonth.costBadge).toBe("标准计费 1x-2x");
  });

  it("masks BYOK keys and maps standard capabilities to policy slots", () => {
    expect(maskApiKey("sk-secret-do-not-leak-9876")).toBe("sk-****9876");
    expect(maskApiKey("")).toBeNull();
    expect(resolvePolicyCapabilitySlot("audio.transcribe")).toBe("audio.asr");
    expect(resolvePolicyCapabilitySlot("embedding.encode")).toBe("embedding");
    expect(resolvePolicyCapabilitySlot("document.ocr")).toBe("vision.ocr");
    expect(resolvePolicyCapabilitySlot("image.generate")).toBe("image.generate");
    expect(resolvePolicyCapabilitySlot("text.structure")).toBe("chat.reasoning");
  });
});
