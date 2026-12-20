import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { interview } from "@repo/contracts";
import type { z } from "zod";
import { SESSION_TOKEN_STORAGE_KEY } from "@/lib/api-client";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

import { DigitalInterviewSetup } from "@/components/itv/digital-interview-setup";
import { createMockDigitalInterviewDraft } from "@/lib/mock/digital-interview-drafts";
import { MOCK_DIGITAL_EXPERTS } from "@/lib/mock/digital-expert-personas";

type LiveInterview = z.infer<typeof interview.DigitalInterviewWorkflowView>;

type PersistedLiveInterview = Omit<LiveInterview, "topic"> & {
  readonly topic: string;
};

const expertCandidate = {
  expertId: "catalog-expert-f04",
  agentDefinitionId: "agent-definition-f04",
  agentVersion: "agent-version-f04",
  initials: "EP",
  displayName: "服务端候选专家",
  role: "采购决策顾问",
  domains: ["采购"],
  category: "采购",
  bio: "长期研究企业采购决策链与供应商评估。",
  location: "德国",
  typicalAdvice: "先识别最终否决权，再设计访谈问题。",
  age: 48,
  occupation: "企业采购决策顾问",
  goals: ["识别采购决策链"],
  interests: ["供应商评估"],
  painPoints: ["最终否决权不透明"],
  motivations: ["提高采购决策质量"],
  influences: ["德国工业采购实践"],
  personalityTraits: { introvertExtrovert: 5, analyticalCreative: 7, busyTimeRich: 4 },
  serviceValue: "采购决策链诊断与访谈指导",
  materialContextPackId: "context-pack-f04",
  materialVersion: "material-version-f04",
  materialBoundary: "仅使用当前有权读取的材料",
  exploratory: true as const,
};

const defaultQuestion = {
  questionId: "catalog-question-f04",
  expertId: expertCandidate.expertId,
  order: 1,
  text: "服务端为候选专家生成的默认问题",
  purpose: "决策流程",
  section: "core" as const,
  goalIds: ["goal-1"],
};

const qualityDefaults = { researchBrief: null, moderatorPolicy: null, reportReview: null,
  quality: { previewStatus: "unavailable" as const, briefIssues: [], expertCoverage: [],
    questionFindings: [], readiness: null, readinessDecision: null, evidenceCoverage: [] } };

const topicPendingInterview: LiveInterview = {
  ...qualityDefaults,
  artifacts: [],
  interviewId: "itv-f04-live",
  name: "德国储能采购决策链",
  tags: ["采购", "德国市场"],
  topic: null,
  status: "topic_pending",
  sourceQuickInterviewId: null,
  selectedExpertIds: [],
  reportId: null,
  version: 41,
  scope: { kind: "none", projectId: null, researchProjectId: null },
  currentStep: "topic",
  revisionId: "revision-f04",
  topicVersionId: null,
  expertSnapshotVersionId: null,
  questionVersionId: null,
  expertCandidates: [],
  questions: [],
  questionCandidates: [],
  skillThreadId: "thread-f04",
  skillMessages: [],
  skillProposals: [],
  expertRuns: [],
  studyEvidenceMode: "simulated",
  reportEvidenceEligibility: { eligibility: "blocked_missing_participant_evidence", message: "需要真实受访者证据后才能批准。", action: "添加并复核真实受访者回答" },
};

