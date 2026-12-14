/**
 * WorkspaceX Local AI Runtime 2.0 — Unified TypeScript Runtime Executor SDK.
 *
 * Provides a single execution interface usable identically by Desktop clients
 * (calling the local Rust workspacex-core gateway `/v1/runtime/execute`) and
 * Browser clients (calling local gateway when reachable or authorized remote
 * endpoints), while strictly enforcing zero-egress `local-only` guarantees.
 */

export type ExecutionMode = "local-only" | "hybrid-ai" | "private-ai" | "cloud-only";
export type ExecutionTarget = "local" | "cloud" | "private";
export type ModelPolicyPreset = "local-only" | "hybrid-cn" | "hybrid-flagship" | "custom";
export type ModelCapabilitySlotId =
  | "chat.fast"
  | "chat.reasoning"
  | "audio.asr"
  | "embedding"
  | "vision.ocr"
  | "image.generate";
export type ModelCostTier = "free" | "standard" | "flagship";

export interface ModelSlotConfig {
  readonly slotId: ModelCapabilitySlotId;
  readonly target: ExecutionTarget;
  readonly modelId: string;
  readonly costTier: ModelCostTier;
  readonly costBadge?: string;
  readonly fallbackToLocal: boolean;
  readonly fallbackToCloud: boolean;
  readonly ttsModel?: string;
}

export interface ModelRoutingPolicy {
  readonly version: 1;
  readonly preset: ModelPolicyPreset;
  readonly slots: Readonly<Record<ModelCapabilitySlotId, ModelSlotConfig>>;
  readonly byok: {
    readonly enabled: boolean;
    readonly provider: string;
    readonly endpoint?: string | null;
    readonly model?: string | null;
    readonly apiKeyConfigured: boolean;
    readonly apiKeyMasked: string | null;
  };
  readonly budget: {
    readonly limitTokens: number | null;
    readonly usedTokens: number;
    readonly resetMonth: string;
    readonly autoDowngradeToLocal: boolean;
  };
  readonly privacyLock: {
    readonly lockLocalAttachments: boolean;
    readonly blockCloudForSensitiveDocs: boolean;
  };
  readonly fallbackRules: {
    readonly onLocalUnavailable: "fail" | "fallback-cloud";
    readonly onCloudUnavailable: "fail" | "fallback-local";
    readonly requireCloudAuthorization: boolean;
  };
  readonly updatedAt: string;
}

export interface UnifiedCapabilityInvokeRequest {
  readonly capability: string;
  readonly executionMode?: ExecutionMode;
  readonly cloudAuthorized?: boolean;
  readonly preferredModelId?: string;
  readonly cloudEndpoint?: string;
  readonly cloudModel?: string;
  readonly slotId?: ModelCapabilitySlotId;
  readonly hasLocalAttachment?: boolean;
  readonly sensitive?: boolean;
  readonly input?: Record<string, unknown>;
  readonly traceId?: string;
}

export interface ExecutionProvenance {
  readonly timestamp: string;
  readonly executionMode: ExecutionMode;
  readonly actualTarget: ExecutionTarget;
  readonly fallbackTriggered: boolean;
  readonly cloudAuthorized: boolean;
  readonly modelId: string;
  readonly modelVersion: string;
  readonly backend: string;
  readonly policyPreset?: ModelPolicyPreset;
  readonly slotId?: ModelCapabilitySlotId;
  readonly costTier?: ModelCostTier;
  readonly budgetDowngraded?: boolean;
  readonly privacyLocked?: boolean;
}

export interface UnifiedCapabilityInvokeResponse {
  readonly ok: boolean;
  readonly capability: string;
  readonly output?: Record<string, unknown>;
  readonly provenance?: ExecutionProvenance;
  readonly memory?: Record<string, unknown>;
  readonly latencyMs: number;
  readonly errorCode?: string;
  readonly errorMessage?: string;
}

export type ExecutionPolicyReason =
  | "LOCAL_ONLY_ZERO_EGRESS"
  | "HYBRID_LOCAL_FIRST_WITH_FALLBACK"
  | "CLOUD_AUTHORIZATION_REQUIRED"
  | "CLOUD_ENDPOINT_UNCONFIGURED"
  | "PRIVATE_AI_DIRECT"
  | "CLOUD_ONLY_DIRECT";

