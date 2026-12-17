/**
 * Cloud Web AIDT Studio store and Design Thinking Academy curriculum provider.
 *
 * Used by `apps/web/app/_aidt/api/[[...path]]/route.ts` when AIDT Studio runs in
 * standard cloud browsers (e.g. devapp.boardx.us/aidt) without a local Rust
 * `aidt-engine` sidecar. In Desktop mode, `workspacex-core` intercepts
 * `/_aidt/api/*` before Next.js is reached.
 */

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
  interviews: Array<{
    id: string;
    index: number;
    interviewee: string;
    transcript: string;
    quoteOptions: string[];
    selectedQuote: string;
    context: string;
    behavior?: string;
    createdAt?: string;
  }>;
  personaChosen: string | null;
  personaDetails: Record<string, string | string[]> | null;
  hmwOriginal: string | null;
  hmwRewrites: string[];
  hmwChoice: string | null;
  ideas: CloudIdeasFlow;
  prototypeImage: number | null;
  customPrototypeImage: string | null;
  storyboardPanels: Array<{ title: string; desc: string }>;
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

function createEmptyStep(stepIndex: number): CloudStepState {
  const baseCandidates =
    stepIndex === 0
      ? [
          "如何优化高校午高峰食堂的排队与取餐体验？",
          "如何帮助独居长辈更轻松地完成社区慢病复诊与用药提醒？",
          "如何提升远程混合团队跨时区异步共创的效率与参与感？",
        ]
      : null;

  return {
    confirmed: false,
    needsReview: false,
    ready: true,
    canConfirm: true,
    fields: {},
    notes: [],
    candidates: baseCandidates,
    chosen: null,
    studentQuestion: "",
    guideDraft:
      stepIndex === 1
        ? {
            主要问题: "1. 你最近一次遇到这个痛点是什么时候？当时发生了什么？\n2. 那个瞬间最让你困扰或耗时的环节是什么？",
            扩展问题: "3. 你当时尝试了什么临时办法来应对？\n4. 如果有一位理想助手，你最希望它先帮你省掉哪一步？",
          }
        : null,
    guideVersion: 1,
    discoveryPhoto: null,
    interviews: [],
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
    prototypeImage: null,
    customPrototypeImage: null,
    storyboardPanels: [],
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
      step.ready = true;
      step.canConfirm = true;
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
    const reply = buildStepGuidanceReply(stepIndex, message, effectiveLang);
    step.notes.push({
      value: message,
      reply,
      aiPowered: true,
      timestamp: new Date().toISOString(),
    });
    step.ready = true;
    step.canConfirm = true;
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
      step.confirmed = true;
      step.needsReview = false;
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
    } else if (action === "choose_topic") {
      const idx = Number(payload.index ?? 0);
      if (step.candidates && step.candidates[idx]) {
        step.chosen = step.candidates[idx]!;
      }
    } else if (action === "rechoose_topic") {
      step.chosen = null;
    } else if (action === "sync_artifacts" && Array.isArray(payload.artifacts)) {
      for (const item of payload.artifacts) {
        if (item && typeof item === "object" && "index" in item && "html" in item) {
          const idx = Number((item as { index: unknown }).index);
          const html = String((item as { html: unknown }).html ?? "");
          if (Number.isInteger(idx) && idx >= 0 && idx < ws.artifacts.drafts.length) {
            ws.artifacts.drafts[idx] = html;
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
