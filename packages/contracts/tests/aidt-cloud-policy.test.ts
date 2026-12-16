import { describe, expect, it } from "vitest";
import { aidtCloudPolicy } from "../src/index";
import {
  AIDT_PRESET_POLICY_LABELS,
  AidtCloudPolicyDecisionSchema,
  AidtCloudPolicyRequestSchema,
  AidtCloudSelectionModeSchema,
  KNOWN_LOCAL_MODEL_IDS,
  evaluateAidtCloudSelection,
  type AidtCloudPolicyRequest,
} from "../src/aidt-cloud-policy";
import {
  createDefaultPolicyForPreset,
  ModelCapabilitySlotIdSchema,
  ModelPolicyPresetSchema,
  type ModelCapabilitySlotId,
  type ModelRoutingPolicy,
} from "../src/runtime-execution";

function evalChecked(
  policy: ModelRoutingPolicy,
  request: AidtCloudPolicyRequest,
) {
  const parsedReq = AidtCloudPolicyRequestSchema.parse(request);
  const decision = evaluateAidtCloudSelection(policy, parsedReq);
  return AidtCloudPolicyDecisionSchema.parse(decision);
}

function makeValidExplicitRequest(
  overrides: Partial<AidtCloudPolicyRequest> = {},
): AidtCloudPolicyRequest {
  const modelId = overrides.requestedCloudModelId ?? "claude-sonnet-4";
  const provider = overrides.requestedCloudProvider ?? "anthropic";
  const actorUserId = overrides.actorUserId ?? "user-synthetic-001";
  return {
    slotId: "chat.reasoning",
    selectionMode: "explicit-user",
    requestedCloudModelId: modelId,
    requestedCloudProvider: provider,
    actorUserId,
    authorizationBinding: {
      userId: actorUserId,
      modelId: modelId.trim() || "claude-sonnet-4",
      provider: provider.trim() || "anthropic",
    },
    cloudAuthorized: true,
    explicitUserCloudConsent: true,
    hasLocalAttachment: false,
    isSensitiveDoc: false,
    monthlyBudgetLimitUsd: 50,
    monthlyBudgetRemainingUsd: 25,
    estimatedRequestCostUsd: 0.05,
    ...overrides,
  };
}

describe("aidt-cloud-policy schemas, labels & barrel export", () => {
  it("exports aidtCloudPolicy and sets allowSilentCloudFallback=false & allowExplicitCloudSelection=true for all 4 presets (B-01)", () => {
    expect(aidtCloudPolicy.evaluateAidtCloudSelection).toBe(
      evaluateAidtCloudSelection,
    );
    expect(aidtCloudPolicy.AIDT_PRESET_POLICY_LABELS).toBe(
      AIDT_PRESET_POLICY_LABELS,
    );

    for (const preset of ModelPolicyPresetSchema.options) {
      expect(AIDT_PRESET_POLICY_LABELS[preset].allowSilentCloudFallback).toBe(
        false,
      );
      expect(
        AIDT_PRESET_POLICY_LABELS[preset].allowExplicitCloudSelection,
      ).toBe(true);
    }
  });

  it("validates selection modes and rejects unknown request fields", () => {
    expect(AidtCloudSelectionModeSchema.parse("explicit-user")).toBe(
      "explicit-user",
    );
    expect(AidtCloudSelectionModeSchema.parse("silent-fallback")).toBe(
      "silent-fallback",
    );
    expect(() => AidtCloudSelectionModeSchema.parse("auto")).toThrow();

    expect(() =>
      AidtCloudPolicyRequestSchema.parse({
        slotId: "chat.reasoning",
        selectionMode: "explicit-user",
        cloudAuthorized: true,
        hasByokCredential: true, // removed unverified boolean
      }),
    ).toThrow();
  });
});