export interface ExecutionPolicyDecision {
  readonly mode: ExecutionMode;
  readonly primaryTarget: ExecutionTarget | null;
  readonly fallbackTarget: ExecutionTarget | null;
  readonly allowLocal: boolean;
  readonly allowCloudEgress: boolean;
  readonly allowed: boolean;
  readonly reason: ExecutionPolicyReason;
}

export function evaluateExecutionPolicy(
  mode: ExecutionMode,
  cloudAuthorized: boolean,
  hasCloudEndpoint: boolean,
): ExecutionPolicyDecision {
  switch (mode) {
    case "local-only":
      return {
        mode,
        primaryTarget: "local",
        fallbackTarget: null,
        allowLocal: true,
        allowCloudEgress: false,
        allowed: true,
        reason: "LOCAL_ONLY_ZERO_EGRESS",
      };
    case "hybrid-ai":
      if (!cloudAuthorized) {
        return {
          mode,
          primaryTarget: "local",
          fallbackTarget: null,
          allowLocal: true,
          allowCloudEgress: false,
          allowed: true,
          reason: "CLOUD_AUTHORIZATION_REQUIRED",
        };
      }
      if (!hasCloudEndpoint) {
        return {
          mode,
          primaryTarget: "local",
          fallbackTarget: null,
          allowLocal: true,
          allowCloudEgress: false,
          allowed: true,
          reason: "CLOUD_ENDPOINT_UNCONFIGURED",
        };
      }
      return {
        mode,
        primaryTarget: "local",
        fallbackTarget: "cloud",
        allowLocal: true,
        allowCloudEgress: true,
        allowed: true,
        reason: "HYBRID_LOCAL_FIRST_WITH_FALLBACK",
      };
    case "private-ai":
      if (!hasCloudEndpoint) {
        return {
          mode,
          primaryTarget: null,
          fallbackTarget: null,
          allowLocal: false,
          allowCloudEgress: false,
          allowed: false,
          reason: "CLOUD_ENDPOINT_UNCONFIGURED",
        };
      }
      return {
        mode,
        primaryTarget: "private",
        fallbackTarget: null,
        allowLocal: false,
        allowCloudEgress: true,
        allowed: true,
        reason: "PRIVATE_AI_DIRECT",
      };
    case "cloud-only":
      if (!cloudAuthorized) {
        return {
          mode,
          primaryTarget: null,
          fallbackTarget: null,
          allowLocal: false,
          allowCloudEgress: false,
          allowed: false,
          reason: "CLOUD_AUTHORIZATION_REQUIRED",
        };
      }
      if (!hasCloudEndpoint) {
        return {
          mode,
          primaryTarget: null,
          fallbackTarget: null,
          allowLocal: false,
          allowCloudEgress: false,
          allowed: false,
          reason: "CLOUD_ENDPOINT_UNCONFIGURED",
        };
      }
      return {
        mode,
        primaryTarget: "cloud",
        fallbackTarget: null,
        allowLocal: false,
        allowCloudEgress: true,
        allowed: true,
        reason: "CLOUD_ONLY_DIRECT",
      };
  }
}

export interface UnifiedRuntimeExecutorOptions {
  readonly clientKind?: "desktop" | "browser";
  readonly localGatewayUrl?: string;
  readonly cloudEndpoint?: string;
  readonly cloudApiKey?: string;
  readonly privateAiEndpoint?: string;
  readonly defaultExecutionMode?: ExecutionMode;
  readonly policy?: ModelRoutingPolicy;
  readonly fetchImpl?: typeof fetch;
}

const DEFAULT_CLOUD_MODEL = "gpt-4o-mini";

const LOCAL_SLOT_FALLBACK_MODELS: Readonly<Record<ModelCapabilitySlotId, string>> = {
  "chat.fast": "qwen3.5:4b",
  "chat.reasoning": "qwen3.5:9b",
  "audio.asr": "sensevoice-small-int8",
  embedding: "qwen3-embedding:0.6b",
  "vision.ocr": "qwen3.5:4b",
  "image.generate": "flux2-klein-4b",
};

