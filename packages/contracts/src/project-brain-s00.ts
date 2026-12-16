/**
 * Universal 30-Step Method Library (S00-01.1 through S00-10.3) for Project Brain v1.0.
 *
 * Single source of truth for the universal AI consulting and delivery step contracts across
 * all 10 phases (01 Clarify Mandate & Scope .. 10 Review Value & Expansion) with complete
 * bilingual { zh, en } copy, role governance, DAG dependencies, pass gates, and hard prohibitions.
 */
import { z } from "zod";
import {
  AiRunMode,
  BRAIN_PHASE_SPECS,
  BRAIN_STEP_CODES,
  BilingualText,
  BrainPhaseCode,
  BrainStepCode,
  HUMAN_ONLY_BRAIN_STEP_CODES,
  METHOD_PLAN_PRESETS,
  MethodPlanPresetKey,
  ProjectBrainRole,
  canRoleOwnOrReview,
  getDirectDownstreamStepCodes,
  getDirectUpstreamStepCodes,
  isAiAllowedForBrainStep,
} from "./project-brain";

export const StepAiPermittedMode = z.enum([
  "none",
  ...AiRunMode.options,
]);
export type StepAiPermittedMode = z.infer<typeof StepAiPermittedMode>;

export const IndustryStepContract = z
  .object({
    contractId: z.string().regex(/^S[0-9]{2}-(0[1-9]|10)\.[1-3]$/),
    industryPackCode: z.string().regex(/^S[0-9]{2}$/),
    phaseCode: BrainPhaseCode,
    phaseTitle: BilingualText,
    brainStepCode: BrainStepCode,
    title: BilingualText,
    purpose: BilingualText,
    ownerRole: ProjectBrainRole,
    collaboratorRoles: z.array(ProjectBrainRole),
    reviewerRole: ProjectBrainRole,
    aiPermittedMode: StepAiPermittedMode,
    requiredUpstreamStepCodes: z.array(BrainStepCode),
    requiredInputs: z.array(BilingualText).min(1),
    keyActions: z.array(BilingualText).min(1),
    deliverableTitle: BilingualText,
    passGates: z.array(BilingualText).min(1),
    downstreamConsumers: z.array(BrainStepCode),
    hardProhibitions: z.array(BilingualText).min(1),
  })
  .strict();
export type IndustryStepContract = z.infer<typeof IndustryStepContract>;

export const IndustryMethodPack = z
  .object({
    industryPackCode: z.string().regex(/^S[0-9]{2}$/),
    version: z.string().min(1),
    title: BilingualText,
    summary: BilingualText,
    steps: z.array(IndustryStepContract).length(30),
  })
  .strict();
export type IndustryMethodPack = z.infer<typeof IndustryMethodPack>;

type RawStepSpec = Omit<
  IndustryStepContract,
  | "contractId"
  | "industryPackCode"
  | "phaseCode"
  | "phaseTitle"
  | "requiredUpstreamStepCodes"
  | "downstreamConsumers"
>;

function defineS00Step(raw: RawStepSpec): IndustryStepContract {
  const phaseCode = raw.brainStepCode.split(".")[0] as BrainPhaseCode;
  return IndustryStepContract.parse({
    contractId: `S00-${raw.brainStepCode}`,
    industryPackCode: "S00",
    phaseCode,
    phaseTitle: BRAIN_PHASE_SPECS[phaseCode].title,
    brainStepCode: raw.brainStepCode,
    title: raw.title,
    purpose: raw.purpose,
    ownerRole: raw.ownerRole,
    collaboratorRoles: raw.collaboratorRoles,
    reviewerRole: raw.reviewerRole,
    aiPermittedMode: raw.aiPermittedMode,
    requiredUpstreamStepCodes: getDirectUpstreamStepCodes(raw.brainStepCode),
    requiredInputs: raw.requiredInputs,
    keyActions: raw.keyActions,
    deliverableTitle: raw.deliverableTitle,
    passGates: raw.passGates,
    downstreamConsumers: getDirectDownstreamStepCodes(raw.brainStepCode),
    hardProhibitions: raw.hardProhibitions,
  });
}

