/**
 * Shared enums, constants, helper functions, error codes, and entity schemas
 * for the agent-runtime contract.
 */
import { z } from "zod";
import { ArtifactError } from "../artifact";
import { PermissionReason } from "../identity";

/* ══════════════════════ A 组 · 模型池（F48–F51）══════════════════════ */

/** 二分。⚠ 机密路由的候选集收窄到 `self-hosted` 就靠这一位（I-10） */
export const ModelKind = z.enum(["closed-api", "self-hosted"]);

/** 单模型 / 组合记录。⚠ 组合成员各自已过测试后，**组合本身还要再走一次五项测试** */
export const ModelShape = z.enum(["single", "composite"]);

/**
 * 模型状态。⚠ 成员逐个等于 DB CHECK；`依赖失败` 是**被停用模型的引用方**所处的态（I-16），
 * **不是**「静默换一个模型继续跑」。
 */
export const ModelStatus = z.enum(["待测试", "已启用", "已停用", "依赖失败"]);

/** 准入五项，**恒五项闭集**（domain A 组逐字）。⚠ O-35：不打分、不设分数线 */
export const AdmissionTestItem = z.enum([
  "连通性",
  "结构化输出",
  "工具调用",
  "长上下文",
  "中文表达",
]);

/** ⚠ 三档，`不适用` 不等于 `通过`——`enableModel` 的前置是「五项全部『通过』」（I-1） */
export const AdmissionVerdict = z.enum(["通过", "不通过", "不适用"]);

/**
 * 停用/隔离的两种收尾方式。⚠ **与 skills 束的 `DisableDialog` 是同一事实**
 * （立即中断 / 跑完当前一轮），三束都引用这一份，不各写一遍。
 */
export const DisableMode = z.enum(["interrupt", "drain"]);

/** 可选范围过滤器的三个消费方（**唯一实现，三处复用**） */
export const ModelConsumer = z.enum(["agent", "skill", "blueprint-policy"]);

/** ⚠ `confidential` 与 `routeModelCall` 用**同一条判据**，不是两套 */
export const ModelPurpose = z.enum(["onsite", "post", "confidential"]);

/** 路由结果两态。⚠ **拒绝也要写 `provenance_events`**（判定顺序第 6 步） */
export const RoutingOutcome = z.enum(["routed", "rejected"]);

/* ══════════════════════ B 组 · MCP（F52–F54 + F129–F131）══════════════ */

/**
 * 🔴 **F129 新增域字段**（原型 `16,684,300` 表头第 2 列逐字 `副作用`）。
 *
 * ⚠ 与 `McpServer.involvesCustomerData`（O-19）**正交，不得合并**：
 *   后者答「数据敏不敏感」，本字段答「**这次调用会不会改变外部世界**」。
 * ⚠ 取值来源（握手探测 vs 人工标注）**原型未演示 ⇒ [待裁]**（`KNOWN_CONTRACT_GAPS.AR2`）。
 *   但**不给「默认只读」**：未标注按最严处理——默认只读会让一个未标注的外发工具
 *   被开放给全体成员，正是 I-28′ 要防的那件事。
 */
export const ToolSideEffect = z.enum(["只读", "对外发送", "写入外部"]);

/**
 * 🔴 **F129**：授权挂在**工具**上（原型逐字 `逐工具授权 · 9 个`），五值闭集。
 *
 * ⚠ 比 O-20 的服务器级三值多 `需人工确认每次` 与 `未开放` 两值。
 * ⚠ **与 O-20 冲突，需人类确认**（O-20 的问题陈述通篇未提 `逐工具` / `副作用` /
 *   `需人工确认每次` / `未开放`）——**本文件不代改 O-20**，登记在 `KNOWN_CONTRACT_GAPS.AR1`。
 * ⚠ 全序**不靠字符串比较**，见下方 `TOOL_AUTH_SCOPE_RANK`。
 */
export const ToolAuthScope = z.enum([
  "全体成员",
  "仅某团队",
  "仅项目负责人",
  "需人工确认每次",
  "未开放",
]);

export type ToolSideEffectT = z.infer<typeof ToolSideEffect>;
export type ToolAuthScopeT = z.infer<typeof ToolAuthScope>;

/**
 * **五值的全序，落成显式序数常量**（F129 逐字要求：不靠字符串比较）。
 *
 * ⚠ 序数是**契约的一部分**，不是实现细节：I-28′ 的封顶不变式写作
 *   `rank(authScope) <= maxScopeFor(sideEffect)`，把 `4/3/2/1/0` 换成别的排法
 *   就换了一条安全边界。
 * ⚠ `需人工确认每次`（1）与前三者**不同类**——前三者答「谁可以」，它答「每次都要人点」。
 *   把它排在 `仅项目负责人`(2) 之下是**裁决**（domain 表逐字），不是自然序。
 *
 * ⚠ `satisfies Record<ToolAuthScopeT, number>` 是这张表的**编译期完整性门控**：
 *   `ToolAuthScope` 加一个值而这里忘了排序，`tsc` 立刻红——
 *   而一个「新值 rank 为 undefined」的比较在运行期恒为 false（读起来像「通过」）。
 */
export const TOOL_AUTH_SCOPE_RANK = {
  全体成员: 4,
  仅某团队: 3,
  仅项目负责人: 2,
  需人工确认每次: 1,
  未开放: 0,
} as const satisfies Record<ToolAuthScopeT, number>;

/**
 * 封顶函数（I-28′ 形式化第一行逐字）：
 * `maxScopeFor(sideEffect) = sideEffect === "只读" ? 4(全体成员) : 1(需人工确认每次)`
 *
 * ⚠ 用 `satisfies Record<ToolSideEffectT, number>` 而不是 `sideEffect === "只读" ? … : …`：
 *   三元式在 `ToolSideEffect` 新增第四个值时**静默把它归进「带副作用」**——
 *   方向恰好是安全的，但没有任何东西会提示有人加了一个值。这张表会红。
 */
