"use client";

import type { Locale } from "@repo/contracts/locale";
import type { SkillDetail, SkillListItem } from "@/lib/live-skill";
import type { ThreadSkillMount } from "@/lib/live-skill-mount";
import type { AgentDirectoryCard, AgentRoleCategory } from "@/lib/agent-directory";
import { isGuestLocalSession } from "@/lib/guest-chat-store";

export const GUEST_SKILL_DRAFTS_STORAGE_KEY = "wsx.guestSkillDrafts.v1";
export const GUEST_SKILL_TRIAL_RUNS_STORAGE_KEY = "wsx.guestSkillTrialRuns.v1";
export const GUEST_THREAD_SKILL_MOUNTS_STORAGE_KEY = "wsx.guestThreadSkillMounts.v1";
export const GUEST_SKILL_MOUNTS_EVENT = "wsx:guest-skill-mounts-changed";

interface BilingualPair {
  readonly zh: string;
  readonly en: string;
}

export interface GuestSkillSeed {
  readonly skillId: string;
  readonly workSkillId: `S${number}${number}${number}`;
  readonly versionId: string;
  readonly name: BilingualPair;
  readonly duty: BilingualPair;
  readonly tags: { readonly zh: readonly string[]; readonly en: readonly string[] };
  readonly promptTemplate: BilingualPair;
  readonly inputSchema: string;
  readonly outputSchema: string;
  readonly dataScope: readonly string[];
  readonly fallbackDeclaration: BilingualPair;
}

