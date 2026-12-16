import * as fs from "node:fs";
import * as path from "node:path";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";

const SCREENSHOT_DIR =
  "/Users/shenyanbin/.gemini/antigravity/brain/9cf94fc7-d50a-43cd-8d59-cb20d6a34089/scratch/project-brain-e2e-shots";

function shotPath(fileName: string): string {
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  return path.join(SCREENSHOT_DIR, fileName);
}

async function pressFocusedEnter(page: Page, target: ReturnType<Page["locator"]>): Promise<void> {
  await target.focus();
  await page.keyboard.press("Enter");
}

async function prepareGuestBrowser(
  page: Page,
  context: BrowserContext,
  baseURL: string,
  locale: "zh-CN" | "en" = "zh-CN",
): Promise<void> {
  const originUrl = new URL(baseURL);
  await context.addCookies([
    {
      name: "workspacex-locale",
      value: locale,
      domain: originUrl.hostname,
      path: "/",
    },
  ]);

  await page.addInitScript(() => {
    try {
      window.localStorage.setItem("wsx.guestMode.v1", "1");
    } catch {
      // Ignore storage access errors on blank bootstrap frames.
    }
  });

  // Support standalone Next.js execution without backend API server while letting
  // authenticated fullstack runs hit the live API transparently.
  await page.route("**/projects**", async (route) => {
    const req = route.request();
    const isDocumentOrRsc =
      req.resourceType() === "document" ||
      Boolean(req.headers()["rsc"]) ||
      req.url().includes("_rsc=");
    if (isDocumentOrRsc) {
      await route.continue();
      return;
    }

    const parsedUrl = new URL(req.url());
    const hasAuth = Boolean(req.headers()["authorization"]);

    if (req.method() === "POST" && parsedUrl.pathname.endsWith("/projects")) {
      if (hasAuth) {
        try {
          const upstream = await route.fetch();
          if (upstream.ok()) {
            await route.fulfill({ response: upstream });
            return;
          }
        } catch {
          // Fall back to local guest mock creation when standalone Next.js runs without API.
        }
      }
      const createdId = `pb-h17-${Date.now().toString(36)}`;
      await route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({
          id: createdId,
          kind: "general",
          status: "active",
          provenanceEventId: `prov-${createdId}`,
        }),
      });
      return;
    }

    if (!hasAuth && parsedUrl.pathname.includes("/brain")) {
      await route.fulfill({
        status: 404,
        contentType: "application/json",
        body: JSON.stringify({ error: "standalone_local_store" }),
      });
      return;
    }

    await route.continue();
  });
}

