/**
 * Thread AI team orchestration, private chat, tool call recording, approvals, audit timeline, anomaly, and replay operations.
 */
import { z } from "zod";
import {
  PermissionLayer,
  LoadRuleTriggerEvent,
  CallChainApprovalState,
  ApprovalAction,
  AuditEntryType,
  AnomalySeverity,
  SkillMount,
  AgentPresence,
  ToolCallRecord,
  Anomaly,
} from "./schemas";

export const runtimeAuditOperations = {
  /**
   * UC-4.2 阶段三：状态事件 → 载入求值。
   * ⚠ **幂等**（I-35）：同一事件重复投递不重复载入、计数不翻倍。
   * ⚠ 命中多条时**取前 4 个**，被裁剪的进 `prunedByPriority` **可查**（I-37，不得静默丢弃）。
   * ⚠ 触发条件**只能引用 `agendaSegmentId`**（I-36 / D-03a）——
   *   写 `designFacetId` 或 `methodStageId` 是 D-03a 明令禁止的。
   * ⚠ E2：规则引用的 agent 已不在 `运行中` ⇒ **跳过并明确提示**，**不静默降级为别的 agent**。
   */
  evaluateLoadRules: {
    method: "POST",
    path: "/threads/:threadId/load-rules/evaluate",
    in: z
      .object({
        threadId: z.string(),
        event: LoadRuleTriggerEvent,
        agendaSegmentId: z.string(),
        idempotencyKey: z.string(),
      })
      .strict(),
    out: z
      .object({
        roster: z.array(AgentPresence),
        loadedBecause: z.array(
          z
            .object({
              agentId: z.string(),
              triggerEvent: LoadRuleTriggerEvent,
              matchedRuleId: z.string(),
            })
            .strict(),
        ),
        /** ⚠ 被裁剪的**必须可查**，不得静默丢弃（I-37） */
        prunedByPriority: z.array(
          z.object({ agentId: z.string(), ruleId: z.string() }).strict(),
        ),
        nextSegmentPreview: z.array(z.string()),
        /** ⚠ E2：被跳过的规则要**明确提示**，不静默换人 */
        skippedNotRunning: z.array(z.string()),
      })
      .strict(),
    err: ["AGENT_DEPENDENCY_FAILED", "DEPENDENCY_UNAVAILABLE"] as const,
  },

  /**
   * 线程级 AI 团队投影。
   * ⚠ **`rosterCount` 与 `presentCount` 是两个字段，接口不得混用同一个键**（I-34）。
   * ⚠ E8：实时通道不可用 ⇒ 降级为轮询并返回 `stale`，前端**必须显示「非实时」与最后更新时间**，
   *   **不得让引导师以为团队已切换**。
   */
  getThreadAiTeam: {
    method: "GET",
    path: "/threads/:threadId/ai-team",
    in: z.object({ threadId: z.string() }).strict(),
    out: z
      .object({
        roster: z.array(AgentPresence),
        rosterCount: z.number().int().nonnegative(),
        presentCount: z.number().int().nonnegative(),
        /** null = 实时。非 null ⇒ 前端**必须**显示「非实时」与该时刻 */
        staleSince: z.string().nullable(),
      })
      .strict(),
    err: ["ROLE_INSUFFICIENT"] as const,
  },

  /**
   * `[编制]` / 加入 / 静音 / 复位。
   * ⚠ 手工编制**覆盖**本轮规则求值结果，直到下一次状态变化或引导师复位。
   * ⚠ **冲突优先级与失效时机 [待定]**（domain ⑫）→ `KNOWN_CONTRACT_GAPS.AR8`。
   */
  composeThreadTeam: {
    method: "POST",
    path: "/threads/:threadId/ai-team",
    in: z
      .object({
        threadId: z.string(),
        add: z.array(z.string()),
        remove: z.array(z.string()),
        muteAllProactive: z.boolean(),
        reset: z.boolean(),
      })
      .strict(),
    out: z
      .object({
        roster: z.array(AgentPresence),
        rosterCount: z.number().int().nonnegative(),
        presentCount: z.number().int().nonnegative(),
      })
      .strict(),
    err: [
      "ROLE_INSUFFICIENT",
      "AGENT_NOT_FOUND",
      "AGENT_DISABLED",
      "AGENT_MARKET_NOT_AVAILABLE",
    ] as const,
  },

  /**
   * 项目级三开关（读）。
   * ⚠ `有效值 = 组织/agent ∩ 项目 ∩ 画布/线程`，**下层只能更严**（O-23），**服务端求交**。
   * ⚠ **默认值不在本契约里**——三项的默认值出处曾被伪造（F58），现登记在
   *   `thresholds.ts` 的 `projectAiDefault*`（`known: false`）。取值抛错，而不是给一个
   *   从未被裁决的 `false`。
   */
  getProjectAiPermissions: {
    method: "GET",
    path: "/projects/:projectId/ai-permissions",
    in: z.object({ projectId: z.string() }).strict(),
    out: z
      .object({
        /** 项目层的显式设置。null = **本层未设置**，取上层值——与「设置为关」是两件事 */
        facilitatorProposesConvergence: z.boolean().nullable(),
        liveTranscription: z.boolean().nullable(),
        aiWritesOnCanvas: z.boolean().nullable(),
        /** 三粒度求交后的**有效值**（服务端算）。⚠ 前端不得自行合成 */
        effective: z
          .object({
            facilitatorProposesConvergence: z.boolean(),
            liveTranscription: z.boolean(),
            aiWritesOnCanvas: z.boolean(),
          })
          .strict(),
      })
      .strict(),
    err: ["ROLE_INSUFFICIENT"] as const,
  },

  /**
   * 项目级三开关（写）。
   * ⚠ 协同引导师变更须由**主持人确认**（它改变全场 AI 行为边界）。
   * ⚠ 变更须留痕且**对项目成员可见**（谁在何时关了什么）。
   * ⚠ A5：某项被关闭时，依赖它的 agent/skill 在编制列表里标为「本场已关闭」并说明去哪里开，
   *   **不静默不工作**。
   */
  setProjectAiPermissions: {
    method: "PATCH",
    path: "/projects/:projectId/ai-permissions",
    in: z
      .object({
        projectId: z.string(),
        patch: z
          .object({
            facilitatorProposesConvergence: z.boolean().optional(),
            liveTranscription: z.boolean().optional(),
            aiWritesOnCanvas: z.boolean().optional(),
          })
          .strict(),
        expectedVersion: z.string(),
      })
      .strict(),
    out: z
      .object({
        effective: z
          .object({
            facilitatorProposesConvergence: z.boolean(),
            liveTranscription: z.boolean(),
            aiWritesOnCanvas: z.boolean(),
          })
          .strict(),
        /** A5：因本次关闭而受限的能力，界面据此标「本场已关闭」 */
        disabledCapabilities: z.array(z.string()),
      })
      .strict(),
    err: ["ROLE_INSUFFICIENT", "VERSION_CHANGED"] as const,
  },

  /**
   * 改派路由 —— **建议**。
   * ⚠ 判据是**三层权限求交后的授权集**比对（不是模糊匹配）。
   * ⚠ 理由**必须写出具体授权名**，不得只说「更合适」。
   * ⚠ R9：建议的生成**不得泄露当前用户无权知晓的授权信息**——
   *   只说「它有行业数据库授权」，不列出具体工具与凭据。
   * ⚠ 行业数据库 MCP 置为已隔离后，该建议**不再出现**（所以它读的是活的授权集，不是缓存）。
   * ⚠ **组员是否能看到改派提示 [待定]** → `KNOWN_CONTRACT_GAPS.AR8`。
   */
  suggestRedispatch: {
    method: "GET",
    path: "/threads/:threadId/messages/:messageId/redispatch-suggestion",
    in: z.object({ threadId: z.string(), messageId: z.string() }).strict(),
    out: z
      .object({
        /** null = 无建议（**正常空态**，不是失败） */
        suggestedAgentId: z.string().nullable(),
        /** ⚠ 具体授权名，例如「行业数据库授权」；null 当且仅当无建议 */
        reasonAuthorityName: z.string().nullable(),
      })
      .strict(),
    err: ["ROLE_INSUFFICIENT", "AGENT_NOT_FOUND"] as const,
  },

  /** ⚠ **改派是建议，必须人点 `[改派]`**；`[×]` 可忽略——所以 `accept` 是入参不是推断 */
  applyRedispatch: {
    method: "POST",
    path: "/threads/:threadId/messages/:messageId/redispatch",
    in: z
      .object({ threadId: z.string(), messageId: z.string(), accept: z.boolean() })
      .strict(),
    out: z.object({ applied: z.boolean(), newAgentId: z.string().nullable() }).strict(),
    err: ["ROLE_INSUFFICIENT", "AGENT_NOT_FOUND"] as const,
  },

  /**
   * UC-4.3 开私聊。
   * ⚠ **私聊不构成提权**（I-40）：三层权限 + 项目级 AI 权限同样生效；高风险动作照样弹批准卡。
   * ⚠ **对话不进主线程**（I-39）：不进消息流、转录、洞察、产物，也不计入线程消息数与在场编制。
   * ⚠ **归项目层**（O-24），入口/面板**必须明示**「本对话属于本项目，可被审计」（I-41）。
   * ⚠ 观察者**无私聊入口且接口拒绝**；组员需引导师**逐场**开启。
   */
  openPrivateChat: {
    method: "POST",
    path: "/threads/:threadId/private-chats",
    in: z.object({ threadId: z.string(), agentId: z.string() }).strict(),
    out: z
      .object({
        chatId: z.string(),
        agentVersion: z.string(),
        skillMounts: z.array(SkillMount),
        presence: z.enum(["在场", "静音", "跑批中", "依赖失败"]),
        modelId: z.string(),
        /** 非 null ⇒ 界面必须标注「降级运行 · <模型>」，**不静默** */
        degradedBadge: z.string().nullable(),
        /** ⚠ 逐字文案，**入口/面板必须明示**（I-41 的义务侧） */
        auditNotice: z.literal("本对话属于本项目，可被审计"),
      })
      .strict(),
    err: [
      "AGENT_NOT_FOUND",
      "PRIVATE_CHAT_DISABLED",
      "ROLE_INSUFFICIENT",
      "AGENT_DEPENDENCY_FAILED",
      "EFFECTIVE_PERMISSION_DENIED",
      "NO_LOCAL_MODEL_AVAILABLE",
    ] as const,
  },

  /**
   * 私聊发言。
   * ⚠ E1：agent 在私聊中被换出编制 ⇒ **私聊不中断**，但提示「它已不在本线程在场名单里」。
   * ⚠ E2：依赖失败 ⇒ **明确失败或明确降级并标注**，**不静默换模型、不静默跳过工具调用**。
   */
  postPrivateMessage: {
    method: "POST",
    path: "/private-chats/:chatId/messages",
    in: z.object({ chatId: z.string(), text: z.string().min(1) }).strict(),
    out: z
      .object({
        messageId: z.string(),
        toolCalls: z.array(ToolCallRecord),
        /** E1：非 null 时界面显示该提示，**但对话不中断** */
        notice: z.string().nullable(),
      })
      .strict(),
    err: [
      "AGENT_DEPENDENCY_FAILED",
      "EFFECTIVE_PERMISSION_DENIED",
      "PRIVATE_CHAT_DISABLED",
      "DEPENDENCY_UNAVAILABLE",
    ] as const,
  },

  /**
   * 转出结论到主线程。
   * ⚠ 转出内容在主线程中仍标识为**机器产出**，并可点回私聊原文（受权限约束）。
   * ⚠ **转出后是否允许撤回 [待定]** → `KNOWN_CONTRACT_GAPS.AR8`。
   */
  transferConclusionToThread: {
    method: "POST",
    path: "/private-chats/:chatId/transfer",
    in: z
      .object({ chatId: z.string(), messageId: z.string(), targetThreadId: z.string() })
      .strict(),
    out: z
      .object({
        threadMessageId: z.string(),
        /** ⚠ 六项**缺一即 `TRANSFER_PROVENANCE_INCOMPLETE`**（I-42），不是「尽量带上」 */
        provenance: z
          .object({
            agentId: z.string(),
            agentVersion: z.string(),
            skillId: z.string().nullable(),
            skillVersion: z.number().int().positive().nullable(),
            at: z.string(),
            dataSources: z.array(z.string()),
          })
          .strict(),
      })
      .strict(),
    err: [
      "TRANSFER_TARGET_READONLY",
      "TRANSFER_PROVENANCE_INCOMPLETE",
      "ROLE_INSUFFICIENT",
    ] as const,
  },

  /** 组员私聊逐场开关（O-24）。⚠ **逐场生效，不跨场继承** */
  setMemberPrivateChatSwitch: {
    method: "PUT",
    path: "/projects/:projectId/member-private-chat",
    in: z.object({ projectId: z.string(), enabled: z.boolean() }).strict(),
    out: z
      .object({ enabled: z.boolean(), scope: z.literal("this-session-only") })
      .strict(),
    err: ["ROLE_INSUFFICIENT"] as const,
  },

  /**
   * UC-4.4 阶段一：**tool-call 四要素写入**。
   * ⚠ **硬前置：写入失败 ⇒ 该次工具调用必须失败**（I-44）。
   *   **不允许「调用成功但没留痕」**——审计是硬前置，不是旁路。
   * ⚠ 落 `provenance_events`（**append-only**，I-45）；写入属**持久任务系统**侧
   *   （不可丢、可重放），**不得挂在 LangGraph 图上**。
   * ⚠ 缺 `agentVersion`/`skillVersion`/`modelId`/`permissionSnapshot` 任一项即审计不完整（I-48）——
   *   **校验拒绝写入，而非静默补空**（所以这些字段在 in 里不是 optional）。
   */
  recordToolCall: {
    method: "POST",
    path: "/tool-calls",
    in: z
      .object({
        callId: z.string(),
        signature: z.string(),
        params: z.string(),
        hitCount: z.number().int().nonnegative(),
        runState: z.enum(["成功", "失败", "被拒", "试跑"]),
        durationMs: z.number().int().nonnegative(),
        tokens: z.number().int().nonnegative(),
        callerAgentId: z.string(),
        agentVersion: z.string(),
        skillVersion: z.string().nullable(),
        modelId: z.string(),
        permissionSnapshot: z.string(),
        grantingLayer: PermissionLayer.nullable(),
        messageId: z.string(),
        threadId: z.string(),
        projectId: z.string(),
      })
      .strict(),
    out: z.object({ recordId: z.string() }).strict(),
    err: ["PROVENANCE_WRITE_FAILED"] as const,
  },

  /**
   * 消息级摘要（[原型]「思考了 8.2 秒 · 4 步」「工具调用 · 3 ｜ 读了 64 条 · 12.4k token」）。
   * ⚠ R9：tool-call 记录数比审计条目**高一到两个数量级**，必须分页/增量加载，
   *   **禁止一次加载整个项目历史**——所以 `calls` 带游标。
   */
  getMessageToolSummary: {
    method: "GET",
    path: "/messages/:messageId/tool-summary",
    in: z.object({ messageId: z.string(), cursor: z.string().nullable() }).strict(),
    out: z
      .object({
        thinkSeconds: z.number().nonnegative(),
        steps: z.number().int().nonnegative(),
        toolCallCount: z.number().int().nonnegative(),
        readItems: z.number().int().nonnegative(),
        tokens: z.number().int().nonnegative(),
        calls: z.array(ToolCallRecord),
        nextCursor: z.string().nullable(),
      })
      .strict(),
    err: ["ROLE_INSUFFICIENT"] as const,
  },

  /**
   * agent 互调。
   * ⚠ **深度上限 2**（O-36）；深度 3 **在第 3 层被终止**并留痕（I-46）。
   * ⚠ **被调方不继承主调方权限**——独立按三层权限求交（I-47）。
   * ⚠ E4：被调 agent 已不在 `运行中` 或权限不覆盖 ⇒ 调用被拒并留痕，
   *   主调方**明确失败，不静默换 agent**。
   * ⚠ 未获批准即终止的调用链**同样留痕**（`已拒绝` / `已取消`）。
   */
  recordCallChainHop: {
    method: "POST",
    path: "/call-chains/hops",
    in: z
      .object({
        callerAgentId: z.string(),
        calleeAgentId: z.string(),
        taskName: z.string(),
        depth: z.number().int().positive(),
        tokens: z.number().int().nonnegative(),
      })
      .strict(),
    out: z
      .object({ chainId: z.string(), approvalState: CallChainApprovalState })
      .strict(),
    err: [
      "CALL_DEPTH_EXCEEDED",
      "EFFECTIVE_PERMISSION_DENIED",
      "AGENT_DISABLED",
      "PROVENANCE_WRITE_FAILED",
    ] as const,
  },

  /**
   * 批准卡三个出口。
   * ⚠ **`[改]` 面板在含机密时只列自托管候选**；提交闭源模型 ⇒ `CONFIDENTIAL_ROUTE_VIOLATION`。
   * ⚠ 批准人**不能改变路由结果**，只能批准或取消（R5）——`patch` 里因此**没有** `selectedModelId`
   *   这种能覆盖路由的字段，`modelId` 只在候选集内取值且仍要过 `routeModelCall`。
   * ⚠ 高影响操作的 HITL 用 LangGraph 动态 `interrupt()`，**checkpoint 必须落库，
   *   节点恢复时副作用必须幂等**。
   */
  decideApproval: {
    method: "POST",
    path: "/call-chains/:chainId/approval",
    in: z
      .object({
        chainId: z.string(),
        action: ApprovalAction,
        patch: z
          .object({
            modelId: z.string().optional(),
            tokenBudget: z.number().int().positive().optional(),
          })
          .strict(),
      })
      .strict(),
    out: z
      .object({
        state: CallChainApprovalState,
        /** 批准后转后台任务（[原型]「约 6 分钟回到本线程」`[看任务队列]`） */
        backgroundTaskId: z.string().nullable(),
      })
      .strict(),
    err: [
      "CONFIDENTIAL_ROUTE_VIOLATION",
      "NO_LOCAL_MODEL_AVAILABLE",
      "ROLE_INSUFFICIENT",
      "VERSION_CHANGED",
    ] as const,
  },

  /**
   * 项目级审计时间线（**已存在的屏，别搬走**）。
   * ⚠ **四类事件同一条时间线，不可删除**（I-51）。任何删除/修改请求一律被拒并记安全审计。
   * ⚠ 无数据 ⇒ 真实空态与原因，**不生成示例条目**。
   */
  queryAuditTimeline: {
    method: "GET",
    path: "/projects/:projectId/audit",
    in: z
      .object({
        projectId: z.string(),
        types: z.array(AuditEntryType),
        agentId: z.string().nullable(),
        elevated: z.boolean().nullable(),
        approved: z.boolean().nullable(),
        since: z.string().nullable(),
        until: z.string().nullable(),
        cursor: z.string().nullable(),
      })
      .strict(),
    out: z
      .object({
        entries: z.array(
          z
            .object({
              entryId: z.string(),
              type: AuditEntryType,
              at: z.string(),
              actorId: z.string(),
              summary: z.string(),
              elevated: z.boolean(),
            })
            .strict(),
        ),
        counts: z
          .object({
            all: z.number().int().nonnegative(),
            roleChange: z.number().int().nonnegative(),
            version: z.number().int().nonnegative(),
            agentCall: z.number().int().nonnegative(),
            decision: z.number().int().nonnegative(),
          })
          .strict(),
        nextCursor: z.string().nullable(),
      })
      .strict(),
    err: ["ROLE_INSUFFICIENT", "AUDIT_IMMUTABLE"] as const,
  },

  /** ⚠ 导出内容**与界面一致、可复现**；大批量转异步并给回执，**不阻塞页面** */
  exportAudit: {
    method: "POST",
    path: "/projects/:projectId/audit/export",
    in: z.object({ projectId: z.string(), format: z.enum(["csv", "json"]) }).strict(),
    out: z
      .object({
        /** 二选一：小批量直接给下载地址，大批量给异步任务号 */
        downloadUrl: z.string().nullable(),
        asyncTaskId: z.string().nullable(),
      })
      .strict(),
    err: ["ROLE_INSUFFICIENT", "EXPORT_TOO_LARGE"] as const,
  },

  /**
   * 审计条目下钻。
   * ⚠ A3：**参数含敏感值时默认脱敏展示**，有权者展开原值，**展开动作本身留痕**（D-16）。
   * ⚠ A4：私聊中的工具调用同样进本时间线，但审计**只暴露调用元数据，不暴露私聊正文**。
   * ⚠ **「被采纳 / 被忽略」的判定方式 [待定]** → `KNOWN_CONTRACT_GAPS.AR9`；
   *   本文件仍返回两个数组，因为空数组与「这个问题没答案」是两件事——
   *   判据定下来之前它们恒为 `[]`，而不是被悄悄用相似度填满。
   */
  drillDownAuditEntry: {
    method: "GET",
    path: "/audit/entries/:entryId",
    in: z.object({ entryId: z.string() }).strict(),
    out: z
      .object({
        input: z.string(),
        contextPackId: z.string(),
        injectedSkills: z.array(SkillMount),
        toolCalls: z.array(ToolCallRecord),
        callChain: z.array(
          z
            .object({ chainId: z.string(), depth: z.number().int(), calleeAgentId: z.string() })
            .strict(),
        ),
        approvals: z.array(
          z.object({ chainId: z.string(), state: CallChainApprovalState }).strict(),
        ),
        adopted: z.array(z.string()),
        ignored: z.array(z.string()),
        /** A3：true ⇒ 当前返回的是脱敏值，展开需另一次带审计的请求 */
        redacted: z.boolean(),
      })
      .strict(),
    err: ["ROLE_INSUFFICIENT", "AGENT_NOT_FOUND"] as const,
  },

  /**
   * 组织级跨项目检索（D-34，**屏尚未建**）。
   * ⚠ **D-18：管理员读项目内容须写审计日志且对项目负责人可见**——
   *   管理员的**每次审计访问本身也是审计事件**（所以 out 带 `accessAuditId`）。
   * ⚠ 个人层只见计数（管理员权力边界在本束**不放宽**）。
   */
  queryOrgAudit: {
    method: "GET",
    path: "/org-audit",
    in: z
      .object({
        projectId: z.string().nullable(),
        actorId: z.string().nullable(),
        since: z.string().nullable(),
        until: z.string().nullable(),
        cursor: z.string().nullable(),
      })
      .strict(),
    out: z
      .object({
        entries: z.array(
          z
            .object({
              entryId: z.string(),
              projectId: z.string(),
              type: AuditEntryType,
              at: z.string(),
              actorId: z.string(),
            })
            .strict(),
        ),
        nextCursor: z.string().nullable(),
        /** ⚠ D-18：本次访问自身的审计事件 id，**对项目负责人可见** */
        accessAuditId: z.string(),
      })
      .strict(),
    err: ["NOT_ORG_ADMIN", "EXPORT_TOO_LARGE"] as const,
  },

  /**
   * 异常检测清单。
   * ⚠ **额度异常判据 = 24 小时滚动窗口均值的 10 倍**（O-36），**不是绝对阈值**；
   *   命中即**自动限速**（系统动作，**不等人**）。
   * ⚠ **越权调用必须拦截并计数**，不是仅记录。
   * ⚠ D-07 边界：**异常检测所需实时用量判据保留**，面向展示的统计报表不做。
   */
  listAnomalies: {
    method: "GET",
    path: "/anomalies",
    in: z
      .object({ severity: AnomalySeverity.nullable(), handled: z.boolean().nullable() })
      .strict(),
    out: z.array(Anomaly),
    err: ["NOT_ORG_ADMIN"] as const,
  },

  /**
   * `[标记为正常]`。
   * ⚠ 须**填理由**，解除限速，观察期内同类行为不再重复告警。
   * ⚠ 限速与拦截**本身是审计事件，且对当事人可见**（被审计对象本人应能看到针对自己的告警与理由）。
   */
  markAnomalyNormal: {
    method: "POST",
    path: "/anomalies/:anomalyId/mark-normal",
    in: z.object({ anomalyId: z.string(), reason: z.string().min(1) }).strict(),
    out: z.object({ rateLimitReleased: z.literal(true) }).strict(),
    err: ["NOT_ORG_ADMIN", "REVIEW_REASON_REQUIRED"] as const,
  },

  /**
   * 架构 P4：agent run 四件套可重放。
   * ⚠ AC1「**当时的输入**」就是那次 run 的 Context Pack，**必须可重放**（I-49，跨 phase-00）。
   * ⚠ `retrievalReasons` / `omissions` / `permissionDecisionId` 使
   *   「为什么读到这条」「少读了什么」「凭什么能看」三问可回答。
   *   ⚠ 三者**引用 `context-pack` 束的形状**，本束不抄一份（所以这里只带 id 与计数，
   *   完整结构从 `contextPack.getContextPack` 取）。
   */
  replayAgentRun: {
    method: "GET",
    path: "/agent-runs/:runId/replay",
    in: z.object({ runId: z.string() }).strict(),
    out: z
      .object({
        plan: z.string(),
        steps: z.array(z.object({ ordinal: z.number().int(), text: z.string() }).strict()),
        checkpoints: z.array(z.string()),
        contextPack: z
          .object({
            contextPackId: z.string(),
            itemCount: z.number().int().nonnegative(),
            anchorCount: z.number().int().nonnegative(),
            /** ⚠ 「少读了什么」必须可读；0 与「没记录」是两件事，故为计数不是布尔 */
            omissionCount: z.number().int().nonnegative(),
            permissionDecisionId: z.string(),
          })
          .strict(),
      })
      .strict(),
    err: ["AGENT_NOT_FOUND", "DEPENDENCY_UNAVAILABLE"] as const,
  },
} as const;