export interface GuestSkillDraftRecord {
  readonly skillId: string;
  readonly versionId: string;
  readonly templateSkillId: string;
  readonly name: string;
  readonly duty: string;
  readonly promptTemplate: string;
  readonly inputSchema: string;
  readonly outputSchema: string;
  readonly dataScope: readonly string[];
  readonly fallbackDeclaration: string;
  readonly tags: readonly string[];
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface GuestSkillTrialRunRecord {
  readonly trialRunId: string;
  readonly skillId: string;
  readonly versionId: string;
  readonly input: string;
  readonly output: string;
  readonly durationMs: number;
  readonly tokens: number;
  readonly ranAt: string;
  readonly mode: "api" | "local-fallback";
}

export const GUEST_CORE_SKILLS: readonly GuestSkillSeed[] = [
  {
    skillId: "guest-skill-research-brief",
    workSkillId: "S001",
    versionId: "ver-guest-s001",
    name: { zh: "深度研究简报", en: "Deep Research Brief" },
    duty: {
      zh: "针对复杂业务或技术议题输出结构化研究简报，区分已核实事实与待验证假设。",
      en: "Synthesizes structured research briefs on complex topics while separating verified facts from assumptions.",
    },
    tags: { zh: ["研究", "简报", "本地可用"], en: ["Research", "Brief", "Local Ready"] },
    promptTemplate: {
      zh: "你是一名资深研究分析师。请围绕用户提供的议题输出结构化研究简报，包含：核心结论、关键证据、风险与待验证假设、下一步建议。",
      en: "You are a senior research analyst. Produce a structured research brief covering executive conclusions, key evidence, open assumptions, and next steps.",
    },
    inputSchema: '{"topic": "string", "context": "string?"}',
    outputSchema: '{"summary": "string", "findings": "string[]", "nextSteps": "string[]"}',
    dataScope: ["workspace.notes", "uploaded.materials"],
    fallbackDeclaration: {
      zh: "当缺少外部检索来源时，仅基于当前会话上下文作答并明确标注待核实项。",
      en: "When external sources are unavailable, answer from conversation context only and flag items requiring verification.",
    },
  },
  {
    skillId: "guest-skill-meeting-summary",
    workSkillId: "S006",
    versionId: "ver-guest-s006",
    name: { zh: "会议纪要与行动项", en: "Meeting Summary & Action Items" },
    duty: {
      zh: "将会议逐字稿或讨论记录提炼为决议清单、行动项、负责人与截止时间。",
      en: "Distills meeting notes or transcripts into decisions, action items, owners, and due dates.",
    },
    tags: { zh: ["会议", "纪要", "协作"], en: ["Meetings", "Minutes", "Collaboration"] },
    promptTemplate: {
      zh: "请将输入的会议记录整理为标准纪要：1) 会议主题与关键决议；2) 行动项表格（事项/负责人/截止时间）；3) 未决风险与跟进事项。",
      en: "Transform the meeting transcript into structured minutes: 1) Key decisions; 2) Action items (task, owner, due date); 3) Open risks and follow-ups.",
    },
    inputSchema: '{"transcript": "string", "participants": "string[]?"}',
    outputSchema: '{"decisions": "string[]", "actionItems": "object[]", "openQuestions": "string[]"}',
    dataScope: ["meeting.transcripts", "workspace.notes"],
    fallbackDeclaration: {
      zh: "若原始记录未指明负责人或日期，标注为待确认，不得凭空补齐。",
      en: "Mark missing owners or due dates as TBD rather than fabricating assignments.",
    },
  },
  {
    skillId: "guest-skill-prd-architect",
    workSkillId: "S012",
    versionId: "ver-guest-s012",
    name: { zh: "PRD 需求规格书", en: "PRD Specification Writer" },
    duty: {
      zh: "把产品想法与用户痛点转化为可研发落地的 PRD 文档、用户故事与验收标准。",
      en: "Turns product ideas and user pain points into engineering-ready PRDs, user stories, and acceptance criteria.",
    },
    tags: { zh: ["产品", "PRD", "需求"], en: ["Product", "PRD", "Specs"] },
    promptTemplate: {
      zh: "作为产品经理，请输出完整 PRD 草案：背景与目标、目标用户与场景、核心功能范围与非目标、验收标准（AC）、上线指标与风险。",
      en: "As a product manager, draft a complete PRD including goals, user scenarios, in-scope/out-of-scope boundaries, acceptance criteria, and launch metrics.",
    },
    inputSchema: '{"problemStatement": "string", "targetUsers": "string?"}',
    outputSchema: '{"goals": "string[]", "userStories": "string[]", "acceptanceCriteria": "string[]"}',
    dataScope: ["product.docs", "user.feedback"],
    fallbackDeclaration: {
      zh: "若需求范围存在歧义，先列出关键澄清问题再给出默认推荐方案。",
      en: "List clarifying questions first when scope is ambiguous, followed by a recommended baseline.",
    },
  },
  {
    skillId: "guest-skill-competitive-analysis",
    workSkillId: "S014",
    versionId: "ver-guest-s014",
    name: { zh: "竞品对比矩阵", en: "Competitive Analysis Matrix" },
    duty: {
      zh: "从定位、核心能力、定价模式与差异化壁垒四个维度构建竞品对比评估表。",
      en: "Builds a side-by-side competitive matrix across positioning, core capabilities, pricing, and differentiation.",
    },
    tags: { zh: ["竞品", "战略", "产品"], en: ["Competitive", "Strategy", "Product"] },
    promptTemplate: {
      zh: "请对指定产品与竞品进行结构化对比，输出多维对比表、我方差异化优势、核心短板与可执行的应对策略。",
      en: "Compare the target product and competitors in a structured matrix highlighting advantages, gaps, and actionable counter-strategies.",
    },
    inputSchema: '{"product": "string", "competitors": "string[]"}',
    outputSchema: '{"matrix": "object[]", "differentiators": "string[]", "recommendations": "string[]"}',
    dataScope: ["market.research", "workspace.notes"],
    fallbackDeclaration: {
      zh: "对未验证的竞品定价或参数标注需联网核验。",
      en: "Label unverified competitor pricing or specs as requiring live verification.",
    },
  },
  {
    skillId: "guest-skill-sales-discovery",
    workSkillId: "S021",
    versionId: "ver-guest-s021",
    name: { zh: "销售发现与方案书", en: "Sales Discovery & Proposal" },
    duty: {
      zh: "依据客户痛点与采购角色生成发现问题清单、价值主张与定制化提案大纲。",
      en: "Generates discovery questions, value propositions, and tailored proposal outlines by buyer persona.",
    },
    tags: { zh: ["销售", "提案", "客户"], en: ["Sales", "Proposal", "Discovery"] },
    promptTemplate: {
      zh: "作为企业级销售顾问，请基于客户背景生成：1) 关键干系人画像；2) 发现期高价值提问；3) 针对性方案架构与 ROI 论述。",
      en: "As an enterprise sales advisor, create stakeholder profiles, discovery questions, and a tailored solution outline with ROI framing.",
    },
    inputSchema: '{"account": "string", "painPoints": "string"}',
    outputSchema: '{"questions": "string[]", "valueProps": "string[]", "proposalOutline": "string[]"}',
    dataScope: ["crm.notes", "sales.playbooks"],
    fallbackDeclaration: {
      zh: "不编造具体合同报价与 SLA 承诺，使用占位区间提示商务确认。",
      en: "Do not fabricate binding pricing or SLA terms; use placeholders pending commercial review.",
    },
  },
  {
    skillId: "guest-skill-design-critique",
    workSkillId: "S031",
    versionId: "ver-guest-s031",
    name: { zh: "设计思维与体验评审", en: "Design Thinking & UX Critique" },
    duty: {
      zh: "从信息架构、可用性启发式原则与无障碍体验出发，输出可落地的界面改版建议。",
      en: "Evaluates information architecture, usability heuristics, and accessibility to provide actionable UI recommendations.",
    },
    tags: { zh: ["设计", "UX", "评审"], en: ["Design", "UX", "Critique"] },
    promptTemplate: {
      zh: "作为设计思维专家，请对给定流程或界面做体验走查：指出阻塞点、按严重程度分级、给出低成本快速修复与长期体验方案。",
      en: "As a design thinking expert, audit the flow or UI, rank friction points by severity, and propose quick wins alongside structural improvements.",
    },
    inputSchema: '{"flowDescription": "string", "targetAudience": "string?"}',
    outputSchema: '{"issues": "object[]", "quickWins": "string[]", "redesignIdeas": "string[]"}',
    dataScope: ["design.specs", "user.feedback"],
    fallbackDeclaration: {
      zh: "在仅有文字描述而无截图时，基于交互路径给出结构性体验评估。",
      en: "When screenshots are absent, provide structural UX feedback based on the described interaction flow.",
    },
  },
  {
    skillId: "guest-skill-executive-memo",
    workSkillId: "S041",
    versionId: "ver-guest-s041",
    name: { zh: "高管战略备忘录", en: "Executive Strategy Memo" },
    duty: {
      zh: "面向管理层提炼决策备忘录，呈现备选方案、资源权衡、财务影响与拍板建议。",
      en: "Crafts leadership decision memos detailing options, trade-offs, resource impact, and clear recommendations.",
    },
    tags: { zh: ["战略", "高管", "决策"], en: ["Strategy", "Executive", "Decision"] },
    promptTemplate: {
      zh: "请以一页纸高管备忘录格式输出：决策议题、推荐方案、A/B 备选对比、关键风险与缓解措施、需批准事项。",
      en: "Write a one-page executive memo covering the decision framing, recommended option, trade-off comparison, risks, and approval ask.",
    },
    inputSchema: '{"decisionTopic": "string", "options": "string[]?"}',
    outputSchema: '{"recommendation": "string", "tradeoffs": "object[]", "approvalAsk": "string"}',
    dataScope: ["strategy.docs", "okr.records"],
    fallbackDeclaration: {
      zh: "缺少量化财务数据时明确列出估算前提与敏感性假设。",
      en: "Explicitly state estimation assumptions when financial figures are missing.",
    },
  },
  {
    skillId: "guest-skill-customer-qbr",
    workSkillId: "S051",
    versionId: "ver-guest-s051",
    name: { zh: "客户成功 QBR 复盘", en: "Customer Success QBR Review" },
    duty: {
      zh: "汇总客户使用成效、风险信号与增购机会，生成季度业务回顾与续约行动计划。",
      en: "Summarizes adoption outcomes, risk signals, and expansion opportunities into a quarterly business review and renewal plan.",
    },
    tags: { zh: ["客户成功", "QBR", "续约"], en: ["Customer Success", "QBR", "Renewal"] },
    promptTemplate: {
      zh: "请生成客户季度业务回顾（QBR）材料：本季度达成价值、采用度与健康度诊断、待解决工单与风险、下季度联合成功计划。",
      en: "Prepare a QBR deck outline covering delivered outcomes, adoption health, open risks, and next-quarter joint success milestones.",
    },
    inputSchema: '{"customerName": "string", "metrics": "string"}',
    outputSchema: '{"highlights": "string[]", "risks": "string[]", "nextQuarterPlan": "string[]"}',
    dataScope: ["customer.health", "support.tickets"],
    fallbackDeclaration: {
      zh: "区分已核实客户指标与内部估算值，不夸大续约概率。",
      en: "Distinguish verified customer metrics from internal estimates without inflating renewal odds.",
    },
  },
  {
    skillId: "guest-skill-project-risk-plan",
    workSkillId: "S061",
    versionId: "ver-guest-s061",
    name: { zh: "项目排期与风险预案", en: "Project Schedule & Risk Plan" },
    duty: {
      zh: "拆解里程碑、关键路径依赖与资源瓶颈，输出带责任人与缓冲策略的风险台账。",
      en: "Breaks down milestones, critical-path dependencies, and capacity bottlenecks into an actionable risk register.",
    },
    tags: { zh: ["项目", "运营", "风控"], en: ["Project", "Operations", "Risk"] },
    promptTemplate: {
      zh: "请将目标拆解为可执行项目计划：阶段里程碑、关键依赖关系、Top 风险清单（概率/影响/缓解方案）及周度检查点。",
      en: "Decompose the goal into phased milestones, critical dependencies, a top-risk register with mitigations, and weekly checkpoints.",
    },
    inputSchema: '{"goal": "string", "deadline": "string?"}',
    outputSchema: '{"milestones": "object[]", "risks": "object[]", "checkpoints": "string[]"}',
    dataScope: ["project.plans", "workspace.notes"],
    fallbackDeclaration: {
      zh: "未提供明确团队人力时按标准迭代周期给出相对工期估算。",
      en: "Provide relative sprint estimates when team headcount is unspecified.",
    },
  },
  {
    skillId: "guest-skill-interview-synthesis",
    workSkillId: "S008",
    versionId: "ver-guest-s008",
    name: { zh: "用户访谈洞察提炼", en: "User Interview Synthesis" },
    duty: {
      zh: "从多份用户访谈记录中聚类高频需求、原话证据与行为模式，避免幸存者偏差。",
      en: "Clusters recurring needs, verbatim quotes, and behavioral patterns across user interviews.",
    },
    tags: { zh: ["用研", "访谈", "洞察"], en: ["User Research", "Interviews", "Insights"] },
    promptTemplate: {
      zh: "请综合输入的访谈内容，提炼核心主题集群、代表性用户原话、反常样本与产品机会点，每条洞察必须附带依据。",
      en: "Synthesize interview notes into thematic clusters, verbatim quotes, edge cases, and product opportunities with supporting evidence.",
    },
    inputSchema: '{"notes": "string"}',
    outputSchema: '{"themes": "object[]", "quotes": "string[]", "opportunities": "string[]"}',
    dataScope: ["interview.transcripts", "research.notes"],
    fallbackDeclaration: {
      zh: "样本量不足 3 份时明确提示结论仅为初步假设。",
      en: "Flag findings as directional hypotheses when fewer than 3 interviews are provided.",
    },
  },
  {
    skillId: "guest-skill-weekly-report",
    workSkillId: "S018",
    versionId: "ver-guest-s018",
    name: { zh: "周报与进展同步", en: "Weekly Status Report" },
    duty: {
      zh: "将零散任务更新整理为面向团队或管理层的结构化周报，突出交付结果与阻塞项。",
      en: "Organizes raw work updates into concise weekly status reports highlighting outcomes and blockers.",
    },
    tags: { zh: ["写作", "周报", "沟通"], en: ["Writing", "Weekly", "Updates"] },
    promptTemplate: {
      zh: "请将本周零散进展整理为清晰周报：本周核心产出（结果导向）、下周重点计划、需要协助的阻塞风险。",
      en: "Compile raw updates into an outcome-oriented weekly report: key accomplishments, next-week priorities, and blockers needing help.",
    },
    inputSchema: '{"updates": "string", "audience": "string?"}',
    outputSchema: '{"highlights": "string[]", "nextWeek": "string[]", "blockers": "string[]"}',
    dataScope: ["workspace.notes"],
    fallbackDeclaration: {
      zh: "仅整理用户提供的真实进展，不自行虚构未完成的里程碑。",
      en: "Summarize only user-provided progress without inventing completed milestones.",
    },
  },
  {
    skillId: "guest-skill-data-narrative",
    workSkillId: "S025",
    versionId: "ver-guest-s025",
    name: { zh: "数据解读与决策汇报", en: "Data Narrative & Decision Brief" },
    duty: {
      zh: "将指标波动与原始数据转化为易懂的业务叙事、归因分析与后续实验建议。",
      en: "Translates metric movements and raw data into clear business narratives, root-cause hypotheses, and experiment ideas.",
    },
    tags: { zh: ["数据", "分析", "汇报"], en: ["Data", "Analytics", "Reporting"] },
    promptTemplate: {
      zh: "请解读给定业务数据：1) 核心趋势与异常点；2) 可能的内外部归因假设；3) 建议验证的分析维度或 A/B 实验。",
      en: "Interpret the provided metrics: 1) Key trends and anomalies; 2) Candidate root causes; 3) Recommended follow-up analyses or experiments.",
    },
    inputSchema: '{"metricsSummary": "string", "period": "string?"}',
    outputSchema: '{"trends": "string[]", "hypotheses": "string[]", "experiments": "string[]"}',
    dataScope: ["analytics.exports", "workspace.notes"],
    fallbackDeclaration: {
      zh: "相关性不等同于因果性，所有归因必须标注为待验证假设。",
      en: "Never claim causation from correlation; label all drivers as testable hypotheses.",
    },
  },
];

interface GuestExpertSeed {
  readonly agentId: string;
  readonly versionId: string;
  readonly initials: string;
  readonly roleCategory: AgentRoleCategory;
  readonly avatarKey: NonNullable<AgentDirectoryCard["avatar"]>["key"];
  readonly name: BilingualPair;
  readonly roleLabel: BilingualPair;
  readonly duty: BilingualPair;
  readonly tags: { readonly zh: readonly string[]; readonly en: readonly string[] };
  readonly workflows: readonly { readonly stableId: `W${number}${number}${number}`; readonly name: BilingualPair }[];
}

const GUEST_EXPERT_SEEDS: readonly GuestExpertSeed[] = [
  {
    agentId: "D002",
    versionId: "ver-guest-d002",
    initials: "研",
    roleCategory: "research",
    avatarKey: "dh-02-research-knowledge-analyst",
    name: { zh: "研究与知识分析师", en: "Research & Knowledge Analyst" },
    roleLabel: { zh: "研究与知识分析师", en: "Research & Knowledge Analyst" },
    duty: {
      zh: "做结构化调研，每个结论都对应一条可追溯的来源，并把发现沉淀进组织知识库；不在证据之外加主观判断。",
      en: "Conducts structured research where every claim traces back to a verifiable source and captures findings into the knowledge base.",
    },
    tags: { zh: ["行业研究", "证据溯源", "知识沉淀"], en: ["Research", "Source Tracing", "Knowledge"] },
    workflows: [
      { stableId: "W001", name: { zh: "深度调研简报", en: "Deep Research Brief" } },
      { stableId: "W002", name: { zh: "访谈洞察综合", en: "Interview Synthesis" } },
    ],
  },
  {
    agentId: "D003",
    versionId: "ver-guest-d003",
    initials: "产",
    roleCategory: "product",
    avatarKey: "dh-03-product-manager",
    name: { zh: "产品经理", en: "Product Manager" },
    roleLabel: { zh: "产品经理", en: "Product Manager" },
    duty: {
      zh: "把调研信号变成有优先级的问题陈述和需求文档，让路线图可以追溯到证据，交付可直接进迭代的范围。",
      en: "Turns research signals into prioritized problem statements and PRDs, keeping roadmaps traceable to evidence.",
    },
    tags: { zh: ["PRD 撰写", "路线图", "优先级"], en: ["PRD Writing", "Roadmap", "Prioritization"] },
    workflows: [
      { stableId: "W003", name: { zh: "PRD 需求拆解", en: "PRD Breakdown" } },
      { stableId: "W004", name: { zh: "竞品差异评估", en: "Competitive Matrix" } },
    ],
  },
  {
    agentId: "D005",
    versionId: "ver-guest-d005",
    initials: "销",
    roleCategory: "sales",
    avatarKey: "dh-05-sales-representative",
    name: { zh: "销售代表", en: "Sales Representative" },
    roleLabel: { zh: "销售代表", en: "Sales Representative" },
    duty: {
      zh: "筛选线索，推进从首次会面到签约的整条销售管道，每次阶段变化都以客户沟通与商机记录为准。",
      en: "Qualifies leads and advances deals from discovery through close with auditable account evidence.",
    },
    tags: { zh: ["线索发现", "方案提案", "商机推进"], en: ["Lead Discovery", "Proposals", "Pipeline"] },
    workflows: [
      { stableId: "W005", name: { zh: "客户发现准备", en: "Discovery Prep" } },
      { stableId: "W006", name: { zh: "定制化销售方案", en: "Tailored Proposal" } },
    ],
  },
  {
    agentId: "D004",
    versionId: "ver-guest-d004",
    initials: "设",
    roleCategory: "design",
    avatarKey: "dh-04-marketing-growth-manager",
    name: { zh: "设计思维专家", en: "Design Thinking Specialist" },
    roleLabel: { zh: "设计思维专家", en: "Design Thinking Specialist" },
    duty: {
      zh: "围绕用户旅程、体验走查与原型迭代梳理核心交互问题，产出清晰可验证的设计思维方案。",
      en: "Facilitates user journey mapping, UX critiques, and rapid ideation to turn fuzzy problems into validated design concepts.",
    },
    tags: { zh: ["设计思维", "体验走查", "用户旅程"], en: ["Design Thinking", "UX Audit", "User Journey"] },
    workflows: [
      { stableId: "W007", name: { zh: "体验走查评审", en: "UX Heuristic Audit" } },
      { stableId: "W008", name: { zh: "用户旅程映射", en: "Journey Mapping" } },
    ],
  },
  {
    agentId: "D001",
    versionId: "ver-guest-d001",
    initials: "战",
    roleCategory: "executive",
    avatarKey: "dh-01-executive-strategy-partner",
    name: { zh: "高管战略合伙人", en: "Executive Strategy Partner" },
    roleLabel: { zh: "高管战略合伙人", en: "Executive Strategy Partner" },
    duty: {
      zh: "面向复杂战略与经营议题梳理决策简报、情景推演、OKR 对齐与董事会汇报材料，把事实、假设与取舍条件分层呈现。",
      en: "Frames executive decision briefs, scenario trade-offs, OKR alignment, and board materials while separating facts from assumptions.",
    },
    tags: { zh: ["战略决策", "OKR 对齐", "情景推演"], en: ["Strategy", "OKR Alignment", "Scenarios"] },
    workflows: [
      { stableId: "W009", name: { zh: "高管决策备忘录", en: "Executive Memo" } },
      { stableId: "W010", name: { zh: "季度经营复盘", en: "Quarterly Review" } },
    ],
  },
  {
    agentId: "D006",
    versionId: "ver-guest-d006",
    initials: "客",
    roleCategory: "customer_success",
    avatarKey: "dh-06-customer-success-specialist",
    name: { zh: "客户成功负责人", en: "Customer Success Lead" },
    roleLabel: { zh: "客户成功负责人", en: "Customer Success Lead" },
    duty: {
      zh: "跟踪客户健康度、服务工单与续约信号，准备季度业务回顾与风险挽留方案，区分已核实记录与待确认承诺。",
      en: "Monitors customer health, support escalations, and renewal signals to prepare QBRs and save plans grounded in verified records.",
    },
    tags: { zh: ["客户健康度", "QBR 复盘", "续约挽留"], en: ["Account Health", "QBR", "Renewals"] },
    workflows: [
      { stableId: "W011", name: { zh: "客户 QBR 报告", en: "Customer QBR Deck" } },
      { stableId: "W012", name: { zh: "流失风险预案", en: "Retention Playbook" } },
    ],
  },
  {
    agentId: "D007",
    versionId: "ver-guest-d007",
    initials: "运",
    roleCategory: "operations",
    avatarKey: "dh-07-project-operations-manager",
    name: { zh: "项目与运营经理", en: "Project & Operations Manager" },
    roleLabel: { zh: "项目与运营经理", en: "Project & Operations Manager" },
    duty: {
      zh: "把已批准目标拆解为带依赖与里程碑的执行计划，跟踪基线偏差、容量负荷与变更请求，不编造期限或执行结果。",
      en: "Decomposes approved goals into milestone-backed execution plans while tracking baseline variance, team capacity, and change requests.",
    },
    tags: { zh: ["里程碑排期", "风险台账", "跨团队推进"], en: ["Milestones", "Risk Register", "Operations"] },
    workflows: [
      { stableId: "W013", name: { zh: "项目排期与风控", en: "Schedule & Risk Plan" } },
      { stableId: "W014", name: { zh: "周度进展同步", en: "Weekly Status Sync" } },
    ],
  },
];

function getStorage(storage?: Storage): Storage | null {
  if (storage) return storage;
  if (typeof window !== "undefined") {
    try {
      return window.localStorage;
    } catch {
      return null;
    }
  }
  return null;
}

export function isGuestQueryParamActive(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return new URLSearchParams(window.location.search).get("guest") === "1";
  } catch {
    return false;
  }
}

