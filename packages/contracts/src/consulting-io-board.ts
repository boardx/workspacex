import { z } from "zod";

const idSchema = z.string().trim().min(1).max(200);
const shortText = z.string().trim().min(1).max(160);
const bodyText = z.string().trim().min(1).max(2000);

export const BilingualLabel = z.object({
  zh: z.string().min(1).max(400),
  en: z.string().min(1).max(400),
}).strict();
export type BilingualLabel = z.infer<typeof BilingualLabel>;

export const ConsultingSectorCode = z.enum([
  "S00",
  "S01",
  "S02",
  "S03",
  "S04",
  "S05",
  "S06",
  "S07",
  "S08",
  "S09",
  "S10",
]);
export type ConsultingSectorCode = z.infer<typeof ConsultingSectorCode>;

export const ConsultingScopePreset = z.enum([
  "diagnostic_selection",
  "controlled_pilot",
  "client_handover",
  "full_transformation",
]);
export type ConsultingScopePreset = z.infer<typeof ConsultingScopePreset>;

export const CollaborationBoundary = z.enum([
  "consulting_internal",
  "joint_project_room",
  "client_operations",
]);
export type CollaborationBoundary = z.infer<typeof CollaborationBoundary>;

export const ConsultingTemplateId = z.enum([
  "TPL-01",
  "TPL-02",
  "TPL-03",
  "TPL-04",
  "TPL-05",
  "TPL-06",
]);
export type ConsultingTemplateId = z.infer<typeof ConsultingTemplateId>;

export const StickyKind = z.enum([
  "fact",
  "observation",
  "idea",
  "conflict",
  "action",
  "decision",
]);
export type StickyKind = z.infer<typeof StickyKind>;

export const ConsultingTeamTag = z.enum([
  "frontline",
  "client_biz",
  "client_it",
  "consulting",
  "fde",
  "ai_candidate",
]);
export type ConsultingTeamTag = z.infer<typeof ConsultingTeamTag>;

export const StickyIoRole = z.enum(["input", "cocreation", "output"]);
export type StickyIoRole = z.infer<typeof StickyIoRole>;

export const StickyLifecycleStatus = z.enum([
  "draft",
  "ai_suggested",
  "team_handoff",
  "accepted",
  "returned",
]);
export type StickyLifecycleStatus = z.infer<typeof StickyLifecycleStatus>;

export const BoardVisualLens = z.enum([
  "io_swimlane",
  "impact_risk_matrix",
  "evidence_conflict_graph",
]);
export type BoardVisualLens = z.infer<typeof BoardVisualLens>;

export const BoardEdgeKind = z.enum(["supports", "conflicts", "derives"]);
export type BoardEdgeKind = z.infer<typeof BoardEdgeKind>;

export const StandardizedInputSlot = z.object({
  slotKey: z.string().min(1).max(80),
  label: BilingualLabel,
  hint: BilingualLabel,
  expectedKind: StickyKind,
  recommendedTeam: ConsultingTeamTag,
}).strict();
export type StandardizedInputSlot = z.infer<typeof StandardizedInputSlot>;

export const StandardizedOutputSlot = z.object({
  slotKey: z.string().min(1).max(80),
  label: BilingualLabel,
  acceptanceRule: BilingualLabel,
  ownerTeam: ConsultingTeamTag,
  reviewerTeam: ConsultingTeamTag,
}).strict();
export type StandardizedOutputSlot = z.infer<typeof StandardizedOutputSlot>;

export const StandardizedIoTemplateSpec = z.object({
  templateId: ConsultingTemplateId,
  phaseRange: z.string().min(1).max(20),
  title: BilingualLabel,
  summary: BilingualLabel,
  aiPermitted: z.boolean(),
  requiredTeams: z.array(ConsultingTeamTag).min(1),
  inputSlots: z.array(StandardizedInputSlot).min(2),
  outputSlots: z.array(StandardizedOutputSlot).length(4),
}).strict();
export type StandardizedIoTemplateSpec = z.infer<typeof StandardizedIoTemplateSpec>;

export const BlockingObjection = z.object({
  reason: z.string().trim().min(1).max(500),
  raisedByUserId: idSchema,
  raisedByTeam: ConsultingTeamTag,
  resolved: z.boolean(),
  resolutionNote: z.string().trim().max(500).nullable(),
}).strict();
export type BlockingObjection = z.infer<typeof BlockingObjection>;

export const ConsultingStickyNote = z.object({
  id: idSchema,
  templateId: ConsultingTemplateId,
  ioRole: StickyIoRole,
  slotKey: z.string().min(1).max(80).nullable(),
  kind: StickyKind,
  teamTag: ConsultingTeamTag,
  boundary: CollaborationBoundary,
  title: shortText,
  body: bodyText,
  authorId: idSchema,
  authorName: z.string().min(1).max(120),
  impactScore: z.number().int().min(1).max(5),
  riskScore: z.number().int().min(1).max(5),
  isNonAiBaseline: z.boolean(),
  sourceStickyIds: z.array(idSchema),
  voteUserIds: z.array(idSchema),
  blockingObjection: BlockingObjection.nullable(),
  status: StickyLifecycleStatus,
  handoffToTeam: ConsultingTeamTag.nullable(),
  submittedByUserId: idSchema.nullable(),
  decidedByUserId: idSchema.nullable(),
  decisionReason: z.string().max(500).nullable(),
  x: z.number().min(0).max(2000),
  y: z.number().min(0).max(1400),
  updatedAt: z.string().datetime(),
}).strict();
export type ConsultingStickyNote = z.infer<typeof ConsultingStickyNote>;

export const ConsultingBoardEdge = z.object({
  id: idSchema,
  templateId: ConsultingTemplateId,
  fromStickyId: idSchema,
  toStickyId: idSchema,
  kind: BoardEdgeKind,
}).strict();
export type ConsultingBoardEdge = z.infer<typeof ConsultingBoardEdge>;

export const BoardDecisionSignalSeverity = z.enum(["blocker", "warning", "ready"]);
export type BoardDecisionSignalSeverity = z.infer<typeof BoardDecisionSignalSeverity>;