const persistedInterview: PersistedLiveInterview = {
  ...topicPendingInterview,
  topic: "服务端恢复：谁拥有最终否决权？",
  status: "experts_pending",
  selectedExpertIds: [expertCandidate.expertId],
  version: 73,
  currentStep: "experts",
  revisionId: "revision-persisted",
  topicVersionId: "topic-version-persisted",
  expertSnapshotVersionId: null,
  expertCandidates: [expertCandidate],
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

type FetchCall = { readonly method: string; readonly path: string; readonly body: unknown };

function proposal(status: z.infer<typeof interview.DigitalInterviewSkillProposal>["status"] = "proposed", patch: z.infer<typeof interview.DigitalInterviewSkillPatch> = { topic: "应用后的可验证主题" }) {
  return {
    proposalId: "proposal-f04",
    sourceMessageId: "skill-assistant-f04",
    targetStep: ("expertIds" in patch ? "experts" : "topic") as "experts" | "topic",
    baseRevisionId: "revision-f04",
    patch,
    createdAt: "2026-08-15T00:00:00.000Z",
    status,
    appliedAt: status === "applied_to_draft" || status === "committed" ? "2026-08-15T00:01:00.000Z" : null,
    rejectedAt: status === "rejected" ? "2026-08-15T00:01:00.000Z" : null,
    committedVersionId: status === "committed" ? "topic-version-committed" : null,
  } as z.infer<typeof interview.DigitalInterviewSkillProposal>;
}

function installLiveFetch(initial: LiveInterview = topicPendingInterview, options: { readonly studioHidden?: boolean; readonly failTopicOnce?: boolean; readonly questionReadiness?: "ready" | "warning" | "blocking" } = {}) {
  const calls: FetchCall[] = [];
  let view = initial;
  let failTopicOnce = options.failTopicOnce ?? false;
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input.toString());
    const method = init?.method ?? "GET";
    const body = init?.body === undefined ? undefined : JSON.parse(String(init.body));
    calls.push({ method, path: url.pathname, body });
    if (method === "GET" && url.pathname.endsWith("/studio")) return options.studioHidden
      ? json({ reasonCode: "NOT_FOUND" }, 404) : json({version:0,data:null});
    if (method === "GET" && url.pathname.endsWith("/digital/experts")) return json({ items: initial.expertCandidates });
    if (method === "GET" && url.pathname.endsWith("/markdown")) return json({
      interviewId: initial.interviewId, revisionId: "revision-route", version: initial.version,
      documents: [{ documentId: "analysis-route", step: "analysis", version: 1, contentHash: "a".repeat(64), evidenceMode: "simulated", references: [], markdown: "# 分析\n\n## 研究目标\n研究夜班交接的遗漏原因。" }],
      states: [{ documentId: "analysis-route", status: "draft", failure: null }],
    });
    if (method === "POST" && url.pathname.endsWith("/brief/confirm")) {
      if (failTopicOnce) {
        failTopicOnce = false;
        return json({ reasonCode: "DEPENDENCY_UNAVAILABLE" }, 503);
      }
      view = {
        ...view,
        topic: body.topic,
        status: "experts_pending",
        currentStep: "experts",
        topicVersionId: "topic-version-f04",
        selectedExpertIds: [],
        expertCandidates: [expertCandidate],
        version: view.version + 1,
      };
      return json(view, 201);
    }
    if (method === "POST" && url.pathname.endsWith("/experts/confirm")) {
      view = {
        ...view,
        expertCandidates: [...view.expertCandidates, ...(body.addedExperts ?? [])],
        selectedExpertIds: body.expertIds,
        status: "questions_pending",
        currentStep: "questions",
        expertSnapshotVersionId: "expert-version-f04",
        questionCandidates: [defaultQuestion],
        version: view.version + 1,
      };
      return json(view, 201);
    }
    if (method === "POST" && url.pathname.endsWith("/questions/confirm")) {
      view = {
        ...view,
        questions: body.questions,
        status: options.questionReadiness ? "questions_pending" : "running",
        currentStep: options.questionReadiness ? "questions" : "runs",
        questionVersionId: "question-version-f04",
        quality: options.questionReadiness ? {
          ...view.quality,
          readiness: {
            status: options.questionReadiness,
            ruleVersion: "quality-v1",
            evaluatedAt: "2026-09-26T00:00:00.000Z",
            issues: options.questionReadiness === "warning" ? [{ code: "single-perspective", severity: "warning", message: "需要补充真人访谈证据", objectId: null }] : options.questionReadiness === "blocking" ? [{ code: "missing-brief", severity: "blocking", message: "研究简报缺少目标", objectId: null }] : [],
            estimatedMinutes: { min: 5, max: 10 },
          },
        } : view.quality,
        version: view.version + 1,
      };
      return json(view, 201);
    }
    if (method === "POST" && url.pathname.endsWith("/readiness/decide")) {
      view = { ...view, status: "running", currentStep: "runs", version: view.version + 1 };
      return json(view, 201);
    }
    if (method === "POST" && url.pathname.endsWith("/skill/messages")) {
      const skillProposal = body.currentStep === "experts"
        ? { ...proposal("proposed", { expertIds: [expertCandidate.expertId, MOCK_DIGITAL_EXPERTS[0]!.expertId] }), baseRevisionId: view.revisionId }
        : proposal();
      view = {
        ...view,
        version: view.version + 1,
        skillMessages: [
          ...view.skillMessages,
          { messageId: "skill-user-f04", skillThreadId: view.skillThreadId, role: "user", text: body.text, createdAt: "2026-08-15T00:00:00.000Z" },
          { messageId: "skill-assistant-f04", skillThreadId: view.skillThreadId, role: "assistant", text: "我整理了一条建议。", createdAt: "2026-08-15T00:00:01.000Z" },
        ],
        skillProposals: [skillProposal],
      };
      return json(view, 201);
    }
    if (method === "POST" && url.pathname.endsWith("/proposals/proposal-f04/apply")) {
      const currentProposal = view.skillProposals[0]!;
      view = { ...view, version: view.version + 1, skillProposals: [{ ...currentProposal, status: "applied_to_draft", appliedAt: "2026-08-15T00:01:00.000Z", rejectedAt: null, committedVersionId: null } as z.infer<typeof interview.DigitalInterviewSkillProposal>] };
      return json(view, 201);
    }
    if (method === "POST" && url.pathname.endsWith("/proposals/proposal-f04/reject")) {
      view = { ...view, version: view.version + 1, skillProposals: [proposal("rejected")] };
      return json(view, 201);
    }
    if (method === "GET") return json(initial);
    throw new Error(`unexpected fetch: ${method} ${url.pathname}`);
  });
  vi.stubGlobal("fetch", fetchMock);
  return {
    calls,
    fetchMock,
    requests(method: string, suffix: string) {
      return calls.filter((call) => call.method === method && call.path.endsWith(suffix));
    },
  };
}