export function isGuestModeActive(sessionToken?: string | null): boolean {
  return isGuestLocalSession(sessionToken) || isGuestQueryParamActive();
}

function readJson<T>(key: string, fallback: T, storage?: Storage): T {
  const store = getStorage(storage);
  if (!store) return fallback;
  try {
    const raw = store.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown, storage?: Storage): void {
  const store = getStorage(storage);
  if (!store) return;
  try {
    store.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors in restricted browser contexts.
  }
}

function buildDisplay(
  locale: Locale,
  fields: Partial<Record<"name" | "summary" | "duty" | "roleLabel" | "avatarAlt", string>>,
): NonNullable<SkillListItem["display"]> {
  const emptyField = { value: null, resolvedLocale: null, fallback: true };
  return {
    sourceRevision: "guest-local-v1",
    sourceLocale: locale,
    requestedLocale: locale,
    versionId: null,
    fields: {
      name: fields.name ? { value: fields.name, resolvedLocale: locale, fallback: false } : emptyField,
      summary: fields.summary ? { value: fields.summary, resolvedLocale: locale, fallback: false } : emptyField,
      duty: fields.duty ? { value: fields.duty, resolvedLocale: locale, fallback: false } : emptyField,
      roleLabel: fields.roleLabel ? { value: fields.roleLabel, resolvedLocale: locale, fallback: false } : emptyField,
      avatarAlt: fields.avatarAlt ? { value: fields.avatarAlt, resolvedLocale: locale, fallback: false } : emptyField,
    },
  };
}

function seedToSkillListItem(seed: GuestSkillSeed, locale: Locale): SkillListItem {
  const name = locale === "en" ? seed.name.en : seed.name.zh;
  const duty = locale === "en" ? seed.duty.en : seed.duty.zh;
  const tags = locale === "en" ? [...seed.tags.en] : [...seed.tags.zh];
  return {
    skillId: seed.skillId,
    name,
    duty,
    workSkillId: seed.workSkillId,
    source: "自建",
    status: "已启用",
    visibility: "org-wide",
    currentVersionId: seed.versionId,
    satisfaction: 0.96,
    tags,
    platformStableName: null,
    display: buildDisplay(locale, { name, duty }),
  };
}

function draftToSkillListItem(draft: GuestSkillDraftRecord, locale: Locale): SkillListItem {
  return {
    skillId: draft.skillId,
    name: draft.name,
    duty: draft.duty,
    source: "自建",
    status: "草稿",
    visibility: "org-wide",
    currentVersionId: draft.versionId,
    satisfaction: null,
    tags: [...draft.tags],
    platformStableName: null,
    display: buildDisplay(locale, { name: draft.name, duty: draft.duty }),
  };
}

export function listGuestSkillDrafts(storage?: Storage): GuestSkillDraftRecord[] {
  const parsed = readJson<unknown>(GUEST_SKILL_DRAFTS_STORAGE_KEY, [], storage);
  return Array.isArray(parsed) ? (parsed as GuestSkillDraftRecord[]) : [];
}

export function listGuestSkills(locale: Locale = "zh-CN", storage?: Storage): SkillListItem[] {
  const drafts = listGuestSkillDrafts(storage).map((draft) => draftToSkillListItem(draft, locale));
  const core = GUEST_CORE_SKILLS.map((seed) => seedToSkillListItem(seed, locale));
  return [...drafts, ...core];
}

export async function fetchGuestSkillsWithLocalCoreFallback(
  locale: Locale = "zh-CN",
  options?: { readonly fetchImpl?: typeof fetch; readonly storage?: Storage },
): Promise<SkillListItem[]> {
  const localSkills = listGuestSkills(locale, options?.storage);
  const fetchFn = options?.fetchImpl ?? (typeof globalThis.fetch === "function" ? globalThis.fetch : null);
  if (!fetchFn) return localSkills;
  try {
    const resp = await fetchFn("/api/skills", { method: "GET" });
    if (!resp.ok) return localSkills;
    const data = (await resp.json()) as { items?: SkillListItem[] } | SkillListItem[];
    const remoteItems = Array.isArray(data)
      ? data
      : Array.isArray(data?.items)
        ? data.items
        : [];
    if (remoteItems.length === 0) return localSkills;
    const merged = new Map<string, SkillListItem>();
    for (const item of remoteItems) {
      if (item && typeof item.skillId === "string") {
        merged.set(item.skillId, item);
      }
    }
    for (const item of localSkills) {
      if (!merged.has(item.skillId)) {
        merged.set(item.skillId, item);
      }
    }
    return Array.from(merged.values());
  } catch {
    return localSkills;
  }
}

export function readGuestSkillTrialRuns(storage?: Storage): Record<string, GuestSkillTrialRunRecord> {
  const parsed = readJson<unknown>(GUEST_SKILL_TRIAL_RUNS_STORAGE_KEY, {}, storage);
  return parsed && typeof parsed === "object" && !Array.isArray(parsed)
    ? (parsed as Record<string, GuestSkillTrialRunRecord>)
    : {};
}

export function saveGuestSkillTrialRun(
  record: GuestSkillTrialRunRecord,
  storage?: Storage,
): void {
  const map = readGuestSkillTrialRuns(storage);
  map[record.skillId] = record;
  writeJson(GUEST_SKILL_TRIAL_RUNS_STORAGE_KEY, map, storage);
}

export function getGuestSkillDetail(
  skillId: string,
  locale: Locale = "zh-CN",
  storage?: Storage,
): SkillDetail | null {
  const trialRuns = readGuestSkillTrialRuns(storage);
  const storedRun = trialRuns[skillId] ?? null;
  const latestTrialRun = storedRun
    ? {
        trialRunId: storedRun.trialRunId,
        versionId: storedRun.versionId,
        input: storedRun.input,
        output: storedRun.output,
        durationMs: storedRun.durationMs,
        tokens: storedRun.tokens,
        hitDataScope: ["local.session"],
        artifacts: [],
        attempts: 1,
      }
    : null;

  const draft = listGuestSkillDrafts(storage).find((item) => item.skillId === skillId);
  if (draft) {
    return {
      skill: draftToSkillListItem(draft, locale),
      currentVersionId: draft.versionId,
      contract: {
        promptTemplate: draft.promptTemplate,
        inputSchema: draft.inputSchema,
        outputSchema: draft.outputSchema,
        dataScope: [...draft.dataScope],
        readsRawTranscript: false,
        fallbackDeclaration: draft.fallbackDeclaration,
      },
      latestTrialRun,
      gateResults: {
        securityScan: null,
        methodologyReviewPassed: false,
      },
      satisfaction: null,
      promotionKnowledgeItemId: null,
    };
  }

  const seed = GUEST_CORE_SKILLS.find((item) => item.skillId === skillId);
  if (!seed) return null;

  return {
    skill: seedToSkillListItem(seed, locale),
    currentVersionId: seed.versionId,
    contract: {
      promptTemplate: locale === "en" ? seed.promptTemplate.en : seed.promptTemplate.zh,
      inputSchema: seed.inputSchema,
      outputSchema: seed.outputSchema,
      dataScope: [...seed.dataScope],
      readsRawTranscript: false,
      fallbackDeclaration: locale === "en" ? seed.fallbackDeclaration.en : seed.fallbackDeclaration.zh,
    },
    latestTrialRun,
    gateResults: {
      securityScan: "pass",
      methodologyReviewPassed: true,
    },
    satisfaction: 0.96,
    promotionKnowledgeItemId: null,
  };
}

export function forkGuestSkillFromTemplate(
  input: {
    readonly templateSkillId: string;
    readonly name: string;
    readonly duty?: string;
    readonly promptTemplate: string;
    readonly tags?: readonly string[];
  },
  locale: Locale = "zh-CN",
  storage?: Storage,
): SkillListItem {
  const seed = GUEST_CORE_SKILLS.find((item) => item.skillId === input.templateSkillId) ?? GUEST_CORE_SKILLS[0]!;
  const now = new Date().toISOString();
  const suffix =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID().slice(0, 8)
      : String(Date.now());
  const skillId = `guest-draft-${suffix}`;
  const versionId = `ver-${skillId}-v1`;
  const trimmedName = input.name.trim() || (locale === "en" ? `${seed.name.en} (Custom)` : `${seed.name.zh}（自定义）`);
  const trimmedDuty =
    input.duty?.trim() ||
    (locale === "en" ? seed.duty.en : seed.duty.zh);
  const trimmedPrompt =
    input.promptTemplate.trim() ||
    (locale === "en" ? seed.promptTemplate.en : seed.promptTemplate.zh);
  const tags =
    input.tags && input.tags.length > 0
      ? [...input.tags]
      : locale === "en"
        ? [...seed.tags.en, "Draft"]
        : [...seed.tags.zh, "草稿"];

  const record: GuestSkillDraftRecord = {
    skillId,
    versionId,
    templateSkillId: seed.skillId,
    name: trimmedName,
    duty: trimmedDuty,
    promptTemplate: trimmedPrompt,
    inputSchema: seed.inputSchema,
    outputSchema: seed.outputSchema,
    dataScope: [...seed.dataScope],
    fallbackDeclaration: locale === "en" ? seed.fallbackDeclaration.en : seed.fallbackDeclaration.zh,
    tags,
    createdAt: now,
    updatedAt: now,
  };

  const existing = listGuestSkillDrafts(storage);
  writeJson(GUEST_SKILL_DRAFTS_STORAGE_KEY, [record, ...existing], storage);
  return draftToSkillListItem(record, locale);
}

export async function runSkillTrialWithFallback(
  input: {
    readonly skillId: string;
    readonly versionId: string;
    readonly sampleInput: string;
    readonly skillName?: string;
    readonly promptTemplate?: string;
  },
  locale: Locale = "zh-CN",
  options?: { readonly fetchImpl?: typeof fetch; readonly storage?: Storage },
): Promise<GuestSkillTrialRunRecord> {
  const startedAt = Date.now();
  const trimmedInput = input.sampleInput.trim();
  const fetchFn = options?.fetchImpl ?? (typeof globalThis.fetch === "function" ? globalThis.fetch : null);

  if (fetchFn) {
    try {
      const resp = await fetchFn(
        `/api/skill-versions/${encodeURIComponent(input.versionId)}/trial-run`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ input: trimmedInput }),
        },
      );
      if (resp.ok) {
        const body = (await resp.json()) as {
          trialRun?: { trialRunId?: string; output?: string; durationMs?: number; tokens?: number } | null;
          output?: string;
          asyncTaskId?: string;
        };
        const apiOutput =
          body?.trialRun?.output ??
          body?.output ??
          (body?.asyncTaskId
            ? locale === "en"
              ? `Trial run queued (task ${body.asyncTaskId}) for input: ${trimmedInput}`
              : `试运行已提交（任务 ${body.asyncTaskId}），输入：${trimmedInput}`
            : null);
        if (apiOutput) {
          const record: GuestSkillTrialRunRecord = {
            trialRunId: body?.trialRun?.trialRunId ?? `trial-${Date.now()}`,
            skillId: input.skillId,
            versionId: input.versionId,
            input: trimmedInput,
            output: apiOutput,
            durationMs: body?.trialRun?.durationMs ?? Math.max(1, Date.now() - startedAt),
            tokens: body?.trialRun?.tokens ?? Math.max(24, Math.ceil(apiOutput.length / 2)),
            ranAt: new Date().toISOString(),
            mode: "api",
          };
          saveGuestSkillTrialRun(record, options?.storage);
          return record;
        }
      }
    } catch {
      // Fall through to deterministic local contract preview fallback.
    }
  }

  const label = input.skillName || input.skillId;
  const directive = (input.promptTemplate ?? "").trim().slice(0, 140);
  const output =
    locale === "en"
      ? [
          `[Local Trial Preview · ${label}]`,
          `Input: ${trimmedInput}`,
          directive ? `Contract Directive: ${directive}` : null,
          `Structured Result:`,
          `1. Key Takeaways: Analyzed "${trimmedInput}" against the declared skill contract.`,
          `2. Actionable Next Step: Mount "${label}" in Chat to execute with the active local model.`,
        ]
          .filter(Boolean)
          .join("\n")
      : [
          `【本地试运行预览 · ${label}】`,
          `输入样本：${trimmedInput}`,
          directive ? `契约指令摘要：${directive}` : null,
          `结构化输出：`,
          `1. 核心结论：已按该 Skill 的提示词契约解析「${trimmedInput}」。`,
          `2. 下一步建议：可在对话中挂载「${label}」并结合本地模型直接执行。`,
        ]
          .filter(Boolean)
          .join("\n");

  const record: GuestSkillTrialRunRecord = {
    trialRunId: `local-trial-${Date.now()}`,
    skillId: input.skillId,
    versionId: input.versionId,
    input: trimmedInput,
    output,
    durationMs: Math.max(12, Date.now() - startedAt),
    tokens: Math.max(32, Math.ceil(output.length / 2)),
    ranAt: new Date().toISOString(),
    mode: "local-fallback",
  };
  saveGuestSkillTrialRun(record, options?.storage);
  return record;
}

