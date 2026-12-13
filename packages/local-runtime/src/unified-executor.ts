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

export interface UnifiedCapabilityInvokeRequest {
  readonly capability: string;
  readonly executionMode?: ExecutionMode;
  readonly cloudAuthorized?: boolean;
  readonly preferredModelId?: string;
  readonly cloudEndpoint?: string;
  readonly cloudModel?: string;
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
  readonly fetchImpl?: typeof fetch;
}

const DEFAULT_CLOUD_MODEL = "gpt-4o-mini";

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
  private readonly fetchImpl: typeof fetch;

  constructor(options: UnifiedRuntimeExecutorOptions = {}) {
    this.localGatewayUrl = trimUrl(options.localGatewayUrl);
    this.cloudEndpoint = trimUrl(options.cloudEndpoint);
    this.cloudApiKey = options.cloudApiKey?.trim() || undefined;
    this.privateAiEndpoint = trimUrl(options.privateAiEndpoint);
    this.clientKind = options.clientKind ?? (this.localGatewayUrl ? "desktop" : "browser");
    this.defaultExecutionMode = options.defaultExecutionMode ?? "local-only";
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async execute(
    request: UnifiedCapabilityInvokeRequest,
  ): Promise<UnifiedCapabilityInvokeResponse> {
    const startedAt = Date.now();
    const executionMode: ExecutionMode = request.executionMode ?? this.defaultExecutionMode;
    const cloudAuthorized = Boolean(request.cloudAuthorized);
    const input = request.input ?? {};

    const remoteEndpoint =
      executionMode === "local-only"
        ? undefined
        : executionMode === "private-ai"
          ? trimUrl(request.cloudEndpoint) ?? this.privateAiEndpoint
          : trimUrl(request.cloudEndpoint) ?? this.cloudEndpoint;

    const policy = evaluateExecutionPolicy(
      executionMode,
      cloudAuthorized,
      Boolean(remoteEndpoint),
    );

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
        preferredModelId: request.preferredModelId,
        cloudModel: request.cloudModel,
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
        return (await resp.json()) as UnifiedCapabilityInvokeResponse;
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
          { ...request, executionMode: "local-only", cloudAuthorized, input },
          startedAt,
        );
        if (localAttempt) {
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
        },
        latencyMs: Date.now() - startedAt,
        errorCode: cloudAuthorized ? "LOCAL_ONLY_CLOUD_BLOCKED" : "LOCAL_RUNTIME_UNAVAILABLE",
        errorMessage:
          "Local runtime is unavailable and local-only mode strictly forbids cloud egress",
      };
    }

    if (executionMode === "hybrid-ai") {
      if (this.localGatewayUrl) {
        const localAttempt = await this.tryLocalGateway(
          { ...request, executionMode: "local-only", cloudAuthorized: false, input },
          startedAt,
        );
        if (localAttempt?.ok) {
          return {
            ...localAttempt,
            provenance: localAttempt.provenance
              ? { ...localAttempt.provenance, executionMode: "hybrid-ai", cloudAuthorized }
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
          },
          latencyMs: Date.now() - startedAt,
          errorCode: policy.reason,
          errorMessage: `Local runtime unavailable and hybrid fallback denied: ${policy.reason}`,
        };
      }

      return this.invokeRemoteOpenAiCompat({
        endpoint: remoteEndpoint,
        request: { ...request, executionMode, cloudAuthorized, input },
        actualTarget: "cloud",
        backend: "cloud-openai-compat",
        fallbackTriggered: true,
        startedAt,
      });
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
        },
        latencyMs: Date.now() - startedAt,
        errorCode: policy.reason,
        errorMessage: `Execution blocked by policy: ${policy.reason}`,
      };
    }

    const target: ExecutionTarget = executionMode === "private-ai" ? "private" : "cloud";
    const backend = executionMode === "private-ai" ? "private-ai" : "cloud-openai-compat";
    return this.invokeRemoteOpenAiCompat({
      endpoint: remoteEndpoint,
      request: { ...request, executionMode, cloudAuthorized, input },
      actualTarget: target,
      backend,
      fallbackTriggered: false,
      startedAt,
    });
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