export const MAX_SCOPE_RANK_FOR_SIDE_EFFECT = {
  只读: TOOL_AUTH_SCOPE_RANK["全体成员"],
  对外发送: TOOL_AUTH_SCOPE_RANK["需人工确认每次"],
  写入外部: TOOL_AUTH_SCOPE_RANK["需人工确认每次"],
} as const satisfies Record<ToolSideEffectT, number>;

/**
 * 🔴 **I-28′ 的判定纯函数**（F130 落地条 ⑴，与 `checkProjectsColumnSet` 同形）。
 *
 * > 原型 `16,688,300` 逐字：带副作用的工具（对外发送、写入外部）永远不能设为
 * > "全体成员自动调用"，最宽只能到"需人工确认每次"。
 *
 * 等价形式：`副作用 ∈ {对外发送, 写入外部} ⟹ 开放给 ∈ {需人工确认每次, 未开放}`。
 *
 * ⚠ **它是安全不变式不是界面校验**：`setToolAuthScope` 的写路径上必须调它
 *   （F130 ⑵），且 `discoverMcpTools` 重新发现导致 `sideEffect` 变化时必须**当场收紧**
 *   （F130 ⑶——只在「设置授权范围」一个入口校验，会留下「从只读那一侧走进来」的绕过路径）。
 * ⚠ 它是**纯函数**，可脱 HTTP 直测；不要在服务里再写一份 `if`。
 */
export function checkToolScopeCap(input: {
  sideEffect: ToolSideEffectT;
  authScope: ToolAuthScopeT;
}): { ok: true } | { ok: false; reason: "TOOL_SCOPE_EXCEEDS_SIDE_EFFECT_CAP"; maxAllowedRank: number; requestedRank: number } {
  const requestedRank = TOOL_AUTH_SCOPE_RANK[input.authScope];
  const maxAllowedRank = MAX_SCOPE_RANK_FOR_SIDE_EFFECT[input.sideEffect];
  if (requestedRank <= maxAllowedRank) return { ok: true };
  return { ok: false, reason: "TOOL_SCOPE_EXCEEDS_SIDE_EFFECT_CAP", maxAllowedRank, requestedRank };
}

/**
 * 🔴 **I-29′ 的判定纯函数**：服务器级 `authScope` 是**上限**，工具级**只能更严**。
 *
 * ⚠ 与 `checkToolScopeCap` 是**两条独立的门**，都要过：
 *   一个工具可以在服务器上限之内、却仍然越了副作用封顶（反之亦然）。
 * ⚠ 反向断言不可省：服务器 `全体成员` + 工具 `全体成员` ⇒ **允许**，
 *   否则一个「一律更严」的实现会让越界那一侧全绿（I-29′ 表末逐字）。
 */
export function checkToolScopeWithinServer(input: {
  serverScope: ToolAuthScopeT;
  toolScope: ToolAuthScopeT;
}): { ok: true } | { ok: false; reason: "TOOL_SCOPE_EXCEEDS_SERVER_SCOPE" } {
  return TOOL_AUTH_SCOPE_RANK[input.toolScope] <= TOOL_AUTH_SCOPE_RANK[input.serverScope]
    ? { ok: true }
    : { ok: false, reason: "TOOL_SCOPE_EXCEEDS_SERVER_SCOPE" };
}

/** 🔴 新发现工具的默认授权范围（原型面板逐字 `默认全关 · 已开 3`）。**有出处的默认值** */
export const NEWLY_DISCOVERED_TOOL_DEFAULT_SCOPE = ToolAuthScope.enum["未开放"];

/* ───────────── 🟢 F52：工具命名空间（I-20）的机械落点 ───────────── */

/**
 * 🟢 **F52 追加（纯新增，未改动本文件任何既有声明）。**
 *
 * `McpTool.fullName` 原本是裸 `z.string()`，而它上方的注释逐字写着
 * 「全名恒为 `mcp:<服务器>.<工具>`（I-20），与内建 `graph.` / `brain.` 命名空间可区分」——
 * **一条写在注释里、没有任何东西守的不变量**。下面这几个导出把它变成会红的东西。
 *
 * 为什么非守不可：三层权限的第 ② 层（agent 工具白名单）是**按全名**存的。
 * 全名一旦有第二套拼法，白名单里会出现两条指向同一个工具的记录，其中一条永远命中不了——
 * 于是「我明明授权了」和「它调不到」可以同时为真，而两边的数据都自洽。
 *
 * ⚠ 这里**只加不改**：没有动 `McpTool` 的字段类型（那会改变已签核的形状），
 *   校验以纯函数提供，由 F52 的用例与测试在写入路径上调用。
 *   要不要把 `fullName` 收紧成 `McpToolFullName`，是**人类的裁决**，不是本 feature 自取。
 */
export const MCP_TOOL_NAMESPACE_PREFIX = "mcp:";

/**
 * 被产品**保留**的工具命名空间前缀。声明的是前缀，不是工具清单——
 * 具体有哪些 `graph.*` 工具仍是组织配置（`lint-no-builtin-capabilities` 的红线在那边）。
 */
export const RESERVED_TOOL_NAMESPACE_PREFIXES = ["graph.", "brain."] as const;

/**
 * `mcp:<服务器>.<工具>`。服务器段用短横线、工具段用下划线——**刻意不同**：
 * 分隔符是第一个 `.`，两段都允许 `.` 就无法机械还原是哪台服务器。
 */
export const MCP_TOOL_FULL_NAME_RE = /^mcp:[a-z0-9][a-z0-9-]*\.[a-z0-9][a-z0-9_]*$/;

/** Existing server-id convention shared by discovery and response correlation. */
export function serverSlugOf(serverId: string): string {
  return serverId.replace(/^mcp-/, "");
}

