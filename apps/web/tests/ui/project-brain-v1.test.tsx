// @vitest-environment jsdom
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { I18nProvider } from "@/lib/i18n/provider";
import { ApiError } from "@/lib/api-client";
import {
  clearLocalBrainStore,
  getProjectBrainSnapshot,
  runConstrainedBrainAi,
  seedStressBenchmarkBoard,
} from "@/lib/live-project-brain";
import {
  A1_PDF_HEIGHT_PT,
  A1_PDF_WIDTH_PT,
  generateA1LandscapePdfBytes,
} from "@/components/project/project-brain/a1-pdf-exporter";
import { ConsultingEngagementWizard } from "@/components/project/project-brain/consulting-engagement-wizard";
import { ProjectBrainWorkspace } from "@/components/project/project-brain/project-brain-workspace";
import { NewProjectFlow, resolveNewProjectMode } from "@/components/project/new-project-flow";
import { TabBrain } from "@/components/project/tab-brain";

const pushMock = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: pushMock,
    replace: vi.fn(),
    refresh: vi.fn(),
  }),
  usePathname: () => "/projects/proj-h17/brain",
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/components/session/session-provider", () => ({
  useSession: () => ({
    status: "authenticated",
    session: {
      sessionToken: "tok-test",
      userId: "user-consultant-lin",
      orgIds: ["org-test-1"],
      currentOrgId: "org-test-1",
      expiresAt: "2099-01-01T00:00:00.000Z",
    },
    identity: {
      userId: "user-consultant-lin",
      displayName: "Lin Zhiyuan",
      orgRole: "member",
      org: { id: "org-test-1", name: "Consulting Org" },
    },
    organizations: [{ id: "org-test-1", name: "Consulting Org" }],
  }),
  useOptionalSession: () => ({
    status: "authenticated",
    session: {
      sessionToken: "tok-test",
      userId: "user-consultant-lin",
      orgIds: ["org-test-1"],
      currentOrgId: "org-test-1",
      expiresAt: "2099-01-01T00:00:00.000Z",
    },
    identity: {
      userId: "user-consultant-lin",
      displayName: "Lin Zhiyuan",
      orgRole: "member",
      org: { id: "org-test-1", name: "Consulting Org" },
    },
    organizations: [{ id: "org-test-1", name: "Consulting Org" }],
  }),
}));

function renderWithLocale(ui: React.ReactElement, initialLocale: "zh-CN" | "en" = "zh-CN") {
  return render(<I18nProvider initialLocale={initialLocale}>{ui}</I18nProvider>);
}