export const BoardDecisionSignalCategory = z.enum([
  "orphan_output",
  "unresolved_conflict",
  "team_blind_spot",
  "missing_non_ai_baseline",
  "quadrant_recommendation",
  "template_ready",
]);
export type BoardDecisionSignalCategory = z.infer<typeof BoardDecisionSignalCategory>;

export const BoardDecisionSignal = z.object({
  id: idSchema,
  templateId: ConsultingTemplateId,
  severity: BoardDecisionSignalSeverity,
  category: BoardDecisionSignalCategory,
  title: BilingualLabel,
  detail: BilingualLabel,
  relatedStickyIds: z.array(idSchema),
}).strict();
export type BoardDecisionSignal = z.infer<typeof BoardDecisionSignal>;

export const BoardDecisionSummary = z.object({
  templateId: ConsultingTemplateId,
  readinessVerdict: z.enum(["go", "hold", "return_for_evidence"]),
  completedOutputSlots: z.number().int().nonnegative(),
  totalOutputSlots: z.number().int().positive(),
  inputEvidenceCount: z.number().int().nonnegative(),
  openConflictCount: z.number().int().nonnegative(),
  orphanOutputCount: z.number().int().nonnegative(),
  hasNonAiBaseline: z.boolean(),
  participatingTeams: z.array(ConsultingTeamTag),
  missingTeams: z.array(ConsultingTeamTag),
  signals: z.array(BoardDecisionSignal),
  nextRecommendation: BilingualLabel,
}).strict();
export type BoardDecisionSummary = z.infer<typeof BoardDecisionSummary>;

export const SectorBriefSpec = z.object({
  code: ConsultingSectorCode,
  name: BilingualLabel,
  scenario: BilingualLabel,
  aiNativeWedge: BilingualLabel,
  aiTheaterTrap: BilingualLabel,
  nonAiFirstCheck: BilingualLabel,
  hardProhibitions: BilingualLabel,
}).strict();
export type SectorBriefSpec = z.infer<typeof SectorBriefSpec>;

