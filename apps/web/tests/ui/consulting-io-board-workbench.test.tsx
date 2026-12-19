import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import {
  STANDARD_IO_TEMPLATES,
  type ConsultingIoBoardReadModel,
} from "@repo/contracts/consulting-io-board";
import { createWhiteboardDocument, readObjects } from "@repo/whiteboard-core";
import {
  applyYDocUpdateBase64,
  getGuestWhiteboard,
} from "@/lib/guest-whiteboard-persistence";
import { isGuestAllowedPath } from "@/lib/onboarding/user-journey";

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
  getConsultingWorkbench: (...args: unknown[]) =>
    getConsultingWorkbenchMock(...args),
  bootstrapConsultingWorkbench: (...args: unknown[]) =>
    bootstrapConsultingWorkbenchMock(...args),
  upsertConsultingSticky: (...args: unknown[]) =>
    upsertConsultingStickyMock(...args),
  interactConsultingSticky: (...args: unknown[]) =>
    interactConsultingStickyMock(...args),
  aiCoCreateConsultingStickies: (...args: unknown[]) =>
    aiCoCreateConsultingStickiesMock(...args),
  decideConsultingHandoff: (...args: unknown[]) =>
    decideConsultingHandoffMock(...args),
  syncConsultingBoardToWhiteboard: (...args: unknown[]) =>
    syncConsultingBoardToWhiteboardMock(...args),
}));

const createBoardMock = vi.fn();
vi.mock("@/lib/live-whiteboard", () => ({
  createBoard: (...args: unknown[]) => createBoardMock(...args),
}));

import { ConsultingHubScreen } from "@/components/consulting/consulting-hub-screen";
import { ConsultingIoWorkbench } from "@/components/consulting/consulting-io-workbench";
import {
  buildConsultingWhiteboardScene,
  deriveImpactRiskFromMatrixPoint,
} from "@/components/consulting/consulting-whiteboard-projection";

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
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
});