type ThreadMountsMap = Record<string, ThreadSkillMount[]>;

function readThreadMountsMap(storage?: Storage): ThreadMountsMap {
  const parsed = readJson<unknown>(GUEST_THREAD_SKILL_MOUNTS_STORAGE_KEY, {}, storage);
  return parsed && typeof parsed === "object" && !Array.isArray(parsed)
    ? (parsed as ThreadMountsMap)
    : {};
}

function notifyGuestMountsChanged(threadId: string): void {
  if (typeof window === "undefined" || typeof window.dispatchEvent !== "function") return;
  try {
    window.dispatchEvent(new CustomEvent(GUEST_SKILL_MOUNTS_EVENT, { detail: { threadId } }));
  } catch {
    // Ignore event dispatch failures in non-browser environments.
  }
}

export function listGuestThreadSkillMounts(
  threadId: string,
  storage?: Storage,
): ThreadSkillMount[] {
  const map = readThreadMountsMap(storage);
  const list = map[threadId];
  return Array.isArray(list) ? list : [];
}

export function getGuestThreadMountedSkillIds(
  threadId: string,
  storage?: Storage,
): string[] {
  return listGuestThreadSkillMounts(threadId, storage)
    .filter((entry) => entry.removedAt === null)
    .map((entry) => entry.skillId);
}

