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

  it("MS-UI-1 Gate (R01-R03): verifies Executive Answer-First Bar, 11-Sector Wedge vs Trap Hub, Project Search, One-Click Slot Pre-Fill, and Demo Sandbox", async () => {
    listProjectsMock.mockResolvedValueOnce([
      { id: "proj-alpha", name: "Alpha Retail AI Pilot", status: "active" },
      { id: "proj-beta", name: "Beta Logistics Triage", status: "active" },
    ]);

    const hubView = render(<ConsultingHubScreen />);

    await waitFor(() => {
      expect(screen.getByTestId("consulting-project-link-proj-alpha")).toBeTruthy();
      expect(screen.getByTestId("consulting-project-link-proj-beta")).toBeTruthy();
    });

    // R02: 11-Sector First-Principles Wedge vs AI-Theater Trap Card updates dynamically
    const fpCard = screen.getByTestId("sector-first-principles-card");
    expect(fpCard.textContent).toContain("S01");
    fireEvent.click(screen.getByTestId("sector-btn-S03"));
    expect(screen.getByTestId("sector-first-principles-card").textContent).toContain(
      "S03",
    );
    expect(screen.getByTestId("sector-ai-native-wedge").textContent).toContain("BOM");
    expect(screen.getByTestId("sector-ai-theater-trap").textContent).toContain("RAG");

    // R02: Live project search filter + empty state
    const searchInput = screen.getByTestId("consulting-project-search");
    fireEvent.change(searchInput, { target: { value: "Logistics" } });
    expect(screen.queryByTestId("consulting-project-link-proj-alpha")).toBeNull();
    expect(screen.getByTestId("consulting-project-link-proj-beta")).toBeTruthy();

    fireEvent.change(searchInput, { target: { value: "NonExistent999" } });
    expect(screen.getByTestId("empty")).toBeTruthy();

    // R02: 1-Click Interactive Demo Sandbox navigation
    fireEvent.click(screen.getByTestId("open-interactive-demo-btn"));
    expect(pushMock).toHaveBeenCalledWith("/consulting/demo-hotel-h17");

    hubView.unmount();

    // R01 & R03: Standalone Interactive Demo Sandbox + Executive Answer-First Bar + Quick-Fill Slot
    render(<ConsultingIoWorkbench projectId="demo-hotel-h17" />);

    await waitFor(() => {
      expect(screen.getByTestId("executive-answer-first-bar")).toBeTruthy();
      expect(screen.getByTestId("demo-sandbox-badge")).toBeTruthy();
    });

    // R01: Separation-of-duties gate in Demo Sandbox (consulting persona cannot self-approve its own submitted output)
    fireEvent.click(screen.getByTestId("handoff-accept-demo-stk-orphan-out"));
    await waitFor(() => {
      expect(screen.getByTestId("err-consulting-action").textContent).toContain(
        "职责分离门禁拦截",
      );
    });

    // Switch persona to client_biz -> now blocked by MISSING_SOURCE_STICKIES on orphan output!
    fireEvent.click(screen.getByTestId("sandbox-persona-client-biz"));
    fireEvent.click(screen.getByTestId("handoff-accept-demo-stk-orphan-out"));
    await waitFor(() => {
      expect(screen.getByTestId("err-consulting-action").textContent).toContain(
        "溯源门禁拦截",
      );
    });

    // R03: One-Click Slot Quick-Fill opens composer with bound slot context & posts sticky
    fireEvent.click(screen.getByTestId("quick-fill-slot-in-pain-fact"));
    expect(screen.getByTestId("standardized-sticky-composer")).toBeTruthy();
    expect(screen.getByTestId("composer-slot-context").textContent).toContain(
      "in_pain_fact",
    );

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

  it("MS-UI-2 Gate (R04-R07): verifies Workshop Facilitation Bar, Team Chips, Votes-Frozen Banner, 2x2 Score Nudging, Anti-AI-Theater Card, and 1-Click Evidence Link", async () => {
    render(<ConsultingIoWorkbench projectId="demo-hotel-h17" />);

    await waitFor(() => {
      expect(screen.getByTestId("board-view-io-swimlane")).toBeTruthy();
    });

    // R07: Anti-AI-Theater 3-Point First-Principles Check renders in Decision Copilot
    expect(screen.getByTestId("anti-ai-theater-card")).toBeTruthy();

    // R05: High-vote sticky with open blocking objection displays Votes-Frozen banner
    expect(screen.getByTestId("objection-freezes-votes-banner")).toBeTruthy();

    // R04: 6-Team Filter Chip focuses frontline voice and hides non-frontline stickies
    const frontlineChip = screen.getByTestId("team-filter-frontline");
    fireEvent.click(frontlineChip);
    expect(frontlineChip.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("board-sticky-demo-stk-fact-1")).toBeTruthy();
    expect(screen.queryByTestId("board-sticky-demo-stk-fence-1")).toBeNull();

    // Reset workshop filters
    fireEvent.click(screen.getByTestId("workshop-filter-reset"));
    expect(screen.getByTestId("board-sticky-demo-stk-fence-1")).toBeTruthy();

    // R05: Inline objection resolution clears Votes-Frozen banner
    fireEvent.change(
      screen.getByTestId("resolve-objection-input-demo-stk-fence-1"),
      { target: { value: "已明确夜班副理 5 分钟内接手并锁定 PMS 只读权限" } },
    );
    fireEvent.click(screen.getByTestId("resolve-objection-demo-stk-fence-1"));
    await waitFor(() => {
      expect(screen.queryByTestId("objection-freezes-votes-banner")).toBeNull();
    });

    // R07: 1-Click Quick-Link Evidence resolves orphan output & unblocks independent client_biz sign-off
    fireEvent.click(
      screen.getByTestId("quick-link-evidence-demo-stk-orphan-out"),
    );
    await waitFor(() => {
      expect(
        screen.queryByTestId("quick-link-evidence-demo-stk-orphan-out"),
      ).toBeNull();
    });

    fireEvent.click(screen.getByTestId("sandbox-persona-client-biz"));
    fireEvent.click(screen.getByTestId("handoff-accept-demo-stk-orphan-out"));
    await waitFor(() => {
      expect(
        screen.queryByTestId("handoff-accept-demo-stk-orphan-out"),
      ).toBeNull();
    });

    // R06: 2x2 Impact x Risk Matrix prescriptions & live score nudging across quadrants
    fireEvent.click(screen.getByTestId("lens-impact-risk-matrix"));
    expect(screen.getByTestId("matrix-prescription-q1")).toBeTruthy();
    expect(screen.getByTestId("matrix-prescription-q4")).toBeTruthy();

    const q1Before = screen.getByTestId("matrix-q1");
    expect(q1Before.textContent).toContain("金卡住客 11:40 申请 16:00 延退");

    fireEvent.click(screen.getByTestId("nudge-risk-up-demo-stk-fact-1"));
    await waitFor(() => {
      expect(screen.getByTestId("matrix-q2").textContent).toContain(
        "金卡住客 11:40 申请 16:00 延退",
      );
    });
  });

  it("MS-UI-3 Gate (R08-R10): verifies Human-AI Contract Strip, <=5m Rollback Drill Timer, Rookie Blind Mode, TPL-06 Net-Value Ledger & Revocation, and 7-State Error Retry", async () => {
    const demoView = render(<ConsultingIoWorkbench projectId="demo-hotel-h17" />);

    await waitFor(() => {
      expect(screen.getByTestId("human-ai-contract-strip")).toBeTruthy();
    });

    // R08: All 4 Human-AI Contract Pillars render
    expect(screen.getByTestId("contract-pillar-readonly-inputs")).toBeTruthy();
    expect(screen.getByTestId("contract-pillar-candidate-drafts")).toBeTruthy();
    expect(screen.getByTestId("contract-pillar-zero-writeback")).toBeTruthy();
    expect(screen.getByTestId("contract-pillar-human-signoff")).toBeTruthy();

    // R09: Rookie Blind Rehearsal Mode masks consultant hints & pauses AI drafting
    expect(screen.getByTestId("slot-hint-in-pain-fact")).toBeTruthy();
    const blindBtn = screen.getByTestId("rookie-blind-mode-toggle");
    fireEvent.click(blindBtn);
    expect(blindBtn.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("rookie-blind-mode-banner")).toBeTruthy();
    expect(screen.getByTestId("rookie-ai-paused-notice")).toBeTruthy();
    expect(screen.queryByTestId("slot-hint-in-pain-fact")).toBeNull();

    // Exit blind mode restores hints
    fireEvent.click(blindBtn);
    expect(screen.getByTestId("slot-hint-in-pain-fact")).toBeTruthy();

    // R08: TPL-05 <=5-Min Manual Rollback Drill Timer (<=300s pass vs >300s breach)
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

    fireEvent.change(secInput, { target: { value: "365" } });
    expect(
      screen.getByTestId("rollback-drill-verdict-badge").textContent,
    ).toContain("365s > 300s");

    // R09: TPL-06 Zero-AI Net-Value Ledger & Stage 09 Consultant Write Revocation
    fireEvent.click(screen.getByTestId("template-tab-TPL-06"));
    expect(screen.getByTestId("zero-ai-net-value-panel")).toBeTruthy();
    expect(screen.getByTestId("zero-ai-gate-banner")).toBeTruthy();

    fireEvent.click(screen.getByTestId("revoke-consultants-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("consultant-revoked-badge")).toBeTruthy();
    });

    // External consultant persona write attempt after revocation is blocked!
    fireEvent.click(
      screen.getByTestId("quick-fill-slot-in-blind-takeover-fact"),
    );
    fireEvent.change(screen.getByTestId("sticky-title-input"), {
      target: { value: "外部顾问撤权后尝试越权写入" },
    });
    fireEvent.change(screen.getByTestId("sticky-body-input"), {
      target: { value: "验证 CONSULTANT_ACCESS_REVOKED 门禁" },
    });
    fireEvent.click(screen.getByTestId("sticky-submit-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("err-consulting-action").textContent).toContain(
        "撤权门禁拦截",
      );
    });

    demoView.unmount();

    // R10: 7-State Defensive Loading Skeleton + Error + Retry recovery CTA on live backend route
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

    // Verify workshop phase toggle and boundary toggle aria-pressed states
    const conflictPhaseBtn = screen.getByTestId("workshop-phase-conflict");
    fireEvent.click(conflictPhaseBtn);
    expect(conflictPhaseBtn.getAttribute("aria-pressed")).toBe("true");
  });
});
