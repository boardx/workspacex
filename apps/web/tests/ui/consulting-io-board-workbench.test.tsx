import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import {
  STANDARD_IO_TEMPLATES,
  type ConsultingIoBoardReadModel,
} from "@repo/contracts/consulting-io-board";

const pushMock = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: pushMock,
    replace: vi.fn(),
    refresh: vi.fn(),
    prefetch: vi.fn(),
    back: vi.fn(),
    forward: vi.fn(),
  }),
  usePathname: () => "/consulting",
}));

vi.mock("@/components/session/session-provider", () => ({
  useOptionalSession: () => ({
    status: "authenticated",
    session: {
      sessionToken: "tok-test",
      userId: "user-consultant-1",
      orgIds: ["org-consulting-test"],
      currentOrgId: "org-consulting-test",
      expiresAt: "2027-01-01T00:00:00.000Z",
    },
    identity: null,
    organizations: [],
    error: null,
  }),
}));

vi.mock("@/lib/i18n/provider", () => ({
  useI18n: () => ({
    locale: "zh-CN",
    t: (key: string) => key,
  }),
}));

const listProjectsMock = vi.fn();
const createProjectMock = vi.fn();
vi.mock("@/lib/live-projects", () => ({
  listProjects: (...args: unknown[]) => listProjectsMock(...args),
  createProject: (...args: unknown[]) => createProjectMock(...args),
}));

const getConsultingWorkbenchMock = vi.fn();
const bootstrapConsultingWorkbenchMock = vi.fn();
const upsertConsultingStickyMock = vi.fn();
const interactConsultingStickyMock = vi.fn();
const aiCoCreateConsultingStickiesMock = vi.fn();
const decideConsultingHandoffMock = vi.fn();
const syncConsultingBoardToWhiteboardMock = vi.fn();

vi.mock("@/lib/live-consulting-io-board", () => ({
  getConsultingWorkbench: (...args: unknown[]) => getConsultingWorkbenchMock(...args),
  bootstrapConsultingWorkbench: (...args: unknown[]) =>
    bootstrapConsultingWorkbenchMock(...args),
  upsertConsultingSticky: (...args: unknown[]) => upsertConsultingStickyMock(...args),
  interactConsultingSticky: (...args: unknown[]) => interactConsultingStickyMock(...args),
  aiCoCreateConsultingStickies: (...args: unknown[]) =>
    aiCoCreateConsultingStickiesMock(...args),
  decideConsultingHandoff: (...args: unknown[]) => decideConsultingHandoffMock(...args),
  syncConsultingBoardToWhiteboard: (...args: unknown[]) =>
    syncConsultingBoardToWhiteboardMock(...args),
}));

const createBoardMock = vi.fn();
vi.mock("@/lib/live-whiteboard", () => ({
  createBoard: (...args: unknown[]) => createBoardMock(...args),
}));

import { ConsultingHubScreen } from "@/components/consulting/consulting-hub-screen";
import { ConsultingIoWorkbench } from "@/components/consulting/consulting-io-workbench";

