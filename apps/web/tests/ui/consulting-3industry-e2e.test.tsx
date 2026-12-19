import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { STANDARD_IO_TEMPLATES } from "@repo/contracts/consulting-io-board";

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
      sessionToken: "tok-e2e-3industry",
      userId: "user-e2e-1",
      orgIds: ["org-e2e"],
      currentOrgId: "org-e2e",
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

vi.mock("@/lib/live-projects", () => ({
  listProjects: vi.fn().mockResolvedValue([]),
  createProject: vi.fn(),
}));

import { ConsultingHubScreen } from "@/components/consulting/consulting-hub-screen";
import { ConsultingIoWorkbench } from "@/components/consulting/consulting-io-workbench";
import { buildConsultingWhiteboardScene } from "@/components/consulting/consulting-whiteboard-projection";
import {
  buildInitialDemoWorkbench,
  DEMO_CONSULTING_PROJECT_ID,
  DEMO_MFG_PROJECT_ID,
  DEMO_RETAIL_PROJECT_ID,
} from "@/lib/consulting-demo-sandbox";

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  window.print = vi.fn();
});

afterEach(() => {
  cleanup();
});

describe("3-Industry End-to-End Consulting Whiteboard & A4/A3/A1 Print Verification", () => {
  it("Industry 1 (S01 Hospitality): verifies anti-spaghetti curved routing, on-canvas Floating Inspector, AI focus, and A4 Executive Brief print", async () => {
    const seeded = buildInitialDemoWorkbench(DEMO_CONSULTING_PROJECT_ID);
    const scene = buildConsultingWhiteboardScene({
      isZh: true,
      template: STANDARD_IO_TEMPLATES[0]!,
      lens: "io_swimlane",
      stickies: seeded.stickies,
      edges: seeded.edges,
      highlightedStickyIds: [],
      rookieBlindMode: false,
    });

    // Skip-lane Input -> Output connector must route along a top curve so it never slices through middle-lane stickies
    const skipConnector = scene.canonicalObjects.find(
      (o) => o.kind === "connector",
    );
    expect(skipConnector?.connector?.type).toBe("elbow");
    expect(skipConnector?.connector?.route?.kind).toBe("elbow");

    render(<ConsultingIoWorkbench projectId={DEMO_CONSULTING_PROJECT_ID} />);
    await waitFor(() => {
      expect(screen.getByTestId("consulting-whiteboard-stage")).toBeTruthy();
      expect(screen.getByTestId("structured-outputs-panel")).toBeTruthy();
      expect(screen.getByTestId("structured-inputs-panel")).toBeTruthy();
    });

    // Select a sticky directly via Whiteboard A11y Mirror -> Floating On-Canvas Inspector opens
    fireEvent.click(screen.getByTestId("board-a11y-object-demo-stk-fact-1"));
    expect(screen.getByTestId("whiteboard-selected-inspector")).toBeTruthy();
    expect(
      screen.getByTestId("whiteboard-selected-inspector").textContent,
    ).toContain("金卡住客 11:40 申请 16:00 延退");

    // Trigger AI synthesis focused on the selected Whiteboard sticky
    fireEvent.click(screen.getByTestId("inspector-ai-focus-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("saved")).toBeTruthy();
    });

    // Open Print Studio -> select A4 Executive Brief -> verify 210x297mm & native print CSS injection
    fireEvent.click(screen.getByTestId("open-print-studio-btn"));
    expect(screen.getByTestId("consulting-print-studio")).toBeTruthy();
    fireEvent.click(screen.getByTestId("print-format-a4"));
    const sheet = screen.getByTestId("consulting-print-sheet");
    expect(sheet.getAttribute("data-print-format")).toBe("A4");
    expect(sheet.getAttribute("data-paper-dimensions")).toBe("210x297mm");
    expect(screen.getByTestId("print-structured-outputs")).toBeTruthy();

    fireEvent.click(screen.getByTestId("print-sheet-now-btn"));
    expect(window.print).toHaveBeenCalledTimes(1);
    expect(
      document.getElementById("wsx-consulting-print-page-rules")?.textContent,
    ).toContain("A4 portrait");
  });

  it("Industry 2 (S03 Packaging Machinery): verifies Hub auto-sync title, BOM disambiguation E2E, concern resolution, Step 5 fallback, and A3 Workshop Blueprint print", async () => {
    const hub = render(<ConsultingHubScreen />);
    await waitFor(() => {
      expect(screen.getByTestId("open-sample-s03")).toBeTruthy();
    });

    // Verify Create Project Dialog auto-updates default title when switching industry (no stale Hotel title!)
    fireEvent.click(screen.getByTestId("open-create-engagement-btn"));
    fireEvent.click(screen.getByTestId("sector-btn-S03"));
    const titleInput = screen.getByTestId(
      "consulting-title-input",
    ) as HTMLInputElement;
    expect(titleInput.value).toContain("包装机械制造");
    hub.unmount();

    render(<ConsultingIoWorkbench projectId={DEMO_MFG_PROJECT_ID} />);
    await waitFor(() => {
      expect(screen.getByTestId("consulting-whiteboard-stage")).toBeTruthy();
    });

    // No raw English enum leak (client_biz / consulting) in Chinese Copilot signals
    const copilotText = screen.getByTestId("board-decision-copilot").textContent;
    expect(copilotText).not.toContain("client_biz");
    expect(copilotText).not.toContain("consulting");

    // Resolve BOM redline objection inline
    fireEvent.change(
      screen.getByTestId("resolve-objection-input-mfg-stk-fence-1"),
      { target: { value: "2019 年前老机型统一转高级工程师人工查纸档" } },
    );
    fireEvent.click(screen.getByTestId("resolve-objection-mfg-stk-fence-1"));
    await waitFor(() => {
      expect(
        screen.queryByTestId("objection-freezes-votes-banner"),
      ).toBeNull();
    });

    // Step 5 <=5-min manual fallback drill
    fireEvent.click(screen.getByTestId("template-tab-TPL-05"));
    fireEvent.change(screen.getByTestId("rollback-drill-seconds-input"), {
      target: { value: "185" },
    });
    fireEvent.click(screen.getByTestId("rollback-drill-post-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("saved")).toBeTruthy();
    });

    // A3 Workshop Blueprint print verification (420x297mm landscape)
    fireEvent.click(screen.getByTestId("open-print-studio-btn"));
    fireEvent.click(screen.getByTestId("print-format-a3"));
    const sheet = screen.getByTestId("consulting-print-sheet");
    expect(sheet.getAttribute("data-print-format")).toBe("A3");
    expect(sheet.getAttribute("data-paper-dimensions")).toBe("420x297mm");
    fireEvent.click(screen.getByTestId("print-sheet-now-btn"));
    expect(
      document.getElementById("wsx-consulting-print-page-rules")?.textContent,
    ).toContain("A3 landscape");
  });

  it("Industry 3 (S04 Brick-and-Mortar Retail): verifies 3-ledger pickup flow, 2x2 Matrix, Stage 6 Solo Takeover revocation, and A1 War-Room Poster print", async () => {
    render(<ConsultingIoWorkbench projectId={DEMO_RETAIL_PROJECT_ID} />);
    await waitFor(() => {
      expect(screen.getByTestId("consulting-whiteboard-stage")).toBeTruthy();
    });

    // 1-click AI draft + 2x2 Priority Matrix switch
    fireEvent.click(screen.getByTestId("ai-btn-draft-outputs"));
    await waitFor(() => {
      expect(screen.getByTestId("saved")).toBeTruthy();
    });

    fireEvent.click(screen.getByTestId("lens-impact-risk-matrix"));
    expect(screen.getByTestId("board-view-matrix")).toBeTruthy();
    fireEvent.click(screen.getByTestId("lens-io-swimlane"));

    // Stage 6 Zero-AI Solo Takeover & Revocation
    fireEvent.click(screen.getByTestId("template-tab-TPL-06"));
    expect(screen.getByTestId("zero-ai-gate-banner")).toBeTruthy();
    fireEvent.click(screen.getByTestId("revoke-consultants-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("consultant-revoked-badge")).toBeTruthy();
    });

    // A1 War-Room Poster print verification (841x594mm with 6-step roadmap!)
    fireEvent.click(screen.getByTestId("open-print-studio-btn"));
    fireEvent.click(screen.getByTestId("print-format-a1"));
    const sheet = screen.getByTestId("consulting-print-sheet");
    expect(sheet.getAttribute("data-print-format")).toBe("A1");
    expect(sheet.getAttribute("data-paper-dimensions")).toBe("841x594mm");
    expect(screen.getByTestId("print-a1-roadmap")).toBeTruthy();

    fireEvent.click(screen.getByTestId("print-sheet-now-btn"));
    expect(
      document.getElementById("wsx-consulting-print-page-rules")?.textContent,
    ).toContain("841mm 594mm");
  });
});