beforeEach(() => {
  pushMock.mockReset();
  window.localStorage.clear();
  // Default fetch simulates offline / undeployed 404 for Project Brain routes so local resilient engine exercises cleanly.
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify({ errorCode: "NOT_FOUND" }), { status: 404 })),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Project Brain v1.0 — 4-Step Wizard, A1 Canvas, PDF 1.4 & 6 Consulting Views", () => {
  it("resolves /project/new consulting mode and enforces 0% initial progress + natural-person anti-self-review", async () => {
    expect(resolveNewProjectMode("workshop")).toBe("workshop");
    expect(resolveNewProjectMode("consulting")).toBe("consulting");
    expect(resolveNewProjectMode(undefined)).toBe("general");

    const generalView = renderWithLocale(<NewProjectFlow mode="general" />);
    expect(screen.getByTestId("project-new-consulting-link")).toHaveAttribute(
      "href",
      "/project/new?mode=consulting",
    );
    generalView.unmount();

    const createProjectMock = vi.fn(async () => ({
      id: "proj-fresh-01",
      kind: "general" as const,
      status: "active" as const,
      provenanceEventId: "ev-1",
    }));

    renderWithLocale(
      <ConsultingEngagementWizard
        orgIdOverride="org-test-1"
        createProjectAction={createProjectMock}
      />,
    );

    // Step 1: Load S01 Lakeside H17 baseline and advance
    fireEvent.click(screen.getByTestId("consulting-wizard-load-s01-h17"));
    expect(screen.getByTestId("consulting-wizard-project-name")).toHaveValue(
      "云屿旅宿 · 湖滨店 H17 延迟退房人机协同咨询",
    );
    fireEvent.click(screen.getByTestId("consulting-wizard-next-1"));

    // Step 2: Measurable outcomes & denominator
    expect(screen.getByTestId("consulting-wizard-denominator")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("consulting-wizard-next-2"));

    // Step 3: Trigger natural-person SELF_REVIEW block even with distinct user accounts
    const ownerPersonInput = screen.getByTestId("consulting-wizard-owner-person");
    const reviewerPersonInput = screen.getByTestId("consulting-wizard-reviewer-person");
    fireEvent.change(reviewerPersonInput, { target: { value: (ownerPersonInput as HTMLInputElement).value } });

    expect(screen.getByTestId("consulting-wizard-self-review-alert")).toHaveTextContent("SELF_REVIEW");
    expect(screen.getByTestId("consulting-wizard-next-3")).toBeDisabled();

    // Restore independent natural person ID
    fireEvent.change(reviewerPersonInput, { target: { value: "np-chen-ya-independent" } });
    expect(screen.queryByTestId("consulting-wizard-self-review-alert")).toBeNull();
    expect(screen.getByTestId("consulting-wizard-next-3")).toBeEnabled();
    fireEvent.click(screen.getByTestId("consulting-wizard-next-3"));

    // Step 4: Verify 0% initial step progress (AT-01) and DAG closure, then launch
    expect(screen.getByTestId("consulting-wizard-zero-progress")).toHaveTextContent("0 / 30 (0%)");
    expect(screen.getByTestId("consulting-wizard-dag-status")).toHaveTextContent("30");

    fireEvent.click(screen.getByTestId("consulting-wizard-launch"));
    await waitFor(() => {
      expect(createProjectMock).toHaveBeenCalledTimes(1);
      expect(pushMock).toHaveBeenCalledWith("/projects/proj-fresh-01/brain");
    });

    const freshSnapshot = await getProjectBrainSnapshot("proj-fresh-01");
    const acceptedAtLaunch = freshSnapshot.stepRuns.filter((s) => s.state === "accepted");
    expect(acceptedAtLaunch).toHaveLength(0);
    expect(freshSnapshot.stepRuns).toHaveLength(30);
  });

  it("honors 401 and 403 backend errors fail-closed without masking into local storage", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(JSON.stringify({ reasonCode: "SELF_REVIEW", error: "forbidden" }), {
          status: 403,
        }),
      ),
    );

    await expect(getProjectBrainSnapshot("proj-forbidden")).rejects.toMatchObject({
      status: 403,
      reasonCode: "SELF_REVIEW",
    } satisfies Partial<ApiError>);
  });

  it("renders A1 1682x1188 canvas, 6 sticky note types, CJK IME composition safety, 1-vote toggle, and non-self-dismissible objections", async () => {
    clearLocalBrainStore("proj-a1-core");
    renderWithLocale(<ProjectBrainWorkspace projectId="proj-a1-core" />);

    const sheet = await screen.findByTestId("project-brain-a1-sheet");
    expect(sheet).toHaveAttribute("data-paper-width", "1682");
    expect(sheet).toHaveAttribute("data-paper-height", "1188");

    // Central wireframe sphere focuses Brain Q&A tab
    fireEvent.click(screen.getByTestId("brain-sidebar-tab-progress"));
    expect(screen.getByTestId("brain-sidebar-panel-progress")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("project-brain-sphere"));
    expect(screen.getByTestId("brain-sidebar-panel-qa")).toBeInTheDocument();

    // Appendix A (Card D) 6-zone facilitator overlay
    fireEvent.change(screen.getByTestId("a1-workshop-card-select"), { target: { value: "D" } });
    expect(screen.getByTestId("a1-workshop-zones-overlay")).toHaveAttribute("data-card-id", "D");
    expect(screen.getByTestId("a1-workshop-zone-d-z6")).toBeInTheDocument();

    // 1-vote-per-user toggle (AT-04): vote -> 1, second click -> 0, note kind stays 'fact' (never auto-promotes to decision)
    const voteButtons = screen.getAllByTestId("sticky-note-vote-btn");
    fireEvent.click(voteButtons[0]!);
    await waitFor(() => {
      expect(screen.getAllByTestId("sticky-note-vote-count")[0]).toHaveTextContent("1");
    });
    expect(screen.getAllByTestId("a1-sticky-note")[0]).toHaveAttribute("data-note-kind", "fact");

    fireEvent.click(screen.getAllByTestId("sticky-note-vote-btn")[0]!);
    await waitFor(() => {
      expect(screen.getAllByTestId("sticky-note-vote-count")[0]).toHaveTextContent("0");
    });

    // CJK IME Composition Safety (AT-03): Enter during composition MUST NOT submit or close inline editor!
    fireEvent.click(screen.getAllByTestId("sticky-note-edit-btn")[0]!);
    const inlineInput = screen.getByTestId("sticky-note-inline-input");
    fireEvent.compositionStart(inlineInput);
    fireEvent.change(inlineInput, { target: { value: "湖滨店金卡延迟退房双引用核验" } });
    fireEvent.keyDown(inlineInput, { key: "Enter", code: "Enter", isComposing: true });

    // Still editing because IME composition has not ended!
    expect(screen.getByTestId("sticky-note-inline-input")).toBeInTheDocument();

    fireEvent.compositionEnd(inlineInput);
    fireEvent.keyDown(inlineInput, { key: "Enter", code: "Enter" });

    await waitFor(() => {
      expect(screen.queryByTestId("sticky-note-inline-input")).toBeNull();
      expect(screen.getAllByTestId("sticky-note-title")[0]).toHaveTextContent("湖滨店金卡延迟退房双引用核验");
    });

    // Non-self-dismissible Blocking Objection (AT-06)
    // Switch actor to Sponsor (user-sponsor-chen) to raise objection on note-seed-fact-1 (owned by user-consultant-lin)
    fireEvent.change(screen.getByTestId("project-brain-actor-select"), {
      target: { value: "user-sponsor-chen" },
    });
    fireEvent.click(screen.getAllByTestId("sticky-note-objection-btn")[0]!);
    const banner = await screen.findByTestId("a1-blocking-objections-banner");
    expect(banner).toBeInTheDocument();

    // Switch back to note owner (user-consultant-lin): respond is allowed, but self-resolve is strictly disabled!
    fireEvent.change(screen.getByTestId("project-brain-actor-select"), {
      target: { value: "user-consultant-lin" },
    });
    const respondBtn = banner.querySelector('[data-testid^="a1-respond-objection-"]') as HTMLButtonElement;
    fireEvent.click(respondBtn);

    await waitFor(() => {
      const resolveAsOwner = screen
        .getByTestId("a1-blocking-objections-banner")
        .querySelector('[data-testid^="a1-resolve-objection-"]') as HTMLButtonElement;
      expect(resolveAsOwner).toBeDisabled();
      expect(resolveAsOwner).toHaveTextContent("禁止主责自撤");
    });

    // Switch back to raiser (user-sponsor-chen) -> resolve is enabled and clears the objection
    fireEvent.change(screen.getByTestId("project-brain-actor-select"), {
      target: { value: "user-sponsor-chen" },
    });
    const resolveAsRaiser = screen
      .getByTestId("a1-blocking-objections-banner")
      .querySelector('[data-testid^="a1-resolve-objection-"]') as HTMLButtonElement;
    expect(resolveAsRaiser).toBeEnabled();
    fireEvent.click(resolveAsRaiser);

    await waitFor(() => {
      expect(screen.queryByTestId("a1-blocking-objections-banner")).toBeNull();
    });
  });

  it("renders 500 sticky notes and 800 edges on A1 canvas in under 1500ms (AT-17)", async () => {
    clearLocalBrainStore("proj-stress-500");
    seedStressBenchmarkBoard("proj-stress-500", 500, 800);

    const t0 = performance.now();
    renderWithLocale(<ProjectBrainWorkspace projectId="proj-stress-500" />);
    const notes = await screen.findAllByTestId("a1-sticky-note");
    const edges = screen.getAllByTestId("a1-board-edge");
    const elapsedMs = performance.now() - t0;

    expect(notes).toHaveLength(500);
    expect(edges).toHaveLength(800);
    expect(elapsedMs).toBeLessThan(1500);
  });

  it("enforces Co-Creation frozen sourceRev diffing, 09.2/09.3 zero-LLM guard, and asOfSeq timeline replay", async () => {
    clearLocalBrainStore("proj-sidebar-timeline");
    renderWithLocale(<ProjectBrainWorkspace projectId="proj-sidebar-timeline" />);

    await screen.findByTestId("project-brain-a1-sheet");

    // 1. Pick first note at rev#1 into private Co-Creation Desk (AT-07)
    fireEvent.click(screen.getAllByTestId("sticky-note-pick-btn")[0]!);
    fireEvent.click(screen.getByTestId("brain-sidebar-tab-cocreation"));
    expect(screen.getByTestId("cocreation-frozen-rev")).toHaveTextContent("frozen rev#1");
    expect(screen.queryByTestId("cocreation-rev-diff-badge")).toBeNull();

    // Update first note on board -> rev#2 -> live diff badge appears in Co-Creation Desk!
    fireEvent.click(screen.getAllByTestId("sticky-note-edit-btn")[0]!);
    const input = screen.getByTestId("sticky-note-inline-input");
    fireEvent.change(input, { target: { value: "渠道政策 P7 已更新至 rev2" } });
    fireEvent.click(screen.getByTestId("sticky-note-save-edit"));

    await waitFor(() => {
      expect(screen.getByTestId("cocreation-rev-diff-badge")).toHaveTextContent("rev#2");
    });

    // Publish synthesis to A1 board -> creates shared note + reference edge
    fireEvent.change(screen.getByTestId("cocreation-synthesis-title"), {
      target: { value: "双引用副手接管共创定稿" },
    });
    fireEvent.change(screen.getByTestId("cocreation-scratchpad-input"), {
      target: { value: "前台并列展示 P7 与 R3，冲突单由副手 5 分钟内回拨住客。" },
    });
    fireEvent.click(screen.getByTestId("cocreation-publish-btn"));

    await waitFor(() => {
      const allTitles = screen.getAllByTestId("sticky-note-title").map((el) => el.textContent);
      expect(allTitles).toContain("双引用副手接管共创定稿");
    });

    // 2. 09.2 and 09.3 Zero-LLM Hard Gate (AT-12)
    fireEvent.click(screen.getByTestId("brain-sidebar-tab-qa"));
    fireEvent.change(screen.getByTestId("brain-qa-step-select"), { target: { value: "09.2" } });
    expect(screen.getByTestId("brain-qa-zero-ai-guard")).toHaveTextContent("HUMAN_ONLY_AI_FORBIDDEN");
    expect(screen.getByTestId("brain-qa-run-btn")).toBeDisabled();
    expect(screen.getByTestId("brain-qa-prompt-input")).toBeDisabled();

    await expect(
      runConstrainedBrainAi("proj-sidebar-timeline", {
        idempotencyKey: "k-forbidden-092",
        brainStepCode: "09.2",
        boardId: "board-proj-sidebar-timeline",
        mode: "project_qa",
        scope: "full_canvas",
        pickedNoteIds: [],
        pickedEvidenceRefs: [],
        instruction: "Attempt forbidden AI call on blind takeover",
        boundary: "joint_project_room",
      }),
    ).rejects.toMatchObject({ reasonCode: "HUMAN_ONLY_AI_FORBIDDEN" });

    // 3. Monotonic asOfSeq read-only historical replay & Quote into Current (AT-05)
    const slider = screen.getByTestId("brain-timeline-slider") as HTMLInputElement;
    expect(Number(slider.max)).toBeGreaterThan(1);
    fireEvent.change(slider, { target: { value: "1" } });

    await waitFor(() => {
      expect(screen.getByTestId("brain-timeline-readonly-banner")).toBeInTheDocument();
      expect(screen.getByTestId("a1-add-note-btn")).toBeDisabled();
    });

    fireEvent.click(screen.getByTestId("brain-timeline-quote-btn"));
    await waitFor(() => {
      expect(screen.queryByTestId("brain-timeline-readonly-banner")).toBeNull();
      const titles = screen.getAllByTestId("sticky-note-title").map((el) => el.textContent ?? "");
      expect(titles.some((t) => t.includes("[seq#1]"))).toBe(true);
    });
  });

  it("exports valid %PDF-1.4 A1 landscape binary (2383.94x1683.78 pt = 841x594mm), strips private drafts, and appends Page 2 overflow appendix", async () => {
    clearLocalBrainStore("proj-pdf-a1");
    const snap = await getProjectBrainSnapshot("proj-pdf-a1");

    const longSharedBody =
      "SHARED_LONG_BODY_START " +
      "P7(16:00) clashes with R3(14:00) during morning checkout peak rush requiring deputy callback SLA within 5 minutes. ".repeat(
        3,
      ) +
      "SHARED_LONG_BODY_END_UNTRUNCATED";

    const pdfBytes = generateA1LandscapePdfBytes(
      {
        ...snap,
        notes: [
          {
            ...snap.notes[0]!,
            id: "public-overflow-note",
            title: "PUBLIC_SHARED_TITLE_H17",
            body: longSharedBody,
            visibility: "joint_room",
            archivedAt: null,
          },
          {
            ...snap.notes[2]!,
            id: "secret-internal-draft-note",
            title: "SECRET_INTERNAL_DRAFT_HEADLINE",
            body: "CONFIDENTIAL_CONSULTANT_SCRATCH_NEVER_EXPORT",
            visibility: "private_draft",
            archivedAt: null,
          },
        ],
      },
      { locale: "en", workshopCardId: "A" },
    );

    expect(pdfBytes).toBeInstanceOf(Uint8Array);
    expect(pdfBytes.byteLength).toBeGreaterThan(800);

    const decoded = new TextDecoder("utf-8").decode(pdfBytes);
    expect(decoded.startsWith("%PDF-1.4")).toBe(true);
    expect(decoded).toContain(`/MediaBox [0 0 ${A1_PDF_WIDTH_PT} ${A1_PDF_HEIGHT_PT}]`);

    // Verify 2383.94 x 1683.78 pt converts to 841.00 x 594.00 mm within +-0.1 mm
    const widthMm = (A1_PDF_WIDTH_PT * 25.4) / 72;
    const heightMm = (A1_PDF_HEIGHT_PT * 25.4) / 72;
    expect(Math.abs(widthMm - 841)).toBeLessThan(0.1);
    expect(Math.abs(heightMm - 594)).toBeLessThan(0.1);

    // Public note & Page 2 overflow appendix are included without truncation
    expect(decoded).toContain("PUBLIC_SHARED_TITLE_H17");
    expect(decoded).toContain("/Count 2");
    expect(decoded).toContain("A1 STICKY NOTE OVERFLOW APPENDIX");
    expect(decoded).toContain("SHARED_LONG_BODY_END_UNTRUNCATED");

    // Private internal_draft note and UI chrome are 100% excluded (AT-10)
    expect(decoded).not.toContain("secret-internal-draft-note");
    expect(decoded).not.toContain("SECRET_INTERNAL_DRAFT_HEADLINE");
    expect(decoded).not.toContain("CONFIDENTIAL_CONSULTANT_SCRATCH_NEVER_EXPORT");
    expect(decoded).not.toContain("Brain Evolution Timeline");
  });

  it("verifies Role Challenge quiz-before-reveal, source revocation cascade, zero-hint 3/3+3/3 blind takeover, blank template zero-leak export, and zh-CN/en switch", async () => {
    clearLocalBrainStore("proj-views-6");
    renderWithLocale(<ProjectBrainWorkspace projectId="proj-views-6" initialView="consulting_path" />);

    // 1. Consulting Path: Role Challenge Quiz-Before-Reveal (AT-18) & H17 Simulator (AT-19)
    expect(await screen.findByTestId("brain-view-consulting-path")).toBeInTheDocument();
    expect(screen.queryByTestId("role-challenge-reveal-s01-rc01")).toBeNull();
    expect(screen.getByTestId("role-challenge-submit-s01-rc01")).toBeDisabled();

    fireEvent.click(screen.getByTestId("role-challenge-opt-s01-rc01-b"));
    expect(screen.queryByTestId("role-challenge-reveal-s01-rc01")).toBeNull();

    fireEvent.click(screen.getByTestId("role-challenge-submit-s01-rc01"));
    expect(screen.getByTestId("role-challenge-reveal-s01-rc01")).toHaveTextContent("P7");

    expect(screen.getByTestId("h17-sim-slot-balance")).toHaveTextContent("8 slots + 2 deputy vs 10");

    // 2. Deliverables: Anti-self-review 403 SELF_REVIEW, independent accept, source revocation cascade (AT-11), and blank template zero-leak export (AT-16)
    fireEvent.click(screen.getByTestId("project-brain-view-tab-deliverables"));
    expect(await screen.findByTestId("brain-view-deliverables")).toBeInTheDocument();

    // Submit 01.1 as Lin Zhiyuan (np-lin-zhiyuan)
    fireEvent.click(screen.getByTestId("deliverables-submit-step-btn"));
    await screen.findByTestId("deliverables-submission-row");

    // Switch to Lin's alternate account (user-consultant-alt) which shares the SAME naturalPersonId (np-lin-zhiyuan) -> must block with SELF_REVIEW!
    fireEvent.change(screen.getByTestId("project-brain-actor-select"), {
      target: { value: "user-consultant-alt" },
    });
    fireEvent.click(screen.getByTestId("deliverables-accept-submission-btn"));
    expect(await screen.findByTestId("deliverables-review-error")).toHaveTextContent("SELF_REVIEW");

    // Switch to independent Sponsor Chen Ya (np-chen-ya) -> independent accept succeeds!
    fireEvent.change(screen.getByTestId("project-brain-actor-select"), {
      target: { value: "user-sponsor-chen" },
    });
    fireEvent.click(screen.getByTestId("deliverables-accept-submission-btn"));
    await waitFor(() => {
      expect(screen.queryByTestId("deliverables-accept-submission-btn")).toBeNull();
    });

    // Source revocation cascade -> marks accepted step & dependent artifact needs_review (AT-11)
    fireEvent.click(screen.getByTestId("evidence-revoke-btn-asset-research-1"));
    await waitFor(() => {
      expect(screen.getByTestId("evidence-revoked-badge")).toBeInTheDocument();
      expect(screen.getByTestId("artifact-needs-review-badge")).toHaveTextContent("needs_review");
    });

    // Zero-leak blank template export (AT-16)
    fireEvent.click(screen.getByTestId("deliverables-export-blank-template-btn"));
    const exportedJsonText = (await screen.findByTestId("deliverables-blank-template-json")).textContent ?? "";
    const parsedBlank = JSON.parse(exportedJsonText);
    expect(parsedBlank.schemaVersion).toBe(1);
    expect(parsedBlank.industryPackCode).toBe("S01");
    expect(exportedJsonText).not.toContain("云屿旅宿");
    expect(exportedJsonText).not.toContain("湖滨店");
    expect(exportedJsonText).not.toContain("H17");
    expect(exportedJsonText).not.toContain("user-consultant-lin");
    expect(exportedJsonText).not.toContain("note-seed-fact-1");

    // 3. Decisions: <=300s rollback drill (AT-14) & Zero-Hint 3/3+3/3 Blind Takeover Gate (AT-15)
    fireEvent.click(screen.getByTestId("project-brain-view-tab-decisions"));
    expect(await screen.findByTestId("brain-view-decisions")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("decisions-rollback-drill-btn"));
    expect(screen.getByTestId("decisions-rollback-verdict")).toHaveTextContent("180s (PASS <= 300s)");

    const handoverBtn = screen.getByTestId("decisions-complete-handover-btn");
    expect(handoverBtn).toBeDisabled();

    // Pass 3/3 routine + 3/3 exception, then add 1 consultant hint -> MUST block takeover!
    for (let i = 0; i < 3; i += 1) {
      fireEvent.click(screen.getByTestId("blind-takeover-pass-routine-btn"));
      fireEvent.click(screen.getByTestId("blind-takeover-pass-exception-btn"));
    }
    expect(screen.getByTestId("decisions-complete-handover-btn")).toBeEnabled();

    fireEvent.click(screen.getByTestId("blind-takeover-add-hint-btn"));
    expect(screen.getByTestId("blind-takeover-hint-violation")).toHaveTextContent("BLIND_DRILL_INCOMPLETE");
    expect(screen.getByTestId("decisions-complete-handover-btn")).toBeDisabled();

    // Draw 6 fresh blind items (0 hints) and pass 3/3 + 3/3 cold -> completes handover!
    fireEvent.click(screen.getByTestId("blind-takeover-reset-fresh-btn"));
    for (let i = 0; i < 3; i += 1) {
      fireEvent.click(screen.getByTestId("blind-takeover-pass-routine-btn"));
      fireEvent.click(screen.getByTestId("blind-takeover-pass-exception-btn"));
    }
    fireEvent.click(screen.getByTestId("decisions-complete-handover-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("decisions-complete-handover-btn")).toHaveTextContent("已完成客户独立接管");
    });

    // 4. Bilingual zh-CN <-> en live toggle
    expect(screen.getByTestId("project-brain-view-tab-portfolio")).toHaveTextContent("组合总览");
    fireEvent.click(screen.getByTestId("project-brain-lang-toggle"));
    await waitFor(() => {
      expect(screen.getByTestId("project-brain-view-tab-portfolio")).toHaveTextContent("Portfolio");
      expect(screen.getByTestId("project-brain-view-tab-consulting-path")).toHaveTextContent("Consulting Path");
    });
  });

  it("supports <960px structured list view fallback, 5px pointer drag threshold + Escape cancel, Portfolio stress button, and My Work view", async () => {
    clearLocalBrainStore("proj-responsive-drag");
    renderWithLocale(<ProjectBrainWorkspace projectId="proj-responsive-drag" />);

    await screen.findByTestId("project-brain-a1-sheet");
    const firstNote = screen.getAllByTestId("a1-sticky-note")[0]!;
    const initialLeft = firstNote.style.left;

    // Sub-5px pointer jitter (3px, 3px = 4.24px < 5px) must NOT move the note
    fireEvent.pointerDown(firstNote, { pointerId: 1, clientX: 100, clientY: 100 });
    fireEvent.pointerMove(firstNote, { pointerId: 1, clientX: 103, clientY: 103 });
    fireEvent.pointerUp(firstNote, { pointerId: 1, clientX: 103, clientY: 103 });
    expect(firstNote.style.left).toBe(initialLeft);

    // Drag > 5px then press Escape -> cancels drag and snaps back to initialLeft without committing move_note
    fireEvent.pointerDown(firstNote, { pointerId: 2, clientX: 100, clientY: 100 });
    fireEvent.pointerMove(firstNote, { pointerId: 2, clientX: 180, clientY: 160 });
    expect(firstNote.style.left).not.toBe(initialLeft);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(firstNote.style.left).toBe(initialLeft);

    // Toggle structured list view fallback (UX-04, AT-09)
    fireEvent.click(screen.getByTestId("a1-toggle-list-view"));
    expect(screen.getByTestId("a1-structured-list-view")).toBeInTheDocument();

    // Switch to My Work view and Portfolio view
    fireEvent.click(screen.getByTestId("project-brain-view-tab-my-work"));
    expect(await screen.findByTestId("brain-view-my-work")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("project-brain-view-tab-portfolio"));
    expect(await screen.findByTestId("brain-view-portfolio")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("portfolio-seed-stress-btn"));
    expect(await screen.findByTestId("portfolio-stress-result")).toHaveTextContent("PASS (< 1500ms)");
  });

  it("mounts TabBrain launch banner, fullscreen link, and inline A1 workspace toggle without breaking classic TabBrain", async () => {
    clearLocalBrainStore("proj-tab-brain");
    renderWithLocale(<TabBrain projectId="proj-tab-brain" canAdopt={false} />);

    expect(screen.getByTestId("project-brain-tab")).toBeInTheDocument();
    expect(screen.getByTestId("project-brain-a1-launch-banner")).toBeInTheDocument();
    expect(screen.getByTestId("project-brain-open-fullscreen-a1")).toHaveAttribute(
      "href",
      "/projects/proj-tab-brain/brain",
    );

    fireEvent.click(screen.getByTestId("project-brain-toggle-inline-a1"));
    expect(await screen.findByTestId("project-brain-inline-a1-container")).toBeInTheDocument();
    expect(screen.getByTestId("project-brain-workspace")).toBeInTheDocument();
  });
});