function buildFixtureWorkbench(
  overrides?: Partial<ConsultingIoBoardReadModel>,
): ConsultingIoBoardReadModel {
  return {
    projectId: "proj-h17",
    title: "云屿旅宿湖滨店 · 金卡延退 AI 转型试点",
    clientName: "云屿旅宿 · 湖滨店",
    sectorCode: "S01",
    scopePreset: "full_transformation",
    activeBoundary: "joint_project_room",
    activeTemplateId: "TPL-01",
    activeLens: "io_swimlane",
    consultantRevoked: false,
    linkedWhiteboardId: null,
    lastSyncedAt: null,
    templates: [...STANDARD_IO_TEMPLATES],
    stickies: [
      {
        id: "stk-p7",
        templateId: "TPL-01",
        ioRole: "input",
        slotKey: "in_pain_fact",
        kind: "fact",
        teamTag: "frontline",
        boundary: "joint_project_room",
        title: "渠道条款 P7 写明最晚 16:00",
        body: "前台等待核实中位数 18 分钟。",
        authorId: "user-frontline",
        authorName: "Frontline",
        impactScore: 5,
        riskScore: 2,
        isNonAiBaseline: false,
        sourceStickyIds: [],
        voteUserIds: [],
        blockingObjection: null,
        status: "draft",
        handoffToTeam: null,
        submittedByUserId: null,
        decidedByUserId: null,
        decisionReason: null,
        x: 120,
        y: 160,
        updatedAt: "2026-12-19T09:00:00.000Z",
      },
      {
        id: "stk-r3",
        templateId: "TPL-01",
        ioRole: "input",
        slotKey: "in_data_scope",
        kind: "observation",
        teamTag: "client_it",
        boundary: "joint_project_room",
        title: "当日房态 R3 上限 14:00",
        body: "只读开放 4 个字段，禁止写回。",
        authorId: "user-it",
        authorName: "Hotel IT",
        impactScore: 4,
        riskScore: 3,
        isNonAiBaseline: false,
        sourceStickyIds: [],
        voteUserIds: [],
        blockingObjection: null,
        status: "draft",
        handoffToTeam: null,
        submittedByUserId: null,
        decidedByUserId: null,
        decisionReason: null,
        x: 120,
        y: 380,
        updatedAt: "2026-12-19T09:00:00.000Z",
      },
    ],
    edges: [
      {
        id: "edg-1",
        templateId: "TPL-01",
        fromStickyId: "stk-p7",
        toStickyId: "stk-r3",
        kind: "conflicts",
      },
    ],
    decisionSummaries: STANDARD_IO_TEMPLATES.map((tpl) => ({
      templateId: tpl.templateId,
      readinessVerdict: "hold",
      completedOutputSlots: 0,
      totalOutputSlots: 4,
      inputEvidenceCount: tpl.templateId === "TPL-01" ? 2 : 0,
      openConflictCount: tpl.templateId === "TPL-01" ? 2 : 0,
      orphanOutputCount: 0,
      hasNonAiBaseline: false,
      participatingTeams: ["frontline", "client_it"],
      missingTeams: ["client_biz", "consulting"],
      signals:
        tpl.templateId === "TPL-01"
          ? [
              {
                id: "sig-conf-1",
                templateId: "TPL-01",
                severity: "blocker",
                category: "unresolved_conflict",
                title: {
                  zh: "存在未决冲突或阻断异议（涉及 2 张贴）",
                  en: "Unresolved conflict",
                },
                detail: {
                  zh: "P7 与 R3 存在时间上限冲突。",
                  en: "P7 vs R3 conflict.",
                },
                relatedStickyIds: ["stk-p7", "stk-r3"],
              },
            ]
          : [],
      nextRecommendation: {
        zh: "优先解除冲突并起草 4 个标准化输出槽。",
        en: "Resolve conflicts and draft 4 standardized outputs.",
      },
    })),
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  cleanup();
});

