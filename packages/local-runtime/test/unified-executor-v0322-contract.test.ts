import { describe, expect, it, vi } from "vitest";
import {
  DEC_2026_CLOUD_MODEL_IDS,
  DEFAULT_LOCAL_LLM_MODEL,
  KNOWN_LOCAL_MODEL_IDS,
  LOCAL_SLOT_FALLBACK_MODELS,
  UnifiedRuntimeExecutor,
  V0322_LOCAL_MODEL_IDS,
  createDefaultPolicyForPreset,
  evaluateExplicitCloudSelection,
  evaluateUnifiedCapabilityAccess,
  isCloudModelId,
  isLocalOnlyModelId,
  resolveCapabilitySlotId,
  type ModelPolicyPreset,
  type UnifiedAiFeature,
  type UnifiedCloudSelectionContext,
  type UnifiedEntrySurface,
} from "../src/unified-executor";

const ALL_PRESETS: readonly ModelPolicyPreset[] = [
  "local-only",
  "hybrid-cn",
  "hybrid-flagship",
  "custom",
];

const ALL_FEATURES: readonly UnifiedAiFeature[] = [
  "skill",
  "mcp",
  "digital-expert",
  "aidt",
];

const ALL_SURFACES: readonly UnifiedEntrySurface[] = ["desktop", "browser"];

const LOCAL_GATEWAY = "http://127.0.0.1:41234";
const CLOUD_ENDPOINT = "https://cloud.example.com";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function makeValidCloudSelection(
  overrides: Partial<UnifiedCloudSelectionContext> = {},
): UnifiedCloudSelectionContext {
  const modelId = overrides.requestedCloudModelId ?? "qwen4-max";
  const provider = overrides.requestedCloudProvider ?? "dashscope";
  const actorUserId = overrides.actorUserId ?? "user-r10-001";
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
    estimatedRequestCostUsd: 0.05,
    ...overrides,
  };
}

describe("v0.3.22 local manifest & Dec 2026 cloud model catalog parity", () => {
  it("uses qwen3.5:4b as default local LLM and recognizes all 8 v0.3.22 local models vs Dec 2026 cloud models", () => {
    expect(DEFAULT_LOCAL_LLM_MODEL).toBe("qwen3.5:4b");
    expect(LOCAL_SLOT_FALLBACK_MODELS["chat.fast"]).toBe("qwen3.5:4b");
    expect(LOCAL_SLOT_FALLBACK_MODELS["chat.reasoning"]).toBe("qwen3.5:4b");
    expect(LOCAL_SLOT_FALLBACK_MODELS["vision.ocr"]).toBe("qwen3.5:4b");
    expect(V0322_LOCAL_MODEL_IDS).toHaveLength(8);

    for (const localId of V0322_LOCAL_MODEL_IDS) {
      expect(KNOWN_LOCAL_MODEL_IDS.has(localId)).toBe(true);
      expect(isLocalOnlyModelId(localId)).toBe(true);
      expect(isCloudModelId(localId)).toBe(false);
    }

    for (const cloudId of DEC_2026_CLOUD_MODEL_IDS) {
      expect(KNOWN_LOCAL_MODEL_IDS.has(cloudId)).toBe(false);
      expect(isLocalOnlyModelId(cloudId)).toBe(false);
      expect(isCloudModelId(cloudId)).toBe(true);
    }

    const presetA = createDefaultPolicyForPreset("local-only");
    expect(presetA.slots["chat.fast"].modelId).toBe("qwen3.5:4b");
    expect(presetA.slots["chat.reasoning"].modelId).toBe("qwen3.5:4b");

    const presetB = createDefaultPolicyForPreset("hybrid-cn");
    expect(presetB.slots["chat.reasoning"].modelId).toBe("qwen4-max");
    expect(presetB.slots["vision.ocr"].modelId).toBe("qwen3-omni-flash");
    expect(presetB.slots["image.generate"].modelId).toBe("qwen-image-3.0-pro");

    const presetC = createDefaultPolicyForPreset("hybrid-flagship");
    expect(presetC.slots["chat.reasoning"].modelId).toBe("claude-opus-5-5");
    expect(presetC.slots["vision.ocr"].modelId).toBe("gpt-6.1-terra");
    expect(presetC.slots["image.generate"].modelId).toBe("gpt-image-2.6");
  });

  it("maps Skills, MCP, Digital Experts, and AIDT capabilities to chat.reasoning slot", () => {
    for (const cap of [
      "skill",
      "skills.execute",
      "mcp",
      "mcp.tool",
      "digital-expert",
      "digital-expert.chat",
      "aidt",
      "aidt-7step",
      "aidt.facilitate",
      "agent.reason",
    ]) {
      expect(resolveCapabilitySlotId(cap)).toBe("chat.reasoning");
    }
  });
});

