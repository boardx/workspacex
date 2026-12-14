/**
 * WorkspaceX Local AI Runtime 2.0 — Browser & Desktop WebView Unified Runtime Executor.
 *
 * Consumes the shared `@repo/contracts/runtime-execution` Zod schemas and
 * deterministic `evaluateExecutionPolicy` so Browser and Desktop clients obey
 * identical zero-egress `local-only`, local-first `hybrid-ai`, `private-ai`,
 * and `cloud-only` semantics.
 */
import {
  UnifiedCapabilityInvokeRequestSchema,
  UnifiedCapabilityInvokeResponseSchema,
  evaluateExecutionPolicy,
  resolvePolicyCapabilitySlot,
  resolveSlotPolicy,
  type ExecutionMode,
  type ExecutionTarget,
  type ModelCapabilitySlotId,
  type ModelCostTier,
  type ModelPolicyPreset,
  type ModelRoutingPolicy,
  type UnifiedCapabilityInvokeRequestInput,
  type UnifiedCapabilityInvokeResponse,
} from "@repo/contracts/runtime-execution";

export interface WebRuntimeExecutorOptions {
  readonly localGatewayUrl?: string;
  readonly cloudEndpoint?: string;
  readonly cloudApiKey?: string;
  readonly privateAiEndpoint?: string;
  readonly defaultExecutionMode?: ExecutionMode;
  readonly policy?: ModelRoutingPolicy;
  readonly fetchImpl?: typeof fetch;
}

const DEFAULT_CLOUD_MODEL = "gpt-4o-mini";

function nowSeconds(): string {
  return String(Math.floor(Date.now() / 1000));
}

function normalizeUrl(url?: string): string | undefined {
  const trimmed = url?.trim().replace(/\/+$/, "");
  return trimmed && trimmed.length > 0 ? trimmed : undefined;
}

export class WebRuntimeExecutor {
  private readonly localGatewayUrl?: string;
  private readonly cloudEndpoint?: string;
  private readonly cloudApiKey?: string;
  private readonly privateAiEndpoint?: string;
  private readonly defaultExecutionMode: ExecutionMode;
  private policy?: ModelRoutingPolicy;
  private readonly fetchImpl: typeof fetch;

