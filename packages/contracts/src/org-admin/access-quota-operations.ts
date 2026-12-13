/**
 * Role views, temporary access grants, access logs, device sessions, token quotas, usage reports, and limit rule operations.
 */
import { z } from "zod";
import { OrgRole, PermissionDecision, ProjectRole } from "../identity";
import {
  UsageStatWindow,
  LimitScopeKind,
  LimitWindowKind,
  LimitAction,
  StageTerminationKind,
  AdminAccessLogEntry,
} from "./schemas";

export const accessQuotaOperations = {
  /* ══ 四、角色可见性与管理员边界（UC-1.4）══════════════════════ */

  /**
   * `RenderRoleView` —— 同一套屏按项目角色裁剪
   *
   * ⚠ **本操作不抛错**（usecases.md 逐字）：无权限时返回 `allowed=false` 的
   *   `PermissionDecision`——沿用 identity 束的取向，**鉴权结果是可解释的数据不是异常**。
   *   ⇒ `err` 是空数组。这不是「作者没想过失败模式」，是这条设计本身。
   * ⚠ **越权字段在响应体中键不存在**（I-27），不是置空、不是前端隐藏。
   *   ⇒ `visibleBlocks` / `actionEndpoints` 是**白名单数组**而不是带 `visible` 布尔的全集。
   * ⚠ 观察者的 `actionEndpoints` **恒为空集**（I-26）。
   * ⚠ `roleBanner` 同时显示两层身份「顾问 · 能源组 ｜ 本项目：组长 · 第 2 组」——
   *   **原型未画，需补**（签核第 ① 件的待补项）。
   */
  renderRoleView: {
    method: "GET",
    path: "/projects/:projectId/role-view",
    in: z.object({ projectId: z.string(), orgId: z.string(), screen: z.string() }).strict(),
    out: z
      .object({
        /** 四种角色**同一套**骨架——裁剪的是块与端点，不是屏 */
        skeleton: z.object({ screen: z.string(), slots: z.array(z.string()) }).strict(),
        visibleBlocks: z.array(z.string()),
        actionEndpoints: z.array(z.string()),
        roleBanner: z
          .object({
            orgRole: OrgRole.nullable(),
            teamName: z.string().nullable(),
            projectRole: ProjectRole.nullable(),
            groupLabel: z.string().nullable(),
          })
          .strict(),
        decision: PermissionDecision,
      })
      .strict(),
    err: [] as const,
  },

  /**
   * `PreviewAsRole` —— 视角切换器
   *
   * 🔴 **切换视角不改数据，只改可见范围**（I-30）：
   *   · **不得因此获得任何超出真实角色的读权**
   *   · **不得以被预览角色的身份写入** —— 预览态下全部写端点返回 `PROJECT_ROLE_INSUFFICIENT`
   *   · 预览动作本身留痕
   * ⚠ 第二条是最容易漏的：一个「只改前端渲染」的实现在读侧全绿，
   *   而写侧会真的以引导师身份写下去。
   */
  previewAsRole: {
    method: "GET",
    path: "/projects/:projectId/role-view/preview",
    in: z.object({ projectId: z.string(), asRole: ProjectRole }).strict(),
    out: z
      .object({
        skeleton: z.object({ screen: z.string(), slots: z.array(z.string()) }).strict(),
        visibleBlocks: z.array(z.string()),
        /** ⚠ 预览态下这里可以非空（被预览角色看得见按钮），但**调用它们必拒** */
        actionEndpoints: z.array(z.string()),
        previewing: z.literal(true),
        exitTo: z.string(),
        auditEventId: z.string(),
      })
      .strict(),
    err: ["PROJECT_ROLE_INSUFFICIENT", "AUTH_SERVICE_UNAVAILABLE"] as const,
  },

  /**
   * `GrantTemporaryAccess` —— 临时提权，按议程环节自动失效
   *
   * ⚠ 失效条件是**流程节点不是时间点**（I-28）。写成 `expiresAt: timestamp` 就错了：
   *   环节被提前结束时时间戳还没到，权限还在。
   * ⚠ 授予、每次使用、失效**三个时刻**都写审计；失效事件通知授予人。
   */
  grantTemporaryAccess: {
    method: "POST",
    path: "/projects/:projectId/temporary-access",
    in: z
      .object({
        projectId: z.string(),
        subjectId: z.string(),
        object: z.object({ kind: z.string(), id: z.string() }).strict(),
        /** ⚠ **环节 id 不是时间戳**——这是本用例的核心形状 */
        expiresAtStageId: z.string(),
      })
      .strict(),
    out: z.object({ grantId: z.string(), auditEventId: z.string() }).strict(),
    err: [
      "PROJECT_ROLE_INSUFFICIENT",
      "STAGE_GRANT_EXPIRED",
      "VERSION_CHANGED",
      "AUTH_SERVICE_UNAVAILABLE",
    ] as const,
  },

  /**
   * `ExpireTemporaryAccess` —— **服务端在环节状态机变更时主动收回**
   *
   * 🔴 **不得依赖前端或定时轮询兜底**（I-28）。这是一个由 `StageEventSource`
   *   驱动的入站操作，不是用户动作。
   * ⚠ **四种终止方式各一条断言**：`completed` / `skipped` / `merged` / `early-ended`。
   *   只测第一种会漏掉三条路径，而后三条正是「非正常结束」——权限最该被收回的时候。
   * ⚠ 反向断言同样必须写：**环节仍进行时该权限有效**。
   *   没有它，一个「从不授权」的实现在四条正向断言下全绿。
   */
  expireTemporaryAccess: {
    method: "POST",
    path: "/projects/:projectId/temporary-access/expire",
    in: z.object({ projectId: z.string(), stageId: z.string(), terminationKind: StageTerminationKind }).strict(),
    out: z
      .object({ expiredGrantIds: z.array(z.string()), auditEventIds: z.array(z.string()) })
      .strict(),
    err: ["PROJECT_ROLE_INSUFFICIENT", "STAGE_GRANT_EXPIRED", "VERSION_CHANGED", "AUTH_SERVICE_UNAVAILABLE"] as const,
  },

  /**
   * `RecordAdminProjectAccess` —— 管理员权力边界（D-18）
   *
   * 🔴 **这条的断言方向被 O-04 反转过一次。照旧稿写 `expect(403)` 会写出方向错误的绿灯。**
   *   · `purpose: "audit"` ⇒ **放行 + 留痕**（本操作返回 200 与 `logId`）
   *   · `purpose: "work"`（管理员在无项目角色的项目里做常规内容读取）⇒ `ADMIN_NOT_SUPERUSER`
   *   两条都要断言。只断言后者，那条审计读取路径可以从来没被实现过而测试全绿。
   * ⚠ 管理员每次项目层读取产生**恰好一条**日志，且该条**同时**对项目负责人与管理员本人可见
   *   （I-29）——三方查询查到的是**同一条**，不是三份副本。
   */
  recordAdminProjectAccess: {
    method: "POST",
    path: "/projects/:projectId/admin-access-log",
    in: z
      .object({ projectId: z.string(), objectRef: z.string(), purpose: z.enum(["work", "audit"]) })
      .strict(),
    out: z.object({ logId: z.string() }).strict(),
    err: ["ADMIN_NOT_SUPERUSER", "NO_PROJECT_ROLE", "AUTH_SERVICE_UNAVAILABLE"] as const,
  },

  /** `ListMyAccessLog` —— 管理员看自己读过谁。⚠ 与下一个操作查到的是同一批行 */
  listMyAccessLog: {
    method: "GET",
    path: "/admin-access-log/mine",
    in: z.object({}).strict(),
    out: z.object({ entries: z.array(AdminAccessLogEntry) }).strict(),
    err: ["NO_ORG_MEMBERSHIP", "AUTH_SERVICE_UNAVAILABLE"] as const,
  },

  /**
   * `ListProjectAccessLog` —— 「谁读过我的项目」
   *
   * ⚠ 调用者是该项目的**项目负责人**。
   * ⚠ **原型未画，需补**（uc-1-4 R8）——签核第 ① 件的待补项，不是本文件能补的。
   * ⚠ 「个人层只见计数」不在本束重复声明（phase-00 identity I-8）；
   *   `PERSONAL_LAYER_CLOSED` 出现在这里是因为管理员可能把个人层对象当项目对象来查。
   */
  listProjectAccessLog: {
    method: "GET",
    path: "/projects/:projectId/admin-access-log",
    in: z.object({ projectId: z.string() }).strict(),
    out: z.object({ entries: z.array(AdminAccessLogEntry) }).strict(),
    err: ["PERSONAL_LAYER_CLOSED", "NO_PROJECT_ROLE", "PROJECT_ROLE_INSUFFICIENT", "AUTH_SERVICE_UNAVAILABLE"] as const,
  },

  /**
   * `ResolveResourceScope` —— 资源可见性范围过滤
   *
   * ⚠ 拒绝原因**必须标明是组织层限制**（`ORG_SCOPE_DENIED`），不是项目层（V6）——
   *   报成项目层会让人去项目成员页找，那里什么也改不了。
   * ⚠ 团队单一归属（O-12）⇒ 判定是**相等比较**不是集合包含。
   * ⚠ MCP 的「授权范围」（仅项目负责人 / 全体成员 / 待安全评审）是**另一套枚举**，
   *   **禁止与团队可见性合并成同一字段**。⇒ 本操作的 `out` 只带 `scopeLayer`，不碰 MCP。
   * ⚠ 判定实现属 phase-00 identity 的 `authorize`；本操作是它在本束场景下的**调用契约**，
   *   **不是第二个实现**——所以 `out` 直接是 `PermissionDecision`，不另造形状。
   */
  resolveResourceScope: {
    method: "GET",
    path: "/organizations/:orgId/resource-scope",
    in: z
      .object({ orgId: z.string(), resource: z.object({ kind: z.string(), id: z.string() }).strict() })
      .strict(),
    out: PermissionDecision,
    err: ["ORG_SCOPE_DENIED", "AUTH_SERVICE_UNAVAILABLE"] as const,
  },

  /* ══ 五、设备与会话（UC-1.1）════════════════════════════════ */

  /**
   * `ListDeviceSessions`
   *
   * ⚠ **整块能力在原型中是「原型确认缺失」**（uc-1-1 R8 逐字）：
   *   30 天有效期、设备指纹、踢下线三项全部出自 `[Backlog]`。
   *   **在补画并裁决前不得当作已确认需求实现。** ⇒ `KNOWN_CONTRACT_GAPS.OA1`。
   * ⚠ 只能列/踢**自己**的会话——管理员踢别人是 `removeOrgMember` 的事，不是这里。
   */
  listDeviceSessions: {
    method: "GET",
    path: "/me/sessions",
    in: z.object({}).strict(),
    out: z
      .object({
        sessions: z.array(
          z
            .object({
              id: z.string(),
              device: z.string(),
              location: z.string().nullable(),
              lastActiveAt: z.string(),
              current: z.boolean(),
            })
            .strict(),
        ),
      })
      .strict(),
    err: ["NO_ORG_MEMBERSHIP", "AUTH_SERVICE_UNAVAILABLE"] as const,
  },

  /**
   * `KickDeviceSession`
   *
   * ⚠ 被踢会话的**下一次请求即失效**，不等自然过期；
   *   吊销是**写标记不是删行**（沿用 phase-00 auth I-7）——删行会让「被踢了」与
   *   「会话从来不存在」不可分辨，而用户需要分辨。
   * ⚠ `confirmed: z.literal(true)`：二次确认并说明影响范围，在契约上不可绕。
   */
  kickDeviceSession: {
    method: "POST",
    path: "/me/sessions/:targetSessionId/revoke",
    in: z.object({ targetSessionId: z.string(), confirmed: z.literal(true) }).strict(),
    out: z.object({ revokedAt: z.string(), affectedDevice: z.string() }).strict(),
    err: ["NO_ORG_MEMBERSHIP", "VERSION_CHANGED", "AUTH_SERVICE_UNAVAILABLE"] as const,
  },

  /* ─────────────────────────────────────────────────────────────────────────
   * F160 —— 成员 token 配额（design-delta `token-quota-and-usage`，等人类签）。
   *
   * ⚠ **与 F11 的 `seat_quota` 是两件不同的配额，不得合并**：
   *   `seat_quota` 答「还能邀几个人」（`QUOTA_EXHAUSTED`，O-29⑤ 硬阻断）；
   *   这里的 token 额度答「每人每月能烧多少 token」。同一个词「配额」在产品里
   *   指两件事，所以错误码也分成两个——把 token 超分配也塞进 `QUOTA_EXHAUSTED`，
   *   界面就没法说清到底是哪种额度出了问题。
   *
   * ⚠ 授权一律**仅组织 admin**（`FORBIDDEN`），与 `listOrgInvites` 同一收窄取向，
   *   且各自判一次——不共用 `listOrgMembers` 的判定（那一条对普通成员开放）。
   * ───────────────────────────────────────────────────────────────────────── */

  /**
   * `getTokenQuotas` —— 「成员配额」tab 整屏的数据来源：三张卡 + 成员行。
   *
   * ⚠ `orgBudget` / `unallocated` 可空，且 **null ≠ 0**：null 是「组织额度未设置」，
   *   界面显示「未设置组织额度」+ 设置入口；0 是「设了，但一个 token 都没有」。
   *   把未设置渲染成 0/0 会把每个新组织显示成「已用尽」——`seat_quota` 默认 0
   *   那次事故（`20260811040000` 迁移的头注）就是这么发生的，这里不重演。
   */
  getTokenQuotas: {
    method: "GET",
    path: "/organizations/:orgId/token-quotas",
    in: z.object({ orgId: z.string() }).strict(),
    out: z
      .object({
        /** null = 组织额度未设置 ⇒ 不限额、不阻断（delta §1.2，等人类签） */
        orgBudget: z.number().nullable(),
        /** 逐人已分配之和。恒有值——没有任何人被分配时是 0，这个 0 是真的 0。 */
        allocated: z.number(),
        /** `orgBudget - allocated`；`orgBudget` 为 null 时同为 null，不写 0。 */
        unallocated: z.number().nullable(),
        /** 全组织本自然月已用（从 `token_usage_events` 聚合，非成员行之和的缓存）。 */
        orgUsed: z.number(),
        /** 已用超过自身额度 85% 的人数——「超支预警」那张卡的数字。 */
        overspendCount: z.number(),
        members: z.array(
          z
            .object({
              userId: z.string(),
              displayName: z.string(),
              email: z.string(),
              orgRole: OrgRole,
              teamId: z.string().nullable(),
              /** null = 这个人还没被分配额度（不是 0 额度）。 */
              monthlyLimit: z.number().nullable(),
              usedTokens: z.number(),
            })
            .strict(),
        ),
      })
      .strict(),
    err: ["NO_ORG_MEMBERSHIP", "FORBIDDEN", "AUTH_SERVICE_UNAVAILABLE"] as const,
  },

  /**
   * `setMemberTokenQuota` —— 成员行 `[调整]` 的落点。
   *
   * ⚠ `QUOTA_OVERALLOCATED` 的响应体**必须带 `remainingTokens`**——延续
   *   `QUOTA_EXHAUSTED` 那条「阻断必须伴随可执行的下一步」的纪律（O-29⑤）：
   *   只说「超了」而不说「还剩多少可分」，管理员只能靠试。
   */
  setMemberTokenQuota: {
    method: "PATCH",
    path: "/organizations/:orgId/token-quotas/:userId",
    in: z
      .object({
        orgId: z.string(),
        userId: z.string(),
        monthlyLimit: z.number().int().min(0),
      })
      .strict(),
    out: z
      .object({
        userId: z.string(),
        monthlyLimit: z.number(),
        allocated: z.number(),
        unallocated: z.number().nullable(),
      })
      .strict(),
    err: [
      "NO_ORG_MEMBERSHIP", "FORBIDDEN", "QUOTA_OVERALLOCATED",
      "MEMBER_NOT_FOUND", "AUTH_SERVICE_UNAVAILABLE",
    ] as const,
  },

  /**
   * `setOrgTokenBudget` —— 设置/调整组织月度额度（三张卡上方的入口）。
   *
   * ⚠ 调低到「低于已分配之和」被拒（`BUDGET_BELOW_ALLOCATED`），不静默截断每个人的
   *   额度：截断意味着服务端替管理员做了「谁被砍」这个决定，而那正是他要亲自做的事。
   */
  setOrgTokenBudget: {
    method: "PATCH",
    path: "/organizations/:orgId/token-budget",
    in: z.object({ orgId: z.string(), monthlyBudget: z.number().int().min(0) }).strict(),
    out: z
      .object({
        orgBudget: z.number(),
        allocated: z.number(),
        unallocated: z.number(),
      })
      .strict(),
    err: [
      "NO_ORG_MEMBERSHIP", "FORBIDDEN", "BUDGET_BELOW_ALLOCATED", "AUTH_SERVICE_UNAVAILABLE",
    ] as const,
  },

  /**
   * F161 `getUsageReport` —— 「用量监控」tab。**每个窗口是一次真实聚合**。
   *
   * ⚠ 窗口是 `in` 的一部分而不是前端筛选：`usage-monitor-tab.tsx` 此前的注释逐字写着
   *   「窗口切换只影响本地展示态（无后端），mock 定死一份「本周」快照」——换窗口不换数
   *   正是这个 feature 要消灭的东西。所以切窗口必须发一次新请求。
   *
   * ⚠ **不含「近期限额事件」**。那份数据的来源（`limit_events`）要到 F162 才存在；
   *   现在把字段放进契约、恒返回空数组，界面就会长出一块「暂时没有事件」的空区，
   *   而真相是「这个功能还没做」——两者在界面上长得一模一样。宁可契约里没有这个字段，
   *   让那一块继续挂着「尚未接入真实后端」的提示，等 F162 一起接。
   */
  getUsageReport: {
    method: "GET",
    path: "/organizations/:orgId/usage",
    in: z.object({ orgId: z.string(), window: UsageStatWindow }).strict(),
    out: z
      .object({
        window: UsageStatWindow,
        totalTokens: z.number(),
        callCount: z.number(),
        /** 其中失败的次数。失败也记用量（F159），所以「调用数」与「成功数」不是一回事。 */
        failedCallCount: z.number(),
        /** 窗口内有过调用的人数——不是组织成员总数。 */
        activeMemberCount: z.number(),
        /** 矩阵的列：窗口内真实出现过的模型，按用量降序。没有调用时是空数组。 */
        models: z.array(z.string()),
        /** 矩阵的行：人 × 模型。`perModel` 与 `models` 同序等长。 */
        rows: z.array(
          z
            .object({
              userId: z.string(),
              displayName: z.string(),
              perModel: z.array(z.number()),
              total: z.number(),
            })
            .strict(),
        ),
        distribution: z.array(
          z
            .object({
              modelId: z.string(),
              tokens: z.number(),
              /** 0~1 的占比，服务端算好——前端各算一遍就会有两个四舍五入口径。 */
              share: z.number(),
            })
            .strict(),
        ),
      })
      .strict(),
    err: ["NO_ORG_MEMBERSHIP", "FORBIDDEN", "AUTH_SERVICE_UNAVAILABLE"] as const,
  },

  /* ── F162 限额策略（token-quota-and-usage delta §1.4）───────────────────── */

  /**
   * `listLimitRules` —— 「限额策略」tab 的规则列表，含每条规则**当前窗口内的实测用量**。
   *
   * ⚠ `observedTokens` / `usedRatio` 是服务端按该规则自己的窗口现算的，不是前端拿
   *   「用量监控」那一屏的数去除：两条规则的窗口可以不同（一条按 5 小时、一条按月），
   *   用同一个分子去除不同的分母，得到的百分比会同时出现在同一屏上且互相矛盾。
   */
  listLimitRules: {
    method: "GET",
    path: "/organizations/:orgId/limit-rules",
    in: z.object({ orgId: z.string() }).strict(),
    out: z
      .object({
        rules: z.array(
          z
            .object({
              ruleId: z.string(),
              scopeKind: LimitScopeKind,
              /** 作用对象的 id（`model` 范围时是模型 id；`role` 范围时是角色枚举值）。 */
              scopeRef: z.string(),
              /** 限哪个模型；`null` = 全部模型。 */
              modelId: z.string().nullable(),
              windowKind: LimitWindowKind,
              thresholdTokens: z.number(),
              action: LimitAction,
              /** `degrade` 时的目标模型；其余动作恒为 null。 */
              degradeToModelId: z.string().nullable(),
              enabled: z.boolean(),
              /** 本规则自己的窗口内的实测用量。 */
              observedTokens: z.number(),
              /** `observedTokens / thresholdTokens`，服务端算好（见上方 ⚠）。 */
              usedRatio: z.number(),
            })
            .strict(),
        ),
      })
      .strict(),
    err: ["NO_ORG_MEMBERSHIP", "FORBIDDEN", "AUTH_SERVICE_UNAVAILABLE"] as const,
  },

  /** `createLimitRule` —— 新增一条规则。 */
  createLimitRule: {
    method: "POST",
    path: "/organizations/:orgId/limit-rules",
    in: z
      .object({
        orgId: z.string(),
        scopeKind: LimitScopeKind,
        scopeRef: z.string().min(1),
        modelId: z.string().nullable(),
        windowKind: LimitWindowKind,
        thresholdTokens: z.number().int().positive(),
        action: LimitAction,
        degradeToModelId: z.string().nullable(),
      })
      .strict(),
    out: z.object({ ruleId: z.string() }).strict(),
    err: [
      "NO_ORG_MEMBERSHIP", "FORBIDDEN", "DEGRADE_TARGET_REQUIRED", "AUTH_SERVICE_UNAVAILABLE",
    ] as const,
  },

  /** `updateLimitRule` —— 改阈值 / 动作 / 启停。 */
  updateLimitRule: {
    method: "PATCH",
    path: "/organizations/:orgId/limit-rules/:ruleId",
    in: z
      .object({
        orgId: z.string(),
        ruleId: z.string(),
        thresholdTokens: z.number().int().positive().optional(),
        action: LimitAction.optional(),
        degradeToModelId: z.string().nullable().optional(),
        enabled: z.boolean().optional(),
      })
      .strict(),
    out: z.object({ ruleId: z.string() }).strict(),
    err: [
      "NO_ORG_MEMBERSHIP", "FORBIDDEN", "LIMIT_RULE_NOT_FOUND", "DEGRADE_TARGET_REQUIRED",
      "AUTH_SERVICE_UNAVAILABLE",
    ] as const,
  },

  /** `deleteLimitRule` —— 删规则。⚠ 已触发过的 `limit_events` **不跟着删**（那是账）。 */
  deleteLimitRule: {
    method: "POST",
    path: "/organizations/:orgId/limit-rules/:ruleId/delete",
    in: z.object({ orgId: z.string(), ruleId: z.string() }).strict(),
    out: z.object({ ruleId: z.string() }).strict(),
    err: [
      "NO_ORG_MEMBERSHIP", "FORBIDDEN", "LIMIT_RULE_NOT_FOUND", "AUTH_SERVICE_UNAVAILABLE",
    ] as const,
  },

  /**
   * `listLimitEvents` —— 「用量监控 · 近期限额事件」。
   *
   * ⚠ 这一条是 F161 里**刻意没有放进 `getUsageReport`** 的那块（见该操作的注释）：
   *   数据源到 F162 才存在，提前放进去恒返回空数组会让「还没做」和「真的没发生过」
   *   在界面上长得一模一样。现在它有了自己的真实来源，才作为独立操作出现。
   */
  listLimitEvents: {
    method: "GET",
    path: "/organizations/:orgId/limit-events",
    in: z.object({ orgId: z.string() }).strict(),
    out: z
      .object({
        events: z.array(
          z
            .object({
              eventId: z.string(),
              occurredAt: z.string(),
              ruleId: z.string(),
              scopeKind: LimitScopeKind,
              subjectRef: z.string(),
              actionTaken: LimitAction,
              observedTokens: z.number(),
              thresholdTokens: z.number(),
            })
            .strict(),
        ),
      })
      .strict(),
    err: ["NO_ORG_MEMBERSHIP", "FORBIDDEN", "AUTH_SERVICE_UNAVAILABLE"] as const,
  },
} as const;