function resolveCapabilitySlotId(
  capability: string,
  hint?: ModelCapabilitySlotId,
): ModelCapabilitySlotId {
  if (hint) return hint;
  const norm = capability.trim().toLowerCase();
  if (norm === "chat.reasoning" || norm === "text.structure" || norm === "forecast.predict") {
    return "chat.reasoning";
  }
  if (norm === "audio.asr" || norm === "audio.transcribe" || norm === "audio.synthesize" || norm === "audio.diarize") {
    return "audio.asr";
  }
  if (norm === "embedding" || norm === "embedding.encode" || norm === "search.rerank") {
    return "embedding";
  }
  if (norm === "vision.ocr" || norm === "document.ocr" || norm === "document.parse" || norm === "vision.analyze") {
    return "vision.ocr";
  }
  if (norm === "image.generate" || norm === "image.edit" || norm === "image.enhance") {
    return "image.generate";
  }
  return "chat.fast";
}

function currentUtcMonth(): string {
  const now = new Date();
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
}

function nowSeconds(): string {
  return String(Math.floor(Date.now() / 1000));
}

function trimUrl(url?: string): string | undefined {
  const trimmed = url?.trim().replace(/\/+$/, "");
  return trimmed && trimmed.length > 0 ? trimmed : undefined;
}

export class UnifiedRuntimeExecutor {
  private readonly clientKind: "desktop" | "browser";
  private readonly localGatewayUrl?: string;
  private readonly cloudEndpoint?: string;
  private readonly cloudApiKey?: string;
  private readonly privateAiEndpoint?: string;
  private readonly defaultExecutionMode: ExecutionMode;
  private policy?: ModelRoutingPolicy;
  private readonly fetchImpl: typeof fetch;

