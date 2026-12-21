/**
 * Shared enums, error codes, and human-interview value objects for the interview contract.
 */
import { z } from "zod";
import { ConsentItemKey, ConsentBits as SharedConsentBits } from "../consent-item";

/* ─────────────────────────── 枚举（对应 domain.md）─────────────────────────── */

/**
 * 访谈来源。**这是本束最硬的一条分界线**（I-28）。
 * · `human`   —— 真人受访者。**只有它能支撑「强」洞察、能进决策依据**
 * · `virtual` —— 虚拟用户画像推演访谈。是主线的一等公民（推演也要做），
 *                但它**不是证据**：标强 / 进决策依据一律接口层拒绝
 */
export const InterviewSourceKind = z.enum(["human", "virtual"]);

/**
 * 本场角色。**⚠ 不是 `identity.ProjectRole`**——访谈里**没有引导师、没有组长**。
 *
 * · `researcher`   —— 主持本场的研究员（`coResearcher` 可改，最终确认权归 `researcher`）
 * · `coResearcher` —— 联合主持
 * · `subject`      —— 受访者。**不持项目角色**，走一次性令牌（uc-6-3）
 * · `observer`     —— 观察者。⚠ **不可读对象表**（含联系方式与未发布的研究意图）
 * · `recorderAgent`—— 记录 agent（Echo）。⚠ **只能写转写，不写任何状态字段**（R5）
 */
export const SessionRole = z.enum([
  "researcher", "coResearcher", "subject", "observer", "recorderAgent",
]);

/** 列表范围切换器的三档 */
export const InterviewScopeKind = z.enum(["project", "research", "none"]);

/**
 * 数字专家访谈的唯一工作流状态。历史卡、详情、步骤和主操作只能投影这个字段，
 * 不得各自维护第二份布尔组合（Phase 04 / I-1）。
 */
export const DigitalInterviewStatus = z.enum([
  "draft",
  "topic_pending",
  "experts_pending",
  "questions_pending",
  "running",
  "report_pending",
  "completed",
  "failed",
]);

/** 大纲状态。⚠ 以 `pending_confirm` 进现场**由服务端拒绝**，不只是前端标记（I-10） */
export const OutlineStatus = z.enum(["pending_confirm", "confirmed"]);

/** 提纲段落完成态。⚠ **只有人能写**（I-6，`origin: ai` 一律 `AI_WRITE_FORBIDDEN`） */
export const OutlineSectionStatus = z.enum(["done", "deferred"]);

/**
 * 研究问题覆盖度（F92，uc-6-4 R3 步骤7 / AC1）。同样**只有人能写**。
 *
 * ⚠ **四取值，`not_applicable` 是独立第四态，不是 `uncovered` 的别名**：
 *   `not_applicable`（不适用本人）＝「这个 RQ 本就不该问这位受访者」，
 *   `uncovered`（尚未覆盖）＝「该问、还没问到」——两者在 UC-6.5 证据矩阵的
 *   下游解读完全不同（前者不计入"未覆盖"统计，见 A2）。合并这两个值会让
 *   "未覆盖" 的计数把"不适用"也算进去，产出失真的覆盖率。
 */
export const RqCoverageValue = z.enum(["covered", "partial", "uncovered", "not_applicable"]);

/**
 * 证据矩阵格子取值（**五取值**，uc-6-5 R3 step4 / AC4）——`强 / 弱 / 未提及 / 附和 / 反例`。
 * ⚠ `appeasement`（附和）与 `counterexample`（反例）是文档此前完全没有、且语义关键的
 *   两个取值：前者**不计入强度合计**（AC5，从众风险/非独立证据），后者**不可被合并主题、
 *   拆分主题或调整证据权重抹掉**（AC4/E4，`COUNTEREXAMPLE_WOULD_VANISH` 的守护对象）。
 *   五取值必须**两两不同**且在界面上有五种可辨识视觉——`appeasement`/`counterexample`
 *   不能长得像 `weak`（R8）。
 */
export const EvidenceStrength = z.enum([
  "strong", "weak", "not-mentioned", "appeasement", "counterexample",
]);

/**
 * 同意书四位。
 *
 * ⚠ **2026-08-05 coord-main 经人类授权裁决（issue #533）：与 `recording` 束收敛为同一份。**
 *   本处原本自己声明四位，`recording.RecordingConsentItem` 另外声明三项（少 `attribution`），
 *   前三位逐字相同却互不知情。裁决判定那是遗漏，两处合并到 `./consent-item`：
 *   本名字现在是 `ConsentItemKey` 的**别名**（同一个对象，不是内容相同的第二份声明）。
 *   ⇒ 原先「两者故意不合并」的说法**已被推翻**，`KNOWN_CONTRACT_GAPS.C_ITV_2` 同步改为已裁。
 */
