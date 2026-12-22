/**
 * Cloud Web AIDT Studio store and Design Thinking Academy curriculum provider.
 *
 * Used by `apps/web/app/_aidt/api/[[...path]]/route.ts` when AIDT Studio runs in
 * standard cloud browsers (e.g. devapp.boardx.us/aidt) without a local Rust
 * `aidt-engine` sidecar. In Desktop mode, `workspacex-core` intercepts
 * `/_aidt/api/*` before Next.js is reached.
 */

import { PersonaActionError, synthesizePersonas } from "./cloud-personas";

export interface CloudStepNote {
  value: string;
  reply: string;
  aiPowered: boolean;
  timestamp: string;
}

export interface CloudIdeasFlow {
  phase: "start" | "sketch" | "scamper" | "vote" | "usage" | "test" | "ready";
  sketches: string[];
  seed: string;
  method: string;
  scamperQuestion: string;
  variants: Array<{ method: string; detail: string }>;
  votes: Record<string, number>;
}

export interface CloudInterviewRecord {
  id: string;
  index: number;
  interviewee: string;
  transcript: string;
  quoteOptions: string[];
  selectedQuote: string;
  context: string;
  behavior?: string;
  photoDataUrl?: string | null;
  createdAt?: string;
}

export interface CloudStepState {
  confirmed: boolean;
  needsReview: boolean;
  ready: boolean;
  canConfirm: boolean;
  fields: Record<string, string>;
  notes: CloudStepNote[];
  candidates: string[] | null;
  chosen: string | null;
  studentQuestion: string;
  guideDraft: { 主要问题: string; 扩展问题: string } | null;
  guideVersion: number;
  discoveryPhoto: string | null;
  activeInterviewId?: string | null;
  interviews: CloudInterviewRecord[];
  activePersonaId?: string;
  personaCandidates?: Array<{
    id: string;
    name: string;
    role: string;
    summary: string;
    coreNeed: string;
    scene: string;
    barrier: string;
    outcome: string;
    details: Record<string, string | string[]>;
  }>;
  personaConfirmed?: boolean;
  personaChosen: string | null;
  personaDetails: Record<string, string | string[]> | null;
  hmwOriginal: string | null;
  hmwRewrites: string[];
  hmwChoice: string | null;
  ideas: CloudIdeasFlow;
  selectedTop3Id?: string | null;
  prototypeImage: number | null;
  customPrototypeImage: string | null;
  storyboardPanels: Array<{ title: string; desc: string }>;
  storyboardFrames?: Array<{ title: string; desc: string; dataUrl?: string | null }>;
  prototypeGallery?: Array<{ id: string; dataUrl: string; title?: string }>;
  forma3dGallery?: Array<{ id: string; dataUrl: string; title?: string }>;
  storyApproved: boolean;
  feedbackGrid: {
    positive: string;
    negative: string;
    question: string;
    newIdea: string;
  } | null;
  testChecklist: Record<string, string> | null;
  boardPhotos: Array<{ id: string; dataUrl: string; name: string; caption?: string; uploadedAt?: string }>;
  activityLogs: Array<{
    id: string;
    title: string;
    durationSeconds: number;
    transcript: string;
    summary: string;
    aiPowered?: boolean;
    timestamp?: string;
  }>;
  liveTranscript: string;
}

export interface CloudWorkshopReport {
  markdown: string | null;
  confirmed: boolean;
  facts: Record<string, string>;
  source: string;
  fallbackReason: string | null;
  model: string;
  generatedAt: string | null;
  userEdited: boolean;
}

export interface CloudWorkshop {
  id: string;
  title: string;
  teamName: string;
  members: string;
  tags: string[];
  createdAt: string;
  updatedAt: string;
  engine: {
    port: number;
    model: string;
    lang: string;
  };
  steps: CloudStepState[];
  artifacts: {
    drafts: Array<string | null>;
    saved: Array<string | null>;
  };
  report: CloudWorkshopReport;
}

export interface CloudWorkshopSummary {
  id: string;
  title: string;
  teamName: string;
  members: string;
  updatedAt: string;
  confirmedCount: number;
  reportConfirmed: boolean;
  tags: string[];
}

export interface CloudAcademyTextbook {
  id: string;
  stepIndex: number;
  stepNum: string;
  stepTitleZh: string;
  stepTitleEn: string;
  titleZh: string;
  titleEn: string;
  summaryZh: string;
  summaryEn: string;
  keyMethods: string[];
  durationMinutes: number;
}

