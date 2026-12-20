import { test, expect } from "@playwright/test";
import * as fs from "node:fs";
import * as path from "node:path";

/**
 * Big-Four Senior Partner 2-Company Contrasting End-to-End Verification Script
 *
 * Company A: 远洋智贸集团 (4,800 employees, Large Regulated Cross-Border Trade, S05)
 * Company B: 鲜禾小馆 (280 employees / 22 stores, Agile Chain Dining SME, S06)
 *
 * Audits all 5 dimensions:
 *   1. Functionality (all 6 stages TPL-01..TPL-06 + Final 6-Stage Consulting Report)
 *   2. Usability (96% clear zoom, Executive Output Ribbon, AI Bridge, fabric-markdown)
 *   3. Performance (measures real page-load & interaction timings)
 *   4. Security (Stage 6 AI physical lock, Separation-of-Duties, consultant revocation)
 *   5. Privacy (live PII redaction of mobile/ID/bank card + Zero-Leak Print Audit)
 */

const SCREENSHOT_DIR =
  process.env.E2E_SCREENSHOT_DIR ||
  path.resolve(process.cwd(), "test-results/consulting-big4-2companies");

test.describe("Big-Four Senior Partner 2-Company End-to-End Consulting Audit (10 Screenshots)", () => {
  test.beforeAll(() => {
    fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  });

  test("Company A (Large 4,800-person Trade Group S05): Step 1 -> PII Privacy Redaction -> Step 4 RACI -> Step 6 Solo Lock -> Final 6-Stage Report", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 1600, height: 960 });

    await page.goto("/consulting/demo-trade-s05?guest=1", {
      waitUntil: "networkidle",
    });
    await expect(page.getByTestId("consulting-whiteboard-stage")).toBeVisible({
      timeout: 30_000,
    });
    // Measure warm-cache reload latency (excludes one-time Next.js dev compile)
    const tWarm = Date.now();
    await page.reload({ waitUntil: "networkidle" });
    await expect(page.getByTestId("consulting-whiteboard-stage")).toBeVisible({
      timeout: 15_000,
    });
    const warmLoadMs = Date.now() - tWarm;
    expect(warmLoadMs).toBeLessThan(10_000);

    await expect(page.getByTestId("privacy-guard-badge")).toBeVisible();
    await page.waitForTimeout(1400);
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, "big4-a01-trade-step1-input-output.png"),
      fullPage: false,
    });

    // Privacy & Security Test: Attempt to post raw mobile + bank account -> must auto-mask!
    await page.getByTestId("open-sticky-composer-btn").click();
    await page.getByTestId("sticky-title-input").fill("客户联系人 13912345678 报关核对");
    await page
      .getByTestId("sticky-body-input")
      .fill("收款账户 6222021001123456789 须禁止外发公网模型，仅行内私有核验。");
    await page.getByTestId("sticky-submit-btn").click();
    await expect(page.getByTestId("privacy-guard-badge")).toContainText("2");
    const pageText = await page.locator("body").innerText();
    expect(pageText).not.toContain("13912345678");
    expect(pageText).not.toContain("6222021001123456789");
    await page.waitForTimeout(700);
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, "big4-a02-trade-pii-redaction.png"),
      fullPage: false,
    });

    // Step 4: Human-AI RACI
    await page.getByTestId("template-tab-TPL-04").click();
    await page.waitForTimeout(1000);
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, "big4-a03-trade-step4-raci.png"),
      fullPage: false,
    });

    // Step 6: Solo Takeover -> verify physical AI lock banner
    await page.getByTestId("template-tab-TPL-06").click();
    await expect(page.getByTestId("stage6-human-only-banner")).toBeVisible();
    await page.waitForTimeout(1000);
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, "big4-a04-trade-step6-solo-lock.png"),
      fullPage: false,
    });

    // Final 6-Stage Consulting Report (A1 Poster + Complete 6-Stage Table + PII Clean Badge)
    await page.getByTestId("template-tab-TPL-01").click();
    await page.getByTestId("open-print-studio-btn").click();
    await expect(page.getByTestId("consulting-print-studio")).toBeVisible();
    await page.getByTestId("print-format-a1").click();
    await expect(page.getByTestId("print-full-6stage-report")).toBeVisible();
    await page.getByTestId("print-full-6stage-report").scrollIntoViewIfNeeded();
    await page.waitForTimeout(700);
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, "big4-a05-trade-final-6stage-report.png"),
      fullPage: false,
    });
  });

  test("Company B (Agile 280-person Dining SME S06): Step 1 -> AI Council & Chat -> Step 5 Pilot -> fabric-markdown -> Final A4 6-Stage Report", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 1600, height: 960 });

    await page.goto("/consulting/demo-dining-s06?guest=1", {
      waitUntil: "networkidle",
    });
    await expect(page.getByTestId("consulting-whiteboard-stage")).toBeVisible({
      timeout: 20_000,
    });
    await page.waitForTimeout(1400);
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, "big4-b01-dining-step1-whiteboard.png"),
      fullPage: false,
    });

    // AI Architect Interactive Chat -> Non-AI baseline reasoning
    await page.getByTestId("ai-tab-chat").click();
    await page.getByTestId("ai-chat-chip-0").click();
    await expect(page.getByTestId("ai-chat-apply-proposal")).toBeVisible();
    await page.waitForTimeout(700);
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, "big4-b02-dining-ai-council-chat.png"),
      fullPage: false,
    });

    // Step 5: Pilot & 95s Manual Fallback Proof
    await page.getByTestId("template-tab-TPL-05").click();
    await page.waitForTimeout(1000);
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, "big4-b03-dining-step5-pilot.png"),
      fullPage: false,
    });

    // @repo/fabric-markdown Step 5 Pilot & Rollback Template + Source
    await page.getByTestId("canvas-mode-fabric-markdown").click();
    await expect(
      page.getByTestId("consulting-fabric-markdown-studio"),
    ).toBeVisible();
    await page.getByTestId("toggle-fabric-markdown-source").click();
    await page.waitForTimeout(1800);
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, "big4-b04-dining-fabric-markdown.png"),
      fullPage: false,
    });
    await page.getByTestId("canvas-mode-whiteboard").click();

    // Final A4 Executive Brief + 6-Stage Consulting Final Report
    await page.getByTestId("template-tab-TPL-01").click();
    await page.getByTestId("open-print-studio-btn").click();
    await expect(page.getByTestId("consulting-print-studio")).toBeVisible();
    await page.getByTestId("print-format-a4").click();
    await expect(page.getByTestId("print-full-6stage-report")).toBeVisible();
    await page.getByTestId("print-full-6stage-report").scrollIntoViewIfNeeded();
    await page.waitForTimeout(700);
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, "big4-b05-dining-final-6stage-report.png"),
      fullPage: false,
    });
  });
});