describe("B-01 — Silent fallback UNCONDITIONALLY FORBIDDEN across ALL 4 presets (A/B/C/D)", () => {
  it("forbids silent-fallback across all 4 presets and all 6 slots regardless of slot.fallbackToCloud, onLocalUnavailable, auth, consent, or BYOK", () => {
    for (const preset of ModelPolicyPresetSchema.options) {
      const base = createDefaultPolicyForPreset(preset);
      const policyWithFallbackEnabled: ModelRoutingPolicy = {
        ...base,
        fallbackRules: {
          ...base.fallbackRules,
          onLocalUnavailable: "fallback-cloud",
          requireCloudAuthorization: false,
        },
        slots: {
          ...base.slots,
          "chat.fast": { ...base.slots["chat.fast"], fallbackToCloud: true },
          "chat.reasoning": {
            ...base.slots["chat.reasoning"],
            fallbackToCloud: true,
          },
          "audio.asr": { ...base.slots["audio.asr"], fallbackToCloud: true },
          embedding: { ...base.slots.embedding, fallbackToCloud: true },
          "vision.ocr": { ...base.slots["vision.ocr"], fallbackToCloud: true },
          "image.generate": {
            ...base.slots["image.generate"],
            fallbackToCloud: true,
          },
        },
      };

      for (const slotId of ModelCapabilitySlotIdSchema.options) {
        const decision = evalChecked(
          policyWithFallbackEnabled,
          makeValidExplicitRequest({
            slotId,
            selectionMode: "silent-fallback",
            verifiedByokKeyPresent: true,
            explicitPrivacyOverride: true,
          }),
        );
        expect(decision.allowed).toBe(false);
        expect(decision.target).toBe("local");
        expect(decision.reason).toBe(
          preset === "local-only"
            ? "LOCAL_ONLY_SILENT_FALLBACK_FORBIDDEN"
            : "SILENT_FALLBACK_FORBIDDEN",
        );
        expect(decision.visibilityBadge).toBe("local-default");
        expect(decision.auditFlags.silentFallbackUsed).toBe(false);
      }
    }
  });
});

describe("B-02 — Universal unauthorized fail-closed (no !requireCloudAuthorization bypass, no endpoint-only BYOK)", () => {
  it("fails closed on ALL 4 presets when cloudAuthorized=false even if requireCloudAuthorization=false", () => {
    for (const preset of ModelPolicyPresetSchema.options) {
      const base = createDefaultPolicyForPreset(preset);
      const laxPolicy: ModelRoutingPolicy = {
        ...base,
        fallbackRules: {
          ...base.fallbackRules,
          requireCloudAuthorization: false,
        },
      };
      const decision = evalChecked(
        laxPolicy,
        makeValidExplicitRequest({
          slotId: "chat.reasoning",
          cloudAuthorized: false,
        }),
      );
      expect(decision.allowed).toBe(false);
      expect(decision.target).toBe("local");
      expect(decision.reason).toBe("CLOUD_AUTH_REQUIRED");
      expect(decision.visibilityBadge).toBe("blocked-fail-closed");
    }
  });

  it("fails closed when byok.enabled=true and byok.endpoint is set but apiKeyConfigured=false", () => {
    const base = createDefaultPolicyForPreset("hybrid-flagship");
    const endpointOnlyByok: ModelRoutingPolicy = {
      ...base,
      byok: {
        enabled: true,
        provider: "openai",
        endpoint: "https://api.synthetic-proxy.example/v1",
        model: "gpt-4o",
        apiKeyConfigured: false,
        apiKeyMasked: null,
      },
    };

    const decision = evalChecked(
      endpointOnlyByok,
      makeValidExplicitRequest({
        cloudAuthorized: false,
      }),
    );
    expect(decision.allowed).toBe(false);
    expect(decision.target).toBe("local");
    expect(decision.reason).toBe("CLOUD_AUTH_REQUIRED");
  });

  it("allows when policy.byok.enabled=true && apiKeyConfigured=true, or explicit verifiedByokKeyPresent=true", () => {
    const base = createDefaultPolicyForPreset("local-only");
    const verifiedPolicyByok: ModelRoutingPolicy = {
      ...base,
      byok: {
        ...base.byok,
        enabled: true,
        apiKeyConfigured: true,
        apiKeyMasked: "sk-****1234",
      },
    };

    const viaPolicyByok = evalChecked(
      verifiedPolicyByok,
      makeValidExplicitRequest({
        cloudAuthorized: false,
      }),
    );
    expect(viaPolicyByok.allowed).toBe(true);
    expect(viaPolicyByok.target).toBe("cloud");
    expect(viaPolicyByok.auditFlags.overridesPresetALocalOnly).toBe(true);

    const viaExplicitFlag = evalChecked(
      base,
      makeValidExplicitRequest({
        cloudAuthorized: false,
        verifiedByokKeyPresent: true,
      }),
    );
    expect(viaExplicitFlag.allowed).toBe(true);

    const explicitFalseOverridesPolicy = evalChecked(
      verifiedPolicyByok,
      makeValidExplicitRequest({
        cloudAuthorized: false,
        verifiedByokKeyPresent: false,
      }),
    );
    expect(explicitFalseOverridesPolicy.allowed).toBe(false);
    expect(explicitFalseOverridesPolicy.reason).toBe("CLOUD_AUTH_REQUIRED");
  });
});