describe("/consulting Hub & Standardized I/O Visual Board Workbench", () => {
  it("renders /consulting Hub with 6 standardized I/O templates and creates a new engagement", async () => {
    listProjectsMock.mockResolvedValueOnce([]);
    createProjectMock.mockResolvedValueOnce({ id: "proj-new-1", name: "New Engagement" });
    bootstrapConsultingWorkbenchMock.mockResolvedValueOnce(
      buildFixtureWorkbench({ projectId: "proj-new-1" }),
    );

    render(<ConsultingHubScreen />);

    await waitFor(() => {
      expect(screen.getByTestId("empty")).toBeTruthy();
    });

    expect(screen.getByTestId("tpl-preview-TPL-01")).toBeTruthy();
    expect(screen.getByTestId("tpl-preview-TPL-06")).toBeTruthy();

    fireEvent.click(screen.getByTestId("sector-btn-S03"));
    fireEvent.click(screen.getByTestId("consulting-create-submit"));

    await waitFor(() => {
      expect(createProjectMock).toHaveBeenCalledTimes(1);
      expect(bootstrapConsultingWorkbenchMock).toHaveBeenCalledWith(
        "proj-new-1",
        expect.objectContaining({ sectorCode: "S03" }),
      );
      expect(pushMock).toHaveBeenCalledWith("/consulting/proj-new-1");
    });
  });

  it("supports 3 Board lenses, sticky-note AI co-creation, Whiteboard projection, and TPL-06 Zero-AI gate", async () => {
    const base = buildFixtureWorkbench();
    getConsultingWorkbenchMock.mockResolvedValueOnce(base);

    const withAiDraft = buildFixtureWorkbench({
      stickies: [
        ...base.stickies,
        {
          id: "stk-ai-out-1",
          templateId: "TPL-01",
          ioRole: "output",
          slotKey: "out_metric_pair",
          kind: "decision",
          teamTag: "ai_candidate",
          boundary: "joint_project_room",
          title: "[AI 候选] 输出① 成对目标与分母口径",
          body: "等待中位数 <= 10 分钟，未经核实承诺为 0。",
          authorId: "user-consultant-1",
          authorName: "AI Co-Creation Copilot",
          impactScore: 4,
          riskScore: 2,
          isNonAiBaseline: false,
          sourceStickyIds: ["stk-p7", "stk-r3"],
          voteUserIds: [],
          blockingObjection: null,
          status: "ai_suggested",
          handoffToTeam: "consulting",
          submittedByUserId: null,
          decidedByUserId: null,
          decisionReason: null,
          x: 1160,
          y: 140,
          updatedAt: "2026-12-19T09:05:00.000Z",
        },
      ],
    });
    aiCoCreateConsultingStickiesMock.mockResolvedValueOnce({
      generatedStickies: [withAiDraft.stickies[2]!],
      generatedEdges: [],
      boardSignalsUsed: base.decisionSummaries[0]!.signals,
      workbench: withAiDraft,
    });

    createBoardMock.mockResolvedValueOnce({ id: "wb-live-99" });
    syncConsultingBoardToWhiteboardMock.mockResolvedValueOnce({
      whiteboardId: "wb-live-99",
      projectedStickyCount: 3,
      projectedConnectorCount: 1,
      syncedAt: "2026-12-19T09:10:00.000Z",
      workbench: {
        ...withAiDraft,
        linkedWhiteboardId: "wb-live-99",
        lastSyncedAt: "2026-12-19T09:10:00.000Z",
      },
    });

    render(<ConsultingIoWorkbench projectId="proj-h17" />);

    await waitFor(() => {
      expect(screen.getByTestId("board-view-io-swimlane")).toBeTruthy();
    });

    // Board visual decision signal is surfaced
    expect(screen.getByTestId("decision-signal-unresolved_conflict")).toBeTruthy();

    // Switch Board visual lenses (Swimlane -> 2x2 Matrix -> Evidence Graph -> Swimlane)
    fireEvent.click(screen.getByTestId("lens-impact-risk-matrix"));
    expect(screen.getByTestId("board-view-matrix")).toBeTruthy();

    fireEvent.click(screen.getByTestId("lens-evidence-conflict-graph"));
    expect(screen.getByTestId("board-view-graph")).toBeTruthy();

    fireEvent.click(screen.getByTestId("lens-io-swimlane"));

    // Pick input sticky and invoke AI Co-Creation
    fireEvent.click(screen.getByTestId("pick-sticky-stk-p7"));
    fireEvent.click(screen.getByTestId("ai-btn-draft-outputs"));

    await waitFor(() => {
      expect(aiCoCreateConsultingStickiesMock).toHaveBeenCalledWith(
        "proj-h17",
        expect.objectContaining({
          templateId: "TPL-01",
          mode: "draft_standardized_outputs",
          pickedStickyIds: ["stk-p7"],
        }),
      );
      expect(screen.getByTestId("board-sticky-stk-ai-out-1")).toBeTruthy();
    });

    // Sync stickies & connectors to WorkspaceX Whiteboard
    fireEvent.click(screen.getByTestId("sync-to-whiteboard-btn"));
    await waitFor(() => {
      expect(syncConsultingBoardToWhiteboardMock).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId("whiteboard-sync-receipt")).toBeTruthy();
    });

    // Switch to TPL-06 and verify Zero-AI Hard Gate disables AI Co-Creation
    fireEvent.click(screen.getByTestId("template-tab-TPL-06"));
    expect(screen.getByTestId("zero-ai-gate-banner")).toBeTruthy();
  });
});