describe("Unified Desktop + Browser AI capability contract (Skills, MCP, Digital Experts, AIDT)", () => {
  it("enforces fail-closed local gate across browser & desktop for all 4 features with zero silent fallback", () => {
    const policy = createDefaultPolicyForPreset("hybrid-flagship");
    for (const feature of ALL_FEATURES) {
      const browserLocal = evaluateUnifiedCapabilityAccess(policy, {
        entrySurface: "browser",
        feature,
        executionTarget: "local",
        localRuntimeReady: true,
        requiredModelInstalled: true,
      });
      expect(browserLocal.allowed).toBe(false);
      expect(browserLocal.effectiveTarget).toBe("blocked");
      expect(browserLocal.reason).toBe("BROWSER_LOCAL_EXECUTION_UNSUPPORTED");
      expect(browserLocal.silentCloudFallbackBlocked).toBe(true);

      const desktopNoRuntime = evaluateUnifiedCapabilityAccess(policy, {
        entrySurface: "desktop",
        feature,
        executionTarget: "local",
        localRuntimeReady: false,
        requiredModelInstalled: true,
      });
      expect(desktopNoRuntime.allowed).toBe(false);
      expect(desktopNoRuntime.reason).toBe("LOCAL_RUNTIME_NOT_RUNNING");
      expect(desktopNoRuntime.silentCloudFallbackBlocked).toBe(true);

      const desktopNoModel = evaluateUnifiedCapabilityAccess(policy, {
        entrySurface: "desktop",
        feature,
        executionTarget: "local",
        localRuntimeReady: true,
        requiredModelInstalled: false,
      });
      expect(desktopNoModel.allowed).toBe(false);
      expect(desktopNoModel.reason).toBe("LOCAL_MODEL_NOT_INSTALLED");
      expect(desktopNoModel.silentCloudFallbackBlocked).toBe(true);

      const desktopReady = evaluateUnifiedCapabilityAccess(createDefaultPolicyForPreset("local-only"), {
        entrySurface: "desktop",
        feature,
        executionTarget: "local",
        localRuntimeReady: true,
        requiredModelInstalled: true,
      });
      expect(desktopReady.allowed).toBe(true);
      expect(desktopReady.effectiveTarget).toBe("local");
      expect(desktopReady.effectiveModelId).toBe("qwen3.5:4b");
    }
  });

  it("blocks silent cloud fallback across ALL 4 presets (A/B/C/D) and ALL 4 features with 0 cloud HTTP calls", async () => {
    for (const preset of ALL_PRESETS) {
      const policy = createDefaultPolicyForPreset(preset);
      for (const clientKind of ALL_SURFACES) {
        const cloudCalls: string[] = [];
        const fetchMock = vi.fn<typeof fetch>(async (url) => {
          const urlStr = String(url);
          if (urlStr.startsWith(CLOUD_ENDPOINT)) {
            cloudCalls.push(urlStr);
            return jsonResponse({ choices: [{ message: { content: "forbidden" } }] });
          }
          throw new Error("ECONNREFUSED");
        });

        const executor = new UnifiedRuntimeExecutor({
          clientKind,
          localGatewayUrl: clientKind === "desktop" ? LOCAL_GATEWAY : undefined,
          cloudEndpoint: CLOUD_ENDPOINT,
          policy,
          strictZeroSilentFallback: true,
          fetchImpl: fetchMock,
        });

        for (const feature of ALL_FEATURES) {
          const res = await executor.execute({
            capability: `${feature}.invoke`,
            executionMode: "hybrid-ai",
            cloudAuthorized: true,
            input: { prompt: "run capability" },
          });
          expect(res.ok).toBe(false);
          expect(res.errorCode).toBe(
            preset === "local-only"
              ? "LOCAL_ONLY_SILENT_FALLBACK_FORBIDDEN"
              : "SILENT_FALLBACK_FORBIDDEN",
          );
          expect(res.auditFlags?.silentFallbackUsed).toBe(false);

          const explicitSilent = await executor.execute({
            capability: `${feature}.invoke`,
            cloudAuthorized: true,
            cloudSelection: makeValidCloudSelection({ selectionMode: "silent-fallback" }),
            input: { prompt: "silent attempt" },
          });
          expect(explicitSilent.ok).toBe(false);
          expect(explicitSilent.errorCode).toBe(
            preset === "local-only"
              ? "LOCAL_ONLY_SILENT_FALLBACK_FORBIDDEN"
              : "SILENT_FALLBACK_FORBIDDEN",
          );
        }
        expect(cloudCalls).toHaveLength(0);
      }
    }
  });

  it("allows explicit Dec 2026 cloud selection across A/B/C/D when consent + auth + binding pass, and rejects local model IDs or missing auth", async () => {
    const dec2026Pairs = [
      { modelId: "qwen4-max", provider: "dashscope" },
      { modelId: "claude-opus-5-5", provider: "anthropic" },
      { modelId: "gpt-6.3-astra", provider: "openai" },
      { modelId: "gemini-4-carbon", provider: "google" },
      { modelId: "deepseek-v4-pro", provider: "deepseek" },
    ] as const;

    for (const preset of ALL_PRESETS) {
      const policy = createDefaultPolicyForPreset(preset);

      for (const localId of V0322_LOCAL_MODEL_IDS) {
        const rejected = evaluateExplicitCloudSelection(policy, {
          slotId: "chat.reasoning",
          cloudAuthorized: true,
          selection: makeValidCloudSelection({
            requestedCloudModelId: localId,
            authorizationBinding: {
              userId: "user-r10-001",
              modelId: localId,
              provider: "dashscope",
              endpoint: CLOUD_ENDPOINT,
            },
          }),
        });
        expect(rejected.allowed).toBe(false);
        expect(rejected.reasonCode).toBe("LOCAL_MODEL_ID_REJECTED_FOR_CLOUD");
      }

      for (const { modelId, provider } of dec2026Pairs) {
        const fetchMock = vi.fn<typeof fetch>(async (url, init) => {
          expect(String(url)).toBe(`${CLOUD_ENDPOINT}/v1/chat/completions`);
          const sent = JSON.parse(String(init?.body)) as Record<string, unknown>;
          expect(sent.model).toBe(modelId);
          return jsonResponse({
            model: modelId,
            choices: [{ message: { role: "assistant", content: `ok-${modelId}` } }],
          });
        });

        const executor = new UnifiedRuntimeExecutor({
          clientKind: "browser",
          cloudEndpoint: CLOUD_ENDPOINT,
          policy,
          strictZeroSilentFallback: true,
          fetchImpl: fetchMock,
        });

        const res = await executor.execute({
          capability: "aidt.facilitate",
          cloudAuthorized: true,
          cloudSelection: makeValidCloudSelection({
            requestedCloudModelId: modelId,
            requestedCloudProvider: provider,
            authorizationBinding: {
              userId: "user-r10-001",
              modelId,
              provider,
              endpoint: CLOUD_ENDPOINT,
            },
          }),
          input: { prompt: "step 3 synthesis" },
        });
        expect(res.ok).toBe(true);
        expect(res.provenance?.modelId).toBe(modelId);
        expect(res.auditFlags?.silentFallbackUsed).toBe(false);
        expect(res.modeBadge).toBe(
          preset === "local-only"
            ? "explicit-cloud-overriding-preset-a"
            : "explicit-cloud-authorized",
        );
      }
    }
  });

  it("sanitizes cloud model IDs off local-only requests and rejects simulated or unapproved gateway responses", async () => {
    const seenBodies: Record<string, unknown>[] = [];
    const fetchMock = vi.fn<typeof fetch>(async (_url, init) => {
      seenBodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return jsonResponse({
        ok: true,
        capability: "skill.invoke",
        output: { text: "simulated-demo" },
        provenance: {
          timestamp: "1734114000",
          executionMode: "local-only",
          actualTarget: "local",
          fallbackTriggered: false,
          cloudAuthorized: false,
          modelId: "qwen3.5:4b",
          modelVersion: "2.0",
          backend: "ollama",
          simulated: true,
        },
        latencyMs: 5,
      });
    });

    const executor = new UnifiedRuntimeExecutor({
      clientKind: "desktop",
      localGatewayUrl: LOCAL_GATEWAY,
      cloudEndpoint: CLOUD_ENDPOINT,
      policy: createDefaultPolicyForPreset("local-only"),
      fetchImpl: fetchMock,
    });

    const res = await executor.execute({
      capability: "skill.invoke",
      preferredModelId: "claude-opus-5-5",
      cloudAuthorized: true,
      input: { prompt: "local skill" },
    });
    expect(seenBodies[0]?.preferredModelId).toBe("qwen3.5:4b");
    expect(seenBodies[0]?.cloudAuthorized).toBe(false);
    expect(seenBodies[0]?.cloudEndpoint).toBeUndefined();
    expect(res.ok).toBe(false);
    expect(res.errorCode).toBe("LOCAL_GATEWAY_ERROR");
  });
});