describe("B-03 — Strict explicit consent, explicit non-local model validation & authorization binding across A/B/C/D", () => {
  it("requires explicitUserCloudConsent=true across ALL 4 presets (including B/C/D cloud slots)", () => {
    const cases: Array<{
      preset: "local-only" | "hybrid-cn" | "hybrid-flagship" | "custom";
      slotId: ModelCapabilitySlotId;
      expectedReason: string;
    }> = [
      {
        preset: "local-only",
        slotId: "chat.reasoning",
        expectedReason: "PRESET_A_EXPLICIT_CONSENT_REQUIRED",
      },
      {
        preset: "hybrid-cn",
        slotId: "chat.fast",
        expectedReason: "LOCAL_SLOT_EXPLICIT_CONSENT_REQUIRED",
      },
      {
        preset: "hybrid-cn",
        slotId: "chat.reasoning",
        expectedReason: "EXPLICIT_CONSENT_REQUIRED",
      },
      {
        preset: "hybrid-flagship",
        slotId: "vision.ocr",
        expectedReason: "EXPLICIT_CONSENT_REQUIRED",
      },
      {
        preset: "custom",
        slotId: "chat.reasoning",
        expectedReason: "EXPLICIT_CONSENT_REQUIRED",
      },
    ];

    for (const { preset, slotId, expectedReason } of cases) {
      const policy = createDefaultPolicyForPreset(preset);
      const decision = evalChecked(
        policy,
        makeValidExplicitRequest({
          slotId,
          explicitUserCloudConsent: false,
        }),
      );
      expect(decision.allowed).toBe(false);
      expect(decision.target).toBe("local");
      expect(decision.reason).toBe(expectedReason);
      expect(decision.requiresExplicitConsent).toBe(true);
    }
  });

  it("rejects missing/whitespace modelId (never defaults to byok.model), local-only tags, and models outside allowlist", () => {
    const base = createDefaultPolicyForPreset("hybrid-flagship");
    const policyWithByokModel: ModelRoutingPolicy = {
      ...base,
      byok: {
        ...base.byok,
        enabled: true,
        apiKeyConfigured: true,
        model: "gpt-4o",
      },
    };

    const missingModel = evalChecked(
      policyWithByokModel,
      makeValidExplicitRequest({
        requestedCloudModelId: undefined,
      }),
    );
    expect(missingModel.allowed).toBe(false);
    expect(missingModel.reason).toBe("EXPLICIT_CLOUD_MODEL_REQUIRED");

    const whitespaceModel = evalChecked(
      policyWithByokModel,
      makeValidExplicitRequest({
        requestedCloudModelId: "   ",
      }),
    );
    expect(whitespaceModel.allowed).toBe(false);
    expect(whitespaceModel.reason).toBe("EXPLICIT_CLOUD_MODEL_REQUIRED");

    for (const localTag of [
      "qwen3.5:4b",
      "qwen3.5:9b",
      "ollama:llama3.2",
      "local:custom-model",
      "sensevoice-small-int8",
    ]) {
      const localRejected = evalChecked(
        policyWithByokModel,
        makeValidExplicitRequest({
          requestedCloudModelId: localTag,
        }),
      );
      expect(localRejected.allowed).toBe(false);
      expect(localRejected.reason).toBe("LOCAL_MODEL_ID_REJECTED_FOR_CLOUD");
    }

    const notInAllowlist = evalChecked(
      policyWithByokModel,
      makeValidExplicitRequest({
        requestedCloudModelId: "unapproved-model-x",
        allowedCloudModels: ["claude-sonnet-4", "qwen-max"],
      }),
    );
    expect(notInAllowlist.allowed).toBe(false);
    expect(notInAllowlist.reason).toBe("CLOUD_MODEL_NOT_IN_ALLOWLIST");
  });

  it("fails closed when authorizationBinding is missing or mismatched on userId, modelId, provider, or endpoint", () => {
    const policy = createDefaultPolicyForPreset("hybrid-cn");

    const missingBinding = evalChecked(
      policy,
      makeValidExplicitRequest({
        authorizationBinding: undefined,
      }),
    );
    expect(missingBinding.allowed).toBe(false);
    expect(missingBinding.reason).toBe("AUTHORIZATION_BINDING_REQUIRED");

    const modelMismatch = evalChecked(
      policy,
      makeValidExplicitRequest({
        requestedCloudModelId: "qwen-max",
        authorizationBinding: {
          userId: "user-synthetic-001",
          modelId: "claude-sonnet-4",
          provider: "anthropic",
        },
      }),
    );
    expect(modelMismatch.allowed).toBe(false);
    expect(modelMismatch.reason).toBe("AUTHORIZATION_BINDING_MISMATCH");

    const providerMismatch = evalChecked(
      policy,
      makeValidExplicitRequest({
        requestedCloudProvider: "openai",
        authorizationBinding: {
          userId: "user-synthetic-001",
          modelId: "claude-sonnet-4",
          provider: "anthropic",
        },
      }),
    );
    expect(providerMismatch.allowed).toBe(false);
    expect(providerMismatch.reason).toBe("AUTHORIZATION_BINDING_MISMATCH");

    const userMismatch = evalChecked(
      policy,
      makeValidExplicitRequest({
        actorUserId: "user-other-999",
        authorizationBinding: {
          userId: "user-synthetic-001",
          modelId: "claude-sonnet-4",
          provider: "anthropic",
        },
      }),
    );
    expect(userMismatch.allowed).toBe(false);
    expect(userMismatch.reason).toBe("AUTHORIZATION_BINDING_MISMATCH");

    const endpointMismatch = evalChecked(
      policy,
      makeValidExplicitRequest({
        requestedCloudEndpoint: "https://evil.example/v1",
        authorizationBinding: {
          userId: "user-synthetic-001",
          modelId: "claude-sonnet-4",
          provider: "anthropic",
          endpoint: "https://approved.example/v1",
        },
      }),
    );
    expect(endpointMismatch.allowed).toBe(false);
    expect(endpointMismatch.reason).toBe("AUTHORIZATION_BINDING_MISMATCH");
  });
});