export const ConsentKey = ConsentItemKey;

/** 建议来源。⚠ `human_observer` 的私密建议**不经 AI 加工原样呈现**并标出提出人 */
export const SuggestionOrigin = z.enum(["ai", "human_observer"]);

/**
 * `origin: "ai"` 建议的三个子类（F91，uc-6-4 R3 步骤6）。⚠ **不与 `SuggestionOrigin` 重复声明
 * 同一件事**——`origin` 答的是「谁产出的」（ai / human_observer），这里答的是「这条 ai 建议
 * 属于哪一类」；`origin: "human_observer"` 时本字段恒 `null`（观察员私密建议不再细分子类）。
 */
export const AiSuggestionKind = z.enum(["followup", "clarify", "counter_example"]);

/** 对建议的处置。⚠ 四出口 `[使用][编辑后用][稍后][忽略]` 语义各不相同（uc-6-4 R3 步骤6）：
 * `later` **留在待办不消失**，`dismiss` **留痕并回流 agent 改进**——两者不可合并成一个值。 */
export const SuggestionOutcome = z.enum(["adopt", "edit-adopt", "later", "dismiss"]);

/** 撤回发起方。`staff-assisted` = 代其发起并留痕 */
export const WithdrawalOrigin = z.enum(["portal", "staff-assisted"]);

/** 受访者自助请求的类型 */
export const SubjectRequestKind = z.enum(["transcript-copy", "erasure", "consent-change"]);

/** 联系方式的读取意图——**取到明文也写审计**，不只是被拒时写（I-21） */
export const ContactRevealPurpose = z.enum(["booking", "follow-up", "compliance"]);

/**
 * 本束失败模式全集（`usecases.md` 的统一失败枚举表逐条落地）。
 * ⚠ **拒绝响应不得泄露资源是否存在**：`NO_INTERVIEW_ACCESS` 同时用于「无权」与「不存在」，
 *   响应体必须**逐字节不可区分**（uc-6-0/E3 的枚举探测面）。
 */