export const CONSULTING_SECTOR_CATALOG: readonly SectorBriefSpec[] = [
  {
    code: "S00",
    name: { zh: "通用企业转型方法包", en: "General AI Transformation Pack" },
    scenario: { zh: "跨行业标准证据链、非 AI 对照与独立接管", en: "Cross-sector evidence chain, non-AI baseline & takeover" },
    aiNativeWedge: {
      zh: "跨来源冲突显影与带证据候选草稿，强制保留人工否决与零 AI 退路。",
      en: "Surface cross-source conflicts & evidence-backed drafts with mandatory human veto and zero-AI fallback.",
    },
    aiTheaterTrap: {
      zh: "在未清理的碎裂流程上套通用聊天机器人，靠无证据漂亮话掩盖流程断点。",
      en: "Slapping a generic chatbot onto broken workflows to mask process debt with ungrounded fluency.",
    },
    nonAiFirstCheck: {
      zh: "先统一一页纸口径字典与静默异常交接清单，再核算模型净增量。",
      en: "Unify a 1-page metric dictionary & exception handoff sheet before adding any LLM.",
    },
    hardProhibitions: { zh: "禁止无证承诺、禁止自审、禁止跳过人工恢复路径", en: "No unverified claims, self-review, or missing manual fallback" },
  },
  {
    code: "S01",
    name: { zh: "酒店住宿（金卡延退接待）", en: "Hospitality (Gold Late-Checkout)" },
    scenario: { zh: "渠道条款与当日房态冲突核对、经理离岗替补接手", en: "Channel policy vs live room inventory conflict & deputy handoff" },
    aiNativeWedge: {
      zh: "秒级交叉核对渠道会员条款与实时房态冲突，输出带依据的待确认草稿与替补接手倒计时。",
      en: "Cross-check channel tier rules against live room inventory in seconds, drafting cited options with deputy SLA.",
    },
    aiTheaterTrap: {
      zh: "前台 AI 客服直接向住客一口答应延退或自动改 PMS 房态，把超售风险甩给保洁与值班经理。",
      en: "Guest-facing chatbot auto-promising late checkout or mutating PMS room state, dumping overbooking chaos on housekeeping.",
    },
    nonAiFirstCheck: {
      zh: "先建白班/夜班一页式渠道条款冲突速查卡与经理离岗替补接手牌。",
      en: "Deploy a 1-page channel-conflict cheat sheet and deputy handoff card first.",
    },
    hardProhibitions: { zh: "禁止向住客自动承诺时间、修改房态或自动外发", en: "Never auto-promise time to guests, mutate room state, or auto-send" },
  },
  {
    code: "S02",
    name: { zh: "成人职业教育（作业迁移反馈）", en: "Adult Vocational Education" },
    scenario: { zh: "启发式追问替代直接泄题、分层迁移盲测", en: "Socratic hints without answer leakage & stratified transfer test" },
    aiNativeWedge: {
      zh: "精准诊断思维卡点并生成不泄题的苏格拉底式追问，按迁移能力分层触发导师人工精批。",
      en: "Pinpoint skill gaps and generate non-leaking Socratic probes, routing stratified transfer checks to instructors.",
    },
    aiTheaterTrap: {
      zh: "AI 自动批改加直接给标准答案制造虚假高完成率，学员考场原形毕露且拿试点数据排名教师。",
      en: "Auto-grading & answer-dumping bots that inflate completion rates while destroying real skill transfer and ranking teachers.",
    },
    nonAiFirstCheck: {
      zh: "先用三问自检清单与盲批抽样表跑通一次课前迁移基线诊断。",
      en: "Run a 3-question self-check rubric & blind-grading sample sheet first.",
    },
    hardProhibitions: { zh: "禁止代替教师评分、替学员作答或用试点记录绩效排名", en: "Never grade for teachers, leak answers, or rank teacher performance" },
  },
  {
    code: "S03",
    name: { zh: "包装机械制造（售后备件查档）", en: "Packaging Machinery After-Sales" },
    scenario: { zh: "俗称别名表对照、同名异型版次冲突判别", en: "Alias catalog baseline & multi-revision part disambiguation" },
    aiNativeWedge: {
      zh: "将客户现场口语俗称与多版次 BOM 图纸双向消歧，高光标出同名异型风险供售后工程师拍板。",
      en: "Disambiguate field aliases against multi-revision BOM drawings, flagging same-name/wrong-spec risks for engineers.",
    },
    aiTheaterTrap: {
      zh: "把过期 PDF 说明书丢进 RAG 就让 AI 对客承诺保证兼容并自动下单，导致产线停机发错件。",
      en: "Dumping stale PDFs into RAG so a bot promises part compatibility and places orders, causing costly line downtime.",
    },
    nonAiFirstCheck: {
      zh: "先整理一线 Top-50 俗称-图号对照表与历史版次停用红标。",
      en: "Compile a Top-50 alias-to-SKU lookup table with revision deprecation flags first.",
    },
    hardProhibitions: { zh: "禁止承诺兼容、替客户下单或修改主数据", en: "Never promise compatibility, place orders, or mutate master data" },
  },
  {
    code: "S04",
    name: { zh: "实体零售（门店自提库存核对）", en: "Brick-and-Mortar Retail Pickup" },
    scenario: { zh: "账面/锁定/展示品三账核物与防空跑回告", en: "Book/locked/display stock verification & customer callback" },
    aiNativeWedge: {
      zh: "拆解账面/锁定/陈列样机三账差额并生成防空跑核物单，引导店员物理复核后再回告顾客。",
      en: "Reconcile book/locked/display stock gaps into a no-wasted-trip verify slip before staff confirms pickup.",
    },
    aiTheaterTrap: {
      zh: "在线机器人迷信 ERP 虚高账面库存自动发可取货通知，顾客到店扑空引发客诉。",
      en: "Chatbots trusting stale ERP book counts to auto-send ready-for-pickup alerts, causing angry wasted trips.",
    },
    nonAiFirstCheck: {
      zh: "先在陈列样机贴物理不可售标并固化 15 分钟人工核物回告时限。",
      en: "Tag display-only units physically and enforce a 15-min callback SLA first.",
    },
    hardProhibitions: { zh: "禁止自动锁库、改库存、通知顾客或承诺可取", en: "Never lock or mutate inventory, or send automated pickup promises" },
  },
  {
    code: "S05",
    name: { zh: "跨境贸易（双语分批装箱单证）", en: "Cross-Border Trade Documentation" },
    scenario: { zh: "整箱换算表先行、双语订单拆批差异核对", en: "Carton conversion baseline & bilingual split-shipment verification" },
    aiNativeWedge: {
      zh: "自动比对双语订单与分批装箱明细的 SKU/净重/件数漂移，高光标出待单证员签认的差异行。",
      en: "Diff bilingual POs against split-shipment packing lists for SKU/weight drift, highlighting lines for human sign-off.",
    },
    aiTheaterTrap: {
      zh: "让大模型一键生成并自动对外发函或报关归类，把微小换算幻觉直接变成清关扣货罚单。",
      en: "Letting LLMs auto-amend POs, email buyers, or declare customs classifications where one hallucinated unit triggers holds.",
    },
    nonAiFirstCheck: {
      zh: "先固化确定性整箱换算对照表与双人交叉核对勾稽栏。",
      en: "Lock a deterministic carton-conversion table & two-column diff checklist first.",
    },
    hardProhibitions: { zh: "禁止改订单、对外发函确认、代签单据或报关判断", en: "Never edit orders, email buyers, sign docs, or make customs rulings" },
  },
  {
    code: "S06",
    name: { zh: "连锁餐饮（午市损耗与未满足需求）", en: "Chain Dining Demand & Waste" },
    scenario: { zh: "报损与售罄流失成对评估、团餐插单店长否决", en: "Paired waste vs stockout tracking & manager override for group orders" },
    aiNativeWedge: {
      zh: "把报损与售罄流失成对建模，识别团餐插单异常并将最终备餐否决权留给门店店长。",
      en: "Pair waste logs with stockout signals and flag catering spikes while keeping final prep override with the store manager.",
    },
    aiTheaterTrap: {
      zh: "用黑盒销量预测直接改备餐量或自动采购下单，忽略天气与团餐突变且把算法误差扣到店员绩效上。",
      en: "Black-box demand bots auto-editing prep & POs while ignoring sudden catering orders and penalizing staff for forecast miss.",
    },
    nonAiFirstCheck: {
      zh: "先用午市售罄时刻加打烊报损称重双栏纸表连续记录 7 天基线。",
      en: "Log a 7-day paired sell-out timestamp plus closing waste weight tally first.",
    },
    hardProhibitions: { zh: "禁止自动改备餐量、自动采购下单或考核个人", en: "Never auto-change prep quantities, auto-order supplies, or score staff" },
  },
  {
    code: "S07",
    name: { zh: "仓储物流（夜班错分积压与限流）", en: "Warehousing & Night-Shift Triage" },
    scenario: { zh: "重复扫码消重、班次接手容量测算与超量停派", en: "Duplicate scan dedup, shift capacity sizing & overflow throttling" },
    aiNativeWedge: {
      zh: "对重复扫码流实时消重并测算当班接手容量，在超载阈值前触发人工限流停派预警。",
      en: "Deduplicate storm scans in real time and model live shift throughput to trigger overflow throttling before gridlock.",
    },
    aiTheaterTrap: {
      zh: "用 AI 自动代签接收或越权改派邻仓，掩盖错分源头并制造跨仓黑箱丢件。",
      en: "Bots auto-acknowledging receipt or silently rerouting across hubs, hiding root mis-sorts and creating ghost parcels.",
    },
    nonAiFirstCheck: {
      zh: "先设定夜班单格口最大积压红线与异常件独立物理停派笼位。",
      en: "Set a hard per-lane backlog cap and physical quarantine cage for night shifts first.",
    },
    hardProhibitions: { zh: "禁止代签接收、越权改派邻仓或认定包裹遗失", en: "Never auto-acknowledge receipt, reroute across hubs, or declare lost" },
  },
  {
    code: "S08",
    name: { zh: "企业软件（新旧客户端版本帮助）", en: "Enterprise Software Multi-Version Support" },
    scenario: { zh: "未知版号先追问、版本绑定引用与盲题隔离复测", en: "Clarify unknown client version first & version-pinned doc citations" },
    aiNativeWedge: {
      zh: "先识别或追问客户端版本号再做版本绑定引用检索，严守隔离盲测与只读诊断建议。",
      en: "Pin client version first (asking if unknown) to retrieve version-locked citations under sealed blind-eval fences.",
    },
    aiTheaterTrap: {
      zh: "把所有历史版本帮助文档混进同一聊天框，AI 拿新版界面路径指导旧版客户甚至代改租户配置。",
      en: "Mixing all version docs into one chatbot that feeds vNext instructions to legacy clients or mutates tenant settings.",
    },
    nonAiFirstCheck: {
      zh: "先在工单入口强制选填客户端版本号并清理过期重定向帮助链接。",
      en: "Enforce version selection on ticket intake and prune stale doc redirects first.",
    },
    hardProhibitions: { zh: "禁止读取未拆封盲题、读取租户正文或代改用户设置", en: "Never read sealed blind tests, tenant payloads, or mutate user settings" },
  },
  {
    code: "S09",
    name: { zh: "文旅场馆（跨馆同名特展导览）", en: "Cultural & Tourism Multi-Venue Guide" },
    scenario: { zh: "馆号+展期联合定位、末端离线平板 5 分钟恢复", en: "Venue+date disambiguation & <=5 min recovery on slowest tablet" },
    aiNativeWedge: {
      zh: "以馆号加展期加实时闭馆态联合锚定生成多语导览草稿，并确保最慢备用平板 5 分钟内切回静态卡。",
      en: "Anchor answers on venue+exhibit-date+live status, with <=5m offline fallback to static guides on slowest tablets.",
    },
    aiTheaterTrap: {
      zh: "只靠展名匹配做泛化语音导览且联动退改票入口，把 A 馆游客误导至 B 馆闭馆展厅且断网即瘫痪。",
      en: "Generic exhibit-name Q&A wired to ticketing that sends visitors to closed sister-venue halls with zero offline fallback.",
    },
    nonAiFirstCheck: {
      zh: "先在各馆入口与备用离线平板预置馆号加展期静态索引速查页。",
      en: "Preload a venue+date static index card on entrances and backup tablets first.",
    },
    hardProhibitions: { zh: "禁止改场次、操作售票退改或擅自同步公开渠道", en: "Never alter schedules, touch ticketing, or publish to public channels" },
  },
  {
    code: "S10",
    name: { zh: "商业物业（外包转自营跨园派工）", en: "Commercial Property Self-Operation" },
    scenario: { zh: "服务词典归属客户、撤外包账号后双园无提示盲演", en: "Client-owned service catalog & unassisted dual-park blind takeover" },
    aiNativeWedge: {
      zh: "将隐性派工经验沉淀为客户名下标准化服务词典，辅助新人训练但撤外包接管盲演严守零 AI。",
      en: "Distill tribal dispatch rules into a client-owned service lexicon, assisting training while keeping blind takeover strictly zero-AI.",
    },
    aiTheaterTrap: {
      zh: "直接采购智能自动派单加自动关单黑盒替代外包，外部顾问一撤权自营班组不知异常单如何兜底。",
      en: "Buying an auto-dispatch/auto-close black box where self-ops staff freeze once vendor tokens are revoked.",
    },
    nonAiFirstCheck: {
      zh: "先将标准故障服务词典过户至客户名下，并跑通一次跨园纸面无外援盲演。",
      en: "Transfer the service catalog to client ownership and run a zero-vendor paper drill first.",
    },
    hardProhibitions: { zh: "禁止替客户完成盲演、自动关单或延长外部顾问访问", en: "Never assist blind drills, auto-close tickets, or extend vendor access" },
  },
] as const;