describe("B-04 — Fail-closed on unknown privacy state & explicit privacy override", () => {
  it("fails closed when lockLocalAttachments=true and hasLocalAttachment is undefined, or blockCloudForSensitiveDocs=true and isSensitiveDoc is undefined", () => {
    const policy = createDefaultPolicyForPreset("hybrid-flagship");

    const unknownAttachment = evalChecked(
      policy,
      makeValidExplicitRequest({
        hasLocalAttachment: undefined,
        isSensitiveDoc: false,
      }),
    );
    expect(unknownAttachment.allowed).toBe(false);
    expect(unknownAttachment.target).toBe("local");
    expect(unknownAttachment.reason).toBe(
      "PRIVACY_LOCK_ATTACHMENT_STATE_UNKNOWN",
    );

    const unknownSensitivity = evalChecked(
      policy,
      makeValidExplicitRequest({
        hasLocalAttachment: false,
        isSensitiveDoc: undefined,
      }),
    );
    expect(unknownSensitivity.allowed).toBe(false);
    expect(unknownSensitivity.target).toBe("local");
    expect(unknownSensitivity.reason).toBe(
      "PRIVACY_LOCK_SENSITIVITY_STATE_UNKNOWN",
    );
  });

  it("blocks known local attachment / sensitive doc unless explicitPrivacyOverride + explicitUserCloudConsent are both true", () => {
    const policy = createDefaultPolicyForPreset("local-only");

    const blocked = evalChecked(
      policy,
      makeValidExplicitRequest({
        hasLocalAttachment: true,
        explicitPrivacyOverride: false,
      }),
    );
    expect(blocked.allowed).toBe(false);
    expect(blocked.reason).toBe("PRIVACY_LOCK_BLOCKED");
    expect(blocked.requiresPrivacyOverride).toBe(true);

    const overridden = evalChecked(
      policy,
      makeValidExplicitRequest({
        hasLocalAttachment: true,
        explicitPrivacyOverride: true,
        explicitUserCloudConsent: true,
      }),
    );
    expect(overridden.allowed).toBe(true);
    expect(overridden.target).toBe("cloud");
    expect(overridden.auditFlags).toEqual({
      overridesPresetALocalOnly: true,
      overridesLocalSlot: true,
      overridesPrivacyLock: true,
      silentFallbackUsed: false,
    });
  });
});