describe("/consulting Apple HIG & Canonical Fabric Whiteboard Workbench", () => {
  it("allows guest access to /consulting routes and renders gallery-first Hub with progressive creation Dialog", async () => {
    expect(isGuestAllowedPath("/consulting")).toBe(true);
    expect(isGuestAllowedPath("/consulting/demo-hotel-h17")).toBe(true);

    listProjectsMock.mockResolvedValueOnce([]);
    createProjectMock.mockResolvedValueOnce({
      id: "proj-new-1",
      name: "New Engagement",
    });
    bootstrapConsultingWorkbenchMock.mockResolvedValueOnce(
      buildFixtureWorkbench({ projectId: "proj-new-1" }),
    );

    render(<ConsultingHubScreen />);

    await waitFor(() => {
      expect(screen.getByTestId("empty")).toBeTruthy();
    });

    // Human-language 6-step journey preview renders without raw TPL jargon
    expect(screen.getByTestId("tpl-preview-TPL-01").textContent).toContain(
      "立项与边界",
    );
    expect(screen.getByTestId("tpl-preview-TPL-06").textContent).toContain(
      "独立接管",
    );

    // Progressive creation dialog opens on demand instead of cluttering landing page
    expect(screen.queryByTestId("consulting-create-submit")).toBeNull();
    fireEvent.click(screen.getByTestId("open-create-engagement-btn"));

    fireEvent.click(screen.getByTestId("sector-btn-S03"));
    expect(
      screen.getByTestId("sector-ai-native-wedge").textContent,
    ).toContain("BOM");
    expect(
      screen.getByTestId("sector-ai-theater-trap").textContent,
    ).toContain("RAG");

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

  it("projects frames, colored stickies, and connectors onto canonical @repo/whiteboard-core Whiteboard across all 3 lenses and supports 0-prerequisite 1-click AI drafting", async () => {
    const base = buildFixtureWorkbench();
    const flowScene = buildConsultingWhiteboardScene({
      isZh: true,
      template: STANDARD_IO_TEMPLATES[0]!,
      lens: "io_swimlane",
      stickies: base.stickies,
      edges: base.edges,
      highlightedStickyIds: [],
      rookieBlindMode: false,
    });
    expect(
      flowScene.canonicalObjects.filter((o) => o.kind === "frame").length,
    ).toBe(3);
    expect(
      flowScene.canonicalObjects.filter((o) => o.kind === "sticky").length,
    ).toBe(2);
    expect(
      flowScene.canonicalObjects.filter((o) => o.kind === "connector").length,
    ).toBe(1);
    expect(deriveImpactRiskFromMatrixPoint(100, 100)).toEqual({
      impactScore: 5,
      riskScore: 1,
    });
    expect(deriveImpactRiskFromMatrixPoint(980, 700)).toEqual({
      impactScore: 1,
      riskScore: 5,
    });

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
          title: "[AI 候选] 成对目标与统计基数口径",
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
      expect(screen.getByTestId("consulting-whiteboard-stage")).toBeTruthy();
      expect(screen.getByTestId("board-a11y-mirror")).toBeTruthy();
    });

    // Switch Whiteboard lenses (Flow -> 2x2 Priority Matrix -> Evidence Lineage -> Flow)
    fireEvent.click(screen.getByTestId("lens-impact-risk-matrix"));
    expect(screen.getByTestId("board-view-matrix")).toBeTruthy();

    fireEvent.click(screen.getByTestId("lens-evidence-conflict-graph"));
    expect(screen.getByTestId("board-view-graph")).toBeTruthy();

    fireEvent.click(screen.getByTestId("lens-io-swimlane"));

    // Zero-prerequisite 1-Click AI Drafting works immediately without manual pre-picking!
    const aiDraftBtn = screen.getByTestId("ai-btn-draft-outputs");
    expect(aiDraftBtn.hasAttribute("disabled")).toBe(false);
    fireEvent.click(aiDraftBtn);

    await waitFor(() => {
      expect(aiCoCreateConsultingStickiesMock).toHaveBeenCalledWith(
        "proj-h17",
        expect.objectContaining({
          templateId: "TPL-01",
          mode: "draft_standardized_outputs",
          pickedStickyIds: ["stk-p7", "stk-r3"],
        }),
      );
      expect(screen.getByTestId("board-sticky-stk-ai-out-1")).toBeTruthy();
    });

    // Sync stickies & connectors to WorkspaceX Whiteboard
    fireEvent.click(screen.getByTestId("sync-to-whiteboard-btn"));
    await waitFor(() => {
      expect(syncConsultingBoardToWhiteboardMock).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId("whiteboard-sync-receipt")).toBeTruthy();
      expect(
        screen
          .getByTestId("open-fullscreen-whiteboard-link")
          .getAttribute("href"),
      ).toBe("/studio/board/wb-live-99");
    });

    // Advance via Next Step button and verify Step 6 Zero-AI Hard Gate
    fireEvent.click(screen.getByTestId("advance-next-stage-btn"));
    expect(
      screen.getByTestId("template-tab-TPL-02").getAttribute("aria-pressed"),
    ).toBe("true");

    fireEvent.click(screen.getByTestId("template-tab-TPL-06"));
    expect(screen.getByTestId("zero-ai-gate-banner")).toBeTruthy();
  });

  it("verifies Project Search, Demo Sandbox Y.Doc Whiteboard Export, Separation-of-Duties, Evidence Gate, and Focused Sticky Composer Dialog", async () => {
    listProjectsMock.mockResolvedValueOnce([
      { id: "proj-alpha", name: "Alpha Retail AI Pilot", status: "active" },
      { id: "proj-beta", name: "Beta Logistics Triage", status: "active" },
    ]);

    const hubView = render(<ConsultingHubScreen />);

    await waitFor(() => {
      expect(
        screen.getByTestId("consulting-project-link-proj-alpha"),
      ).toBeTruthy();
      expect(
        screen.getByTestId("consulting-project-link-proj-beta"),
      ).toBeTruthy();
    });

    const searchInput = screen.getByTestId("consulting-project-search");
    fireEvent.change(searchInput, { target: { value: "Logistics" } });
    expect(
      screen.queryByTestId("consulting-project-link-proj-alpha"),
    ).toBeNull();
    expect(
      screen.getByTestId("consulting-project-link-proj-beta"),
    ).toBeTruthy();

    fireEvent.change(searchInput, { target: { value: "NonExistent999" } });
    expect(screen.getByTestId("empty")).toBeTruthy();

    fireEvent.click(screen.getByTestId("open-interactive-demo-btn"));
    expect(pushMock).toHaveBeenCalledWith("/consulting/demo-hotel-h17");

    hubView.unmount();

    render(<ConsultingIoWorkbench projectId="demo-hotel-h17" />);

    await waitFor(() => {
      expect(screen.getByTestId("executive-answer-first-bar")).toBeTruthy();
      expect(screen.getByTestId("demo-sandbox-badge")).toBeTruthy();
    });

    // Syncing Demo Sandbox materializes a real Y.Doc in guest whiteboard storage for /studio/board/[boardId]
    fireEvent.click(screen.getByTestId("sync-to-whiteboard-btn"));
    await waitFor(() => {
      expect(
        screen.getByTestId("open-fullscreen-whiteboard-link"),
      ).toBeTruthy();
    });
    const storedGuestWb = getGuestWhiteboard(
      window.localStorage,
      "guest-wb-demo-hotel-h17",
    );
    expect(storedGuestWb?.ydocUpdateBase64).toBeTruthy();
    const hydratedDoc = createWhiteboardDocument();
    expect(
      applyYDocUpdateBase64(hydratedDoc, storedGuestWb?.ydocUpdateBase64),
    ).toBe(true);
    expect(readObjects(hydratedDoc).length).toBeGreaterThanOrEqual(7);
    hydratedDoc.destroy();

    // Separation-of-duties gate in plain human language
    fireEvent.click(screen.getByTestId("handoff-accept-demo-stk-orphan-out"));
    await waitFor(() => {
      expect(screen.getByTestId("err-consulting-action").textContent).toContain(
        "需跨角色确认",
      );
    });

    // Open progressive Studio Tools drawer -> switch persona to client_biz -> blocked by MISSING_SOURCE_STICKIES
    fireEvent.click(screen.getByTestId("toggle-studio-tools-btn"));
    fireEvent.click(screen.getByTestId("sandbox-persona-client-biz"));
    fireEvent.click(screen.getByTestId("handoff-accept-demo-stk-orphan-out"));
    await waitFor(() => {
      expect(screen.getByTestId("err-consulting-action").textContent).toContain(
        "缺少现场依据",
      );
    });

    // Focused Sticky Composer Dialog opens from slot button and posts to Whiteboard
    fireEvent.click(screen.getByTestId("quick-fill-slot-in-pain-fact"));
    expect(screen.getByTestId("standardized-sticky-composer")).toBeTruthy();
    expect(screen.getByTestId("composer-slot-context")).toBeTruthy();

    fireEvent.change(screen.getByTestId("sticky-title-input"), {
      target: { value: "早高峰 11:30 退房排队实测记录" },
    });
    fireEvent.change(screen.getByTestId("sticky-body-input"), {
      target: { value: "连续 3 天实测金卡延退核对中位耗时 18.5 分钟。" },
    });
    fireEvent.click(screen.getByTestId("sticky-submit-btn"));

    await waitFor(() => {
      expect(screen.getByTestId("saved")).toBeTruthy();
    });
  });

  it("verifies Progressive Filters, Objection Resolution, 1-Click Evidence Link, 2x2 Quadrant Nudging, Rollback Timer, Rookie Blind Mode, Revocation, and Error Retry", async () => {
    const demoView = render(
      <ConsultingIoWorkbench projectId="demo-hotel-h17" />,
    );

    await waitFor(() => {
      expect(screen.getByTestId("consulting-whiteboard-stage")).toBeTruthy();
    });

    expect(screen.getByTestId("anti-ai-theater-card")).toBeTruthy();
    expect(screen.getByTestId("objection-freezes-votes-banner")).toBeTruthy();

    // Progressive filter bar opens on demand
    fireEvent.click(screen.getByTestId("toggle-board-filters-btn"));
    const frontlineChip = screen.getByTestId("team-filter-frontline");
    fireEvent.click(frontlineChip);
    expect(frontlineChip.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("board-sticky-demo-stk-fact-1")).toBeTruthy();
    expect(screen.queryByTestId("board-sticky-demo-stk-fence-1")).toBeNull();

    fireEvent.click(screen.getByTestId("workshop-filter-reset"));
    expect(screen.getByTestId("board-sticky-demo-stk-fence-1")).toBeTruthy();

    // Resolve open concern inline
    fireEvent.change(
      screen.getByTestId("resolve-objection-input-demo-stk-fence-1"),
      { target: { value: "已明确夜班副理 5 分钟内接手并锁定 PMS 只读权限" } },
    );
    fireEvent.click(screen.getByTestId("resolve-objection-demo-stk-fence-1"));
    await waitFor(() => {
      expect(
        screen.queryByTestId("objection-freezes-votes-banner"),
      ).toBeNull();
    });

    // 1-Click Quick-Link Evidence resolves orphan output & unblocks independent client_biz sign-off
    fireEvent.click(
      screen.getByTestId("quick-link-evidence-demo-stk-orphan-out"),
    );
    await waitFor(() => {
      expect(
        screen.queryByTestId("quick-link-evidence-demo-stk-orphan-out"),
      ).toBeNull();
    });

    fireEvent.click(screen.getByTestId("toggle-studio-tools-btn"));
    expect(screen.getByTestId("human-ai-contract-strip")).toBeTruthy();
    expect(screen.getByTestId("contract-pillar-readonly")).toBeTruthy();
    expect(screen.getByTestId("contract-pillar-human-signoff")).toBeTruthy();
    expect(screen.getByTestId("contract-pillar-manual-fallback")).toBeTruthy();
    expect(screen.getByTestId("contract-pillar-deputy-takeover")).toBeTruthy();

    fireEvent.click(screen.getByTestId("sandbox-persona-client-biz"));
    fireEvent.click(screen.getByTestId("handoff-accept-demo-stk-orphan-out"));
    await waitFor(() => {
      expect(
        screen.queryByTestId("handoff-accept-demo-stk-orphan-out"),
      ).toBeNull();
    });

    // Rookie Blind Mode hides slot hints & pauses AI drafting
    expect(screen.getByTestId("slot-hint-in-data-scope")).toBeTruthy();
    const blindBtn = screen.getByTestId("rookie-blind-mode-toggle");
    fireEvent.click(blindBtn);
    expect(blindBtn.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("rookie-blind-mode-banner")).toBeTruthy();
    expect(screen.getByTestId("rookie-ai-paused-notice")).toBeTruthy();
    expect(screen.queryByTestId("slot-hint-in-data-scope")).toBeNull();
    fireEvent.click(blindBtn);

    // 2x2 Impact x Risk Matrix score nudging
    fireEvent.click(screen.getByTestId("lens-impact-risk-matrix"));
    expect(screen.getByTestId("matrix-prescription-q1")).toBeTruthy();
    expect(screen.getByTestId("matrix-prescription-q4")).toBeTruthy();
    expect(screen.getByTestId("matrix-q1").textContent).toContain(
      "金卡住客 11:40 申请 16:00 延退",
    );
    fireEvent.click(screen.getByTestId("nudge-risk-up-demo-stk-fact-1"));
    await waitFor(() => {
      expect(screen.getByTestId("matrix-q2").textContent).toContain(
        "金卡住客 11:40 申请 16:00 延退",
      );
    });
    fireEvent.click(screen.getByTestId("lens-io-swimlane"));

    // Step 5 <=5-Min Manual Fallback Timer
    fireEvent.click(screen.getByTestId("template-tab-TPL-05"));
    expect(screen.getByTestId("rollback-drill-widget")).toBeTruthy();
    const secInput = screen.getByTestId("rollback-drill-seconds-input");
    fireEvent.change(secInput, { target: { value: "240" } });
    expect(
      screen.getByTestId("rollback-drill-verdict-badge").textContent,
    ).toContain("240s ≤ 300s");
    fireEvent.click(screen.getByTestId("rollback-drill-post-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("saved")).toBeTruthy();
    });

    // Step 6 Solo Takeover & External Consultant Write Revocation
    fireEvent.click(screen.getByTestId("template-tab-TPL-06"));
    expect(screen.getByTestId("zero-ai-net-value-panel")).toBeTruthy();
    fireEvent.click(screen.getByTestId("sandbox-persona-consulting"));
    fireEvent.click(screen.getByTestId("revoke-consultants-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("consultant-revoked-badge")).toBeTruthy();
    });

    fireEvent.click(
      screen.getByTestId("quick-fill-slot-in-blind-takeover-fact"),
    );
    fireEvent.change(screen.getByTestId("sticky-title-input"), {
      target: { value: "外部顾问撤权后尝试写入" },
    });
    fireEvent.change(screen.getByTestId("sticky-body-input"), {
      target: { value: "验证 CONSULTANT_ACCESS_REVOKED 门禁" },
    });
    fireEvent.click(screen.getByTestId("sticky-submit-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("err-consulting-action").textContent).toContain(
        "外部顾问写权限已收回",
      );
    });

    demoView.unmount();

    // Error & Retry state on live backend route
    getConsultingWorkbenchMock.mockRejectedValueOnce(new Error("network_down"));
    getConsultingWorkbenchMock.mockResolvedValueOnce(
      buildFixtureWorkbench({ projectId: "proj-recover-1" }),
    );

    render(<ConsultingIoWorkbench projectId="proj-recover-1" />);
    expect(screen.getByTestId("loading")).toBeTruthy();
    await waitFor(() => {
      expect(screen.getByTestId("err-consulting-workbench")).toBeTruthy();
      expect(screen.getByTestId("retry-load-workbench-btn")).toBeTruthy();
    });

    fireEvent.click(screen.getByTestId("retry-load-workbench-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("executive-answer-first-bar")).toBeTruthy();
      expect(screen.getByTestId("executive-locate-blockers-btn")).toBeTruthy();
    });
  });
});