test.describe("R40 Project Brain v1.0 Complete AT-01..AT-20 Real Browser Acceptance", () => {
  test("AT-01: 4-step Consulting Engagement Wizard blocks natural-person self-review and launches 0% engagement", async ({
    page,
    context,
    baseURL,
  }) => {
    const effectiveBaseUrl = baseURL ?? "http://127.0.0.1:3297";
    await page.setViewportSize({ width: 1440, height: 900 });
    await prepareGuestBrowser(page, context, effectiveBaseUrl, "zh-CN");

    await page.goto("/project/new?mode=consulting&guest=1");
    await expect(page.getByTestId("consulting-engagement-wizard")).toBeVisible();

    await page.getByTestId("consulting-wizard-load-s01-h17").click();
    await expect(page.getByTestId("consulting-wizard-project-name")).toHaveValue(/云屿旅宿.*H17/);
    await page.screenshot({ path: shotPath("pb-01-wizard-zh.png") });

    // Step 1 -> Step 2: Outcomes, Denominator & Stop Authority
    await page.getByTestId("consulting-wizard-next-1").click();
    await expect(page.getByTestId("consulting-wizard-panel-2")).toBeVisible();
    await expect(page.getByTestId("consulting-wizard-denominator")).not.toHaveValue("");
    await expect(page.getByTestId("consulting-wizard-guardrails")).not.toHaveValue("");

    // Step 2 -> Step 3: Natural-Person Anti-Self-Review Gate
    await page.getByTestId("consulting-wizard-next-2").click();
    await expect(page.getByTestId("consulting-wizard-panel-3")).toBeVisible();

    // Different login user account but identical naturalPersonId must be mechanically blocked
    await page.getByTestId("consulting-wizard-reviewer-user").fill("user-consultant-alt");
    await page.getByTestId("consulting-wizard-reviewer-person").fill("np-lin-zhiyuan");
    await expect(page.getByTestId("consulting-wizard-self-review-alert")).toBeVisible();
    await expect(page.getByTestId("consulting-wizard-self-review-alert")).toContainText("SELF_REVIEW");
    await expect(page.getByTestId("consulting-wizard-next-3")).toBeDisabled();

    // Fixing independent natural-person reviewer unlocks Step 4
    await page.getByTestId("consulting-wizard-reviewer-user").fill("user-sponsor-chen");
    await page.getByTestId("consulting-wizard-reviewer-person").fill("np-chen-ya");
    await expect(page.getByTestId("consulting-wizard-self-review-alert")).toHaveCount(0);
    await expect(page.getByTestId("consulting-wizard-next-3")).toBeEnabled();

    // Step 3 -> Step 4: DAG closure & zero-progress verification
    await page.getByTestId("consulting-wizard-next-3").click();
    await expect(page.getByTestId("consulting-wizard-panel-4")).toBeVisible();
    await expect(page.getByTestId("consulting-wizard-zero-progress")).toHaveText("0 / 30 (0%)");
    await expect(page.getByTestId("consulting-wizard-dag-status")).toContainText("闭合通过");

    await page.getByTestId("consulting-wizard-launch").click();
    await expect(page).toHaveURL(/\/project\/pb-h17-[a-z0-9]+\/brain/);
    await expect(page.getByTestId("project-brain-workspace")).toBeVisible();

    // Newly bootstrapped engagement starts honestly at 0 / 30 accepted steps and 0 fabricated notes
    await page.getByTestId("brain-sidebar-tab-progress").click();
    await expect(page.getByTestId("brain-progress-step-count")).toContainText("0 / 30");
    await expect(page.getByTestId("a1-sticky-note")).toHaveCount(0);
  });

  test("AT-02..AT-04 & Appendix A: Dark Navy A1 Canvas, 6 note colors, CJK IME composition, typed edges, 1-vote toggle, and A..G 6-zone overlay", async ({
    page,
    context,
    baseURL,
  }) => {
    const effectiveBaseUrl = baseURL ?? "http://127.0.0.1:3297";
    await page.setViewportSize({ width: 1440, height: 900 });
    await prepareGuestBrowser(page, context, effectiveBaseUrl, "zh-CN");

    await page.addInitScript(() => {
      (window as unknown as { __lastRejectedBrainReason?: string }).__lastRejectedBrainReason = "";
      window.addEventListener("unhandledrejection", (ev) => {
        const reason = ev.reason as { reasonCode?: string } | undefined;
        if (reason?.reasonCode === "DUPLICATE_EDGE" || reason?.reasonCode === "SELF_LOOP") {
          (window as unknown as { __lastRejectedBrainReason?: string }).__lastRejectedBrainReason =
            reason.reasonCode;
          ev.preventDefault();
        }
      });
    });

    await page.goto("/project/e2e-a1-board-h17/brain?guest=1");
    await expect(page.getByTestId("project-brain-a1-viewport")).toBeVisible();

    // Verify Dark Navy #090D1B background, physical A1 1682x1188 sheet units, and central sphere
    const viewportBg = await page
      .getByTestId("project-brain-a1-viewport")
      .evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(viewportBg).toBe("rgb(9, 13, 27)");
    await expect(page.getByTestId("project-brain-a1-sheet")).toHaveAttribute("data-paper-width", "1682");
    await expect(page.getByTestId("project-brain-a1-sheet")).toHaveAttribute("data-paper-height", "1188");
    await expect(page.getByTestId("project-brain-sphere")).toBeVisible();

    // Clicking the central wireframe sphere focuses the right-sidebar Brain Q&A input
    await page.getByTestId("project-brain-sphere").click();
    await expect(page.getByTestId("brain-qa-prompt-input")).toBeFocused();

    // Appendix A: Workshop Facilitator Card A..G 6-Zone Overlay
    await page.getByTestId("a1-workshop-card-select").selectOption("C");
    await expect(page.getByTestId("a1-workshop-card-banner")).toContainText("Card C");
    await expect(page.locator('[data-testid^="a1-workshop-zone-"]')).toHaveCount(6);
    await page.getByTestId("a1-workshop-card-select").selectOption("A");
    await expect(page.getByTestId("a1-workshop-zones-overlay")).toHaveAttribute("data-card-id", "A");
    await expect(page.locator('[data-testid^="a1-workshop-zone-"]')).toHaveCount(6);

    // Create missing sticky note kinds so all 6 typed colors (fact, observation, idea, conflict, action, decision) are live on A1
    const additionalNotes: ReadonlyArray<{ kind: string; title: string; targetX: number; targetY: number }> = [
      { kind: "conflict", title: "分歧风险：渠道高星会员口头升级预期", targetX: 240, targetY: 740 },
      { kind: "action", title: "行动项：09:30 导出 R3 连住锁房只读表", targetX: 680, targetY: 740 },
      { kind: "decision", title: "决定项：峰值 +2 溢出转副手 5m 回拨", targetX: 1120, targetY: 740 },
    ];

    for (const item of additionalNotes) {
      await page.getByTestId("a1-new-note-kind").selectOption(item.kind);
      await page.getByTestId("a1-new-note-input").fill(item.title);
      await page.getByTestId("a1-add-note-btn").click();
      const createdCard = page.locator(`[data-testid="a1-sticky-note"][data-note-kind="${item.kind}"]`).first();
      await expect(createdCard).toBeVisible();
    }

    // Spread newly added bottom-row cards cleanly across A1 zones so all 6 cards are unobstructed
    await page.evaluate((positions) => {
      const key = "wsx.projectBrain.v1.e2e-a1-board-h17";
      const raw = window.localStorage.getItem(key);
      if (!raw) return;
      const env = JSON.parse(raw);
      for (const pos of positions) {
        const found = env.current.notes.find((n: { kind: string }) => n.kind === pos.kind);
        if (found) {
          found.x = pos.targetX;
          found.y = pos.targetY;
        }
      }
      const latestKey = String(env.current.latestSeq);
      if (env.historyBySeq[latestKey]) {
        env.historyBySeq[latestKey] = env.current;
      }
      window.localStorage.setItem(key, JSON.stringify(env));
    }, additionalNotes);
    await page.reload();
    await expect(page.getByTestId("project-brain-a1-sheet")).toBeVisible();

    const expectedColorsByKind: Record<string, string> = {
      fact: "rgb(160, 243, 226)",
      observation: "rgb(255, 229, 141)",
      idea: "rgb(196, 180, 255)",
      conflict: "rgb(255, 185, 164)",
      action: "rgb(154, 206, 255)",
      decision: "rgb(246, 187, 224)",
    };

    for (const [kind, rgb] of Object.entries(expectedColorsByKind)) {
      const card = page.locator(`[data-testid="a1-sticky-note"][data-note-kind="${kind}"]`).first();
      await expect(card).toBeVisible();
      const bg = await card.evaluate((el) => getComputedStyle(el).backgroundColor);
      expect(bg).toBe(rgb);
    }

    // AT-03: CJK IME composition safety (Enter during compositionstart does NOT close editor or lose draft)
    const factCard = page.locator('[data-testid="a1-sticky-note"][data-note-id="note-seed-fact-1"]');
    await pressFocusedEnter(page, factCard.getByTestId("sticky-note-edit-btn"));
    const inlineInput = factCard.getByTestId("sticky-note-inline-input");
    await expect(inlineInput).toBeVisible();

    await inlineInput.fill("渠道政策 P7 与 R3 拼音候选");
    await inlineInput.dispatchEvent("compositionstart");
    await inlineInput.press("Enter");
    // Must STILL be open in inline editor during active CJK IME composition
    await expect(factCard.getByTestId("sticky-note-editor")).toBeVisible();
    await expect(inlineInput).toHaveValue("渠道政策 P7 与 R3 拼音候选");

    await inlineInput.fill("渠道政策 P7 与当日锁房表 R3 口径冲突（已核实）");
    await inlineInput.dispatchEvent("compositionend");
    await inlineInput.press("Enter");
    await expect(factCard.getByTestId("sticky-note-editor")).toHaveCount(0);
    await expect(factCard.getByTestId("sticky-note-title")).toHaveText(
      "渠道政策 P7 与当日锁房表 R3 口径冲突（已核实）",
    );
    await expect(factCard.getByTestId("sticky-note-rev")).toHaveText("rev#2");

    // Typed edges (related, conflict, reference) + self-loop & duplicate rejection
    const obsCard = page.locator('[data-testid="a1-sticky-note"][data-note-id="note-seed-obs-2"]');
    const actionCard = page.locator('[data-testid="a1-sticky-note"][data-note-kind="action"]').first();
    const initialEdgeCount = await page.getByTestId("a1-board-edge").count();

    // Self-loop attempt on factCard -> factCard must not add an edge
    await page.getByTestId("a1-edge-kind-select").selectOption("related");
    await pressFocusedEnter(page, factCard.getByTestId("sticky-note-link-btn"));
    await pressFocusedEnter(page, factCard.getByTestId("sticky-note-link-btn"));
    await expect(page.getByTestId("a1-board-edge")).toHaveCount(initialEdgeCount);

    // Valid related edge: obsCard -> actionCard
    await pressFocusedEnter(page, obsCard.getByTestId("sticky-note-link-btn"));
    await pressFocusedEnter(page, actionCard.getByTestId("sticky-note-link-btn"));
    await expect(page.getByTestId("a1-board-edge")).toHaveCount(initialEdgeCount + 1);
    await expect(page.locator('[data-testid="a1-board-edge"][data-edge-kind="related"]')).toHaveCount(1);

    // AT-04: 1-vote-per-user toggle (0 -> 1 -> 0 on second click by same user; never 2; never auto-promotes idea to decision)
    const ideaCard = page.locator('[data-testid="a1-sticky-note"][data-note-id="note-seed-private-3"]');
    await expect(ideaCard.getByTestId("sticky-note-vote-count")).toHaveText("0");
    await pressFocusedEnter(page, ideaCard.getByTestId("sticky-note-vote-btn"));
    await expect(ideaCard.getByTestId("sticky-note-vote-count")).toHaveText("1");
    await expect(ideaCard).toHaveAttribute("data-note-kind", "idea");

    await pressFocusedEnter(page, ideaCard.getByTestId("sticky-note-vote-btn"));
    await expect(ideaCard.getByTestId("sticky-note-vote-count")).toHaveText("0");

    // Leave 1 clean vote on factCard for visual richness and capture zh-CN + en A1 Canvas screenshots
    await pressFocusedEnter(page, factCard.getByTestId("sticky-note-vote-btn"));
    await expect(factCard.getByTestId("sticky-note-vote-count")).toHaveText("1");
    await page.screenshot({ path: shotPath("pb-02-a1-canvas-zh.png") });

    await page.getByTestId("project-brain-lang-toggle").click();
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.getByTestId("a1-export-pdf-btn")).toContainText("Export A1 Landscape PDF");
    await page.screenshot({ path: shotPath("pb-08-a1-canvas-en.png") });
    await page.getByTestId("project-brain-lang-toggle").click();

    // Duplicate related edge obsCard -> actionCard is rejected without increasing edge count
    await pressFocusedEnter(page, obsCard.getByTestId("sticky-note-link-btn"));
    await pressFocusedEnter(page, actionCard.getByTestId("sticky-note-link-btn"));
    await expect
      .poll(
        async () =>
          page.evaluate(
            () => (window as unknown as { __lastRejectedBrainReason?: string }).__lastRejectedBrainReason,
          ),
        { timeout: 10_000 },
      )
      .toBe("DUPLICATE_EDGE");
    await expect(page.getByTestId("a1-board-edge")).toHaveCount(initialEdgeCount + 1);
  });

  test("AT-05, AT-07, AT-08 & AT-12/AT-16: 116px Timeline asOfSeq replay & Quote into Current, Co-Creation frozen sourceRev diff, and 09.2/09.3 Zero-LLM Hard Gate", async ({
    page,
    context,
    baseURL,
  }) => {
    const effectiveBaseUrl = baseURL ?? "http://127.0.0.1:3297";
    await page.setViewportSize({ width: 1440, height: 900 });
    await prepareGuestBrowser(page, context, effectiveBaseUrl, "zh-CN");

    await page.goto("/project/e2e-timeline-cocreation-h17/brain?guest=1");
    await expect(page.getByTestId("project-brain-timeline-bar")).toBeVisible();

    const timelineBox = await page.getByTestId("project-brain-timeline-bar").boundingBox();
    expect(Math.round(timelineBox?.height ?? 0)).toBe(116);
    await expect(page.getByTestId("brain-timeline-seq-readout")).toHaveText("seq #1 / #1");

    // Add a newer note at seq #2
    await page.getByTestId("a1-new-note-kind").selectOption("observation");
    await page.getByTestId("a1-new-note-input").fill("Seq2 新增早高峰观察贴");
    await page.getByTestId("a1-add-note-btn").click();
    await expect(page.getByTestId("brain-timeline-seq-readout")).toHaveText("seq #2 / #2");
    await expect(
      page.getByTestId("sticky-note-title").filter({ hasText: "Seq2 新增早高峰观察贴" }),
    ).toBeVisible();

    // Scrub back to historical seq #1: seq #2 note disappears & mutating controls lock
    await page.getByTestId("brain-timeline-tick-1").click();
    await expect(page.getByTestId("brain-timeline-readonly-banner")).toBeVisible();
    await expect(
      page.getByTestId("sticky-note-title").filter({ hasText: "Seq2 新增早高峰观察贴" }),
    ).toHaveCount(0);
    await expect(page.getByTestId("brain-qa-prompt-input")).toBeDisabled();
    await expect(page.getByTestId("brain-qa-run-btn")).toBeDisabled();

    // Quote historical note into current live head
    await page.getByTestId("brain-timeline-quote-btn").click();
    await expect(page.getByTestId("brain-timeline-readonly-banner")).toHaveCount(0);
    await expect(page.getByTestId("brain-timeline-seq-readout")).toHaveText("seq #3 / #3");
    await expect(page.getByTestId("sticky-note-title").filter({ hasText: /\[seq#1\]/ })).toBeVisible();

    // AT-07: Pick >= 2 notes into private Co-Creation Desk, bump board rev, verify frozen sourceRev diff badge, and publish synthesis
    const factCard = page.locator('[data-testid="a1-sticky-note"][data-note-id="note-seed-fact-1"]');
    const obsCard = page.locator('[data-testid="a1-sticky-note"][data-note-id="note-seed-obs-2"]');
    await pressFocusedEnter(page, factCard.getByTestId("sticky-note-pick-btn"));
    await pressFocusedEnter(page, obsCard.getByTestId("sticky-note-pick-btn"));

    await page.getByTestId("brain-sidebar-tab-cocreation").click();
    await expect(page.getByTestId("cocreation-picked-item")).toHaveCount(2);

    // Edit factCard on the A1 board to bump rev#1 -> rev#2 while Co-Creation Desk holds frozen rev#1
    await pressFocusedEnter(page, factCard.getByTestId("sticky-note-edit-btn"));
    await factCard.getByTestId("sticky-note-inline-input").fill("渠道政策 P7 与锁房表 R3 冲突（二版修订）");
    await pressFocusedEnter(page, factCard.getByTestId("sticky-note-save-edit"));
    await expect(factCard.getByTestId("sticky-note-rev")).toHaveText("rev#2");
    await expect(page.getByTestId("cocreation-rev-diff-badge")).toBeVisible();
    await expect(page.getByTestId("cocreation-rev-diff-badge")).toContainText("rev#2");

    await page.getByTestId("cocreation-synthesis-title").fill("共创结论：双引并列提示 + 值班副手 +2 兜底");
    await page
      .getByTestId("cocreation-scratchpad-input")
      .fill("结合 P7(16:00) 与 R3(14:00) 双证据冲突，锁定每日 09:30 只读快照并由副手 5 分钟内回拨。");
    await page.screenshot({ path: shotPath("pb-03-cocreation-zh.png") });

    const refEdgesBefore = await page.locator('[data-testid="a1-board-edge"][data-edge-kind="reference"]').count();
    await page.getByTestId("cocreation-publish-btn").click();
    await expect(
      page.getByTestId("sticky-note-title").filter({ hasText: "共创结论：双引并列提示 + 值班副手 +2 兜底" }),
    ).toBeVisible();
    const refEdgesAfter = await page.locator('[data-testid="a1-board-edge"][data-edge-kind="reference"]').count();
    expect(refEdgesAfter).toBeGreaterThanOrEqual(refEdgesBefore + 2);

    // AT-08 & AT-12/AT-16: Constrained AI (picked_only vs full_canvas) and 09.2/09.3 Zero-LLM Hard Gate
    await page.getByTestId("brain-sidebar-tab-qa").click();
    await page.getByTestId("brain-qa-step-select").selectOption("01.1");
    await page.getByTestId("brain-qa-scope-select").selectOption("picked_only");
    await page.getByTestId("brain-qa-prompt-input").fill("仅基于已拾取两张便签提炼核心冲突");
    await page.getByTestId("brain-qa-run-btn").click();

    const pickedAiCard = page.getByTestId("brain-qa-output-card").first();
    await expect(pickedAiCard).toContainText("01.1 · picked_only");
    await expect(pickedAiCard).toContainText("private_draft");
    await expect(pickedAiCard.locator('[data-testid="brain-qa-citations"] span')).toContainText([
      "note:note-seed-fact-1",
      "note:note-seed-obs-2",
    ]);

    await page.getByTestId("brain-qa-scope-select").selectOption("full_canvas");
    await page.getByTestId("brain-qa-prompt-input").fill("汇总全画布在墙便签与行动建议");
    await page.getByTestId("brain-qa-run-btn").click();
    await expect(page.getByTestId("brain-qa-output-card").first()).toContainText("01.1 · full_canvas");

    // Convert AI response to sticky note -> strictly lands as internal_draft (private_draft)
    const internalDraftCountBefore = await page
      .locator('[data-testid="a1-sticky-note"][data-note-visibility="internal_draft"]')
      .count();
    await page.getByTestId("brain-qa-convert-note-btn").first().click();
    await expect(
      page.locator('[data-testid="a1-sticky-note"][data-note-visibility="internal_draft"]'),
    ).toHaveCount(internalDraftCountBefore + 1);

    // Selecting step 09.2 or 09.3 activates Zero-LLM Hard Gate
    for (const humanOnlyStep of ["09.2", "09.3"]) {
      await page.getByTestId("brain-qa-step-select").selectOption(humanOnlyStep);
      await expect(page.getByTestId("brain-qa-zero-ai-guard")).toBeVisible();
      await expect(page.getByTestId("brain-qa-zero-ai-guard")).toContainText(
        `HUMAN_ONLY_AI_FORBIDDEN (${humanOnlyStep})`,
      );
      await expect(page.getByTestId("brain-qa-prompt-input")).toBeDisabled();
      await expect(page.getByTestId("brain-qa-run-btn")).toBeDisabled();
    }
  });

  test("AT-06, AT-11, AT-14, AT-15 & AT-20: Non-self-dismissible blocking objections, natural-person anti-self-review, source revocation cascade, and zero-leak blank template export", async ({
    page,
    context,
    baseURL,
  }) => {
    const effectiveBaseUrl = baseURL ?? "http://127.0.0.1:3297";
    await page.setViewportSize({ width: 1440, height: 900 });
    await prepareGuestBrowser(page, context, effectiveBaseUrl, "zh-CN");

    await page.goto("/project/e2e-governance-h17/brain?guest=1");
    await expect(page.getByTestId("project-brain-workspace")).toBeVisible();

    // Switch actor to independent reviewer (Sponsor Chen) and raise blocking objection on Consultant Lin's note
    await page.getByTestId("project-brain-actor-select").selectOption("user-sponsor-chen");
    const factCard = page.locator('[data-testid="a1-sticky-note"][data-note-id="note-seed-fact-1"]');
    await pressFocusedEnter(page, factCard.getByTestId("sticky-note-objection-btn"));
    await expect(page.getByTestId("a1-blocking-objections-banner")).toBeVisible();

    // Raiser cannot immediately dismiss before owner responds
    const resolveBtn = page.locator('[data-testid^="a1-resolve-objection-"]').first();
    await expect(resolveBtn).toBeDisabled();

    // While blocking objection is open, release gate is mechanically blocked with BLOCKING_OBJECTION_OPEN
    await page.getByTestId("project-brain-view-tab-decisions").click();
    await page.getByTestId("decisions-execute-release-btn").click();
    await expect(page.getByTestId("decisions-release-error")).toContainText("BLOCKING_OBJECTION_OPEN");

    // Switch back to A1 Canvas as note owner (Consultant Lin): owner records response, STILL blocked from self-dismissing
    await page.getByTestId("project-brain-view-tab-canvas").click();
    await page.getByTestId("project-brain-actor-select").selectOption("user-consultant-lin");
    await page.locator('[data-testid^="a1-respond-objection-"]').first().click();
    await expect(resolveBtn).toBeDisabled();
    await expect(resolveBtn).toContainText("禁止主责自撤");

    // Switch to independent objection raiser (Sponsor Chen) -> resolution now succeeds
    await page.getByTestId("project-brain-actor-select").selectOption("user-sponsor-chen");
    await expect(resolveBtn).toBeEnabled();
    await resolveBtn.click();
    await expect(page.getByTestId("a1-blocking-objections-banner")).toHaveCount(0);

    // AT-11 & AT-06: Deliverables cross-module evidence attachment, step submission, anti-self-review, and source revocation cascade
    await page.getByTestId("project-brain-actor-select").selectOption("user-consultant-lin");
    await page.getByTestId("project-brain-view-tab-deliverables").click();
    await expect(page.getByTestId("brain-view-deliverables")).toBeVisible();

    await page.getByTestId("evidence-pick-module-research").click();
    await page.getByTestId("evidence-pick-module-itv").click();
    await page.getByTestId("evidence-pick-module-surveys").click();
    await page.getByTestId("evidence-pick-module-rec").click();
    expect(await page.getByTestId("deliverables-evidence-row").count()).toBeGreaterThanOrEqual(8);

    // Submit step 01.1 as Consultant Lin (np-lin-zhiyuan)
    await page.getByTestId("deliverables-submit-step-btn").click();
    await expect(page.getByTestId("deliverables-submission-row").first()).toContainText("01.1 · attempt #1 · submitted");

    // Attempt self-review with same account -> 403 SELF_REVIEW
    await page.getByTestId("deliverables-accept-submission-btn").click();
    await expect(page.getByTestId("deliverables-review-error")).toContainText("SELF_REVIEW");

    // Attempt self-review with alternate account sharing same naturalPersonId (np-lin-zhiyuan) -> STILL 403 SELF_REVIEW
    await page.getByTestId("project-brain-actor-select").selectOption("user-consultant-alt");
    await page.getByTestId("deliverables-accept-submission-btn").click();
    await expect(page.getByTestId("deliverables-review-error")).toContainText("SELF_REVIEW");

    // Switch to independent natural-person reviewer (Sponsor Chen, np-chen-ya) -> acceptance succeeds
    await page.getByTestId("project-brain-actor-select").selectOption("user-sponsor-chen");
    await page.getByTestId("deliverables-accept-submission-btn").click();
    await expect(page.getByTestId("deliverables-review-error")).toHaveCount(0);
    await expect(page.getByTestId("deliverables-submission-row").first()).toContainText("01.1 · attempt #1 · accepted");
    await page.screenshot({ path: shotPath("pb-05-deliverables-zh.png") });

    // Revoke top cited evidence (cited by submitted step 01.1 artifact) + seed research evidence (cited by A1 note)
    await page.locator('[data-testid^="evidence-revoke-btn-"]').first().click();
    await expect(page.getByTestId("evidence-revoked-badge").first()).toBeVisible();
    await expect(page.getByTestId("artifact-needs-review-badge").first()).toBeVisible();

    const seedResearchBtn = page.getByTestId("evidence-revoke-btn-asset-research-1");
    if ((await seedResearchBtn.count()) > 0 && (await seedResearchBtn.innerText()).includes("撤回")) {
      await seedResearchBtn.click();
    }
    await page.getByTestId("project-brain-view-tab-canvas").click();
    await expect(page.getByTestId("sticky-note-needs-review").first()).toBeVisible();

    // AT-20 (AT-16): Zero-Leak Blank Method Template Export contains zero client notes, evidence, or member identities
    await page.getByTestId("project-brain-view-tab-deliverables").click();
    await page.getByTestId("deliverables-export-blank-template-btn").click();
    const blankJsonRaw = await page.getByTestId("deliverables-blank-template-json").innerText();
    const parsedBlank = JSON.parse(blankJsonRaw) as {
      industryPackCode: string;
      selectedStepCodes: string[];
      roleSlots: unknown[];
    };
    expect(parsedBlank.industryPackCode).toBe("S01");
    expect(parsedBlank.selectedStepCodes).toHaveLength(30);
    expect(parsedBlank.roleSlots).toHaveLength(30);

    for (const forbiddenLeak of [
      "云屿旅宿",
      "CloudIsle",
      "Yunyu",
      "user-consultant-lin",
      "np-lin-zhiyuan",
      "user-sponsor-chen",
      "np-chen-ya",
      "note-seed-",
      "asset-research-",
      "P7",
      "R3",
    ]) {
      expect(blankJsonRaw).not.toContain(forbiddenLeak);
    }
  });

  test("AT-13, AT-17, AT-18 & AT-19: Dual-signed digest-locked release, <= 300s rollback drill, zero-hint 3/3+3/3 blind takeover, and cashBooked:false ledger", async ({
    page,
    context,
    baseURL,
  }) => {
    const effectiveBaseUrl = baseURL ?? "http://127.0.0.1:3297";
    await page.setViewportSize({ width: 1440, height: 900 });
    await prepareGuestBrowser(page, context, effectiveBaseUrl, "zh-CN");

    await page.goto("/project/e2e-release-handover-h17/brain?guest=1");
    await page.getByTestId("project-brain-view-tab-decisions").click();
    await expect(page.getByTestId("brain-view-decisions")).toBeVisible();

    // 1. Single-signature release attempt is blocked
    await page.getByTestId("decisions-business-signer").fill("user-sponsor-chen");
    await page.getByTestId("decisions-it-signer").fill("user-sponsor-chen");
    await page.getByTestId("decisions-execute-release-btn").click();
    await expect(page.getByTestId("decisions-release-error")).toContainText("DUAL_SIGNATURE_REQUIRED");

    // 2. Digest-drifted release attempt is blocked with DIGEST_MISMATCH
    await page.getByTestId("decisions-it-signer").fill("user-it-zhao");
    const originalDigest = await page.evaluate(() => {
      const key = "wsx.projectBrain.v1.e2e-release-handover-h17";
      const env = JSON.parse(window.localStorage.getItem(key)!);
      const saved = env.releaseState.packetDigest as string;
      env.releaseState.packetDigest = "0".repeat(64);
      window.localStorage.setItem(key, JSON.stringify(env));
      return saved;
    });
    await page.getByTestId("decisions-execute-release-btn").click();
    await expect(page.getByTestId("decisions-release-error")).toContainText("DIGEST_MISMATCH");

    // Restore matching SHA-256 digest -> dual-signed release executes
    await page.evaluate((restored) => {
      const key = "wsx.projectBrain.v1.e2e-release-handover-h17";
      const env = JSON.parse(window.localStorage.getItem(key)!);
      env.releaseState.packetDigest = restored;
      window.localStorage.setItem(key, JSON.stringify(env));
    }, originalDigest);
    await page.getByTestId("decisions-execute-release-btn").click();
    await expect(page.getByTestId("decisions-release-error")).toHaveCount(0);
    await expect(page.getByTestId("decisions-execute-release-btn")).toContainText("受控放行已双签生效");

    // 3. Terminal & tablet kill-switch rollback SLA verification (<= 300s)
    await page.getByTestId("decisions-rollback-seconds-input").fill("345");
    await page.getByTestId("decisions-rollback-drill-btn").click();
    await expect(page.getByTestId("decisions-rollback-verdict")).toContainText("345s (BREACH > 300s)");

    await page.getByTestId("decisions-rollback-seconds-input").fill("165");
    await page.getByTestId("decisions-rollback-drill-btn").click();
    await expect(page.getByTestId("decisions-rollback-verdict")).toContainText("165s (PASS <= 300s)");

    // 4. Zero-Hint 3/3 + 3/3 Blind Takeover Drill: incomplete (4/6) and hinted rounds are rejected
    await page.getByTestId("blind-takeover-pass-routine-btn").click();
    await page.getByTestId("blind-takeover-pass-routine-btn").click();
    await page.getByTestId("blind-takeover-pass-exception-btn").click();
    await page.getByTestId("blind-takeover-pass-exception-btn").click();
    await expect(page.getByTestId("blind-takeover-routine")).toHaveText("2 / 3");
    await expect(page.getByTestId("blind-takeover-exception")).toHaveText("2 / 3");
    await expect(page.getByTestId("decisions-complete-handover-btn")).toBeDisabled();

    // Even at 3/3 + 3/3, giving 1 consultant hint invalidates the blind drill
    await page.getByTestId("blind-takeover-pass-routine-btn").click();
    await page.getByTestId("blind-takeover-pass-exception-btn").click();
    await page.getByTestId("blind-takeover-add-hint-btn").click();
    await expect(page.getByTestId("blind-takeover-hint-violation")).toContainText("BLIND_DRILL_INCOMPLETE");
    await expect(page.getByTestId("decisions-complete-handover-btn")).toBeDisabled();

    // Draw 6 fresh blind tasks and pass 3/3 primary + 3/3 backup with 0 hints
    await page.getByTestId("blind-takeover-reset-fresh-btn").click();
    for (let i = 0; i < 3; i += 1) {
      await page.getByTestId("blind-takeover-pass-routine-btn").click();
      await page.getByTestId("blind-takeover-pass-exception-btn").click();
    }
    await expect(page.getByTestId("blind-takeover-hints")).toHaveText("0");
    await expect(page.getByTestId("blind-takeover-routine")).toHaveText("3 / 3");
    await expect(page.getByTestId("blind-takeover-exception")).toHaveText("3 / 3");
    await expect(page.getByTestId("decisions-complete-handover-btn")).toBeEnabled();

    await page.getByTestId("decisions-complete-handover-btn").click();
    await expect(page.getByTestId("decisions-complete-handover-btn")).toContainText("已完成客户独立接管");

    // 5. D+7 / D+30 / D+90 Value Ledger keeps cashBooked: false and computes net deducted hours
    await expect(page.getByTestId("value-ledger-cash-booked")).toContainText("cashBooked: false");
    await expect(page.getByTestId("value-ledger-net-hours")).toHaveText("4 h/wk");
    await page.screenshot({ path: shotPath("pb-06-decisions-release-zh.png") });
  });

  test("AT-09 & AT-10: 8-viewport zero horizontal overflow, <960px structured list + keyboard flow, and physical ISO A1 Landscape PDF (841x594mm) with Page 2 overflow appendix", async ({
    page,
    context,
    baseURL,
  }) => {
    const effectiveBaseUrl = baseURL ?? "http://127.0.0.1:3297";
    await page.setViewportSize({ width: 1440, height: 900 });
    await prepareGuestBrowser(page, context, effectiveBaseUrl, "zh-CN");

    await page.goto("/project/e2e-responsive-pdf-h17/brain?guest=1");
    await expect(page.getByTestId("project-brain-workspace")).toBeVisible();

    // AT-09: Assert zero horizontal overflow across all 8 required viewport widths
    const viewports = [320, 390, 650, 768, 1024, 1280, 1440, 1920];
    for (const width of viewports) {
      const height = width < 768 ? 812 : 900;
      await page.setViewportSize({ width, height });
      const noOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      );
      expect(noOverflow, `Expected zero horizontal overflow at viewport width ${width}px`).toBe(true);

      if (width < 960) {
        await expect(page.getByTestId("a1-structured-list-view")).toBeVisible();
      } else {
        await expect(page.getByTestId("project-brain-a1-viewport")).toBeVisible();
      }
    }

    // Mobile 375x812 structured list keyboard operation & high-res mobile screenshot
    await page.setViewportSize({ width: 375, height: 812 });
    await expect(page.getByTestId("a1-structured-list-view")).toBeVisible();
    const firstListVoteBtn = page.getByTestId("sticky-note-vote-btn").first();
    await firstListVoteBtn.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("sticky-note-vote-count").first()).toHaveText("1");
    await page.screenshot({ path: shotPath("pb-10-mobile-structured-list-zh.png") });
    await firstListVoteBtn.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("sticky-note-vote-count").first()).toHaveText("0");

    // Restore 1440x900 desktop for AT-10 physical ISO A1 Landscape PDF export verification
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(page.getByTestId("project-brain-a1-viewport")).toBeVisible();

    // Add one private_draft note (must be excluded from PDF) and one >140-char shared note (must trigger Page 2 appendix)
    await page.getByTestId("a1-new-note-kind").selectOption("idea");
    await page.getByTestId("a1-new-note-visibility").selectOption("private_draft");
    await page.getByTestId("a1-new-note-input").fill("PRIVATE_INTERNAL_SECRET_DRAFT_991");
    await page.getByTestId("a1-add-note-btn").click();

    const longOverflowBody =
      "SHARED_A1_LONG_OVERFLOW_NOTE_HEAD_101: " +
      "Frontline shift capacity verification across 118 rooms confirms 8 primary lookup slots vs 10 incoming Gold requests requiring +2 deputy takeover and 5-minute callback SLA TAIL_VERIFIED_END_202.";
    await page.getByTestId("a1-new-note-kind").selectOption("fact");
    await page.getByTestId("a1-new-note-visibility").selectOption("joint_room");
    await page.getByTestId("a1-new-note-input").fill(longOverflowBody);
    await page.getByTestId("a1-add-note-btn").click();

    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByTestId("a1-export-pdf-btn").click(),
    ]);
    expect(download.suggestedFilename()).toMatch(/e2e-responsive-pdf-h17-a1-landscape-seq\d+\.pdf$/);
    const downloadedFile = await download.path();
    expect(downloadedFile).not.toBeNull();

    const pdfBytes = fs.readFileSync(downloadedFile!);
    const pdfText = pdfBytes.toString("utf8");

    // Header & EOF
    expect(pdfText.startsWith("%PDF-1.4\n")).toBe(true);
    expect(pdfText.trimEnd().endsWith("%%EOF")).toBe(true);

    // Physical ISO A1 Landscape MediaBox [0 0 2383.94 1683.78] => 841.00 x 594.00 mm (± 1 mm)
    const mediaBoxMatch = pdfText.match(/\/MediaBox \[0 0 ([0-9.]+) ([0-9.]+)\]/);
    expect(mediaBoxMatch).not.toBeNull();
    const widthPt = Number(mediaBoxMatch![1]);
    const heightPt = Number(mediaBoxMatch![2]);
    expect(widthPt).toBe(2383.94);
    expect(heightPt).toBe(1683.78);
    const widthMm = (widthPt / 72) * 25.4;
    const heightMm = (heightPt / 72) * 25.4;
    expect(Math.abs(widthMm - 841)).toBeLessThanOrEqual(1);
    expect(Math.abs(heightMm - 594)).toBeLessThanOrEqual(1);

    // Private draft notes MUST NOT leak into exported PDF bytes
    expect(pdfText).not.toContain("PRIVATE_INTERNAL_SECRET_DRAFT_991");
    expect(pdfText).not.toContain("note-seed-private-3");

    // Long note (> 140 chars) triggers Page 2 structured overflow appendix without losing tail text
    expect(pdfText).toContain("/Count 2");
    expect(pdfText).toContain("A1 STICKY NOTE OVERFLOW APPENDIX \\(PAGE 2\\)");
    expect(pdfText).toContain("SHARED_A1_LONG_OVERFLOW_NOTE_HEAD_101");
    expect(pdfText).toContain("TAIL_VERIFIED_END_202");
  });

  test("Appendix B & Stress Benchmark: Consulting Path Role Challenge quiz-before-reveal, S01 H17 118-room Shift Simulator, and Portfolio 500-note / 800-edge benchmark (< 2s)", async ({
    page,
    context,
    baseURL,
  }) => {
    const effectiveBaseUrl = baseURL ?? "http://127.0.0.1:3297";
    await page.setViewportSize({ width: 1440, height: 900 });
    await prepareGuestBrowser(page, context, effectiveBaseUrl, "zh-CN");

    await page.goto("/project/e2e-appendix-bench-h17/brain?guest=1");
    await page.getByTestId("project-brain-view-tab-consulting-path").click();
    await expect(page.getByTestId("brain-view-consulting-path")).toBeVisible();

    // Inspect 09.2 contract in 10-phase x 3-step DAG -> 0-AI Human-Only Hard Gate badge
    await page.getByTestId("consulting-path-step-09-2").click();
    await expect(page.getByTestId("consulting-path-zero-ai-badge")).toBeVisible();

    // Role Challenge Quiz-Before-Reveal: expert diagnosis is hidden until user commits a choice
    const firstChallengeCard = page.locator('[data-testid^="role-challenge-card-"]').first();
    const firstSubmitBtn = firstChallengeCard.locator('[data-testid^="role-challenge-submit-"]');
    await expect(firstSubmitBtn).toBeDisabled();
    await expect(firstChallengeCard.locator('[data-testid^="role-challenge-reveal-"]')).toHaveCount(0);

    await firstChallengeCard.locator('[data-testid^="role-challenge-opt-"]').first().click();
    await firstChallengeCard
      .locator('[data-testid^="role-challenge-rationale-"]')
      .fill("锁定双证据并列展示与副手回拨兜底，禁止单源直发");
    await expect(firstSubmitBtn).toBeEnabled();
    await firstSubmitBtn.click();
    await expect(firstChallengeCard.locator('[data-testid^="role-challenge-reveal-"]')).toBeVisible();

    // S01 H17 118-Room Shift Capacity & Net Hours Simulator
    await expect(page.getByTestId("h17-sim-rooms")).toHaveValue("118");
    await expect(page.getByTestId("h17-sim-slot-balance")).toHaveText("8 slots + 2 deputy vs 10");

    await page.getByTestId("h17-sim-queue").fill("13");
    await expect(page.getByTestId("h17-sim-slot-balance")).toHaveText("8 slots + 2 deputy vs 13");
    await expect(page.getByTestId("h17-sim-outputs")).toContainText("+3");

    await page.getByTestId("h17-sim-queue").fill("10");
    await expect(page.getByTestId("h17-sim-outputs")).toContainText("SLA <= 5");
    await page.screenshot({ path: shotPath("pb-04-consulting-path-h17-zh.png") });

    // Switch Consulting Path to English and capture pb-09-consulting-path-en.png
    await page.getByTestId("project-brain-lang-toggle").click();
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.getByTestId("consulting-path-h17-simulator")).toContainText(
      "S01 CloudIsle Lakeside H17 — Shift Capacity & D+7/30/90 Net Hours Simulator",
    );
    await page.screenshot({ path: shotPath("pb-09-consulting-path-en.png") });
    await page.getByTestId("project-brain-lang-toggle").click();

    // Portfolio 500-note / 800-edge stress benchmark (< 2000ms)
    await page.getByTestId("project-brain-view-tab-portfolio").click();
    await expect(page.getByTestId("brain-view-portfolio")).toBeVisible();

    const t0 = Date.now();
    await page.getByTestId("portfolio-seed-stress-btn").click();
    const stressBanner = page.getByTestId("portfolio-stress-result");
    await expect(stressBanner).toBeVisible();
    const seedWallMs = Date.now() - t0;
    expect(seedWallMs).toBeLessThan(2000);
    await expect(page.getByTestId("brain-view-portfolio")).toContainText("500");
    await expect(page.getByTestId("brain-view-portfolio")).toContainText("800");
    await page.screenshot({ path: shotPath("pb-07-portfolio-500notes-zh.png") });

    // Verify A1 physical canvas mounts the 500-note / 800-edge dataset smoothly within < 2s
    const tCanvas = Date.now();
    await page.getByTestId("portfolio-open-a1-btn").click();
    await expect(page.getByTestId("project-brain-a1-sheet")).toBeVisible();
    await expect(page.getByTestId("a1-sticky-note")).toHaveCount(500);
    expect(Date.now() - tCanvas).toBeLessThan(2000);
  });
});
