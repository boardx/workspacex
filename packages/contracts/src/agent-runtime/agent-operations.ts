/**
 * Agent definition, capability graph, skill pins, review, and publish lifecycle operations for the agent-runtime contract.
 */
import { z } from "zod";
import { PendingSkillBinding } from "../agent-role";
import { getAgentSkillPins } from "../agent-skill-pins";
import {
  DisableMode,
  ToolAuthScope,
  parseMcpToolFullName,
  AgentPublishState,
  ToolWhitelistEntryState,
  ElevationVerdict,
  CountersignRole,
  DegradePolicy,
  ToolWhitelistEntry,
  SkillMount,
  AgentRow,
  ToolCallRecord,
  AgentSkillPinsError,
} from "./schemas";

export const agentOperations = {
  /* ───────────── C 组 · Agent（F55–F60）───────────── */

  /**
   * UC-4.1 R3 步骤 1 / A1：新建与复制。
   * ⚠ **复制不继承权限**（I-30 / O-22①）：工具白名单**恒为空**，必须重新配；
   *   因此新建出来就处于 `TOOL_WHITELIST_EMPTY` 硬闸门下。
   * ⚠ 社区导入 phase-1 **不实现**——只保留 `source=community` 取值，接口拒（`AGENT_MARKET_NOT_AVAILABLE`）。
   */
  createAgent: {
    method: "POST",
    path: "/agents",
    in: z
      .object({
        name: z.string().min(1),
        initials: z.string().min(1),
        role: z.string().min(1),
        /** #1705（#728 D-1，人类裁决）—— 简短角色头衔，建 agent 时必填。见 `AgentRow.roleLabel`。 */
        roleLabel: z.string().min(1),
        visibility: z.enum(["全组织可用", "仅某组"]),
        /** null = 从零新建；非 null = 复制（`cloneAgent` 的入口合并在这里，同一条落库路径） */
        cloneFrom: z.string().nullable(),
        source: z.enum(["self", "community"]),
      })
      .strict(),
    out: z
      .object({
        agentId: z.string(),
        publishState: AgentPublishState,
        /** ⚠ **恒为空数组**——复制不继承权限（I-30） */
        toolWhitelist: z.array(ToolWhitelistEntry),
        cloneFrom: z.string().nullable(),
      })
      .strict(),
    err: ["ROLE_INSUFFICIENT", "AGENT_NOT_FOUND", "AGENT_MARKET_NOT_AVAILABLE"] as const,
  },

  /**
   * 身份 / 行为 / 可见性 / 并发 / 降级。
   * ⚠ `modelId` **恒为单个**（I-3）；候选来自 `listSelectableModels`（I-2）。
   * ⚠ E7：并发修改**不得静默覆盖** ⇒ `VERSION_CHANGED`。
   * ⚠ E5：并发配置超配额上限时提交被拒并**给出可用上限**（`ROLE_INSUFFICIENT` 之外的业务拒绝，
   *   走 `VERSION_CHANGED` 之外的 detail —— 见 `KNOWN_CONTRACT_GAPS.AR7`：这个失败**没有码**）。
   */
  updateAgentDefinition: {
    method: "PATCH",
    path: "/agents/:agentId",
    in: z
      .object({
        agentId: z.string(),
        patch: z
          .object({
            role: z.string().optional(),
            /** #1705（#728 D-1）—— 简短角色头衔，admin 可改。见 `AgentRow.roleLabel`。 */
            roleLabel: z.string().min(1).optional(),
            visibility: z.enum(["全组织可用", "仅某组"]).optional(),
            proactiveSpeaking: z.boolean().optional(),
            requiresApproval: z.boolean().optional(),
            /** ⚠ 单个，不是数组——数组形状本身就会诱发 `MODEL_ID_MUST_BE_SINGLE` */
            modelId: z.string().optional(),
            /**
             * #660 —— 用户自建 agent 的**可执行定义**（系统提示词）。
             * 出处：`design-deltas/agent-instructions/design-signoff.md`，人类 2026-08-11
             * 选定**候选 A**。在它之前，浏览器里建出来的 agent 没有任何字段能承载
             * 「这个 agent 到底执行什么」，于是 `agent_versions.instructions`（NOT NULL）
             * 拼不出来 ⇒ 发布门全过也依然 422（#856 实测结论）。
             *
             * ⚠ **不是 `role`**。`role` 是「职责一句话」这种角色标签，给人看的；
             *   `instructions` 是运行时**真的会照着执行**的那段文本。delta 逐字禁止过
             *   用 `role`/`name` 硬凑 instructions —— 两个字段语义不同，不得互相顶替。
             * ⚠ 上限 8000 字符，与 DB 的 `agents_instructions_length` CHECK 同一个数
             *   （单一事实源在迁移里，这里是它的入口侧镜像）。
             * ⚠ **不在 `out` 里回显**：正文可能很长，每次编辑都带一份是纯浪费。
             */
            instructions: z.string().min(1).max(8000).optional(),
            concurrencyLimit: z.number().int().positive().optional(),
            degradePolicy: DegradePolicy.optional(),
          })
          .strict(),
        expectedVersion: z.string(),
      })
      .strict(),
    out: z
      .object({
        agentId: z.string(),
        name: z.string(),
        role: z.string(),
        roleLabel: z.string(),
        visibility: z.enum(["全组织可用", "仅某组"]),
        publishState: AgentPublishState,
        modelId: z.string().nullable(),
        concurrencyLimit: z.number().int().positive(),
        degradePolicy: DegradePolicy,
      })
      .strict(),
    err: [
      "ROLE_INSUFFICIENT",
      "VERSION_CHANGED",
      "MODEL_NOT_SELECTABLE",
      "MODEL_ID_MUST_BE_SINGLE",
      "COMPOSITE_MEMBER_DISABLED",
      "AGENT_NOT_FOUND",
    ] as const,
  },

  /**
   * #1911 —— agent 详情页「能力图」只读视图的数据来源。**⚠⚠ 草案，尚未经人类签核**
   * （ADR-023，登记在 issue #1911；沿用 `setAgentSkillPins`/`setToolWhitelist` 同样的
   * 「草案边，先接线，人类事后确认」模式——这两条写操作本身也是这个状态）。
   *
   * ## 为什么加这一条，而不是复用 `listAgents`
   *
   * `listAgents.out` 的 `AgentRow.skillCount` 只是数字（`agent-runtime.ts` 头注），
   * 画不出「具体挂了哪个 skill、具体授权了哪个工具」这张图必须的**逐条 id**。
   * `skill_mounts`/`tool_whitelist` 两列已经真实落在 `agents` 表（
   * `20260807030000_i617_create_agent.sql`），且已有 `PgCreateAgentRepository.findForClone`
   * 在读它们（供复制取源用）——本操作复用同一条读路径，不新开 SQL、不新建表、
   * 不碰任何写路径。
   *
   * ## 只读，no MCP 全局目录
   *
   * `toolWhitelist[].toolFullName` 本身就是 `mcp:<服务器>.<工具>`（见上方
   * `parseMcpToolFullName`），前端从这一条已经在读的字段里解析出服务器/工具名，
   * 不依赖 `listMcpServers`/`listMcpTools`——那两条操作目前零后端实现
   * （全仓无 controller、DB 无 mcp_servers 表），本操作不对它们产生任何依赖。
   */
  getAgentCapabilityGraph: {
    method: "GET",
    path: "/agents/:agentId",
    in: z.object({ agentId: z.string() }).strict(),
    out: z
      .object({
        agentId: z.string(),
        name: z.string(),
        roleLabel: z.string(),
        publishedVersionId: z.string().nullable().optional(),
        pinnedSkills: z.array(z.object({skillId:z.string(),versionId:z.string()}).strict()).optional(),
        unresolvedSkillVersionIds: z.array(z.string()).optional(),
        pendingSkillBindings: z.array(PendingSkillBinding).optional(),
        skillMounts: z.array(SkillMount),
        toolWhitelist: z.array(ToolWhitelistEntry),
      })
      .strict(),
    err: ["AGENT_NOT_FOUND"] as const,
  },

  /**
   * #595 A2 —— **⚠⚠ 草案，尚未经人类签核**（ADR-023，登记在 issue #595）。
   *
   * ## 为什么不是 `mountSkill`
   *
   * 上面那条 `mountSkill` 名字和用途看起来撞了，**但形状对不上**：
   * `SkillMount.skillVersion: z.number()` 对应的是 `skill_contract_versions.version_number`
   * ——**模型 B**（声明式契约），而 #595 的产物全部落**模型 A**
   * （`skills`/`skill_versions`，`semantic_label` 是 text，没有整数版本号）。
   * `mountSkill` 本身也是**零实现**的契约（`agents/:agentId/skill-mounts` 路由
   * 全仓无 controller）。⇒ 复用它意味着把模型 A 的产物硬塞进一个为模型 B 设计的
   * 形状，或者反过来给模型 A 生造一个它没有的整数版本号——两条都是在**制造**
   * A/B 收敛，而 #598 明令本轮不做。⇒ 新开一条，全程留在模型 A。
   *
   * ## 为什么是「整体替换」而不是「追加一个」
   *
   * `skillVersionIds` 在 `agent_versions` 上是**有序数组**（顺序即 system prompt
   * 拼接顺序，见 `execute-run.ts` 的 `buildSystemPrompt`）。「追加」需要读出旧数组
   * 再拼接，「整体替换」把这个决定交给调用方、契约本身不做隐式合并——
   * 与 `mountSkillToThread` 的 `skillIds: string[]`（同样整体替换）同型。
   *
   * ## 为什么产出**新版本**而不是原地改
   *
   * `agent_versions` 上有 `agent_versions_immutable_trg`（DB 级，UPDATE/DELETE 一律拒），
   * 与 `skill_versions` 的不可变触发器同一形状。⇒ pin 一次 = 发布一个新版本，
   * 旧版本原样留存（审计可回看「这次调用当时挂的是哪个 skill 版本」）。
   *
   * ## 并发：`expectedVersion` 打 `agents.published_version_id`
   *
   * 与 `mountSkillToThread.expectedVersion` 同型：调用方带着自己看到的
   * `published_version_id` 提交，服务端发现已经变了就拒（`VERSION_CHANGED`），
   * ⛔ 不静默覆盖别人并发做的修改。
   */
  getAgentSkillPins,
  setAgentSkillPins: {
    method: "POST",
    path: "/admin/agents/:agentId/skill-pins",
    in: z
      .object({
        agentId: z.string(),
        /** 整体替换；顺序即 system prompt 顺序。#3260 空数组恢复组织默认技能，不代表禁用所有技能。 */
        skillVersionIds: z.array(z.string()),
        expectedVersion: z.string(),
      })
      .strict(),
    out: z
      .object({
        agentId: z.string(),
        /** 新产出的 agent 版本 id（原地改不存在，见上方说明） */
        versionId: z.string(),
        skillVersionIds: z.array(z.string()),
      })
      .strict(),
    /**
     * 取自 `AgentSkillPinsError.options`，不重复罗列——单一事实源同时喂
     * controller 的分支判断与 `all-exceptions.filter.ts` 的白名单登记。
     * （逐码含义：`ROLE_INSUFFICIENT` 同 #595 URL 导入/`mountSkill` 的 admin 门槛；
     * `AGENT_NOT_PUBLISHED` = agent 存在但 `published_version_id IS NULL`；
     * `VERSION_CHANGED` = `expectedVersion` 与当前 `published_version_id` 不一致；
     * `SKILL_VERSION_NOT_FOUND` = `skillVersionIds` 里有条目在本组织不存在或未发布。）
     */
    err: AgentSkillPinsError.options,
  },

  /** skill 挂载（**必须到版本粒度**）。⚠ 前置：skill `已启用` 且可见性范围覆盖本 agent */
  mountSkill: {
    method: "POST",
    path: "/agents/:agentId/skill-mounts",
    in: z
      .object({
        agentId: z.string(),
        skillId: z.string(),
        skillVersion: z.number().int().positive(),
      })
      .strict(),
    out: z.object({ mounts: z.array(SkillMount) }).strict(),
    err: ["ROLE_INSUFFICIENT", "DEPENDENCY_UNAVAILABLE", "VERSION_CHANGED"] as const,
  },

  /**
   * 三层权限第 ②（本束权限内核）。
   * ⚠ 候选池 = `已连接`（或 `限流中`）∩ 授权范围覆盖该 agent 使用者的服务器的工具。
   * ⚠ **超出授权范围的条目不被静默丢弃，也不被静默批准**——保留为 `越权申请待确认`，
   *   由**安全评审人 + 组织管理员会签**逐条裁决。
   * ⚠ 粒度到**工具**而非服务器。
   * ⚠ 读原始转写、读客户资料**要单独授权**——即使在白名单里，仍需第 ③ 层批准。
   */
  setToolWhitelist: {
    method: "PUT",
    path: "/agents/:agentId/tool-whitelist",
    in: z
      .object({
        agentId: z.string(),
        entries: z.array(
          z.object({ toolFullName: z.string(), requested: z.literal(true) }).strict(),
        ),
      })
      .strict(),
    out: z
      .object({
        entries: z.array(ToolWhitelistEntry),
        /** ⚠ 计数不是装饰：`submitForReview` 与 `approvePublish` 都要看它是否已裁决完 */
        elevationRequests: z.number().int().nonnegative(),
      })
      .strict(),
    err: [
      "ROLE_INSUFFICIENT",
      "MCP_SERVER_ISOLATED",
      "TOOL_SIGNATURE_CHANGED",
      "AGENT_NOT_FOUND",
    ] as const,
  },

  /**
   * 「为什么被拒」可解释。
   * ⚠ 这是 I-27 的**可观测面**：三层各自的结果与最终交集都必须能读出来，
   *   否则「服务端可解释」是空话。
   */
  explainEffectivePermission: {
    method: "GET",
    path: "/agents/:agentId/effective-permission",
    in: z
      .object({
        agentId: z.string(),
        toolFullName: z.string(),
        actorId: z.string(),
        taskId: z.string().nullable(),
      })
      .strict(),
    out: z
      .object({
        layer1: z.object({ granted: z.boolean(), authScope: ToolAuthScope }).strict(),
        layer2: z.object({ granted: z.boolean(), state: ToolWhitelistEntryState }).strict(),
        layer3: z.object({ granted: z.boolean(), taskId: z.string().nullable() }).strict(),
        effective: z.array(z.string()),
        /** null = 未被拒 */
        deniedBy: z.union([z.literal(1), z.literal(2), z.literal(3)]).nullable(),
      })
      .strict(),
    err: ["AGENT_NOT_FOUND", "ROLE_INSUFFICIENT"] as const,
  },

  /**
   * UC-4.1 R3 步骤 9：提交发布。
   * ⚠ `TOOL_WHITELIST_EMPTY` 的界面文案逐字为「**还没配工具白名单，不能发布**」（[原型]）。
   * ⚠ 服务端在提交时即阻断；**直接调接口置为 `运行中` 亦被拒并记审计**（I-28）。
   */
  submitAgentForReview: {
    method: "POST",
    path: "/agents/:agentId/submit",
    in: z.object({ agentId: z.string() }).strict(),
    out: z
      .object({
        publishState: AgentPublishState,
        securityScanPassed: z.boolean(),
        elevationRequests: z.number().int().nonnegative(),
      })
      .strict(),
    err: ["TOOL_WHITELIST_EMPTY", "ROLE_INSUFFICIENT", "MODEL_NOT_SELECTABLE"] as const,
  },

  /**
   * 越权申请逐条裁决（O-21 会签）。
   * ⚠ **方法论审核人尝试裁决越权申请 ⇒ `WRONG_REVIEW_FUNCTION`。**
   * ⚠ 只有一条签名时该白名单条目**不生效**，审计视图标为**流程不合规**（I-29 / V22）——
   *   所以 `COUNTERSIGN_MISSING` 是一个**会被抛出的码**，不是提示文案。
   * ⚠ 理由：越权申请实际在**扩大 MCP 授权范围（第 ① 层）**，所以要管理员会签。
   */
  decideElevationRequest: {
    method: "POST",
    path: "/agents/:agentId/elevation-requests/decide",
    in: z
      .object({
        agentId: z.string(),
        toolFullName: z.string(),
        verdict: ElevationVerdict,
        reason: z.string().min(1),
        signature: z.object({ role: CountersignRole, actorId: z.string() }).strict(),
      })
      .strict(),
    out: z
      .object({
        toolFullName: z.string(),
        verdict: ElevationVerdict,
        securityReviewerSig: z.string().nullable(),
        orgAdminSig: z.string().nullable(),
        /** ⚠ 两签齐全前恒为 false —— 条目**不生效**，而不是「生效但标记一下」 */
        effective: z.boolean(),
      })
      .strict(),
    err: [
      "WRONG_REVIEW_FUNCTION",
      "SELF_REVIEW_FORBIDDEN",
      "COUNTERSIGN_MISSING",
      "REVIEW_REASON_REQUIRED",
    ] as const,
  },

  /**
   * UC-4.1 R3 步骤 10：批准发布 / 退回。
   * ⚠ **安全评审人尝试 `[批准发布]` ⇒ `WRONG_REVIEW_FUNCTION`**（两职能不合并）。
   * ⚠ 批准即生成**不可变 `AgentVersion` 快照**（I-31 / O-22⑤）——
   *   没有它，UC-4.4 的「当时跑的是哪一版」无法回答。
   */
  decideAgentPublish: {
    method: "POST",
    path: "/agents/:agentId/publish-decision",
    in: z
      .object({
        agentId: z.string(),
        decision: z.enum(["批准发布", "退回"]),
        reason: z.string().nullable(),
      })
      .strict(),
    out: z
      .object({
        publishState: AgentPublishState,
        /** ⚠ 仅 `批准发布` 时非空 */
        agentVersionId: z.string().nullable(),
      })
      .strict(),
    err: [
      "WRONG_REVIEW_FUNCTION",
      "SELF_REVIEW_FORBIDDEN",
      "SECURITY_SCAN_PENDING",
      "METHODOLOGY_REVIEW_PENDING",
      "ELEVATION_UNDECIDED",
      "TOOL_WHITELIST_EMPTY",
    ] as const,
  },

  /**
   * #660 ——「**无能力面自助发布**」。
   * **人类 2026-08-11 已裁决采纳**（原话「按推荐走」，经 coord-main 转述）。
   * ⚠ 分寸：那是**会话里的口头裁决**；束级 `design-signoff.md` 里
   *   「✍ 待人类签这一处」那张表**仍然空着**，等人自己填——口头裁决与文件签核
   *   是两件事，agent 代填会让「谁签的」这条链断掉。
   * 遗留的真缺口另记在 `KNOWN_CONTRACT_GAPS.AR12`（`agent_versions` 缺显式
   * `publish_route` 列，现由 `semantic_label` 前缀权宜承载）。
   *
   * ## 它补的洞
   *
   * `createAgent` 落 `草稿`，而 `草稿 → 运行中` 的唯一出口是
   * `submitAgentForReview` → `decideAgentPublish`。那条路径要求
   * ① 工具白名单非空（I-28）② 审核人是**另一个**方法论审核人（O-21）。
   * 于是**一个刚注册的独人组织，其自建 agent 结构性地永远发不出去**——
   * 实测就是 chat 里选中它发消息恒 **422**（`create-agent-publish-path.test.ts`）。
   *
   * ## 豁免的**唯一**理由，以及它为什么不是「降级放行」
   *
   * 双人评审审的是**这个 agent 被授予了什么能力**：工具白名单（第 ② 层）与
   * skill 挂载。一个 `toolWhitelist = []` **且** `skillMounts = []` 的 agent
   * 没有任何可被授予的能力面——它只能用与系统预置 `通用助手` 完全相同的执行
   * 路径说话。**没有能力面 ⇒ 评审没有对象**，这与 `SELF_REVIEW_FORBIDDEN` 头注
   * 逐字禁止的「组织内无第二人时降级放行」是两件事：那条禁的是**有东西要审、
   * 却因为凑不齐人而放行**；这条说的是**压根没有东西要审**。
   *
   * ⚠ 因此本操作**不碰** `submitAgentForReview` / `decideAgentPublish` 的任何一道门，
   *   也不引入 `NO_SECOND_REVIEWER` 之类的"独人组织特例"。有能力面的 agent
   *   仍然只有双人路径一条路（`AGENT_NOT_TOOLLESS`）。
   *
   * ⚠ **单向性**：本操作是 `草稿 → 运行中` 的一条边，不是「发布态」的旁路开关。
   *   一个已自助发布的 agent 事后要加工具/skill，仍须走完整评审——
   *   这一条由 `setToolWhitelist` / `mountSkill` 各自的门负责，不在这里第二次声明。
   *
   * ⚠ **审计可分辨**：这样发布出来的版本必须能与走完双人评审发布的版本区分开，
   *   否则「这一版当时是怎么发出去的」在 UC-4.4 里答不出来。
   *
   * ⚠ **与 #856 的双人评审路径是互补关系，不是二选一**：
   *   有能力面（有工具 / 有 skill 挂载）⇒ 只能走 `submitAgentForReview` →
   *   `decideAgentPublish`；无能力面 ⇒ 走本操作。两条路径各自有仓储与前提测试。
   *
   * ⚠ **前置：agent 必须已有可执行定义**（`agents.instructions` 非空白）。
   *   否则 `AGENT_NO_EXECUTABLE_DEFINITION` —— 发布一个没有指令的 agent，
   *   拿到的是一条铸不出版本、发消息照样 422 的"已发布"，比拒绝更糟。
   */
  selfPublishToollessAgent: {
    method: "POST",
    path: "/agents/:agentId/self-publish",
    in: z.object({ agentId: z.string() }).strict(),
    out: z
      .object({
        agentId: z.string(),
        publishState: AgentPublishState,
        /** 新铸的不可变版本快照（I-31 / O-22⑤）——`resolvePublished` 就靠它。 */
        agentVersionId: z.string(),
        /** ⚠ 恒为 `自助发布`：审计里这一版与双人评审发出的版本必须可分辨。 */
        publishRoute: z.literal("自助发布"),
      })
      .strict(),
    err: [
      "ROLE_INSUFFICIENT",
      "AGENT_NOT_FOUND",
      "AGENT_NOT_DRAFT",
      "AGENT_NOT_TOOLLESS",
      "AGENT_VISIBILITY_UNSUPPORTED",
      "AGENT_NO_EXECUTABLE_DEFINITION",
    ] as const,
  },

  /**
   * UC-4.1 R3 步骤 8：`[试跑]`。
   * ⚠ 试跑**不写入正式记录**，产生的调用**单独标记为 `试跑`**、不计入项目审计的正式事件流，
   *   **但仍需留痕**（A5）——所以 `ToolCallRecord.runState` 有 `试跑` 这一档。
   * ⚠ 试跑 ≠ 私聊：两者的上下文、留痕与转出能力都不同，
   *   **不得复用同一实现而混淆审计归属**。
   */
  trialRunAgent: {
    method: "POST",
    path: "/agents/:agentId/trial-run",
    in: z.object({ agentId: z.string(), scenario: z.string().min(1) }).strict(),
    out: z
      .object({
        steps: z.array(z.object({ ordinal: z.number().int(), text: z.string() }).strict()),
        toolCalls: z.array(ToolCallRecord),
        dataRead: z.array(z.string()),
        durationMs: z.number().int().nonnegative(),
        tokens: z.number().int().nonnegative(),
        /** ⚠ R9：超过 10 秒转异步并保留结果；非 null 时前四项为本次已完成的部分 */
        asyncTaskId: z.string().nullable(),
      })
      .strict(),
    err: ["ROLE_INSUFFICIENT", "AGENT_DEPENDENCY_FAILED", "REQUEST_TIMEOUT"] as const,
  },

  /** O-22④。⚠ 停用后不再被载入、不出现在编排与私聊入口；**已锁版本的在跑项目不受影响**（I-32） */
  disableAgent: {
    method: "POST",
    path: "/agents/:agentId/disable",
    in: z
      .object({ agentId: z.string(), mode: DisableMode, reason: z.string().min(1) })
      .strict(),
    out: z
      .object({
        publishState: AgentPublishState,
        interruptedTasks: z.number().int().nonnegative(),
      })
      .strict(),
    err: ["ROLE_INSUFFICIENT", "REVIEW_REASON_REQUIRED"] as const,
  },

  /** D-30：项目开工锁版本。⚠ 运行期内不因 agent 被改动而漂移（I-31）；审计中可读出该版本号 */
  lockAgentVersionForProject: {
    method: "POST",
    path: "/projects/:projectId/agent-version-locks",
    in: z.object({ projectId: z.string(), agentIds: z.array(z.string()) }).strict(),
    out: z
      .object({
        locks: z.array(
          z.object({ agentId: z.string(), agentVersionId: z.string() }).strict(),
        ),
      })
      .strict(),
    err: ["AGENT_NOT_FOUND", "AGENT_DISABLED"] as const,
  },

  /**
   * Agent 库。
   * ⚠ 可见性范围外的 agent **不出现，且接口不返回其存在性**（I-52）。
   * ⚠ 库为空 ⇒ 真实空态，**不生成示例 agent**。
   */
  listAgents: {
    method: "GET",
    path: "/agents",
    in: z
      .object({
        tag: z.string().nullable(),
        publishState: AgentPublishState.nullable(),
        visibility: z.enum(["全组织可用", "仅某组"]).nullable(),
      })
      .strict(),
    out: z.array(AgentRow),
    err: ["ROLE_INSUFFICIENT"] as const,
  },
} as const;
