import { describe, expect, it } from "vitest";
import { dualEntryCapabilityGate } from "../src/index";
import {
  DualEntryFeatureAccessDecisionSchema,
  DualEntryFeatureAccessRequestSchema,
  DualEntryFeatureSchema,
  DualEntrySurfaceSchema,
  evaluateDualEntryFeatureAccess,
  type DualEntryFeatureAccessRequest,
} from "../src/dual-entry-capability-gate";
import type { AidtCloudPolicyRequest } from "../src/aidt-cloud-policy";
import {
  createDefaultPolicyForPreset,
  ModelPolicyPresetSchema,
  type ModelRoutingPolicy,
} from "../src/runtime-execution";

function evalGate(
  policy: ModelRoutingPolicy,
  input: DualEntryFeatureAccessRequest,
) {
  const parsed = DualEntryFeatureAccessRequestSchema.parse(input);
  const decision = evaluateDualEntryFeatureAccess(policy, parsed);
  return DualEntryFeatureAccessDecisionSchema.parse(decision);
}

function makeAuthorizedCloudRequest(
  overrides: Partial<AidtCloudPolicyRequest> = {},
): AidtCloudPolicyRequest {
  const modelId = overrides.requestedCloudModelId ?? "claude-sonnet-4";
  const provider = overrides.requestedCloudProvider ?? "anthropic";
  const actorUserId = overrides.actorUserId ?? "user-synthetic-gate-001";
  return {
    slotId: "chat.reasoning",
    selectionMode: "explicit-user",
    requestedCloudModelId: modelId,
    requestedCloudProvider: provider,
    actorUserId,
    authorizationBinding: {
      userId: actorUserId,
      modelId,
      provider,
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

describe("dual-entry-capability-gate schema strictness", () => {
  it("exports dualEntryCapabilityGate barrel and rejects unknown fields and invalid surfaces/features", () => {
    expect(dualEntryCapabilityGate.evaluateDualEntryFeatureAccess).toBe(
      evaluateDualEntryFeatureAccess,
    );
    expect(() =>
      DualEntryFeatureAccessRequestSchema.parse({
        entrySurface: "mobile",
        feature: "skill",
        executionTarget: "local",
      }),
    ).toThrow();

    expect(() =>
      DualEntryFeatureAccessRequestSchema.parse({
        entrySurface: "desktop",
        feature: "aidt",
        executionTarget: "local",
        extraField: true,
      }),
    ).toThrow();
  });
});

describe("Local execution gate across all 4 features (skill, mcp, digital-expert, aidt)", () => {
  const presetA = createDefaultPolicyForPreset("local-only");
  const presetC = createDefaultPolicyForPreset("hybrid-flagship");

  it("browser + local ALWAYS fails closed with BROWSER_LOCAL_EXECUTION_UNSUPPORTED and never silently falls back to cloud", () => {
    for (const feature of DualEntryFeatureSchema.options) {
      const decision = evalGate(presetC, {
        entrySurface: "browser",
        feature,
        executionTarget: "local",
        localRuntimeReady: true,
        requiredModelInstalled: true,
        cloudRequest: makeAuthorizedCloudRequest(),
      });
      expect(decision.allowed).toBe(false);
      expect(decision.effectiveTarget).toBe("blocked");
      expect(decision.reason).toBe("BROWSER_LOCAL_EXECUTION_UNSUPPORTED");
      expect(decision.recoveryAction).toBe("switch-to-desktop-or-select-cloud");
      expect(decision.visibilityBadge).toBe("blocked-fail-closed");
      expect(decision.silentCloudFallbackBlocked).toBe(true);
      expect(decision.cloudDecision).toBeUndefined();
    }
  });

  it("desktop + local fails closed when localRuntimeReady is false or unknown (never silently falls back to cloud)", () => {
    for (const feature of DualEntryFeatureSchema.options) {
      for (const runtimeState of [false, undefined] as const) {
        const decision = evalGate(presetC, {
          entrySurface: "desktop",
          feature,
          executionTarget: "local",
          localRuntimeReady: runtimeState,
          requiredModelInstalled: true,
          cloudRequest: makeAuthorizedCloudRequest(),
        });
        expect(decision.allowed).toBe(false);
        expect(decision.effectiveTarget).toBe("blocked");
        expect(decision.reason).toBe("LOCAL_RUNTIME_NOT_RUNNING");
        expect(decision.recoveryAction).toBe("start-local-ollama");
        expect(decision.silentCloudFallbackBlocked).toBe(true);
      }
    }
  });

  it("desktop + local fails closed when requiredModelInstalled is false or unknown (never silently falls back to cloud)", () => {
    for (const feature of DualEntryFeatureSchema.options) {
      for (const installedState of [false, undefined] as const) {
        const decision = evalGate(presetC, {
          entrySurface: "desktop",
          feature,
          executionTarget: "local",
          localRuntimeReady: true,
          requiredModelInstalled: installedState,
          cloudRequest: makeAuthorizedCloudRequest(),
        });
        expect(decision.allowed).toBe(false);
        expect(decision.effectiveTarget).toBe("blocked");
        expect(decision.reason).toBe("LOCAL_MODEL_NOT_INSTALLED");
        expect(decision.recoveryAction).toBe("download-local-model");
        expect(decision.silentCloudFallbackBlocked).toBe(true);
      }
    }
  });

  it("desktop + local allows execution across all 4 features when runtime is ready and model is installed", () => {
    for (const feature of DualEntryFeatureSchema.options) {
      const decision = evalGate(presetA, {
        entrySurface: "desktop",
        feature,
        executionTarget: "local",
        localRuntimeReady: true,
        requiredModelInstalled: true,
      });
      expect(decision.allowed).toBe(true);
      expect(decision.effectiveTarget).toBe("local");
      expect(decision.reason).toBe("LOCAL_EXECUTION_ALLOWED");
      expect(decision.recoveryAction).toBe("none");
      expect(decision.visibilityBadge).toBe("local-default");
      expect(decision.silentCloudFallbackBlocked).toBe(false);
    }
  });
});

describe("Cloud execution gate across desktop & browser and all 4 features", () => {
  it("fails closed when executionTarget=cloud but cloudRequest is omitted", () => {
    const policy = createDefaultPolicyForPreset("hybrid-cn");
    for (const entrySurface of DualEntrySurfaceSchema.options) {
      const decision = evalGate(policy, {
        entrySurface,
        feature: "skill",
        executionTarget: "cloud",
      });
      expect(decision.allowed).toBe(false);
      expect(decision.effectiveTarget).toBe("blocked");
      expect(decision.reason).toBe("CLOUD_REQUEST_REQUIRED");
      expect(decision.recoveryAction).toBe(
        "grant-explicit-cloud-authorization",
      );
    }
  });

  it("allows authorized, consented, bound explicit cloud execution on both desktop and browser across all 4 presets (A/B/C/D) and all 4 features", () => {
    for (const preset of ModelPolicyPresetSchema.options) {
      const policy = createDefaultPolicyForPreset(preset);
      for (const entrySurface of DualEntrySurfaceSchema.options) {
        for (const feature of DualEntryFeatureSchema.options) {
          const decision = evalGate(policy, {
            entrySurface,
            feature,
            executionTarget: "cloud",
            cloudRequest: makeAuthorizedCloudRequest(),
          });
          expect(decision.allowed).toBe(true);
          expect(decision.effectiveTarget).toBe("cloud");
          expect(decision.recoveryAction).toBe("none");
          expect(decision.cloudDecision?.allowed).toBe(true);
          expect(
            decision.cloudDecision?.auditFlags.overridesPresetALocalOnly,
          ).toBe(preset === "local-only");
          expect(decision.cloudDecision?.auditFlags.silentFallbackUsed).toBe(
            false,
          );
        }
      }
    }
  });

  it("delegates unauthorized, silent-fallback, privacy-lock, and budget denials to evaluateAidtCloudSelection (fail closed)", () => {
    const base = createDefaultPolicyForPreset("hybrid-flagship");
    const laxPolicy: ModelRoutingPolicy = {
      ...base,
      fallbackRules: {
        ...base.fallbackRules,
        requireCloudAuthorization: false,
      },
    };

    // Unauthorized fails closed even when requireCloudAuthorization=false
    const unauth = evalGate(laxPolicy, {
      entrySurface: "browser",
      feature: "mcp",
      executionTarget: "cloud",
      cloudRequest: makeAuthorizedCloudRequest({ cloudAuthorized: false }),
    });
    expect(unauth.allowed).toBe(false);
    expect(unauth.effectiveTarget).toBe("blocked");
    expect(unauth.reason).toBe("CLOUD_AUTH_REQUIRED");
    expect(unauth.recoveryAction).toBe("grant-explicit-cloud-authorization");

    // Silent-fallback is unconditionally forbidden across A/B/C/D on both surfaces
    for (const preset of ModelPolicyPresetSchema.options) {
      const policy = createDefaultPolicyForPreset(preset);
      const silent = evalGate(policy, {
        entrySurface: "desktop",
        feature: "digital-expert",
        executionTarget: "cloud",
        cloudRequest: makeAuthorizedCloudRequest({
          selectionMode: "silent-fallback",
        }),
      });
      expect(silent.allowed).toBe(false);
      expect(silent.effectiveTarget).toBe("blocked");
      expect(silent.silentCloudFallbackBlocked).toBe(true);
      expect(silent.cloudDecision?.auditFlags.silentFallbackUsed).toBe(false);
    }

    // Privacy lock maps to review-privacy-lock
    const privacyBlocked = evalGate(base, {
      entrySurface: "browser",
      feature: "aidt",
      executionTarget: "cloud",
      cloudRequest: makeAuthorizedCloudRequest({
        hasLocalAttachment: true,
        explicitPrivacyOverride: false,
      }),
    });
    expect(privacyBlocked.allowed).toBe(false);
    expect(privacyBlocked.reason).toBe("PRIVACY_LOCK_BLOCKED");
    expect(privacyBlocked.recoveryAction).toBe("review-privacy-lock");

    // Budget exhausted maps to top-up-or-wait-budget
    const budgetExhausted = evalGate(base, {
      entrySurface: "desktop",
      feature: "skill",
      executionTarget: "cloud",
      cloudRequest: makeAuthorizedCloudRequest({
        monthlyBudgetRemainingUsd: 0,
      }),
    });
    expect(budgetExhausted.allowed).toBe(false);
    expect(budgetExhausted.reason).toBe("MONTHLY_BUDGET_EXHAUSTED");
    expect(budgetExhausted.recoveryAction).toBe("top-up-or-wait-budget");
  });
});
