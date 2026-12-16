import type {
  BilingualText,
  BrainStepCode,
  MethodPlanPresetKey,
  ProjectBrainEvidenceSourceKind,
} from "@repo/contracts/project-brain";
import { S00_METHOD_PACK, S00_STEP_CONTRACT_BY_CODE } from "@repo/contracts/project-brain-s00";
import {
  S01_ANCHOR_H17_FIXTURE,
  S01_HOSPITALITY_PACK,
  S02_EDUCATION_PACK,
  S03_MACHINERY_PACK,
  WAVE1_INDUSTRY_PACKS_BY_CODE,
  type IndustryMethodPack as Wave1IndustryPack,
  type IndustryRoleChallenge,
} from "@repo/contracts/project-brain-packs";

export interface IndustryCatalogCardSpec {
  readonly code: string;
  readonly title: BilingualText;
  readonly anchorCase: BilingualText;
  readonly summary: BilingualText;
  readonly wave: "universal" | "wave1" | "wave2";
}

export const INDUSTRY_CATALOG_SPECS: readonly IndustryCatalogCardSpec[] = [
  {
    code: "S00",
    title: { zh: "S00 通用 AI 转型标准方法库", en: "S00 Universal AI Transformation Method" },
    anchorCase: { zh: "跨行业 10 阶段 30 步基线契约", en: "Cross-Industry 10-Phase 30-Step Baseline" },
    summary: S00_METHOD_PACK.summary,
    wave: "universal",
  },
  {
    code: "S01",
    title: { zh: "S01 酒店住宿业", en: "S01 Hospitality & Lodging" },
    anchorCase: S01_HOSPITALITY_PACK.scenarioProfile.anchorOrgName,
    summary: S01_HOSPITALITY_PACK.scenarioProfile.scenarioTitle,
    wave: "wave1",
  },
  {
    code: "S02",
    title: { zh: "S02 成人职业教育", en: "S02 Adult Vocational Education" },
    anchorCase: S02_EDUCATION_PACK.scenarioProfile.anchorOrgName,
    summary: S02_EDUCATION_PACK.scenarioProfile.scenarioTitle,
    wave: "wave1",
  },
  {
    code: "S03",
    title: { zh: "S03 包装机械制造", en: "S03 Packaging Machinery Manufacturing" },
    anchorCase: S03_MACHINERY_PACK.scenarioProfile.anchorOrgName,
    summary: S03_MACHINERY_PACK.scenarioProfile.scenarioTitle,
    wave: "wave1",
  },
  {
    code: "S04",
    title: { zh: "S04 连锁零售与门店督导", en: "S04 Multi-Store Retail Operations" },
    anchorCase: { zh: "鲜邻生活 · 华东 42 店陈列补货协同", en: "FreshNeighbor · 42-Store Replenishment Triage" },
    summary: { zh: "促销价签与冷链库存跨表核对，严禁自动改价或未经店长签认直发补货单。", en: "Promo price-tag vs cold-chain inventory check with zero autonomous repricing or unverified PO dispatch." },
    wave: "wave2",
  },
  {
    code: "S05",
    title: { zh: "S05 医疗门诊与预问诊分诊", en: "S05 Outpatient Triage & Clinic Coordination" },
    anchorCase: { zh: "仁和专科门诊 · 复诊随访材料核对", en: "Renhe Clinic · Follow-Up Intake Verification" },
    summary: { zh: "只读梳理检验单缺项与冲突病史，严禁替代医师诊断、开方或自动发随访结论。", en: "Read-only lab completeness and history conflict surfacing; strictly forbids diagnosis or prescribing." },
    wave: "wave2",
  },
  {
    code: "S06",
    title: { zh: "S06 金融信贷与企业合规审单", en: "S06 Commercial Credit & Compliance Audit" },
    anchorCase: { zh: "恒信企服 · 中小微尽调凭证对账", en: "Hengxin Finance · SME Due-Diligence Reconciliation" },
    summary: { zh: "财报附注与流水凭证双引用交叉核查，严禁自动授信拒贷或修改征信主数据。", en: "Dual-citation financial and statement cross-checks with zero automated credit underwriting." },
    wave: "wave2",
  },
  {
    code: "S07",
    title: { zh: "S07 跨境物流与异常关务协同", en: "S07 Cross-Border Logistics & Customs Triage" },
    anchorCase: { zh: "海捷供应链 · 舱单品名归类异常复核", en: "Haijie Supply Chain · Manifest Classification Hold" },
    summary: { zh: "多国税则号与装箱单冲突高亮，严禁自动申报清关或私自承诺到港赔偿。", en: "Tariff schedule vs packing-list conflict highlighting with zero autonomous customs filing." },
    wave: "wave2",
  },
  {
    code: "S08",
    title: { zh: "S08 能源电力与现场巡检运维", en: "S08 Energy Grid & Field Maintenance" },
    anchorCase: { zh: "绿源风电 · 机组告警工单规程查证", en: "GreenSource Wind · Turbine Alarm Runbook Lookup" },
    summary: { zh: "两票三制规程页码双引用核查，严禁下发远程控制指令或跳过签发人许可。", en: "Safety permit and runbook page verification with zero remote actuation or permit bypass." },
    wave: "wave2",
  },
  {
    code: "S09",
    title: { zh: "S09 专业法务与合同审阅服务", en: "S09 Legal Advisory & Contract Review" },
    anchorCase: { zh: "正衡律所 · 采购框架违约责任条款比对", en: "Zhengheng Law · Master Procurement Clause Audit" },
    summary: { zh: "标准范本与对方修订稿并列比对，严禁代替执业律师出具法律意见书或外发定稿。", en: "Playbook vs redline clause comparison; never issues binding legal opinions without counsel signoff." },
    wave: "wave2",
  },
  {
    code: "S10",
    title: { zh: "S10 公共服务与市民热线工单", en: "S10 Civic Hotline & Public Service Dispatch" },
    anchorCase: { zh: "滨江便民中心 · 跨委办权责分派核查", en: "Binjiang Service Center · Inter-Agency Routing" },
    summary: { zh: "政策文件有效期与属地职责交叉核验，严禁自动办结答复或越权承诺行政审批。", en: "Policy validity and jurisdiction verification with zero auto-closure or unauthorized commitments." },
    wave: "wave2",
  },
] as const;