export const InterviewError = z.enum([
  "INTERVIEW_CONTRACT_UPGRADE_REQUIRED",
  /** 无权 **或** 不存在。两者不可区分是**安全属性**不是文案疏漏 */
  "NO_INTERVIEW_ACCESS",
  /** 切换器里出现无权范围 ⇒ 该档位**不显示**（服务端过滤，不返回全量再前端过滤） */
  "SCOPE_NOT_VISIBLE",
  /** 挂载目标已删除/归档 ⇒ 挂载关系失效但**产出未丢失**（E1，不静默丢弃） */
  "STEP_CLOSED_OR_ARCHIVED",
  /** 🔗 与 phase-00 `artifact.ArtifactError` 同码同义（D-30） */
  "REQUIRES_PINNED",
  /** 试图写 `用过 N 次` ⇒ 该字段是统计值（I-8）。契约里**根本没有这个入参** */
  "TEMPLATE_STAT_READONLY",
  "TEMPLATE_VERSION_CHANGED",
  /** 抽取草案未确认即被引用（V3）——草案**不入库** */
  "TEMPLATE_DRAFT_NOT_CONFIRMED",
  /** 段落缺目标或问法 < 2（I-11）。⚠ **是否阻断进现场＝[待定 D-6]** */
  "OUTLINE_INCOMPLETE",
  /** 以 `pending_confirm` 进现场 ⇒ **服务端拒绝**，不只是前端标记（I-10） */
  "OUTLINE_NOT_CONFIRMED",
  /** 重新生成会覆盖已手改段落（A3）。取消则修改保留 */
  "OUTLINE_OVERWRITE_NEEDS_CONFIRM",
  /** 合计时长超研究计划参数。⚠ 提示文案必须引用**参数值**，不得写死 60（I-12） */
  "DURATION_EXCEEDS_PLAN",
  /** 保留期/控制方/联系人/合规邮箱任一缺失 ⇒ **不发授权链接**（E2）：
   *  发一份告知不完整的同意书**比不发更糟** */
  "RETENTION_PARAMS_MISSING",
  /** 令牌不存在/过期/已撤销/已使用 —— **四种共用一个码**，⚠ 不泄露任何访谈内容，
   *  也不提示「这个链接以前是有效的」 */
  "TOKEN_INVALID",
  /** 令牌越出本人数据切片（I-14），同时写安全审计 */
  "TOKEN_SCOPE_VIOLATION",
  /**
   * 员工试图写他人同意位（I-1）。
   * ⚠ **这一条对应的是「不应存在的接口」**：本束**不提供**任何写他人同意位的操作。
   *   它写在枚举里的唯一目的，是让门控能对「构造出来的写请求」断言被拒。
   */
  "CONSENT_STAFF_READONLY",
  /** 必需受访者未提交即开始 ⇒ 硬门禁（I-3）。**前端禁用而后端放行不算实现** */
  "CONSENT_REQUIRED",
  /** ⚠ **最严重的失败模式是「系统认为已授权但本人没提交」**——写库失败**绝不能显示成功** */
  "CONSENT_WRITE_FAILED",
  /** 以受访者最后一次提交为准，**不静默覆盖**（V14） */
  "CONSENT_VERSION_CONFLICT",
  /** `origin: ai` 写提纲完成态 / RQ 覆盖态 ⇒ 拒（I-6，「勾选权在你」） */
  "AI_WRITE_FORBIDDEN",
  /** 建议无来源时间码 ⇒ **生成端拒绝落库**（I-5） */
  "SUGGESTION_NO_SOURCE",
  /** 受访者端请求建议字段 ⇒ **服务端不下发**（I-34），响应体中不含该字段 */
  "SUGGESTION_NOT_FOR_SUBJECT",
  /** ⚠ 虚拟来源标强洞察 / 进决策依据 ⇒ **接口层拒绝，不是按钮置灰**（I-28） */
  "VIRTUAL_SOURCE_FORBIDDEN",
  /** 确认无来源的候选（I-29） */
  "INSIGHT_NO_EVIDENCE",
  /** 合并/调权会抹掉唯一反例 ⇒ 阻断（I-26 / E4） */
  "COUNTEREXAMPLE_WOULD_VANISH",
  /** 普遍性断言但独立受访者 < 5（I-27 / O-16）。错误 detail 带**实际人数** */
  "GENERALIZATION_UNSUPPORTED",
  /** 上下级被排进同场 ⇒ 默认拆场；强行同场需二次确认（I-25） */
  "SPLIT_SESSION_REQUIRED",
  /** 同组织人数超研究计划参数（E5） */
  "SAME_ORG_LIMIT",
  /** 无权限或 **agent 主体**请求明文联系方式 ⇒ 拒，**被拒也写审计**（I-21） */
  "CONTACT_PLAINTEXT_DENIED",
  /** 无联系方式即发授权链接 ⇒ 状态停在「待确认」（E1） */
  "CONTACT_REQUIRED",
  /** agent 试图直接外发预约 ⇒ 拒，**只生成草稿**（I-24 / D-28，外发邮件恒 R3） */
  "OUTBOUND_REQUIRES_HUMAN",
  /** 未归组对象的转写回流 ⇒ 回流目标缺失（A1） */
  "SUBJECT_NOT_GROUPED",
  /** ⚠ **撤回中是独立状态**，不是 404 也不是成功 */
  "WITHDRAWAL_IN_PROGRESS",
  /** ⚠ **物理删除未真正完成前不得发出回执**（E3）；材料保持不可读 + 告警重试 */
  "ERASURE_NOT_COMPLETE",
  /** 文字稿副本生成失败 ⇒ 可重试，**不静默失败**（E5） */
  "COPY_GENERATION_FAILED",
  /** 转写失败 ⇒ 单列可重试，逐字稿**留可见缺口**，**不静默丢段**（E8） */
  "TRANSCRIPTION_FAILED",
  /** ⚠ 副驾驶是**增强不是依赖**：不可用时**现场记录必须继续可用**（E9） */
  "COPILOT_UNAVAILABLE",
  /** 大纲/抽取/建议人选的 AI 不可用 ⇒ **保留上一版**，可手工继续 */
  "AI_GENERATION_UNAVAILABLE",
  /** 各 UC 的并发态统一码 */
  "CONCURRENT_MODIFICATION",
  /** 各 UC 通用：已保留当前输入与最后成功数据，可安全重试 */
  "DEPENDENCY_UNAVAILABLE",
  /** 数字专家访谈草稿缺名称或标签。主题只能由确认步骤写入。 */
  "DIGITAL_INTERVIEW_INPUT_INVALID",
  /** 深度报告的有效回答数或序列化材料长度超限，未截断，也未调用模型。 */
  "DIGITAL_INTERVIEW_REPORT_TOO_LARGE",
  /** 数字专家访谈试图跳过确认步骤。 */
  "DIGITAL_INTERVIEW_STEP_INVALID",
  /** 同一幂等请求键携带了不同的规范化 payload。 */
  "IDEMPOTENCY_KEY_REUSED",
  /** 🔗 与 `context-pack.ContextPackReason` 同码同义：操作过程中权限被撤回 */
  "PERMISSION_REVOKED_MIDWAY",
]);