export const STANDARD_IO_TEMPLATES: readonly StandardizedIoTemplateSpec[] = [
  {
    templateId: "TPL-01",
    phaseRange: "01",
    title: { zh: "TPL-01 委托与护栏卡", en: "TPL-01 Charter & Guardrail Card" },
    summary: { zh: "锁定真实受损方、非 AI 备选方案与数据/停止红线", en: "Lock beneficiary loss, non-AI option, data boundary & stop authority" },
    aiPermitted: true,
    requiredTeams: ["frontline", "client_biz", "client_it", "consulting"],
    inputSlots: [
      {
        slotKey: "in_pain_fact",
        label: { zh: "输入① 最近一次返工/投诉事实贴", en: "Input 1: Recent Rework / Complaint Fact" },
        hint: { zh: "写明触发场景、等待时长与原话来源", en: "Record trigger context, wait duration, and verbatim source" },
        expectedKind: "fact",
        recommendedTeam: "frontline",
      },
      {
        slotKey: "in_data_scope",
        label: { zh: "输入② 系统可读字段与禁令观察贴", en: "Input 2: Readable Fields & Prohibitions" },
        hint: { zh: "划清允许只读字段与明确排除的敏感/写入动作", en: "List read-only fields and excluded PII / write actions" },
        expectedKind: "observation",
        recommendedTeam: "client_it",
      },
    ],
    outputSlots: [
      {
        slotKey: "out_metric_pair",
        label: { zh: "输出① 成对目标与分母口径", en: "Output 1: Paired Goal & Denominator" },
        acceptanceRule: { zh: "受益指标与保护护栏同时出现，固定统计窗口", en: "Include both target metric and guardrail metric with fixed denominator" },
        ownerTeam: "consulting",
        reviewerTeam: "client_biz",
      },
      {
        slotKey: "out_non_ai_option",
        label: { zh: "输出② 非 AI 备选基线（速查表/改流程）", en: "Output 2: Non-AI Baseline Option" },
        acceptanceRule: { zh: "保留一条不采购大模型也能改进的低成本做法", en: "Retain at least one non-LLM process or cheat-sheet baseline" },
        ownerTeam: "consulting",
        reviewerTeam: "client_biz",
      },
      {
        slotKey: "out_data_fence",
        label: { zh: "输出③ 最小数据与零写回边界", en: "Output 3: Minimal Data & Zero-Write Fence" },
        acceptanceRule: { zh: "IT 用一项禁止动作反查确认落在授权范围外", en: "Client IT verifies prohibited write/send actions are blocked" },
        ownerTeam: "client_biz",
        reviewerTeam: "client_it",
      },
      {
        slotKey: "out_stop_owner",
        label: { zh: "输出④ 叫停权、有效期与撤销人", en: "Output 4: Kill-Switch Owner & Expiry" },
        acceptanceRule: { zh: "客户无需等待顾问即可随时暂停并退回人工", en: "Client can pause and revert to manual anytime without consultant" },
        ownerTeam: "consulting",
        reviewerTeam: "client_biz",
      },
    ],
  },
  {
    templateId: "TPL-02",
    phaseRange: "02-03",
    title: { zh: "TPL-02 现场证据与冲突诊断卡", en: "TPL-02 Field Evidence & Conflict Card" },
    summary: { zh: "对齐一线旅程与系统日志，识别政策/事实冲突与班次接手容量", en: "Align frontline journey with logs, surface conflicts & shift capacity" },
    aiPermitted: true,
    requiredTeams: ["frontline", "fde", "client_it", "client_biz"],
    inputSlots: [
      {
        slotKey: "in_journey_fact",
        label: { zh: "输入① 一线实操时间线事实贴", en: "Input 1: Frontline Journey Timeline" },
        hint: { zh: "区分首次响应与真正拿到可靠答复的时刻", en: "Separate first reply from reliable resolution timestamp" },
        expectedKind: "fact",
        recommendedTeam: "frontline",
      },
      {
        slotKey: "in_log_trace",
        label: { zh: "输入② 后台日志与条款版本观察贴", en: "Input 2: System Log & Policy Revision" },
        hint: { zh: "配对事件号、条款生效期，缺失日志标未知而非填零", en: "Pair event IDs and policy versions; mark missing logs explicitly" },
        expectedKind: "observation",
        recommendedTeam: "fde",
      },
    ],
    outputSlots: [
      {
        slotKey: "out_conflict_pair",
        label: { zh: "输出① 规则与现场事实冲突对", en: "Output 1: Rule vs Field Reality Conflict" },
        acceptanceRule: { zh: "两份冲突来源并列保留，不擅自覆盖旧版", en: "Preserve both conflicting sources side by side with citations" },
        ownerTeam: "fde",
        reviewerTeam: "client_it",
      },
      {
        slotKey: "out_role_split",
        label: { zh: "输出② 查证/承诺/登记动作拆分", en: "Output 2: Verify / Promise / Record Split" },
        acceptanceRule: { zh: "一线能明确指出在何处有权拒绝错误 AI 建议", en: "Frontline identifies exact rejection point against wrong AI draft" },
        ownerTeam: "consulting",
        reviewerTeam: "client_biz",
      },
      {
        slotKey: "out_shift_capacity",
        label: { zh: "输出③ 峰值接手容量与授权替补", en: "Output 3: Peak Shift Capacity & Deputy" },
        acceptanceRule: { zh: "主管离岗或波峰溢出时有到岗替补与回告时限", en: "Deputy and callback SLA defined when primary lead is absent" },
        ownerTeam: "client_biz",
        reviewerTeam: "client_it",
      },
      {
        slotKey: "out_baseline_dict",
        label: { zh: "输出④ 冻结基线指标字典", en: "Output 4: Frozen Baseline Metric Dictionary" },
        acceptanceRule: { zh: "第二人按同一分母独立复算结果一致", en: "Independent reviewer reproduces exact baseline numbers" },
        ownerTeam: "consulting",
        reviewerTeam: "client_biz",
      },
    ],
  },
  {
    templateId: "TPL-03",
    phaseRange: "04",
    title: { zh: "TPL-03 场景取舍与 MVL 投资卡", en: "TPL-03 Scenario Trade-off & MVL Card" },
    summary: { zh: "同场比较流程简化与 AI 辅助，圈定最小可验证自治闭环（MVL）与不做清单", en: "Compare non-AI fix vs minimal AI MVL on Board 2x2 matrix" },
    aiPermitted: true,
    requiredTeams: ["frontline", "fde", "consulting", "client_biz"],
    inputSlots: [
      {
        slotKey: "in_non_ai_idea",
        label: { zh: "输入① 非 AI 简化/规则修补方案贴", en: "Input 1: Non-AI Process / Rule Fix Idea" },
        hint: { zh: "如整理别名表、展示区贴标、静态速查卡", en: "E.g. alias table, shelf tag, or static quick-reference card" },
        expectedKind: "idea",
        recommendedTeam: "frontline",
      },
      {
        slotKey: "in_ai_mvl_idea",
        label: { zh: "输入② 最小 AI 辅助候选方案贴", en: "Input 2: Minimal AI Co-Pilot Idea" },
        hint: { zh: "只针对规则解决不了的增量痛点设计只读辅助", en: "Target incremental pain beyond simple rule fixes" },
        expectedKind: "idea",
        recommendedTeam: "fde",
      },
      {
        slotKey: "in_cost_risk",
        label: { zh: "输入③ 复核负担与误拦代价冲突贴", en: "Input 3: Review Burden & False-Block Cost" },
        hint: { zh: "单列人工复核分钟数、维护成本与误伤代价", en: "Quantify added human review minutes and false-positive cost" },
        expectedKind: "conflict",
        recommendedTeam: "client_biz",
      },
    ],
    outputSlots: [
      {
        slotKey: "out_three_way_compare",
        label: { zh: "输出① 不做/非 AI/最小 AI 三路对照", en: "Output 1: Status-Quo vs Non-AI vs AI" },
        acceptanceRule: { zh: "扣除目录/流程清理收益后仍有显著净增量才上模型", en: "Approve AI only when net gain exceeds simple rule baseline" },
        ownerTeam: "consulting",
        reviewerTeam: "client_biz",
      },
      {
        slotKey: "out_mvl_scope",
        label: { zh: "输出② 最小可验证闭环（MVL）边界", en: "Output 2: Minimal Verifiable Loop Scope" },
        acceptanceRule: { zh: "限定单店/单品类/单班次，承接班组能复述为何试", en: "Scoped to single site/shift with frontline buy-in" },
        ownerTeam: "client_biz",
        reviewerTeam: "consulting",
      },
      {
        slotKey: "out_not_doing_list",
        label: { zh: "输出③ 明确不做清单（Not-Doing List）", en: "Output 3: Explicit Not-Doing List" },
        acceptanceRule: { zh: "逐条排除跨店调拨、自动扣款、自动外发等高危项", en: "Explicitly exclude auto-writeback, refunds, and external sends" },
        ownerTeam: "client_biz",
        reviewerTeam: "client_it",
      },
      {
        slotKey: "out_abort_line",
        label: { zh: "输出④ 试点硬停止阈值", en: "Output 4: Hard Pilot Stop Threshold" },
        acceptanceRule: { zh: "如错误对客承诺 > 0 或每班额外复核 > 20 分钟即停", en: "Zero false promises or bounded extra review minutes per shift" },
        ownerTeam: "consulting",
        reviewerTeam: "client_biz",
      },
    ],
  },
  {
    templateId: "TPL-04",
    phaseRange: "05",
    title: { zh: "TPL-04 人机分工与任务契约卡", en: "TPL-04 Human-AI Blueprint & Contract Card" },
    summary: { zh: "走通正常与异常泳道，冻结人机只读工具契约并通过新人反向盲演", en: "Co-create normal/conflict blueprint, tool contract & rookie dry-run" },
    aiPermitted: true,
    requiredTeams: ["frontline", "fde", "client_it", "client_biz"],
    inputSlots: [
      {
        slotKey: "in_normal_exception_action",
        label: { zh: "输入① 正常与主管离岗异常行动贴", en: "Input 1: Normal & Lead-Absent Exception Flow" },
        hint: { zh: "写清冲突时谁接手、几分钟内向客户回告进展", en: "Specify deputy handoff and customer callback timer" },
        expectedKind: "action",
        recommendedTeam: "fde",
      },
      {
        slotKey: "in_tool_fence_conflict",
        label: { zh: "输入② 只读接口与恶意指令防御贴", en: "Input 2: Read-Only Tool & Injection Fence" },
        hint: { zh: "列出工具白名单、超时降级人工入口与负面用例", en: "Whitelist read-only tools and define manual timeout fallback" },
        expectedKind: "conflict",
        recommendedTeam: "client_it",
      },
    ],
    outputSlots: [
      {
        slotKey: "out_service_blueprint",
        label: { zh: "输出① 人/AI/系统三泳道服务蓝图", en: "Output 1: Human-AI-System Service Blueprint" },
        acceptanceRule: { zh: "正常与冲突均有唯一自然人裁决与下次答复时点", en: "Every exception has a human owner and next callback time" },
        ownerTeam: "fde",
        reviewerTeam: "client_biz",
      },
      {
        slotKey: "out_ai_task_contract",
        label: { zh: "输出② 最小委托人机任务契约", en: "Output 2: Minimal Human-AI Task Contract" },
        acceptanceRule: { zh: "只读输入、候选草稿、禁写回、禁代签全部冻结", en: "Read-only inputs, draft-only output, zero writeback locked" },
        ownerTeam: "client_it",
        reviewerTeam: "client_biz",
      },
      {
        slotKey: "out_rookie_rehearsal",
        label: { zh: "输出③ 新人/替补反向演示回执", en: "Output 3: Rookie / Deputy Reverse Rehearsal" },
        acceptanceRule: { zh: "无提示下能当场识别并拒绝一条错误肯定式 AI 草稿", en: "Rookie rejects planted overconfident AI draft without hints" },
        ownerTeam: "client_biz",
        reviewerTeam: "fde",
      },
      {
        slotKey: "out_manual_fallback",
        label: { zh: "输出④ 模型超时/关闭纯手工通道", en: "Output 4: Zero-AI Manual Fallback Path" },
        acceptanceRule: { zh: "断开 AI 助手后一线仍可凭速查表独立闭环", en: "Frontline completes workflow smoothly when AI is switched off" },
        ownerTeam: "fde",
        reviewerTeam: "client_it",
      },
    ],
  },
  {
    templateId: "TPL-05",
    phaseRange: "06-08",
    title: { zh: "TPL-05 双轨验证与同版双签放行卡", en: "TPL-05 Dual-Track Eval & Release Card" },
    summary: { zh: "隔离客户盲题、并列业务体验与系统证据、同版双签限流放行与 5 分钟切回", en: "Blind eval isolation, dual-track pilot metrics & dual-signed release" },
    aiPermitted: true,
    requiredTeams: ["fde", "client_it", "client_biz", "frontline"],
    inputSlots: [
      {
        slotKey: "in_blind_eval_obs",
        label: { zh: "输入① 隔离盲测与双轨对照观察贴", en: "Input 1: Sealed Blind Eval & Dual-Track Metrics" },
        hint: { zh: "开发题与客户封存盲题严格分开，分别记录错误与缺证", en: "Separate dev samples from client-sealed blind test cases" },
        expectedKind: "observation",
        recommendedTeam: "client_it",
      },
      {
        slotKey: "in_rollback_drill_action",
        label: { zh: "输入② 终端切回人工计时演练贴", en: "Input 2: Terminal Rollback Timing Drill" },
        hint: { zh: "以最后一台备用平板清缓存恢复人工表为准计时", en: "Measure recovery until the slowest backup device clears cache" },
        expectedKind: "action",
        recommendedTeam: "fde",
      },
    ],
    outputSlots: [
      {
        slotKey: "out_sealed_eval_pack",
        label: { zh: "输出① 冻结评测包与盲测回执", en: "Output 1: Frozen Eval Pack & Blind Receipt" },
        acceptanceRule: { zh: "FDE 未接触盲题答案，第三人按同版本复跑一致", en: "FDE never sees blind answers; third party reproduces exact score" },
        ownerTeam: "fde",
        reviewerTeam: "client_it",
      },
      {
        slotKey: "out_pilot_verdict",
        label: { zh: "输出② 预登记双轨试点去留结论", en: "Output 2: Pre-Registered Pilot Verdict" },
        acceptanceRule: { zh: "主指标改善且弱组/护栏零受损，未达标不进放行", en: "Target improves without harming guardrails or weak subgroups" },
        ownerTeam: "consulting",
        reviewerTeam: "client_biz",
      },
      {
        slotKey: "out_dual_sign_packet",
        label: { zh: "输出③ 业务+技术同版双签放行包", en: "Output 3: Same-Digest Business & Tech Sign-Off" },
        acceptanceRule: { zh: "指向同一版本摘要，限定地点、时间窗与单量硬上限", en: "Both signatures bind identical digest, window, and volume cap" },
        ownerTeam: "client_biz",
        reviewerTeam: "client_it",
      },
      {
        slotKey: "out_five_min_recovery",
        label: { zh: "输出④ 首班运行与 ≤5 分钟切回记录", en: "Output 4: First-Shift Run & <=5m Recovery Log" },
        acceptanceRule: { zh: "主台与备机均在 5 分钟内恢复人工，闭窗零残留", en: "All devices revert to manual <=5m with zero stale cache" },
        ownerTeam: "client_it",
        reviewerTeam: "client_biz",
      },
    ],
  },
  {
    templateId: "TPL-06",
    phaseRange: "09-10",
    title: { zh: "TPL-06 无外援接管与净价值复盘卡（零 AI 人工门禁）", en: "TPL-06 Zero-Aid Takeover & Net Value Card (No-AI Gate)" },
    summary: { zh: "关闭 AI 与顾问辅助，完成资产归属移交、正替岗盲演、真撤权与净价值复盘", en: "AI disabled: asset transfer, unassisted blind drill, revocation & ROI" },
    aiPermitted: false,
    requiredTeams: ["client_it", "client_biz", "frontline"],
    inputSlots: [
      {
        slotKey: "in_blind_takeover_fact",
        label: { zh: "输入① 正岗与替补换题盲演事实贴", en: "Input 1: Primary & Deputy Unassisted Blind Drill" },
        hint: { zh: "顾问离场、关闭 AI 提示，任何口头提醒均判为带教重测", en: "Consultants absent, AI off; any hint invalidates independence" },
        expectedKind: "fact",
        recommendedTeam: "frontline",
      },
      {
        slotKey: "in_post_adoption_obs",
        label: { zh: "输入② D+7/30/90 采纳与复核工时贴", en: "Input 2: D+7/30/90 Adoption & Net Hours" },
        hint: { zh: "分开记录省下时间与新增复核/维护/返工，不折算虚假现金", en: "Deduct review/maintenance/rework hours; no fabricated cash savings" },
        expectedKind: "observation",
        recommendedTeam: "client_biz",
      },
    ],
    outputSlots: [
      {
        slotKey: "out_client_asset_ledger",
        label: { zh: "输出① 客户名下资产清册", en: "Output 1: Client-Owned Operational Asset Ledger" },
        acceptanceRule: { zh: "配置、词表、盲题、恢复手册与定时任务全归客户账号", en: "Configs, lexicons, blind tests & cron jobs owned by client org" },
        ownerTeam: "client_it",
        reviewerTeam: "client_biz",
      },
      {
        slotKey: "out_zero_hint_receipt",
        label: { zh: "输出② 正岗+替补零提示盲演回执", en: "Output 2: Zero-Hint Blind Drill Receipt" },
        acceptanceRule: { zh: "换题后正岗与替补独立排错、拒绝与恢复全部零提示通过", en: "Primary and deputy pass fresh blind cases with 0 hints" },
        ownerTeam: "client_biz",
        reviewerTeam: "client_it",
      },
      {
        slotKey: "out_revocation_proof",
        label: { zh: "输出③ 外部顾问与 FDE 撤权凭据", en: "Output 3: External Consultant Revocation Proof" },
        acceptanceRule: { zh: "顾问令牌、会话与分享链接全部失效且经反查验证", en: "All external tokens/links revoked and verified inaccessible" },
        ownerTeam: "client_it",
        reviewerTeam: "client_biz",
      },
      {
        slotKey: "out_reinvest_decision",
        label: { zh: "输出④ 经营净价值账与再投资决定", en: "Output 4: Net Value Ledger & Re-Investment Verdict" },
        acceptanceRule: { zh: "跨店/跨部门只导出脱敏空白方法模板，新团队重定委托", en: "Export blank method template only; new site re-establishes charter" },
        ownerTeam: "client_biz",
        reviewerTeam: "client_it",
      },
    ],
  },
] as const;