/** 唯一构造入口。别在别处拼字符串——拼出来的第二份规则不会有人守。 */
export function mcpToolFullName(serverSlug: string, toolName: string): string {
  const full = `${MCP_TOOL_NAMESPACE_PREFIX}${serverSlug}.${toolName}`;
  if (!MCP_TOOL_FULL_NAME_RE.test(full)) throw new Error(`非法的 MCP 工具全名：${full}`);
  return full;
}

/** 唯一解析入口。非法输入返回 `null`，**不抛**——调用方多半在做判定而非构造。 */
export function parseMcpToolFullName(
  full: string,
): { serverSlug: string; toolName: string } | null {
  if (!MCP_TOOL_FULL_NAME_RE.test(full)) return null;
  const rest = full.slice(MCP_TOOL_NAMESPACE_PREFIX.length);
  const dot = rest.indexOf(".");
  return { serverSlug: rest.slice(0, dot), toolName: rest.slice(dot + 1) };
}

export function isMcpToolFullName(full: string): boolean {
  return MCP_TOOL_FULL_NAME_RE.test(full);
}

/** 内建命名空间判定。与上一个函数**互斥**，由 F52 的测试逐串钉住。 */
export function isReservedToolFullName(full: string): boolean {
  return RESERVED_TOOL_NAMESPACE_PREFIXES.some((p) => full.startsWith(p));
}

/**
 * 🟢 **F52 追加**：`McpServerRow` 上三个正交字段的名字，**落成值**。
 *
 * 「它们是三个字段」这句话几乎无法证伪——任何实现都摆得出三个键。
 * 有了这个数组，测试才能断言「登记的正是这三个、一个不多一个不少」，
 * 并对 `authScope × reviewStatus × connectionStatus` 的**全部组合**证明互不可推导。
 */
export const MCP_ORTHOGONAL_FIELDS = ["authScope", "reviewStatus", "connectionStatus"] as const;

/**
 * 评审状态。**O-20：与 `authScope` / `connectionStatus` 三者正交，禁止合并**（I-17）。
 *
 * 🔴 `已到期待复核` 由 **F131** 补入（原型 `16,683,800`「**期满复核后**才对成员开放」）：
 * 缺这个态时，到期的服务器会静默停在 `待安全评审` 里无人处理——
 * 界面上「到期了」和「还没人看」无法区分。
 */
export const McpReviewStatus = z.enum([
  "待安全评审",
  "已放行",
  "维持隔离",
  "有条件放行",
  "已到期待复核",
]);

/** 运行事实。⚠ **`不可达` 不得写成 `已隔离`**（O-20）：隔离是策略，不可达是事实 */
export const McpConnectionStatus = z.enum(["已连接", "限流中", "已隔离", "不可达", "凭据失效"]);

/** 放行评审的三种结论。⚠ `有条件放行`（工具级粒度）**[待定]**，见 domain ⑧ */
export const McpReviewVerdict = z.enum(["放行", "维持隔离", "有条件放行"]);

/**
 * 四开关，**封闭集合**（O-19）。新增或改可关闭性**必须走 ADR**。
 * ⚠ 断言写「成员集合与契约一致 ∧ 未声明的值不能通过」，**不要 `toHaveLength(4)`**。
 */
export const SecurityPolicySwitchNo = z.union([
  z.literal(1),
  z.literal(2),
  z.literal(3),
  z.literal(4),
]);

/** 三层权限的层名。⚠ 拒绝时**必须可解释是哪一层**（I-27），所以它是响应里的一等值 */
export const PermissionLayer = z.enum(["mcp-scope", "whitelist", "task-package"]);

/* ══════════════════════ C 组 · Agent（F55–F60）══════════════════════ */

/** 发布状态机，**封闭枚举**（O-22④）。`已归档` 作为 `已停用` 的终态子类**不单列** */
export const AgentPublishState = z.enum(["草稿", "待审核", "运行中", "已停用"]);

/** ⚠ 五态闭集；`签名已变更需重新确认` 时**确认前不可用**（I-22） */
export const ToolWhitelistEntryState = z.enum([
  "在授权范围内",
  "越权申请待确认",
  "已准",
  "已否",
  "签名已变更需重新确认",
]);

/** 越权申请的裁决。⚠ **两条签名缺一即流程不合规**且条目不生效（I-29 / V22） */
export const ElevationVerdict = z.enum(["准", "否"]);

/** 会签的两种职能。⚠ 方法论审核人**不在此列**——它裁越权申请就是 `WRONG_REVIEW_FUNCTION` */
export const CountersignRole = z.enum(["securityReviewer", "orgAdmin"]);

/** 降级策略三取值（domain `DegradePolicy`） */
export const DegradePolicy = z.enum(["按阈值降级", "不降级", "跟随组织级"]);

/**
 * 任务类型分级，**封闭四档**，优先级**高于** `DegradePolicy`。
 * ⚠ `含客户机密` ⇒ **禁止降级**；`无合格替代` ⇒ **明确失败**（不是静默继续）。
 */
export const TaskKind = z.enum(["普通生成", "研究", "财务", "合规", "决策辅助", "含客户机密"]);

/** 载入求值的触发事件。⚠ **只能引用 `agenda_segment_id`**（I-36 / D-03a） */
export const LoadRuleTriggerEvent = z.enum([
  "agenda_segment.switched",
  "agenda_segment.state_changed",
]);

/** 互调链的审批态。⚠ 未获批准即终止的链**同样留痕**（`已拒绝` / `已取消`） */
export const CallChainApprovalState = z.enum(["已暂停", "人已批准", "已拒绝", "已取消"]);

/** 批准卡的三个出口（[原型] 逐字） */
export const ApprovalAction = z.enum(["批准执行", "改参数再跑", "不用了"]);

/** 审计时间线的四类事件。⚠ **同一条时间线，不可删除**（I-51） */
export const AuditEntryType = z.enum(["角色变更", "版本", "Agent 调用", "决策"]);

/** 异常严重度两档（原型逐字） */
export const AnomalySeverity = z.enum(["高", "中"]);

/* ══════════════════════ 失败面 ══════════════════════ */