describe("F04 可点击 Mock 访谈流程", () => {
  beforeEach(() => {
    push.mockReset();
    localStorage.clear();
    localStorage.setItem(SESSION_TOKEN_STORAGE_KEY, "tok-f04");
  });
  afterEach(() => vi.unstubAllGlobals());

  it("确认主题后可点击完成专家、问题、访谈和报告步骤", async () => {
    const draft = createMockDigitalInterviewDraft({ name: "德国采购决策链", tags: ["采购决策"] });
    render(<DigitalInterviewSetup interviewId={draft.interviewId} />);

    expect(await screen.findByTestId("itv-workflow-step-1")).toHaveAttribute("aria-current", "step");
    fireEvent.change(screen.getByTestId("itv-topic-input"), {
      target: { value: "德国储能采购由谁拥有最终否决权？" },
    });
    fireEvent.click(screen.getByTestId("itv-confirm-topic"));

    expect(await screen.findByTestId("itv-workflow-step-2")).toHaveAttribute("aria-current", "step");
    expect(screen.getAllByTestId("itv-selected-expert").length).toBeGreaterThan(1);
    fireEvent.click(screen.getAllByLabelText(/删除专家/)[0]!);
    fireEvent.click(screen.getByTestId("itv-confirm-experts"));

    expect(await screen.findByTestId("itv-workflow-step-3")).toHaveAttribute("aria-current", "step");
    const question = screen.getAllByTestId("itv-question-input")[0]!;
    fireEvent.change(question, { target: { value: "请解释你在采购否决中的职责边界。" } });
    fireEvent.click(screen.getByTestId("itv-confirm-questions"));

    expect(await screen.findByTestId("itv-workflow-step-4")).toHaveAttribute("aria-current", "step");
    fireEvent.click(screen.getByTestId("itv-run-all"));
    fireEvent.click(screen.getByTestId("itv-workflow-step-5"));
    expect(screen.getByTestId("itv-report-markdown")).toHaveTextContent("德国采购决策链");
    expect(screen.getByTestId("itv-report-markdown").querySelector("h1")).toBeNull();
    expect(screen.getByTestId("itv-report-markdown").querySelector("h3")).toHaveTextContent("德国采购决策链");
    expect(screen.getByTestId("itv-report-timeline")).toHaveTextContent("报告已生成");
  });

  it("整个访谈流程始终可以返回历史访谈列表", async () => {
    const draft = createMockDigitalInterviewDraft({ name: "可返回流程", tags: ["采购"] });
    render(<DigitalInterviewSetup interviewId={draft.interviewId} />);

    const backLink = await screen.findByRole("link", { name: "返回访谈列表" });
    expect(backLink).toHaveAttribute("href", "/itv?tab=history");

    fireEvent.change(screen.getByTestId("itv-topic-input"), { target: { value: "验证决策链" } });
    fireEvent.click(screen.getByTestId("itv-confirm-topic"));
    expect(screen.getByRole("link", { name: "返回访谈列表" })).toBeInTheDocument();
  });

  it("从专家目录弹窗搜索并多选添加专家", async () => {
    const draft = createMockDigitalInterviewDraft({ name: "专家选择", tags: ["采购"] });
    render(<DigitalInterviewSetup interviewId={draft.interviewId} />);
    fireEvent.change(await screen.findByTestId("itv-topic-input"), { target: { value: "验证决策链" } });
    fireEvent.click(screen.getByTestId("itv-confirm-topic"));

    fireEvent.click(await screen.findByTestId("itv-add-expert"));
    expect(screen.getByTestId("itv-expert-picker-dialog")).toBeInTheDocument();
    fireEvent.change(screen.getByTestId("itv-expert-picker-search"), { target: { value: "陈宇轩" } });
    fireEvent.click(screen.getByLabelText("选择专家 陈宇轩"));
    fireEvent.click(screen.getByTestId("itv-expert-picker-confirm"));

    expect(screen.getByText("陈宇轩")).toBeInTheDocument();
    expect(screen.getAllByText("陈宇轩")).toHaveLength(1);
  });

  it("每位专家默认三问，生成问题与手动问题都可删除", async () => {
    const draft = createMockDigitalInterviewDraft({ name: "问题编辑", tags: ["采购"] });
    render(<DigitalInterviewSetup interviewId={draft.interviewId} />);
    fireEvent.change(await screen.findByTestId("itv-topic-input"), { target: { value: "验证决策链" } });
    fireEvent.click(screen.getByTestId("itv-confirm-topic"));
    fireEvent.click(await screen.findByTestId("itv-confirm-experts"));

    const groups = await screen.findAllByTestId("itv-question-group");
    expect(groups.length).toBeGreaterThan(1);
    expect(screen.getAllByTestId("itv-question-input")).toHaveLength(groups.length * 3);
    expect(screen.getAllByTestId("itv-question-input")[0]).toHaveAttribute("rows", "2");

    fireEvent.click(screen.getAllByTestId("itv-delete-question")[0]!);
    expect(screen.getAllByTestId("itv-question-input")).toHaveLength(groups.length * 3 - 1);

    fireEvent.click(screen.getAllByTestId("itv-add-question")[0]!);
    expect(screen.getAllByTestId("itv-question-input")).toHaveLength(groups.length * 3);
    fireEvent.click(screen.getAllByTestId("itv-delete-question").at(-1)!);
    expect(screen.getAllByTestId("itv-question-input")).toHaveLength(groups.length * 3 - 1);
  });

  it("往返专家步骤时保留编辑，只为新增专家补齐三问", async () => {
    const draft = createMockDigitalInterviewDraft({ name: "往返编辑", tags: ["采购"] });
    render(<DigitalInterviewSetup interviewId={draft.interviewId} />);
    fireEvent.change(await screen.findByTestId("itv-topic-input"), { target: { value: "验证决策链" } });
    fireEvent.click(screen.getByTestId("itv-confirm-topic"));
    fireEvent.click(await screen.findByTestId("itv-confirm-experts"));

    const firstQuestion = (await screen.findAllByTestId("itv-question-input"))[0]!;
    fireEvent.change(firstQuestion, { target: { value: "保留这条用户编辑的问题" } });
    fireEvent.click(screen.getByTestId("itv-workflow-step-2"));
    fireEvent.click(await screen.findByTestId("itv-add-expert"));
    fireEvent.change(screen.getByTestId("itv-expert-picker-search"), { target: { value: "陈宇轩" } });
    fireEvent.click(screen.getByLabelText("选择专家 陈宇轩"));
    fireEvent.click(screen.getByTestId("itv-expert-picker-confirm"));
    fireEvent.click(await screen.findByTestId("itv-confirm-experts"));

    expect(await screen.findByDisplayValue("保留这条用户编辑的问题")).toBeInTheDocument();
    expect(screen.getAllByTestId("itv-question-group")).toHaveLength(4);
    expect(screen.getAllByTestId("itv-question-input")).toHaveLength(12);
  });
});

