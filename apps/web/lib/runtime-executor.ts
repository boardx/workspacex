/**
 * WorkspaceX Local AI Runtime 2.0 — Browser & Desktop WebView Unified Runtime Executor.
 *
 * Consumes the shared `@repo/contracts/runtime-execution` and
 * `@repo/contracts/aidt-cloud-policy` contracts so Browser and Desktop clients
 * obey identical fail-closed semantics across ALL FOUR presets (A / B / C / D):
 * - Default to local execution with ZERO silent cloud fallback.
 * - Allow explicit user cloud model selection under A / B / C / D ONLY when
 *   consent, authorization, authorization binding, privacy lock, and budget
 *   checks all pass via `evaluateAidtCloudSelection`.
 * - Fail closed with structured `reasonCode`, visible `modeBadge`, and
 *   `auditFlags` on any violation, with zero outbound cloud calls.
 */
import {
  evaluateAidtCloudSelection,
  type AidtCloudAuditFlags,
  type AidtCloudAuthorizationBinding,
  type AidtCloudPolicyDecisionReason,
  type AidtCloudPolicyRequest,
  type AidtCloudSelectionMode,
  type AidtCloudVisibilityBadge,
} from "@repo/contracts/aidt-cloud-policy";
import {
  UnifiedCapabilityInvokeRequestSchema,
  UnifiedCapabilityInvokeResponseSchema,
  createDefaultPolicyForPreset,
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

export interface ExecutorCloudSelectionContext {
  readonly selectionMode?: AidtCloudSelectionMode;
  readonly requestedCloudModelId?: string;
  readonly requestedCloudProvider?: string;
  readonly requestedCloudEndpoint?: string;
  readonly allowedCloudModels?: readonly string[];
  readonly actorUserId?: string;
  readonly authorizationBinding?: AidtCloudAuthorizationBinding;
  readonly verifiedByokKeyPresent?: boolean;
  readonly explicitUserCloudConsent?: boolean;
  readonly explicitPrivacyOverride?: boolean;
  readonly hasLocalAttachment?: boolean;
  readonly isSensitiveDoc?: boolean;
  readonly monthlyBudgetLimitUsd?: number | null;
  readonly monthlyBudgetRemainingUsd?: number;
  readonly estimatedRequestCostUsd?: number;
}

export interface ExecutorCloudDecision {
  readonly allowed: boolean;
  readonly target: ExecutionTarget;
  readonly reasonCode: AidtCloudPolicyDecisionReason;
  readonly modeBadge: AidtCloudVisibilityBadge;
  readonly auditFlags: AidtCloudAuditFlags;
  readonly visibilityLabel: string;
  readonly effectiveModelId?: string;
}

export type WebRuntimeExecuteRequest = UnifiedCapabilityInvokeRequestInput & {
  readonly cloudSelection?: ExecutorCloudSelectionContext;
};

export type WebRuntimeExecuteResponse = UnifiedCapabilityInvokeResponse & {
  readonly modeBadge?: AidtCloudVisibilityBadge;
  readonly auditFlags?: AidtCloudAuditFlags;
  readonly cloudDecision?: ExecutorCloudDecision;
};

const DEFAULT_CLOUD_MODEL = "gpt-4o-mini";

const LOCAL_DEFAULT_AUDIT_FLAGS: AidtCloudAuditFlags = {
  overridesPresetALocalOnly: false,
  overridesLocalSlot: false,
  overridesPrivacyLock: false,
  silentFallbackUsed: false,
};

function nowSeconds(): string {
  return String(Math.floor(Date.now() / 1000));
}

function normalizeUrl(url?: string): string | undefined {
  const trimmed = url?.trim().replace(/\/+$/, "");
  return trimmed && trimmed.length > 0 ? trimmed : undefined;
}

/**
 * Shared fail-closed cloud policy gate backed by `@repo/contracts/aidt-cloud-policy`
 * (`evaluateAidtCloudSelection`).
 *
 * Guarantees:
 * - `selectionMode: "silent-fallback"` is unconditionally denied across A / B / C / D.
 * - Explicit user cloud selection under A / B / C / D succeeds ONLY when consent,
 *   authorization, binding, privacy lock, and budget checks all pass.
 */
export function resolveExecutorCloudDecision(
  policy: ModelRoutingPolicy,
  request: AidtCloudPolicyRequest,
): ExecutorCloudDecision {
  const decision = evaluateAidtCloudSelection(policy, request);
  return {
    allowed: decision.allowed,
    target: decision.target,
    reasonCode: decision.reason,
    modeBadge: decision.visibilityBadge,
    auditFlags: decision.auditFlags,
    visibilityLabel: decision.visibilityLabel,
    effectiveModelId: decision.effectiveModelId,
  };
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
    rawRequest: WebRuntimeExecuteRequest,
  ): Promise<WebRuntimeExecuteResponse> {
    const startedAt = Date.now();
    const { cloudSelection, ...rawInvokeInput } = rawRequest;
    const request = UnifiedCapabilityInvokeRequestSchema.parse({
      ...rawInvokeInput,
      executionMode: rawInvokeInput.executionMode ?? this.defaultExecutionMode,
    });

    const slotId: ModelCapabilitySlotId = resolvePolicyCapabilitySlot(
      request.capability,
      request.slotId,
    );

    // Match Core's envelope and nested input checks. A false outer flag cannot clear evidence.
    const nestedAttachment =
      request.input.hasLocalAttachment === true ||
      (Array.isArray(request.input.attachments) && request.input.attachments.length > 0);
    const detectedLocalAttachment: boolean | undefined =
      request.hasLocalAttachment === true || nestedAttachment
        ? true
        : cloudSelection?.hasLocalAttachment !== undefined
          ? cloudSelection.hasLocalAttachment
          : request.hasLocalAttachment;

    const nestedSensitive = request.input.sensitive === true;
    const detectedSensitive: boolean | undefined =
      request.sensitive === true || nestedSensitive
        ? true
        : cloudSelection?.isSensitiveDoc !== undefined
          ? cloudSelection.isSensitiveDoc
          : request.sensitive;

    const activePolicy = this.policy;
    const effectivePolicyForGate =
      activePolicy ?? createDefaultPolicyForPreset("local-only");
    const policyEndpoint = activePolicy?.byok.enabled
      ? normalizeUrl(activePolicy.byok.endpoint ?? undefined)
      : undefined;

    const policyPreset: ModelPolicyPreset | undefined = activePolicy?.preset;
    let costTier: ModelCostTier | undefined;
    let budgetDowngraded = false;
    let privacyLocked = false;
    let effectivePreferredModel = request.preferredModelId;

    if (activePolicy) {
      const slot = activePolicy.slots[slotId];
      const resolution = resolveSlotPolicy({
        policy: activePolicy,
        slotId,
        hasLocalAttachment: detectedLocalAttachment === true,
        sensitive: detectedSensitive === true,
        cloudAuthorized: request.cloudAuthorized,
        hasCloudEndpoint: Boolean(
          normalizeUrl(cloudSelection?.requestedCloudEndpoint) ??
            normalizeUrl(request.cloudEndpoint) ??
            policyEndpoint ??
            (slot.target === "private" ? this.privateAiEndpoint : this.cloudEndpoint),
        ),
        isLocalAvailable: Boolean(this.localGatewayUrl),
      });
      costTier = resolution.costTier;
      budgetDowngraded = resolution.budgetDowngraded;
      privacyLocked = resolution.privacyLocked;
      if (resolution.target === "local") {
        effectivePreferredModel ??= resolution.modelId;
      }
    } else if (detectedLocalAttachment === true || detectedSensitive === true) {
      privacyLocked = true;
    }

    const policyMeta = activePolicy
      ? {
          policyPreset,
          slotId,
          costTier,
          budgetDowngraded,
          privacyLocked,
        }
      : {};

    // 1. Unconditionally reject any explicit silent-fallback attempt via the shared contract gate.
    if (cloudSelection?.selectionMode === "silent-fallback") {
      const denied = resolveExecutorCloudDecision(effectivePolicyForGate, {
        slotId,
        selectionMode: "silent-fallback",
        cloudAuthorized: request.cloudAuthorized,
        hasLocalAttachment: detectedLocalAttachment,
        isSensitiveDoc: detectedSensitive,
      });
      return this.buildBlockedCloudResponse({
        capability: request.capability,
        executionMode: request.executionMode,
        decision: denied,
        policyMeta,
        startedAt,
      });
    }

    // 2. Explicit user cloud selection path (works across ALL 4 presets A / B / C / D).
    const isExplicitCloudRequest =
      cloudSelection?.selectionMode === "explicit-user" ||
      (activePolicy !== undefined &&
        (rawInvokeInput.executionMode === "cloud-only" ||
          rawInvokeInput.executionMode === "private-ai"));

    if (isExplicitCloudRequest) {
      const decision = resolveExecutorCloudDecision(effectivePolicyForGate, {
        slotId,
        selectionMode: "explicit-user",
        requestedCloudModelId:
          cloudSelection?.requestedCloudModelId ?? request.cloudModel,
        requestedCloudProvider: cloudSelection?.requestedCloudProvider,
        requestedCloudEndpoint:
          cloudSelection?.requestedCloudEndpoint ?? request.cloudEndpoint,
        allowedCloudModels: cloudSelection?.allowedCloudModels
          ? [...cloudSelection.allowedCloudModels]
          : undefined,
        actorUserId: cloudSelection?.actorUserId,
        authorizationBinding: cloudSelection?.authorizationBinding,
        cloudAuthorized: request.cloudAuthorized,
        verifiedByokKeyPresent: cloudSelection?.verifiedByokKeyPresent,
        explicitUserCloudConsent: cloudSelection?.explicitUserCloudConsent,
        explicitPrivacyOverride: cloudSelection?.explicitPrivacyOverride,
        hasLocalAttachment: detectedLocalAttachment,
        isSensitiveDoc: detectedSensitive,
        monthlyBudgetLimitUsd: cloudSelection?.monthlyBudgetLimitUsd,
        monthlyBudgetRemainingUsd: cloudSelection?.monthlyBudgetRemainingUsd,
        estimatedRequestCostUsd: cloudSelection?.estimatedRequestCostUsd,
      });

      if (!decision.allowed) {
        return this.buildBlockedCloudResponse({
          capability: request.capability,
          executionMode: request.executionMode,
          decision,
          policyMeta: {
            ...policyMeta,
            privacyLocked:
              privacyLocked || decision.reasonCode.startsWith("PRIVACY_LOCK"),
            budgetDowngraded:
              budgetDowngraded ||
              decision.reasonCode === "MONTHLY_BUDGET_EXHAUSTED",
          },
          startedAt,
        });
      }

      const remoteTarget: ExecutionTarget =
        decision.target === "private" ? "private" : "cloud";
      const remoteEndpoint =
        remoteTarget === "private"
          ? normalizeUrl(cloudSelection?.requestedCloudEndpoint) ??
            normalizeUrl(request.cloudEndpoint) ??
            this.privateAiEndpoint ??
            policyEndpoint
          : normalizeUrl(cloudSelection?.requestedCloudEndpoint) ??
            normalizeUrl(request.cloudEndpoint) ??
            policyEndpoint ??
            this.cloudEndpoint;

      if (!remoteEndpoint) {
        const base = UnifiedCapabilityInvokeResponseSchema.parse({
          ok: false,
          capability: request.capability,
          provenance: {
            timestamp: nowSeconds(),
            executionMode:
              remoteTarget === "private" ? "private-ai" : "cloud-only",
            actualTarget: remoteTarget,
            fallbackTriggered: false,
            cloudAuthorized: true,
            modelId: decision.effectiveModelId ?? "none",
            modelVersion: remoteTarget,
            backend:
              remoteTarget === "private" ? "private-ai" : "cloud-openai-compat",
            ...policyMeta,
          },
          latencyMs: Date.now() - startedAt,
          errorCode: "CLOUD_ENDPOINT_UNCONFIGURED",
          errorMessage: "Explicit cloud selection approved but no remote endpoint is configured",
        });
        return {
          ...base,
          modeBadge: "blocked-fail-closed",
          auditFlags: decision.auditFlags,
          cloudDecision: decision,
        };
      }

      const remoteRes = await this.invokeRemote({
        endpoint: remoteEndpoint,
        capability: request.capability,
        executionMode:
          remoteTarget === "private" ? "private-ai" : "cloud-only",
        cloudAuthorized: true,
        cloudModel: decision.effectiveModelId ?? request.cloudModel,
        traceId: request.traceId,
        input: request.input,
        actualTarget: remoteTarget,
        backend:
          remoteTarget === "private" ? "private-ai" : "cloud-openai-compat",
        fallbackTriggered: false,
        startedAt,
      });

      const validated =
        activePolicy && remoteRes.provenance
          ? UnifiedCapabilityInvokeResponseSchema.parse({
              ...remoteRes,
              provenance: {
                ...policyMeta,
                ...remoteRes.provenance,
              },
            })
          : remoteRes;

      return {
        ...validated,
        modeBadge: decision.modeBadge,
        auditFlags: decision.auditFlags,
        cloudDecision: decision,
      };
    }

    // 3. Policy-free direct cloud-only / private-ai execution (when no A/B/C/D policy is attached
    // and privacy lock is not triggered). Still guarded by `evaluateExecutionPolicy`.
    if (
      !activePolicy &&
      !privacyLocked &&
      (request.executionMode === "cloud-only" ||
        request.executionMode === "private-ai")
    ) {
      const target: ExecutionTarget =
        request.executionMode === "private-ai" ? "private" : "cloud";
      const remoteEndpoint =
        target === "private"
          ? normalizeUrl(request.cloudEndpoint) ?? this.privateAiEndpoint
          : normalizeUrl(request.cloudEndpoint) ?? this.cloudEndpoint;
      const evalResult = evaluateExecutionPolicy(
        request.executionMode,
        request.cloudAuthorized,
        Boolean(remoteEndpoint),
      );
      if (!evalResult.allowed || !remoteEndpoint) {
        return UnifiedCapabilityInvokeResponseSchema.parse({
          ok: false,
          capability: request.capability,
          provenance: {
            timestamp: nowSeconds(),
            executionMode: request.executionMode,
            actualTarget: target,
            fallbackTriggered: false,
            cloudAuthorized: request.cloudAuthorized,
            modelId: "none",
            modelVersion: "none",
            backend:
              target === "private" ? "private-ai" : "cloud-openai-compat",
          },
          latencyMs: Date.now() - startedAt,
          errorCode: evalResult.reason,
          errorMessage: `Execution blocked by policy: ${evalResult.reason}`,
        });
      }
      return this.invokeRemote({
        endpoint: remoteEndpoint,
        capability: request.capability,
        executionMode: request.executionMode,
        cloudAuthorized: request.cloudAuthorized,
        cloudModel: request.cloudModel ?? request.preferredModelId,
        traceId: request.traceId,
        input: request.input,
        actualTarget: target,
        backend: target === "private" ? "private-ai" : "cloud-openai-compat",
        fallbackTriggered: false,
        startedAt,
      });
    }

    // 4. Default local-first execution path across ALL 4 presets (A / B / C / D) and hybrid-ai.
    // ZERO silent fallback to cloud is allowed when local fails or is unavailable.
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
      if (localRes) {
        const validated =
          activePolicy && localRes.provenance
            ? UnifiedCapabilityInvokeResponseSchema.parse({
                ...localRes,
                provenance: {
                  ...policyMeta,
                  costTier: "free",
                  ...localRes.provenance,
                },
              })
            : localRes;
        if (validated.ok) {
          return {
            ...validated,
            modeBadge: "local-default",
            auditFlags: { ...LOCAL_DEFAULT_AUDIT_FLAGS },
          };
        }
        if (validated.errorCode !== "LOCAL_RUNTIME_UNAVAILABLE") {
          return {
            ...validated,
            modeBadge: "local-default",
            auditFlags: { ...LOCAL_DEFAULT_AUDIT_FLAGS },
          };
        }
      }
    }

    // Local gateway is unavailable or returned LOCAL_RUNTIME_UNAVAILABLE.
    // Enforce B-01 / B-06: NEVER silently fall back to cloud under A / B / C / D or hybrid-ai.
    const silentFallbackDenied = resolveExecutorCloudDecision(
      effectivePolicyForGate,
      {
        slotId,
        selectionMode: "silent-fallback",
        cloudAuthorized: request.cloudAuthorized,
        hasLocalAttachment: detectedLocalAttachment,
        isSensitiveDoc: detectedSensitive,
      },
    );

    const errorCode = privacyLocked
      ? "PRIVACY_LOCK_CLOUD_BLOCKED"
      : !activePolicy && request.executionMode === "local-only"
        ? request.cloudAuthorized
          ? "LOCAL_ONLY_CLOUD_BLOCKED"
          : "LOCAL_RUNTIME_UNAVAILABLE"
        : silentFallbackDenied.reasonCode;

    const base = UnifiedCapabilityInvokeResponseSchema.parse({
      ok: false,
      capability: request.capability,
      provenance: {
        timestamp: nowSeconds(),
        executionMode: "local-only",
        actualTarget: "local",
        fallbackTriggered: false,
        cloudAuthorized: false,
        modelId: "none",
        modelVersion: "none",
        backend: "local-gateway",
        ...policyMeta,
        ...(activePolicy ? { costTier: "free" as const } : {}),
      },
      latencyMs: Date.now() - startedAt,
      errorCode,
      errorMessage: privacyLocked
        ? "Local attachment privacy lock blocked cloud egress and local runtime is unavailable"
        : `Local runtime is unavailable and silent cloud fallback is strictly forbidden (${silentFallbackDenied.reasonCode})`,
    });

    return {
      ...base,
      modeBadge: silentFallbackDenied.modeBadge,
      auditFlags: silentFallbackDenied.auditFlags,
      cloudDecision: silentFallbackDenied,
    };
  }

  private buildBlockedCloudResponse(params: {
    readonly capability: string;
    readonly executionMode: ExecutionMode;
    readonly decision: ExecutorCloudDecision;
    readonly policyMeta: Record<string, unknown>;
    readonly startedAt: number;
  }): WebRuntimeExecuteResponse {
    const base = UnifiedCapabilityInvokeResponseSchema.parse({
      ok: false,
      capability: params.capability,
      provenance: {
        timestamp: nowSeconds(),
        executionMode: params.executionMode,
        actualTarget: "local",
        fallbackTriggered: false,
        cloudAuthorized: false,
        modelId: params.decision.effectiveModelId ?? "none",
        modelVersion: "local",
        backend: "policy-guardrail",
        ...params.policyMeta,
      },
      latencyMs: Date.now() - params.startedAt,
      errorCode: params.decision.reasonCode,
      errorMessage: params.decision.visibilityLabel,
    });
    return {
      ...base,
      modeBadge: params.decision.modeBadge,
      auditFlags: params.decision.auditFlags,
      cloudDecision: params.decision,
    };
  }

  private async tryLocalGateway(
    payload: Record<string, unknown>,
    startedAt: number,
  ): Promise<UnifiedCapabilityInvokeResponse | null> {
    if (!this.localGatewayUrl) return null;
    try {
      const resp = await this.fetchImpl(`${this.localGatewayUrl}/v1/runtime/execute`, {
        method: "POST",
        redirect: "error",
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
      // Native adapters add these two transport-only fields to strict public provenance.
      if (parsed?.provenance && typeof parsed.provenance === "object") {
        if (parsed.provenance.simulated === true) throw new Error("Simulated local result");
        delete parsed.provenance.endpoint;
        delete parsed.provenance.simulated;
      }
      const result = UnifiedCapabilityInvokeResponseSchema.parse(parsed);
      // Older gateways can return the resolved capability for a successful slot alias.
      if (!result.ok && result.capability !== payload.capability) throw new Error("Capability mismatch");
      return result;
    } catch (error) {
      if (error instanceof Error && error.message === "ECONNREFUSED") return null;
      return {
        ok: false,
        capability: String(payload.capability),
        latencyMs: Date.now() - startedAt,
        errorCode: "LOCAL_GATEWAY_ERROR",
      };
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
        redirect: "error",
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