describe("B-05 — Fail-closed on unknown or insufficient monthly budget", () => {
  it("fails closed with BUDGET_STATE_UNKNOWN when monthly cap is configured and monthlyBudgetRemainingUsd is undefined", () => {
    const policy = createDefaultPolicyForPreset("hybrid-cn");
    const unknownBudget = evalChecked(
      policy,
      makeValidExplicitRequest({
        monthlyBudgetLimitUsd: 20,
        monthlyBudgetRemainingUsd: undefined,
      }),
    );
    expect(unknownBudget.allowed).toBe(false);
    expect(unknownBudget.target).toBe("local");
    expect(unknownBudget.reason).toBe("BUDGET_STATE_UNKNOWN");
  });

  it("fails closed with MONTHLY_BUDGET_EXHAUSTED when remaining <= 0 or remaining - estimatedRequestCostUsd < 0 or tokens exhausted", () => {
    const policy = createDefaultPolicyForPreset("custom");

    const zeroRemaining = evalChecked(
      policy,
      makeValidExplicitRequest({
        monthlyBudgetRemainingUsd: 0,
      }),
    );
    expect(zeroRemaining.allowed).toBe(false);
    expect(zeroRemaining.reason).toBe("MONTHLY_BUDGET_EXHAUSTED");

    const costExceedsRemaining = evalChecked(
      policy,
      makeValidExplicitRequest({
        monthlyBudgetRemainingUsd: 0.05,
        estimatedRequestCostUsd: 0.1,
      }),
    );
    expect(costExceedsRemaining.allowed).toBe(false);
    expect(costExceedsRemaining.reason).toBe("MONTHLY_BUDGET_EXHAUSTED");

    const exactRemainingAllowed = evalChecked(
      policy,
      makeValidExplicitRequest({
        monthlyBudgetRemainingUsd: 0.1,
        estimatedRequestCostUsd: 0.1,
      }),
    );
    expect(exactRemainingAllowed.allowed).toBe(true);

    const tokenExhaustedPolicy: ModelRoutingPolicy = {
      ...policy,
      budget: {
        ...policy.budget,
        limitTokens: 1000,
        usedTokens: 1000,
      },
    };
    const tokenExhausted = evalChecked(
      tokenExhaustedPolicy,
      makeValidExplicitRequest({
        monthlyBudgetRemainingUsd: 50,
      }),
    );
    expect(tokenExhausted.allowed).toBe(false);
    expect(tokenExhausted.reason).toBe("MONTHLY_BUDGET_EXHAUSTED");
  });
});