/**
 * 本束的统一失败枚举。**每一个成员都在下方某个操作的 `err` 里出现**。
 *
 * ⚠ **同一种失败在 model / mcp / agent 三侧必须是同一个码**——本束跨三模块，
 *   这是「错误语义是否一致」在**束内**就存在的风险（usecases.md 顶部逐字）。
 *
 * 分三段：① 与已签核束同码同义（下方 `_sharedWith*` 是编译期门控）
 *        ② 本束新增（`usecases.md` 三张表逐条列出，**这里不许多一条**）
 *        ③ 🔴 F129–F131 补入的两条
 */
export const AgentRuntimeError = z.enum([
  /* ── ① 与 artifact / identity 束同码同义 ──────────────────────── */
  /** 依赖不可用。⚠ **保留用户当前输入与最后成功状态**，不得呈现为空态 */
  "DEPENDENCY_UNAVAILABLE",
  /** 并发修改。⚠ **不得静默覆盖**——可刷新 / 对比 / 重新提交 */
  "VERSION_CHANGED",

  /* ── ② 通用（三侧共用）───────────────────────────────────────── */
  /** 非组织管理员执行管理动作。判定属 `org-admin` 束，此处透传 */
  "NOT_ORG_ADMIN",
  /** 角色不足（R5 逐角色） */
  "ROLE_INSUFFICIENT",
  /** 提交人 = 审核/评审人。⚠ 组织内无第二人时**明确阻断**，不降级放行（O-21） */
  "SELF_REVIEW_FORBIDDEN",
  /** 用错职能。⚠ 方法论审核人 ≠ 安全评审人，**两职能不合并**（O-21） */
  "WRONG_REVIEW_FUNCTION",
  /** 过程中权限被撤回 ⇒ 终止后续写操作；已完成步骤按审计规则保留 */
  "PERMISSION_REVOKED_MIDWAY",
  /** 超时。⚠ 已保留输入，可安全重试 */
  "REQUEST_TIMEOUT",
  /** 留痕写入失败。⚠ **硬前置**（I-44）：写不进去 ⇒ 该次调用必须失败，不允许「调用成功但没留痕」 */
  "PROVENANCE_WRITE_FAILED",
  /** 改/删审计条目（I-51）。⚠ 一律被拒**并记安全审计** */
  "AUDIT_IMMUTABLE",
  /** 评审结论未填理由。⚠ 结论**不可删除** */
  "REVIEW_REASON_REQUIRED",

  /* ── ③ 模型侧（20-model）──────────────────────────────────────── */
  /** 五项未全过就启用。⚠ detail **必须指出卡在哪一项**（I-1） */
  "ADMISSION_TESTS_INCOMPLETE",
  /** 选了未启用/待测试模型（I-2）。⚠ 前端**不展示**不可选项（不置灰） */
  "MODEL_NOT_SELECTABLE",
  /** 一个 agent 只能配一个模型（I-3 / O-22③）；组合请选组合记录 */
  "MODEL_ID_MUST_BE_SINGLE",
  /** 组合成员被停用（I-5）。⚠ **不降级为单模型静默运行** */
  "COMPOSITE_MEMBER_DISABLED",
  /** 端点不可达 / 凭据失效（E3）。⚠ **绝不静默换模型** */
  "MODEL_DEPENDENCY_FAILED",
  /** 🔴 **I-11。这条错了等于数据泄露**：含机密但无可用自托管 ⇒ 明确失败，**绝不回落闭源** */
  "NO_LOCAL_MODEL_AVAILABLE",
  /** 尝试把机密送闭源（I-10）。⚠ 计入**越权拦截计数** */
  "CONFIDENTIAL_ROUTE_VIOLATION",
  /** 尝试关开关三 / 开开关四（I-14 / O-19）。⚠ 开关三**任何路径都不可关** */
  "POLICY_SWITCH_LOCKED",
  /** 提交了配置外的合规属性（I-8 / O-38） */
  "COMPLIANCE_ATTR_UNKNOWN",
  /** 改凭据/端点后未重测（A2）。⚠ 状态自动回 `待测试`，并从所有下拉中消失 */
  "RETEST_REQUIRED",
  /** 停用最后一个自托管模型。⚠ 二次确认框须逐字说明「含机密任务将确定性失败」；**是否直接阻断 [待定]** */
  "LAST_SELF_HOSTED_MODEL",

  /* ── ④ MCP 侧（21-mcp）───────────────────────────────────────── */
  /** 调用隔离态服务器（I-19）。⚠ 计入越权拦截计数 */
  "MCP_SERVER_ISOLATED",
  /** 端点不可达。⚠ **必须明确告知，不静默跳过工具调用** */
  "MCP_SERVER_UNREACHABLE",
  /** `限流中`（E2）。⚠ **不静默排队、不丢弃** */
  "MCP_RATE_LIMITED",
  /** 三层第 ① 层拒绝。⚠ 计入拦截计数 */
  "AUTH_SCOPE_DENIED",
  /** 放行未设授权范围（I-25）。⚠ 不允许「已连接但范围未定」 */
  "SCOPE_REQUIRED_ON_RELEASE",
  /** 签名变更未确认（I-22）。⚠ **不自动接受新签名** */
  "TOOL_SIGNATURE_CHANGED",
  /** agent 自行发现 MCP（开关四）。⚠ 计入拦截计数**并记安全审计** */
  "AGENT_CANNOT_DISCOVER_MCP",

  /* ── ⑤ Agent 侧（04-agent）──────────────────────────────────── */
  /** 不存在**或可见性范围外**。⚠ I-52：范围外返回 **404 语义而非 403**，与真的不存在不可区分 */
  "AGENT_NOT_FOUND",
  /** [原型] 硬闸门，逐字「还没配工具白名单，不能发布」；直调接口置 `运行中` 亦被拒（I-28） */
  "TOOL_WHITELIST_EMPTY",
  /** 越权申请未逐条裁决 ⇒ 不得批准发布 */
  "ELEVATION_UNDECIDED",
  /** 越权裁决缺会签（I-29）。⚠ 缺签 ⇒ 条目**不生效** + 审计标「流程不合规」 */
  "COUNTERSIGN_MISSING",
  /** 安全扫描未过（双重门禁之一） */
  "SECURITY_SCAN_PENDING",
  /** 方法论审核未过（双重门禁之二） */
  "METHODOLOGY_REVIEW_PENDING",
  /** 三层求交被拒（I-27）。⚠ **必须说明是哪一层**（`detail.layer`） */
  "EFFECTIVE_PERMISSION_DENIED",
  /** 第 ③ 层缺权限。⚠ [原型] 逐字「权限包里没有 `[去授权]`」；**agent 不能自行加** */
  "TASK_PERMISSION_MISSING",
  /** 模型停用 / MCP 隔离或限流（E3/E4）。⚠ **不静默跳过工具调用、不静默换模型** */
  "AGENT_DEPENDENCY_FAILED",
  /** 已停用。⚠ **已锁版本的在跑项目不受影响**（I-32） */
  "AGENT_DISABLED",
  /** 互调深度 > 2（O-36）。⚠ **在第 3 层终止**并留痕（I-46） */
  "CALL_DEPTH_EXCEEDED",
  /** 组员默认不可私聊（O-24）。⚠ 引导师**逐场**开关，不跨场继承 */
  "PRIVATE_CHAT_DISABLED",
  /** 目标线程已归档/只读（E4）。⚠ 私聊内容**已保留** */
  "TRANSFER_TARGET_READONLY",
  /** 转出缺出处（I-42） */
  "TRANSFER_PROVENANCE_INCOMPLETE",
  /** 导出量过大 ⇒ 转后台任务并给下载回执，**不阻塞页面** */
  "EXPORT_TOO_LARGE",
  /** 社区/外部市场导入（D-06）：phase-1 置灰标 later，接口亦拒 */
  "AGENT_MARKET_NOT_AVAILABLE",

  /* ── ⑥ 🔴 F129–F131 补入 ────────────────────────────────────── */
  /**
   * 🔴 **I-28′**：带副作用的工具越过授权范围封顶（F130）。
   * ⚠ 判据在 `checkToolScopeCap`，**服务端强制**——不得只在前端置灰。
   */
  "TOOL_SCOPE_EXCEEDS_SIDE_EFFECT_CAP",
  /**
   * 🔴 **I-29′**：工具级授权范围宽于服务器级上限（F129）。
   * ⚠ 与上一条是**两条独立的门**：一个工具可以在服务器上限内却仍越了副作用封顶。
   */
  "TOOL_SCOPE_EXCEEDS_SERVER_SCOPE",
  /**
   * 🔴 **I-30′**：隔离期内以非平台组身份调用（F131）。
   * ⚠ 期内**平台组可调用**（反向断言不可省），且每一次调用（含被拒的尝试）**全量留痕**，
   *   不受开关二「涉客户数据才留痕」影响。
   * ⚠ `平台组` 的判据 **[待裁]** → `KNOWN_CONTRACT_GAPS.AR3`。
   */
  "MCP_SERVER_IN_QUARANTINE",

  /* ── ⑦ ⚠⚠ 草案（#660，尚未经人类签核）→ `KNOWN_CONTRACT_GAPS.AR11` ─── */
  /**
   * ⚠⚠ **草案码**，只服务 `selfPublishToollessAgent`（见该操作的头注）。
   * 目标 agent 不在 `草稿` 态。自助发布**只**是 `草稿 → 运行中` 的一条边；
   * 已进 `待审核` 的 agent 已经踏上评审路径，**不得**用自助发布抄近道绕过
   * `decideAgentPublish`——那正好就是 I-28/O-21 要防的那件事。
   */
  "AGENT_NOT_DRAFT",
  /**
   * ⚠⚠ **草案码**，只服务 `selfPublishToollessAgent`。
   * agent 已经有工具白名单条目或 skill 挂载 ⇒ **它有可被评审的能力面**，
   * 必须走完整的 `submitAgentForReview` → `decideAgentPublish` 双人路径。
   * ⚠ 这条码存在的唯一意义，是让「无能力面」这个豁免前提**在服务端被强制**，
   *   而不是靠调用方自觉。它红了不是用户做错了事，是这个 agent 不该走这条路。
   */
  "AGENT_NOT_TOOLLESS",
  /**
   * #660 —— agent 还没有**可执行定义**（`agents.instructions` 为 NULL 或全空白）。
   * `agent_versions.instructions` 是 NOT NULL，没有它就铸不出可执行版本；
   * 铸不出版本，发布出去的 agent 发消息仍然 422。
   * ⚠ 明确拒绝，**不用 `role`/`name` 兜底拼一段出来** —— `role` 是角色标签不是系统提示词，
   *   运行时会真的按它执行（`design-deltas/agent-instructions` 逐字禁止这条捷径）。
   */
  "AGENT_NO_EXECUTABLE_DEFINITION",
  /**
   * ⚠⚠ **草案码**，只服务 `selfPublishToollessAgent`。
   * agent 的 `visibility` 是 `仅某组`，而**没有任何地方记录过是哪个组**——
   * `createAgent.in` 收 `visibility` 却不收 team，`capability_listings` 的
   * `capability_listings_team_only_needs_team` 又要求 `team-only` 必须带
   * `owner_team_id`。⇒ 这条边**无法诚实地把它登记进能力目录**。
   * ⚠ 落成一个明确的拒绝，而**不是**"退而求其次写成 `org-wide`"——
   *   后者是把一个本应受限的 agent 悄悄开放给全组织，正是 I-28 一族要防的形状。
   */
  "AGENT_VISIBILITY_UNSUPPORTED",
]);