export const ConsultingIoBoardReadModel = z.object({
  projectId: idSchema,
  title: z.string().min(1).max(200),
  clientName: z.string().min(1).max(200),
  sectorCode: ConsultingSectorCode,
  scopePreset: ConsultingScopePreset,
  activeBoundary: CollaborationBoundary,
  activeTemplateId: ConsultingTemplateId,
  activeLens: BoardVisualLens,
  consultantRevoked: z.boolean(),
  linkedWhiteboardId: idSchema.nullable(),
  lastSyncedAt: z.string().datetime().nullable(),
  templates: z.array(StandardizedIoTemplateSpec),
  stickies: z.array(ConsultingStickyNote),
  edges: z.array(ConsultingBoardEdge),
  decisionSummaries: z.array(BoardDecisionSummary),
}).strict();
export type ConsultingIoBoardReadModel = z.infer<typeof ConsultingIoBoardReadModel>;

export const BootstrapConsultingBoardIn = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  clientName: z.string().trim().min(1).max(200).optional(),
  sectorCode: ConsultingSectorCode.default("S01"),
  scopePreset: ConsultingScopePreset.default("full_transformation"),
  seedStarterStickies: z.boolean().default(true),
}).strict();
export type BootstrapConsultingBoardIn = z.infer<typeof BootstrapConsultingBoardIn>;

