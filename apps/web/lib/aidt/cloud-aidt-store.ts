/**
 * Cloud Web AIDT Studio store and Design Thinking Academy curriculum provider.
 *
 * Used by `apps/web/app/_aidt/api/[[...path]]/route.ts` when AIDT Studio runs in
 * standard cloud browsers (e.g. devapp.boardx.us/aidt) without a local Rust
 * `aidt-engine` sidecar. In Desktop mode, `workspacex-core` intercepts
 * `/_aidt/api/*` before Next.js is reached.
 */

import { legacyInterviewEvidence } from "../../../aidt-studio/web/legacyInterview";
import { buildTailoredCandidates, captureTopic, saveGrid } from "./cloud-workshop-input";
import { draftInterview, regenerateInterviewGuide } from "./cloud-interview-guide";
import { archiveDiscussion } from "./cloud-activity";
import { applyIdeaAction, type CloudIdeaCard } from "./cloud-ideas";
import { CloudActionError, synthesizePersonas } from "./cloud-personas";
import { applyPrototypeAction, type AidtPrototypeImage, type PrototypeModel, type StoryboardDeck, type StoryboardFrame } from "./cloud-prototype";

export interface CloudStepNote {
  value: string;
  reply: string;
  aiPowered: boolean;
  timestamp: string;
}