type AgentRuntimeErrorT = z.infer<typeof AgentRuntimeError>;
type ArtifactErrorT = z.infer<typeof ArtifactError>;
type PermissionReasonT = z.infer<typeof PermissionReason>;

/**
 * **跨束同码同义的编译期门控**（`pnpm --filter @repo/contracts run typecheck` 会红）。
 *
 * 交集类型 `ArtifactErrorT & AgentRuntimeErrorT` 只接受**两个枚举都有**的字面量：
 * 任何一侧改名、拼错、或有人在本束「另起一份名字」，这里立刻不通过类型检查。
 *
 * ⚠ 为什么不 import 枚举本身：`artifact` 是 phase-00 已签核的更内层束，
 *   直接 import 会让本束的失败面随它变动。这里要的是「同名是刻意的」的**证明**，
 *   不是依赖（同 `project.ts` 对 `DEPENDENCY_UNAVAILABLE` 的处理）。
 */
const _sharedWithArtifact = [
  "DEPENDENCY_UNAVAILABLE",
  "VERSION_CHANGED",
] as const satisfies readonly (ArtifactErrorT & AgentRuntimeErrorT)[];

/**
 * **本束与 `identity.PermissionReason` 的重叠是空的——这是结论，不是遗漏。**
 *
 * 本束的三层权限拒绝走 `EFFECTIVE_PERMISSION_DENIED` + `detail.layer`，
 * 组织/项目层的拒绝由 `identity` 束判定后**透传**（`NOT_ORG_ADMIN` / `ROLE_INSUFFICIENT`
 * 是本束的名字，与 `PermissionReason.ADMIN_NOT_SUPERUSER` / `PROJECT_ROLE_INSUFFICIENT`
 * **不同名**）。
 *
 * ⚠ 这个空交集本身要被钉住：下面这行断言「本束没有任何一个码与 `PermissionReason` 同名」。
 *   若将来有人在本束加一个 `ADMIN_NOT_SUPERUSER`，`never[]` 的 `satisfies` 会红——
 *   那时要做的是**引用**而不是再声明一遍。
 * ⚠ 命名差异本身已登记为 `KNOWN_CONTRACT_GAPS.AR4`（它是真实的跨束不一致，不是本束能单方修的）。
 */
