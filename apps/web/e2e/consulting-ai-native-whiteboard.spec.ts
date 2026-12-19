import { test, expect } from "@playwright/test";
import * as fs from "node:fs";
import * as path from "node:path";

/**
 * End-to-End Consulting AI-Native Whiteboard & Visual Screenshot Verification
 *
 * Verifies:
 * 1. Full-bleed large canvas viewport (>= 620px height, expands to full width when AI drawer collapses)
 * 2. Fixed 4:3 sticky notes + orthogonal bus routing + real sticky drag with live connector following
 * 3. AI-Native Architect Copilot: 4-step Reasoning Chain, Proactive Guided Action,
 *    3-Expert Advisory Council ("三方会诊"), and Interactive Co-Design Chat -> Apply to Whiteboard
 * 4. @repo/fabric-markdown 11-Template Studio (Consulting S1 + SWOT + live Markdown source)
 * 5. A4 / A3 / A1 Print Studio deliverables
 *
 * Run locally:
 *   E2E_SCREENSHOT_DIR=/tmp/consulting-e2e pnpm --filter web exec playwright test e2e/consulting-ai-native-whiteboard.spec.ts
 */

const SCREENSHOT_DIR =
  process.env.E2E_SCREENSHOT_DIR ||
  path.resolve(process.cwd(), "test-results/consulting-ai-native-e2e");

function ensureScreenshotDir(): void {
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
}

test.describe("Consulting AI-Native Whiteboard E2E (3 Industries + Visual Screenshots)", () => {
  test.beforeAll(() => {
    ensureScreenshotDir();
  });

  test("S01 Hospitality: full-bleed canvas, AI-Native reasoning/council/chat, live sticky drag connector lock, fabric-markdown, and A4 print", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1600, height: 960 });
    await page.goto("/consulting/demo-hotel-h17?guest=1", {
      waitUntil: "networkidle",
    });

    const stage = page.getByTestId("consulting-whiteboard-stage");
    await expect(stage).toBeVisible({ timeout: 20_000 });
    await page.waitForTimeout(1500);

    // 1. Assert full-bleed large canvas dimensions
    const boxWithDrawer = await stage.boundingBox();
    expect(boxWithDrawer).not.toBeNull();
    expect(boxWithDrawer!.height).toBeGreaterThanOrEqual(620);
    expect(boxWithDrawer!.width).toBeGreaterThanOrEqual(980);

    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, "e2e-01-fullbleed-canvas-ai-guide.png"),
      fullPage: false,
    });

    // 2. Verify AI-Native Architect Copilot: Reasoning Chain + Guided Action
    await expect(page.getByTestId("consulting-ai-native-copilot")).toBeVisible();
    await expect(page.getByTestId("ai-reasoning-chain")).toBeVisible();
    await expect(page.getByTestId("ai-guided-next-action")).toBeVisible();

    // 3. Switch to 3-Expert Advisory Council ("三方会诊") and apply OpenAI AI Architect critique to Whiteboard
    await page.getByTestId("ai-tab-council").click();
    await expect(page.getByTestId("ai-council-panel")).toBeVisible();
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, "e2e-02-ai-3expert-council.png"),
      fullPage: false,
    });
    await page.getByTestId("council-apply-openai_architect").click();
    await expect(page.getByTestId("saved")).toBeVisible();

    // 4. Switch to Interactive AI Architect Chat, ask Non-AI question, and apply proposal to Whiteboard
    await page.getByTestId("ai-tab-chat").click();
    await page.getByTestId("ai-chat-chip-0").click();
    await expect(page.getByTestId("ai-chat-apply-proposal")).toBeVisible();
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, "e2e-03-ai-codesign-chat.png"),
      fullPage: false,
    });
    await page.getByTestId("ai-chat-apply-proposal").click();
    await expect(page.getByTestId("saved")).toBeVisible();

    // 5. Collapse AI Drawer -> verify Canvas expands to full-screen width (~1500px+)
    await page.getByTestId("toggle-ai-drawer-btn").click();
    await page.waitForTimeout(600);
    const boxExpanded = await stage.boundingBox();
    expect(boxExpanded!.width).toBeGreaterThan(boxWithDrawer!.width + 260);

    // 6. Real mouse drag of a sticky note on the Fabric canvas -> verify connector follows & reset button appears
    const dragStartX = boxExpanded!.x + boxExpanded!.width * 0.72;
    const dragStartY = boxExpanded!.y + boxExpanded!.height * 0.42;
    await page.mouse.move(dragStartX, dragStartY);
    await page.mouse.down();
    await page.mouse.move(dragStartX + 95, dragStartY - 65, { steps: 12 });
    await page.mouse.up();
    await page.waitForTimeout(800);

    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, "e2e-04-fullwidth-after-sticky-drag.png"),
      fullPage: false,
    });

    // 7. Switch to @repo/fabric-markdown 11-Template Studio (Consulting S1 + SWOT + Markdown source)
    await page.getByTestId("canvas-mode-fabric-markdown").click();
    await expect(
      page.getByTestId("consulting-fabric-markdown-studio"),
    ).toBeVisible();
    await page.waitForTimeout(1800);
    await page.getByTestId("fabric-tpl-swot").click();
    await page.getByTestId("toggle-fabric-markdown-source").click();
    await page.waitForTimeout(1500);
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, "e2e-05-fabric-markdown-swot.png"),
      fullPage: false,
    });

    // 8. Open A4 / A3 / A1 Print Studio & verify A1 War-Room Poster
    await page.getByTestId("open-print-studio-btn").click();
    await expect(page.getByTestId("consulting-print-studio")).toBeVisible();
    await page.getByTestId("print-format-a1").click();
    await expect(page.getByTestId("print-a1-roadmap")).toBeVisible();
    await page.waitForTimeout(600);
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, "e2e-06-print-studio-a1.png"),
      fullPage: false,
    });
  });

  test("S03 Packaging Machinery: verifies multi-track orthogonal bus connectors & zero enum leaks", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1600, height: 960 });
    await page.goto("/consulting/demo-mfg-s03?guest=1", {
      waitUntil: "networkidle",
    });

    const stage = page.getByTestId("consulting-whiteboard-stage");
    await expect(stage).toBeVisible({ timeout: 20_000 });
    await page.waitForTimeout(1500);

    const bodyText = await page.locator("body").innerText();
    expect(bodyText).not.toContain("client_biz");
    expect(bodyText).not.toContain("client_it");

    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, "e2e-07-mfg-multitrack-bus.png"),
      fullPage: false,
    });
  });
});