/* ─────────────────────────────── 值对象 ─────────────────────────────── */

/** 列表范围。`kind: "none"` = 不属于任何项目的独立访谈（它照样存在，不是异常） */
export const InterviewScope = z.object({
  kind: InterviewScopeKind,
  projectId: z.string().nullable(),
  researchProjectId: z.string().nullable(),
}).strict();

/** 列表行 */
export const InterviewRow = z.object({
  interviewId: z.string(),
  title: z.string(),
  /** ⚠ 真人 / 虚拟必须在**行级**可分辨，不能只在汇总里分 */
  sourceKind: InterviewSourceKind,
  scope: InterviewScope,
  tags: z.array(z.string()),
  archived: z.boolean(),
  whenAt: z.string().nullable(),
}).strict();

/** 模板列表行——**名称/用过N次/一句话/题数/时长区间** 五要素 */
export const TemplateRow = z.object({
  templateId: z.string(),
  name: z.string(),
  /** ⚠ **统计值，只读**（I-8）。任何写它的入参在契约里根本不存在 */
  usedCount: z.number().int().nonnegative(),
  oneLiner: z.string(),
  questionCount: z.number().int().nonnegative(),
  minutesRange: z.object({
    min: z.number().int().nonnegative(), max: z.number().int().nonnegative(),
  }).strict(),
}).strict();

/** 模板要收集的数据字段。⚠ **套用时最常被漏的第三样**——它是证据矩阵能成列的前提 */
export const TemplateField = z.object({
  fieldId: z.string(),
  name: z.string(),
  kind: z.string(),
  required: z.boolean(),
}).strict();

/**
 * 提纲段落。
 * ⚠ **`objective` 必须序列化在 `openers` 之前**（I-11）——顺序是契约的一部分，不是排版。
 *   一个先看到问法再看到目标的研究员，会照着问法念而不是照着目标问。
 */
export const OutlineSection = z.object({
  sectionId: z.string(),
  objective: z.string(),
  openers: z.array(z.string()),
  minutes: z.number().int().nonnegative(),
  order: z.number().int().nonnegative(),
  status: OutlineSectionStatus.nullable(),
}).strict();

/** 研究计划参数。⚠ `retentionDays` 是**只读投影**，改它要去改项目的「材料保留期」（单源，I-12） */
export const ResearchPlanParams = z.object({
  /** ⚠ 只读。⚠ 提示文案必须引用它，**不得写死任何天数** */
  retentionDays: z.number().int().positive(),
  plannedMinutes: z.number().int().positive(),
  sameOrgLimit: z.number().int().positive(),
  /** ⚠ 状态**必须能被下游转写与 AI 管线读取**（V4），否则这个开关只是装饰 */
  trainingProhibited: z.boolean(),
  dataController: z.string(),
  contactName: z.string(),
  complianceEmail: z.string(),
}).strict();

/** 同意书四项的逐字措辞。⚠ **措辞与降级语义逐字属契约**（AC3），不是可改的文案 */
export const ConsentItemCopy = z.object({
  key: ConsentKey,
  label: z.string(),
  /** 取消该项时**当场显示**的降级说明。逐字属契约 */
  optOutConsequence: z.string(),
}).strict();

/**
 * 四位同意。⚠ **四位全 false 是合法完整结果**，不是失败态，访谈照常可进行。
 * ⚠ shape 不在这里手写——那会是同一份事实的第 N 份副本（#533）。见 `./consent-item`。
 */
export const ConsentBits = SharedConsentBits;

/**
 * 本场七开关。⚠ 前六默认开、第七 `showAiSuggestionsToSubjects` **默认关**；
 * 关闭时服务端**不下发**建议字段（I-34）——不是前端隐藏。
 */
export const SevenSwitches = z.object({
  liveTranscript: z.boolean(),
  copilotSuggestions: z.boolean(),
  speakingBalanceAlert: z.boolean(),
  rqCoverageTracking: z.boolean(),
  quoteExtraction: z.boolean(),
  observerNotes: z.boolean(),
  showAiSuggestionsToSubjects: z.boolean(),
}).strict();

