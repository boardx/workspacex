/**
 * 契约束 `agent-runtime` — ③ API 契约（**唯一事实源**）
 *
 * ADR-020：这一份生成四样东西，任何一样都不许手写第二份——
 *   ├─→ 后端 DTO + NestJS 全局 ValidationPipe 的运行时校验
 *   ├─→ 前端 client 类型
 *   ├─→ OpenAPI（对外文档 + 契约 diff 门控）
 *   └─→ 前端 mock 数据
 *
 * 覆盖 feature：**F48–F60 + F129–F131**（16 件 / 67 点）
 * 依据 UC：`contracts/agent-runtime/usecases.md`（A 组模型池 / B 组 MCP / C 组 Agent）
 * 领域模型：同目录 `domain.md`（I-1…I-52 + 🔴 I-28′ / I-29′ / I-30′）
 *
 * ## 本束的三个安全内核（改这三处等于改安全边界）
 *   · `routeModelCall` —— 机密硬路由的**唯一执行点**（I-10…I-13）
 *   · `authorizeToolCall` —— 三层权限求交的**唯一判定点**（I-27 / O-23）
 *   · `checkToolScopeCap` —— 带副作用工具的**授权范围封顶**（🔴 I-28′，纯函数，可脱 HTTP 直测）
 *
 * ## ⚠ 本文件刻意**没有**的东西（缺了是结论，不是遗漏）
 *   · 三个项目级 AI 开关的**默认值** —— `setProjectAiPermissions` 的 in 里没有默认值声明。
 *     出处曾被伪造（F58 的「默认全关为 O-23」已撤），现登记在
 *     `thresholds.ts` 的 `projectAiDefault*` 三项（`known: false`）。**契约里不写死默认值。**
 *   · `平台组` 的身份判据 —— F131 逐字「[待裁] `平台组` 无其它出处」⇒
 *     `quarantineUntil` 的形状落了，**谁算平台组不落**（`KNOWN_CONTRACT_GAPS.AR3`）。
 *   · 隔离期天数 —— 读组织参数，**本文件不抄第二份 14**（domain `quarantineDays` 行逐字）。
 *
 * ⚠ **一个不会被任何路径抛出的错误码读起来像覆盖，而它什么都没覆盖。**
 *   `AgentRuntimeError` 的每一个成员都在下方某个操作的 `err` 里出现。
 */
export * from "./agent-runtime/schemas";

import { modelOperations } from "./agent-runtime/model-operations";
import { mcpOperations } from "./agent-runtime/mcp-operations";
import { agentOperations } from "./agent-runtime/agent-operations";
import { runtimeAuditOperations } from "./agent-runtime/runtime-audit-operations";

/**
 * Aggregated agent-runtime contract operations re-exported from cohesive domain sub-modules.
 */
export const operations = {
  ...modelOperations,
  ...mcpOperations,
  ...agentOperations,
  ...runtimeAuditOperations,
} as const;

/**
 * 本束落地时撞到的契约缺口，逐条登记在契约自己身上。
 *
 * 放在这里而不是某个 report 里：report 会随会话结束消失，
 * 而下一个动这份契约的人一定会打开这个文件。
 *
 * ⚠ 这不是 TODO 列表，是**需要人类签核才能补**的东西
 * （`design-signoff.md` 的 `status` 只能由人类改，agent 不许动）。
 */