export function mountGuestThreadSkill(
  threadId: string,
  skill: Pick<SkillListItem, "skillId" | "currentVersionId">,
  storage?: Storage,
): ThreadSkillMount[] {
  const map = readThreadMountsMap(storage);
  const current = Array.isArray(map[threadId]) ? [...map[threadId]!] : [];
  const alreadyActive = current.some(
    (entry) => entry.skillId === skill.skillId && entry.removedAt === null,
  );
  if (!alreadyActive) {
    const now = new Date().toISOString();
    const mountId = `guest-mnt-${skill.skillId}-${Date.now()}`;
    const nextEntry: ThreadSkillMount = {
      mountId,
      threadId,
      skillId: skill.skillId,
      versionId: skill.currentVersionId ?? `ver-${skill.skillId}`,
      mountedAt: now,
      removedAt: null,
    };
    current.push(nextEntry);
    map[threadId] = current;
    writeJson(GUEST_THREAD_SKILL_MOUNTS_STORAGE_KEY, map, storage);
    notifyGuestMountsChanged(threadId);
  }
  return current;
}

export function unmountGuestThreadSkill(
  threadId: string,
  mountId: string,
  storage?: Storage,
): ThreadSkillMount[] {
  const map = readThreadMountsMap(storage);
  const current = Array.isArray(map[threadId]) ? [...map[threadId]!] : [];
  const next = current.filter((entry) => entry.mountId !== mountId);
  map[threadId] = next;
  writeJson(GUEST_THREAD_SKILL_MOUNTS_STORAGE_KEY, map, storage);
  notifyGuestMountsChanged(threadId);
  return next;
}

