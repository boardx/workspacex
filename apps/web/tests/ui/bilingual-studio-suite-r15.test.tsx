import * as React from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { interview, research as researchContract } from "@repo/contracts";
import { I18nProvider, useI18n } from "@/lib/i18n/provider";
import type { Locale } from "@/lib/i18n/locale";
import { translate } from "@/lib/i18n/messages";
import {
  studioSuiteBilingualEn,
  studioSuiteBilingualZhCN,
} from "@/lib/i18n/namespaces/studio-suite-bilingual";
import { StudioHistoryFilters, StudioHistoryHeader } from "@/components/studio/studio-history";
import {
  GuidedResearchPlanDetails,
  GuidedResearchRuntimeProgress,
  ResearchChapterTasks,
  getResearchStageLabel,
  researchStageMessageKeys,
} from "@/components/research-studio/guided-research-runtime-progress";
import { CreateGuidedResearchDialog } from "@/components/research-studio/create-guided-research-dialog";
import { GuidedResearchReportTimeline } from "@/components/research-studio/guided-research-report-timeline";
import { GuidedResearchSources } from "@/components/research-studio/guided-research-sources";
import {
  INTERVIEW_STATUS_LABEL,
  interviewStatusLabel,
} from "@/lib/interview-status-copy";
import { interviewCategoryText } from "@/lib/interview-category-text";
import { INTERVIEW_PERSONA_CATEGORIES } from "@/lib/interview-personas/persona-library";
import { InterviewExpertLibrary } from "@/components/itv/interview-expert-library";
import { InterviewSourceReportReview } from "@/components/itv/interview-source-report-review";
import { SurveyCollectionSettingsEditor } from "@/components/survey/live/collection-settings";
import { SurveyImportWorkspace } from "@/components/survey/live/survey-import-workspace";
import { RealtimeTranscriptionWorkspace } from "@/components/rec/realtime-transcription-workspace";
import { TranscriptionHistory, toHistoryItem } from "@/components/rec/transcription-history";
import { runtimeFixture } from "../guided-runtime-fixture";

const mocks = vi.hoisted(() => ({
  replace: vi.fn(),
  push: vi.fn(),
  customExperts: vi.fn(),
  listTranscriptions: vi.fn(),
  listTranscriptionTags: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: mocks.replace, push: mocks.push }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/lib/interview-expert-library-api", () => ({
  loadCustomInterviewExperts: mocks.customExperts,
  createCustomInterviewExpert: vi.fn(),
}));

vi.mock("@/lib/live-personal-transcriptions", async (original) => ({
  ...(await original<typeof import("@/lib/live-personal-transcriptions")>()),
  listPersonalTranscriptions: mocks.listTranscriptions,
  listPersonalTranscriptionTags: mocks.listTranscriptionTags,
}));

const CJK_OR_FULLWIDTH_PATTERN = /[\u3000-\u303f\u4e00-\u9fff\uff00-\uffef]/u;

function assertNoCjkInElement(root: HTMLElement) {
  expect(root.textContent ?? "").not.toMatch(CJK_OR_FULLWIDTH_PATTERN);
  for (const el of [root, ...Array.from(root.querySelectorAll<HTMLElement>("*"))]) {
    for (const attr of ["aria-label", "placeholder", "title"]) {
      const value = el.getAttribute(attr);
      if (value) expect(value).not.toMatch(CJK_OR_FULLWIDTH_PATTERN);
    }
  }
}

let switchLocale: (next: Locale) => void;
function LocaleController() {
  const { setLocale } = useI18n();
  switchLocale = setLocale;
  return null;
}

function renderWithLocale(ui: React.ReactNode, initialLocale: Locale = "en") {
  return render(
    <I18nProvider initialLocale={initialLocale}>
      <LocaleController />
      {ui}
    </I18nProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  sessionStorage.clear();
  mocks.customExperts.mockResolvedValue({ items: [] });
  mocks.listTranscriptions.mockResolvedValue({ items: [], nextCursor: null });
  mocks.listTranscriptionTags.mockResolvedValue({ tags: [] });
});

afterEach(() => {
  cleanup();
});