  constructor(options: WebRuntimeExecutorOptions = {}) {
    this.localGatewayUrl = normalizeUrl(options.localGatewayUrl);
    this.cloudEndpoint = normalizeUrl(options.cloudEndpoint);
    this.cloudApiKey = options.cloudApiKey?.trim() || undefined;
    this.privateAiEndpoint = normalizeUrl(options.privateAiEndpoint);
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
    rawRequest: UnifiedCapabilityInvokeRequestInput,
  ): Promise<UnifiedCapabilityInvokeResponse> {
    const startedAt = Date.now();
    const request = UnifiedCapabilityInvokeRequestSchema.parse({
      ...rawRequest,
      executionMode: rawRequest.executionMode ?? this.defaultExecutionMode,
    });

    const slotId: ModelCapabilitySlotId = resolvePolicyCapabilitySlot(
      request.capability,
      request.slotId,
    );
    let effectiveMode: ExecutionMode = request.executionMode;
    let effectiveCloudAuthorized = request.cloudAuthorized;
    let effectiveCloudModel = request.cloudModel ?? request.preferredModelId;
    let effectivePreferredModel = request.preferredModelId;
    let policyPreset: ModelPolicyPreset | undefined;
    let costTier: ModelCostTier | undefined;
    let budgetDowngraded = false;
    let privacyLocked = false;
    let policyEndpoint: string | undefined;

    if (this.policy) {
      policyPreset = this.policy.preset;
      policyEndpoint = normalizeUrl(this.policy.byok.endpoint ?? undefined);
      const resolution = resolveSlotPolicy({
        policy: this.policy,
        slotId,
        hasLocalAttachment: request.hasLocalAttachment,
        sensitive: request.sensitive,
        cloudAuthorized: request.cloudAuthorized,
        hasCloudEndpoint: Boolean(
          normalizeUrl(request.cloudEndpoint) ??
            this.cloudEndpoint ??
            this.privateAiEndpoint ??
            policyEndpoint,
        ),
        isLocalAvailable: Boolean(this.localGatewayUrl),
      });

      costTier = resolution.costTier;
      budgetDowngraded = resolution.budgetDowngraded;
      privacyLocked = resolution.privacyLocked;

      if (!rawRequest.executionMode) {
        effectiveMode = resolution.executionMode;
        effectiveCloudAuthorized =
          effectiveCloudAuthorized ||
          resolution.useByok ||
          (resolution.allowCloudEgress && !this.policy.fallbackRules.requireCloudAuthorization);
        effectiveCloudModel = request.cloudModel ?? resolution.modelId;
        effectivePreferredModel = request.preferredModelId ?? resolution.modelId;
      } else if (effectiveMode !== "local-only" && (privacyLocked || budgetDowngraded)) {
        effectiveMode = "local-only";
        effectiveCloudAuthorized = false;
        costTier = "free";
        effectivePreferredModel = resolution.modelId;
      }

      if (resolution.reason === "MONTHLY_BUDGET_EXCEEDED" && !resolution.allowed) {
        return UnifiedCapabilityInvokeResponseSchema.parse({
          ok: false,
          capability: request.capability,
          provenance: {
            timestamp: nowSeconds(),
            executionMode: effectiveMode,
            actualTarget: resolution.target,
            fallbackTriggered: false,
            cloudAuthorized: effectiveCloudAuthorized,
            modelId: resolution.modelId,
            modelVersion: resolution.target,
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
        });
      }
    }

    const policyMeta = this.policy
      ? {
          policyPreset,
          slotId,
          costTier,
          budgetDowngraded,
          privacyLocked,
        }
      : {};

    const remoteEndpoint =
      effectiveMode === "local-only"
        ? undefined
        : effectiveMode === "private-ai"
          ? normalizeUrl(request.cloudEndpoint) ?? this.privateAiEndpoint ?? policyEndpoint
          : normalizeUrl(request.cloudEndpoint) ?? policyEndpoint ?? this.cloudEndpoint;

    const policy = evaluateExecutionPolicy(
      effectiveMode,
      effectiveCloudAuthorized,
      Boolean(remoteEndpoint),
    );

    if (effectiveMode === "local-only") {
      if (this.localGatewayUrl) {
        const localRes = await this.tryLocalGateway(
          {
            ...request,
            executionMode: "local-only",
            cloudAuthorized: effectiveCloudAuthorized,
            preferredModelId: effectivePreferredModel,
            slotId,
            cloudEndpoint: undefined,
          },
          startedAt,
        );
        if (localRes) {
          if (this.policy && localRes.provenance) {
            return UnifiedCapabilityInvokeResponseSchema.parse({
              ...localRes,
              provenance: {
                ...policyMeta,
                ...localRes.provenance,
              },
            });
          }
          return localRes;
        }
      }
      return UnifiedCapabilityInvokeResponseSchema.parse({
        ok: false,
        capability: request.capability,
        provenance: {
          timestamp: nowSeconds(),
          executionMode: "local-only",
          actualTarget: "local",
          fallbackTriggered: false,
          cloudAuthorized: effectiveCloudAuthorized,
          modelId: "none",
          modelVersion: "none",
          backend: "local-gateway",
          ...policyMeta,
        },
        latencyMs: Date.now() - startedAt,
        errorCode: privacyLocked
          ? "PRIVACY_LOCK_CLOUD_BLOCKED"
          : effectiveCloudAuthorized
            ? "LOCAL_ONLY_CLOUD_BLOCKED"
            : "LOCAL_RUNTIME_UNAVAILABLE",
        errorMessage: privacyLocked
          ? "Local attachment privacy lock blocked cloud egress and local runtime is unavailable"
          : "Local runtime is unavailable and local-only mode strictly forbids cloud egress",
      });
    }

    if (effectiveMode === "hybrid-ai") {
      if (this.localGatewayUrl) {
        const localRes = await this.tryLocalGateway(
          {
            ...request,
            executionMode: "local-only",
            cloudAuthorized: false,
            preferredModelId: effectivePreferredModel,
            slotId,
            cloudEndpoint: undefined,
          },
          startedAt,
        );
        if (localRes?.ok) {
          return UnifiedCapabilityInvokeResponseSchema.parse({
            ...localRes,
            provenance: localRes.provenance
              ? {
                  ...policyMeta,
                  ...localRes.provenance,
                  executionMode: "hybrid-ai",
                  cloudAuthorized: effectiveCloudAuthorized,
                }
              : undefined,
          });
        }
      }

      if (!policy.allowCloudEgress || !remoteEndpoint) {
        return UnifiedCapabilityInvokeResponseSchema.parse({
          ok: false,
          capability: request.capability,
          provenance: {
            timestamp: nowSeconds(),
            executionMode: "hybrid-ai",
            actualTarget: "local",
            fallbackTriggered: false,
            cloudAuthorized: effectiveCloudAuthorized,
            modelId: "none",
            modelVersion: "none",
            backend: "local-gateway",
            ...policyMeta,
          },
          latencyMs: Date.now() - startedAt,
          errorCode: policy.reason,
          errorMessage: `Local runtime unavailable and hybrid fallback denied: ${policy.reason}`,
        });
      }

      const remoteRes = await this.invokeRemote({
        endpoint: remoteEndpoint,
        capability: request.capability,
        executionMode: "hybrid-ai",
        cloudAuthorized: effectiveCloudAuthorized,
        cloudModel: effectiveCloudModel,
        traceId: request.traceId,
        input: request.input,
        actualTarget: "cloud",
        backend: "cloud-openai-compat",
        fallbackTriggered: true,
        startedAt,
      });
      if (this.policy && remoteRes.provenance) {
        return UnifiedCapabilityInvokeResponseSchema.parse({
          ...remoteRes,
          provenance: {
            ...policyMeta,
            ...remoteRes.provenance,
          },
        });
      }
      return remoteRes;
    }

    // private-ai or cloud-only
    if (!policy.allowed || !remoteEndpoint) {
      const target: ExecutionTarget =
        effectiveMode === "private-ai" ? "private" : "cloud";
      return UnifiedCapabilityInvokeResponseSchema.parse({
        ok: false,
        capability: request.capability,
        provenance: {
          timestamp: nowSeconds(),
          executionMode: effectiveMode,
          actualTarget: target,
          fallbackTriggered: false,
          cloudAuthorized: effectiveCloudAuthorized,
          modelId: "none",
          modelVersion: "none",
          backend: target === "private" ? "private-ai" : "cloud-openai-compat",
          ...policyMeta,
        },
        latencyMs: Date.now() - startedAt,
        errorCode: policy.reason,
        errorMessage: `Execution blocked by policy: ${policy.reason}`,
      });
    }

    const target: ExecutionTarget =
      effectiveMode === "private-ai" ? "private" : "cloud";
    const directRes = await this.invokeRemote({
      endpoint: remoteEndpoint,
      capability: request.capability,
      executionMode: effectiveMode,
      cloudAuthorized: effectiveCloudAuthorized,
      cloudModel: effectiveCloudModel,
      traceId: request.traceId,
      input: request.input,
      actualTarget: target,
      backend: target === "private" ? "private-ai" : "cloud-openai-compat",
      fallbackTriggered: false,
      startedAt,
    });
    if (this.policy && directRes.provenance) {
      return UnifiedCapabilityInvokeResponseSchema.parse({
        ...directRes,
        provenance: {
          ...policyMeta,
          ...directRes.provenance,
        },
      });
    }
    return directRes;
  }

  private async tryLocalGateway(
    payload: Record<string, unknown>,
    startedAt: number,
  ): Promise<UnifiedCapabilityInvokeResponse | null> {
    if (!this.localGatewayUrl) return null;
    try {
      const resp = await this.fetchImpl(`${this.localGatewayUrl}/v1/runtime/execute`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!resp.ok) {
        return UnifiedCapabilityInvokeResponseSchema.parse({
          ok: false,
          capability: String(payload.capability),
          latencyMs: Date.now() - startedAt,
          errorCode: "LOCAL_BACKEND_ERROR",
          errorMessage: `Local gateway returned HTTP ${resp.status}`,
        });
      }
      const parsed = await resp.json();
      return UnifiedCapabilityInvokeResponseSchema.parse(parsed);
    } catch {
      return null;
    }
  }

  private async invokeRemote(params: {
    readonly endpoint: string;
    readonly capability: string;
    readonly executionMode: ExecutionMode;
    readonly cloudAuthorized: boolean;
    readonly cloudModel?: string;
    readonly traceId?: string;
    readonly input: Record<string, unknown>;
    readonly actualTarget: ExecutionTarget;
    readonly backend: string;
    readonly fallbackTriggered: boolean;
    readonly startedAt: number;
  }): Promise<UnifiedCapabilityInvokeResponse> {
    const model = params.cloudModel?.trim() || DEFAULT_CLOUD_MODEL;
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (this.cloudApiKey) {
      headers.Authorization = `Bearer ${this.cloudApiKey}`;
    }
    if (params.traceId) {
      headers["x-trace-id"] = params.traceId;
    }

    const isEmbedding = params.capability === "embedding.encode";
    const url = isEmbedding
      ? `${params.endpoint}/v1/embeddings`
      : `${params.endpoint}/v1/chat/completions`;
    const body = isEmbedding
      ? {
          model,
          input:
            typeof params.input.text === "string"
              ? params.input.text
              : typeof params.input.input === "string"
                ? params.input.input
                : "",
        }
      : {
          model,
          messages: Array.isArray(params.input.messages)
            ? params.input.messages
            : [
                {
                  role: "user",
                  content: typeof params.input.prompt === "string" ? params.input.prompt : "",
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
        return UnifiedCapabilityInvokeResponseSchema.parse({
          ok: false,
          capability: params.capability,
          provenance: {
            timestamp: nowSeconds(),
            executionMode: params.executionMode,
            actualTarget: params.actualTarget,
            fallbackTriggered: params.fallbackTriggered,
            cloudAuthorized: params.cloudAuthorized,
            modelId: model,
            modelVersion: params.actualTarget,
            backend: params.backend,
          },
          latencyMs: Date.now() - params.startedAt,
          errorCode: "CLOUD_BACKEND_ERROR",
          errorMessage: `Remote endpoint returned HTTP ${resp.status}`,
        });
      }

      const data = (await resp.json()) as Record<string, unknown>;
      if (isEmbedding) {
        const list = Array.isArray(data.data) ? data.data : [];
        const first = list[0] as Record<string, unknown> | undefined;
        return UnifiedCapabilityInvokeResponseSchema.parse({
          ok: true,
          capability: params.capability,
          output: { embedding: first?.embedding ?? data.embedding ?? [] },
          provenance: {
            timestamp: nowSeconds(),
            executionMode: params.executionMode,
            actualTarget: params.actualTarget,
            fallbackTriggered: params.fallbackTriggered,
            cloudAuthorized: params.cloudAuthorized,
            modelId: model,
            modelVersion: params.actualTarget,
            backend: params.backend,
          },
          latencyMs: Date.now() - params.startedAt,
        });
      }

      const choices = Array.isArray(data.choices) ? data.choices : [];
      const firstChoice = choices[0] as Record<string, unknown> | undefined;
      const message = firstChoice?.message as Record<string, unknown> | undefined;
      const text =
        (typeof message?.content === "string" && message.content) ||
        (typeof data.text === "string" && data.text) ||
        (typeof data.response === "string" && data.response) ||
        "";

      return UnifiedCapabilityInvokeResponseSchema.parse({
        ok: true,
        capability: params.capability,
        output: { text },
        provenance: {
          timestamp: nowSeconds(),
          executionMode: params.executionMode,
          actualTarget: params.actualTarget,
          fallbackTriggered: params.fallbackTriggered,
          cloudAuthorized: params.cloudAuthorized,
          modelId: typeof data.model === "string" && data.model.length > 0 ? data.model : model,
          modelVersion: params.actualTarget,
          backend: params.backend,
        },
        latencyMs: Date.now() - params.startedAt,
      });
    } catch (err) {
      return UnifiedCapabilityInvokeResponseSchema.parse({
        ok: false,
        capability: params.capability,
        provenance: {
          timestamp: nowSeconds(),
          executionMode: params.executionMode,
          actualTarget: params.actualTarget,
          fallbackTriggered: params.fallbackTriggered,
          cloudAuthorized: params.cloudAuthorized,
          modelId: model,
          modelVersion: params.actualTarget,
          backend: params.backend,
        },
        latencyMs: Date.now() - params.startedAt,
        errorCode: "CLOUD_RUNTIME_UNAVAILABLE",
        errorMessage: `Remote endpoint unreachable: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  }
}

export function createWebRuntimeExecutor(
  options: WebRuntimeExecutorOptions = {},
): WebRuntimeExecutor {
  return new WebRuntimeExecutor(options);
}