export const S00_STEP_CONTRACTS: readonly IndustryStepContract[] = [
  /* ── Phase 01: Clarify Mandate & Scope ──────────────────────────────────── */
  defineS00Step({
    brainStepCode: "01.1",
    title: { zh: "发起人诉求与业务边界对齐", en: "Sponsor Intent & Business Scope Alignment" },
    purpose: {
      zh: "明确客户发起人要解决的经营议题、预算与周期约束，并划清本期做与不做的业务边界。",
      en: "Align on the sponsor's business mandate, budget/timeline constraints, and explicit in-scope vs. out-of-scope boundaries.",
    },
    ownerRole: "partner_consultant",
    collaboratorRoles: ["fde", "ai_assistant"],
    reviewerRole: "sponsor_business_lead",
    aiPermittedMode: "research_assistant",
    requiredInputs: [
      { zh: "客户立项背景材料与商业委托说明", en: "Client engagement brief and commercial statement of work" },
      { zh: "管理层核心关切与业务预算上限", en: "Executive priorities and budget/timeline ceiling" },
    ],
    keyActions: [
      { zh: "访谈发起人并用一句话锁定本期要改变的经营决策", en: "Interview the sponsor to lock the target business decision in plain language" },
      { zh: "逐条列出本期包含与排除的业务部门、系统与流程范围", en: "Enumerate in-scope and out-of-scope business units, systems, and workflows" },
    ],
    deliverableTitle: { zh: "项目委托与业务范围说明书", en: "Engagement Mandate & Scope Charter" },
    passGates: [
      { zh: "目标经营议题、拍板人与验收时间窗已明确写死", en: "Target business decision, decision-maker, and deadline are explicitly documented" },
      { zh: "不做事项清单经客户发起人独立确认且无未解阻塞异议", en: "Non-goals list is independently confirmed by the sponsor with zero open blocking objections" },
    ],
    hardProhibitions: [
      { zh: "严禁在未锁定不做事项的情况下口头承诺全量自动化", en: "Never promise unbounded automation without documented scope exclusions" },
      { zh: "严禁由同一自然人既提交委托说明书又自审通过", en: "Never allow the submitter to self-review or self-approve the mandate charter" },
    ],
  }),
  defineS00Step({
    brainStepCode: "01.2",
    title: { zh: "数据访问分级授权与角色责任矩阵签署", en: "Tiered Data Access Authorization & Role Charter Signoff" },
    purpose: {
      zh: "建立咨询内部、联合项目室与客户运营区的分级访问授权，并为每个关键角色绑定自然人后备。",
      en: "Establish tiered data access across collaboration boundaries and bind named natural-person owners, reviewers, and backups.",
    },
    ownerRole: "client_it_data_owner",
    collaboratorRoles: ["partner_consultant", "qa_training_finance"],
    reviewerRole: "sponsor_business_lead",
    aiPermittedMode: "verification_assistant",
    requiredInputs: [
      { zh: "01.1 已通过的项目委托与业务范围说明书", en: "Accepted 01.1 Engagement Mandate & Scope Charter" },
      { zh: "客户数据安全分级目录与项目参与人员名册", en: "Client data classification policy and engagement roster" },
    ],
    keyActions: [
      { zh: "核定哪些原始材料允许进入项目大脑及 AI 可读范围", en: "Authorize which data sources may enter Project Brain and AI context scopes" },
      { zh: "为所有启用步骤指定独立的主责自然人、复核自然人与后备负责人", en: "Assign distinct natural-person owners, reviewers, and backup leads for active steps" },
    ],
    deliverableTitle: { zh: "数据访问授权书与自然人角色后备名册", en: "Data Access Authorization & Role Backup Roster" },
    passGates: [
      { zh: "每类敏感数据源均已登记最小权限边界与脱敏要求", en: "Every sensitive data source has explicit least-privilege and redaction rules" },
      { zh: "全部角色席位均绑定真实自然人且不存在自审或无后备空缺", en: "All role bindings resolve to distinct natural persons with non-empty backups" },
    ],
    hardProhibitions: [
      { zh: "严禁将 AI 助手指派为任何步骤的主责人、复核人或后备审批人", en: "Never assign ai_assistant as owner, reviewer, or backup approver" },
      { zh: "严禁在未获客户 IT 与发起人授权前导入生产隐私数据", en: "Never ingest production PII prior to formal data access signoff" },
    ],
  }),
  defineS00Step({
    brainStepCode: "01.3",
    title: { zh: "联合工作节奏与阶段门禁计划确认", en: "Joint Cadence & Stage Gate Plan Confirmation" },
    purpose: {
      zh: "根据所选方法预设锁定裁剪后的 DAG 步骤拓扑、评审节奏与停止条件。",
      en: "Lock the tailored method plan DAG topology, joint review cadence, and engagement kill/pause criteria.",
    },
    ownerRole: "partner_consultant",
    collaboratorRoles: ["fde", "frontline_backup", "ai_assistant"],
    reviewerRole: "sponsor_business_lead",
    aiPermittedMode: "workshop_assistant",
    requiredInputs: [
      { zh: "01.2 已签署的数据访问授权书与角色后备名册", en: "Accepted 01.2 Data Access Authorization & Role Backup Roster" },
      { zh: "选定的方法预设（诊断选型 / 受控试点 / 客户移交 / 全周期转型）", en: "Selected method preset (diagnostic, controlled pilot, handover, or full transformation)" },
    ],
    keyActions: [
      { zh: "校验裁剪后步骤集合的上游闭合性与拓扑顺序", en: "Verify upstream DAG closure and topological ordering of all selected steps" },
      { zh: "约定周例会、异步阻塞异议响应时限与阶段升级路径", en: "Establish review cadence, blocking-objection response SLAs, and escalation paths" },
    ],
    deliverableTitle: { zh: "联合推进计划与阶段门禁基线", en: "Joint Execution Plan & Stage Gate Baseline" },
    passGates: [
      { zh: "方法计划通过 DAG 依赖闭合校验且无缺失前置步骤", en: "Method plan passes DAG prerequisite closure validation with zero missing upstream steps" },
      { zh: "客户发起人确认阶段门禁与暂停止损条件", en: "Client sponsor confirms stage gates and explicit pause/stop thresholds" },
    ],
    hardProhibitions: [
      { zh: "严禁跳过上游前置步骤强行保留下游依赖步骤", en: "Never remove required upstream steps while retaining dependent downstream steps" },
      { zh: "严禁在计划中伪造虚构的完成率百分比", en: "Never display fabricated readiness or progress percentages" },
    ],
  }),

  /* ── Phase 02: Diagnose Current State & Baseline ────────────────────────── */
  defineS00Step({
    brainStepCode: "02.1",
    title: { zh: "一线情境访谈与真实作业样本采集", en: "Contextual Frontline Interviews & Work Sample Collection" },
    purpose: {
      zh: "深入一线真实作业现场采集多角色访谈与原始工单/文档样本，建立可溯源证据库。",
      en: "Collect multi-role contextual interviews and authentic operational work samples anchored as immutable evidence.",
    },
    ownerRole: "partner_consultant",
    collaboratorRoles: ["fde", "frontline_backup", "ai_assistant"],
    reviewerRole: "frontline_backup",
    aiPermittedMode: "research_assistant",
    requiredInputs: [
      { zh: "01.3 已确认的联合推进计划与采样范围", en: "Accepted 01.3 Joint Execution Plan & Stage Gate Baseline" },
      { zh: "授权范围内的一线岗位名单与历史作业样本", en: "Authorized frontline interviewee roster and historical work samples" },
    ],
    keyActions: [
      { zh: "按常态样本与极端异常样本分层采集一线实操记录", en: "Collect stratified routine and edge-case frontline operational samples" },
      { zh: "将访谈原话与附件切片固化为带 SHA-256 校验的证据引用", en: "Normalize quotes and artifacts into SHA-256 checksummed EvidenceRef entries" },
    ],
    deliverableTitle: { zh: "一线访谈证据集与作业样本台账", en: "Frontline Interview Evidence & Sample Register" },
    passGates: [
      { zh: "每条关键观察均关联可回跳的原始证据引用及样本分母", en: "Every key observation links to traceable EvidenceRef locators with explicit sample denominators" },
      { zh: "一线后备负责人复核确认样本真实反映现场而非管理层想象", en: "Frontline lead verifies samples reflect actual floor operations rather than idealized SOPs" },
    ],
    hardProhibitions: [
      { zh: "严禁把无出处的二手转述或 AI 臆测当作事实便签入库", en: "Never record unverified hearsay or AI hallucinations as factual evidence" },
      { zh: "严禁引用已撤回或越权的数据源片段", en: "Never cite revoked or out-of-grant source materials" },
    ],
  }),
  defineS00Step({
    brainStepCode: "02.2",
    title: { zh: "端到端现状流程还原与瓶颈异常识别", en: "End-to-End As-Is Process Mapping & Bottleneck Triage" },
    purpose: {
      zh: "在 A1 协作画布上还原现状端到端链路，定位返工黑洞、手工断点与高频异常。",
      en: "Map the actual end-to-end as-is workflow on the A1 canvas, pinpointing rework loops, handoff friction, and exceptions.",
    },
    ownerRole: "partner_consultant",
    collaboratorRoles: ["fde", "frontline_backup", "qa_training_finance", "ai_assistant"],
    reviewerRole: "frontline_backup",
    aiPermittedMode: "workshop_assistant",
    requiredInputs: [
      { zh: "02.1 一线访谈证据集与作业样本台账", en: "Accepted 02.1 Frontline Interview Evidence & Sample Register" },
    ],
    keyActions: [
      { zh: "用事实、观察与分歧便签标注真实流转路径与隐性兜底动作", en: "Map real flow steps and hidden manual workarounds using typed fact, observation, and conflict notes" },
      { zh: "识别排名前三的耗时瓶颈与高风险差错环节并绑定版本引用边", en: "Rank top latency bottlenecks and high-risk error points with pinned reference edges" },
    ],
    deliverableTitle: { zh: "现状价值流画布与异常瓶颈清单", en: "As-Is Value Stream Canvas & Bottleneck Log" },
    passGates: [
      { zh: "所有核心瓶颈与异常分支均挂接至少一条 02.1 真实样本证据", en: "All primary bottlenecks and exception branches link to concrete 02.1 sample evidence" },
      { zh: "角色间关于现状口径的分歧已显式记录并达成复核结论", en: "Cross-role disagreements on as-is behavior are explicitly logged and reconciled" },
    ],
    hardProhibitions: [
      { zh: "严禁只画理想制度流程图而隐瞒现场真实绕行路径", en: "Never substitute nominal policy flowcharts for actual floor behavior" },
      { zh: "严禁用投票热度直接覆盖一线提出的阻塞异议", en: "Never use note vote counts to override an open blocking objection" },
    ],
  }),
  defineS00Step({
    brainStepCode: "02.3",
    title: { zh: "核心经营指标基线测量与对账锁定", en: "Core Operational Metric Baseline Measurement & Lock" },
    purpose: {
      zh: "统一度量口径并锁定干预前的耗时、质量、成本与风险基线，作为后续试点唯一对照锚点。",
      en: "Define exact metric formulas and lock pre-intervention cycle-time, quality, cost, and risk baselines.",
    },
    ownerRole: "qa_training_finance",
    collaboratorRoles: ["partner_consultant", "client_it_data_owner", "ai_assistant"],
    reviewerRole: "sponsor_business_lead",
    aiPermittedMode: "verification_assistant",
    requiredInputs: [
      { zh: "02.2 现状价值流画布与异常瓶颈清单", en: "Accepted 02.2 As-Is Value Stream Canvas & Bottleneck Log" },
      { zh: "历史运营报表、质检记录与财务工时统计", en: "Historical operational logs, QA audits, and cycle-time records" },
    ],
    keyActions: [
      { zh: "定义每个指标的分子、分母、统计时间窗与异常剔除口径", en: "Specify numerator, denominator, observation window, and outlier rules for each baseline metric" },
      { zh: "对账业务报表与一线抽样实测值，注明任何缺失基线项", en: "Reconcile system reports against sampled floor measurements and flag unknown gaps honestly" },
    ],
    deliverableTitle: { zh: "经核验的现状指标基线表", en: "Verified Operational Metric Baseline Ledger" },
    passGates: [
      { zh: "基线数值具备可复现计算口径与原始样本出处", en: "Baseline figures have reproducible formulas and immutable source citations" },
      { zh: "质检/财务主责提交后经业务发起人独立签认锁定", en: "Submitted by QA/Finance governance and independently accepted by the business sponsor" },
    ],
    hardProhibitions: [
      { zh: "严禁编造缺失的历史基线数值以迎合商业预期", en: "Never fabricate missing historical baseline numbers" },
      { zh: "严禁在后续试点阶段事后篡改已锁定的基线口径", en: "Never retroactively alter locked baseline definitions during pilot evaluation" },
    ],
  }),

  /* ── Phase 03: Inventory Data & System Boundaries ───────────────────────── */
  defineS00Step({
    brainStepCode: "03.1",
    title: { zh: "业务数据源盘点与质量抽样核验", en: "Business Data Source Inventory & Quality Sampling" },
    purpose: {
      zh: "查明支撑业务流程的真实文档、知识库与结构化数据质量、更新延迟及缺失率。",
      en: "Audit the availability, freshness, completeness, and noise profile of knowledge bases and structured operational data.",
    },
    ownerRole: "fde",
    collaboratorRoles: ["partner_consultant", "client_it_data_owner", "ai_assistant"],
    reviewerRole: "client_it_data_owner",
    aiPermittedMode: "research_assistant",
    requiredInputs: [
      { zh: "01.3 已确认的联合推进计划与 01.2 数据访问授权范围", en: "Accepted 01.3 Joint Execution Plan within 01.2 data authorization scope" },
    ],
    keyActions: [
      { zh: "盘点各业务知识源的版本权威性、覆盖率与过期冲突情况", en: "Catalog authoritative data sources, coverage gaps, and stale conflicting documents" },
      { zh: "执行小样本数据质量抽检，量化字段缺失、格式噪声与权限盲区", en: "Run sample quality audits quantifying missing fields, OCR/parsing noise, and permission blind spots" },
    ],
    deliverableTitle: { zh: "业务数据字典与样本质量核验单", en: "Business Data Dictionary & Quality Audit Sheet" },
    passGates: [
      { zh: "核心数据源的更新频率、权威责任人与已知缺陷均已登记", en: "Refresh cadence, data steward, and known quality defects are recorded for every core source" },
      { zh: "客户 IT 与数据负责人确认盘点清单与真实生产口径一致", en: "Client IT & Data Owner verifies inventory accuracy against production reality" },
    ],
    hardProhibitions: [
      { zh: "严禁把过期未维护的历史文档默认当作模型高可信知识源", en: "Never treat unmaintained legacy documents as ground-truth AI knowledge without audit" },
      { zh: "严禁超出 01.2 授权目录拉取无关业务库表", en: "Never extract tables or files outside the 01.2 authorized data boundary" },
    ],
  }),
  defineS00Step({
    brainStepCode: "03.2",
    title: { zh: "系统接口契约、网络隔离与身份边界核定", en: "System Interface, Network Isolation & Identity Boundary Audit" },
    purpose: {
      zh: "明确现有业务系统的读写接口能力、身份透传机制与网络出境/本地部署约束。",
      en: "Verify host system APIs, identity propagation, tenant isolation, and cloud/on-prem network egress constraints.",
    },
    ownerRole: "client_it_data_owner",
    collaboratorRoles: ["fde", "qa_training_finance"],
    reviewerRole: "fde",
    aiPermittedMode: "verification_assistant",
    requiredInputs: [
      { zh: "03.1 业务数据字典与样本质量核验单", en: "Accepted 03.1 Business Data Dictionary & Quality Audit Sheet" },
      { zh: "客户现有 IT 架构拓扑、SSO 身份体系与网关策略", en: "Client enterprise IT architecture, IAM/SSO topology, and network gateway policies" },
    ],
    keyActions: [
      { zh: "区分只读查询接口与高风险状态变更写接口的鉴权模式", en: "Separate read-only retrieval APIs from state-mutating write APIs and their auth guards" },
      { zh: "核定模型推理部署形态（本地零外发、专有云或受控云网关）", en: "Lock inference deployment topology (local zero-egress, VPC, or governed cloud gateway)" },
    ],
    deliverableTitle: { zh: "系统集成拓扑与最小权限接口规格", en: "Integration Topology & Least-Privilege Interface Spec" },
    passGates: [
      { zh: "所有外部接口均声明幂等性、超时降级策略与自然人身份归属", en: "Every integration endpoint specifies idempotency, timeout fail-closed rules, and user attribution" },
      { zh: "FDE 复核确认接口规格可在沙箱与生产环境一致落地", en: "FDE independently verifies technical feasibility across sandbox and production environments" },
    ],
    hardProhibitions: [
      { zh: "严禁使用共享超级管理员静态密钥供 AI 代理直接写生产库", en: "Never grant shared superuser credentials for direct AI writes to production databases" },
      { zh: "严禁绕过客户网关或零外发红线私自调用外部公网模型", en: "Never bypass client egress controls or zero-egress policies" },
    ],
  }),
  defineS00Step({
    brainStepCode: "03.3",
    title: { zh: "合规红线、留痕审计与回滚技术约束确认", en: "Compliance Redlines, Audit Retention & Technical Rollback Constraints" },
    purpose: {
      zh: "锁定行业监管红线、审计日志不可篡改留存期限与秒级/分钟级技术熔断回滚硬指标。",
      en: "Lock regulatory redlines, immutable audit retention windows, and deterministic technical kill-switch requirements.",
    },
    ownerRole: "client_it_data_owner",
    collaboratorRoles: ["fde", "partner_consultant", "qa_training_finance"],
    reviewerRole: "qa_training_finance",
    aiPermittedMode: "verification_assistant",
    requiredInputs: [
      { zh: "03.2 系统集成拓扑与最小权限接口规格", en: "Accepted 03.2 Integration Topology & Least-Privilege Interface Spec" },
    ],
    keyActions: [
      { zh: "逐条列出禁止 AI 自动拍板或直接触达外部客户的合规禁区", en: "List regulatory zones where autonomous AI execution or direct external customer contact is forbidden" },
      { zh: "规定每次 AI 推理与人工裁定的审计留痕字段与一键切回纯人工时限", en: "Specify mandatory provenance fields and maximum time-to-rollback to pure manual operations" },
    ],
    deliverableTitle: { zh: "技术安全、合规红线与回滚约束确认单", en: "Security, Compliance & Rollback Constraint Signoff" },
    passGates: [
      { zh: "合规禁区、留存周期与熔断恢复时间目标（RTO）均已量化定稿", en: "Compliance redlines, retention period, and rollback RTO are quantitatively defined" },
      { zh: "质检/合规负责人独立复核签认且无未解风险异议", en: "QA/Compliance lead independently accepts constraints with zero unresolved objections" },
    ],
    hardProhibitions: [
      { zh: "严禁在无一键回滚通道的系统上设计不可逆自动写操作", en: "Never design irreversible automated writes on systems lacking a verified rollback path" },
      { zh: "严禁关闭或删改 AI 调用与人工审批的溯源审计事件流", en: "Never disable, truncate, or mutate provenance audit logs" },
    ],
  }),

  /* ── Phase 04: Define Problem & Value Hypotheses ────────────────────────── */
  defineS00Step({
    brainStepCode: "04.1",
    title: { zh: "根因证据交叉核验与伪命题排除", en: "Root-Cause Triangulation & False-Premise Elimination" },
    purpose: {
      zh: "将一线定性证据与定量指标基线交叉比对，区分表面症状与真实根因，剔除缺乏证据支撑的伪需求。",
      en: "Triangulate qualitative floor observations against locked quantitative baselines to separate root causes from symptoms.",
    },
    ownerRole: "partner_consultant",
    collaboratorRoles: ["frontline_backup", "qa_training_finance", "ai_assistant"],
    reviewerRole: "qa_training_finance",
    aiPermittedMode: "research_assistant",
    requiredInputs: [
      { zh: "02.3 经核验的现状指标基线表与 02.1/02.2 现场证据", en: "Accepted 02.3 Metric Baseline Ledger and 02.1/02.2 field evidence" },
    ],
    keyActions: [
      { zh: "对每条核心根因主张同时列出支持证据、反例样本与适用边界", en: "Document supporting evidence, counter-examples, and scope limits for each root-cause claim" },
      { zh: "识别仅靠流程简化或规则治理即可解决、无需引入 AI 的环节", en: "Identify problems solvable via simple process/policy cleanup without unnecessary AI complexity" },
    ],
    deliverableTitle: { zh: "根因证据矩阵与反证排除记录", en: "Root-Cause Evidence Matrix & Counter-Evidence Log" },
    passGates: [
      { zh: "所有保留的根因结论均具备多源交叉证据且保留反例说明", en: "Retained root causes have multi-source triangulated evidence and documented counter-evidence" },
      { zh: "质检/财务治理角色独立复核结论强度未超出样本支撑范围", en: "QA/Finance reviewer confirms claim strength does not exceed sample coverage" },
    ],
    hardProhibitions: [
      { zh: "严禁选择性隐藏反证样本以强推预设技术方案", en: "Nevercherry-pick evidence or suppress counter-examples to justify a predetermined tool" },
      { zh: "严禁用局部小样本结论无条件外推至未采样客群", en: "Never extrapolate narrow sample findings to unsampled segments without explicit caveats" },
    ],
  }),
  defineS00Step({
    brainStepCode: "04.2",
    title: { zh: "候选干预方向比较与取舍矩阵共创", en: "Candidate Intervention Comparison & Trade-Off Matrix" },
    purpose: {
      zh: "围绕真实根因构建至少两个可行干预选项（含暂缓/纯流程优化基线），统一比较价值、成本与风险。",
      en: "Construct and compare at least two viable intervention options across impact, effort, latency, risk, and evidence strength.",
    },
    ownerRole: "partner_consultant",
    collaboratorRoles: ["fde", "qa_training_finance", "frontline_backup", "ai_assistant"],
    reviewerRole: "sponsor_business_lead",
    aiPermittedMode: "workshop_assistant",
    requiredInputs: [
      { zh: "04.1 根因证据矩阵与反证排除记录", en: "Accepted 04.1 Root-Cause Evidence Matrix & Counter-Evidence Log" },
    ],
    keyActions: [
      { zh: "按经营影响、实施复杂度、数据就绪度与出错代价并列比较各选项", en: "Compare options across business impact, build complexity, data readiness, and failure blast radius" },
      { zh: "标明哪些未验证假设一旦不成立将导致推荐排序反转", en: "Specify reversal conditions showing which invalidated assumptions would flip option rankings" },
    ],
    deliverableTitle: { zh: "候选方案取舍矩阵与排序反转条件", en: "Intervention Trade-Off Matrix & Reversal Conditions" },
    passGates: [
      { zh: "至少包含两个实质可比较方案并注明不投入或暂缓的代价", en: "At least two substantive options are compared alongside the cost of deferral" },
      { zh: "客户发起人确认比较维度完整且推荐取舍逻辑透明", en: "Sponsor confirms evaluation dimensions and trade-off rationale" },
    ],
    hardProhibitions: [
      { zh: "严禁构造稻草人陪跑方案伪装成多方案比较", en: "Never fabricate strawman options to force a single predetermined choice" },
      { zh: "严禁把尚未证实的收益假设写成确定性承诺回报", en: "Never present unverified ROI assumptions as guaranteed financial outcomes" },
    ],
  }),
  defineS00Step({
    brainStepCode: "04.3",
    title: { zh: "正式问题陈述与可证伪价值假设拍板", en: "Formal Problem Statement & Falsifiable Value Hypothesis Signoff" },
    purpose: {
      zh: "定稿管理层签署的问题陈述书，锁定优先切入场景、目标改善门槛以及触发止损退出的明确条件。",
      en: "Finalize the executive Problem Statement locking target scenario, success thresholds, and falsifiable kill criteria.",
    },
    ownerRole: "partner_consultant",
    collaboratorRoles: ["frontline_backup", "qa_training_finance", "ai_assistant"],
    reviewerRole: "sponsor_business_lead",
    aiPermittedMode: "deliverable_draft",
    requiredInputs: [
      { zh: "04.2 候选方案取舍矩阵与 02.3 现状指标基线表", en: "Accepted 04.2 Trade-Off Matrix and 02.3 Operational Metric Baseline Ledger" },
    ],
    keyActions: [
      { zh: "汇总阶段 01-04 形成结构化问题陈述，绑定所用画布与证据固定版本", en: "Synthesize Phases 01-04 into the formal Problem Statement pinned to exact evidence and canvas revisions" },
      { zh: "写明试点必须达到的最低有效门槛与未达标时的停止/收敛动作", en: "Define minimum viable pilot pass thresholds and mandatory stop/narrow actions on failure" },
    ],
    deliverableTitle: { zh: "正式问题陈述与可证伪目标门槛契约", en: "Approved Problem Statement & Target Threshold Charter" },
    passGates: [
      { zh: "每项预期改善目标均可直接对齐 02.3 基线口径进行验算", en: "Every target metric delta maps directly to a locked 02.3 baseline formula" },
      { zh: "发起人独立签署拍板，无任何挂起的阻塞异议", en: "Independently accepted by the business sponsor with zero open blocking objections" },
    ],
    hardProhibitions: [
      { zh: "严禁设立无法被实验结果证伪的模糊成功标准", en: "Never adopt unfalsifiable or purely subjective success criteria" },
      { zh: "严禁在问题陈述未获确认前直接跳入生产开发或采购上线", en: "Never proceed to blueprint build or rollout before Problem Statement acceptance" },
    ],
  }),

  /* ── Phase 05: Design Human-AI Service Blueprint ────────────────────────── */
  defineS00Step({
    brainStepCode: "05.1",
    title: { zh: "未来态服务流程与人机责任边界设计", en: "To-Be Service Flow & Human-AI Responsibility Split" },
    purpose: {
      zh: "结合已确认的数据系统约束与问题契约，逐节点划分纯人工、AI 辅助草拟、人工复核拍板与系统自动记录。",
      en: "Combine data/system constraints and problem charter to define exact human-only, AI-drafted, human-verified, and automated steps.",
    },
    ownerRole: "partner_consultant",
    collaboratorRoles: ["fde", "frontline_backup", "client_it_data_owner", "ai_assistant"],
    reviewerRole: "frontline_backup",
    aiPermittedMode: "workshop_assistant",
    requiredInputs: [
      { zh: "03.3 技术安全合规红线确认单与 04.3 正式问题陈述契约", en: "Accepted 03.3 Security/Compliance Signoff and 04.3 Approved Problem Statement" },
    ],
    keyActions: [
      { zh: "在服务蓝图上明确前台客户体验、一线操作动作、AI 代理任务与后台支撑接口", en: "Map customer touchpoints, frontline operator actions, AI tasks, and backend system calls" },
      { zh: "为每个 AI 输出节点绑定必须具备的自然人复核人或确认动作", en: "Bind an explicit human verification checkpoint to every high-impact AI output node" },
    ],
    deliverableTitle: { zh: "目标人机协作服务蓝图画布", en: "Target Human-AI Service Blueprint Canvas" },
    passGates: [
      { zh: "所有人机交接点均满足 03.3 合规红线且不突破 03.2 接口权限", en: "All human-AI handoffs honor 03.3 compliance redlines and 03.2 least-privilege API limits" },
      { zh: "一线执行代表确认新流程在实际班次负荷下可操作、不增额外盲区", en: "Frontline representative verifies operational ergonomics under realistic shift workloads" },
    ],
    hardProhibitions: [
      { zh: "严禁在缺乏数据与系统盘点（03）或问题定义（04）时凭空拼凑服务蓝图", en: "Never author a service blueprint without accepted Phase 03 and Phase 04 prerequisites" },
      { zh: "严禁把最终对外承诺或资金/合规裁定权直接交给 AI 自动放行", en: "Never delegate binding external commitments or financial/regulatory rulings to autonomous AI" },
    ],
  }),
  defineS00Step({
    brainStepCode: "05.2",
    title: { zh: "异常升级、置信度拦截与人工接管契约定义", en: "Exception Escalation, Guardrails & Human Takeover Contract" },
    purpose: {
      zh: "穷举缺证据、冲突材料、超范围请求、接口超时等异常场景，规定确定性的拦截规则与人工接管SOP。",
      en: "Define deterministic guardrail triggers, refusal/abstention rules, and human takeover SLAs for ambiguous or high-risk cases.",
    },
    ownerRole: "fde",
    collaboratorRoles: ["frontline_backup", "partner_consultant", "qa_training_finance", "ai_assistant"],
    reviewerRole: "qa_training_finance",
    aiPermittedMode: "deliverable_draft",
    requiredInputs: [
      { zh: "05.1 目标人机协作服务蓝图画布与 02.2 历史异常样本", en: "Accepted 05.1 Service Blueprint Canvas and 02.2 historical exception catalog" },
    ],
    keyActions: [
      { zh: "制定当材料缺失或冲突时 AI 必须保留未知项并转交人工的硬规则", en: "Define hard abstention rules requiring AI to flag unknowns and escalate on missing/conflicting sources" },
      { zh: "设计一线人员一键否决、改写或降级回纯人工队列的操作路径", en: "Specify one-click operator override, edit, and fallback-to-manual queue routing" },
    ],
    deliverableTitle: { zh: "异常分级处置与人工接管契约", en: "Exception Triage & Human Takeover Contract" },
    passGates: [
      { zh: "每类高风险异常均有明确的触发判据、接管角色与兜底时限", en: "Every high-risk exception class has deterministic trigger criteria, receiving role, and SLA" },
      { zh: "质检治理角色复核确认不存在静默吞错或无痕降级路径", en: "QA governance confirms zero silent failure or untraced fallback paths" },
    ],
    hardProhibitions: [
      { zh: "严禁让 AI 在证据缺失时强行编造完整答案掩盖不确定性", en: "Never allow AI to hallucinate completeness when required evidence is absent" },
      { zh: "严禁剥夺一线操作员随时接管或退回 AI 草稿的控制权", en: "Never strip frontline operators of immediate override and manual fallback authority" },
    ],
  }),
  defineS00Step({
    brainStepCode: "05.3",
    title: { zh: "岗位协同操作规格与服务蓝图联合签认", en: "Role Operating Specification & Joint Blueprint Signoff" },
    purpose: {
      zh: "将人机服务蓝图与异常接管契约转化为各岗位可执行的操作卡与评测标准，完成进入沙箱前的联合签认。",
      en: "Consolidate blueprint and takeover rules into role-specific operating cards and evaluation rubrics signed off for build.",
    },
    ownerRole: "partner_consultant",
    collaboratorRoles: ["frontline_backup", "client_it_data_owner", "fde", "ai_assistant"],
    reviewerRole: "sponsor_business_lead",
    aiPermittedMode: "deliverable_draft",
    requiredInputs: [
      { zh: "05.1 目标服务蓝图画布与 05.2 异常分级处置契约", en: "Accepted 05.1 Service Blueprint Canvas and 05.2 Human Takeover Contract" },
    ],
    keyActions: [
      { zh: "编写一线经办、复核人与 IT 值班三方协同操作卡片", en: "Author concise operating cards for frontline operators, reviewers, and IT stewards" },
      { zh: "冻结进入阶段 06 沙箱验证的评测集构成与准入红线", en: "Freeze benchmark dataset composition and pilot-entry pass thresholds for Phase 06" },
    ],
    deliverableTitle: { zh: "联合签认的人机服务蓝图定版包", en: "Signed Human-AI Service Blueprint Package" },
    passGates: [
      { zh: "业务、一线与 IT 对各自职责边界及异常处理动作达成一致", en: "Business, frontline, and IT stakeholders align on role boundaries and escalation duties" },
      { zh: "业务发起人独立复核签认定版，作为客户摘要记录单一事实源", en: "Sponsor independently signs off the package as the authoritative Human-AI Service Blueprint record" },
    ],
    hardProhibitions: [
      { zh: "严禁在未获一线与业务签认前私自上线与蓝图不符的隐藏自动化动作", en: "Never deploy undocumented automation behaviors diverging from the signed service blueprint" },
      { zh: "严禁绕过版本固定直接口头修改人机权责边界", en: "Never alter human-AI accountability boundaries without publishing a new verified revision" },
    ],
  }),

  /* ── Phase 06: Validate Prototype & Sandbox Evaluation ──────────────────── */
  defineS00Step({
    brainStepCode: "06.1",
    title: { zh: "限定范围沙箱与受控试点准入授权", en: "Bounded Sandbox & Controlled Pilot Entry Authorization" },
    purpose: {
      zh: "在进入真实配置与试运行前，由业务与 IT 明确签署沙箱数据范围、试点队列上限、起止窗口与停止开关。",
      en: "Formally authorize bounded sandbox data, pilot sample cap, observation window, and emergency stop authority.",
    },
    ownerRole: "sponsor_business_lead",
    collaboratorRoles: ["partner_consultant", "fde", "qa_training_finance"],
    reviewerRole: "client_it_data_owner",
    aiPermittedMode: "verification_assistant",
    requiredInputs: [
      { zh: "05.3 联合签认的人机服务蓝图定版包与 01.2 数据分级授权基线", en: "Accepted 05.3 Signed Service Blueprint Package and 01.2 Data Access Charter" },
    ],
    keyActions: [
      { zh: "核定沙箱可用的脱敏/限定样本批次、试点最大样本数（如 N<=100）及允许队列", en: "Lock permitted sandbox dataset, maximum pilot sample cap, and eligible work queues" },
      { zh: "明确任何越权、关键错误或超时情况下的立即熔断责任人", en: "Designate named circuit-breaker owners empowered to halt trial runs immediately" },
    ],
    deliverableTitle: { zh: "限定范围沙箱与受控试点准入授权书", en: "Bounded Sandbox & Pilot Entry Authorization Record" },
    passGates: [
      { zh: "样本上限、队列边界、有效时间窗与回滚开关均已书面写死", en: "Sample cap, queue scope, validity window, and kill-switch owner are explicitly locked" },
      { zh: "业务发起人提交、客户 IT 负责人独立复核通过并归入授权记录", en: "Submitted by Business Sponsor and independently accepted by Client IT Owner" },
    ],
    hardProhibitions: [
      { zh: "严禁借沙箱测试之名无上限接入全量生产流量", en: "Never route unbounded live production traffic into a sandbox evaluation" },
      { zh: "严禁在准入授权过期或被退回状态下启动试运行", en: "Never initiate trial runs under an expired or returned authorization" },
    ],
  }),
  defineS00Step({
    brainStepCode: "06.2",
    title: { zh: "沙箱工作流装配与离线基准样本评测", en: "Sandbox Workflow Assembly & Offline Benchmark Evaluation" },
    purpose: {
      zh: "在隔离沙箱内固定模型、提示词、技能包与检索配置版本，用包含反例与边界案例的离线基准集全面评测并披露失败样本。",
      en: "Pin model, prompt, skill, and retrieval versions in an isolated sandbox and run offline evaluations disclosing all failure cases.",
    },
    ownerRole: "fde",
    collaboratorRoles: ["partner_consultant", "qa_training_finance", "ai_assistant"],
    reviewerRole: "qa_training_finance",
    aiPermittedMode: "verification_assistant",
    requiredInputs: [
      { zh: "06.1 限定范围沙箱准入授权书与 02.1 分层历史基准样本", en: "Accepted 06.1 Sandbox Authorization and 02.1 stratified benchmark samples" },
    ],
    keyActions: [
      { zh: "固定沙箱运行时配置快照（模型标识、技能版本、权限策略摘要）", en: "Pin deterministic sandbox configuration manifest (model ID, skill rev, policy digest)" },
      { zh: "对常规样本、缺失证据样本与对抗越权样本逐条跑离线评测并完整保留失败详情", en: "Evaluate routine, missing-evidence, and adversarial boundary cases, preserving full failure traces" },
    ],
    deliverableTitle: { zh: "沙箱配置快照与离线评测失败样本报告", en: "Sandbox Config Snapshot & Offline Failure Benchmark Report" },
    passGates: [
      { zh: "越权泄露与编造禁止项命中率为零，且关键质量门槛达到 05.3 约定标准", en: "Zero unauthorized leakage or redline breaches, meeting 05.3 quality thresholds" },
      { zh: "失败样本不经删减完整披露，经质检角色独立复核通过", en: "All failed samples are transparently disclosed and independently accepted by QA governance" },
    ],
    hardProhibitions: [
      { zh: "严禁针对评测集硬编码作弊或只挑选表现好的样本汇报成功率", en: "Never hardcode benchmark answers or cherry-pick passing samples while hiding failures" },
      { zh: "严禁使用未锁定版本摘要的浮动配置进入下一阶段", en: "Never advance with unpinned floating model or prompt configurations" },
    ],
  }),
  defineS00Step({
    brainStepCode: "06.3",
    title: { zh: "一线影子回放走查与独立对账验证", en: "Frontline Shadow Replay Walkthrough & Independent Reconciliation" },
    purpose: {
      zh: "在不影响真实外部客户的影子模式下，由一线操作员用真实任务走查交互原型并对账人工裁定一致性。",
      en: "Run non-intrusive shadow replay walkthroughs with frontline operators to verify UI ergonomics, guardrails, and output parity.",
    },
    ownerRole: "fde",
    collaboratorRoles: ["frontline_backup", "qa_training_finance", "client_it_data_owner", "ai_assistant"],
    reviewerRole: "frontline_backup",
    aiPermittedMode: "verification_assistant",
    requiredInputs: [
      { zh: "06.2 沙箱配置快照与离线评测失败样本报告", en: "Accepted 06.2 Sandbox Config Snapshot & Offline Failure Benchmark Report" },
    ],
    keyActions: [
      { zh: "在影子环境回放真实业务输入，由一线操作员实测核对、修改、退回与人工接手全链路", en: "Replay real operational inputs in shadow mode while operators exercise review, edit, and manual takeover" },
      { zh: "独立对账影子输出与资深人工处理结果，记录交互缺陷并修复复测", en: "Reconcile shadow outputs against senior human dispositions and close critical walkthrough defects" },
    ],
    deliverableTitle: { zh: "影子回放走查与独立对账核验报告", en: "Shadow Replay Walkthrough & Reconciliation Report" },
    passGates: [
      { zh: "一线走查证实证据回跳、异常提醒与一键切回人工均顺畅可用", en: "Frontline walkthrough confirms citation backlinks, warning prompts, and manual fallback work reliably" },
      { zh: "高风险误放行缺陷已清零，一线后备负责人签认具备小批量试运行条件", en: "High-risk false-pass defects are zeroed and Frontline Lead signs off readiness for controlled live pilot" },
    ],
    hardProhibitions: [
      { zh: "严禁让影子回放产生的测试消息或写操作触达真实外部客户或正式账本", en: "Never allow shadow-mode outputs to reach external customers or mutate production ledgers" },
      { zh: "严禁由开发工程师代替真实一线经办人完成可用性走查签认", en: "Never substitute developer self-testing for authentic frontline operator walkthrough signoff" },
    ],
  }),

  /* ── Phase 07: Run Controlled Pilot ─────────────────────────────────────── */
  defineS00Step({
    brainStepCode: "07.1",
    title: { zh: "小批量真实样本受控试运行与逐笔留痕", en: "Small-Batch Controlled Live Trial & Per-Sample Provenance Logging" },
    purpose: {
      zh: "在 06.1 授权上限与队列范围内开启小批量真实业务试运行，对每一笔样本登记草稿确认或转人工回执。",
      en: "Execute bounded live pilot within 06.1 sample limits, recording immutable per-sample human confirmation or manual closure receipts.",
    },
    ownerRole: "frontline_backup",
    collaboratorRoles: ["fde", "partner_consultant", "qa_training_finance", "ai_assistant"],
    reviewerRole: "fde",
    aiPermittedMode: "project_qa",
    requiredInputs: [
      { zh: "02.3 现状指标基线表与 06.3 影子回放对账核验报告", en: "Accepted 02.3 Metric Baseline Ledger and 06.3 Shadow Replay Reconciliation Report" },
    ],
    keyActions: [
      { zh: "严格按授权样本上限逐笔登记试点样本、风险等级、采用草稿或人工接管闭环回执", en: "Register each pilot sample within batch limits, logging risk tier, draft confirmation, or manual resolution receipt" },
      { zh: "实时监控耗时、引用准确率与操作员改写幅度，保持随时可暂停状态", en: "Track cycle time, citation validity, and operator edit rates with live pause/stop readiness" },
    ],
    deliverableTitle: { zh: "受控试点运行台账与逐笔样本回执", en: "Controlled Pilot Execution Ledger & Sample Receipts" },
    passGates: [
      { zh: "试点样本总数不超授权上限且每一笔已登记样本均有明确终态回执", en: "Sample count respects cap and every registered sample has a closed disposition receipt" },
      { zh: "全程零越权访问、零未授权自动外发，FDE 独立核对事件摘要一致", en: "Zero scope violations or unauthorized external sends; FDE verifies ledger digest integrity" },
    ],
    hardProhibitions: [
      { zh: "严禁在试点进行中私自调高样本上限或扩充未授权业务队列", en: "Never widen pilot sample caps or queues mid-batch without a new signed authorization" },
      { zh: "严禁丢弃或漏记试运行中转人工兜底的失败样本", en: "Never omit or delete pilot samples that required manual fallback" },
    ],
  }),
  defineS00Step({
    brainStepCode: "07.2",
    title: { zh: "试点异常样本复核、人工兜底与熔断核验", en: "Pilot Exception Audit, Manual Fallback & Kill-Switch Verification" },
    purpose: {
      zh: "独立审计试点期间所有异常拦截、人工改写与潜在风险事件，实测暂停/停止开关确保紧急制动真实有效。",
      en: "Independently audit every pilot exception, operator edit, and fallback receipt while verifying pause/circuit-breaker responsiveness.",
    },
    ownerRole: "qa_training_finance",
    collaboratorRoles: ["fde", "frontline_backup", "client_it_data_owner"],
    reviewerRole: "client_it_data_owner",
    aiPermittedMode: "verification_assistant",
    requiredInputs: [
      { zh: "07.1 受控试点运行台账与逐笔样本回执", en: "Accepted 07.1 Controlled Pilot Execution Ledger & Sample Receipts" },
    ],
    keyActions: [
      { zh: "逐笔抽检高风险与转人工样本，核实拦截规则是否按 05.2 契约准确触发", en: "Audit high-risk and manual-fallback samples against 05.2 escalation trigger specifications" },
      { zh: "核验暂停与紧急停止机制在真实运行链路上的即时生效与无损恢复", en: "Verify immediate effect and clean state preservation of pilot pause/stop controls" },
    ],
    deliverableTitle: { zh: "试点异常闭环处置与熔断核验单", en: "Pilot Exception Closure & Circuit-Breaker Audit Log" },
    passGates: [
      { zh: "所有开放处置项均已闭环，不存在悬空未决的异常样本或安全隐患", en: "All sample dispositions are closed with zero unresolved safety or data-leak incidents" },
      { zh: "客户 IT 负责人独立复核确认安全边界与熔断控制真实可靠", en: "Client IT Owner independently accepts security boundary and circuit-breaker audit evidence" },
    ],
    hardProhibitions: [
      { zh: "严禁在存在未闭环高风险异常时强行提交生产放行申请", en: "Never advance toward production release while open pilot exceptions remain unresolved" },
      { zh: "严禁只做纸面推演而不核验真实试点台账的事件摘要哈希", en: "Never accept unverified summaries disconnected from the immutable pilot event digest" },
    ],
  }),
  defineS00Step({
    brainStepCode: "07.3",
    title: { zh: "试点实测成效对照基线核算与去留建议", en: "Pilot Outcome vs. Baseline Reconciliation & Go/No-Go Recommendation" },
    purpose: {
      zh: "用 07.1/07.2 固定摘要证据严格对照 02.3 基线与 04.3 门槛核算真实成效，如实给出进入放行评审、补采证据或停止的裁定建议。",
      en: "Reconcile digest-locked pilot outcomes against 02.3 baselines and 04.3 thresholds to issue an honest Go, Collect-More, or Stop ruling.",
    },
    ownerRole: "partner_consultant",
    collaboratorRoles: ["qa_training_finance", "fde", "frontline_backup", "ai_assistant"],
    reviewerRole: "sponsor_business_lead",
    aiPermittedMode: "deliverable_draft",
    requiredInputs: [
      { zh: "02.3 现状指标基线表、04.3 目标门槛契约与 07.2 试点异常核验单", en: "Accepted 02.3 Baseline Ledger, 04.3 Threshold Charter, and 07.2 Pilot Audit Log" },
    ],
    keyActions: [
      { zh: "并列呈现试点前后中位数/均值变化、样本分母、草稿可用率与人工兜底比例", en: "Report pre/post metric deltas, exact sample denominators, draft usability rate, and manual fallback ratio" },
      { zh: "基于实测结果明确提交生产放行、维持受限迭代或终止项目的正式建议及依据摘要", en: "Recommend production release review, further bounded iteration, or stop, pinned to pilot evidence digest" },
    ],
    deliverableTitle: { zh: "受控试点成效核算与去留决定单", en: "Pilot Outcome Reconciliation & Continuation Decision" },
    passGates: [
      { zh: "报告引用的试点证据摘要（SHA-256）与台账实时状态完全一致", en: "Cited pilot evidence SHA-256 digest matches the locked ledger snapshot exactly" },
      { zh: "业务发起人独立复核拍板去留决定；未达门槛项不得包装为达标", en: "Business Sponsor independently signs off continuation decision with zero threshold distortion" },
    ],
    hardProhibitions: [
      { zh: "严禁隐瞒样本量过小或方差过大的统计局限性", en: "Never conceal small-sample denominators or statistical variance limitations" },
      { zh: "严禁在台账新增事件导致摘要变化后沿用过期报告闯关", en: "Never reuse a stale pilot assessment after underlying pilot ledger events change" },
    ],
  }),

  /* ── Phase 08: Authorize & Execute Production Release ───────────────────── */
  defineS00Step({
    brainStepCode: "08.1",
    title: { zh: "生产发布就绪包核验与回滚窗口锁定", en: "Production Release Readiness Packet & Rollback Window Lock" },
    purpose: {
      zh: "组装包含候选版本哈希、核对清单、首波流量上限、起止时间窗与确定性回滚标识的生产发布包。",
      en: "Assemble the immutable production release packet pinning candidate artifact hashes, wave cap, window, and rollback ref.",
    },
    ownerRole: "fde",
    collaboratorRoles: ["client_it_data_owner", "qa_training_finance"],
    reviewerRole: "client_it_data_owner",
    aiPermittedMode: "verification_assistant",
    requiredInputs: [
      { zh: "07.3 已获放行评审同意的受控试点去留决定单", en: "Accepted 07.3 Pilot Continuation Decision authorizing release review" },
    ],
    keyActions: [
      { zh: "锁定候选生产配置与发布核对单的内容摘要（SHA-256），设置首波样本/流量上限", en: "Pin SHA-256 content hashes for release candidate and checklist alongside first-wave sample limits" },
      { zh: "绑定明确生效窗口（opensAt < closesAt）与一键回滚目标版本引用", en: "Lock valid release window timestamps and verified rollback target reference" },
    ],
    deliverableTitle: { zh: "生产发布就绪包与回滚窗口锁定单", en: "Production Release Packet & Rollback Window Lock" },
    passGates: [
      { zh: "试点决定摘要、候选配置摘要与核对单摘要三者完整闭环无漂移", en: "Pilot decision digest, candidate artifact digest, and checklist digest are intact and drift-free" },
      { zh: "客户 IT 负责人复核确认监控告警、值班人员与回滚脚本均已就位", en: "Client IT Owner confirms monitoring alerts, on-call roster, and rollback scripts are armed" },
    ],
    hardProhibitions: [
      { zh: "严禁在未绑定回滚目标或无明确流量上限的情况下提交全量裸发", en: "Never open a production release packet without a verified rollback ref and first-wave limit" },
      { zh: "严禁在候选配置发生任何改动后跳过重新计算发布包摘要", en: "Never mutate release artifacts without regenerating and re-verifying the packet digest" },
    ],
  }),
  defineS00Step({
    brainStepCode: "08.2",
    title: { zh: "业务负责人与客户 IT 双重独立放行签署", en: "Dual Business & Client IT Production Release Signoff" },
    purpose: {
      zh: "强制执行业务负责人与客户 IT 负责人针对同一发布包摘要的双重独立自然人签署，缺一不可放行。",
      en: "Enforce dual independent natural-person signatures from Business Sponsor and Client IT Owner on the exact release packet digest.",
    },
    ownerRole: "sponsor_business_lead",
    collaboratorRoles: ["partner_consultant", "qa_training_finance"],
    reviewerRole: "client_it_data_owner",
    aiPermittedMode: "verification_assistant",
    requiredInputs: [
      { zh: "08.1 生产发布就绪包与回滚窗口锁定单", en: "Accepted 08.1 Production Release Packet & Rollback Window Lock" },
    ],
    keyActions: [
      { zh: "业务发起人核对商业风险、客服告知与兜底承诺后签署商业放行意见", en: "Business Sponsor verifies operational readiness and signs business release approval" },
      { zh: "客户 IT 负责人独立核对安全隔离、回滚窗口与包摘要一致后完成第二重签署", en: "Client IT Owner independently verifies security/rollback controls and completes dual signoff" },
    ],
    deliverableTitle: { zh: "业务与 IT 双签生产放行授权单", en: "Dual-Signed Business & IT Production Release Authorization" },
    passGates: [
      { zh: "两份签署均绑定同一最新 packetDigest 且签署人为两名不同自然人", en: "Both signatures bind the identical current packetDigest and two distinct natural persons" },
      { zh: "当前时间处于授权开启窗口内且无任何未解除阻塞异议", en: "Release window is valid and zero open blocking objections exist" },
    ],
    hardProhibitions: [
      { zh: "严禁单方签字即触发生产执行，或由同一人兼任业务与 IT 双签", en: "Never execute production rollout with single-party signoff or same-person dual signing" },
      { zh: "严禁任何 AI 代理代签生产放行决定", en: "Never permit an AI assistant to sign or approve production release packets" },
    ],
  }),
  defineS00Step({
    brainStepCode: "08.3",
    title: { zh: "首波灰度放行执行、恢复验证与稳态裁定", en: "First-Wave Staged Rollout, Recovery Verification & Stability Ruling" },
    purpose: {
      zh: "在双签授权窗口内执行首波受控生产放行，演练暂停/回滚恢复链路并确认达到生产稳态运行标准。",
      en: "Execute first-wave production rollout within the dual-signed window, verify recovery readiness, and confirm steady-state stability.",
    },
    ownerRole: "fde",
    collaboratorRoles: ["client_it_data_owner", "frontline_backup", "qa_training_finance"],
    reviewerRole: "sponsor_business_lead",
    aiPermittedMode: "verification_assistant",
    requiredInputs: [
      { zh: "08.2 业务与 IT 双签生产放行授权单", en: "Accepted 08.2 Dual-Signed Business & IT Production Release Authorization" },
    ],
    keyActions: [
      { zh: "按首波上限放量并记录带幂等请求标识与回执编号的执行时间线", en: "Execute first-wave rollout logging idempotent action receipts and real-time health metrics" },
      { zh: "验证异常暂停或回滚恢复机制正常响应，确认连续运行指标满足稳态门槛", en: "Verify pause/recovery responsiveness and confirm production metrics hold steady within guardrails" },
    ],
    deliverableTitle: { zh: "生产灰度上线时间线与稳态运行结论书", en: "Staged Rollout Timeline & Production Stability Conclusion" },
    passGates: [
      { zh: "首波生产运行无越权与严重事故，回滚恢复检查证据完整落盘", en: "First-wave rollout completes with zero critical incidents and verified recovery receipts" },
      { zh: "业务发起人独立复核确认达到进入客户移交阶段的稳态标准", en: "Business Sponsor independently accepts steady-state production conclusion" },
    ],
    hardProhibitions: [
      { zh: "严禁在授权时间窗关闭后继续执行过期放行包", en: "Never execute a release packet after its authorized window has closed" },
      { zh: "严禁跳过稳态观察期直接撤走监控与回滚保护", en: "Never dismantle rollback protection or monitoring prior to verified steady state" },
    ],
  }),

  /* ── Phase 09: Client Handover & Operational Takeover ───────────────────── */
  defineS00Step({
    brainStepCode: "09.1",
    title: { zh: "客户运营值班手册、资产清册与权限移交装配", en: "Client Operations Runbook, Asset Register & On-Call Transfer Prep" },
    purpose: {
      zh: "将全部运行配置、画布契约、常见故障排障步骤与值班轮值责任整理成客户团队可独立使用的移交包。",
      en: "Package production configurations, runbooks, escalation playbooks, and asset inventories for independent client ownership.",
    },
    ownerRole: "fde",
    collaboratorRoles: ["partner_consultant", "client_it_data_owner", "frontline_backup", "ai_assistant"],
    reviewerRole: "frontline_backup",
    aiPermittedMode: "deliverable_draft",
    requiredInputs: [
      { zh: "08.3 生产灰度上线时间线与稳态运行结论书", en: "Accepted 08.3 Staged Rollout Timeline & Production Stability Conclusion" },
    ],
    keyActions: [
      { zh: "编写日常监控、异常接管、版本回滚、数据撤回与升级联系人的客户值班手册", en: "Compile client runbook covering daily monitoring, manual fallback, rollback, and data withdrawal SOPs" },
      { zh: "清点需移交的技能配置、知识源绑定与待回收的外部顾问临时权限清单", en: "Inventory all transferred assets, bindings, and external consultant temporary grants slated for revocation" },
    ],
    deliverableTitle: { zh: "客户运营值班手册与移交资产清册", en: "Client Operations Runbook & Handover Asset Register" },
    passGates: [
      { zh: "值班手册覆盖所有 05.2 异常场景且步骤可在无外部顾问协助下按图索骥", en: "Runbook covers every 05.2 exception class with self-contained step-by-step client instructions" },
      { zh: "客户一线后备负责人复核确认文档术语清晰、账号与入口真实有效", en: "Client Frontline Lead verifies clarity, valid endpoints, and operational completeness" },
    ],
    hardProhibitions: [
      { zh: "严禁保留只有咨询方私有脚本或黑盒个人账号才能维护的隐性依赖", en: "Never leave undocumented consultant-only scripts or personal credentials in the production path" },
      { zh: "严禁在资产清册中遗漏外部顾问持有的临时调试或突破访问权限", en: "Never omit temporary consultant debug or break-glass grants from the revocation inventory" },
    ],
  }),
  defineS00Step({
    brainStepCode: "09.2",
    title: { zh: "客户团队纯人工无顾问盲演与应急回滚演练", en: "Human-Only Unassisted Client Blind Drill & Emergency Rollback Exercise" },
    purpose: {
      zh: "在外部顾问零提示、AI 助手完全禁用的条件下，由客户值班与 IT 团队独立完成异常识别、人工接管与紧急回滚盲演。",
      en: "Prove independent client operational readiness via an unassisted blind fault-injection and rollback drill with ZERO consultant or AI assistance.",
    },
    ownerRole: "frontline_backup",
    collaboratorRoles: ["qa_training_finance"],
    reviewerRole: "client_it_data_owner",
    aiPermittedMode: "none",
    requiredInputs: [
      { zh: "09.1 客户运营值班手册与移交资产清册", en: "Accepted 09.1 Client Operations Runbook & Handover Asset Register" },
    ],
    keyActions: [
      { zh: "由质检/IT 注入未知异常与回滚触发场景，客户一线值班人仅凭移交手册独立处置", en: "Inject unannounced fault scenarios while client operators resolve and roll back solely using the 09.1 runbook" },
      { zh: "全程如实记录发现耗时、回滚恢复耗时、纯人工接管回执与手册盲区修订项", en: "Record detection latency, time-to-rollback, manual takeover receipts, and runbook gap fixes manually" },
    ],
    deliverableTitle: { zh: "纯人工无辅助盲演与应急回滚实测记录", en: "Human-Only Unassisted Blind Drill & Rollback Evidence Record" },
    passGates: [
      { zh: "客户团队在无外部顾问介入、零 AI 辅助下于规定 RTO 内独立完成回滚与恢复", en: "Client team completes rollback and manual recovery within target RTO with zero consultant or AI aid" },
      { zh: "客户 IT 负责人独立核验实测日志签名通过；任何盲演失败必须修手册后重演", en: "Client IT Owner independently verifies raw drill logs; any failed drill requires runbook update and re-drill" },
    ],
    hardProhibitions: [
      { zh: "严禁在 09.2 调用任何 AI 助手代写盲演步骤、模拟回执或提示排障答案（AT-16 硬门禁）", en: "Strictly forbid ANY AI run, prompt assistance, or simulated drill output on 09.2 (AT-16 hard gate)" },
      { zh: "严禁咨询顾问在盲演过程中代操作键盘或口头喂招伪造独立接管能力", en: "Strictly forbid consultants from intervening or coaching operators during the blind drill" },
    ],
  }),
  defineS00Step({
    brainStepCode: "09.3",
    title: { zh: "客户独立接管双签验收与顾问特权清退", en: "Human-Only Dual-Signed Client Takeover & Consultant Privilege Revocation" },
    purpose: {
      zh: "基于通过的盲演实证，由客户业务负责人与客户 IT 负责人纯人工双重签署正式接管，并同步清退咨询方生产特权、切换至客户运营区。",
      en: "Complete human-only dual client signatures (Business + IT) confirming operational ownership while revoking consultant privileges.",
    },
    ownerRole: "sponsor_business_lead",
    collaboratorRoles: ["partner_consultant", "frontline_backup", "qa_training_finance"],
    reviewerRole: "client_it_data_owner",
    aiPermittedMode: "none",
    requiredInputs: [
      { zh: "09.2 已验收通过的纯人工无辅助盲演与应急回滚实测记录", en: "Accepted 09.2 Human-Only Unassisted Blind Drill & Rollback Evidence Record" },
    ],
    keyActions: [
      { zh: "客户业务负责人与客户 IT 负责人纯人工核对移交资产摘要与盲演凭证并完成独立双签", en: "Client Business Lead and Client IT Owner manually verify handover and blind-drill digests and execute dual signatures" },
      { zh: "即时回收咨询方写权限与临时授权，将协作边界正式切换为客户运营区（client_operations）", en: "Revoke consultant write/temporary privileges and transition workspace boundary to client_operations" },
    ],
    deliverableTitle: { zh: "客户独立接管双签确认单与顾问权限清退回执", en: "Dual-Signed Client Takeover Certificate & Privilege Revocation Receipt" },
    passGates: [
      { zh: "09.2 盲演已处于 accepted 状态且客户业务与 IT 两名不同自然人完成双签", en: "Step 09.2 is accepted and two distinct client natural persons (Business + IT) complete dual signoff" },
      { zh: "外部顾问特权清退回执已生成落盘且全程零 AI 参与", en: "Consultant privilege revocation receipt is persisted with zero AI participation" },
    ],
    hardProhibitions: [
      { zh: "严禁在 09.3 启用任何 AI 模式代拟验收结论或辅助签署（AT-16 硬门禁）", en: "Strictly forbid ANY AI run or AI-generated acceptance text on 09.3 (AT-16 hard gate)" },
      { zh: "严禁在 09.2 盲演未通过或顾问临时特权未清退前宣告移交完成", en: "Never complete handover while 09.2 blind drill is incomplete or consultant privileges remain active" },
    ],
  }),

  /* ── Phase 10: Review Value & Expansion ─────────────────────────────────── */
  defineS00Step({
    brainStepCode: "10.1",
    title: { zh: "接管后客户独立运营观察与采纳度追踪", en: "Post-Handover Independent Operations Observation & Adoption Tracking" },
    purpose: {
      zh: "在客户独立接管后的真实运营周期内，连续采集实际使用频次、草稿采纳率、转人工率与新发异常。",
      en: "Observe post-handover client-run operations over a sustained window, tracking real adoption, fallback rates, and novel edge cases.",
    },
    ownerRole: "frontline_backup",
    collaboratorRoles: ["client_it_data_owner", "qa_training_finance", "ai_assistant"],
    reviewerRole: "qa_training_finance",
    aiPermittedMode: "project_qa",
    requiredInputs: [
      { zh: "09.3 客户独立接管双签确认单与生产运行观测日志", en: "Accepted 09.3 Dual-Signed Client Takeover Certificate and live client operational logs" },
    ],
    keyActions: [
      { zh: "按周汇总客户独立值班下的真实活跃班次、采纳工单分母与异常升级分布", en: "Aggregate weekly post-handover active usage denominators, draft adoption, and exception distributions" },
      { zh: "区分真实高频采纳与形式化打卡，如实记录停用或绕开使用的岗位原因", en: "Distinguish genuine workflow adoption from superficial usage and document reasons for any operator bypass" },
    ],
    deliverableTitle: { zh: "接管后独立运营观察与采纳度台账", en: "Post-Handover Operations Observation & Adoption Log" },
    passGates: [
      { zh: "观察窗口覆盖完整客户独立运行周期且未发生依赖外部顾问救火的回退", en: "Observation window spans sustained independent client operation without emergency consultant bailouts" },
      { zh: "质检治理角色独立复核采纳分母与异常统计真实无水分", en: "QA governance independently verifies adoption denominators and incident logs" },
    ],
    hardProhibitions: [
      { zh: "严禁把试运行期由顾问驻场盯办的数据冒充接管后独立运营数据", en: "Never conflate consultant-chaperoned pilot numbers with post-handover independent adoption metrics" },
      { zh: "严禁过滤或剔除一线员工放弃使用 AI 草稿的负向反馈记录", en: "Never filter out negative operator feedback or abandoned draft sessions" },
    ],
  }),
  defineS00Step({
    brainStepCode: "10.2",
    title: { zh: "实际经营价值对账与服务蓝图经验回流", en: "Realized Business Value Reconciliation & Blueprint Learnings Backflow" },
    purpose: {
      zh: "将接管后稳态经营数据与 02.3 初始基线、07.3 试点预测逐项对账，提炼边界漂移教训并修订服务蓝图。",
      en: "Reconcile post-handover realized business metrics against 02.3 baselines and 07.3 pilot projections, feeding learnings back into the blueprint.",
    },
    ownerRole: "qa_training_finance",
    collaboratorRoles: ["sponsor_business_lead", "frontline_backup", "partner_consultant", "ai_assistant"],
    reviewerRole: "partner_consultant",
    aiPermittedMode: "research_assistant",
    requiredInputs: [
      { zh: "10.1 接管后独立运营观察台账、02.3 初始基线表与 07.3 试点结论", en: "Accepted 10.1 Observation Log, 02.3 Baseline Ledger, and 07.3 Pilot Conclusion" },
    ],
    keyActions: [
      { zh: "按同一财务与质检口径核算净节省工时、质量差错变化、推理成本与净经营收益", en: "Reconcile net cycle-time savings, quality delta, inference cost, and net business value using locked 02.3 formulas" },
      { zh: "将新发现的业务边界变化与异常模式回流修订至服务蓝图与脱敏方法模板", en: "Update service blueprint guardrails and sanitized blank method templates with post-handover learnings" },
    ],
    deliverableTitle: { zh: "经营价值实测对账单与服务蓝图修订页", en: "Realized Value Reconciliation & Service Blueprint Revision" },
    passGates: [
      { zh: "所有收益与成本核算均附可追溯账单/日志证据，未达预期项如实剖析原因", en: "All benefit and cost figures cite verifiable logs/ledgers with candid variance analysis for any shortfall" },
      { zh: "脱敏经验沉淀若导出为模板，必须通过零客户数据泄露清洗核验（AT-20）", en: "Any exported reusable method template passes zero-leakage sanitization (AT-20)" },
    ],
    hardProhibitions: [
      { zh: "严禁只算毛效率提升而漏计人工复核耗时、异常返工与模型运行成本", en: "Never report gross speedups while omitting human review effort, rework, and inference costs" },
      { zh: "严禁把客户私有证据、成员名单或业务敏感数字带入跨项目公共模板", en: "Never leak client evidence, member rosters, or proprietary figures into blank method templates" },
    ],
  }),
  defineS00Step({
    brainStepCode: "10.3",
    title: { zh: "持续运营、扩围或收敛结项正式决定签署", en: "Sustained Operations, Scope Expansion or Closure Decision Signoff" },
    purpose: {
      zh: "基于接管后经对账的真实经营价值，由客户发起人拍板维持稳态运营、开启下一轮受控扩围或有序收敛结项。",
      en: "Enable the Client Sponsor to make an evidence-backed executive ruling on sustained operations, bounded scope expansion, or clean closure.",
    },
    ownerRole: "sponsor_business_lead",
    collaboratorRoles: ["qa_training_finance", "client_it_data_owner", "partner_consultant", "ai_assistant"],
    reviewerRole: "partner_consultant",
    aiPermittedMode: "deliverable_draft",
    requiredInputs: [
      { zh: "10.2 经营价值实测对账单与服务蓝图修订页", en: "Accepted 10.2 Realized Value Reconciliation & Service Blueprint Revision" },
    ],
    keyActions: [
      { zh: "对照最初 01.1 委托目标与 04.3 价值假设逐项给出结项验评结论", en: "Evaluate final realized outcomes against original 01.1 mandate goals and 04.3 value hypotheses" },
      { zh: "明确签署保持当前范围运行、启动新阶段委托（需另走新一轮 01 授权）或下线归档决定", en: "Record formal ruling to sustain current scope, initiate a new bounded cycle, or archive cleanly" },
    ],
    deliverableTitle: { zh: "接管后价值复盘总结与扩围续约决定单", en: "Post-Handover Value Review & Next-Cycle Decision Record" },
    passGates: [
      { zh: "决定单完整引用 09.3 接管凭证与 10.2 价值对账单固定版本", en: "Decision record pins exact revisions of 09.3 Takeover Certificate and 10.2 Value Reconciliation" },
      { zh: "客户发起人主责签署并经合伙人顾问独立复核归档，全周期审计链闭合", en: "Signed by Client Sponsor and independently reviewed by Partner Consultant, closing the 30-step audit chain" },
    ],
    hardProhibitions: [
      { zh: "严禁借结项扩围建议直接跳过新一轮数据授权与试点门禁自动扩权", en: "Never treat an expansion recommendation as automatic scope widening without a new Phase 01/06 authorization" },
      { zh: "严禁通过删除项目或清空历史审计记录的方式办理结项（只归档不删除）", en: "Never delete projects or purge historical provenance on closure; archive read-only only" },
    ],
  }),
];