export const CLOUD_ACADEMY_TEXTBOOKS: readonly CloudAcademyTextbook[] = [
  {
    id: "dt-01-understand",
    stepIndex: 0,
    stepNum: "01",
    stepTitleZh: "理解",
    stepTitleEn: "Understand",
    titleZh: "问题定义与 5W1H 命题拆解",
    titleEn: "Problem Framing & 5W1H Decomposition",
    summaryZh: "将模糊背景拆解为“谁 · 在什么场景 · 遇到什么问题”，梳理干系人地图与桌面调研事实。",
    summaryEn: "Break fuzzy briefs into Who, Context, and Pain Point, then map stakeholders and desk research.",
    keyMethods: ["5W1H", "Stakeholder Map", "Desk Research", "Problem Statement"],
    durationMinutes: 25,
  },
  {
    id: "dt-02-empathize",
    stepIndex: 1,
    stepNum: "02",
    stepTitleZh: "共情",
    stepTitleEn: "Empathize",
    titleZh: "深度用户访谈、田野观察与同理心地图",
    titleEn: "User Interviews, Field Observation & Empathy Mapping",
    summaryZh: "设计开放式访谈提纲，记录真实原话、行为与情绪证据，生成用户发现卡。",
    summaryEn: "Craft open interview guides, capture real quotes and behaviors, and synthesize discovery cards.",
    keyMethods: ["Interview Guide", "Observation", "Empathy Map", "Discovery Card"],
    durationMinutes: 35,
  },
  {
    id: "dt-03-define",
    stepIndex: 2,
    stepNum: "03",
    stepTitleZh: "定义",
    stepTitleEn: "Define",
    titleZh: "用户画像、POV 洞察与 HMW 设计挑战",
    titleEn: "Personas, POV Insights & How Might We",
    summaryZh: "综合访谈碎片提炼核心洞察与 5 Whys 根因，收敛出开放且聚焦的 HMW 问题声明。",
    summaryEn: "Synthesize interviews into personas, root causes, and focused How Might We challenges.",
    keyMethods: ["Persona", "5 Whys", "POV Statement", "HMW"],
    durationMinutes: 30,
  },
  {
    id: "dt-04-ideate",
    stepIndex: 3,
    stepNum: "04",
    stepTitleZh: "创意",
    stepTitleEn: "Ideate",
    titleZh: "头脑风暴、Crazy 8s、SCAMPER 与方案投票",
    titleEn: "Brainstorming, Crazy 8s, SCAMPER & Idea Voting",
    summaryZh: "先发散数量、暂缓评判，再通过 SCAMPER 变体与多维评估收敛出 Top 3 方案。",
    summaryEn: "Diverge for quantity first, expand via SCAMPER, then converge to Top 3 ideas via voting.",
    keyMethods: ["Brainstorming Rules", "Crazy 8s", "SCAMPER", "Idea Voting"],
    durationMinutes: 35,
  },
  {
    id: "dt-05-prototype",
    stepIndex: 4,
    stepNum: "05",
    stepTitleZh: "原型",
    stepTitleEn: "Prototype",
    titleZh: "低保真原型、故事板、纸面/UI 与 3D 实体化",
    titleEn: "Lo-Fi Prototyping, Storyboards, Paper/UI & 3D Models",
    summaryZh: "用最低成本把点子具象成可被用户体验和质疑的实物、界面或场景故事板。",
    summaryEn: "Turn concepts into cheap, tangible storyboards, UI screens, or 3D models ready for testing.",
    keyMethods: ["Lo-Fi Principle", "Storyboard", "Paper Prototype", "Physical / 3D Prototype"],
    durationMinutes: 40,
  },
  {
    id: "dt-06-test",
    stepIndex: 5,
    stepNum: "06",
    stepTitleZh: "测试",
    stepTitleEn: "Test",
    titleZh: "可用性测试计划、反馈网格与迭代优先级",
    titleEn: "Test Plans, Feedback Grid & Iteration Priority",
    summaryZh: "带着假设邀请真实用户试用，用四象限反馈网格沉淀结论并确定下一轮迭代优先级。",
    summaryEn: "Validate hypotheses with real users, capture insights in a feedback grid, and prioritize iterations.",
    keyMethods: ["Test Plan", "Feedback Grid", "Iteration Priority"],
    durationMinutes: 30,
  },
  {
    id: "dt-07-report",
    stepIndex: 6,
    stepNum: "07",
    stepTitleZh: "项目报告",
    stepTitleEn: "Project Report",
    titleZh: "双钻全链路复盘与可追溯成果报告",
    titleEn: "Double Diamond Retrospective & Traceable Final Report",
    summaryZh: "汇总 01–06 步全部证据链与关键决策，输出结构化设计思维项目报告。",
    summaryEn: "Compile evidence and decisions across Steps 01–06 into a structured Design Thinking report.",
    keyMethods: ["Double Diamond Review", "Evidence Traceability", "Executive Report"],
    durationMinutes: 20,
  },
];

const STEP_LABELS_ZH = ["理解", "共情", "定义", "创意", "原型", "测试", "项目报告"] as const;
const STEP_LABELS_EN = ["Understand", "Empathize", "Define", "Ideate", "Prototype", "Test", "Report"] as const;

function hasCompletedDiscoveryCard(step: CloudStepState): boolean {
  const fromInterviews = (step.interviews || []).some((rec) =>
    Boolean(rec.selectedQuote?.trim() && (rec.behavior?.trim() || rec.context?.trim())),
  );
  const fromFields = Boolean(
    step.fields["一句原话"]?.trim() &&
      (step.fields["当时情境"]?.trim() || step.fields["观察到的行为"]?.trim()),
  );
  return fromInterviews || fromFields;
}

