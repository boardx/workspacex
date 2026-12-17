import * as React from "react";
import { interviewMarkdown } from "@repo/contracts";
import type { SurveyRuntime } from "@repo/contracts/survey-runtime";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const routerMocks = vi.hoisted(() => ({
  push: vi.fn(),
  replace: vi.fn(),
}));

const apiMocks = vi.hoisted(() => ({
  apiRequest: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => routerMocks,
  usePathname: () => "/research",
  useSearchParams: () => new URLSearchParams("guest=1"),
}));

vi.mock("@/lib/api-client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api-client")>();
  return {
    ...actual,
    apiRequest: apiMocks.apiRequest,
  };
});

import { ApiError } from "@/lib/api-client";
import { DigitalInterviewCreateModal } from "@/components/itv/digital-interview-create-modal";
import { InterviewMarkdownWorkbench } from "@/components/itv/interview-markdown-workbench";
import { QuickDigitalInterview } from "@/components/itv/quick-digital-interview";
import { GuidedResearchLive } from "@/components/research-studio/guided-research-live";
import { ResearchIntake } from "@/components/research-studio/research-intake";
import { PublicSurveyForm } from "@/components/survey/live/public-survey-form";
import { LiveSurveyWorkspace } from "@/components/survey/live/survey-workspace";
import { createGuestSurvey } from "@/lib/guest-workspace-store";
import { loadDigitalInterview, loadInterviewMarkdown } from "@/lib/itv-guest-runtime";
import { setGuestModeActive } from "@/lib/onboarding/user-journey";

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  sessionStorage.clear();
  setGuestModeActive(true);
  // Default cloud API to offline/unauthenticated 401 so guest/local closure is exercised end-to-end.
  apiMocks.apiRequest.mockRejectedValue(new ApiError(401, "UNAUTHORIZED", null));
});

afterEach(() => {
  cleanup();
});