describe("Authorized explicit cloud / private selection succeeds across all 4 presets (A/B/C/D)", () => {
  it("allows bound, consented, authorized explicit cloud selection on A, B, C, and D (including private slot)", () => {
    for (const preset of ModelPolicyPresetSchema.options) {
      const policy = createDefaultPolicyForPreset(preset);
      const decision = evalChecked(
        policy,
        makeValidExplicitRequest({
          slotId: "chat.reasoning",
          allowedCloudModels: ["claude-sonnet-4", "qwen-max"],
        }),
      );
      expect(decision.allowed).toBe(true);
      expect(decision.target).toBe("cloud");
      expect(decision.effectiveModelId).toBe("claude-sonnet-4");
      expect(decision.auditFlags.overridesPresetALocalOnly).toBe(
        preset === "local-only",
      );
      expect(decision.auditFlags.silentFallbackUsed).toBe(false);
    }

    const customBase = createDefaultPolicyForPreset("custom");
    const customPrivate: ModelRoutingPolicy = {
      ...customBase,
      slots: {
        ...customBase.slots,
        "vision.ocr": {
          ...customBase.slots["vision.ocr"],
          target: "private",
          modelId: "private-vl-72b",
        },
      },
    };
    const privateDecision = evalChecked(
      customPrivate,
      makeValidExplicitRequest({
        slotId: "vision.ocr",
        requestedCloudModelId: "private-vl-72b",
        requestedCloudProvider: "private-vpc",
        authorizationBinding: {
          userId: "user-synthetic-001",
          modelId: "private-vl-72b",
          provider: "private-vpc",
        },
      }),
    );
    expect(privateDecision.allowed).toBe(true);
    expect(privateDecision.target).toBe("private");
    expect(privateDecision.reason).toBe("EXPLICIT_PRIVATE_ALLOWED");
    expect(privateDecision.visibilityBadge).toBe("explicit-private-authorized");
  });

  it("rejects all 8 v0.3.22 local model IDs (plus local runtime engine IDs) as requestedCloudModelId while accepting Dec 2026 cloud model IDs under explicit consent + authorizationBinding across A/B/C/D", () => {
    const v0322LocalModelIds = [
      "qwen3.5:4b",
      "qwen3-embedding:0.6b",
      "qwen3-asr-0.6b-int8",
      "pp-ocrv5-mobile",
      "u2netp",
      "flux2-klein-4b",
      "qwen3-tts-0.6b-customvoice",
      "depth-anything-v2-small",
    ] as const;
    const extraLocalEngineIds = [
      "qwen3-tts-q5-k",
      "sensevoice-small-int8",
      "forma-3d-engine",
    ] as const;

    for (const localId of [...v0322LocalModelIds, ...extraLocalEngineIds]) {
      expect(KNOWN_LOCAL_MODEL_IDS.has(localId)).toBe(true);
      for (const preset of ModelPolicyPresetSchema.options) {
        const policy = createDefaultPolicyForPreset(preset);
        for (const variant of [localId, `  ${localId.toUpperCase()}  `]) {
          const decision = evalChecked(
            policy,
            makeValidExplicitRequest({
              requestedCloudModelId: variant,
              authorizationBinding: {
                userId: "user-synthetic-001",
                modelId: variant.trim(),
                provider: "anthropic",
              },
            }),
          );
          expect(decision.allowed).toBe(false);
          expect(decision.target).toBe("local");
          expect(decision.reason).toBe("LOCAL_MODEL_ID_REJECTED_FOR_CLOUD");
        }
      }
    }

    const dec2026CloudModels = [
      { modelId: "qwen4-max", provider: "dashscope" },
      { modelId: "claude-opus-5-5", provider: "anthropic" },
      { modelId: "gpt-6.3-astra", provider: "openai" },
      { modelId: "gemini-4-carbon", provider: "google" },
      { modelId: "deepseek-v4-pro", provider: "deepseek" },
      { modelId: "qwen3-omni-flash", provider: "dashscope" },
      { modelId: "qwen-image-3.0-pro", provider: "dashscope" },
      { modelId: "gpt-image-2.6", provider: "openai" },
      { modelId: "nano-banana-3", provider: "google" },
      { modelId: "qwen-max", provider: "dashscope" },
    ] as const;

    for (const { modelId, provider } of dec2026CloudModels) {
      expect(KNOWN_LOCAL_MODEL_IDS.has(modelId)).toBe(false);

      for (const preset of ModelPolicyPresetSchema.options) {
        const policy = createDefaultPolicyForPreset(preset);
        const actorUserId = "user-dec2026-001";
        const validBinding = { userId: actorUserId, modelId, provider };

        const authorized = evalChecked(
          policy,
          makeValidExplicitRequest({
            actorUserId,
            requestedCloudModelId: modelId,
            requestedCloudProvider: provider,
            authorizationBinding: validBinding,
          }),
        );
        expect(authorized.allowed).toBe(true);
        expect(authorized.target).toBe("cloud");
        expect(authorized.effectiveModelId).toBe(modelId);
        expect(authorized.auditFlags.silentFallbackUsed).toBe(false);

        const silentFallback = evalChecked(
          policy,
          makeValidExplicitRequest({
            actorUserId,
            selectionMode: "silent-fallback",
            requestedCloudModelId: modelId,
            requestedCloudProvider: provider,
            authorizationBinding: validBinding,
          }),
        );
        expect(silentFallback.allowed).toBe(false);
        expect(silentFallback.target).toBe("local");
        expect(silentFallback.reason).toBe(
          preset === "local-only"
            ? "LOCAL_ONLY_SILENT_FALLBACK_FORBIDDEN"
            : "SILENT_FALLBACK_FORBIDDEN",
        );

        const missingConsent = evalChecked(
          policy,
          makeValidExplicitRequest({
            actorUserId,
            explicitUserCloudConsent: false,
            requestedCloudModelId: modelId,
            requestedCloudProvider: provider,
            authorizationBinding: validBinding,
          }),
        );
        expect(missingConsent.allowed).toBe(false);
        expect(missingConsent.target).toBe("local");

        const missingAuth = evalChecked(
          policy,
          makeValidExplicitRequest({
            actorUserId,
            cloudAuthorized: false,
            requestedCloudModelId: modelId,
            requestedCloudProvider: provider,
            authorizationBinding: validBinding,
          }),
        );
        expect(missingAuth.allowed).toBe(false);
        expect(missingAuth.target).toBe("local");
        expect(missingAuth.reason).toBe("CLOUD_AUTH_REQUIRED");
      }
    }
  });
});