function hasPrototypeVisual(step: CloudStepState): boolean {
  return Boolean(
    (step.forma3dGallery && step.forma3dGallery.length > 0) ||
      (step.prototypeGallery && step.prototypeGallery.length > 0) ||
      (step.storyboardFrames && step.storyboardFrames.some((f) => Boolean(f.dataUrl))) ||
      Boolean(step.customPrototypeImage) ||
      (step.boardPhotos && step.boardPhotos.length > 0) ||
      (step.prototypeImage !== null &&
        step.prototypeImage !== undefined &&
        (step.prototypeImage !== 2 || step.storyApproved)),
  );
}

/**
 * Single source of truth for whether a step has completed all prerequisite
 * sub-steps and is allowed to reveal the "Confirm Step Output" button.
 */
export function recomputeCloudStepGate(stepIndex: number, step: CloudStepState): void {
  if (step.confirmed) {
    step.canConfirm = true;
    return;
  }

  if (stepIndex === 0) {
    step.ready = Boolean(step.chosen?.trim());
    step.canConfirm = Boolean(step.chosen?.trim() && step.ready);
    return;
  }

  if (stepIndex === 1) {
    // Phase 1 (!ready): drafting/confirming interview guide; Phase 2 (ready): interviews -> discovery cards.
    step.canConfirm = Boolean(step.ready && hasCompletedDiscoveryCard(step));
    return;
  }

  if (stepIndex === 2) {
    const hasPersonas = Boolean(step.personaConfirmed && step.personaChosen?.trim());
    const hasHmw = Boolean(step.hmwChoice?.trim());
    step.ready = hasPersonas && hasHmw;
    step.canConfirm = hasPersonas && hasHmw;
    return;
  }

  if (stepIndex === 3) {
    const hasTopIdea = Boolean(step.selectedTop3Id?.trim());
    step.ready = hasTopIdea;
    step.canConfirm = hasTopIdea;
    return;
  }

  if (stepIndex === 4) {
    const hasFields = Boolean(
      step.fields["原型用途"]?.trim() && step.fields["展示图说明"]?.trim(),
    );
    const hasVisual = hasPrototypeVisual(step);
    step.ready = hasFields && hasVisual;
    step.canConfirm = hasFields && hasVisual;
    return;
  }

  // Step 06 (idx === 5): Phase 1 set test goal -> ready=true; Phase 2 capture feedback -> canConfirm=true
  const hasGoal = Boolean(step.fields["测试目标"]?.trim());
  const hasFeedback = Boolean(
    step.feedbackGrid ||
      step.fields["测试发现"]?.trim() ||
      step.fields["现场反馈"]?.trim(),
  );
  step.ready = hasGoal;
  step.canConfirm = Boolean(hasGoal && hasFeedback);
}

function buildTailoredCandidates(projectTitle: string, message: string): string[] {
  const cleanMsg = message.replace(/\s+/g, " ").trim();
  const focus = cleanMsg.slice(0, 36) || projectTitle || "核心用户场景";
  return [
    `聚焦核心痛点：围绕「${focus}」，如何消除一线用户最耗时的等待与反复操作？`,
    `聚焦新手与弱势群体：在「${projectTitle || focus}」中，如何让首次接触的用户 3 分钟内无障碍完成关键任务？`,
    `聚焦信任与协同：针对「${focus}」，如何通过透明反馈与轻量工具减少跨角色沟通摩擦？`,
  ];
}

function buildTailoredInterviewGuide(
  projectTitle: string,
  chosenTopic: string | null,
  message: string,
): { 主要问题: string; 扩展问题: string } {
  const anchor = chosenTopic || message.trim().slice(0, 40) || projectTitle;
  return {
    主要问题: [
      `1. 围绕「${anchor}」，你最近一次亲身遇到困扰是什么时候？当时你在做什么？`,
      "2. 在那个瞬间，哪一个具体步骤最让你感到卡顿、焦虑或想放弃？",
    ].join("\n"),
    扩展问题: [
      "3. 当时你用了什么临时替代办法来绕过这个问题？",
      "4. 如果能立刻改进一个小细节，你最希望先改变哪一步？为什么？",
    ].join("\n"),
  };
}

function createEmptyStep(_stepIndex: number): CloudStepState {
  return {
    confirmed: false,
    needsReview: false,
    ready: false,
    canConfirm: false,
    fields: {},
    notes: [],
    candidates: null,
    chosen: null,
    studentQuestion: "",
    guideDraft: null,
    guideVersion: 1,
    discoveryPhoto: null,
    activeInterviewId: null,
    interviews: [],
    personaCandidates: [],
    personaConfirmed: false,
    personaChosen: null,
    personaDetails: null,
    hmwOriginal: null,
    hmwRewrites: [],
    hmwChoice: null,
    ideas: {
      phase: "start",
      sketches: [],
      seed: "",
      method: "",
      scamperQuestion: "",
      variants: [],
      votes: {},
    },
    selectedTop3Id: null,
    prototypeImage: null,
    customPrototypeImage: null,
    storyboardPanels: [],
    storyboardFrames: [],
    prototypeGallery: [],
    forma3dGallery: [],
    storyApproved: false,
    feedbackGrid: null,
    testChecklist: null,
    boardPhotos: [],
    activityLogs: [],
    liveTranscript: "",
  };
}

