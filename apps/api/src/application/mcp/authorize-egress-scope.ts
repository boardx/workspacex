/**
 * `authorizeMcpEgressScope` — RT2-301 MCP 分层外联安全门禁（与第①层 `authorizeMcpScopeLayer1` 组合使用）。
 *
 * - 不替代、不绕过既有 MCP 三层授权（`authorize-layer1.ts` + `authorize-agent-discovery.ts`）。
 * - 依据 `packages/contracts/src/local-ai-runtime.ts` 单一事实源 `evaluateMcpEgressPolicy` 判定：
 *   1. `egressScope === "local"`：允许进入后续授权层（适用于本地文件/白板/SQLite 等无外联工具）；
 *   2. `egressScope === "network"`（或未显式声明，按 fail-closed 视为 `"network"`）：
 *      - `local-only` 模式下确定性拦截，返回 `MCP_EGRESS_BLOCKED_IN_LOCAL_ONLY`；
 *      - `hybrid-ai` 模式下未获得 `cloudAuthorized` 时确定性拦截，返回 `MCP_EGRESS_REQUIRES_CLOUD_AUTH`。
 */
import { localAiRuntime } from "@repo/contracts";

export interface AuthorizeMcpEgressInput {
  readonly serverId: string;
  readonly toolFullName: string;
  readonly egressScope?: localAiRuntime.McpEgressScopeValue;
  readonly securityMode: localAiRuntime.RuntimeSecurityModeValue;
  readonly cloudAuthorized: boolean;
}

export type AuthorizeMcpEgressResult =
  | {
      readonly allowed: true;
      readonly layer: "mcp-egress";
      readonly effectiveScope: localAiRuntime.McpEgressScopeValue;
    }
  | {
      readonly allowed: false;
      readonly layer: "mcp-egress";
      readonly effectiveScope: localAiRuntime.McpEgressScopeValue;
      readonly reason:
        | "MCP_EGRESS_BLOCKED_IN_LOCAL_ONLY"
        | "MCP_EGRESS_REQUIRES_CLOUD_AUTH";
      readonly detail: string;
    };

export function authorizeMcpEgressScope(
  input: AuthorizeMcpEgressInput,
): AuthorizeMcpEgressResult {
  const decision = localAiRuntime.evaluateMcpEgressPolicy({
    egressScope: input.egressScope,
    securityMode: input.securityMode,
    cloudAuthorized: input.cloudAuthorized,
  });

  if (decision.allowed) {
    return {
      allowed: true,
      layer: "mcp-egress",
      effectiveScope: decision.effectiveScope,
    };
  }

  return {
    allowed: false,
    layer: "mcp-egress",
    effectiveScope: decision.effectiveScope,
    reason: decision.reasonCode,
    detail: `${decision.detail} (server=${input.serverId}, tool=${input.toolFullName})`,
  };
}
