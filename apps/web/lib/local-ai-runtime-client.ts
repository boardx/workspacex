/**
 * WorkspaceX Local AI Runtime 2.0 — Unified TypeScript Capability SDK Client
 *
 * 应用层（Chat / Whiteboard / 3D Room / AIDT / Interview / Recording）只调用本 SDK
 * 提供的标准能力接口，不直接绑定具体模型或推理引擎。
 */
import {
  isCloudFallbackAllowed,
  type CapabilityInvokeRequestValue,
  type CapabilityInvokeResponseValue,
  type RuntimeSecurityModeValue,
} from "@repo/contracts/local-ai-runtime";

export interface RuntimeClientOptions {
  readonly baseUrl?: string;
  readonly fetchImpl?: typeof fetch;
}

export class LocalOnlyCloudForbiddenError extends Error {
  readonly code = "LOCAL_ONLY_CLOUD_FORBIDDEN";
  constructor(capability: string) {
    super(`Local-Only security policy forbids cloud fallback for capability "${capability}"`);
    this.name = "LocalOnlyCloudForbiddenError";
  }
}

export async function invokeLocalCapability(
  request: CapabilityInvokeRequestValue,
  options: RuntimeClientOptions = {},
): Promise<CapabilityInvokeResponseValue> {
  const baseUrl = (options.baseUrl ?? "").replace(/\/$/, "");
  const doFetch = options.fetchImpl ?? fetch;
  const resp = await doFetch(`${baseUrl}/v1/capabilities/invoke`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(request),
  });
  return (await resp.json()) as CapabilityInvokeResponseValue;
}

/**
 * 统一能力路由（Local-First + 三模式安全门禁）：
 * - 先走本机 Runtime 2.0；
 * - 若本机不可用：
 *   · `local-only`：严格拒绝静默上云，抛出 `LocalOnlyCloudForbiddenError`；
 *   · `hybrid-ai` 且 `cloudAuthorized === true`：才调用 `cloudFallback`；
 *   · `private-ai`：允许路由组织私有集群。
 */
export async function invokeCapabilityWithPolicy(input: {
  readonly request: CapabilityInvokeRequestValue;
  readonly options?: RuntimeClientOptions;
  readonly cloudFallback?: () => Promise<CapabilityInvokeResponseValue>;
}): Promise<CapabilityInvokeResponseValue> {
  const localRes = await invokeLocalCapability(input.request, input.options);
  if (localRes.ok) return localRes;

  const mode: RuntimeSecurityModeValue = input.request.securityMode ?? "local-only";
  const allowed = isCloudFallbackAllowed({
    securityMode: mode,
    cloudAuthorized: Boolean(input.request.cloudAuthorized),
  });

  if (!allowed) {
    if (mode === "local-only") {
      throw new LocalOnlyCloudForbiddenError(input.request.capability);
    }
    return localRes;
  }
  if (input.cloudFallback) {
    return input.cloudFallback();
  }
  return localRes;
}