const _noOverlapWithIdentity = [] as const satisfies readonly (PermissionReasonT &
  AgentRuntimeErrorT)[];

/* ══════════════════════ 实体 ══════════════════════ */

/** 组合模型的成员。⚠ 成员必须**各自已通过测试**，组合本身**还要再走一次五项测试** */
export const CompositeMember = z
  .object({
    modelId: z.string(),
    /** 成员被停用 ⇒ 整个组合 `COMPOSITE_MEMBER_DISABLED`，**不降级为单模型静默运行**（I-5） */
    role: z.string(),
  })
  .strict();

/** 可选模型候选。⚠ 每条带 `kind` 徽标与合规属性——**过滤在服务端**，前端不得自行放宽 */
export const ModelCandidate = z
  .object({
    modelId: z.string(),
    displayName: z.string(),
    kind: ModelKind,
    shape: ModelShape,
    /** ⚠ 受控枚举由组织配置（I-8 / O-38），**不是产品内置常量** */
    complianceAttrs: z.array(z.string()),
  })
  .strict();

/**
 * 管理台看到的模型池一行（#1381 design-delta，收口 `POOL_LISTING_GAP`）。
 *
 * ⚠ 与 `ModelCandidate`（选择器用，五个字段）**不是同一份清单**——本类型是给管理台的，
 *   带 vendor / 单价 / 上下文窗口；`listSelectableModels` 刻意不带这些（I-2）。
 * ⚠ 没有 `credential` 也没有 `endpoint`：只有 `credentialConfigured`——是否已配置凭据的
 *   一个布尔位，凭据本身**只写不读**（I-6），与 `registerModel.in` 同一份禁令。
 */
export const ModelPoolRow = z
  .object({
    modelId: z.string(),
    status: ModelStatus,
    kind: ModelKind,
    shape: ModelShape,
    vendor: z.string(),
    displayName: z.string(),
    capabilityTags: z.array(z.string()),
    contextWindow: z.number().int().positive(),
    unitPrice: z.number().nonnegative(),
    complianceAttrs: z.array(z.string()),
    members: z.array(CompositeMember),
    credentialConfigured: z.boolean(),
  })
  .strict();

/**
 * 每次模型调用前的一条判定记录（`RoutingDecision`）。
 * ⚠ **记录中不得包含机密内容原文**（I-13），只记标记与依据 id。
 */
export const RoutingDecision = z
  .object({
    decisionId: z.string(),
    callId: z.string(),
    containsConfidential: z.boolean(),
    /** ⚠ 机密性逐项判自 Context Pack 各 item 的 `artifactVersionId`，**不得自行另查一套库**（I-13 / X-7） */
    evidenceMarks: z.array(z.string()),
    candidateModelIds: z.array(z.string()),
    selectedModelId: z.string().nullable(),
    outcome: RoutingOutcome,
    reason: z.string(),
    at: z.string(),
  })
  .strict();

/** 五项判读记录。⚠ **append-only**（I-7）：改判**产生第二条**，历史不被覆盖 */
export const AdmissionTestRecord = z
  .object({
    recordId: z.string(),
    modelId: z.string(),
    item: AdmissionTestItem,
    verdict: AdmissionVerdict,
    /** ⚠ O-35：**不打分、不设分数线**，本字段**必填** */
    evidence: z.string().min(1),
    judgedBy: z.string(),
    judgedAt: z.string(),
  })
  .strict();

/**
 * MCP 服务器行。⚠ **三字段各自独立返回**，不因界面合并展示而丢失任一维度（I-17）。
 * ⚠ 非管理员的返回体**不含端点与凭据**（I-6）——所以 `endpointHint` 是粗粒度的两值。
 */