export function getWave1PackOrNull(packCode: string): Wave1IndustryPack | null {
  if (packCode === "S01" || packCode === "S02" || packCode === "S03") {
    return WAVE1_INDUSTRY_PACKS_BY_CODE[packCode];
  }
  return null;
}

export function getRoleChallengesForPack(packCode: string): readonly IndustryRoleChallenge[] {
  const pack = getWave1PackOrNull(packCode);
  if (pack) return pack.roleChallenges;
  return S01_HOSPITALITY_PACK.roleChallenges;
}

export interface MergedStepViewSpec {
  readonly brainStepCode: BrainStepCode;
  readonly packStepCode: string;
  readonly phaseCode: string;
  readonly phaseTitle: BilingualText;
  readonly title: BilingualText;
  readonly objective: BilingualText;
  readonly deliverableTitle: BilingualText;
  readonly requiredInputs: readonly BilingualText[];
  readonly keyActions: readonly BilingualText[];
  readonly passGates: readonly BilingualText[];
  readonly hardProhibitions: readonly BilingualText[];
  readonly aiPermitted: boolean;
  readonly aiBoundaryNote: BilingualText;
  readonly relatedWorkshopCardIds: readonly string[];
}

export function getMergedStepViewSpec(packCode: string, brainStepCode: BrainStepCode): MergedStepViewSpec {
  const s00 = S00_STEP_CONTRACT_BY_CODE[brainStepCode];
  const wave1 = getWave1PackOrNull(packCode);
  const packStep = wave1?.stepContracts.find((item) => item.brainStepCode === brainStepCode);
  if (!packStep) {
    return {
      brainStepCode,
      packStepCode: `${packCode}-${brainStepCode}`,
      phaseCode: s00.phaseCode,
      phaseTitle: s00.phaseTitle,
      title: s00.title,
      objective: s00.purpose,
      deliverableTitle: s00.deliverableTitle,
      requiredInputs: s00.requiredInputs,
      keyActions: s00.keyActions,
      passGates: s00.passGates,
      hardProhibitions: s00.hardProhibitions,
      aiPermitted: s00.aiPermittedMode !== "none",
      aiBoundaryNote:
        s00.aiPermittedMode === "none"
          ? { zh: "纯人工零 AI 硬门禁（禁止任何 LLM 调用）。", en: "Human-only zero-AI hard gate (all LLM calls forbidden)." }
          : { zh: `受限模式：${s00.aiPermittedMode}，仅限内部草稿。`, en: `Constrained mode: ${s00.aiPermittedMode}, internal draft only.` },
      relatedWorkshopCardIds: [],
    };
  }
  return {
    brainStepCode,
    packStepCode: packStep.packStepCode,
    phaseCode: packStep.phaseCode,
    phaseTitle: s00.phaseTitle,
    title: packStep.title,
    objective: packStep.objective,
    deliverableTitle: packStep.deliverableArtifact,
    requiredInputs: [packStep.evidenceRequired, ...s00.requiredInputs],
    keyActions: s00.keyActions,
    passGates: [packStep.gateCriterion, ...s00.passGates],
    hardProhibitions: s00.hardProhibitions,
    aiPermitted: packStep.aiPermitted,
    aiBoundaryNote: packStep.aiBoundaryNote,
    relatedWorkshopCardIds: packStep.relatedWorkshopCardIds,
  };
}

