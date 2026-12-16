import { describe, expect, it, vi } from "vitest";
import {
  createDefaultPolicyForPreset,
  type ModelPolicyPreset,
  type ModelRoutingPolicy,
} from "@repo/contracts/runtime-execution";
import {
  createWebRuntimeExecutor,
  resolveExecutorCloudDecision,
  type ExecutorCloudSelectionContext,
} from "../../lib/runtime-executor";
import { buildChatRoutePlan } from "../../lib/chat-capability-router";
import {
  EIGHT_MODEL_CATALOG,
  MODEL_ID_ALIAS_MAP,
  evaluateEightModelStatusPayload,
  getEightModelCatalogEntry,
  resolveAllEightModelsReadiness,
  resolveCanonicalEightModelId,
  resolveEightModelReadiness,
  type EightModelCanonicalId,
} from "../../lib/eight-model-readiness";

const ALL_PRESETS: readonly ModelPolicyPreset[] = [
  "local-only",
  "hybrid-cn",
  "hybrid-flagship",
  "custom",
];

const DEC_2026_CLOUD_MODELS: readonly {
  readonly modelId: string;
  readonly provider: string;
}[] = [
  { modelId: "qwen4-max", provider: "dashscope" },
  { modelId: "claude-opus-5-5", provider: "anthropic" },
  { modelId: "gpt-6.3-astra", provider: "openai" },
  { modelId: "gemini-4-carbon", provider: "google" },
  { modelId: "deepseek-v4-pro", provider: "deepseek" },
];

const V0_3_22_CANONICAL_LOCAL_IDS: readonly EightModelCanonicalId[] = [
  "qwen3.5:4b",
  "qwen3-embedding:0.6b",
  "qwen3-asr-0.6b-int8",
  "pp-ocrv5-mobile",
  "u2netp",
  "flux2-klein-4b",
  "qwen3-tts-0.6b-customvoice",
  "depth-anything-v2-small",
];

const LOCAL_GATEWAY = "http://127.0.0.1:17420";
const CLOUD_ENDPOINT = "https://cloud.invalid";

function makeValidCloudSelection(
  overrides: Partial<ExecutorCloudSelectionContext> = {},
): ExecutorCloudSelectionContext {
  const modelId = overrides.requestedCloudModelId ?? "gpt-4o";
  const provider = overrides.requestedCloudProvider ?? "openai";
  const actorUserId = overrides.actorUserId ?? "user-42";
  const endpoint = overrides.requestedCloudEndpoint ?? CLOUD_ENDPOINT;
  return {
    selectionMode: "explicit-user",
    requestedCloudModelId: modelId,
    requestedCloudProvider: provider,
    requestedCloudEndpoint: endpoint,
    actorUserId,
    authorizationBinding: {
      userId: actorUserId,
      modelId,
      provider,
      endpoint,
    },
    explicitUserCloudConsent: true,
    explicitPrivacyOverride: false,
    hasLocalAttachment: false,
    isSensitiveDoc: false,
    monthlyBudgetLimitUsd: 50,
    monthlyBudgetRemainingUsd: 25,
    estimatedRequestCostUsd: 0.5,
    ...overrides,
  };
}

function makePermissivePolicy(preset: ModelPolicyPreset): ModelRoutingPolicy {
  const policy = createDefaultPolicyForPreset(preset);
  // Even if legacy slot/fallback flags try to enable silent fallback or bypass auth,
  // B-01 / B-02 / B-06 must still reject silent fallback and require full policy clearance.
  policy.fallbackRules.onLocalUnavailable = "fallback-cloud";
  policy.fallbackRules.requireCloudAuthorization = false;
  policy.slots["chat.fast"].fallbackToCloud = true;
  return policy;
}