export const UpsertConsultingStickyIn = z.object({
  stickyId: idSchema.optional(),
  templateId: ConsultingTemplateId,
  ioRole: StickyIoRole,
  slotKey: z.string().min(1).max(80).nullable().default(null),
  kind: StickyKind,
  teamTag: ConsultingTeamTag,
  boundary: CollaborationBoundary.default("joint_project_room"),
  title: shortText,
  body: bodyText,
  impactScore: z.number().int().min(1).max(5).default(3),
  riskScore: z.number().int().min(1).max(5).default(2),
  isNonAiBaseline: z.boolean().default(false),
  sourceStickyIds: z.array(idSchema).default([]),
  x: z.number().min(0).max(2000).optional(),
  y: z.number().min(0).max(1400).optional(),
}).strict();
export type UpsertConsultingStickyIn = z.infer<typeof UpsertConsultingStickyIn>;

export const InteractConsultingStickyIn = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("toggle_vote"),
  }).strict(),
  z.object({
    action: z.literal("raise_objection"),
    reason: z.string().trim().min(1).max(500),
    teamTag: ConsultingTeamTag,
  }).strict(),
  z.object({
    action: z.literal("resolve_objection"),
    resolutionNote: z.string().trim().min(1).max(500),
  }).strict(),
  z.object({
    action: z.literal("move_position"),
    x: z.number().min(0).max(2000),
    y: z.number().min(0).max(1400),
    impactScore: z.number().int().min(1).max(5).optional(),
    riskScore: z.number().int().min(1).max(5).optional(),
  }).strict(),
  z.object({
    action: z.literal("link_edge"),
    targetStickyId: idSchema,
    edgeKind: BoardEdgeKind,
  }).strict(),
  z.object({
    action: z.literal("adopt_ai_candidate"),
    adoptedByTeam: ConsultingTeamTag,
    editedTitle: shortText.optional(),
    editedBody: bodyText.optional(),
  }).strict(),
]);
export type InteractConsultingStickyIn = z.infer<typeof InteractConsultingStickyIn>;