describe("F04 正式 setup 的显式确认与双层持久化验收门", () => {
  beforeEach(() => {
    push.mockReset();
    localStorage.clear();
    localStorage.setItem(SESSION_TOKEN_STORAGE_KEY, "tok-f04-live");
  });
  afterEach(() => vi.unstubAllGlobals());

  it("主题输入只是 dirty buffer，不发 fetch；确认才携带 requestId 与 expectedVersion", async () => {
    const transport = installLiveFetch();
    render(<DigitalInterviewSetup interviewId={topicPendingInterview.interviewId} />);

    await waitFor(() => expect(transport.requests("GET", `/interviews/digital/${topicPendingInterview.interviewId}`)).toHaveLength(1));
    const topic = await screen.findByTestId("itv-topic-input");
    expect(topic).toHaveValue("");
    expect(screen.getByTestId("itv-workflow-status")).toHaveTextContent("topic_pending");
    expect(screen.getByTestId("itv-workflow-version")).toHaveTextContent("41");
    fireEvent.change(topic, { target: { value: "谁拥有最终否决权？" } });
    expect(transport.requests("POST", "/brief/confirm")).toHaveLength(0);
    expect(transport.requests("POST", "/skill/messages")).toHaveLength(0);

    fireEvent.click(screen.getByTestId("itv-confirm-topic"));
    await waitFor(() => expect(transport.requests("POST", "/brief/confirm")).toHaveLength(1));
    expect(transport.requests("POST", `/interviews/digital/${topicPendingInterview.interviewId}/brief/confirm`)[0]!.body).toMatchObject({
      topic: "谁拥有最终否决权？",
      expectedVersion: 41,
      requestId: expect.any(String),
    });
  });

  it("刷新从 GET hydrate 独特的服务端 topic/status/version，而不是本地默认值", async () => {
    const transport = installLiveFetch(persistedInterview);
    const first = render(<DigitalInterviewSetup interviewId={persistedInterview.interviewId} />);
    await waitFor(() => expect(transport.requests("GET", `/interviews/digital/${persistedInterview.interviewId}`)).toHaveLength(1));
    expect(await screen.findByTestId("itv-persisted-topic")).toHaveTextContent(persistedInterview.topic);
    expect(screen.getByTestId("itv-workflow-status")).toHaveTextContent("experts_pending");
    expect(screen.getByTestId("itv-workflow-version")).toHaveTextContent("73");
    first.unmount();

    render(<DigitalInterviewSetup interviewId={persistedInterview.interviewId} />);
    expect(await screen.findByTestId("itv-persisted-topic")).toHaveTextContent(persistedInterview.topic);
    expect(screen.getByTestId("itv-workflow-status")).toHaveTextContent("experts_pending");
    expect(screen.getByTestId("itv-workflow-version")).toHaveTextContent("73");
    expect(transport.requests("GET", `/interviews/digital/${persistedInterview.interviewId}`)).toHaveLength(2);
  });

  it("添加专家展示静态专家列表，并把勾选快照随确认命令提交", async () => {
    const transport = installLiveFetch();
    render(<DigitalInterviewSetup interviewId={topicPendingInterview.interviewId} />);
    fireEvent.change(await screen.findByTestId("itv-topic-input"), { target: { value: "验证服务端候选" } });
    fireEvent.click(screen.getByTestId("itv-confirm-topic"));

    expect(await screen.findByText(expertCandidate.role)).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("itv-add-expert"));
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    expect(screen.getByText("添加访谈专家")).toBeInTheDocument();
    expect(screen.queryAllByText(expertCandidate.role)).toHaveLength(1);
    fireEvent.change(screen.getByTestId("itv-expert-picker-search"), { target: { value: "陈宇轩" } });
    fireEvent.click(screen.getByLabelText("选择专家 陈宇轩"));
    fireEvent.click(screen.getByTestId("itv-expert-picker-confirm"));
    expect(await screen.findByText(MOCK_DIGITAL_EXPERTS.find((expert) => expert.displayName === "陈宇轩")!.role)).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("itv-confirm-experts"));
    expect(await screen.findByDisplayValue(defaultQuestion.text)).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("itv-confirm-questions"));

    await waitFor(() => expect(transport.requests("POST", "/experts/confirm")).toHaveLength(1));
    const confirmBody = interview.operations.confirmDigitalInterviewExperts.in.parse({
      interviewId: topicPendingInterview.interviewId,
      ...transport.requests("POST", "/experts/confirm")[0]!.body as Record<string, unknown>,
    });
    expect(confirmBody).toMatchObject({
      expertIds: [expertCandidate.expertId, expect.stringMatching(/^mock-persona:/)],
      addedExperts: [expect.objectContaining({ displayName: "陈宇轩", expertId: expect.stringMatching(/^mock-persona:/) })],
    });
    expect(Object.keys(confirmBody.addedExperts[0]!)).toEqual([
      "expertId", "agentDefinitionId", "agentVersion", "initials", "displayName", "role", "domains",
      "category", "bio", "location", "typicalAdvice",
      "age", "occupation", "goals", "interests", "painPoints", "motivations", "influences",
      "personalityTraits", "serviceValue",
      "materialContextPackId", "materialVersion", "materialBoundary", "exploratory",
    ]);
    expect(confirmBody.addedExperts[0]).toMatchObject({
      category: "技术专家",
      bio: expect.any(String),
      location: expect.any(String),
      typicalAdvice: expect.any(String),
      age: expect.any(Number), occupation: expect.any(String), goals: expect.any(Array), interests: expect.any(Array),
      painPoints: expect.any(Array), motivations: expect.any(Array), influences: expect.any(Array),
      personalityTraits: expect.any(Object), serviceValue: expect.any(String),
    });
    expect(transport.requests("POST", "/questions/confirm")[0]!.body).toMatchObject({ questions: [defaultQuestion] });
  });

  it("问题确认遇到 warning 时保留评估，要求填写理由后才接受提醒并开始访谈", async () => {
    const transport = installLiveFetch(topicPendingInterview, { questionReadiness: "warning" });
    render(<DigitalInterviewSetup interviewId={topicPendingInterview.interviewId} />);
    fireEvent.change(await screen.findByTestId("itv-topic-input"), { target: { value: "验证提醒分支" } });
    fireEvent.click(screen.getByTestId("itv-confirm-topic"));
    fireEvent.click(await screen.findByTestId("itv-confirm-experts"));
    fireEvent.click(await screen.findByTestId("itv-confirm-questions"));

    expect(await screen.findByTestId("itv-readiness")).toHaveTextContent("开始前检查");
    expect(transport.requests("POST", "/readiness/decide")).toHaveLength(0);
    const start = screen.getByTestId("itv-start-ready");
    expect(start).toBeDisabled();
    fireEvent.change(screen.getByLabelText("接受提醒的理由（10–300 字）"), { target: { value: "已确认单一视角风险，并安排真人访谈补证。" } });
    fireEvent.click(start);
    await waitFor(() => expect(transport.requests("POST", "/readiness/decide")).toHaveLength(1));
    expect(transport.requests("POST", "/readiness/decide")[0]!.body).toMatchObject({
      status: "warning_accepted",
      rationale: "已确认单一视角风险，并安排真人访谈补证。",
      assessmentRuleVersion: "quality-v1",
    });
  });

  it("模型生成专家和静态专家都可查看详情，且查看操作不触发删除", async () => {
    installLiveFetch();
    render(<DigitalInterviewSetup interviewId={topicPendingInterview.interviewId} />);
    fireEvent.change(await screen.findByTestId("itv-topic-input"), { target: { value: "验证专家详情" } });
    fireEvent.click(screen.getByTestId("itv-confirm-topic"));

    fireEvent.click(await screen.findByLabelText(`查看专家详情 ${expertCandidate.role}`));
    let dialog = await screen.findByTestId("itv-expert-detail-dialog");
    expect(within(dialog).getByText(expertCandidate.displayName)).toBeInTheDocument();
    expect(within(dialog).getByTestId("itv-expert-detail-role")).toHaveTextContent(expertCandidate.role);
    expect(within(dialog).getByTestId("itv-expert-detail-domains")).toHaveTextContent("采购");
    expect(within(dialog).getByTestId("itv-expert-detail-boundary")).toHaveTextContent(expertCandidate.materialBoundary);
    expect(within(dialog).getByText("模型生成专家档案")).toBeInTheDocument();
    expect(within(dialog).getByTestId("itv-expert-detail-category")).toHaveTextContent(expertCandidate.category);
    expect(within(dialog).getByTestId("itv-expert-detail-location")).toHaveTextContent(expertCandidate.location);
    expect(within(dialog).getByTestId("itv-expert-detail-bio")).toHaveTextContent(expertCandidate.bio);
    expect(within(dialog).getByTestId("itv-expert-detail-advice")).toHaveTextContent(expertCandidate.typicalAdvice);
    expect(within(dialog).getByTestId("itv-expert-detail-occupation")).toHaveTextContent(expertCandidate.occupation);
    expect(within(dialog).getByTestId("itv-expert-detail-age")).toHaveTextContent(String(expertCandidate.age));
    expect(within(dialog).getByTestId("itv-expert-detail-goals")).toHaveTextContent(expertCandidate.goals[0]!);
    expect(within(dialog).getByTestId("itv-expert-detail-interests")).toHaveTextContent(expertCandidate.interests[0]!);
    expect(within(dialog).getByTestId("itv-expert-detail-pain-points")).toHaveTextContent(expertCandidate.painPoints[0]!);
    expect(within(dialog).getByTestId("itv-expert-detail-motivations")).toHaveTextContent(expertCandidate.motivations[0]!);
    expect(within(dialog).getByTestId("itv-expert-detail-influences")).toHaveTextContent(expertCandidate.influences[0]!);
    expect(within(dialog).getByTestId("itv-expert-detail-service-value")).toHaveTextContent(expertCandidate.serviceValue);
    expect(screen.getByLabelText(`删除专家 ${expertCandidate.role}`)).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("itv-expert-detail-close"));

    const staticExpert = MOCK_DIGITAL_EXPERTS.find((expert) => expert.displayName === "陈宇轩")!;
    fireEvent.click(screen.getByTestId("itv-add-expert"));
    fireEvent.change(screen.getByTestId("itv-expert-picker-search"), { target: { value: staticExpert.displayName } });
    fireEvent.click(screen.getByLabelText(`选择专家 ${staticExpert.displayName}`));
    fireEvent.click(screen.getByTestId("itv-expert-picker-confirm"));
    fireEvent.click(await screen.findByLabelText(`查看专家详情 ${staticExpert.role}`));

    dialog = await screen.findByTestId("itv-expert-detail-dialog");
    expect(within(dialog).getByText("静态专家档案")).toBeInTheDocument();
    expect(within(dialog).getByTestId("itv-expert-detail-location")).toHaveTextContent(staticExpert.location);
    expect(within(dialog).getByTestId("itv-expert-detail-bio")).toHaveTextContent(staticExpert.bio);
    expect(within(dialog).getByTestId("itv-expert-detail-advice")).toHaveTextContent(staticExpert.typicalAdvice);
    expect(within(dialog).getByTestId("itv-expert-detail-goals")).toHaveTextContent(staticExpert.goals[0]!);
    expect(within(dialog).getByTestId("itv-expert-detail-service-value")).toHaveTextContent(staticExpert.serviceValue);
    fireEvent.click(screen.getByTestId("itv-expert-detail-close"));
    expect(screen.getByLabelText(`删除专家 ${staticExpert.role}`)).toBeInTheDocument();
  });

  it("在未确认主题时切换步骤会警告用户，而不是默默丢弃或保存", async () => {
    const transport = installLiveFetch();
    render(<DigitalInterviewSetup interviewId={topicPendingInterview.interviewId} />);
    await waitFor(() => expect(transport.requests("GET", `/interviews/digital/${topicPendingInterview.interviewId}`)).toHaveLength(1));
    fireEvent.change(await screen.findByTestId("itv-topic-input"), { target: { value: "未确认的主题" } });

    fireEvent.click(screen.getByTestId("itv-workflow-step-2"));
    expect(await screen.findByRole("alert")).toHaveTextContent("未确认");
    expect(transport.requests("POST", "/brief/confirm")).toHaveLength(0);
  });

  it("Skill 发送立即持久化，而应用建议只改本地 dirty buffer，直到步骤确认才写访谈", async () => {
    const transport = installLiveFetch();
    render(<DigitalInterviewSetup interviewId={topicPendingInterview.interviewId} />);
    await waitFor(() => expect(transport.requests("GET", `/interviews/digital/${topicPendingInterview.interviewId}`)).toHaveLength(1));
    await screen.findByTestId("itv-topic-input");

    fireEvent.change(screen.getByTestId("itv-topic-input"), { target: { value: "当前未确认主题" } });
    fireEvent.change(screen.getByTestId("itv-skill-input"), { target: { value: "把主题改得可验证" } });
    fireEvent.click(screen.getByTestId("itv-skill-send"));
    await waitFor(() => expect(transport.requests("POST", "/skill/messages")).toHaveLength(1));
    expect(transport.requests("POST", `/interviews/digital/${topicPendingInterview.interviewId}/skill/messages`)[0]!.body).toMatchObject({
      text: "把主题改得可验证",
      currentStep: "topic",
      draftContext: { step: "topic", topic: "当前未确认主题" },
    });

    fireEvent.click(await screen.findByTestId("itv-skill-apply"));
    await waitFor(() => expect(screen.getByTestId("itv-topic-input")).toHaveValue("应用后的可验证主题"));
    expect(transport.requests("POST", "/brief/confirm")).toHaveLength(0);
    fireEvent.click(screen.getByTestId("itv-confirm-topic"));
    await waitFor(() => expect(transport.requests("POST", "/brief/confirm")).toHaveLength(1));
    expect(transport.requests("POST", `/interviews/digital/${topicPendingInterview.interviewId}/brief/confirm`)[0]!.body).toMatchObject({
      topic: "应用后的可验证主题",
      expectedVersion: 43,
      requestId: expect.any(String),
    });
  });

  it("Skill 添加一个用户时在现有专家上增量追加，并提交完整静态专家档案", async () => {
    const added = MOCK_DIGITAL_EXPERTS[0]!;
    const transport = installLiveFetch(persistedInterview);
    render(<DigitalInterviewSetup interviewId={persistedInterview.interviewId} />);
    expect(await screen.findByText(expertCandidate.role)).toBeInTheDocument();

    fireEvent.change(screen.getByTestId("itv-skill-input"), { target: { value: "添加一个用户" } });
    fireEvent.click(screen.getByTestId("itv-skill-send"));
    await waitFor(() => expect(transport.requests("POST", "/skill/messages")).toHaveLength(1));
    expect(transport.requests("POST", "/skill/messages")[0]!.body).toMatchObject({
      draftContext: {
        step: "experts",
        expertIds: [expertCandidate.expertId],
        availableExperts: expect.arrayContaining([expect.objectContaining({ expertId: added.expertId })]),
      },
    });
    fireEvent.click(await screen.findByTestId("itv-skill-apply"));

    expect(await within(screen.getByTestId("itv-expert-step")).findByText(expertCandidate.role)).toBeInTheDocument();
    expect(await within(screen.getByTestId("itv-expert-step")).findByText(added.role)).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("itv-confirm-experts"));

    await waitFor(() => expect(transport.requests("POST", "/experts/confirm")).toHaveLength(1));
    expect(transport.requests("POST", "/experts/confirm")[0]!.body).toMatchObject({
      expertIds: [expertCandidate.expertId, added.expertId],
      addedExperts: [expect.objectContaining({ expertId: added.expertId, displayName: added.displayName })],
    });
  });

  it("流程推进后仍可在任意历史步骤使用 Skill，响应不会把页面跳回服务端最新步骤", async () => {
    const advanced = { ...persistedInterview, currentStep: "runs" as const, status: "running" as const };
    const transport = installLiveFetch(advanced);
    render(<DigitalInterviewSetup interviewId={advanced.interviewId} />);
    await screen.findByTestId("itv-expert-runs");

    fireEvent.click(screen.getByTestId("itv-workflow-step-2"));
    expect(await screen.findByTestId("itv-expert-step")).toBeInTheDocument();
    fireEvent.change(screen.getByTestId("itv-skill-input"), { target: { value: "添加一个用户" } });
    fireEvent.click(screen.getByTestId("itv-skill-send"));

    await waitFor(() => expect(transport.requests("POST", "/skill/messages")).toHaveLength(1));
    expect(transport.requests("POST", "/skill/messages")[0]!.body).toMatchObject({ currentStep: "experts" });
    expect(await screen.findByTestId("itv-expert-step")).toBeInTheDocument();
    fireEvent.click(await screen.findByTestId("itv-skill-apply"));
    expect(await screen.findByTestId("itv-expert-step")).toBeInTheDocument();
  });

  it("confirms regeneration and leaves the topic draft untouched on cancel", async () => {
    const transport = installLiveFetch(persistedInterview);
    render(<DigitalInterviewSetup interviewId={persistedInterview.interviewId} />);
    await screen.findByTestId("itv-expert-step");
    fireEvent.click(screen.getByTestId("itv-workflow-step-1"));
    fireEvent.change(screen.getByTestId("itv-topic-input"), { target: { value: "更新后的主题" } });
    fireEvent.click(screen.getByTestId("itv-confirm-topic"));
    expect(screen.getByRole("dialog")).toHaveTextContent("专家、问题、访谈结果和报告");
    expect(transport.requests("POST", "/brief/confirm")).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "保留现有内容" }));
    expect(screen.getByTestId("itv-topic-input")).toHaveValue("更新后的主题");
    fireEvent.click(screen.getByTestId("itv-confirm-topic"));
    fireEvent.click(screen.getByRole("button", { name: "确认重新生成" }));
    await waitFor(() => expect(transport.requests("POST", "/brief/confirm")).toHaveLength(1));
    expect(transport.requests("POST", "/brief/confirm")[0]!.body).toMatchObject({ topic: "更新后的主题" });
  });

  it("renders the six-stage Markdown workbench and keeps analysis as a navigable stage", async () => {
    installLiveFetch(persistedInterview);
    render(<DigitalInterviewSetup interviewId={persistedInterview.interviewId} />);

    expect(await screen.findByTestId("itv-workbench-step-intake")).toHaveTextContent("导入需求");
    expect(screen.getByTestId("itv-workbench-step-analysis")).toHaveTextContent("确认分析");
    expect(screen.getByTestId("itv-workbench-step-experts")).toHaveTextContent("选择专家");
    expect(screen.getByTestId("itv-workbench-step-outline")).toHaveTextContent("专家提纲");
    expect(screen.getByTestId("itv-workbench-step-runs")).toHaveTextContent("开始访谈");
    expect(screen.getByTestId("itv-workbench-step-report")).toHaveTextContent("生成报告");

    fireEvent.click(screen.getByTestId("itv-workbench-step-analysis"));
    expect(await screen.findByTestId("itv-analysis-workbench")).toHaveTextContent("研究目标");
    expect(screen.getByTestId("itv-step-markdown-artifact")).toHaveTextContent("分析建议.md");
  });

  it("offers the shared document when a collaborator cannot access a private studio", async () => {
    installLiveFetch(topicPendingInterview, { studioHidden: true });
    const { interviewId } = topicPendingInterview;
    render(<DigitalInterviewSetup interviewId={interviewId} canonicalNewInterview />);
    expect(await screen.findByRole("link", { name: "打开原访谈的需求文档" }))
      .toHaveAttribute("href", `/itv/${interviewId}/intake`);
    expect(screen.queryByTestId("screen-start")).toBeNull();
  });

  it("opens initial /setup on mode selection and preserves access to the original intake", async () => {
    installLiveFetch(topicPendingInterview);
    render(<DigitalInterviewSetup interviewId={topicPendingInterview.interviewId} canonicalNewInterview />);
    expect(await screen.findByTestId("itv-create-name")).toHaveValue(topicPendingInterview.name);
    expect(screen.getByTestId("to-sim-people")).toBeVisible();
    expect(screen.getByTestId("to-real-people")).toBeVisible();
    expect(screen.queryByTestId("itv-markdown-intake")).not.toBeInTheDocument();
    expect(screen.getByRole("link", {name: "打开原访谈的需求文档"})).toHaveAttribute("href",expect.stringContaining("/intake"));
  });

  it("keeps full-screen navigation in one header and exposes one Markdown source to preview", async () => {
    installLiveFetch(persistedInterview);
    render(<DigitalInterviewSetup interviewId={persistedInterview.interviewId} />);

    const header = await screen.findByTestId("itv-workbench-header");
    expect(within(header).getByTestId("itv-workbench-timeline")).toBeInTheDocument();
    expect(screen.getByTestId("itv-skill-drawer")).toHaveAttribute("aria-hidden", "true");

    fireEvent.click(screen.getByTestId("itv-skill-drawer-trigger"));
    expect(screen.getByTestId("itv-skill-drawer")).toHaveAttribute("aria-hidden", "false");

    fireEvent.click(screen.getByTestId("itv-workbench-step-analysis"));
    const source = await screen.findByTestId("itv-markdown-source");
    expect(source).toHaveTextContent("研究目标");
    expect(screen.getByTestId("itv-markdown-preview")).toHaveTextContent("研究目标");
  });

  it("restores a named stage route and changes the URL from the unified header", async () => {
    const transport = installLiveFetch(persistedInterview);
    const setup = render(<DigitalInterviewSetup interviewId={persistedInterview.interviewId} initialWorkbenchStep="analysis" />);

    expect(await screen.findByText("AI 分析结果")).toBeInTheDocument();
    expect(await screen.findByText("研究夜班交接的遗漏原因。")).toBeVisible();
    expect(screen.queryByText(persistedInterview.topic)).not.toBeInTheDocument();
    expect(transport.requests("GET", "/markdown").length).toBeGreaterThan(0);
    fireEvent.click(screen.getByTestId("itv-workbench-step-experts"));
    expect(push).toHaveBeenCalledWith(`/itv/${persistedInterview.interviewId}/experts`);
    setup.rerender(<DigitalInterviewSetup interviewId={persistedInterview.interviewId} initialWorkbenchStep="experts" />);
    expect(await screen.findByTestId("itv-markdown-experts")).toBeInTheDocument();
    expect(screen.getByText("97 位模拟画像")).toBeVisible();
    expect(screen.getByRole("button", { name: "添加虚拟专家" })).toBeVisible();
    expect(screen.queryByRole("textbox", { name: "专家文档 Markdown" })).not.toBeInTheDocument();
    expect(screen.queryByTestId("itv-confirm-experts")).not.toBeInTheDocument();
  });

  it.each([
    { step: 2, button: "itv-confirm-experts", endpoint: "/experts/confirm", impact: "问题、访谈结果和报告" },
    { step: 3, button: "itv-confirm-questions", endpoint: "/questions/confirm", impact: "访谈结果和报告" },
  ])("warns before regenerating step $step downstream results", async ({ step, button, endpoint, impact }) => {
    const advanced: LiveInterview = { ...persistedInterview, status: "running", currentStep: "runs",
      expertSnapshotVersionId: "ev1", questionVersionId: "qv1", questions: [defaultQuestion], questionCandidates: [defaultQuestion] };
    const transport = installLiveFetch(advanced);
    render(<DigitalInterviewSetup interviewId={advanced.interviewId} />);
    await screen.findByTestId("itv-expert-runs");
    fireEvent.click(screen.getByTestId(`itv-workflow-step-${step}`));
    fireEvent.click(screen.getByTestId(button));
    expect(screen.getByRole("dialog")).toHaveTextContent(impact);
    expect(transport.requests("POST", endpoint)).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "保留现有内容" }));
    expect(transport.requests("POST", endpoint)).toHaveLength(0);
    fireEvent.click(screen.getByTestId(button));
    fireEvent.click(screen.getByRole("button", { name: "确认重新生成" }));
    await waitFor(() => expect(transport.requests("POST", endpoint)).toHaveLength(1));
  });

  it("renders structured Skill expert suggestions with profiles and roster changes", async () => {
    const added = MOCK_DIGITAL_EXPERTS[0]!;
    const patch = { expertIds: [added.expertId] };
    installLiveFetch({ ...persistedInterview,
      skillMessages: [{ messageId: "skill-assistant-f04", skillThreadId: "thread-f04", role: "assistant", text: JSON.stringify(patch), createdAt: "2026-08-15T00:00:00.000Z" }],
      skillProposals: [{ ...proposal("proposed", patch), baseRevisionId: persistedInterview.revisionId }],
    });
    render(<DigitalInterviewSetup interviewId={persistedInterview.interviewId} />);
    const assistant = await screen.findByTestId("itv-skill-assistant");
    expect(assistant).not.toHaveTextContent("expertIds");
    expect(assistant).not.toHaveTextContent(added.expertId);
    expect(assistant).toHaveTextContent(added.role);
    expect(assistant).toHaveTextContent(added.bio);
    expect(assistant).toHaveTextContent("新增");
    expect(assistant).toHaveTextContent("移除");
    expect(assistant).toHaveTextContent(expertCandidate.role);
  });

  it("dirty navigation can be cancelled or discarded without persisting the buffer", async () => {
    const transport = installLiveFetch();
    render(<DigitalInterviewSetup interviewId={topicPendingInterview.interviewId} />);
    await screen.findByTestId("itv-topic-input");
    fireEvent.change(screen.getByTestId("itv-topic-input"), { target: { value: "暂存主题" } });

    fireEvent.click(screen.getByTestId("itv-workflow-step-2"));
    fireEvent.click(screen.getByRole("button", { name: "继续编辑" }));
    expect(screen.getByTestId("itv-topic-input")).toHaveValue("暂存主题");

    fireEvent.click(screen.getByTestId("itv-workflow-step-2"));
    fireEvent.click(screen.getByRole("button", { name: "放弃更改" }));
    expect(await screen.findByTestId("itv-expert-step")).toBeInTheDocument();
    expect(transport.requests("POST", "/brief/confirm")).toHaveLength(0);
  });

  it("top-right return warns for dirty content and only navigates after discard", async () => {
    installLiveFetch();
    render(<DigitalInterviewSetup interviewId={topicPendingInterview.interviewId} />);
    fireEvent.change(await screen.findByTestId("itv-topic-input"), { target: { value: "返回前的草稿" } });

    fireEvent.click(screen.getByTestId("itv-return-history"));
    expect(await screen.findByRole("alert")).toHaveTextContent("未确认");
    expect(push).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "继续编辑" }));
    fireEvent.click(screen.getByTestId("itv-return-history"));
    fireEvent.click(screen.getByRole("button", { name: "放弃更改" }));
    expect(push).toHaveBeenCalledWith("/itv?tab=history");
  });

  it("retries a failed explicit confirmation with the same request id and preserves the buffer", async () => {
    const transport = installLiveFetch(topicPendingInterview, { failTopicOnce: true });
    render(<DigitalInterviewSetup interviewId={topicPendingInterview.interviewId} />);
    fireEvent.change(await screen.findByTestId("itv-topic-input"), { target: { value: "重试时不得丢失" } });
    fireEvent.click(screen.getByTestId("itv-confirm-topic"));
    expect(await screen.findByRole("alert")).toHaveTextContent("DEPENDENCY_UNAVAILABLE");
    expect(screen.getByTestId("itv-topic-input")).toHaveValue("重试时不得丢失");

    fireEvent.click(screen.getByTestId("itv-confirm-topic"));
    await waitFor(() => expect(transport.requests("POST", "/brief/confirm")).toHaveLength(2));
    const writes = transport.requests("POST", "/brief/confirm");
    expect((writes[0]!.body as { requestId: string }).requestId).toBe((writes[1]!.body as { requestId: string }).requestId);
  });

  it("rejects a Skill proposal persistently and does not offer stale proposals for application", async () => {
    const transport = installLiveFetch({ ...topicPendingInterview, skillProposals: [proposal("stale")] });
    render(<DigitalInterviewSetup interviewId={topicPendingInterview.interviewId} />);
    await screen.findByTestId("itv-topic-input");
    expect(screen.queryByTestId("itv-skill-apply")).not.toBeInTheDocument();

    fireEvent.change(screen.getByTestId("itv-skill-input"), { target: { value: "请给建议" } });
    fireEvent.click(screen.getByTestId("itv-skill-send"));
    fireEvent.click(await screen.findByTestId("itv-skill-reject"));
    await waitFor(() => expect(transport.requests("POST", "/proposals/proposal-f04/reject")).toHaveLength(1));
    expect(screen.getByTestId("itv-skill-proposal-proposal-f04")).toHaveTextContent("已拒绝");
  });

  it("warns before browser unload while a live step buffer is dirty", async () => {
    installLiveFetch();
    render(<DigitalInterviewSetup interviewId={topicPendingInterview.interviewId} />);
    fireEvent.change(await screen.findByTestId("itv-topic-input"), { target: { value: "不能静默丢失" } });
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });
});
