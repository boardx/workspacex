import { test, expect } from "@playwright/test";
import * as fs from "node:fs";
import * as path from "node:path";

/**
 * Single-Industry Deep 6-Stage End-to-End Verification Script:
 * Industry: S03 High-End Equipment Manufacturing (华峰智能包装设备有限公司 · 售后备件多版次 BOM 消歧)
 *
 * Jointly audits the end-to-end flow across:
 *   - OpenAI AI Architect (AI-Native reasoning chain, 3-Expert Council, interactive co-design -> board)
 *   - Apple UI/UX Designer (full-bleed canvas, 4:3 fixed stickies, zero empty void, Executive Output Ribbon, edge filter HUD)
 *   - McKinsey Consulting Partner (Answer-First outputs, Non-AI baseline, A4/A3/A1 print-ready deliverables)
 *
 * Run locally:
 *   E2E_SCREENSHOT_DIR=/tmp/s03-10rounds \
 *   PLAYWRIGHT_BASE_URL=http://127.0.0.1:3131 \
 *   pnpm --filter web exec playwright test e2e/consulting-mfg-s03-10rounds.spec.ts --reporter=list
 */

const SCREENSHOT_DIR =
  process.env.E2E_SCREENSHOT_DIR ||
  path.resolve(process.cwd(), "test-results/consulting-s03-10rounds");

test.describe("S03 Equipment Manufacturing — 10-Round Visual Whiteboard & A4/A3/A1 Print E2E", () => {
  test.beforeAll(() => {
    fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  });

  test("walks S03 end-to-end across Whiteboard, AI Co-Design, 2x2 Matrix, fabric-markdown, and A4/A3/A1 print studio with screenshots", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 1600, height: 960 });
    await page.goto("/consulting/demo-mfg-s03?guest=1", {
      waitUntil: "networkidle",
    });

    // 1. Stage 1 Whiteboard: 4:3 stickies, zero-void Lane 2 AI Bridge, orthogonal top-corridor bus, Executive Output Ribbon
    const stage = page.getByTestId("consulting-whiteboard-stage");
    await expect(stage).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId("executive-output-ribbon")).toBeVisible();
    await expect(page.getByTestId("output-ribbon-slot-1")).toBeVisible();
    await expect(page.getByTestId("output-ribbon-slot-4")).toBeVisible();
    await page.waitForTimeout(1600);

    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, "s03-e2e-01-stage1-whiteboard-bridge-ribbon.png"),
      fullPage: false,
    });

    // 2. Click Output Ribbon slot 1 -> highlights sticky & opens Floating On-Canvas Inspector; test causal edge filter HUD
    await page.getByTestId("output-ribbon-slot-1").click();
    await expect(page.getByTestId("whiteboard-selected-inspector")).toBeVisible();
    await page.getByTestId("edge-filter-supports").click();
    await page.waitForTimeout(500);
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, "s03-e2e-02-inspector-and-edge-filter.png"),
      fullPage: false,
    });
    await page.getByTestId("edge-filter-all").click();
    await page.getByTestId("close-whiteboard-inspector-btn").click();

    // 3. OpenAI AI Architect 3-Expert Council -> apply McKinsey Paired Metric directly onto Whiteboard
    await page.getByTestId("ai-tab-council").click();
    await expect(page.getByTestId("ai-council-panel")).toBeVisible();
    await page.getByTestId("council-apply-mckinsey_partner").click();
    await expect(page.getByTestId("saved")).toBeVisible();
    await page.waitForTimeout(800);
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, "s03-e2e-03-council-applied-to-board.png"),
      fullPage: false,
    });

    // 4. Switch to 2x2 Impact/Risk Priority Matrix lens (uniform 4:3 stickies)
    await page.getByTestId("lens-impact-risk-matrix").click();
    await page.waitForTimeout(1200);
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, "s03-e2e-04-impact-risk-matrix.png"),
      fullPage: false,
    });
    await page.getByTestId("lens-io-swimlane").click();

    // 5. Switch to @repo/fabric-markdown Consulting S1 Template Canvas + Markdown Source
    await page.getByTestId("canvas-mode-fabric-markdown").click();
    await expect(
      page.getByTestId("consulting-fabric-markdown-studio"),
    ).toBeVisible();
    await page.getByTestId("toggle-fabric-markdown-source").click();
    await page.waitForTimeout(2000);
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, "s03-e2e-05-fabric-markdown-s1-studio.png"),
      fullPage: false,
    });
    await page.getByTestId("canvas-mode-whiteboard").click();

    // 6. Open Print Studio -> Verify A4 Portrait Executive Brief (600 DPI Orthogonal Bus SVG)
    await page.getByTestId("open-print-studio-btn").click();
    await expect(page.getByTestId("consulting-print-studio")).toBeVisible();
    await page.getByTestId("print-format-a4").click();
    await expect(page.getByTestId("print-structured-outputs")).toBeVisible();
    await page.waitForTimeout(600);
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, "s03-e2e-06-print-a4-brief.png"),
      fullPage: false,
    });

    // 7. Switch Print Studio -> A3 Landscape Workshop Blueprint
    await page.getByTestId("print-format-a3").click();
    await page.waitForTimeout(600);
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, "s03-e2e-07-print-a3-blueprint.png"),
      fullPage: false,
    });

    // 8. Switch Print Studio -> A1 War-Room Poster (6-step Roadmap + Orthogonal Bus SVG + Zero Overlapping Labels)
    await page.getByTestId("print-format-a1").click();
    await expect(page.getByTestId("print-a1-roadmap")).toBeVisible();
    await page.waitForTimeout(600);
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, "s03-e2e-08-print-a1-warroom-poster.png"),
      fullPage: false,
    });
  });
});