/**
 * 副驾驶建议（F91，uc-6-4 R3 步骤6）。
 * ⚠ **I-5**：`sourceSegmentId` + `sourceTimecode` 均非空 ⇒ **生成端拒绝落库**——无来源
 *   不落库不是「界面不显示」，是生成端在写入之前就拒绝这次写入。
 * ⚠ `reason`（理由）与来源一样是硬约束（notes 原文「每条建议无来源不得给出」），非空。
 * ⚠ `rqId`/`priority` 只有 `aiSuggestionKind: "followup"` 才可能非 null——澄清/反例/观察员
 *   私密建议不绑定 RQ、不分优先级，这不是遗漏，是这三类本身没有这个维度。
 */
export const CopilotSuggestion = z.object({
  suggestionId: z.string(),
  origin: SuggestionOrigin,
  /** 见 `AiSuggestionKind` 头注：`origin: "human_observer"` 时恒 `null`。 */
  aiSuggestionKind: AiSuggestionKind.nullable(),
  text: z.string(),
  reason: z.string().min(1),
  sourceSegmentId: z.string().min(1),
  sourceTimecode: z.string().min(1),
  rqId: z.string().nullable(),
  priority: z.enum(["high", "normal"]).nullable(),
  /** `human_observer` 时非空并标出提出人；该来源**不经 AI 加工原样呈现** */
  proposedBy: z.string().nullable(),
}).strict();

/** RQ 覆盖 */
export const RqCoverage = z.object({
  rqId: z.string(),
  label: z.string(),
  value: RqCoverageValue,
  /** ⚠ 只有人能写（I-6） */
  writerOrigin: z.literal("human"),
}).strict();

/** 引述 */
export const Quote = z.object({
  quoteId: z.string(),
  segmentId: z.string(),
  text: z.string(),
  subjectId: z.string(),
  rqId: z.string().nullable(),
}).strict();

/**
 * 洞察。
 * ⚠ `strong` **只有真人来源能标**（I-28）；`sourceKind` 在洞察上是**派生的一等字段**，
 *   不是靠追溯来源现算——现算意味着来源被撤后这条洞察的强度会静默变化。
 */
export const Insight = z.object({
  insightId: z.string(),
  text: z.string(),
  sourceKind: InterviewSourceKind,
  strong: z.boolean(),
  evidenceQuoteIds: z.array(z.string()),
  /** 入库时**固化**的来源快照 id */
  pinnedSourceSnapshotId: z.string().nullable(),
}).strict();

/** 证据矩阵。⚠ 头部含 `sessionCount` 与 `subjectCount` **两个数**，不能只给一个 */
export const EvidenceMatrix = z.object({
  sessionCount: z.number().int().nonnegative(),
  subjectCount: z.number().int().nonnegative(),
  rows: z.array(z.object({
    themeId: z.string(),
    cells: z.array(z.object({
      subjectId: z.string(),
      quoteIds: z.array(z.string()),
      /** ⚠ 五取值本值（AC4）。`counterexample` 字段与 `strength === "counterexample"` 必须同义——
       *  两处声明会漂移，见 `computeCellStrength`（domain 层）把两者绑定为同一次计算的两个视图。 */
      strength: EvidenceStrength,
      /** ⚠ **唯一反例**是 `COUNTEREXAMPLE_WOULD_VANISH` 的守护对象 */
      counterexample: z.boolean(),
    }).strict()),
  }).strict()),
}).strict();

/** 访谈对象。⚠ `contact` **恒为 mask**——明文只有 `revealContact` 一条路 */
export const Subject = z.object({
  subjectId: z.string(),
  displayName: z.string(),
  roleTitle: z.string(),
  orgName: z.string().nullable(),
  groupId: z.string().nullable(),
  /** 恒掩码。观察者连这一行都读不到（对象表含未发布的研究意图） */
  contactMask: z.string(),
  sourceKind: InterviewSourceKind,
}).strict();

/** 受访者自助请求 */
export const SubjectRequest = z.object({
  requestId: z.string(),
  kind: SubjectRequestKind,
  status: z.string(),
  /** ⚠ **不能只给一句「已提交」就没有下文**（V6）：预计完成时间随流水线推进更新 */
  etaAt: z.string().nullable(),
}).strict();

/** 撤回五步中的一步。⚠ 第 03 步**标失效不删除**；第 04 步**只产生复核任务**，禁止自动改写结论 */
export const WithdrawalStep = z.object({
  no: z.number().int().positive(),
  state: z.string(),
  dueAt: z.string().nullable(),
}).strict();