  constructor(options: UnifiedRuntimeExecutorOptions = {}) {
    this.localGatewayUrl = trimUrl(options.localGatewayUrl);
    this.cloudEndpoint = trimUrl(options.cloudEndpoint);
    this.cloudApiKey = options.cloudApiKey?.trim() || undefined;
    this.privateAiEndpoint = trimUrl(options.privateAiEndpoint);
    this.clientKind = options.clientKind ?? (this.localGatewayUrl ? "desktop" : "browser");
    this.defaultExecutionMode = options.defaultExecutionMode ?? "local-only";
    this.policy = options.policy;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  setPolicy(policy: ModelRoutingPolicy | undefined): void {
    this.policy = policy;
  }

  getPolicy(): ModelRoutingPolicy | undefined {
    return this.policy;
  }

  async syncPolicyFromGateway(): Promise<ModelRoutingPolicy | null> {
    if (!this.localGatewayUrl) return null;
    try {
      const resp = await this.fetchImpl(`${this.localGatewayUrl}/v1/runtime/policy`, {
        method: "GET",
      });
      if (!resp.ok) return null;
      const body = (await resp.json()) as { ok?: boolean; policy?: ModelRoutingPolicy };
      if (body?.ok && body.policy) {
        this.policy = body.policy;
        return body.policy;
      }
      return null;
    } catch {
      return null;
    }
  }

  async execute(
    request: UnifiedCapabilityInvokeRequest,
  ): Promise<UnifiedCapabilityInvokeResponse> {
    const startedAt = Date.now();
    const slotId = resolveCapabilitySlotId(request.capability, request.slotId);
    const activePolicy = this.policy;
    const input = request.input ?? {};
    const hasLocalAttachment = Boolean(request.hasLocalAttachment);
    const sensitive = Boolean(request.sensitive);

    let executionMode: ExecutionMode = request.executionMode ?? this.defaultExecutionMode;
    let cloudAuthorized = Boolean(request.cloudAuthorized);
    let preferredModelId = request.preferredModelId;
    let cloudModel = request.cloudModel;
    let policyPreset = activePolicy?.preset;
    let costTier: ModelCostTier | undefined;
    let budgetDowngraded = false;
    let privacyLocked = false;
    let remoteEndpointFromPolicy: string | undefined;

    if (activePolicy) {
      const slot = activePolicy.slots[slotId];
      costTier = slot.costTier;
      remoteEndpointFromPolicy = trimUrl(activePolicy.byok.endpoint ?? undefined);
      const effectiveUsed =
        activePolicy.budget.resetMonth === currentUtcMonth() ? activePolicy.budget.usedTokens : 0;
      const budgetExhausted =
        activePolicy.budget.limitTokens !== null &&
        effectiveUsed >= activePolicy.budget.limitTokens;
      const privacyTriggered =
        (hasLocalAttachment && activePolicy.privacyLock.lockLocalAttachments) ||
        (sensitive && activePolicy.privacyLock.blockCloudForSensitiveDocs);

      if (activePolicy.preset === "local-only") {
        executionMode = "local-only";
        cloudAuthorized = false;
        costTier = "free";
        privacyLocked = privacyTriggered;
        preferredModelId = preferredModelId ?? slot.modelId;
      } else if (!request.executionMode) {
        if ((slot.target === "cloud" || slot.target === "private") && privacyTriggered) {
          executionMode = "local-only";
          cloudAuthorized = false;
          costTier = "free";
          privacyLocked = true;
          preferredModelId = LOCAL_SLOT_FALLBACK_MODELS[slotId];
        } else if ((slot.target === "cloud" || slot.target === "private") && budgetExhausted) {
          if (activePolicy.budget.autoDowngradeToLocal) {
            executionMode = "local-only";
            cloudAuthorized = false;
            costTier = "free";
            budgetDowngraded = true;
            preferredModelId = LOCAL_SLOT_FALLBACK_MODELS[slotId];
          } else {
            return {
              ok: false,
              capability: request.capability,
              provenance: {
                timestamp: nowSeconds(),
                executionMode: slot.target === "private" ? "private-ai" : "cloud-only",
                actualTarget: slot.target,
                fallbackTriggered: false,
                cloudAuthorized,
                modelId: slot.modelId,
                modelVersion: slot.target,
                backend: "policy-guardrail",
                policyPreset,
                slotId,
                costTier,
                budgetDowngraded: false,
                privacyLocked: false,
              },
              latencyMs: Date.now() - startedAt,
              errorCode: "MONTHLY_BUDGET_EXCEEDED",
              errorMessage: "Monthly token budget exceeded and auto-downgrade is disabled",
            };
          }
        } else if (slot.target === "local") {
          executionMode = activePolicy.fallbackRules.onLocalUnavailable === "fallback-cloud" && slot.fallbackToCloud
            ? "hybrid-ai"
            : "local-only";
          preferredModelId = preferredModelId ?? slot.modelId;
        } else {
          executionMode = slot.target === "private" ? "private-ai" : "cloud-only";
          cloudAuthorized = cloudAuthorized || activePolicy.byok.enabled || !activePolicy.fallbackRules.requireCloudAuthorization;
          cloudModel = cloudModel ?? ((activePolicy.byok.enabled && activePolicy.byok.model) || slot.modelId);
        }
      } else if (executionMode !== "local-only" && privacyTriggered) {
        executionMode = "local-only";
        cloudAuthorized = false;
        costTier = "free";
        privacyLocked = true;
        preferredModelId = LOCAL_SLOT_FALLBACK_MODELS[slotId];
      } else if (executionMode !== "local-only" && budgetExhausted && activePolicy.budget.autoDowngradeToLocal) {
        executionMode = "local-only";
        cloudAuthorized = false;
        costTier = "free";
        budgetDowngraded = true;
        preferredModelId = LOCAL_SLOT_FALLBACK_MODELS[slotId];
      }
    }

    const remoteEndpoint =
      executionMode === "local-only"
        ? undefined
        : executionMode === "private-ai"
          ? trimUrl(request.cloudEndpoint) ?? this.privateAiEndpoint ?? remoteEndpointFromPolicy
          : trimUrl(request.cloudEndpoint) ?? remoteEndpointFromPolicy ?? this.cloudEndpoint;

    const policy = evaluateExecutionPolicy(
      executionMode,
      cloudAuthorized,
      Boolean(remoteEndpoint),
    );

    const policyMeta = policyPreset || costTier || budgetDowngraded || privacyLocked
      ? {
          ...(policyPreset ? { policyPreset } : {}),
          slotId,
          ...(costTier ? { costTier } : {}),
          ...(budgetDowngraded ? { budgetDowngraded } : {}),
          ...(privacyLocked ? { privacyLocked } : {}),
        }
      : {};

    // Desktop mode delegates execution to the local Rust workspacex-core gateway.
    if (this.clientKind === "desktop" && this.localGatewayUrl) {
      if (!policy.allowed) {
        return {
          ok: false,
          capability: request.capability,
          provenance: {
            timestamp: nowSeconds(),
            executionMode,
            actualTarget: executionMode === "private-ai" ? "private" : "cloud",
            fallbackTriggered: false,
            cloudAuthorized,
            modelId: "none",
            modelVersion: "none",
            backend: executionMode === "private-ai" ? "private-ai" : "cloud-openai-compat",
          },
          latencyMs: Date.now() - startedAt,
          errorCode: policy.reason,
          errorMessage: `Execution blocked by policy: ${policy.reason}`,
        };
      }

      const gatewayPayload: Record<string, unknown> = {
        capability: request.capability,
        executionMode,
        cloudAuthorized,
        preferredModelId,
        cloudModel,
        slotId,
        hasLocalAttachment,
        sensitive,
        traceId: request.traceId,
        input,
      };
      if (policy.allowCloudEgress && remoteEndpoint) {
        gatewayPayload.cloudEndpoint = remoteEndpoint;
      }

      try {
        const resp = await this.fetchImpl(`${this.localGatewayUrl}/v1/runtime/execute`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(gatewayPayload),
        });
        const parsed = (await resp.json()) as UnifiedCapabilityInvokeResponse;
        if (Object.keys(policyMeta).length > 0 && parsed.provenance) {
          return {
            ...parsed,
            provenance: {
              ...policyMeta,
              ...parsed.provenance,
            },
          };
        }
        return parsed;
      } catch (err) {
        return {
          ok: false,
          capability: request.capability,
          provenance: {
            timestamp: nowSeconds(),
            executionMode,
            actualTarget: "local",
            fallbackTriggered: false,
            cloudAuthorized,
            modelId: "none",
            modelVersion: "none",
            backend: "local-gateway",
            ...policyMeta,
          },
          latencyMs: Date.now() - startedAt,
          errorCode: "LOCAL_RUNTIME_UNAVAILABLE",
          errorMessage: `Local gateway unreachable: ${err instanceof Error ? err.message : String(err)}`,
        };
      }
    }

    // Browser mode (or desktop without a local gateway URL).
    if (executionMode === "local-only") {
      if (this.localGatewayUrl) {
        const localAttempt = await this.tryLocalGateway(
          {
            ...request,
            executionMode: "local-only",
            cloudAuthorized,
            preferredModelId,
            slotId,
            hasLocalAttachment,
            sensitive,
            input,
          },
          startedAt,
        );
        if (localAttempt) {
          if (Object.keys(policyMeta).length > 0 && localAttempt.provenance) {
            return {
              ...localAttempt,
              provenance: {
                ...policyMeta,
                ...localAttempt.provenance,
              },
            };
          }
          return localAttempt;
        }
      }
      return {
        ok: false,
        capability: request.capability,
        provenance: {
          timestamp: nowSeconds(),
          executionMode: "local-only",
          actualTarget: "local",
          fallbackTriggered: false,
          cloudAuthorized,
          modelId: "none",
          modelVersion: "none",
          backend: "local-gateway",
          ...policyMeta,
        },
        latencyMs: Date.now() - startedAt,
        errorCode: privacyLocked
          ? "PRIVACY_LOCK_CLOUD_BLOCKED"
          : cloudAuthorized
            ? "LOCAL_ONLY_CLOUD_BLOCKED"
            : "LOCAL_RUNTIME_UNAVAILABLE",
        errorMessage: privacyLocked
          ? "Local attachment privacy lock blocked cloud fallback and local runtime is unavailable"
          : "Local runtime is unavailable and local-only mode strictly forbids cloud egress",
      };
    }

    if (executionMode === "hybrid-ai") {
      if (this.localGatewayUrl) {
        const localAttempt = await this.tryLocalGateway(
          {
            ...request,
            executionMode: "local-only",
            cloudAuthorized: false,
            preferredModelId,
            slotId,
            hasLocalAttachment,
            sensitive,
            input,
          },
          startedAt,
        );
        if (localAttempt?.ok) {
          return {
            ...localAttempt,
            provenance: localAttempt.provenance
              ? {
                  ...policyMeta,
                  ...localAttempt.provenance,
                  executionMode: "hybrid-ai",
                  cloudAuthorized,
                }
              : undefined,
          };
        }
      }

      if (!policy.allowCloudEgress || !remoteEndpoint) {
        return {
          ok: false,
          capability: request.capability,
          provenance: {
            timestamp: nowSeconds(),
            executionMode: "hybrid-ai",
            actualTarget: "local",
            fallbackTriggered: false,
            cloudAuthorized,
            modelId: "none",
            modelVersion: "none",
            backend: "local-gateway",
            ...policyMeta,
          },
          latencyMs: Date.now() - startedAt,
          errorCode: policy.reason,
          errorMessage: `Local runtime unavailable and hybrid fallback denied: ${policy.reason}`,
        };
      }

      const remoteRes = await this.invokeRemoteOpenAiCompat({
        endpoint: remoteEndpoint,
        request: {
          ...request,
          executionMode,
          cloudAuthorized,
          preferredModelId,
          cloudModel,
          input,
        },
        actualTarget: "cloud",
        backend: "cloud-openai-compat",
        fallbackTriggered: true,
        startedAt,
      });
      if (Object.keys(policyMeta).length > 0 && remoteRes.provenance) {
        return {
          ...remoteRes,
          provenance: {
            ...policyMeta,
            ...remoteRes.provenance,
          },
        };
      }
      return remoteRes;
    }

    // private-ai or cloud-only
    if (!policy.allowed || !remoteEndpoint) {
      return {
        ok: false,
        capability: request.capability,
        provenance: {
          timestamp: nowSeconds(),
          executionMode,
          actualTarget: executionMode === "private-ai" ? "private" : "cloud",
          fallbackTriggered: false,
          cloudAuthorized,
          modelId: "none",
          modelVersion: "none",
          backend: executionMode === "private-ai" ? "private-ai" : "cloud-openai-compat",
          ...policyMeta,
        },
        latencyMs: Date.now() - startedAt,
        errorCode: policy.reason,
        errorMessage: `Execution blocked by policy: ${policy.reason}`,
      };
    }

    const target: ExecutionTarget = executionMode === "private-ai" ? "private" : "cloud";
    const backend = executionMode === "private-ai" ? "private-ai" : "cloud-openai-compat";
    const directRes = await this.invokeRemoteOpenAiCompat({
      endpoint: remoteEndpoint,
      request: {
        ...request,
        executionMode,
        cloudAuthorized,
        preferredModelId,
        cloudModel,
        input,
      },
      actualTarget: target,
      backend,
      fallbackTriggered: false,
      startedAt,
    });
    if (Object.keys(policyMeta).length > 0 && directRes.provenance) {
      return {
        ...directRes,
        provenance: {
          ...policyMeta,
          ...directRes.provenance,
        },
      };
    }
    return directRes;
  }