export const S00_STEP_CONTRACT_BY_CODE: Readonly<Record<BrainStepCode, IndustryStepContract>> =
  Object.fromEntries(S00_STEP_CONTRACTS.map((contract) => [contract.brainStepCode, contract])) as Record<
    BrainStepCode,
    IndustryStepContract
  >;

export const S00_METHOD_PACK: IndustryMethodPack = IndustryMethodPack.parse({
  industryPackCode: "S00",
  version: "1.0.0",
  title: {
    zh: "通用 AI 咨询与转型交付标准方法库 (S00)",
    en: "Universal AI Consulting & Transformation Method Library (S00)",
  },
  summary: {
    zh: "覆盖从明确委托、现状诊断、人机蓝图、沙箱与受控试点、双签上线到纯人工盲演移交与价值复盘的 10 阶段 30 步标准契约。",
    en: "30 universal bilingual step contracts spanning 10 phases from mandate framing through controlled pilot, dual-signed release, blind-drill handover, and value review.",
  },
  steps: [...S00_STEP_CONTRACTS],
});

export function getS00StepContract(brainStepCode: BrainStepCode): IndustryStepContract {
  return S00_STEP_CONTRACT_BY_CODE[brainStepCode];
}

export function listS00StepContractsForPreset(
  presetKey: MethodPlanPresetKey,
): IndustryStepContract[] {
  return METHOD_PLAN_PRESETS[presetKey].brainStepCodes.map((code) => S00_STEP_CONTRACT_BY_CODE[code]);
}