describe("R15 Studio Suite Bilingual Parity", () => {
  it("enforces strict 1:1 key parity and zero CJK characters in studioSuiteBilingualEn", () => {
    const zhKeys = Object.keys(studioSuiteBilingualZhCN).sort();
    const enKeys = Object.keys(studioSuiteBilingualEn).sort();
    expect(enKeys).toEqual(zhKeys);
    expect(enKeys.length).toBeGreaterThanOrEqual(150);

    for (const [key, value] of Object.entries(studioSuiteBilingualEn)) {
      expect(value.trim().length, `empty English translation for ${key}`).toBeGreaterThan(0);
      expect(value, `unexpected CJK character in English key ${key}`).not.toMatch(
        CJK_OR_FULLWIDTH_PATTERN,
      );
    }
  });

  describe("Deep Research & Studio History", () => {
    it("localizes StudioHistoryHeader and StudioHistoryFilters in zh-CN and en with zero CJK in English", () => {
      const { container } = renderWithLocale(
        <div>
          <StudioHistoryHeader
            business="research"
            description="Manage saved research sessions"
            count={4}
            createTestId="studio-create"
            onCreate={vi.fn()}
          />
          <StudioHistoryFilters
            business="research"
            prefix="studio-test"
            tags={["energy", "europe"]}
            selectedTags={["energy"]}
            onTagsChange={vi.fn()}
            query=""
            onQueryChange={vi.fn()}
            sort="recent"
            onSortChange={vi.fn()}
          />
        </div>,
        "en",
      );

      expect(screen.getByRole("heading", { name: "research history" })).toBeVisible();
      expect(screen.getByTestId("studio-create")).toHaveTextContent("New research");
      expect(screen.getByTestId("studio-test-search")).toHaveAttribute(
        "placeholder",
        "Search research by name or tag",
      );
      assertNoCjkInElement(container);

      act(() => switchLocale("zh-CN"));
      expect(screen.getByRole("heading", { name: "历史research" })).toBeVisible();
      expect(screen.getByTestId("studio-test-sort")).toHaveTextContent("最近更新");
    });

    it("localizes GuidedResearchRuntimeProgress, ResearchChapterTasks, and GuidedResearchPlanDetails in en and zh-CN", () => {
      const base = runtimeFixture("research");
      const englishRuntime = {
        ...base,
        busy: false,
        errorCode: "RESEARCH_WORKFLOW_UNAVAILABLE",
        outline: [
          {
            id: "sec-1",
            title: "Market Structure",
            questions: ["How is utility storage procured?"],
            enabled: true,
            order: 0,
          },
        ],
        researchPlan: {
          optimizedQuestion: "What drives utility storage adoption in Germany?",
          overview: "Cross-validate grid policy and auction data.",
        },
        tasks: [
          {
            ...base.tasks[0]!,
            id: "task-1",
            sectionId: "sec-1",
            title: "Grid auction rules",
            objective: "Collect regulator auction terms",
            query: "BNetzA battery storage auction 2026",
            deliverables: ["Auction tariff summary"],
            status: "failed" as const,
            attempts: researchContract.GUIDED_RESEARCH_SEARCH_ATTEMPT_LIMIT,
            errorCode: "SEARCH_TIMEOUT",
            searchAttempts: Array.from(
              { length: researchContract.GUIDED_RESEARCH_SEARCH_ATTEMPT_LIMIT },
              (_, idx) => ({
                query: `BNetzA storage query ${idx + 1}`,
                status: "failed" as const,
                errorCode: null,
              }),
            ),
          },
        ],
        progress: { stage: "searching" as const, completed: 1, total: 1, sectionId: "sec-1" },
      };

      for (const stage of Object.keys(researchStageMessageKeys) as (keyof typeof researchStageMessageKeys)[]) {
        expect(getResearchStageLabel(stage)).toMatch(/[\u4e00-\u9fff]/u);
        expect(getResearchStageLabel(stage, "en")).not.toMatch(CJK_OR_FULLWIDTH_PATTERN);
      }

      const { container } = renderWithLocale(
        <div>
          <GuidedResearchRuntimeProgress state={englishRuntime} />
          <ResearchChapterTasks state={englishRuntime} />
          <GuidedResearchPlanDetails state={englishRuntime} errors={{}} />
        </div>,
        "en",
      );

      expect(screen.getByRole("status")).toHaveTextContent(
        "Processed 1 / 1 · Succeeded 0 · Failed 1 · Paused",
      );
      expect(
        screen.getByText("Automatic search attempt limit reached. Add sources or adjust the research plan."),
      ).toBeInTheDocument();
      assertNoCjkInElement(container);

      act(() => switchLocale("zh-CN"));
      expect(screen.getByRole("status")).toHaveTextContent("已处理 1 / 1 · 成功 0 · 失败 1 · 已暂停");
      expect(
        screen.getByText("已达自动检索尝试上限，请补充来源或调整研究计划。"),
      ).toBeInTheDocument();
    });

    it("localizes CreateGuidedResearchDialog in en and zh-CN with zero CJK in English", () => {
      const { baseElement } = renderWithLocale(
        <CreateGuidedResearchDialog open onOpenChange={vi.fn()} onContinue={vi.fn()} />,
        "en",
      );

      expect(screen.getByRole("heading", { name: "Create research" })).toBeVisible();
      expect(screen.getByTestId("research-create-name")).toHaveValue("Untitled research");
      expect(screen.getByTestId("research-create-submit")).toHaveTextContent("Start research");
      assertNoCjkInElement(baseElement as HTMLElement);

      act(() => switchLocale("zh-CN"));
      expect(screen.getByRole("heading", { name: "创建研究" })).toBeVisible();
      expect(screen.getByTestId("research-create-submit")).toHaveTextContent("进入研究");
    });

    it("localizes GuidedResearchReportTimeline and GuidedResearchSources with zero CJK in English", () => {
      const base = runtimeFixture("report");
      const timelineState = {
        ...base,
        outline: [{ id: "o1", title: "Grid Policy", questions: ["Q1"], enabled: true, order: 0 }],
        busy: false,
        reportTimeline: [
          { id: "ev", stage: "evidence" as const, status: "completed" as const, attempts: 1, completed: 4, total: 4 },
          { id: "ch", stage: "chapter" as const, sectionId: "o1", status: "warning" as const, attempts: 1 },
        ],
      };

      const { container } = renderWithLocale(
        <div>
          <GuidedResearchReportTimeline state={timelineState} interrupted />
          <GuidedResearchSources sources={[]} disabled={false} onAdd={vi.fn()} onRemove={vi.fn()} />
        </div>,
        "en",
      );

      expect(screen.getByTestId("research-report-timeline")).toHaveTextContent(
        "Execution interrupted. Saved progress can still be resumed.",
      );
      fireEvent.click(screen.getByRole("button", { name: "Add source" }));
      expect(screen.getByLabelText("Source URL")).toBeVisible();
      assertNoCjkInElement(container);

      act(() => switchLocale("zh-CN"));
      expect(screen.getByLabelText("来源链接")).toBeVisible();
    });
  });

  describe("Digital Interview", () => {
    it("provides locale-aware INTERVIEW_STATUS_LABEL / interviewStatusLabel and interviewCategoryText with zh-CN default fallbacks", () => {
      for (const status of interview.DigitalInterviewStatus.options) {
        const key = INTERVIEW_STATUS_LABEL[status];
        expect(interviewStatusLabel(status)).toBe(translate("zh-CN", key));
        expect(interviewStatusLabel(status, "zh-CN")).toMatch(/[\u4e00-\u9fff]/u);
        const enLabel = interviewStatusLabel(status, "en");
        expect(enLabel).toBe(translate("en", key));
        expect(enLabel).not.toMatch(CJK_OR_FULLWIDTH_PATTERN);
      }
      expect(interviewStatusLabel("archived", "en")).not.toMatch(CJK_OR_FULLWIDTH_PATTERN);
      expect(interviewStatusLabel("custom_raw_status", "en")).toBe("custom_raw_status");

      expect(INTERVIEW_PERSONA_CATEGORIES.length).toBe(17);
      for (const category of INTERVIEW_PERSONA_CATEGORIES) {
        expect(interviewCategoryText(category)).toBe(category);
        expect(interviewCategoryText(category, "zh-CN")).toBe(category);
        const enCategory = interviewCategoryText(category, "en");
        expect(enCategory).not.toMatch(CJK_OR_FULLWIDTH_PATTERN);
      }
      expect(interviewCategoryText("Custom Category", "en")).toBe("Custom Category");
    });

    it("renders InterviewExpertLibrary and InterviewSourceReportReview with zero CJK in English", async () => {
      mocks.customExperts.mockResolvedValue({
        items: [
          {
            expertId: "exp-en-1",
            createdAt: "2026-12-01T00:00:00.000Z",
            updatedAt: "2026-12-01T00:00:00.000Z",
            fields: {
              name: "Grid Procurement Director",
              role: "Utility Infrastructure Buyer",
              domains: "Energy Storage",
              focus: "Grid compliance and vendor qualification",
              style: "Direct and evidence-oriented",
              bio: "Oversees utility-scale battery procurement across European grids.",
              limits: "Simulated profile; not real participant testimony.",
            },
          },
        ],
      });

      const reportEnvelope = {
        interviewId: "itv-r15",
        version: 1,
        revisionId: "rev-1",
        review: { status: "changes_requested" as const, note: null, reviewedAt: "2026-12-01T00:00:00.000Z", reviewedBy: "actor-1", documentId: "doc-report", documentVersion: 1, contentHash: "a".repeat(64) },
        documents: [
          {
            documentId: "doc-report",
            step: "report" as const,
            title: "Interview Report",
            markdown: "# Findings",
            version: 1,
            contentHash: "a".repeat(64),
            evidenceMode: "simulated" as const,
            updatedAt: "2026-12-01T00:00:00.000Z",
          },
        ],
      };

      const { container } = renderWithLocale(
        <div>
          <InterviewExpertLibrary includeBuiltins={false} onSelect={vi.fn()} />
          <InterviewSourceReportReview source={reportEnvelope as never} onSaved={vi.fn()} />
        </div>,
        "en",
      );

      expect(await screen.findByText("Grid Procurement Director")).toBeVisible();
      expect(screen.getByText("Manual review: Changes requested")).toBeVisible();
      expect(screen.getByRole("button", { name: "Approve report" })).toBeDisabled();
      assertNoCjkInElement(container);

      act(() => switchLocale("zh-CN"));
      expect(screen.getByText("人工复核：要求修改")).toBeVisible();
      expect(screen.getByRole("button", { name: "批准报告" })).toBeDisabled();
    });
  });

  describe("Survey", () => {
    it("renders SurveyCollectionSettingsEditor and SurveyImportWorkspace in en and zh-CN with zero CJK in English", () => {
      const { container } = renderWithLocale(
        <div>
          <SurveyCollectionSettingsEditor
            markdown="invalid-publication-markdown"
            locked={false}
            onChange={vi.fn()}
          />
          <SurveyImportWorkspace draft={null} projectId={null} />
        </div>,
        "en",
      );

      expect(screen.getByRole("textbox", { name: "Success-page Markdown" })).toHaveValue(
        "Submitted successfully. Thank you for participating.",
      );
      expect(
        screen.getByText("Import details are invalid. Return to the survey list and create again."),
      ).toBeVisible();
      assertNoCjkInElement(container);

      act(() => switchLocale("zh-CN"));
      expect(
        screen.getByText("导入信息无效，请返回问卷列表重新创建。"),
      ).toBeVisible();
    });
  });

  describe("Realtime Recording", () => {
    it("localizes toHistoryItem with zh-CN default fallback and renders RealtimeTranscriptionWorkspace & TranscriptionHistory with zero CJK in English", async () => {
      const summary = {
        sessionId: "rec-1",
        name: "Q4 Customer Discovery Call",
        tags: ["discovery"],
        status: "idle" as const,
        durationMs: 125_000,
        createdAt: "2026-12-01T00:00:00.000Z",
        updatedAt: "2026-12-01T00:00:00.000Z",
      };

      const zhItem = toHistoryItem(summary);
      expect(zhItem.project).toBe("个人转录");
      expect(zhItem.owner).toBe("我");

      const enItem = toHistoryItem(summary, "en");
      expect(enItem.project).toBe("Personal transcription");
      expect(enItem.owner).toBe("Me");
      expect(enItem.summary).not.toMatch(CJK_OR_FULLWIDTH_PATTERN);

      const { container } = renderWithLocale(
        <div>
          <RealtimeTranscriptionWorkspace
            session={{ ...summary, content: "Grid operators prioritize cycle life and fire safety." }}
            streamState="recording"
            onBack={vi.fn()}
            onStart={vi.fn()}
            onStop={vi.fn()}
            onSaveContent={vi.fn(async () => undefined)}
          />
          <TranscriptionHistory uiState="empty" />
        </div>,
        "en",
      );

      expect(await screen.findByTestId("rec-mic-readiness-banner")).toHaveTextContent("Check mic");
      const searchInput = screen.getByTestId("rec-live-search");
      fireEvent.change(searchInput, { target: { value: "Grid" } });
      expect(screen.getByTestId("rec-live-search-count")).toHaveTextContent("1 match");
      assertNoCjkInElement(container);

      act(() => switchLocale("zh-CN"));
      expect(screen.getByTestId("rec-mic-readiness-banner")).toHaveTextContent("检测麦克风");
      expect(screen.getByTestId("rec-live-search-count")).toHaveTextContent("1 处匹配");
    });
  });
});