export const McpServerRow = z
  .object({
    serverId: z.string(),
    name: z.string(),
    /** ⚠ **必填**——它承载「这台服务器是干什么的、可不可信」的判断依据 */
    description: z.string().min(1),
    /** ⚠ 对非管理员只给粗粒度提示，**不给端点原值**（I-6） */
    endpointHint: z.enum(["内网", "外网"]),
    /** ① 授权范围（服务器级**上限**，工具级只能更严） */
    authScope: ToolAuthScope,
    /** ② 流程状态 */
    reviewStatus: McpReviewStatus,
    /** ③ 运行事实 */
    connectionStatus: McpConnectionStatus,
    /**
     * 🔴 **F131**：隔离期截止时刻。⚠ **是时间戳不是布尔**——
     * 布尔答不了「还剩几天」「到期了没有」，而这两件事界面上都要显示、待办里都要用。
     * `null` = 非第三方源 / 未进入隔离期。
     */
    quarantineUntil: z.string().nullable(),
    involvesCustomerData: z.boolean(),
    isEgress: z.boolean(),
    /**
     * issue #1928——发现出的工具个数。⚠ **不是「工具调用量」**（那个区块 phase-1 留空，
     * D-07，见上）——这里是「这台服务器有多少个已知工具」，来自 `mcp_tools` 表的行数，
     * 与调用次数无关。`.default(0)` 只是为了不破坏本文件已有的、未显式传这个字段的测试
     * 夹具，**不代表新服务器的语义默认值是 0**——调用方总是显式传实际计数。
     */
    toolCount: z.number().int().min(0).default(0),
    /** issue #1928——上次发现（首次注册或重新发现）的时刻。`null` = 从未发现过。 */
    lastDiscoveredAt: z.string().nullable().default(null),
    /** issue #1928——是否配置了鉴权凭据。⚠ 只是布尔位，`credentialConfigured` 在
     *  `credential-endpoint-hidden.test.ts` 里是**全局豁免**的字段名（同 `listModelPool`
     *  的先例）——它是唯一允许透出的「有没有配」，不是凭据本身。 */
    credentialConfigured: z.boolean().default(false),
  })
  .strict();

/** MCP 工具。⚠ 全名恒为 `mcp:<服务器>.<工具>`（I-20），与内建 `graph.` / `brain.` 命名空间可区分 */
export const McpTool = z
  .object({
    description: z.string().optional(),
    /** Missing inputSchema means legacy catalog metadata, never execution-ready. */
    inputSchema: z.record(z.unknown()).optional(),
    outputSchema: z.record(z.unknown()).optional(),
    fullName: z.string(),
    serverId: z.string(),
    signature: z.string(),
    /** 用于 I-22 的签名变更检测 */
    schemaFingerprint: z.string(),
    /** 🔴 F129。⚠ 与 `McpServer.involvesCustomerData` **正交，不得合并** */
    sideEffect: ToolSideEffect,
    /** 🔴 F129。⚠ 新发现的工具恒为 `未开放`（`NEWLY_DISCOVERED_TOOL_DEFAULT_SCOPE`） */
    authScope: ToolAuthScope,
  })
  .strict();

/**
 * `discoverMcpTools` / `discoverRemoteMcpTools` 共用的产物形状。
 * ⚠ 两条操作各自的 `in` 不同（前者假定服务器已注册只传 `serverId`，后者带一个待发现的
 *   端点），但「发现出来了什么」这件事只有一份形状——**不在两处各写一遍**。
 */
export const McpDiscoveryResult = z
  .object({
    tools: z.array(McpTool),
    added: z.array(z.string()),
    /** ⚠ 删除的工具在引用它的 agent 上标为「工具已不存在」，**不静默消失** */
    removed: z.array(z.string()),
    signatureChanged: z.array(z.string()),
    /** 🔴 F130 ⑶：本次因 `sideEffect` 变化而被**当场收紧**的工具 */
    tightenedByCapRecheck: z.array(
      z
        .object({
          toolFullName: z.string(),
          fromAuthScope: ToolAuthScope,
          toAuthScope: ToolAuthScope,
          newSideEffect: ToolSideEffect,
        })
        .strict(),
    ),
  })
  .strict();

/** 放行评审记录。⚠ 理由**必填且不可删除**；`放行` 时 `authScopeSet` **必填**（I-25） */
export const ReviewRecord = z
  .object({
    reviewId: z.string(),
    serverId: z.string(),
    reviewerId: z.string(),
    at: z.string(),
    verdict: McpReviewVerdict,
    reason: z.string().min(1),
    /** 有条件放行时的工具级粒度。⚠ 该模式**[待定]**（domain ⑧） */
    grantedToolIds: z.array(z.string()),
    authScopeSet: ToolAuthScope.nullable(),
  })
  .strict();

export const McpIsolationResult = z
      .object({
        serverId: z.string(),
        connectionStatus: McpConnectionStatus,
        affectedAgentIds: z.array(z.string()),
        interruptedCalls: z.number().int().nonnegative(),
        requestId: z.string().uuid().optional(),
        mode: DisableMode.optional(),
        localAcknowledgedCalls: z.number().int().nonnegative().optional(),
        pendingCalls: z.number().int().nonnegative().optional(),
        unconfirmedCalls: z.number().int().nonnegative().optional(),
        completedCalls: z.number().int().nonnegative().optional(),
        remoteOutcome: z.literal("unknown").optional(),
      })
      .strict();

/** 四开关。⚠ **封闭集合**；界面文案随「留痕保留期」参数**动态渲染**，不得写死「180 天」（I-24） */
export const SecurityPolicy = z
  .object({
    /** ①「新服务器默认隔离，需人工评审后放行」——允许关，需二次确认并留痕 */
    isolateNewServers: z.boolean(),
    /** ②「涉客户数据的工具调用全量留痕」——允许关，需二次确认并留痕 */
    logCustomerDataCalls: z.boolean(),
    /** ③「客户机密材料仅允许本地模型处理」——⚠ **任何路径都不可关**（只读常开） */
    confidentialLocalOnly: z.literal(true),
    /** ④「允许 agent 自行发现新 MCP 服务器」——⚠ phase-1 **无打开入口，直调 API 亦被拒** */
    agentSelfDiscoversMcp: z.literal(false),
    /** ⚠ 保留期天数**读参数**（17-gov，本束只读），界面据此渲染；**不得在任何一侧写死** */
    provenanceRetentionDays: z.number().int().positive(),
  })
  .strict();