function createStarterWorkshop(): CloudWorkshop {
  const now = new Date().toISOString();
  return {
    id: "ws-cloud-starter",
    title: "设计思维创新工作坊 · 云端示例",
    teamName: "创新实验小组",
    members: "产品设计 · 用户研究 · 工程共创",
    tags: ["Design Thinking", "Cloud"],
    createdAt: now,
    updatedAt: now,
    engine: {
      port: 11434,
      model: "workspacex-cloud",
      lang: "zh",
    },
    steps: [0, 1, 2, 3, 4, 5].map((idx) => createEmptyStep(idx)),
    artifacts: {
      drafts: Array.from({ length: 8 }, () => null),
      saved: Array.from({ length: 8 }, () => null),
    },
    report: {
      markdown: null,
      confirmed: false,
      facts: {},
      source: "cloud-llm",
      fallbackReason: null,
      model: "workspacex-cloud",
      generatedAt: null,
      userEdited: false,
    },
  };
}

export function summarizeWorkshop(ws: CloudWorkshop): CloudWorkshopSummary {
  return {
    id: ws.id,
    title: ws.title,
    teamName: ws.teamName,
    members: ws.members,
    updatedAt: ws.updatedAt,
    confirmedCount: ws.steps.filter((s) => s.confirmed).length,
    reportConfirmed: ws.report.confirmed,
    tags: ws.tags,
  };
}

export function buildStepGuidanceReply(
  stepIndex: number,
  userMessage: string,
  lang: string,
): string {
  const isEn = lang.toLowerCase().startsWith("en");
  const safeIdx = Math.max(0, Math.min(6, stepIndex));
  const stepName = isEn ? STEP_LABELS_EN[safeIdx] : STEP_LABELS_ZH[safeIdx];
  const trimmed = userMessage.trim();

  if (isEn) {
    return [
      `[Step 0${safeIdx + 1} · ${stepName} Facilitator Guidance]`,
      trimmed
        ? `Received your input: "${trimmed}".`
        : `Ready to guide you through Step 0${safeIdx + 1} (${stepName}).`,
      "Suggested next moves:",
      "1. Anchor on a concrete user, scenario, and observable behavior rather than abstract assumptions.",
      "2. Capture 2-3 verifiable facts or quotes into this step's structured fields.",
      "3. Once aligned with your team, confirm this step to unlock the next stage.",
    ].join("\n");
  }

  return [
    `【第 0${safeIdx + 1} 步 · ${stepName} 引导建议】`,
    trimmed
      ? `已收到你的输入：「${trimmed}」。`
      : `已准备好陪你推进第 0${safeIdx + 1} 步（${stepName}）。`,
    "建议接下来的 3 个动作：",
    "1. 聚焦具体的「目标用户 + 真实场景 + 可观察痛点」，避免停留在抽象假设。",
    "2. 将 2–3 条可验证的事实或用户原话整理到本步字段中。",
    "3. 团队达成一致后，点击「确认本步」即可顺畅解锁下一步。",
  ].join("\n");
}

export function buildWorkshopReportMarkdown(ws: CloudWorkshop): string {
  const isEn = (ws.engine?.lang || "zh").toLowerCase().startsWith("en");
  const lines: string[] = isEn
    ? [
        `# ${ws.title}`,
        "",
        `- Team: ${ws.teamName || "Design Thinking Team"}`,
        `- Members: ${ws.members || "Unassigned"}`,
        `- Completed Steps: ${ws.steps.filter((s) => s.confirmed).length} / 6`,
        "",
        "## Design Thinking Process Summary",
      ]
    : [
        `# ${ws.title}`,
        "",
        `- 小组名称：${ws.teamName || "设计思维小组"}`,
        `- 小组成员：${ws.members || "待补充"}`,
        `- 已确认步骤：${ws.steps.filter((s) => s.confirmed).length} / 6`,
        "",
        "## 设计思维全链路复盘",
      ];

  ws.steps.forEach((step, idx) => {
    const label = isEn ? STEP_LABELS_EN[idx] : STEP_LABELS_ZH[idx];
    lines.push("", `### 0${idx + 1} · ${label}`);
    if (step.chosen) {
      lines.push(isEn ? `- Selected Topic: ${step.chosen}` : `- 选定命题：${step.chosen}`);
    }
    if (step.hmwChoice) {
      lines.push(isEn ? `- HMW Challenge: ${step.hmwChoice}` : `- HMW 设计挑战：${step.hmwChoice}`);
    }
    const fieldEntries = Object.entries(step.fields).filter(([, v]) => Boolean(v?.trim()));
    for (const [k, v] of fieldEntries) {
      lines.push(`- ${k}: ${v.trim()}`);
    }
    if (step.notes.length > 0) {
      const latest = step.notes[step.notes.length - 1];
      if (latest?.value) {
        lines.push(isEn ? `- Key Note: ${latest.value}` : `- 核心记录：${latest.value}`);
      }
    }
    if (!step.chosen && !step.hmwChoice && fieldEntries.length === 0 && step.notes.length === 0) {
      lines.push(isEn ? "- Ready for team synthesis." : "- 待补充团队共创记录。");
    }
  });

  return lines.join("\n");
}

class CloudAidtWorkshopStore {
  private workshops = new Map<string, CloudWorkshop>();
  private activeId: string;