describe("B-06 A/B/C/D Executor & Chat Router Wiring", () => {
  describe("1. Silent cloud fallback is REJECTED across ALL 4 presets (A/B/C/D)", () => {
    it.each(ALL_PRESETS)(
      "runtime-executor rejects silent cloud fallback under preset %s when local gateway is unavailable (0 cloud calls)",
      async (preset) => {
        const cloudCalls: string[] = [];
        const fetchMock = vi.fn<typeof fetch>(async (url) => {
          const urlStr = String(url);
          if (urlStr.startsWith(CLOUD_ENDPOINT)) {
            cloudCalls.push(urlStr);
            return Response.json({
              choices: [{ message: { content: "should-never-happen" } }],
            });
          }
          throw new Error("ECONNREFUSED");
        });

        const executor = createWebRuntimeExecutor({
          localGatewayUrl: LOCAL_GATEWAY,
          cloudEndpoint: CLOUD_ENDPOINT,
          policy: makePermissivePolicy(preset),
          fetchImpl: fetchMock,
        });

        // Default local-first invocation with local down -> must fail closed, 0 cloud calls
        const res = await executor.execute({
          capability: "text.generate",
          executionMode: "hybrid-ai",
          cloudAuthorized: true,
          input: { prompt: "hello" },
        });

        expect(res.ok).toBe(false);
        expect(res.errorCode).toBe(
          preset === "local-only"
            ? "LOCAL_ONLY_SILENT_FALLBACK_FORBIDDEN"
            : "SILENT_FALLBACK_FORBIDDEN",
        );
        expect(res.modeBadge).toBe("local-default");
        expect(res.auditFlags?.silentFallbackUsed).toBe(false);
        expect(res.provenance?.fallbackTriggered).toBe(false);
        expect(cloudCalls).toHaveLength(0);

        // Explicit selectionMode: "silent-fallback" -> also unconditionally rejected, 0 cloud calls
        const explicitSilent = await executor.execute({
          capability: "text.generate",
          cloudAuthorized: true,
          input: { prompt: "hello" },
          cloudSelection: {
            selectionMode: "silent-fallback",
            explicitUserCloudConsent: true,
          },
        });
        expect(explicitSilent.ok).toBe(false);
        expect(explicitSilent.errorCode).toBe(
          preset === "local-only"
            ? "LOCAL_ONLY_SILENT_FALLBACK_FORBIDDEN"
            : "SILENT_FALLBACK_FORBIDDEN",
        );
        expect(cloudCalls).toHaveLength(0);
      },
    );

    it.each(ALL_PRESETS)(
      "chat-capability-router rejects silent cloud fallback under preset %s when local probe is unhealthy",
      (preset) => {
        const plan = buildChatRoutePlan({
          securityMode: "hybrid-ai",
          probe: {
            healthy: false,
            availableCapabilities: [],
            readyTextModelId: null,
          },
          hasAuthenticatedSession: true,
          cloudAuthorized: true,
          policy: makePermissivePolicy(preset),
          slotId: "chat.fast",
          locale: "en",
        });

        expect(plan.target).toBe("blocked");
        expect(plan.billingMode).toBe("local-zero-credit");
        expect(plan.reasonCode).toBe(
          preset === "local-only"
            ? "LOCAL_ONLY_SILENT_FALLBACK_FORBIDDEN"
            : "SILENT_FALLBACK_FORBIDDEN",
        );
        expect(plan.modeBadge).toBe("local-default");
        expect(plan.auditFlags?.silentFallbackUsed).toBe(false);
      },
    );
  });

  describe("2. Explicit user cloud selection SUCCEEDS across A/B/C/D with visible modeBadge & auditFlags", () => {
    it.each(ALL_PRESETS)(
      "runtime-executor allows authorized explicit cloud selection under preset %s",
      async (preset) => {
        const cloudUrls: string[] = [];
        const fetchMock = vi.fn<typeof fetch>(async (url) => {
          cloudUrls.push(String(url));
          return Response.json({
            model: "gpt-4o",
            choices: [{ message: { content: `cloud-ok-${preset}` } }],
          });
        });

        const executor = createWebRuntimeExecutor({
          localGatewayUrl: LOCAL_GATEWAY,
          cloudEndpoint: CLOUD_ENDPOINT,
          cloudApiKey: "sk-test",
          policy: createDefaultPolicyForPreset(preset),
          fetchImpl: fetchMock,
        });

        const res = await executor.execute({
          capability: "text.generate",
          cloudAuthorized: true,
          input: { prompt: "analyze architecture" },
          cloudSelection: makeValidCloudSelection(),
        });

        expect(res.ok).toBe(true);
        expect(res.output?.text).toBe(`cloud-ok-${preset}`);
        expect(cloudUrls).toEqual([`${CLOUD_ENDPOINT}/v1/chat/completions`]);
        expect(res.provenance?.actualTarget).toBe("cloud");
        expect(res.provenance?.fallbackTriggered).toBe(false);
        expect(res.auditFlags?.silentFallbackUsed).toBe(false);

        if (preset === "local-only") {
          expect(res.modeBadge).toBe("explicit-cloud-overriding-preset-a");
          expect(res.auditFlags?.overridesPresetALocalOnly).toBe(true);
          expect(res.auditFlags?.overridesLocalSlot).toBe(true);
        } else {
          expect(res.modeBadge).toBe("explicit-cloud-authorized");
          expect(res.auditFlags?.overridesPresetALocalOnly).toBe(false);
        }
      },
    );

    it.each(ALL_PRESETS)(
      "chat-capability-router routes to cloud-api under preset %s when explicit selection passes shared gate",
      (preset) => {
        const plan = buildChatRoutePlan({
          securityMode: preset === "local-only" ? "local-only" : "hybrid-ai",
          probe: {
            healthy: false,
            availableCapabilities: [],
            readyTextModelId: null,
          },
          hasAuthenticatedSession: true,
          cloudAuthorized: true,
          policy: createDefaultPolicyForPreset(preset),
          slotId: "chat.fast",
          cloudSelection: makeValidCloudSelection(),
        });

        expect(plan.target).toBe("cloud-api");
        expect(plan.billingMode).toBe("cloud-credit");
        expect(plan.modelId).toBe("gpt-4o");
        expect(plan.auditFlags?.silentFallbackUsed).toBe(false);
        if (preset === "local-only") {
          expect(plan.modeBadge).toBe("explicit-cloud-overriding-preset-a");
          expect(plan.auditFlags?.overridesPresetALocalOnly).toBe(true);
        } else {
          expect(plan.modeBadge).toBe("explicit-cloud-authorized");
        }
      },
    );

    it.each(DEC_2026_CLOUD_MODELS)(
      "supports Dec 2026 verified cloud model $modelId ($provider) across all 4 presets including Preset A local-only",
      async ({ modelId, provider }) => {
        for (const preset of ALL_PRESETS) {
          const sentModels: string[] = [];
          const fetchMock = vi.fn<typeof fetch>(async (_url, init) => {
            const body = JSON.parse(String(init?.body)) as { model: string };
            sentModels.push(body.model);
            return Response.json({
              model: modelId,
              choices: [{ message: { content: `ok-${modelId}-${preset}` } }],
            });
          });

          const executor = createWebRuntimeExecutor({
            localGatewayUrl: LOCAL_GATEWAY,
            cloudEndpoint: CLOUD_ENDPOINT,
            cloudApiKey: "sk-dec2026",
            policy: createDefaultPolicyForPreset(preset),
            fetchImpl: fetchMock,
          });

          const selection = makeValidCloudSelection({
            requestedCloudModelId: modelId,
            requestedCloudProvider: provider,
          });

          const res = await executor.execute({
            capability: "chat.reasoning",
            slotId: "chat.reasoning",
            cloudAuthorized: true,
            input: { prompt: "verify Dec 2026 cloud model routing" },
            cloudSelection: selection,
          });

          expect(res.ok).toBe(true);
          expect(sentModels).toEqual([modelId]);
          expect(res.provenance?.modelId).toBe(modelId);
          expect(res.provenance?.actualTarget).toBe("cloud");
          expect(res.auditFlags?.silentFallbackUsed).toBe(false);

          const plan = buildChatRoutePlan({
            securityMode: preset === "local-only" ? "local-only" : "hybrid-ai",
            probe: {
              healthy: false,
              availableCapabilities: [],
              readyTextModelId: null,
            },
            hasAuthenticatedSession: true,
            cloudAuthorized: true,
            policy: createDefaultPolicyForPreset(preset),
            slotId: "chat.reasoning",
            cloudSelection: selection,
          });
          expect(plan.target).toBe("cloud-api");
          expect(plan.modelId).toBe(modelId);
        }
      },
    );
  });

  describe("3. Fail-closed enforcement on missing consent, auth, binding, privacy lock, or budget", () => {
    it("fails closed with 0 cloud calls when explicit consent is missing", async () => {
      const fetchMock = vi.fn<typeof fetch>();
      const executor = createWebRuntimeExecutor({
        cloudEndpoint: CLOUD_ENDPOINT,
        policy: createDefaultPolicyForPreset("local-only"),
        fetchImpl: fetchMock,
      });

      const res = await executor.execute({
        capability: "text.generate",
        cloudAuthorized: true,
        input: { prompt: "hi" },
        cloudSelection: makeValidCloudSelection({
          explicitUserCloudConsent: false,
        }),
      });

      expect(res.ok).toBe(false);
      expect(res.errorCode).toBe("PRESET_A_EXPLICIT_CONSENT_REQUIRED");
      expect(res.modeBadge).toBe("blocked-fail-closed");
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("fails closed with 0 cloud calls when unauthorized (even if requireCloudAuthorization is false or BYOK endpoint set without key)", async () => {
      const policy = createDefaultPolicyForPreset("hybrid-cn");
      policy.fallbackRules.requireCloudAuthorization = false;
      policy.byok.enabled = true;
      policy.byok.endpoint = CLOUD_ENDPOINT;
      policy.byok.apiKeyConfigured = false;

      const fetchMock = vi.fn<typeof fetch>();
      const executor = createWebRuntimeExecutor({
        cloudEndpoint: CLOUD_ENDPOINT,
        policy,
        fetchImpl: fetchMock,
      });

      const res = await executor.execute({
        capability: "text.generate",
        cloudAuthorized: false,
        input: { prompt: "hi" },
        cloudSelection: makeValidCloudSelection(),
      });

      expect(res.ok).toBe(false);
      expect(res.errorCode).toBe("CLOUD_AUTH_REQUIRED");
      expect(res.modeBadge).toBe("blocked-fail-closed");
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("fails closed with 0 cloud calls when privacy lock is active without explicit override", async () => {
      const fetchMock = vi.fn<typeof fetch>();
      const executor = createWebRuntimeExecutor({
        cloudEndpoint: CLOUD_ENDPOINT,
        policy: createDefaultPolicyForPreset("hybrid-flagship"),
        fetchImpl: fetchMock,
      });

      const res = await executor.execute({
        capability: "text.generate",
        cloudAuthorized: true,
        hasLocalAttachment: true,
        input: { prompt: "summarize confidential file" },
        cloudSelection: makeValidCloudSelection({
          hasLocalAttachment: true,
          explicitPrivacyOverride: false,
        }),
      });

      expect(res.ok).toBe(false);
      expect(res.errorCode).toBe("PRIVACY_LOCK_BLOCKED");
      expect(res.modeBadge).toBe("blocked-fail-closed");
      expect(fetchMock).not.toHaveBeenCalled();

      // Unknown attachment state also fails closed (B-04)
      const unknownRes = await executor.execute({
        capability: "text.generate",
        cloudAuthorized: true,
        input: { prompt: "unknown attachment state" },
        cloudSelection: makeValidCloudSelection({
          hasLocalAttachment: undefined,
        }),
      });
      expect(unknownRes.ok).toBe(false);
      expect(unknownRes.errorCode).toBe("PRIVACY_LOCK_ATTACHMENT_STATE_UNKNOWN");
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("fails closed with 0 cloud calls when monthly budget is exhausted or unknown", async () => {
      const fetchMock = vi.fn<typeof fetch>();
      const executor = createWebRuntimeExecutor({
        cloudEndpoint: CLOUD_ENDPOINT,
        policy: createDefaultPolicyForPreset("custom"),
        fetchImpl: fetchMock,
      });

      const exhausted = await executor.execute({
        capability: "text.generate",
        cloudAuthorized: true,
        input: { prompt: "budget spent" },
        cloudSelection: makeValidCloudSelection({
          monthlyBudgetLimitUsd: 20,
          monthlyBudgetRemainingUsd: 0.1,
          estimatedRequestCostUsd: 0.5,
        }),
      });
      expect(exhausted.ok).toBe(false);
      expect(exhausted.errorCode).toBe("MONTHLY_BUDGET_EXHAUSTED");
      expect(fetchMock).not.toHaveBeenCalled();

      const unknownBudget = await executor.execute({
        capability: "text.generate",
        cloudAuthorized: true,
        input: { prompt: "budget unknown" },
        cloudSelection: makeValidCloudSelection({
          monthlyBudgetLimitUsd: 20,
          monthlyBudgetRemainingUsd: undefined,
        }),
      });
      expect(unknownBudget.ok).toBe(false);
      expect(unknownBudget.errorCode).toBe("BUDGET_STATE_UNKNOWN");
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("rejects all v0.3.22 local model IDs from masquerading as cloud models with 0 network calls", async () => {
      const fetchMock = vi.fn<typeof fetch>();
      const executor = createWebRuntimeExecutor({
        cloudEndpoint: CLOUD_ENDPOINT,
        policy: createDefaultPolicyForPreset("hybrid-flagship"),
        fetchImpl: fetchMock,
      });

      for (const localId of V0_3_22_CANONICAL_LOCAL_IDS) {
        const res = await executor.execute({
          capability: "text.generate",
          cloudAuthorized: true,
          input: { prompt: "attempt local model over cloud" },
          cloudSelection: makeValidCloudSelection({
            requestedCloudModelId: localId,
            requestedCloudProvider: "openai",
          }),
        });
        expect(res.ok).toBe(false);
        expect(res.errorCode).toBe("LOCAL_MODEL_ID_REJECTED_FOR_CLOUD");
      }
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("resolveExecutorCloudDecision returns structured { allowed, target, reasonCode, modeBadge, auditFlags }", () => {
      const policy = createDefaultPolicyForPreset("local-only");
      const decision = resolveExecutorCloudDecision(policy, {
        slotId: "chat.fast",
        selectionMode: "explicit-user",
        requestedCloudModelId: "claude-opus-5-5",
        requestedCloudProvider: "anthropic",
        actorUserId: "u1",
        authorizationBinding: {
          userId: "u1",
          modelId: "claude-opus-5-5",
          provider: "anthropic",
        },
        cloudAuthorized: true,
        explicitUserCloudConsent: true,
        hasLocalAttachment: false,
        isSensitiveDoc: false,
        monthlyBudgetLimitUsd: 100,
        monthlyBudgetRemainingUsd: 80,
      });

      expect(decision).toMatchObject({
        allowed: true,
        target: "cloud",
        reasonCode: "LOCAL_ONLY_EXPLICIT_CLOUD_OVERRIDE_ALLOWED",
        modeBadge: "explicit-cloud-overriding-preset-a",
        auditFlags: {
          overridesPresetALocalOnly: true,
          overridesLocalSlot: true,
          overridesPrivacyLock: false,
          silentFallbackUsed: false,
        },
      });
    });
  });

  describe("4. 8-Model Thin-Client Readiness State Machine (B10 / v0.3.22)", () => {
    it("catalog defines all 8 v0.3.22 canonical models and roles with bundledByDefault: false and downloadOnDemand: true", () => {
      expect(EIGHT_MODEL_CATALOG).toHaveLength(8);
      const roles = EIGHT_MODEL_CATALOG.map((m) => m.role);
      expect(roles).toEqual([
        "LLM",
        "VLM",
        "Embedding",
        "OCR",
        "ASR",
        "TTS",
        "Image",
        "3D",
      ]);
      expect(new Set(EIGHT_MODEL_CATALOG.map((m) => m.id))).toEqual(
        new Set(V0_3_22_CANONICAL_LOCAL_IDS),
      );
      for (const entry of EIGHT_MODEL_CATALOG) {
        expect(entry.bundledByDefault).toBe(false);
        expect(entry.downloadOnDemand).toBe(true);
      }
    });

    it("MODEL_ID_ALIAS_MAP cleanly resolves both v0.3.22 canonical IDs and legacy/AIDT aliases", () => {
      const expectedPairs: readonly [string, EightModelCanonicalId][] = [
        // v0.3.22 canonical IDs
        ["qwen3.5:4b", "qwen3.5:4b"],
        ["qwen3-embedding:0.6b", "qwen3-embedding:0.6b"],
        ["qwen3-asr-0.6b-int8", "qwen3-asr-0.6b-int8"],
        ["pp-ocrv5-mobile", "pp-ocrv5-mobile"],
        ["u2netp", "u2netp"],
        ["flux2-klein-4b", "flux2-klein-4b"],
        ["qwen3-tts-0.6b-customvoice", "qwen3-tts-0.6b-customvoice"],
        ["depth-anything-v2-small", "depth-anything-v2-small"],
        // Legacy & AIDT aliases
        ["qwen3.5:9b", "qwen3.5:4b"],
        ["ollama:qwen3.5:4b", "qwen3.5:4b"],
        ["qwen3-tts-q5-k", "qwen3-tts-0.6b-customvoice"],
        ["sensevoice-small-int8", "qwen3-asr-0.6b-int8"],
        ["sherpa-sense-voice", "qwen3-asr-0.6b-int8"],
        ["flux-2-klein-4b", "flux2-klein-4b"],
        ["forma-3d-engine", "depth-anything-v2-small"],
      ];

      for (const [aliasOrId, expectedCanonical] of expectedPairs) {
        expect(MODEL_ID_ALIAS_MAP[aliasOrId]).toBe(expectedCanonical);
        expect(resolveCanonicalEightModelId(aliasOrId)).toBe(expectedCanonical);
        expect(getEightModelCatalogEntry(aliasOrId)?.id).toBe(expectedCanonical);
      }
    });

    it("evaluates v0.3.22 8-model status payload as 8/8 ready when all 8 models are installed, and reports accurate missing/failed states without marking listed-only models ready", () => {
      // 1. All 8 v0.3.22 canonical models genuinely installed -> 8/8 ready
      const allReadySummary = evaluateEightModelStatusPayload({
        ok: true,
        ollama_running: true,
        models: ["qwen3.5:4b", "qwen3-embedding:0.6b"],
        catalog: V0_3_22_CANONICAL_LOCAL_IDS.map((id) => ({
          id,
          installed: true,
          status: "installed",
        })),
      });
      expect(allReadySummary.totalCount).toBe(8);
      expect(allReadySummary.readyCount).toBe(8);
      expect(allReadySummary.summaryLabel).toBe("8/8");
      expect(allReadySummary.allReady).toBe(true);
      expect(allReadySummary.missingModelIds).toEqual([]);
      expect(allReadySummary.failedModelIds).toEqual([]);

      // 2. Legacy / AIDT alias payload also resolves to 8/8 ready
      const aliasedReadySummary = evaluateEightModelStatusPayload({
        ok: true,
        ollama_running: true,
        catalog: [
          { id: "ollama:qwen3.5:4b", installed: true, status: "installed" },
          { id: "qwen3-embedding:0.6b", installed: true, status: "installed" },
          { id: "sherpa-sense-voice", installed: true, status: "installed" },
          { id: "pp-ocrv5-mobile", installed: true, status: "installed" },
          { id: "u2netp", installed: true, status: "installed" },
          { id: "flux-2-klein-4b", installed: true, status: "installed" },
          { id: "qwen3-tts-q5-k", installed: true, status: "installed" },
          { id: "forma-3d-engine", installed: true, status: "installed" },
        ],
      });
      expect(aliasedReadySummary.readyCount).toBe(8);
      expect(aliasedReadySummary.summaryLabel).toBe("8/8");
      expect(aliasedReadySummary.allReady).toBe(true);

      // 3. Listed-only catalog entries (installed omitted / idle / false) MUST NEVER be marked ready
      const listedOnlySummary = evaluateEightModelStatusPayload({
        ok: true,
        ollama_running: true,
        catalog: V0_3_22_CANONICAL_LOCAL_IDS.map((id) => ({
          id,
          status: "idle",
        })),
      });
      expect(listedOnlySummary.readyCount).toBe(0);
      expect(listedOnlySummary.summaryLabel).toBe("0/8");
      expect(listedOnlySummary.allReady).toBe(false);
      expect(listedOnlySummary.missingModelIds).toHaveLength(8);
      expect(
        listedOnlySummary.items.every(
          (item) =>
            item.health === "missing" && !item.readiness.canExecuteLocally,
        ),
      ).toBe(true);

      // 4. Mixed unready payload: missing models, failed models (error + sha256Invalid + truncated bytes), and stopped Ollama
      const mixedSummary = evaluateEightModelStatusPayload({
        ok: true,
        ollama_running: false,
        catalog: [
          { id: "qwen3.5:4b", installed: true, status: "installed" }, // ollama stopped -> missing
          { id: "qwen3-embedding:0.6b", installed: true, status: "installed" }, // ollama stopped -> missing
          { id: "qwen3-asr-0.6b-int8", installed: false, status: "idle" }, // uninstalled -> missing
          {
            id: "pp-ocrv5-mobile",
            installed: false,
            status: "error",
            errorCode: "SHA256_MISMATCH",
          }, // failed
          {
            id: "u2netp",
            installed: true,
            status: "installed",
            sha256Invalid: true,
          }, // failed
          {
            id: "flux2-klein-4b",
            installed: true,
            status: "installed",
            downloadedBytes: 512,
            totalBytes: 4096,
          }, // truncated -> failed
          {
            id: "qwen3-tts-0.6b-customvoice",
            installed: true,
            status: "installed",
          }, // ready
          {
            id: "depth-anything-v2-small",
            installed: true,
            status: "installed",
          }, // ready
        ],
      });
      expect(mixedSummary.readyCount).toBe(2);
      expect(mixedSummary.summaryLabel).toBe("2/8");
      expect(mixedSummary.allReady).toBe(false);
      expect(mixedSummary.readyModelIds).toEqual([
        "qwen3-tts-0.6b-customvoice",
        "depth-anything-v2-small",
      ]);
      expect(mixedSummary.missingModelIds).toEqual([
        "qwen3.5:4b",
        "qwen3-embedding:0.6b",
        "qwen3-asr-0.6b-int8",
      ]);
      expect(mixedSummary.failedModelIds).toEqual([
        "u2netp",
        "pp-ocrv5-mobile",
        "flux2-klein-4b",
      ]);
    });

    it("enforces honest thin-client lifecycle and NEVER marks ready without runtime + verified weights", () => {
      const runtimeMissing = resolveEightModelReadiness({
        modelId: "qwen3.5:4b",
        runtimeInstalled: false,
        weightsPresent: true,
        weightsVerified: true,
      });
      expect(runtimeMissing.state).toBe("runtime-missing");
      expect(runtimeMissing.canExecuteLocally).toBe(false);
      expect(runtimeMissing.simulatedLocalAllowed).toBe(false);

      const uninstalled = resolveEightModelReadiness({
        modelId: "qwen3.5:4b",
        runtimeInstalled: true,
        runtimeRunning: true,
        weightsPresent: false,
        weightsVerified: false,
      });
      expect(uninstalled.state).toBe("uninstalled");
      expect(uninstalled.canExecuteLocally).toBe(false);

      const downloading = resolveEightModelReadiness({
        modelId: "qwen3.5:4b",
        runtimeInstalled: true,
        runtimeRunning: true,
        weightsPresent: false,
        weightsVerified: false,
        downloadInProgress: true,
        downloadProgressPct: 42,
      });
      expect(downloading.state).toBe("downloading");
      expect(downloading.progressPct).toBe(42);
      expect(downloading.canExecuteLocally).toBe(false);

      const unverified = resolveEightModelReadiness({
        modelId: "qwen3.5:4b",
        runtimeInstalled: true,
        runtimeRunning: true,
        weightsPresent: true,
        weightsVerified: false,
      });
      expect(unverified.state).toBe("verifying");
      expect(unverified.canExecuteLocally).toBe(false);

      const ready = resolveEightModelReadiness({
        modelId: "qwen3.5:4b",
        runtimeInstalled: true,
        runtimeRunning: true,
        weightsPresent: true,
        weightsVerified: true,
      });
      expect(ready.state).toBe("ready");
      expect(ready.canExecuteLocally).toBe(true);
      expect(ready.bundledByDefault).toBe(false);
    });

    it("supports explicit cloud override without silent fallback", () => {
      const policy = createDefaultPolicyForPreset("local-only");

      // Silent fallback override attempt -> rejected, remains runtime-missing
      const silentAttempt = resolveEightModelReadiness({
        modelId: "flux-2-klein-4b",
        runtimeInstalled: false,
        weightsPresent: false,
        weightsVerified: false,
        explicitCloudOverride: {
          policy,
          request: {
            slotId: "image.generate",
            selectionMode: "silent-fallback",
            cloudAuthorized: true,
          },
        },
      });
      expect(silentAttempt.state).toBe("runtime-missing");
      expect(silentAttempt.canExecuteInCloud).toBe(false);
      expect(silentAttempt.cloudDecision?.allowed).toBe(false);
      expect(silentAttempt.cloudDecision?.reasonCode).toBe(
        "LOCAL_ONLY_SILENT_FALLBACK_FORBIDDEN",
      );

      // Authorized explicit cloud override -> explicit-cloud-selected
      const explicitAllowed = resolveEightModelReadiness({
        modelId: "flux-2-klein-4b",
        runtimeInstalled: false,
        weightsPresent: false,
        weightsVerified: false,
        explicitCloudOverride: {
          policy,
          request: {
            slotId: "image.generate",
            selectionMode: "explicit-user",
            requestedCloudModelId: "gpt-image-2.6",
            requestedCloudProvider: "openai",
            actorUserId: "user-42",
            authorizationBinding: {
              userId: "user-42",
              modelId: "gpt-image-2.6",
              provider: "openai",
            },
            cloudAuthorized: true,
            explicitUserCloudConsent: true,
            hasLocalAttachment: false,
            isSensitiveDoc: false,
            monthlyBudgetLimitUsd: 50,
            monthlyBudgetRemainingUsd: 40,
          },
        },
      });
      expect(explicitAllowed.state).toBe("explicit-cloud-selected");
      expect(explicitAllowed.canExecuteInCloud).toBe(true);
      expect(explicitAllowed.canExecuteLocally).toBe(false);
      expect(explicitAllowed.cloudDecision?.modeBadge).toBe(
        "explicit-cloud-overriding-preset-a",
      );

      // Batch resolution defaults unprobed models to runtime-missing (never ready)
      const all = resolveAllEightModelsReadiness({});
      expect(all).toHaveLength(8);
      expect(all.every((r) => r.state === "runtime-missing" && !r.canExecuteLocally)).toBe(true);
    });

    it("fails closed to uninstalled (WEIGHT_INTEGRITY_MISMATCH) on staleCompleteMarker or weightSizeMatchesExpected === false", () => {
      const staleMarker = resolveEightModelReadiness({
        modelId: "qwen3-tts:0.6b",
        runtimeInstalled: true,
        runtimeRunning: true,
        weightsPresent: true,
        weightsVerified: true,
        staleCompleteMarker: true,
        weightSizeMatchesExpected: true,
      });
      expect(staleMarker.state).toBe("uninstalled");
      expect(staleMarker.canExecuteLocally).toBe(false);
      expect(staleMarker.reasonCode).toBe("WEIGHT_INTEGRITY_MISMATCH");

      const sizeMismatch = resolveEightModelReadiness({
        modelId: "flux-2-klein-4b",
        runtimeInstalled: true,
        runtimeRunning: true,
        weightsPresent: true,
        weightsVerified: true,
        staleCompleteMarker: false,
        weightSizeMatchesExpected: false,
      });
      expect(sizeMismatch.state).toBe("uninstalled");
      expect(sizeMismatch.canExecuteLocally).toBe(false);
      expect(sizeMismatch.reasonCode).toBe("WEIGHT_INTEGRITY_MISMATCH");

      const bothBad = resolveEightModelReadiness({
        modelId: "qwen3.5:4b",
        runtimeInstalled: true,
        runtimeRunning: true,
        weightsPresent: true,
        weightsVerified: true,
        staleCompleteMarker: true,
        weightSizeMatchesExpected: false,
      });
      expect(bothBad.state).toBe("uninstalled");
      expect(bothBad.canExecuteLocally).toBe(false);
      expect(bothBad.reasonCode).toBe("WEIGHT_INTEGRITY_MISMATCH");

      const exactValid = resolveEightModelReadiness({
        modelId: "qwen3-tts:0.6b",
        runtimeInstalled: true,
        runtimeRunning: true,
        weightsPresent: true,
        weightsVerified: true,
        staleCompleteMarker: false,
        weightSizeMatchesExpected: true,
      });
      expect(exactValid.state).toBe("ready");
      expect(exactValid.canExecuteLocally).toBe(true);
    });
  });
});