/** 工具白名单条目（三层权限的第 ②）。⚠ 粒度到**工具**而非服务器 */
export const ToolWhitelistEntry = z
  .object({
    toolFullName: z.string(),
    state: ToolWhitelistEntryState,
    /** null = 尚未裁决；⚠ **只有一条签名时该条目不生效**，审计标「流程不合规」 */
    elevationDecision: z
      .object({
        verdict: ElevationVerdict,
        reason: z.string().min(1),
        securityReviewerSig: z.string().nullable(),
        orgAdminSig: z.string().nullable(),
      })
      .strict()
      .nullable(),
  })
  .strict();

/** skill 挂载。⚠ **必须到版本粒度**（X-10 跨 `skills` 束） */
export const SkillMount = z.object({ skillId: z.string(), skillVersion: z.number().int().positive() }).strict();

/** Agent 库行（[原型] 列顺序逐字） */
export const AgentRow = z
  .object({
    agentId: z.string(),
    initials: z.string(),
    name: z.string(),
    role: z.string(),
    /**
     * #1705（#728 D-1）—— 简短角色头衔（如「战略分析师」），**与 `role`（职责一句话）
     * 是两个不同的字段，刻意不同名**：`role` 早已存在且被
     * `design-deltas/agent-instructions/design-signoff.md` 保护，不得挪作他用；
     * `roleLabel` 是 D2/D5 面板要展示的短标签（「Ava · 战略分析师」的后半段）。
     */
    roleLabel: z.string(),
    visibility: z.enum(["全组织可用", "仅某组"]),
    publishState: AgentPublishState,
    modelId: z.string().nullable(),
    skillCount: z.number().int().nonnegative(),
    /**
     * 「调用次数/月」。⚠ **phase-1 恒为 null**（D-07）——
     * 返回 0 会被读成「这个月没人用」，而真相是「我们还没做这个统计」。
     */
    monthlyCallCount: z.null(),
  })
  .strict();

/** 线程级在场条目 */
export const AgentPresence = z
  .object({
    agentId: z.string(),
    name: z.string(),
    /** ⚠ `跑批中` 的 agent 在议程环节切换时**不被强制换出**（E4） */
    presence: z.enum(["在场", "静音", "跑批中", "依赖失败"]),
    agentVersionId: z.string(),
  })
  .strict();

/** tool-call 四要素记录。⚠ 缺 `agentVersion`/`skillVersion`/`modelId`/`permissionSnapshot` 任一项即审计不完整（I-48） */
export const ToolCallRecord = z
  .object({
    recordId: z.string(),
    callId: z.string(),
    /** ⚠ 内建（`graph.`/`brain.`）与 MCP（`mcp:<服务器>.<工具>`）命名空间**必须可区分**（I-20） */
    signature: z.string(),
    hitCount: z.number().int().nonnegative(),
    /** ⚠ **逐条独立**，不是整体一个状态 */
    runState: z.enum(["成功", "失败", "被拒", "试跑"]),
    durationMs: z.number().int().nonnegative(),
    tokens: z.number().int().nonnegative(),
    callerAgentId: z.string(),
    agentVersion: z.string(),
    skillVersion: z.string().nullable(),
    modelId: z.string(),
    permissionSnapshot: z.string(),
    grantingLayer: PermissionLayer.nullable(),
  })
  .strict();

/** 异常条目。⚠ 判据 = **24 小时滚动窗口均值的 10 倍**（O-36），**不是绝对阈值** */
export const Anomaly = z
  .object({
    anomalyId: z.string(),
    severity: AnomalySeverity,
    subjectId: z.string(),
    /** ⚠ 限速是**系统动作，不等人** */
    rateLimited: z.boolean(),
    handled: z.boolean(),
    detectedAt: z.string(),
    /** ⚠ 限速与拦截**本身是审计事件，且对当事人可见** */
    visibleToSubject: z.literal(true),
  })
  .strict();

/**
 * **禁止存在的路由**（本束）。
 * 交付物是**一条断言它不存在的测试**，不是一个接口——理由同 N-5：
 * 「『没有』这件事本身没人会去验」。
 */
export const AGENT_RUNTIME_FORBIDDEN_ROUTES = [
  {
    route: "POST /mcp-servers/discover-by-agent",
    why: "开关四：phase-1 **不提供打开能力**（只读常关，O-19）。裁决取「不提供该 API」而非「提供但恒拒」——agent 自行接入 MCP 是权限静默扩大的最短路径（I-21）。",
  },
  {
    route: "PATCH /audit/entries/:entryId",
    why: "I-51：四类事件同一条时间线，**不可删除、不可修改**。任何删除/修改请求一律被拒并记安全审计——但一条恒 403 的路由仍然宣告了一种系统不该提供的能力。",
  },
] as const;

/**
 * #595 A2 —— `setAgentSkillPins.err` 的**独立枚举**（而不是内联 `as const`）。
 *
 * ⚠ 与 `updateAgentDefinition`/`mountSkill` 等本文件里的其它写操作不同，特意导出成
 *   独立 `z.enum`：`all-exceptions.filter.ts` 是**允许列表**，未登记的 `reasonCode`
 *   被静默丢掉——这条教训在 #595 段 2 现场撞过（同一个 bug 第八次），
 *   独立导出是为了让 controller 与过滤器都能 `import` 同一份，不必手抄一遍值。
 */
export const AgentSkillPinsError = z.enum([
  "ROLE_INSUFFICIENT",
  "AGENT_NOT_FOUND",
  "AGENT_NOT_PUBLISHED",
  "VERSION_CHANGED",
  "SKILL_VERSION_NOT_FOUND",
]);