function expertSeedToDirectoryCard(seed: GuestExpertSeed, locale: Locale): AgentDirectoryCard {
  const name = locale === "en" ? seed.name.en : seed.name.zh;
  const roleLabel = locale === "en" ? seed.roleLabel.en : seed.roleLabel.zh;
  const duty = locale === "en" ? seed.duty.en : seed.duty.zh;
  const tags = locale === "en" ? [...seed.tags.en] : [...seed.tags.zh];
  return {
    agentId: seed.agentId,
    versionId: seed.versionId,
    name,
    initials: seed.initials,
    roleLabel,
    avatar: {
      kind: "illustration",
      key: seed.avatarKey,
      alt: locale === "en" ? `${name} avatar` : `${name}头像`,
    },
    roleCategory: seed.roleCategory,
    tags,
    catalogSource: "official",
    workflows: seed.workflows.map((wf) => ({
      stableId: wf.stableId,
      name: locale === "en" ? wf.name.en : wf.name.zh,
    })),
    readiness: "ready",
    display: buildDisplay(locale, {
      name,
      roleLabel,
      duty,
      avatarAlt: locale === "en" ? `${name} avatar` : `${name}头像`,
    }),
  };
}

export function listGuestOfficialDigitalExperts(
  filters: {
    readonly roleCategory?: AgentRoleCategory;
    readonly q?: string;
    readonly locale?: Locale;
  } = {},
): AgentDirectoryCard[] {
  const locale = filters.locale ?? "zh-CN";
  const query = filters.q?.trim().toLowerCase() ?? "";
  return GUEST_EXPERT_SEEDS.filter((seed) => {
    if (filters.roleCategory && seed.roleCategory !== filters.roleCategory) {
      return false;
    }
    if (!query) return true;
    const haystack = [
      seed.agentId,
      seed.name.zh,
      seed.name.en,
      seed.duty.zh,
      seed.duty.en,
      ...seed.tags.zh,
      ...seed.tags.en,
    ]
      .join(" ")
      .toLowerCase();
    return haystack.includes(query);
  }).map((seed) => expertSeedToDirectoryCard(seed, locale));
}