  private async tryLocalGateway(
    request: UnifiedCapabilityInvokeRequest,
    startedAt: number,
  ): Promise<UnifiedCapabilityInvokeResponse | null> {
    if (!this.localGatewayUrl) return null;
    try {
      const resp = await this.fetchImpl(`${this.localGatewayUrl}/v1/runtime/execute`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(request),
      });
      if (!resp.ok) {
        return {
          ok: false,
          capability: request.capability,
          latencyMs: Date.now() - startedAt,
          errorCode: "LOCAL_BACKEND_ERROR",
          errorMessage: `Local gateway returned HTTP ${resp.status}`,
        };
      }
      return (await resp.json()) as UnifiedCapabilityInvokeResponse;
    } catch {
      return null;
    }
  }

  private async invokeRemoteOpenAiCompat(params: {
    readonly endpoint: string;
    readonly request: UnifiedCapabilityInvokeRequest & {
      readonly executionMode: ExecutionMode;
      readonly cloudAuthorized: boolean;
      readonly input: Record<string, unknown>;
    };
    readonly actualTarget: ExecutionTarget;
    readonly backend: string;
    readonly fallbackTriggered: boolean;
    readonly startedAt: number;
  }): Promise<UnifiedCapabilityInvokeResponse> {
    const { endpoint, request, actualTarget, backend, fallbackTriggered, startedAt } = params;
    const model =
      request.cloudModel?.trim() || request.preferredModelId?.trim() || DEFAULT_CLOUD_MODEL;

    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (this.cloudApiKey) {
      headers.Authorization = `Bearer ${this.cloudApiKey}`;
    }
    if (request.traceId) {
      headers["x-trace-id"] = request.traceId;
    }

    const isEmbedding = request.capability === "embedding.encode";
    const url = isEmbedding
      ? `${endpoint}/v1/embeddings`
      : `${endpoint}/v1/chat/completions`;
    const body = isEmbedding
      ? {
          model,
          input:
            typeof request.input.text === "string"
              ? request.input.text
              : typeof request.input.input === "string"
                ? request.input.input
                : "",
        }
      : {
          model,
          messages: Array.isArray(request.input.messages)
            ? request.input.messages
            : [
                {
                  role: "user",
                  content: typeof request.input.prompt === "string" ? request.input.prompt : "",
                },
              ],
          stream: false,
        };

    try {
      const resp = await this.fetchImpl(url, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
      });
      if (!resp.ok) {
        return {
          ok: false,
          capability: request.capability,
          provenance: {
            timestamp: nowSeconds(),
            executionMode: request.executionMode,
            actualTarget,
            fallbackTriggered,
            cloudAuthorized: request.cloudAuthorized,
            modelId: model,
            modelVersion: actualTarget,
            backend,
          },
          latencyMs: Date.now() - startedAt,
          errorCode: "CLOUD_BACKEND_ERROR",
          errorMessage: `Remote endpoint returned HTTP ${resp.status}`,
        };
      }
      const parsed = (await resp.json()) as Record<string, unknown>;
      if (isEmbedding) {
        const dataArr = Array.isArray(parsed.data) ? parsed.data : [];
        const first = dataArr[0] as Record<string, unknown> | undefined;
        const embedding = first?.embedding ?? parsed.embedding ?? [];
        return {
          ok: true,
          capability: request.capability,
          output: { embedding },
          provenance: {
            timestamp: nowSeconds(),
            executionMode: request.executionMode,
            actualTarget,
            fallbackTriggered,
            cloudAuthorized: request.cloudAuthorized,
            modelId: model,
            modelVersion: actualTarget,
            backend,
          },
          latencyMs: Date.now() - startedAt,
        };
      }

      const choices = Array.isArray(parsed.choices) ? parsed.choices : [];
      const firstChoice = choices[0] as Record<string, unknown> | undefined;
      const message = firstChoice?.message as Record<string, unknown> | undefined;
      const text =
        (typeof message?.content === "string" && message.content) ||
        (typeof parsed.text === "string" && parsed.text) ||
        (typeof parsed.response === "string" && parsed.response) ||
        "";
      const resolvedModel =
        typeof parsed.model === "string" && parsed.model.length > 0 ? parsed.model : model;

      return {
        ok: true,
        capability: request.capability,
        output: { text },
        provenance: {
          timestamp: nowSeconds(),
          executionMode: request.executionMode,
          actualTarget,
          fallbackTriggered,
          cloudAuthorized: request.cloudAuthorized,
          modelId: resolvedModel,
          modelVersion: actualTarget,
          backend,
        },
        latencyMs: Date.now() - startedAt,
      };
    } catch (err) {
      return {
        ok: false,
        capability: request.capability,
        provenance: {
          timestamp: nowSeconds(),
          executionMode: request.executionMode,
          actualTarget,
          fallbackTriggered,
          cloudAuthorized: request.cloudAuthorized,
          modelId: model,
          modelVersion: actualTarget,
          backend,
        },
        latencyMs: Date.now() - startedAt,
        errorCode: "CLOUD_RUNTIME_UNAVAILABLE",
        errorMessage: `Remote endpoint unreachable: ${err instanceof Error ? err.message : String(err)}`,
      };
    }
  }
}