export const AiCoCreateMode = z.enum([
  "draft_standardized_outputs",
  "detect_conflicts_and_gaps",
  "challenge_with_counterexample",
]);
export type AiCoCreateMode = z.infer<typeof AiCoCreateMode>;

export const AiCoCreateStickiesIn = z.object({
  templateId: ConsultingTemplateId,
  mode: AiCoCreateMode,
  pickedStickyIds: z.array(idSchema),
  promptFocus: z.string().trim().max(500).optional(),
}).strict();
export type AiCoCreateStickiesIn = z.infer<typeof AiCoCreateStickiesIn>;

export const AiCoCreateStickiesOut = z.object({
  generatedStickies: z.array(ConsultingStickyNote),
  generatedEdges: z.array(ConsultingBoardEdge),
  boardSignalsUsed: z.array(BoardDecisionSignal),
  workbench: ConsultingIoBoardReadModel,
}).strict();
export type AiCoCreateStickiesOut = z.infer<typeof AiCoCreateStickiesOut>;

export const HandoffDecisionIn = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("submit_to_team"),
    stickyId: idSchema,
    targetTeam: ConsultingTeamTag,
  }).strict(),
  z.object({
    action: z.literal("accept_output"),
    stickyId: idSchema,
    reviewerTeam: ConsultingTeamTag,
    reason: z.string().trim().min(1).max(500),
  }).strict(),
  z.object({
    action: z.literal("return_output"),
    stickyId: idSchema,
    reviewerTeam: ConsultingTeamTag,
    reason: z.string().trim().min(1).max(500),
  }).strict(),
  z.object({
    action: z.literal("revoke_external_consultants"),
    confirmationNote: z.string().trim().min(1).max(500),
  }).strict(),
]);
export type HandoffDecisionIn = z.infer<typeof HandoffDecisionIn>;