describe("v0.3.28 P3 Deep Interactive Modules Closure (A08, A09, C03)", () => {
  describe("A08 · Deep Research 3-step flow (guest & local desktop)", () => {
    it("completes new topic -> confirm plan -> multi-section cited report with sources > 0 in guest offline mode", async () => {
      let createdSessionId: string | undefined;
      let navigatedStep: string | undefined;

      const intakeView = render(
        <ResearchIntake
          session={null}
          workflow={null}
          onPending={vi.fn()}
          onSession={vi.fn()}
          onWorkflow={vi.fn()}
          onNavigate={(step, id) => {
            navigatedStep = step;
            createdSessionId = id;
          }}
        />,
      );

      const goalInput = screen.getByTestId("research-brief-goal");
      fireEvent.change(goalInput, {
        target: { value: "2026 企业 AI 原生知识库转型趋势" },
      });
      fireEvent.click(screen.getByTestId("research-confirm-brief"));

      await waitFor(() => {
        expect(createdSessionId).toMatch(/^guest-research-/);
      });
      expect(navigatedStep).toBe("outline");
      expect(screen.queryByTestId("err-research-create")).toBeNull();
      intakeView.unmount();

      // Step 2: Mount GuidedResearchLive on the plan stage -> auto-prepares plan -> user confirms plan.
      render(
        <GuidedResearchLive
          sessionId={createdSessionId!}
          initialNode="outline"
          visualStage="plan"
          onBack={vi.fn()}
        />,
      );

      const planPanel = await screen.findByTestId("guided-research-plan-panel");
      expect(planPanel).toHaveTextContent("2026 企业 AI 原生知识库转型趋势");

      // Confirm plan to trigger source collection & report synthesis.
      const confirmPlanBtn = within(planPanel)
        .getAllByRole("button")
        .find((btn) =>
          /确认|生成报告|开始研究|Confirm|Generate/i.test(
            btn.textContent ?? "",
          ),
        );
      expect(confirmPlanBtn).toBeDefined();
      fireEvent.click(confirmPlanBtn!);

      // Step 3: Verify structured multi-section report renders with cited sources > 0 and copy/export controls.
      const reportDoc = await screen.findByTestId("research-report-document");
      expect(reportDoc).toHaveTextContent("2026 企业 AI 原生知识库转型趋势");

      const chapters = screen.getAllByTestId("research-report-chapter");
      expect(chapters.length).toBeGreaterThanOrEqual(4);

      const referencesSection = screen.getByTestId("research-report-references");
      const referenceLinks = within(referencesSection).getAllByRole("link");
      expect(referenceLinks.length).toBeGreaterThan(0);

      expect(screen.getByTestId("research-copy-markdown")).toBeInTheDocument();
      expect(
        screen.getByTestId("research-markdown-downloads"),
      ).toBeInTheDocument();
    });

    it("auto-bootstraps prepare_plan for local Desktop SQLite grs-* sessions seeded with generatedNodes=['brief']", async () => {
      const localGrsState = {
        sessionId: "grs-local-desktop-1",
        version: 1,
        revision: 2,
        planRevision: 0,
        currentNode: "brief",
        availableNodes: ["brief"],
        brief: {
          topic: "本地桌面端知识库架构评估",
          goal: "对比本机 SQLite 与混合云知识库架构",
          timeRange: "2025-2026",
          region: "中国",
          focus: "",
        },
        directions: [],
        outline: [],
        tasks: [],
        sources: [],
        report: null,
        sourcePolicy: {
          mode: "open",
          domains: [],
          internalSourceIds: [],
          revision: 1,
        },
        completed: false,
        busy: false,
        leaseUntil: null,
        errorCode: null,
        generatedNodes: ["brief"],
        messages: [],
        proposal: null,
        modelCalls: [],
      };

      // First call returns the `grs-*` runtime from local SQLite; subsequent stream/command falls back cleanly.
      apiMocks.apiRequest.mockResolvedValueOnce(localGrsState);

      render(
        <GuidedResearchLive
          sessionId="grs-local-desktop-1"
          initialNode="outline"
          visualStage="plan"
          onBack={vi.fn()}
        />,
      );

      const planPanel = await screen.findByTestId("guided-research-plan-panel");
      expect(planPanel).toHaveTextContent("本地桌面端知识库架构评估");
    });
  });

  describe("A09 · Digital Interview end-to-end Q&A and Interview Report flow", () => {
    it("walks from creating an interview through expert selection, outline, Q&A runs, and generating a quality-gated Interview Report", async () => {
      const modalView = render(
        <DigitalInterviewCreateModal
          open
          onOpenChange={vi.fn()}
          projectId={null}
        />,
      );

      const nameInput = await screen.findByTestId("itv-create-name");
      fireEvent.change(nameInput, {
        target: { value: "企业 AI 知识工作流深度访谈" },
      });
      fireEvent.click(screen.getByTestId("itv-create-submit"));

      await waitFor(() => {
        expect(routerMocks.push).toHaveBeenCalledWith(
          expect.stringMatching(/^\/itv\/guest-itv-[^/]+\/intake$/),
        );
      });
      const pushedPath = routerMocks.push.mock.calls[0]![0] as string;
      const interviewId = pushedPath.split("/")[2]!;
      modalView.unmount();

      const identity = (await loadDigitalInterview(interviewId)) as Parameters<
        typeof InterviewMarkdownWorkbench
      >[0]["identity"];

      // 1. Intake step -> enter demand & confirm
      const wb = render(
        <InterviewMarkdownWorkbench identity={identity} step="intake" />,
      );
      const getMain = () => within(wb.container.querySelector("main")!);
      const intakeBox = await getMain().findByRole("textbox", {
        name: /研究需求|Markdown/i,
      });
      fireEvent.change(intakeBox, {
        target: {
          value:
            "# 企业 AI 知识工作流访谈需求\n\n调研研发与产品团队在深度研究、专家访谈与问卷沉淀中的核心痛点与采纳标准。",
        },
      });
      routerMocks.push.mockClear();
      fireEvent.click(
        getMain().getByRole("button", { name: /下一步|确认分析|Confirm/i }),
      );
      await waitFor(() => {
        expect(routerMocks.push).toHaveBeenCalledWith(
          `/itv/${encodeURIComponent(interviewId)}/analysis`,
        );
      });

      // 2. Analysis step -> confirm analysis (auto-seeds experts draft)
      wb.rerender(
        <InterviewMarkdownWorkbench identity={identity} step="analysis" />,
      );
      const confirmAnalysisBtn = await getMain().findByRole("button", {
        name: /确认分析|选择专家|下一步/i,
      });
      await waitFor(() => expect(confirmAnalysisBtn).toBeEnabled());
      routerMocks.push.mockClear();
      fireEvent.click(confirmAnalysisBtn);
      await waitFor(() => {
        expect(routerMocks.push).toHaveBeenCalledWith(
          `/itv/${encodeURIComponent(interviewId)}/experts`,
        );
      });

      // 3. Experts step -> verify experts are selected & confirm to generate outline questions
      wb.rerender(
        <InterviewMarkdownWorkbench identity={identity} step="experts" />,
      );
      await screen.findByTestId("itv-markdown-experts");
      const confirmExpertsBtn = await getMain().findByRole("button", {
        name: /确认专家|生成问题|下一步/i,
      });
      await waitFor(() => expect(confirmExpertsBtn).toBeEnabled());
      routerMocks.push.mockClear();
      fireEvent.click(confirmExpertsBtn);
      await waitFor(() => {
        expect(routerMocks.push).toHaveBeenCalledWith(
          `/itv/${encodeURIComponent(interviewId)}/outline`,
        );
      });

      // 4. Outline step -> verify generated interview questions & confirm to enter Q&A runs
      wb.rerender(
        <InterviewMarkdownWorkbench identity={identity} step="outline" />,
      );
      await screen.findByTestId("itv-markdown-outline");
      const confirmOutlineBtn = await getMain().findByRole("button", {
        name: /确认问题|确认提纲|开始访谈|下一步/i,
      });
      await waitFor(() => expect(confirmOutlineBtn).toBeEnabled());
      routerMocks.push.mockClear();
      fireEvent.click(confirmOutlineBtn);
      await waitFor(() => {
        expect(routerMocks.push).toHaveBeenCalledWith(
          `/itv/${encodeURIComponent(interviewId)}/runs`,
        );
      });

      // 5. Runs step -> auto-runs expert Q&A turns -> user clicks Generate Interview Report
      wb.rerender(
        <InterviewMarkdownWorkbench identity={identity} step="runs" />,
      );
      await screen.findByTestId("itv-source-runs");
      const runsTranscript = await screen.findByTestId(
        "itv-source-runs-markdown",
      );
      expect(runsTranscript.textContent?.length ?? 0).toBeGreaterThan(80);

      const generateReportBtn = getMain().getByRole("button", {
        name: /生成访谈报告|生成报告|Generate/i,
      });
      await waitFor(() => expect(generateReportBtn).toBeEnabled());
      routerMocks.push.mockClear();
      fireEvent.click(generateReportBtn);
      await waitFor(() => {
        expect(routerMocks.push).toHaveBeenCalledWith(
          `/itv/${encodeURIComponent(interviewId)}/report`,
        );
      });

      // 6. Report step -> renders full structured Interview Report passing quality analysis gates
      wb.rerender(
        <InterviewMarkdownWorkbench identity={identity} step="report" />,
      );
      const reportView = await screen.findByTestId("itv-source-report");
      expect(reportView).toHaveTextContent("结构化专家访谈报告");
      expect(
        screen.getByTestId("itv-report-copy-markdown"),
      ).toBeInTheDocument();

      const savedEnvelope = await loadInterviewMarkdown(interviewId);
      const reportDoc = savedEnvelope.documents.find(
        (d) => d.step === "report",
      );
      expect(reportDoc).toBeDefined();
      const quality = interviewMarkdown.assessInterviewReportAnalysis(
        reportDoc!.markdown,
      );
      expect(quality).toEqual({ ok: true, missing: [] });
    });

    it("supports Quick Digital Interview multi-turn Q&A and converts cleanly to a formal interview", async () => {
      render(
        <QuickDigitalInterview
          interviewId="new"
          expertId="agent-d002"
          projectId={null}
        />,
      );

      await screen.findByTestId("itv-quick-page");
      const composer = screen.getByRole("textbox", { name: /提问|问题/i });
      fireEvent.change(composer, {
        target: { value: "如何评估企业知识库首期 MVP 的关键验收指标？" },
      });
      fireEvent.click(screen.getByRole("button", { name: /发送|Send/i }));

      await waitFor(() => {
        expect(
          screen.getByText(/如何评估企业知识库首期 MVP 的关键验收指标/),
        ).toBeInTheDocument();
      });
      expect(await screen.findByText(/转为正式访谈/)).toBeInTheDocument();

      routerMocks.push.mockClear();
      fireEvent.click(screen.getByTestId("itv-convert-batch"));
      await waitFor(() => {
        expect(routerMocks.push).toHaveBeenCalledWith(
          expect.stringMatching(/^\/itv\/guest-itv-[^/]+\/setup$/),
        );
      });
    });
  });

  describe("C03 & A09 · Survey IME/focus-safe continuous typing & guest submit/stats", () => {
    it("preserves exact DOM input identity (el === document.activeElement) and zero lost characters across in-flight async auto-save & IME composition", async () => {
      vi.useFakeTimers();
      try {
        const baseSurvey: SurveyRuntime = {
          id: "focus-survey-1",
          title: "用户体验连续输入测试",
          version: 1,
          status: "draft",
          anonymity: "anonymous",
          answerRevision: 0,
          updatedAt: "2026-12-17T00:00:00.000Z",
          questions: [
            {
              id: "q-stable-1",
              order: 1,
              chapterId: "general",
              type: "single",
              title: "初始问题标题",
              required: true,
              // Intentionally omit config.optionIds initially to verify option key stability too!
              options: ["选项A", "选项B"],
            },
          ],
          template: { id: "tpl-1", title: "测试分析报告", sections: [] },
          responses: [],
          publication: null,
          report: null,
          reportBasisVersion: null,
          reportBasisAnswerRevision: null,
          reportGeneratedAt: null,
        };

        let resolveFirstSave!: (value: SurveyRuntime) => void;
        let resolveSecondSave!: (value: SurveyRuntime) => void;

        apiMocks.apiRequest
          .mockResolvedValueOnce(baseSurvey)
          .mockImplementationOnce(
            () =>
              new Promise<SurveyRuntime>((resolve) => {
                resolveFirstSave = resolve;
              }),
          )
          .mockImplementationOnce(
            () =>
              new Promise<SurveyRuntime>((resolve) => {
                resolveSecondSave = resolve;
              }),
          );

        render(<LiveSurveyWorkspace surveyId="focus-survey-1" />);

        await act(async () => {
          await Promise.resolve();
        });

        const editTitleTrigger = screen.getByRole("button", {
          name: "编辑第 1 题：初始问题标题",
        });
        fireEvent.click(editTitleTrigger);

        const questionInput = screen.getByRole("textbox", {
          name: "问题内容",
        }) as HTMLTextAreaElement;
        questionInput.focus();
        expect(document.activeElement).toBe(questionInput);

        // 1. User types initial draft and triggers debounced background auto-save (1500ms).
        fireEvent.change(questionInput, {
          target: { value: "企业知识库满意度" },
        });
        expect(document.activeElement).toBe(questionInput);

        await act(async () => {
          await vi.advanceTimersByTimeAsync(1600);
        });

        // Auto-save is now in flight ("正在自动保存…").
        expect(screen.getByText("正在自动保存…")).toBeInTheDocument();
        // CRITICAL C03 ASSERTIONS: input element MUST NOT unmount or disable or lose focus!
        expect(questionInput.isConnected).toBe(true);
        expect(questionInput).not.toBeDisabled();
        expect(document.activeElement).toBe(questionInput);

        // 2. While first auto-save is STILL in flight, user continues rapid typing + Chinese IME composition!
        fireEvent.compositionStart(questionInput);
        fireEvent.change(questionInput, {
          target: { value: "企业知识库满意度与核心痛点" },
        });
        // Pressing Enter to confirm IME candidate must NOT close inline editor!
        fireEvent.keyDown(questionInput, {
          key: "Enter",
          isComposing: true,
          keyCode: 229,
        });
        fireEvent.compositionEnd(questionInput);
        fireEvent.change(questionInput, {
          target: { value: "企业知识库满意度与核心痛点调研？" },
        });

        expect(document.activeElement).toBe(questionInput);
        expect(questionInput.value).toBe("企业知识库满意度与核心痛点调研？");

        // 3. Now the stale first save response resolves with the OLD text ("企业知识库满意度").
        await act(async () => {
          resolveFirstSave({
            ...baseSurvey,
            version: 2,
            updatedAt: "2026-12-17T00:01:00.000Z",
            questions: [
              {
                ...baseSurvey.questions[0]!,
                title: "企业知识库满意度",
              },
            ],
          });
          await Promise.resolve();
        });

        // CRITICAL C03 ASSERTIONS: stale async save response MUST NOT overwrite live typed text or drop focus!
        expect(document.activeElement).toBe(questionInput);
        expect(questionInput.value).toBe("企业知识库满意度与核心痛点调研？");

        // 4. Advance debounce timer for follow-up save of the final text and verify clean completion.
        await act(async () => {
          await vi.advanceTimersByTimeAsync(1600);
        });
        await act(async () => {
          resolveSecondSave({
            ...baseSurvey,
            version: 3,
            updatedAt: "2026-12-17T00:02:00.000Z",
            questions: [
              {
                ...baseSurvey.questions[0]!,
                title: "企业知识库满意度与核心痛点调研？",
              },
            ],
          });
          await Promise.resolve();
        });

        expect(document.activeElement).toBe(questionInput);
        expect(questionInput.value).toBe("企业知识库满意度与核心痛点调研？");

        // 5. Verify option editing also keeps exact DOM element identity when optionIds were initially absent.
        const optionTrigger = screen.getByRole("button", {
          name: /编辑选项 1/,
        });
        fireEvent.click(optionTrigger);
        const optionInput = screen.getByRole("textbox", {
          name: "选项 1",
        }) as HTMLInputElement;
        optionInput.focus();
        expect(document.activeElement).toBe(optionInput);

        fireEvent.change(optionInput, { target: { value: "非常满意（推荐）" } });
        fireEvent.change(optionInput, {
          target: { value: "非常满意（强烈推荐）" },
        });
        expect(document.activeElement).toBe(optionInput);
        expect(optionInput.value).toBe("非常满意（强烈推荐）");
      } finally {
        vi.useRealTimers();
      }
    });

    it("completes Guest Survey Design -> Publish -> Public Fill & Submit -> View Responses & Statistical Report end-to-end", async () => {
      const created = createGuestSurvey({ title: "v0.3.28 访客闭环满意度问卷" });

      // 1. Open guest survey in designer, add a single-choice question, and publish collection.
      const designer = render(
        <LiveSurveyWorkspace surveyId={created.id} initialStep="design" />,
      );
      await screen.findByDisplayValue("v0.3.28 访客闭环满意度问卷");

      fireEvent.click(screen.getByTestId("add-question-single"));
      fireEvent.click(screen.getByRole("button", { name: "发布回收" }));

      const startBtn = await screen.findByRole("button", { name: "开始回收" });
      await waitFor(() => expect(startBtn).toBeEnabled());
      fireEvent.click(startBtn);

      const linkInput = (await screen.findByLabelText(
        "答题链接",
      )) as HTMLInputElement;
      await waitFor(() => {
        expect(linkInput.value).toMatch(/\/surveys\/guest-tok-/);
      });
      const shareToken = linkInput.value.split("/surveys/")[1]!;
      designer.unmount();

      // 2. Open PublicSurveyForm with the guest share token, fill required choice, and submit response.
      const publicForm = render(<PublicSurveyForm token={shareToken} />);
      await screen.findByRole("heading", {
        name: "v0.3.28 访客闭环满意度问卷",
      });
      const radios = await screen.findAllByRole("radio");
      expect(radios.length).toBeGreaterThanOrEqual(2);
      fireEvent.click(radios[0]!);
      fireEvent.click(screen.getByRole("button", { name: /提交|Submit/i }));

      expect(await screen.findByRole("status")).toHaveTextContent(/提交成功/);
      publicForm.unmount();

      // 3. Re-open workspace on Responses & Report steps to verify response count = 1 and statistical report generation.
      const resultsView = render(
        <LiveSurveyWorkspace surveyId={created.id} initialStep="responses" />,
      );
      const responseRegion = await screen.findByRole("region", {
        name: "答卷列表",
      });
      expect(responseRegion).toHaveTextContent("1");

      resultsView.rerender(
        <LiveSurveyWorkspace surveyId={created.id} initialStep="report" />,
      );
      const genReportBtn = await screen.findByRole("button", {
        name: "生成报告",
      });
      fireEvent.click(genReportBtn);

      expect(
        await screen.findByRole("heading", {
          name: "v0.3.28 访客闭环满意度问卷分析报告",
        }),
      ).toBeInTheDocument();
      expect(
        screen.getByTestId("survey-report-generated-at"),
      ).toBeInTheDocument();
    });
  });
});