export const KNOWN_CONTRACT_GAPS = {
  /**
   * 🔴 **`ToolAuthScope` 五值与 O-20 的服务器级三值冲突，未裁。**
   * `domain.md` 逐字：「⚠ 与 O-20 冲突，需人类确认（O-20 的问题陈述通篇未提 `逐工具` /
   * `副作用` / `需人工确认每次` / `未开放`，很可能是没看过这张表时把模型收窄成三值的）
   * ——**不代改 O-20**」。本文件按原型（权威）落五值 + 服务器级为上限，
   * 但**裁定前不得按任一侧写死断言**。
   */
  AR1: "ToolAuthScope has 5 values from the prototype's per-tool table (16,684,300) while ruling O-20 declares 3 server-level values; the conflict is filed, O-20 is NOT amended here",
  /**
   * **`ToolSideEffect` 的取值来源未裁**（握手探测 vs 人工标注，原型未演示）。
   * ⇒ 本文件**没有**「标注工具副作用」这个操作——发明它会造出一个只在夹具里存在的入口。
   * 变更路径（F130 ⑶）因此挂在 `discoverMcpTools` 上（重新探测），
   * 若裁决为人工标注，需新增操作并**重新签核**。
   * ⚠ 未标注时**按最严处理**（等同带副作用），不给「默认只读」。
   */
  AR2: "how ToolSideEffect is obtained (handshake probe vs human annotation) is unruled; no annotation operation is invented, the re-check path hangs off discoverMcpTools",
  /**
   * 🔴 **`平台组` 无其它出处**（F131 逐字 [待裁]）。
   * 它在本阶段仅此一处出现：是 `uc-0-3` 角色本体里的哪个角色？新的团队类型？
   * 还是「组织管理员 + 安全评审人」的合称？**不发明，不代答**——
   * ⇒ `MCP_SERVER_IN_QUARANTINE` 的码落了、`quarantineUntil` 的形状落了，
   * **但「谁算平台组」这个判据在契约里没有落点**，裁定前不得写死。
   */
  AR3: "F131's 平台组 (platform group) identity has no other source in this phase; the quarantine error code and timestamp exist but the subject predicate is deliberately absent",
  /**
   * **本束的角色码与 `identity.PermissionReason` 不同名，且这是既成事实不是本束能修的。**
   * 本束 `NOT_ORG_ADMIN` / `ROLE_INSUFFICIENT` ↔ identity `ADMIN_NOT_SUPERUSER` /
   * `PROJECT_ROLE_INSUFFICIENT` —— 语义相近、字面量不同。
   * `_noOverlapWithIdentity` 把「本束与 identity 零重叠」钉成编译期事实，
   * 于是**将来任何一次「顺手统一命名」都会被 `tsc` 拦下来先走签核**。
   * ⚠ 统一命名属**修订已签核束**（phase-00 identity 已合入 main），不是本束能做的。
   */
  AR4: "this bundle's role-denial codes (NOT_ORG_ADMIN / ROLE_INSUFFICIENT) differ in spelling from identity.PermissionReason's (ADMIN_NOT_SUPERUSER / PROJECT_ROLE_INSUFFICIENT); unifying them amends a SIGNED phase-00 bundle",
  /**
   * **`LAST_SELF_HOSTED_MODEL` 是「阻断」还是「二次确认后放行」未定**（E1 逐字 [待定]）。
   * 本文件把它落成一个**错误码**（即阻断那一侧），因为另一侧需要一个
   * 「确认令牌」入参，而那个入参的形状没有出处。若裁为放行，`disableModel.in`
   * 要加 `confirmToken` —— 那是签核后新增。
   */
  AR5: "whether disabling the last self-hosted model is hard-blocked or confirm-and-proceed is unruled; modelled as a hard block because the confirm-token shape has no source",
  /**
   * **可选范围口径①②未裁**（I-2 / I-10 的两个「待裁决」）：
   * ① 含机密时是否**整轮**闭源不可用（还是仅该次调用）；
   * ② 候选集是否就等于 `已启用` 集合（还是另有收窄）。
   * ⇒ `listSelectableModels` 与 `routeModelCall` **共用同一条判据**这件事是确定的，
   * 但那条判据的边界有两处空白。**两处都不在本文件替人填。**
   */
  AR6: "two open questions on the selectable-model set (whether closed-source is barred for the whole round, and whether the candidate set is exactly the enabled set) remain unruled",
  /**
   * **「并发配置超过组织/团队配额上限」这个失败没有码。**
   * E5 逐字要求「提交被拒并**给出可用上限**」，而 `usecases.md` 的三张错误码表里
   * 没有对应成员。⇒ `updateAgentDefinition.err` **表达不了这个已写明的失败**。
   * 本文件**不发明它**（发明一个码等于替签核人做决定）。
   */
  AR7: "E5 requires rejecting over-quota concurrency settings with the available ceiling, but no error code exists for it in usecases.md; updateAgentDefinition.err cannot express it",
  /**
   * **四处 [待定] 汇总**（domain ⑫）：手工编制与规则求值的冲突优先级 / 失效时机；
   * 组员能否看到改派提示；私聊转出后能否撤回；`probeConnectivity` 是否纳入 phase-1。
   * 四处的**形状**都已落（否则前端要猜），**语义边界未定**。
   */
  AR8: "four items remain [待定] per domain.md section 12: manual-roster vs rule-eval precedence/expiry, whether members see redispatch hints, whether a transferred conclusion can be retracted, and whether probeConnectivity is in phase-1",
  /**
   * **「被采纳 / 被忽略」的判定方式未定**（A4 逐字 [待定]）。
   * 建议按 O-35 用**结构性断言**（「是否被转成待办卡或写入产出」＝ 被采纳），
   * 避免不可复现的推断。⇒ `drillDownAuditEntry` 的 `adopted` / `ignored` 在判据定下来之前
   * **恒为 `[]`**——空数组是「还没有判据」的诚实表达，用相似度填满它不是。
   */
  AR9: "the predicate for adopted/ignored is unruled; the two arrays exist but must stay empty until a structural criterion (O-35) is chosen, rather than being filled by similarity scoring",
  /**
   * **三个项目级 AI 开关的默认值不在本契约里。**
   * 出处曾被伪造（F58 的「默认全关为 O-23」已撤，原型两项为**开**）。
   * 现登记在 `thresholds.ts` 的 `projectAiDefault*` 三项（`known: false`，取值即抛错）。
   * ⇒ `getProjectAiPermissions.out` 的三项是 `boolean | null`，
   * `null` 意为「本层未设置」，**不是** `false`。
   */
  AR10: "the three project-level AI switch defaults are deliberately absent; they live in thresholds.ts as known:false after the F58 fabricated-source retraction",
  /**
   * **「前驱状态不对」这个失败没有码**（#660 接线时实测发现）。
   * `submitAgentForReview` 只能从 `草稿` 出发、`decideAgentPublish` 只能从 `待审核` 出发——
   * 重复提交、或直接批准一个还没提交的草稿，**都必须拦**（否则 `草稿 → 运行中` 就出现了
   * 一条绕过评审的边）。但两个操作的 `err` 数组里都没有能表达它的成员。
   * ⇒ 服务端目前只能用 HTTP 409 表达，响应体**不带** `reasonCode`
   *   （`all-exceptions.filter.ts` 只放行契约闭集枚举，自造的码会被丢弃——这是对的）。
   * 本文件**不发明这个码**（发明一个码等于替签核人做决定，同 AR7 的理由）。
   */
  AR11: "neither submitAgentForReview.err nor decideAgentPublish.err can express a wrong-precedent-state refusal (duplicate submit, or approving a 草稿); the server can only answer HTTP 409 with no reasonCode until a code is signed off",
  /**
   * **`selfPublishToollessAgent` —— 已按候选 A 签核，本条只记「它为什么存在」。**
   *
   * 已签核的双人发布路径（I-28 + O-21）对一个**刚注册的独人组织**是**结构性不可通过**的：
   * 白名单要非空（而 `setToolWhitelist` 至今零实现）、审核人要是另一个人（而组织里只有他
   * 一个，且指派评审职能没有任何契约操作）。实测后果不是"体验差"，是自建 agent 发消息恒 422
   * ——即 CLR track R 的 **R9 恒为 0**。
   *
   * 本条边按「无能力面 ⇒ 无评审对象」放行，并**不改动** I-28 / O-21 的任何一道门：
   * 有工具或有 skill 挂载的 agent 仍然只有 `submitAgentForReview` → `decideAgentPublish`
   * 一条路（`AGENT_NOT_TOOLLESS`）。
   *
   * ⚠ 仍然留在本登记表里的**真缺口**：`agent_versions` 没有「发布路径」这一列，
   *   「这一版当时是怎么发出去的」目前靠 `semantic_label` 前缀承载（权宜，见
   *   `pg-self-publish-agent-repository.ts` 头注）。正式化需要加一列显式的 `publish_route`。
   */
  AR12: "agent_versions has no explicit publish_route column, so 'how was this version published' (two-person review vs selfPublishToollessAgent) is carried by a semantic_label prefix as a stopgap; formalising it needs a real column",
  /**
   * **`listAgents` 落地时（#1915）实测发现的两处缺口，均 fail closed 而不是发明数据。**
   *
   * ① `AgentRow.visibility` 的「仅某组」在 phase-1 没有团队归属数据可判——`agents` 表
   *   没有 `owner_team_id`/`group_id` 列。⇒ 本轮 `listAgents` 只对 org admin 开放
   *   （与 `createAgent`/`updateAgentDefinition` 同一道门），不冒充一套并不存在的
   *   可见范围判定去对普通成员放行。团队归属数据落地前，这道门不会放宽。
   * ② `listAgents.in.tag` 过滤器没有对应的列——`agents` 表两次迁移（i617/i1705）都
   *   没加 `tag`。传非 null 的 `tag` 时结果集不受影响（不静默假装过滤了），直到标签/
   *   分类数据模型定案。
   */
  AR13: "listAgents (#1915) is admin-only because 仅某组 visibility has no team-ownership column to judge against, and its tag filter is a no-op because agents has no tag column; both are fail-closed stopgaps pending real data models",
} as const;
