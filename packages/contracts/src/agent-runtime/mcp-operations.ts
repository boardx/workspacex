/**
 * MCP server registration, tool discovery, isolation, and security policy operations for the agent-runtime contract.
 */
import { z } from "zod";
import {
  DisableMode,
  ToolSideEffect,
  ToolAuthScope,
  checkToolScopeCap,
  checkToolScopeWithinServer,
  NEWLY_DISCOVERED_TOOL_DEFAULT_SCOPE,
  McpReviewStatus,
  McpConnectionStatus,
  McpReviewVerdict,
  SecurityPolicySwitchNo,
  PermissionLayer,
  McpServerRow,
  McpTool,
  McpDiscoveryResult,
  ReviewRecord,
  McpIsolationResult,
  SecurityPolicy,
} from "./schemas";

export const mcpOperations = {
  /* ───────────── B 组 · MCP（F52–F54 + F129–F131）───────────── */

  /**
   * UC-21.1 R3 步骤 1。
   * ⚠ 开关一为开时初始态恒为「待安全评审 ∧ 已隔离」（I-18）。
   * ⚠ E1：端点不可达或凭据无效 ⇒ **注册失败，不落半截记录**。
   * 🔴 **F131**：第三方源同时进入**隔离期**，`quarantineUntil` 由**组织参数**算出——
   *   本文件**不抄第二份 14**；`14` 是有出处的默认值（原型 `16,683,800`），落在参数侧。
   */
  registerMcpServer: {
    method: "POST",
    path: "/mcp-servers",
    in: z
      .object({
        name: z.string().min(1),
        /** ⚠ **必填**：「第三方·未审计」正是隔离的理由 */
        description: z.string().min(1),
        endpoint: z.string().min(1),
        /** ⚠ 只写不读（I-6） */
        credential: z.string().min(1),
        involvesCustomerData: z.boolean(),
        isEgress: z.boolean(),
        /** 🔴 F131：是否第三方源 —— 决定是否进入隔离期 */
        isThirdParty: z.boolean(),
      })
      .strict(),
    out: z
      .object({
        serverId: z.string(),
        reviewStatus: McpReviewStatus,
        connectionStatus: McpConnectionStatus,
        /** 🔴 F131：`null` = 非第三方源。⚠ 天数来自组织参数，不是常量 */
        quarantineUntil: z.string().nullable(),
      })
      .strict(),
    err: [
      "NOT_ORG_ADMIN",
      "MCP_SERVER_UNREACHABLE",
      "DEPENDENCY_UNAVAILABLE",
      "REQUEST_TIMEOUT",
    ] as const,
  },

  /**
   * 工具发现 / 重新发现。
   * ⚠ **新增工具默认不进任何已有白名单**（I-21，避免权限静默扩大），
   *   且 `authScope` 恒为 `未开放`（`NEWLY_DISCOVERED_TOOL_DEFAULT_SCOPE`）。
   * ⚠ 签名变更 ⇒ 引用条目转 `签名已变更需重新确认`，**确认前不可用**（I-22）。
   *
   * 🔴 **F130 落地条 ⑶ 的落点就在这里**：重新发现若使 `sideEffect` 变化，
   *   必须**当场**对该工具重跑 `checkToolScopeCap` 并收紧 `authScope`，
   *   结果进 `tightenedByCapRecheck`。⚠ 这条最容易漏——只在 `setToolAuthScope`
   *   一个入口校验，会留下「从只读那一侧走进来」的绕过路径。
   */
  discoverMcpTools: {
    method: "POST",
    path: "/mcp-servers/:serverId/discover",
    in: z.object({ serverId: z.string() }).strict(),
    out: McpDiscoveryResult,
    err: ["NOT_ORG_ADMIN", "MCP_SERVER_UNREACHABLE", "REQUEST_TIMEOUT"] as const,
  },

  /**
   * issue #1852 —— 第一条**说真实 MCP 协议**的发现路径（HTTP/SSE remote transport，官方
   * TypeScript SDK 的 `StreamableHTTPClientTransport`）。
   *
   * ⚠ 与 `discoverMcpTools` 的关系：那条操作假定服务器**已注册**（`serverId` 已知端点），
   *   本操作是**注册前**「填一个远程端点、当场连上去看看有什么工具」的动作——
   *   `registerMcpServer` 本身仍未接线（无持久化实现，见 `application/mcp/ports.ts` 头注），
   *   这条操作不替它决定隔离期/评审等治理字段，**只做发现**；`out` 复用同一个
   *   `McpDiscoveryResult`，不第二次声明这个形状。
   * ⚠ **本地子进程（stdio transport）不在这条操作的范围内**——`endpoint` 恒为一个
   *   `https://` URL，服务端只会发起出站 HTTP/SSE 连接，不执行任何命令行。
   * ⚠ `credential` 为 `null` 表示匿名连接；非空时作为 `Authorization: Bearer <credential>`
   *   请求头发给远程服务器——**只写不读**（I-6 同一条纪律），本操作的 `out` 里没有它的位置。
   */
  discoverRemoteMcpTools: {
    method: "POST",
    path: "/mcp-servers/discover-remote",
    in: z
      .object({
        serverId: z.string().min(1),
        endpoint: z.string().min(1),
        credential: z.string().min(1).nullable(),
      })
      .strict(),
    out: McpDiscoveryResult,
    err: [
      "NOT_ORG_ADMIN",
      "MCP_SERVER_UNREACHABLE",
      "REQUEST_TIMEOUT",
      /* ── 出站 SSRF 门（`domain/mcp/remote-endpoint-guard.ts`），字面量阶段 ── */
      "MCP_ENDPOINT_MALFORMED",
      "MCP_ENDPOINT_SCHEME_FORBIDDEN",
      "MCP_ENDPOINT_CREDENTIALS_FORBIDDEN",
      "MCP_ENDPOINT_HOST_NOT_PUBLIC",
      "MCP_ENDPOINT_FORBIDDEN_FOR_LOCAL_ORG",
    ] as const,
  },

  /**
   * 三层权限第 ① 层（**服务器级上限**）。
   * ⚠ 变更前**列出受影响的 agent 与进行中任务**；**收紧立即生效（含进行中任务）**；放宽亦留痕。
   * 🔴 I-29′：本值是**上限**，工具级只能更严；收紧服务器级时越界的工具级值必须一并被夹到上限。
   */
  setAuthScope: {
    method: "PUT",
    path: "/mcp-servers/:serverId/auth-scope",
    in: z
      .object({
        serverId: z.string(),
        authScope: ToolAuthScope,
        teamId: z.string().nullable(),
        expectedVersion: z.string(),
      })
      .strict(),
    out: z
      .object({
        serverId: z.string(),
        authScope: ToolAuthScope,
        affectedAgentIds: z.array(z.string()),
        affectedTaskIds: z.array(z.string()),
        /** 🔴 I-29′：因服务器级收紧而被夹到上限的工具级值 */
        clampedTools: z.array(
          z.object({ toolFullName: z.string(), toAuthScope: ToolAuthScope }).strict(),
        ),
      })
      .strict(),
    err: ["NOT_ORG_ADMIN", "VERSION_CHANGED"] as const,
  },

  /**
   * 🔴 **F129 / F130：逐工具授权范围**（原型 `16,684,300` 逐字 `逐工具授权 · 9 个`）。
   *
   * ⚠ 写路径上**必须**调用 `checkToolScopeCap`（I-28′）与 `checkToolScopeWithinServer`（I-29′）
   *   **两条门**，任一不过即拒。**不得只在前端置灰**——置灰挡不住直接打 API。
   * ⚠ 越界的失败码是**两个不同的码**：封顶越界 `TOOL_SCOPE_EXCEEDS_SIDE_EFFECT_CAP`，
   *   服务器上限越界 `TOOL_SCOPE_EXCEEDS_SERVER_SCOPE`。合并成一个码会让界面无法说清
   *   「是这个工具太危险，还是这台服务器本来就没开这么宽」。
   * ⚠ `需人工确认每次` 必然带一条**逐次确认记录**（谁 / 何时 / 批的是哪一次调用），
   *   否则「确认过」无法证明，I-27 的第三层就没有落点 —— 见 `authorizeToolCall.out.confirmationId`。
   */
  setToolAuthScope: {
    method: "PUT",
    path: "/mcp-tools/:toolFullName/auth-scope",
    in: z
      .object({
        toolFullName: z.string(),
        authScope: ToolAuthScope,
        expectedVersion: z.string(),
      })
      .strict(),
    out: McpTool,
    err: [
      "NOT_ORG_ADMIN",
      "TOOL_SCOPE_EXCEEDS_SIDE_EFFECT_CAP",
      "TOOL_SCOPE_EXCEEDS_SERVER_SCOPE",
      "MCP_SERVER_ISOLATED",
      "VERSION_CHANGED",
    ] as const,
  },

  /**
   * UC-21.2 放行评审。
   * ⚠ `放行` **必须同时设定 `authScope`**（I-25，不允许「已连接但范围未定」）。
   * ⚠ **已放行 ≠ 自动进白名单**——仍需能力维护者显式添加。
   * ⚠ A1：可**退回补充材料**，退回理由留痕。
   * 🔴 **F131：期满不自动开放** —— 到期只是让 `reviewStatus` 转 `已到期待复核` 并进待办；
   *   放行仍要人点，且放行时仍须设授权范围。断言要写它**没有**转成 `已放行`，
   *   不是只断言它「还是隔离」。
   */
  reviewMcpServer: {
    method: "POST",
    path: "/mcp-servers/:serverId/review",
    in: z
      .object({
        serverId: z.string(),
        verdict: McpReviewVerdict,
        reason: z.string().min(1),
        authScope: ToolAuthScope.nullable(),
        grantedToolIds: z.array(z.string()),
      })
      .strict(),
    out: ReviewRecord,
    err: [
      "WRONG_REVIEW_FUNCTION",
      "SELF_REVIEW_FORBIDDEN",
      "REVIEW_REASON_REQUIRED",
      "SCOPE_REQUIRED_ON_RELEASE",
      "AUDIT_IMMUTABLE",
    ] as const,
  },

  /** 重新隔离：interrupt请求停止本地调用，drain允许已准入调用结束。远端副作用无法据此确认撤销。 */
  reIsolateMcpServer: {
    method: "POST",
    path: "/mcp-servers/:serverId/isolate",
    in: z
      .object({ serverId: z.string(), mode: DisableMode, reason: z.string().min(1) })
      .strict(),
    out: McpIsolationResult,
    err: ["NOT_ORG_ADMIN", "REVIEW_REASON_REQUIRED"] as const,
  },

  getMcpIsolationStatus: {
    method: "GET",
    path: "/mcp-servers/:serverId/isolation-requests/:requestId",
    in: z.object({serverId:z.string(),requestId:z.string().uuid()}).strict(),
    out: McpIsolationResult,
    err: ["NOT_ORG_ADMIN", "NOT_FOUND"] as const,
  },

  /**
   * 四开关读。
   * ⚠ R9：策略服务不可用时按**最严**处理（视为全部隔离、全部需留痕），**不放行**——
   *   所以本操作的 err 里有 `DEPENDENCY_UNAVAILABLE`，而不是「读不到就给默认值」。
   */
  getSecurityPolicy: {
    method: "GET",
    path: "/security-policy",
    in: z.object({}).strict(),
    out: SecurityPolicy,
    err: ["NOT_ORG_ADMIN", "DEPENDENCY_UNAVAILABLE"] as const,
  },

  /**
   * 四开关写。
   * ⚠ O-19：开关 3 **任何路径都不可关**；开关 4 **phase-1 无打开入口，直调 API 亦被拒**
   *   —— 两者都返回 `POLICY_SWITCH_LOCKED`，这是 `SecurityPolicy` 里两个 `z.literal` 的运行期投影。
   * ⚠ 开关必须是**真控制而非展示**：每条都要有服务端执行点与**可验证的拒绝行为**。
   */
  setSecurityPolicy: {
    method: "PUT",
    path: "/security-policy",
    in: z
      .object({
        switchNo: SecurityPolicySwitchNo,
        enabled: z.boolean(),
        /** ⚠ 开关 1/2 需**二次确认**；缺 token 即拒 */
        confirmToken: z.string().nullable(),
      })
      .strict(),
    out: SecurityPolicy,
    err: ["NOT_ORG_ADMIN", "POLICY_SWITCH_LOCKED"] as const,
  },

  /**
   * 🔴 **三层权限求交的服务端判定点**（本束权限内核）。
   *
   * ⚠ `有效权限 = ① ∩ ② ∩ ③`，任一层收紧即生效，**下层不得放宽上层**（I-27 / O-23）。
   * ⚠ 拒绝时**必须可解释是哪一层**（`EFFECTIVE_PERMISSION_DENIED.detail.layer`）。
   * ⚠ **被调 agent 独立求交，不继承主调方**（I-47）。
   * ⚠ 拒绝一律计入**越权拦截计数**并进后台数据总览。
   * 🔴 **F130**：`需人工确认每次` 的工具，每次调用产生一条 `confirmationId`
   *   （谁 / 何时 / 批的是哪一次调用）——没有它，「确认过」无法证明。
   * 🔴 **F131**：隔离期内非平台组调用 ⇒ `MCP_SERVER_IN_QUARANTINE`；
   *   平台组调用**通过**且**全量留痕**（含被拒的尝试），不受开关二影响。
   */
  authorizeToolCall: {
    method: "POST",
    path: "/tool-calls/authorize",
    in: z
      .object({
        agentId: z.string(),
        agentVersion: z.string(),
        toolFullName: z.string(),
        taskId: z.string().nullable(),
        actorId: z.string(),
      })
      .strict(),
    out: z
      .object({
        allowed: z.literal(true),
        /** ⚠ 三层各自的授予事实都要出现——只回一个 boolean 时「凭什么能用」无法回答 */
        grantingLayers: z.array(PermissionLayer),
        /** 🔴 F130：`需人工确认每次` 时非空，其余为 null */
        confirmationId: z.string().nullable(),
      })
      .strict(),
    err: [
      "AUTH_SCOPE_DENIED",
      "MCP_SERVER_ISOLATED",
      "MCP_SERVER_IN_QUARANTINE",
      "MCP_SERVER_UNREACHABLE",
      "MCP_RATE_LIMITED",
      "TOOL_SIGNATURE_CHANGED",
      "EFFECTIVE_PERMISSION_DENIED",
      "TASK_PERMISSION_MISSING",
      "AGENT_CANNOT_DISCOVER_MCP",
      "PERMISSION_REVOKED_MIDWAY",
    ] as const,
  },

  /**
   * 第 ③ 层的**申请**接口。
   * ⚠ **授权动作由人在任务侧完成（`[去授权]`），agent 不能自行加。**
   * ⚠ 权限包的**实现**属 00-core / 11-board（X-1），本束只暴露申请接口。
   */
  requestTaskPermissionGrant: {
    method: "POST",
    path: "/task-permission-grants",
    in: z
      .object({
        taskId: z.string(),
        toolFullName: z.string(),
        requestedByAgentId: z.string(),
        reason: z.string().min(1),
      })
      .strict(),
    out: z.object({ requestId: z.string(), state: z.literal("pending-human") }).strict(),
    err: ["TASK_PERMISSION_MISSING", "ROLE_INSUFFICIENT"] as const,
  },

  /**
   * MCP 服务器清单。
   * ⚠ 三字段各自独立返回，**不因界面合并展示而丢失任一维度**（I-17）。
   * ⚠ 清单为空 ⇒ 真实空态，**不预置示例服务器**。
   * ⚠ 工具调用量区块 phase-1 留空（D-07），**不得造数** —— 所以这里根本没有该字段。
   */
  listMcpServers: {
    method: "GET",
    path: "/mcp-servers",
    in: z
      .object({
        connectionStatus: McpConnectionStatus.nullable(),
        authScope: ToolAuthScope.nullable(),
        reviewStatus: McpReviewStatus.nullable(),
      })
      .strict(),
    out: z.array(McpServerRow),
    err: ["ROLE_INSUFFICIENT"] as const,
  },

  /** 工具清单。⚠ 全名恒为 `mcp:<服务器>.<工具>`（I-20） */
  listMcpTools: {
    method: "GET",
    path: "/mcp-tools",
    in: z
      .object({ serverId: z.string().nullable(), sideEffect: ToolSideEffect.nullable() })
      .strict(),
    out: z.array(McpTool),
    err: ["ROLE_INSUFFICIENT"] as const,
  },
} as const;