  constructor() {
    const starter = createStarterWorkshop();
    this.workshops.set(starter.id, starter);
    this.activeId = starter.id;
  }

  list(): { workshops: CloudWorkshopSummary[]; active: CloudWorkshop } {
    if (this.workshops.size === 0) {
      const starter = createStarterWorkshop();
      this.workshops.set(starter.id, starter);
      this.activeId = starter.id;
    }
    const active = this.workshops.get(this.activeId) ?? Array.from(this.workshops.values())[0]!;
    this.activeId = active.id;
    const summaries = Array.from(this.workshops.values())
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map(summarizeWorkshop);
    return { workshops: summaries, active };
  }

  get(id: string): CloudWorkshop | null {
    const ws = this.workshops.get(id) ?? null;
    if (ws) this.activeId = ws.id;
    return ws;
  }

  create(input: {
    title?: string;
    teamName?: string;
    members?: string;
    tags?: string[];
    lang?: string;
  }): { workshop: CloudWorkshop; workshops: CloudWorkshopSummary[] } {
    const now = new Date().toISOString();
    const id = `ws-cloud-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const ws: CloudWorkshop = {
      id,
      title: input.title?.trim() || `设计思维工作坊 · 第 ${this.workshops.size + 1} 轮`,
      teamName: input.teamName?.trim() || "创新小组",
      members: input.members?.trim() || "",
      tags: Array.isArray(input.tags) ? input.tags.filter((t): t is string => typeof t === "string") : [],
      createdAt: now,
      updatedAt: now,
      engine: {
        port: 11434,
        model: "workspacex-cloud",
        lang: input.lang?.trim() || "zh",
      },
      steps: [0, 1, 2, 3, 4, 5].map((idx) => createEmptyStep(idx)),
      artifacts: {
        drafts: Array.from({ length: 8 }, () => null),
        saved: Array.from({ length: 8 }, () => null),
      },
      report: {
        markdown: null,
        confirmed: false,
        facts: {},
        source: "cloud-llm",
        fallbackReason: null,
        model: "workspacex-cloud",
        generatedAt: null,
        userEdited: false,
      },
    };
    this.workshops.set(ws.id, ws);
    this.activeId = ws.id;
    return { workshop: ws, workshops: this.list().workshops };
  }

  patch(
    id: string,
    patch: {
      title?: string;
      teamName?: string;
      members?: string;
      tags?: string[];
      engine?: Partial<CloudWorkshop["engine"]>;
    },
  ): { workshop: CloudWorkshop; workshops: CloudWorkshopSummary[] } | null {
    const ws = this.workshops.get(id);
    if (!ws) return null;
    if (typeof patch.title === "string" && patch.title.trim()) ws.title = patch.title.trim();
    if (typeof patch.teamName === "string") ws.teamName = patch.teamName.trim();
    if (typeof patch.members === "string") ws.members = patch.members.trim();
    if (Array.isArray(patch.tags)) {
      ws.tags = patch.tags.filter((t): t is string => typeof t === "string");
    }
    if (patch.engine && typeof patch.engine === "object") {
      ws.engine = {
        ...ws.engine,
        ...patch.engine,
      };
    }
    ws.updatedAt = new Date().toISOString();
    return { workshop: ws, workshops: this.list().workshops };
  }

  delete(id: string): { workshops: CloudWorkshopSummary[] } {
    this.workshops.delete(id);
    if (this.workshops.size === 0) {
      const starter = createStarterWorkshop();
      this.workshops.set(starter.id, starter);
      this.activeId = starter.id;
    } else if (this.activeId === id) {
      this.activeId = Array.from(this.workshops.keys())[0]!;
    }
    return { workshops: this.list().workshops };
  }

  enterStep(id: string, stepIndex: number): CloudWorkshop | null {
    const ws = this.workshops.get(id);
    if (!ws) return null;
    const step = ws.steps[stepIndex];
    if (step) {
      // Never force ready=true or canConfirm=true on step entry!
      // Preserve progressive guided disclosure and recompute the true gate.
      recomputeCloudStepGate(stepIndex, step);
    }
    ws.updatedAt = new Date().toISOString();
    return ws;
  }

  addStepMessage(
    id: string,
    stepIndex: number,
    message: string,
    lang?: string,
  ): { workshop: CloudWorkshop; reply: string; aiPowered: boolean } | null {
    const ws = this.workshops.get(id);
    if (!ws) return null;
    const step = ws.steps[stepIndex];
    if (!step) return null;
    const effectiveLang = lang || ws.engine.lang || "zh";
    const trimmed = message.trim();

    if (stepIndex === 0 && trimmed) {
      if (!step.fields["目标用户"]) {
        step.fields["目标用户"] = trimmed.slice(0, 28);
      }
      if (!step.fields["具体场景"]) {
        step.fields["具体场景"] = ws.title;
      }
      step.fields["遇到的问题"] = trimmed;
      if (!step.chosen) {
        step.candidates = buildTailoredCandidates(ws.title, trimmed);
      }
    } else if (stepIndex === 1 && trimmed) {
      if (!step.ready) {
        step.fields["访谈对象"] = trimmed.slice(0, 32);
        step.guideDraft = buildTailoredInterviewGuide(
          ws.title,
          ws.steps[0]?.chosen ?? null,
          trimmed,
        );
        step.guideVersion = Math.max(1, step.guideVersion || 1);
      }
    } else if (stepIndex === 2 && trimmed) {
      if (!step.personaConfirmed) {
        step.fields["典型用户"] = step.fields["典型用户"] || trimmed.slice(0, 28);
        step.fields["核心痛点"] = trimmed;
      } else {
        step.hmwOriginal = trimmed;
        step.hmwRewrites = [
          `我们如何能够让目标用户在「${ws.title}」中更轻松地跨过「${trimmed.slice(0, 24)}」的卡点？`,
          `我们如何能够重新设计「${ws.title}」的关键触点，使「${trimmed.slice(0, 24)}」不再成为障碍？`,
          `我们如何能够用最低成本的透明引导，帮助用户在「${ws.title}」中自信完成任务？`,
        ];
      }
    } else if (stepIndex === 3 && trimmed) {
      step.ideas.sketches = [...(step.ideas.sketches || []), trimmed];
      if (step.ideas.phase === "start") {
        step.ideas.phase = "sketch";
      }
    } else if (stepIndex === 4 && trimmed) {
      if (!step.fields["原型用途"]) {
        step.fields["原型用途"] = trimmed.slice(0, 40);
      }
      step.fields["展示图说明"] = trimmed;
    } else if (stepIndex === 5 && trimmed) {
      if (!step.fields["测试目标"]) {
        step.fields["测试目标"] = trimmed;
      } else {
        step.fields["测试发现"] = trimmed;
        step.fields["现场反馈"] = trimmed;
        step.feedbackGrid = {
          positive: `用户认可「${ws.title}」的核心引导方向`,
          negative: `实测发现需优化：${trimmed.slice(0, 48)}`,
          question: "如何进一步减少首次上手的认知负担？",
          newIdea: "增加一步一引导与即时视觉反馈",
        };
      }
    }

    const reply = buildStepGuidanceReply(stepIndex, message, effectiveLang);
    step.notes.push({
      value: message,
      reply,
      aiPowered: true,
      timestamp: new Date().toISOString(),
    });
    recomputeCloudStepGate(stepIndex, step);
    ws.updatedAt = new Date().toISOString();
    return { workshop: ws, reply, aiPowered: true };
  }

  applyStepAction(
    id: string,
    stepIndex: number,
    payload: Record<string, unknown>,
  ): CloudWorkshop | null {
    const ws = this.workshops.get(id);
    if (!ws) return null;
    const step = ws.steps[stepIndex];
    if (!step) return null;

    const action = typeof payload.action === "string" ? payload.action : "";
    if (action === "confirm_step") {
      recomputeCloudStepGate(stepIndex, step);
      if (step.canConfirm) {
        const wasConfirmed = step.confirmed;
        step.confirmed = true;
        step.needsReview = false;
        if (wasConfirmed) {
          for (let j = stepIndex + 1; j < ws.steps.length; j += 1) {
            if (ws.steps[j]?.confirmed) {
              ws.steps[j]!.needsReview = true;
              ws.steps[j]!.confirmed = false;
            }
          }
        }
        if (Array.isArray(payload.artifacts)) {
          for (const item of payload.artifacts) {
            if (item && typeof item === "object" && "index" in item && "html" in item) {
              const idx = Number((item as { index: unknown }).index);
              const html = String((item as { html: unknown }).html ?? "");
              if (Number.isInteger(idx) && idx >= 0 && idx < ws.artifacts.saved.length) {
                ws.artifacts.saved[idx] = html;
              }
            }
          }
        }
      }
    } else if (action === "choose_topic") {
      const idx = Number(payload.index ?? 0);
      if (step.candidates && step.candidates[idx]) {
        step.chosen = step.candidates[idx]!;
        step.ready = true;
      }
    } else if (action === "rechoose_topic") {
      step.chosen = null;
      step.ready = false;
      step.confirmed = false;
    } else if (action === "regenerate_candidates") {
      const feedback = typeof payload.feedback === "string" ? payload.feedback : "";
      step.candidates = buildTailoredCandidates(
        ws.title,
        feedback || step.fields["遇到的问题"] || ws.title,
      );
      step.chosen = null;
      step.ready = false;
    } else if (action === "confirm_guide") {
      step.ready = true;
      if (step.interviews.length === 0) {
        const firstId = `int-${Date.now().toString(36)}-1`;
        step.interviews.push({
          id: firstId,
          index: 1,
          interviewee: step.fields["访谈对象"] || "受访者 1",
          transcript: "",
          quoteOptions: [],
          selectedQuote: "",
          context: "",
          behavior: "",
          photoDataUrl: null,
          createdAt: new Date().toISOString(),
        });
        step.activeInterviewId = firstId;
      }
    } else if (action === "regenerate_interview_guide") {
      const feedback = typeof payload.feedback === "string" ? payload.feedback : "";
      step.guideVersion = (step.guideVersion || 1) + 1;
      step.guideDraft = buildTailoredInterviewGuide(
        ws.title,
        ws.steps[0]?.chosen ?? null,
        feedback || step.fields["访谈对象"] || ws.title,
      );
      step.ready = false;
    } else if (action === "add_interview") {
      const nextIdx = step.interviews.length + 1;
      const newId = `int-${Date.now().toString(36)}-${nextIdx}`;
      step.interviews.push({
        id: newId,
        index: nextIdx,
        interviewee: `受访者 ${nextIdx}`,
        transcript: "",
        quoteOptions: [],
        selectedQuote: "",
        context: "",
        behavior: "",
        photoDataUrl: null,
        createdAt: new Date().toISOString(),
      });
      step.activeInterviewId = newId;
    } else if (action === "select_interview" && typeof payload.interviewId === "string") {
      if (step.interviews.some((r) => r.id === payload.interviewId)) {
        step.activeInterviewId = payload.interviewId;
      }
    } else if (action === "update_interview_meta" && typeof payload.interviewId === "string") {
      const rec = step.interviews.find((r) => r.id === payload.interviewId);
      if (rec && typeof payload.interviewee === "string" && payload.interviewee.trim()) {
        rec.interviewee = payload.interviewee.trim();
      }
    } else if (action === "delete_interview" && typeof payload.interviewId === "string") {
      step.interviews = step.interviews.filter((r) => r.id !== payload.interviewId);
      step.activeInterviewId = step.interviews[0]?.id ?? null;
    } else if (action === "save_interview_transcript") {
      const targetId =
        (typeof payload.interviewId === "string" && payload.interviewId) ||
        step.activeInterviewId ||
        step.interviews[0]?.id;
      const rec = step.interviews.find((r) => r.id === targetId);
      if (rec) {
        if (typeof payload.transcript === "string") rec.transcript = payload.transcript;
        if (typeof payload.interviewee === "string" && payload.interviewee.trim()) {
          rec.interviewee = payload.interviewee.trim();
        }
      }
    } else if (action === "save_discovery_card") {
      const targetId = step.activeInterviewId || step.interviews[0]?.id;
      let rec = step.interviews.find((r) => r.id === targetId);
      if (!rec) {
        const newId = `int-${Date.now().toString(36)}-1`;
        rec = {
          id: newId,
          index: 1,
          interviewee:
            (typeof payload.interviewee === "string" && payload.interviewee.trim()) ||
            "受访者 1",
          transcript: "",
          quoteOptions: [],
          selectedQuote: "",
          context: "",
          behavior: "",
          photoDataUrl: null,
          createdAt: new Date().toISOString(),
        };
        step.interviews.push(rec);
        step.activeInterviewId = newId;
      }
      if (typeof payload.interviewee === "string" && payload.interviewee.trim()) {
        rec.interviewee = payload.interviewee.trim();
      }
      if (typeof payload.quote === "string") {
        rec.selectedQuote = payload.quote.trim();
        step.fields["一句原话"] = rec.selectedQuote;
      }
      if (typeof payload.observation === "string") {
        rec.behavior = payload.observation.trim();
        rec.context = rec.behavior;
        step.fields["观察到的行为"] = rec.behavior;
        step.fields["当时情境"] = rec.behavior;
      }
      if (typeof payload.transcript === "string" && payload.transcript.trim()) {
        rec.transcript = payload.transcript.trim();
      }
    } else if (action === "upload_discovery_photo" && typeof payload.dataUrl === "string") {
      step.discoveryPhoto = payload.dataUrl;
      const rec = step.interviews.find((r) => r.id === step.activeInterviewId) || step.interviews[0];
      if (rec) rec.photoDataUrl = payload.dataUrl;
    } else if (action === "delete_discovery_photo") {
      step.discoveryPhoto = null;
      const rec = step.interviews.find((r) => r.id === step.activeInterviewId) || step.interviews[0];
      if (rec) rec.photoDataUrl = null;
    } else if (action === "generate_personas" || action === "synthesize_personas") {
      if (step.confirmed) throw new PersonaActionError(409, "STEP_CONFIRMED", "本步成果已确认，请先返回修改。");
      if (stepIndex !== 2) throw new PersonaActionError(400, "INVALID_PERSONA_STEP", "请在第 03 步生成画像。");
      synthesizePersonas(ws, payload);
    } else if (action === "confirm_personas" || action === "confirm_personas_stage") {
      if (!step.personaCandidates?.length) {
        throw new PersonaActionError(422, "PERSONAS_REQUIRED", "请先生成用户画像，再确认。");
      }
      step.personaConfirmed = true;
    } else if (action === "reopen_personas_stage") {
      step.confirmed = false;
      step.personaConfirmed = false;
      step.hmwChoice = null;
    } else if (action.includes("persona")) {
      throw new PersonaActionError(422, "UNSUPPORTED_PERSONA_ACTION", "网页版暂不支持此画像操作，已有画像未改变。");
    } else if (action === "choose_hmw") {
      const idx = Number(payload.index ?? 0);
      const input = payload.text ?? payload.hmw;
      const custom = typeof input === "string" ? input.trim() : "";
      step.hmwChoice = custom || step.hmwRewrites[idx] || step.hmwOriginal || null;
      if (step.hmwChoice) {
        step.fields["HMW问题"] = step.hmwChoice;
      }
    } else if (action === "select_top3_idea") {
      const ideaId = typeof payload.ideaId === "string" ? payload.ideaId.trim() : "idea-1";
      step.selectedTop3Id = ideaId || "idea-1";
      step.ideas.phase = "ready";
    } else if (action === "save_storyboard") {
      const frames = Array.isArray(payload.frames)
        ? (payload.frames as Array<{ title: string; desc: string; dataUrl?: string }>)
        : [
            {
              title: "场景 1 · 触发痛点",
              desc: `用户在「${ws.title}」遇到关键阻碍`,
              dataUrl: "data:image/svg+xml;base64,PHN2Zy8+",
            },
          ];
      step.storyboardFrames = frames;
      step.storyApproved = true;
      step.fields["原型用途"] = step.fields["原型用途"] || `验证「${ws.title}」核心流程`;
      step.fields["展示图说明"] = step.fields["展示图说明"] || "已完成分镜原型展示板";
    } else if (action === "save_feedback_grid" && payload.feedbackGrid && typeof payload.feedbackGrid === "object") {
      const g = payload.feedbackGrid as {
        positive?: string;
        negative?: string;
        question?: string;
        newIdea?: string;
      };
      step.feedbackGrid = {
        positive: String(g.positive || ""),
        negative: String(g.negative || ""),
        question: String(g.question || ""),
        newIdea: String(g.newIdea || ""),
      };
      step.fields["测试发现"] = step.feedbackGrid.negative || step.feedbackGrid.positive;
    } else if (action === "sync_artifacts" && Array.isArray(payload.artifacts)) {
      for (const item of payload.artifacts) {
        if (item && typeof item === "object" && "index" in item && "html" in item) {
          const idx = Number((item as { index: unknown }).index);
          const html = String((item as { html: unknown }).html ?? "");
          if (Number.isInteger(idx) && idx >= 0 && idx < ws.artifacts.drafts.length) {
            ws.artifacts.drafts[idx] = html;
            // The persona preview and export both prefer the saved 3-1 card.
            if (stepIndex === 2 && idx === 3) ws.artifacts.saved[idx] = html;
          }
        }
      }
    } else if (action === "save_fields" && payload.fields && typeof payload.fields === "object") {
      step.fields = { ...step.fields, ...(payload.fields as Record<string, string>) };
    } else if (action === "upload_board_photo" && typeof payload.dataUrl === "string") {
      step.boardPhotos.push({
        id: `photo-${Date.now().toString(36)}`,
        dataUrl: payload.dataUrl,
        name: typeof payload.name === "string" ? payload.name : "board-photo.png",
        uploadedAt: new Date().toISOString(),
      });
    } else if (action === "delete_board_photo" && typeof payload.photoId === "string") {
      step.boardPhotos = step.boardPhotos.filter((p) => p.id !== payload.photoId);
    } else if (action === "save_activity_transcript" && typeof payload.transcript === "string") {
      step.liveTranscript = payload.transcript;
    }

    if (payload.fields && typeof payload.fields === "object" && action !== "save_fields") {
      step.fields = { ...step.fields, ...(payload.fields as Record<string, string>) };
    }

    recomputeCloudStepGate(stepIndex, step);
    ws.updatedAt = new Date().toISOString();
    return ws;
  }

  saveArtifact(id: string, artifactIdx: number, html: string): { workshop: CloudWorkshop; ownerStep: number } | null {
    const ws = this.workshops.get(id);
    if (!ws) return null;
    if (artifactIdx >= 0 && artifactIdx < ws.artifacts.saved.length) {
      ws.artifacts.saved[artifactIdx] = html;
    }
    ws.updatedAt = new Date().toISOString();
    return { workshop: ws, ownerStep: Math.max(0, Math.min(5, artifactIdx)) };
  }

  updateReport(
    id: string,
    payload: { markdown?: string; confirmed?: boolean; facts?: Record<string, string> },
  ): CloudWorkshop | null {
    const ws = this.workshops.get(id);
    if (!ws) return null;
    if (typeof payload.markdown === "string") {
      ws.report.markdown = payload.markdown;
      ws.report.userEdited = true;
    }
    if (typeof payload.confirmed === "boolean") {
      ws.report.confirmed = payload.confirmed;
    }
    if (payload.facts && typeof payload.facts === "object") {
      ws.report.facts = { ...ws.report.facts, ...payload.facts };
    }
    ws.updatedAt = new Date().toISOString();
    return ws;
  }

  generateReport(id: string): CloudWorkshop | null {
    const ws = this.workshops.get(id);
    if (!ws) return null;
    ws.report.markdown = buildWorkshopReportMarkdown(ws);
    ws.report.source = "cloud-llm";
    ws.report.model = "workspacex-cloud";
    ws.report.generatedAt = new Date().toISOString();
    ws.report.userEdited = false;
    ws.updatedAt = ws.report.generatedAt;
    return ws;
  }
}

const globalForAidt = globalThis as unknown as { __wsxCloudAidtStore?: CloudAidtWorkshopStore };

export function getCloudAidtStore(): CloudAidtWorkshopStore {
  if (!globalForAidt.__wsxCloudAidtStore) {
    globalForAidt.__wsxCloudAidtStore = new CloudAidtWorkshopStore();
  }
  return globalForAidt.__wsxCloudAidtStore;
}