export function canExecuteAiModeOnStepContract(
  contract: IndustryStepContract,
  requestedMode: AiRunMode,
): boolean {
  if (!isAiAllowedForBrainStep(contract.brainStepCode)) return false;
  if (contract.aiPermittedMode === "none") return false;
  return contract.aiPermittedMode === requestedMode;
}

export interface IndustryMethodPackIntegrityReport {
  readonly valid: boolean;
  readonly stepCount: number;
  readonly humanOnlyZeroAiVerified: boolean;
  readonly violations: string[];
}

export function verifyIndustryMethodPackIntegrity(
  pack: IndustryMethodPack = S00_METHOD_PACK,
): IndustryMethodPackIntegrityReport {
  const violations: string[] = [];
  if (pack.steps.length !== BRAIN_STEP_CODES.length) {
    violations.push(`Expected ${BRAIN_STEP_CODES.length} steps, got ${pack.steps.length}.`);
  }

  pack.steps.forEach((step, idx) => {
    const expectedCode = BRAIN_STEP_CODES[idx];
    if (step.brainStepCode !== expectedCode) {
      violations.push(`Step index ${idx} expected code ${expectedCode}, got ${step.brainStepCode}.`);
    }
    if (step.contractId !== `${pack.industryPackCode}-${step.brainStepCode}`) {
      violations.push(`Invalid contractId ${step.contractId} for step ${step.brainStepCode}.`);
    }
    if (!canRoleOwnOrReview(step.ownerRole)) {
      violations.push(`Step ${step.brainStepCode} assigns forbidden ownerRole ${step.ownerRole}.`);
    }
    if (!canRoleOwnOrReview(step.reviewerRole)) {
      violations.push(`Step ${step.brainStepCode} assigns forbidden reviewerRole ${step.reviewerRole}.`);
    }
    if (step.ownerRole === step.reviewerRole) {
      violations.push(`Step ${step.brainStepCode} has identical default ownerRole and reviewerRole (${step.ownerRole}).`);
    }
    const expectedUpstream = getDirectUpstreamStepCodes(step.brainStepCode);
    if (JSON.stringify(step.requiredUpstreamStepCodes) !== JSON.stringify(expectedUpstream)) {
      violations.push(
        `Step ${step.brainStepCode} requiredUpstreamStepCodes ${JSON.stringify(step.requiredUpstreamStepCodes)} !== ${JSON.stringify(expectedUpstream)}.`,
      );
    }
    const expectedDownstream = getDirectDownstreamStepCodes(step.brainStepCode);
    if (JSON.stringify(step.downstreamConsumers) !== JSON.stringify(expectedDownstream)) {
      violations.push(
        `Step ${step.brainStepCode} downstreamConsumers ${JSON.stringify(step.downstreamConsumers)} !== ${JSON.stringify(expectedDownstream)}.`,
      );
    }
    const isHumanOnly = (HUMAN_ONLY_BRAIN_STEP_CODES as readonly string[]).includes(step.brainStepCode);
    if (isHumanOnly) {
      if (step.aiPermittedMode !== "none") {
        violations.push(`Human-only step ${step.brainStepCode} must set aiPermittedMode="none", got "${step.aiPermittedMode}".`);
      }
      if (step.collaboratorRoles.includes("ai_assistant")) {
        violations.push(`Human-only step ${step.brainStepCode} must not include ai_assistant in collaboratorRoles.`);
      }
    }
  });

  const humanOnlyZeroAiVerified = HUMAN_ONLY_BRAIN_STEP_CODES.every((code) => {
    const found = pack.steps.find((s) => s.brainStepCode === code);
    return Boolean(found && found.aiPermittedMode === "none" && !found.collaboratorRoles.includes("ai_assistant"));
  });

  return {
    valid: violations.length === 0 && humanOnlyZeroAiVerified,
    stepCount: pack.steps.length,
    humanOnlyZeroAiVerified,
    violations,
  };
}