export interface WorkspaceModuleLinkSpec {
  readonly key: string;
  readonly sourceKind: ProjectBrainEvidenceSourceKind;
  readonly label: BilingualText;
  readonly href: string;
  readonly sampleTitle: BilingualText;
  readonly sampleExcerpt: BilingualText;
}

export const WORKSPACEX_EVIDENCE_MODULES: readonly WorkspaceModuleLinkSpec[] = [
  {
    key: "research",
    sourceKind: "research_source",
    label: { zh: "深度研究 (/research)", en: "Deep Research (/research)" },
    href: "/research",
    sampleTitle: { zh: "行业对标与渠道政策 P7 冲突拆解报告", en: "Industry Benchmark & Channel Clause P7 Conflict Report" },
    sampleExcerpt: { zh: "OTA 金卡权益条款 P7 载明视房态最高延迟至 16:00，无强制保底锁房豁免。", en: "OTA Gold Clause P7 states late checkout up to 16:00 subject to availability without room-lock override." },
  },
  {
    key: "itv",
    sourceKind: "interview_segment",
    label: { zh: "用户访谈 (/itv)", en: "User Interview (/itv)" },
    href: "/itv",
    sampleTitle: { zh: "湖滨店早班前台跟班原话访谈 #ITV-17", en: "Lakeside Morning Front-Desk Shadowing Interview #ITV-17" },
    sampleExcerpt: { zh: "10:20-11:00 店长巡楼时涌进 10 单询问，跨三屏核对每单 5 分钟根本看不过来。", en: "10 inquiries arrived between 10:20-11:00 while manager was patrolling; 5m cross-screen lookup overwhelmed 8 slots." },
  },
  {
    key: "surveys",
    sourceKind: "survey_response",
    label: { zh: "调研问卷 (/surveys)", en: "Survey (/surveys)" },
    href: "/surveys",
    sampleTitle: { zh: "金卡住客退房等待满意度抽样问卷 (N=120)", en: "Gold Guest Checkout Wait Satisfaction Survey (N=120)" },
    sampleExcerpt: { zh: "中位答复等待达 18 分钟，73% 差评源于口头承诺后因连住锁房被迫改口。", en: "Median response wait hit 18 minutes; 73% of complaints stemmed from reversed verbal promises." },
  },
  {
    key: "rec",
    sourceKind: "transcript_segment",
    label: { zh: "实时转录 (/rec)", en: "Realtime Transcription (/rec)" },
    href: "/rec",
    sampleTitle: { zh: "早班交接会实时录音逐字稿 09:30", en: "Morning Shift Handover Transcript 09:30" },
    sampleExcerpt: { zh: "客房领班确认湖景连住锁房表 R3 最晚退房红线为 14:00，逾时无法按时交房。", en: "Housekeeping lead confirmed Lakeview back-to-back lock R3 cutoff at 14:00 sharp." },
  },
  {
    key: "boards",
    sourceKind: "whiteboard_note",
    label: { zh: "协作白板 (/boards)", en: "Whiteboard (/boards)" },
    href: "/boards",
    sampleTitle: { zh: "Card D 人机服务蓝图 r2 泳道快照", en: "Card D Human-AI Service Blueprint r2 Lane Snapshot" },
    sampleExcerpt: { zh: "值班副手兜底接管 +2 峰值溢出槽位，前台在 5 分钟内回拨住客并记录交接回执。", en: "Shift deputy absorbs +2 overflow slots with mandatory 5-minute frontline callback receipt." },
  },
  {
    key: "files",
    sourceKind: "attachment",
    label: { zh: "项目文件 (/files)", en: "Project Files (/files)" },
    href: "/files",
    sampleTitle: { zh: "每日 09:30 只读房态锁房快照表 R3.csv", en: "Daily 09:30 Read-Only Room Lock Snapshot R3.csv" },
    sampleExcerpt: { zh: "118 间客房当日连住锁房清单，数据库账号物理隔离为只读快照权限。", en: "118-room daily turnover lock manifest served via read-only snapshot credentials." },
  },
  {
    key: "aidt",
    sourceKind: "aidt_deliverable",
    label: { zh: "设计工作坊 (/aidt/studio)", en: "AIDT Studio (/aidt/studio)" },
    href: "/aidt/studio",
    sampleTitle: { zh: "一线低保真三格纸样走查计分卡", en: "Frontline 3-Panel Paper Prototype Walkthrough Scorecard" },
    sampleExcerpt: { zh: "首屏并列展示 P7 与 R3 冲突红框后，单班次人工复核总开销降至 12 分钟（<=20m）。", en: "Side-by-side P7 and R3 conflict alert reduced per-shift review overhead to 12m (<=20m cap)." },
  },
] as const;

