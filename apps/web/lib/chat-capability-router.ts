/**
 * Chat Capability Router (RT2-101)
 *
 * 统一解析 Chat / Agent 在本地 Runtime 2.0（`http://127.0.0.1:17420`）与云端 API 之间的执行路由，
 * 严格遵循 `packages/contracts/src/local-ai-runtime.ts` 的 `resolveChatExecutionRoute` 契约：
 * - `local-only` 模式下绝不静默回退云端；
 * - 本地执行明确标注 `local-zero-credit`（0 云端积分）；
 * - 不可用时返回可操作的中文/英文恢复引导（而非模糊的「服务未配置」报错）。
 */
import { localAiRuntime } from "@repo/contracts";

export const DEFAULT_LOCAL_RUNTIME_BASE_URL = "http://127.0.0.1:17420";

export type ChatRouterLocale = "zh" | "en";

export type ChatRecoveryAction =
  | "open-model-manager"
  | "authorize-cloud"
  | "sign-in"
  | null;

export interface LocalRuntimeCatalogProbe {
  readonly healthy: boolean;
  readonly availableCapabilities: readonly localAiRuntime.StandardCapabilityIdValue[];
  readonly readyTextModelId: string | null;
}

export interface ChatRoutePlan {
  readonly target: localAiRuntime.ChatExecutionTargetValue;
  readonly billingMode: localAiRuntime.ChatBillingModeValue;
  readonly reasonCode: localAiRuntime.ChatExecutionRouteDecision["reasonCode"];
  readonly modelId: string | null;
  readonly badgeLabel: string;
  readonly recoveryAction: ChatRecoveryAction;
  readonly errorMessage: string | null;
}

interface RawCatalogEntry {
  readonly id?: string;
  readonly available?: boolean;
  readonly models?: readonly string[];
}

interface RawCatalogPayload {
  readonly capabilities?: readonly RawCatalogEntry[];
}

export async function probeLocalRuntimeCapabilities(options?: {
  readonly baseUrl?: string;
  readonly timeoutMs?: number;
  readonly fetchImpl?: typeof fetch;
}): Promise<LocalRuntimeCatalogProbe> {
  const baseUrl = (options?.baseUrl ?? DEFAULT_LOCAL_RUNTIME_BASE_URL).replace(/\/$/, "");
  const fetchFn = options?.fetchImpl ?? globalThis.fetch;
  if (typeof fetchFn !== "function") {
    return { healthy: false, availableCapabilities: [], readyTextModelId: null };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options?.timeoutMs ?? 2000);
  try {
    const res = await fetchFn(`${baseUrl}/v1/capabilities/catalog`, {
      method: "GET",
      signal: controller.signal,
    });
    if (!res.ok) {
      return { healthy: false, availableCapabilities: [], readyTextModelId: null };
    }
    const payload = (await res.json()) as RawCatalogPayload;
    const entries = Array.isArray(payload.capabilities) ? payload.capabilities : [];
    const availableCapabilities: localAiRuntime.StandardCapabilityIdValue[] = [];
    let readyTextModelId: string | null = null;

    for (const entry of entries) {
      if (!entry?.available || typeof entry.id !== "string") continue;
      const parsed = localAiRuntime.StandardCapabilityId.safeParse(entry.id);
      if (!parsed.success) continue;
      availableCapabilities.push(parsed.data);
      if (parsed.data === "text.generate" && !readyTextModelId) {
        const firstModel = Array.isArray(entry.models) ? entry.models[0] : undefined;
        readyTextModelId = typeof firstModel === "string" && firstModel.length > 0 ? firstModel : "qwen3.5:4b";
      }
    }

    return {
      healthy: true,
      availableCapabilities,
      readyTextModelId,
    };
  } catch {
    return { healthy: false, availableCapabilities: [], readyTextModelId: null };
  } finally {
    clearTimeout(timer);
  }
}

export function buildChatRoutePlan(input: {
  readonly securityMode: localAiRuntime.RuntimeSecurityModeValue;
  readonly probe: LocalRuntimeCatalogProbe;
  readonly hasAuthenticatedSession: boolean;
  readonly cloudAuthorized: boolean;
  readonly preferCloud?: boolean;
  readonly locale?: ChatRouterLocale;
}): ChatRoutePlan {
  const locale: ChatRouterLocale = input.locale ?? "zh";
  const hasLocalText = input.probe.availableCapabilities.includes("text.generate");
  const decision = localAiRuntime.resolveChatExecutionRoute({
    securityMode: input.securityMode,
    isLocalRuntimeHealthy: input.probe.healthy,
    hasLocalTextCapability: hasLocalText,
    hasAuthenticatedSession: input.hasAuthenticatedSession,
    cloudAuthorized: input.cloudAuthorized,
    preferCloud: input.preferCloud,
  });

  if (decision.target === "local-runtime") {
    const modelId = input.probe.readyTextModelId ?? "qwen3.5:4b";
    return {
      target: decision.target,
      billingMode: decision.billingMode,
      reasonCode: decision.reasonCode,
      modelId,
      badgeLabel:
        locale === "zh"
          ? `本地 ${modelId} · 0 积分`
          : `Local ${modelId} · 0 Credits`,
      recoveryAction: null,
      errorMessage: null,
    };
  }

  if (decision.target === "cloud-api") {
    return {
      target: decision.target,
      billingMode: decision.billingMode,
      reasonCode: decision.reasonCode,
      modelId: null,
      badgeLabel: locale === "zh" ? "云端大模型" : "Cloud Model",
      recoveryAction: null,
      errorMessage: null,
    };
  }

  if (decision.reasonCode === "LOCAL_UNAVAILABLE_CLOUD_FORBIDDEN") {
    return {
      target: "blocked",
      billingMode: decision.billingMode,
      reasonCode: decision.reasonCode,
      modelId: null,
      badgeLabel: locale === "zh" ? "本地模型未就绪" : "Local Model Not Ready",
      recoveryAction: "open-model-manager",
      errorMessage:
        locale === "zh"
          ? "当前处于本地离线安全模式（local-only），未检测到就绪的本地对话模型（如 qwen3.5:4b），已阻止静默上传云端。请打开模型管理器下载或启动本地模型。"
          : "Local-only mode is active and no ready local chat model (e.g. qwen3.5:4b) was detected. Silent cloud fallback is blocked—open Model Manager to download or start a local model.",
    };
  }

  if (decision.reasonCode === "CLOUD_AUTH_REQUIRED") {
    return {
      target: "blocked",
      billingMode: decision.billingMode,
      reasonCode: decision.reasonCode,
      modelId: null,
      badgeLabel: locale === "zh" ? "需授权云端" : "Cloud Auth Required",
      recoveryAction: "authorize-cloud",
      errorMessage:
        locale === "zh"
          ? "混合模式下本地模型未就绪，如需切换至云端模型继续对话，请先确认授权云端访问。"
          : "Local model is unavailable in hybrid mode. Authorize cloud access to continue with cloud inference.",
    };
  }

  return {
    target: "blocked",
    billingMode: decision.billingMode,
    reasonCode: decision.reasonCode,
    modelId: null,
    badgeLabel: locale === "zh" ? "需登录账号" : "Sign In Required",
    recoveryAction: "sign-in",
    errorMessage:
      locale === "zh"
        ? "使用云端模型需要先登录 WorkspaceX 账号，或下载本地离线模型免登录使用。"
        : "Sign in to WorkspaceX to use cloud models, or install a local model for zero-login offline chat.",
  };
}