export interface CloudIdeasFlow {
  requiresVoteNotes?: boolean;
  selected?: string;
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
  interviewTranscript?: string;
  interviewQuotes?: string[];
  interviews: CloudInterviewRecord[];
  activePersonaId?: string;
  personaPhoto?: string | null;
  personaCandidates?: Array<{
    photoDataUrl?: string | null;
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
  top3Cards?: CloudIdeaCard[];
  top3CombinedPhoto?: { dataUrl: string; name: string };
  selectedTop3Id?: string | null;
  prototypeImage: number | null;
  customPrototypeImage: string | null;
  storyboardPanels: Array<{ title: string; desc: string }>;
  storyboardFrames?: StoryboardFrame[];
  storyboardGallery?: StoryboardDeck[];
  activeStoryboardId?: string;
  prototypeScenario?: string;
  prototypeStyle?: string;
  prototypeGallery?: AidtPrototypeImage[];
  selectedPrototypeId?: string;
  forma3dGallery?: PrototypeModel[];
  selectedForma3dId?: string;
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
    photoIds?: string[];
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
  confirmedAt?: string;
  archived?: boolean;
  needsReview?: boolean;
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

const ARTIFACT_OWNER = [0, 1, 1, 2, 2, 3, 4, 5, 5, 5] as const;
const STEP_LABELS_ZH = ["理解", "共情", "定义", "创意", "原型", "测试", "项目报告"] as const;
const STEP_LABELS_EN = ["Understand", "Empathize", "Define", "Ideate", "Prototype", "Test", "Report"] as const;

// The first 2-2 card also reads these legacy fields. Never mix another
// participant's quote or photograph into an empty first card.
function syncFirstInterview(step: CloudStepState) {
  const first = step.interviews[0];
  step.fields["一句原话"] = first?.selectedQuote || "";
  step.fields["观察到的行为"] = first?.behavior || first?.context || "";
  step.fields["当时情境"] = first?.context || first?.behavior || "";
  step.discoveryPhoto = first?.photoDataUrl || null;
}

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

  // Step 06 requires a goal, observed feedback and an explicit iteration decision.
  const hasGoal = Boolean(step.fields["测试目标"]?.trim());
  const hasFeedback = step.feedbackGrid && Object.values(step.feedbackGrid).some(v => v?.trim());
  const improvements = step.fields["本轮改进"]?.trim() || step.fields["优先改进项"]?.trim();
  step.ready = hasGoal;
  step.canConfirm = Boolean(hasGoal && hasFeedback && improvements);
}

function reopenReportAfterTestEdit(ws: CloudWorkshop) {
  if (!ws.report?.markdown?.trim()) return;
  ws.report.confirmed = false;
  delete ws.report.confirmedAt;
  ws.report.archived = false;
  ws.report.needsReview = true;
}

// Compare the inputs of the test chapter, not the transient task flags or
// rendered card HTML. Replaying an unchanged save must not unarchive a report.
export function captureTestEvidence(ws: CloudWorkshop, stepIndex: number) {
  if (stepIndex !== 5 || !ws.report?.markdown?.trim()) return () => {};
  const step = ws.steps[5]!;
  const snapshot = () => {
    const fields = step.fields;
    const grid = step.feedbackGrid;
    const quadrants = [grid?.positive, grid?.negative, grid?.question, grid?.newIdea].map(v => v?.trim() || "");
    return JSON.stringify([
      fields["测试目标"]?.trim() || "",
      fields["本轮改进"]?.trim() || fields["优先改进项"]?.trim() || "",
      fields["测试计时"]?.trim() || "", fields["迭代分工"]?.trim() || "",
      ...quadrants,
      // Grid summaries are derived and formatted differently by the desktop engine.
      quadrants.some(Boolean) ? "" : fields["现场反馈"]?.trim() || fields["测试发现"]?.trim() || "",
      (step.boardPhotos || []).map(photo => photo.id),
    ]);
  };
  const before = snapshot();
  return () => {
    if (before !== snapshot()) reopenReportAfterTestEdit(ws);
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
      requiresVoteNotes: _stepIndex === 3,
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

export function createStarterWorkshop(): CloudWorkshop {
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
      drafts: Array.from({ length: ARTIFACT_OWNER.length }, () => null),
      saved: Array.from({ length: ARTIFACT_OWNER.length }, () => null),
    },
    report: {
      markdown: null,
      confirmed: false,
      facts: {},
      source: "template-fast",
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

export function buildWorkshopReportMarkdown(ws: CloudWorkshop, version = ws.report.generatedAt || ws.updatedAt): string {
  const isEn = (ws.engine?.lang || "zh").toLowerCase().startsWith("en");
  const lines: string[] = isEn
    ? [
        `# ${ws.title}`,
        "",
        `- Team: ${ws.teamName || "Design Thinking Team"}`,
        `- Members: ${ws.members || "Unassigned"}`,
        `- Report version: ${version}`,
        `- Confirmed design activities: ${ws.steps.filter((s) => s.confirmed).length} / 6`,
        "",
        "## Design Thinking Process Summary",
      ]
    : [
        `# ${ws.title}`,
        "",
        `- 小组名称：${ws.teamName || "设计思维小组"}`,
        `- 小组成员：${ws.members || "待补充"}`,
        `- 报告版本：${version}`,
        `- 已确认设计环节：${ws.steps.filter((s) => s.confirmed).length} / 6`,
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
    const participants = idx === 1 ? step.interviews : [];
    const fieldEntries = Object.entries(step.fields).filter(([key, v]) =>
      Boolean(v?.trim()) && !(participants.length && ["一句原话", "当时情境", "观察到的行为"].includes(key)));
    const seen = new Set([step.chosen, step.hmwChoice]);
    for (const [k, v] of fieldEntries) {
      if (seen.has(v.trim())) continue;
      if (idx === 5 && step.feedbackGrid) {
        if (k === "现场反馈" && Object.values(step.feedbackGrid).some(Boolean)) continue;
        if (k === "测试发现" && v.trim() === step.feedbackGrid.negative?.trim()) continue;
      }
      lines.push(`- ${k}: ${v.trim()}`);
      seen.add(v.trim());
    }
    if (idx === 5 && step.feedbackGrid) {
      const grid = step.feedbackGrid;
      const labels = isEn ? ["Worked well", "Friction", "Questions", "Ideas"] : ["有效亮点", "操作卡点", "用户疑问", "新点子"];
      [grid.positive, grid.negative, grid.question, grid.newIdea].forEach((value, i) => {
        if (value?.trim()) lines.push(`- ${labels[i]}: ${value.trim()}`);
      });
    }
    for (const participant of participants) {
      const observation = participant.behavior || participant.context;
      if (!participant.selectedQuote && !observation) continue;
      lines.push(`- ${isEn ? "Interviewee" : "受访者"}: ${participant.interviewee}`);
      if (participant.selectedQuote) lines.push(`  - ${isEn ? "Quote" : "一句原话"}: ${participant.selectedQuote}`);
      if (observation) lines.push(`  - ${isEn ? "Observation" : "观察到的行为"}: ${observation}`);
    }
    if (!fieldEntries.length && !participants.length && step.notes.length > 0) {
      const latest = step.notes[step.notes.length - 1];
      if (latest?.value) {
        lines.push(isEn ? `- Key Note: ${latest.value}` : `- 核心记录：${latest.value}`);
      }
    }
    if (!step.chosen && !step.hmwChoice && !participants.length && fieldEntries.length === 0 && step.notes.length === 0) {
      lines.push(isEn ? "- Ready for team synthesis." : "- 待补充团队共创记录。");
    }
  });

  if (Object.keys(ws.report.facts).length) lines.push("", isEn ? "## Additional evidence" : "## 补充资料");
  for (const [id, value] of Object.entries(ws.report.facts)) {
    lines.push(`- ${id}: ${value}`);
  }
  return lines.join("\n");
}

export class CloudAidtWorkshopStore {
  private workshops = new Map<string, CloudWorkshop>();
  private activeId: string;

  constructor(
    starter = createStarterWorkshop(),
    private readonly cleanArtifact: (html: string) => string = (html) => html,
  ) {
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
        drafts: Array.from({ length: ARTIFACT_OWNER.length }, () => null),
        saved: Array.from({ length: ARTIFACT_OWNER.length }, () => null),
      },
      report: {
        markdown: null,
        confirmed: false,
        facts: {},
        source: "template-fast",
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
    const checkReport = captureTestEvidence(ws, stepIndex);

    let prompt = "";
    if (stepIndex === 0 && trimmed && !step.confirmed) {
      const topic = captureTopic(step, trimmed, effectiveLang.startsWith("en"));
      prompt = topic.prompt;
      step.candidates = topic.brief ? buildTailoredCandidates(step.fields) : null;
    } else if (stepIndex === 1 && trimmed) {
      prompt = draftInterview(ws, trimmed, effectiveLang.startsWith("en")) ?? "";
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
    } else if (stepIndex === 5 && trimmed && !step.confirmed) {
      if (!step.fields["测试目标"]?.trim()) {
        step.fields["测试目标"] = trimmed.replace(/^(?:测试目标|testing goal)\s*[:：]\s*/i, "");
      } else if (/^(?:本轮改进|优先改进项|key improvements)\s*[:：]/i.test(trimmed)) {
        const value = trimmed.slice(trimmed.search(/[:：]/) + 1).trim();
        if (value) step.fields["本轮改进"] = step.fields["优先改进项"] = value;
      } else {
        const observation = trimmed.replace(/^(?:现场反馈|live feedback)\s*[:：]\s*/i, "");
        step.fields["测试发现"] = observation;
        step.fields["现场反馈"] = observation;
        // Free-form observations are unclassified. Never invent endorsements or questions.
        step.feedbackGrid ??= { positive: "", negative: "", question: "", newIdea: "" };
      }
    }

    checkReport();
    const reply = prompt || (effectiveLang.startsWith("en") ? buildStepGuidanceReply(stepIndex, message, effectiveLang) : [
      step.chosen ? "已记录自拟命题，请核对右侧问题方向卡。" : `已收到「${trimmed}」。请比较三个方向，选择一个能在现场观察和验证的命题。`,
      step.ready ? "请在当前受访者的发现卡中核对原话和观察。" : "请核对访谈提纲，确认后上传录音或录入访谈记录。",
      step.personaConfirmed ? "请选择一个改写版本，或保留自己的问题原稿。" : "请用访谈证据检查画像中的假设。",
      "已记下点子。小组投票后，请按顺序填写三个候选方案。",
      "已记录原型说明。请上传原型图，并在确认前核对版本。",
      step.canConfirm ? "请核对测试发现和优先改进项。" : "请记录观察到的行为、问题和改进建议，再保存四象限。",
    ][stepIndex] ?? buildStepGuidanceReply(stepIndex, message, effectiveLang));
    step.notes.push({
      value: message,
      reply,
      aiPowered: false,
      timestamp: new Date().toISOString(),
    });
    recomputeCloudStepGate(stepIndex, step);
    ws.updatedAt = new Date().toISOString();
    return { workshop: ws, reply, aiPowered: false };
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
    // Older Step 02 workshops may only have step-level interview evidence.
    if (stepIndex === 1) step.interviews ??= [];
    const checkReport = captureTestEvidence(ws, stepIndex);
    const interviewId = payload.interviewId ?? step.activeInterviewId ?? step.interviews[0]?.id;
    const interview = step.interviews.find(r => r.id === interviewId);
    if (payload.interviewId !== undefined && !interview &&
        ["select_interview", "update_interview_meta", "delete_interview", "save_discovery_card",
          "save_interview_transcript", "upload_discovery_photo", "delete_discovery_photo"].includes(action)) {
      throw new CloudActionError(404, "INTERVIEW_NOT_FOUND", "原受访者已不存在，请检查访谈对象。");
    }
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
              if (Number.isInteger(idx) && ARTIFACT_OWNER[idx] === stepIndex) {
                ws.artifacts.saved[idx] = this.cleanArtifact(html);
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
      step.candidates = step.fields["遇到的问题"] ? buildTailoredCandidates(step.fields, feedback, true) : null;
      step.chosen = null;
      step.ready = false;
    } else if (action === "confirm_guide") {
      step.ready = true;
      if (step.interviews.length === 0) {
        const firstId = step.activeInterviewId?.trim() || `int-${crypto.randomUUID()}`;
        step.interviews.push({
          id: firstId,
          index: 1,
          interviewee: step.fields["访谈对象"]?.trim() && step.fields["访谈对象"].trim() !== ws.steps[0]?.fields["目标用户"]?.trim()
            ? step.fields["访谈对象"].trim() : (ws.engine.lang === "en" ? "Participant 01" : "受访者 01"),
          ...legacyInterviewEvidence(step),
          photoDataUrl: step.discoveryPhoto || null,
          createdAt: new Date().toISOString(),
        });
        step.activeInterviewId = firstId;
      }
    } else if (action === "regenerate_interview_guide") {
      const feedback = typeof payload.feedback === "string" ? payload.feedback.trim().replace(/\s+/g, " ") : "";
      if (stepIndex !== 1 || step.confirmed) {
        throw new CloudActionError(422, "GUIDE_LOCKED", "请在未完成的共情步骤中重新生成访谈问题。");
      }
      if (!regenerateInterviewGuide(ws, ws.engine.lang === "en", feedback)) {
        throw new CloudActionError(422, "UNCHANGED_GUIDE", "当前提纲已包含这条提示，请补充新的追问方向。");
      }
    } else if (action === "add_interview") {
      const nextIdx = step.interviews.length + 1;
      const newId = `int-${crypto.randomUUID()}`;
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
      if (step.activeInterviewId === payload.interviewId) step.activeInterviewId = step.interviews[0]?.id ?? null;
      syncFirstInterview(step);
      if (!hasCompletedDiscoveryCard(step)) step.confirmed = false;
    } else if (action === "save_interview_transcript") {
      const rec = interview;
      if (rec) {
        if (typeof payload.transcript === "string") rec.transcript = payload.transcript;
        if (typeof payload.interviewee === "string" && payload.interviewee.trim()) {
          rec.interviewee = payload.interviewee.trim();
        }
      }
    } else if (action === "save_discovery_card") {
      let rec = interview;
      if (!rec) {
        const newId = `int-${crypto.randomUUID()}`;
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
      }
      if (typeof payload.observation === "string") {
        rec.behavior = payload.observation.trim();
        rec.context = rec.behavior;
      }
      if (typeof payload.transcript === "string" && payload.transcript.trim()) {
        rec.transcript = payload.transcript.trim();
      }
      syncFirstInterview(step);
    } else if (action === "upload_discovery_photo" || action === "delete_discovery_photo") {
      const photo = action === "delete_discovery_photo" ? null : payload.dataUrl;
      if (photo !== null && typeof photo !== "string") {
        throw new CloudActionError(400, "INVALID_DISCOVERY_PHOTO", "请检查访谈照片。");
      }
      if (interview) {
        interview.photoDataUrl = photo;
        syncFirstInterview(step);
      } else step.discoveryPhoto = photo;
    } else if (action === "generate_personas" || action === "synthesize_personas") {
      if (step.confirmed) throw new CloudActionError(409, "STEP_CONFIRMED", "本步成果已确认，请先返回修改。");
      if (stepIndex !== 2) throw new CloudActionError(400, "INVALID_PERSONA_STEP", "请在第 03 步生成画像。");
      synthesizePersonas(ws, payload);
    } else if (action === "upload_persona_photo" || action === "delete_persona_photo") {
      const person = step.personaCandidates?.find(p => p.id === payload.personaId);
      if (stepIndex !== 2 || !person || !payload.personaId || step.confirmed) {
        throw new CloudActionError(422, "INVALID_PERSONA", "请检查要修改的画像和步骤。");
      }
      const image = action === "delete_persona_photo" ? null : payload.dataUrl;
      if (action === "upload_persona_photo" && (typeof image !== "string" || image.length > 2_000_000 ||
          !/^data:image\/(?:png|jpeg|webp);base64,[a-zA-Z0-9+/]+={0,2}$/.test(image))) {
        throw new CloudActionError(422, "INVALID_PERSONA_PHOTO", "请上传较小的 JPG、PNG 或 WebP 图片。");
      }
      person.photoDataUrl = typeof image === "string" ? image : null;
      if (step.activePersonaId === person.id) step.personaPhoto = person.photoDataUrl;
    } else if (action === "confirm_personas" || action === "confirm_personas_stage") {
      if (!step.personaCandidates?.length) {
        throw new CloudActionError(422, "PERSONAS_REQUIRED", "请先生成用户画像，再确认。");
      }
      step.personaConfirmed = true;
    } else if (action === "reopen_personas_stage") {
      step.confirmed = false;
      step.personaConfirmed = false;
      step.hmwChoice = null;
    } else if (action.includes("persona")) {
      throw new CloudActionError(422, "UNSUPPORTED_PERSONA_ACTION", "网页版暂不支持此画像操作，已有画像未改变。");
    } else if (action === "choose_hmw") {
      const idx = Number(payload.index ?? 0);
      const input = payload.text ?? payload.hmw;
      const custom = typeof input === "string" ? input.trim() : "";
      step.hmwChoice = custom || step.hmwRewrites[idx] || step.hmwOriginal || null;
      if (step.hmwChoice) {
        step.fields["HMW问题"] = step.hmwChoice;
      }
    } else if (action === "summarize_activity") {
      archiveDiscussion(step, payload, ws.engine.lang === "en");
      if (stepIndex === 1 && typeof payload.transcript === "string") {
        draftInterview(ws, payload.transcript, ws.engine.lang === "en", true);
      }
    } else if (action === "upload_top3_combined_photo" || action === "upload_top3_photo" ||
      action === "generate_top3_idea_cards" || action === "select_top3_idea_card") {
      applyIdeaAction(ws, stepIndex, payload);
    } else if (action === "select_top3_idea") {
      applyIdeaAction(ws, stepIndex, { ...payload, cardId: payload.ideaId });
    } else if (action.includes("prototype") || action.includes("storyboard") || action === "select_forma_version" || (stepIndex === 4 && action === "update_field")) {
      applyPrototypeAction(ws, stepIndex, action, payload);
    } else if (stepIndex === 5 && action === "update_field") {
      if (step.confirmed) throw new CloudActionError(409, "STEP_CONFIRMED", "本步成果已确认。");
      if (payload.key !== "测试目标" || typeof payload.value !== "string" || !payload.value.trim()) {
        throw new CloudActionError(422, "INVALID_TEST_GOAL", "请填写测试目标。");
      }
      step.fields["测试目标"] = payload.value.trim();
    } else if (action === "save_feedback_grid") {
      if (stepIndex !== 5) throw new CloudActionError(400, "INVALID_TEST_STEP", "请在测试步骤填写反馈。");
      if (step.confirmed) throw new CloudActionError(409, "STEP_CONFIRMED", "本步成果已确认。");
      const goal = typeof payload.testGoal === "string" ? payload.testGoal.trim() : step.fields["测试目标"]?.trim();
      if (!goal) throw new CloudActionError(422, "INVALID_TEST_GOAL", "请先保存测试目标。");
      saveGrid(step, payload);
      step.fields["测试目标"] = goal;
    } else if (action === "sync_artifacts" && Array.isArray(payload.artifacts)) {
      for (const item of payload.artifacts) {
        if (item && typeof item === "object" && "index" in item && "html" in item) {
          const idx = Number((item as { index: unknown }).index);
          const html = String((item as { html: unknown }).html ?? "");
          if (Number.isInteger(idx) && ARTIFACT_OWNER[idx] === stepIndex) {
            const cleaned = this.cleanArtifact(html);
            ws.artifacts.drafts[idx] = cleaned;
            // Studio renders and exports the saved card after each explicit sync.
            ws.artifacts.saved[idx] = cleaned;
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

    checkReport();
    recomputeCloudStepGate(stepIndex, step);
    ws.updatedAt = new Date().toISOString();
    return ws;
  }

  saveArtifact(id: string, artifactIdx: number, html: string, improvements?: string): { workshop: CloudWorkshop; ownerStep: number } | null {
    const ws = this.workshops.get(id);
    if (!ws) return null;
    if (ARTIFACT_OWNER[artifactIdx] === undefined) return null;
    const cleaned = this.cleanArtifact(html);
    if (ARTIFACT_OWNER[artifactIdx] === 5) {
      const previous = ws.artifacts.saved[artifactIdx] ?? ws.artifacts.drafts[artifactIdx];
      const step = ws.steps[5]!;
      const decision = artifactIdx === 9 && cleaned ? improvements?.trim() : undefined;
      if (cleaned !== previous || (decision !== undefined && decision !== step.fields["本轮改进"])) {
        if (decision !== undefined) step.fields["本轮改进"] = step.fields["优先改进项"] = decision;
        step.confirmed = false;
        recomputeCloudStepGate(5, step);
        reopenReportAfterTestEdit(ws);
      }
      ws.artifacts.drafts[artifactIdx] = cleaned;
    }
    // The 2-1 preview reads drafts first, including on the next confirmation.
    if (artifactIdx === 1) ws.artifacts.drafts[artifactIdx] = cleaned;
    ws.artifacts.saved[artifactIdx] = cleaned;
    ws.updatedAt = new Date().toISOString();
    return { workshop: ws, ownerStep: ARTIFACT_OWNER[artifactIdx] ?? 0 };
  }

  updateReport(
    id: string,
    payload: { markdown?: string; confirmed?: boolean; archived?: boolean; facts?: Record<string, string> },
  ): CloudWorkshop | null {
    const ws = this.workshops.get(id);
    if (!ws) return null;
    if (typeof payload.markdown === "string" && ws.report.markdown !== payload.markdown) {
      ws.report.userEdited = true;
      ws.report.markdown = payload.markdown;
      ws.report.confirmed = false;
      ws.report.archived = false;
      ws.report.needsReview = false;
    }
    if (typeof payload.confirmed === "boolean" || typeof payload.archived === "boolean") {
      // Only pre-existing confirmed snapshots imply archive when the flag is absent.
      const wasArchived = ws.report.confirmed && ws.report.archived !== false;
      const wasConfirmed = ws.report.confirmed;
      ws.report.confirmed = (payload.confirmed ?? ws.report.confirmed) && Boolean(ws.report.markdown?.trim());
      if (ws.report.confirmed && !wasConfirmed) ws.report.confirmedAt = new Date().toISOString();
      ws.report.archived = ws.report.confirmed && (payload.archived ?? wasArchived);
      if (ws.report.confirmed) ws.report.needsReview = false;
    }
    if (!ws.report.confirmed) delete ws.report.confirmedAt;
    if (payload.facts && typeof payload.facts === "object") {
      ws.report.facts = { ...ws.report.facts, ...payload.facts };
    }
    ws.updatedAt = new Date().toISOString();
    return ws;
  }

  generateReport(id: string): CloudWorkshop | null {
    const ws = this.workshops.get(id);
    if (!ws) return null;
    ws.report.generatedAt = new Date().toISOString();
    ws.report.markdown = buildWorkshopReportMarkdown(ws);
    ws.report.source = "template-fast";
    delete ws.report.confirmedAt;
    ws.report.model = "";
    ws.report.confirmed = false;
    ws.report.archived = false;
    ws.report.needsReview = false;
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