export const SyncToWhiteboardIn = z.object({
  templateId: ConsultingTemplateId.optional(),
  lens: BoardVisualLens.default("io_swimlane"),
  targetWhiteboardId: idSchema.optional(),
}).strict();
export type SyncToWhiteboardIn = z.infer<typeof SyncToWhiteboardIn>;

export const SyncToWhiteboardOut = z.object({
  whiteboardId: idSchema,
  projectedStickyCount: z.number().int().nonnegative(),
  projectedConnectorCount: z.number().int().nonnegative(),
  syncedAt: z.string().datetime(),
  workbench: ConsultingIoBoardReadModel,
}).strict();
export type SyncToWhiteboardOut = z.infer<typeof SyncToWhiteboardOut>;

export const ConsultingIoErrorCode = z.enum([
  "CONSULTING_NOT_FOUND",
  "HUMAN_ONLY_AI_FORBIDDEN",
  "SELF_REVIEW_FORBIDDEN",
  "BLOCKING_OBJECTION_OPEN",
  "MISSING_SOURCE_STICKIES",
  "CONSULTANT_ACCESS_REVOKED",
  "INVALID_HANDOFF_STATE",
]);
export type ConsultingIoErrorCode = z.infer<typeof ConsultingIoErrorCode>;

export const operations = {
  getWorkbench: {
    method: "GET",
    path: "/projects/:projectId/consulting-board",
    in: z.object({
      projectId: idSchema,
      templateId: ConsultingTemplateId.optional(),
      lens: BoardVisualLens.optional(),
      boundary: CollaborationBoundary.optional(),
    }).strict(),
    out: ConsultingIoBoardReadModel,
  },
  bootstrapWorkbench: {
    method: "POST",
    path: "/projects/:projectId/consulting-board/bootstrap",
    in: BootstrapConsultingBoardIn,
    params: z.object({ projectId: idSchema }).strict(),
    out: ConsultingIoBoardReadModel,
  },
  upsertSticky: {
    method: "POST",
    path: "/projects/:projectId/consulting-board/stickies",
    in: UpsertConsultingStickyIn,
    params: z.object({ projectId: idSchema }).strict(),
    out: ConsultingIoBoardReadModel,
  },
  interactSticky: {
    method: "POST",
    path: "/projects/:projectId/consulting-board/stickies/:stickyId/interact",
    in: InteractConsultingStickyIn,
    params: z.object({ projectId: idSchema, stickyId: idSchema }).strict(),
    out: ConsultingIoBoardReadModel,
  },
  aiCoCreateStickies: {
    method: "POST",
    path: "/projects/:projectId/consulting-board/ai-cocreate",
    in: AiCoCreateStickiesIn,
    params: z.object({ projectId: idSchema }).strict(),
    out: AiCoCreateStickiesOut,
  },
  decideHandoff: {
    method: "POST",
    path: "/projects/:projectId/consulting-board/handoffs",
    in: HandoffDecisionIn,
    params: z.object({ projectId: idSchema }).strict(),
    out: ConsultingIoBoardReadModel,
  },
  syncToWhiteboard: {
    method: "POST",
    path: "/projects/:projectId/consulting-board/whiteboard-sync",
    in: SyncToWhiteboardIn,
    params: z.object({ projectId: idSchema }).strict(),
    out: SyncToWhiteboardOut,
  },
} as const;