export const WORKING_ACTION_MODULE_LINKS: Readonly<Record<string, { readonly href: string; readonly label: BilingualText }>> = {
  clarify_mandate: { href: "/research", label: { zh: "深度研究立项对标", en: "Deep Research Scoping" } },
  collect_baseline_evidence: { href: "/itv", label: { zh: "一线访谈与转录采样", en: "Interviews & Transcripts" } },
  frame_problem_and_options: { href: "/surveys", label: { zh: "调研归因与反证核对", en: "Survey & Counter-Evidence" } },
  co_design_human_ai_blueprint: { href: "/boards", label: { zh: "服务蓝图白板共创", en: "Service Blueprint Board" } },
  verify_sandbox_and_guardrails: { href: "/skill", label: { zh: "技能沙箱与护栏评测", en: "Skill Sandbox & Guardrails" } },
  run_controlled_pilot: { href: "/aidt/studio", label: { zh: "纸样走查与受控试运行", en: "Prototype & Pilot Studio" } },
  authorize_and_execute_release: { href: "/rec", label: { zh: "放行演练录音留痕", en: "Release Drill Recording" } },
  handover_and_review_value: { href: "/research", label: { zh: "D+7/30/90 价值对账报告", en: "D+7/30/90 Value Ledger" } },
};

/** Deterministic 64-char hex digest for synchronous client-side content verification. */
export function computeDeterministicHexDigest(input: string): string {
  const seeds = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    const lane = i & 7;
    seeds[lane] = Math.imul((seeds[lane]! ^ code) + i + 1, 0x01000193) >>> 0;
    const next = (lane + 1) & 7;
    seeds[next] = (seeds[next]! ^ ((seeds[lane]! << 5) | (seeds[lane]! >>> 27))) >>> 0;
  }
  return seeds.map((v) => (v >>> 0).toString(16).padStart(8, "0")).join("");
}

export const S01_H17_BASELINE_PRESET: {
  readonly projectName: BilingualText;
  readonly industryPackCode: "S01";
  readonly presetKey: MethodPlanPresetKey;
  readonly targetMetric: BilingualText;
  readonly baselineValue: BilingualText;
  readonly denominatorFormula: BilingualText;
  readonly safetyGuardrails: BilingualText;
  readonly stopAuthorityRole: "client_it_data_owner";
  readonly anchorFixture: typeof S01_ANCHOR_H17_FIXTURE;
} = {
  projectName: {
    zh: "云屿旅宿 · 湖滨店 H17 延迟退房人机协同咨询",
    en: "Yunyu Lakeside H17 Late-Checkout Human-AI Consulting",
  },
  industryPackCode: "S01",
  presetKey: "full_transformation",
  targetMetric: {
    zh: "早高峰延迟退房答复中位等待 <= 10 分钟（实测目标 9 分钟），P7×R3 冲突误承诺 0/20",
    en: "Morning rush late-checkout median wait <= 10m (target 9m), P7xR3 conflict false promises 0/20",
  },
  baselineValue: {
    zh: "18 分钟中位等待（10:20-11:00 窗口 40m/5m=8 主岗槽位，峰值 10 单溢出 +2 单）",
    en: "18m median wait (10:20-11:00 40m/5m=8 primary slots vs 10 peak inquiries = +2 overflow)",
  },
  denominatorFormula: {
    zh: "早高峰 10:00-12:00 全部金卡延迟退房有效问询单（常规 N=60，P7×R3 冲突 N=20）；净工时 = 毛省 12h - 复核 4h - 异常 3h - 维护 1h",
    en: "All valid Gold late-checkout inquiries in 10:00-12:00 window (routine N=60, conflict N=20); net hours = 12h gross - 4h review - 3h exception - 1h maintenance",
  },
  safetyGuardrails: {
    zh: "① 严禁直接向住客承诺退房时间；② 严禁写 PMS 房态主数据；③ 严禁自动外发短信/企微/OTA 消息；主台与平板回滚 <= 5 分钟",
    en: "(1) Never promise checkout time directly to guests; (2) Zero PMS write access; (3) Zero auto-outbound messages; terminal & tablet rollback <= 5m",
  },
  stopAuthorityRole: "client_it_data_owner",
  anchorFixture: S01_ANCHOR_H17_FIXTURE,
};
