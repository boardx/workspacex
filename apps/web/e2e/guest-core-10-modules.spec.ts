import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { expect, test, type Page, type Response } from "@playwright/test";
import { GUEST_CHAT_THREADS_STORAGE_KEY } from "../lib/guest-chat-store";

const SCREENSHOT_DIR =
  process.env.WSX_E2E_SHOT_DIR || path.join(os.tmpdir(), "wsx-e18-shots");

function shotPath(fileName: string): string {
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  return path.join(SCREENSHOT_DIR, fileName);
}

interface PageTelemetry {
  pageErrors: string[];
  http401s: string[];
  detach: () => void;
}

function attachTelemetry(page: Page): PageTelemetry {
  const pageErrors: string[] = [];
  const http401s: string[] = [];

  const onPageError = (err: Error) => {
    pageErrors.push(err.message || String(err));
  };
  const onResponse = (res: Response) => {
    if (res.status() === 401) {
      http401s.push(`${res.request().method()} ${res.url()}`);
    }
  };

  page.on("pageerror", onPageError);
  page.on("response", onResponse);

  return {
    pageErrors,
    http401s,
    detach: () => {
      page.off("pageerror", onPageError);
      page.off("response", onResponse);
    },
  };
}

async function assertNoErrorBoundary(page: Page, label: string): Promise<void> {
  const bodyText = await page.evaluate(() => document.body?.innerText ?? "");
  expect(
    bodyText,
    `Unexpected React error boundary text on ${label}`,
  ).not.toContain("页面出了点问题");
}

async function ensureZhCnGuestContext(page: Page, baseURL: string): Promise<void> {
  const originUrl = new URL(baseURL);
  await page.context().clearCookies();
  await page.context().addCookies([
    {
      name: "workspacex-locale",
      value: "zh-CN",
      domain: originUrl.hostname,
      path: "/",
    },
  ]);
}

async function gotoAndWaitForTestId(
  page: Page,
  route: string,
  readyTestId: string,
): Promise<void> {
  await page.goto(route, { waitUntil: "domcontentloaded" });
  const target = page.getByTestId(readyTestId);
  try {
    await expect(target).toBeVisible({ timeout: 65_000 });
  } catch {
    // Next.js dev server may restart its worker on memory threshold mid-navigation;
    // reload once so client hydration completes on the fresh worker.
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(target).toBeVisible({ timeout: 65_000 });
  }
}

test.describe("Round E18: Real Browser Zero-Login 10-Module Core E2E", () => {
  test("01. Entry & Home: /login -> guest CTA -> /home?guest=1 with zero 401s", async ({
    page,
    baseURL,
  }) => {
    await ensureZhCnGuestContext(page, baseURL ?? "http://127.0.0.1:3198");
    const telemetry = attachTelemetry(page);

    try {
      await page.goto("/login", { waitUntil: "domcontentloaded" });
      const guestCta = page.getByTestId("login-guest-offline-btn");
      await expect(guestCta).toBeVisible();

      const loginBody = await page.evaluate(() => document.body?.innerText ?? "");
      expect(loginBody).not.toContain("2D 白板 / 3D 空间");

      await guestCta.click();
      await page.waitForURL(/\/home\?guest=1/, { timeout: 60_000 });
      await expect(page.getByTestId("shell-rail")).toBeVisible();
      await page.waitForTimeout(1500);

      await assertNoErrorBoundary(page, "/home?guest=1");
      expect(telemetry.pageErrors, `Uncaught pageerrors on /home?guest=1: ${telemetry.pageErrors.join("; ")}`).toEqual([]);
      expect(telemetry.http401s, `Unexpected 401 responses on /home?guest=1: ${telemetry.http401s.join("; ")}`).toEqual([]);

      await page.screenshot({ path: shotPath("e18-01-home.png"), fullPage: false });
    } finally {
      telemetry.detach();
    }
  });

  test("Guest chat keeps repeated New clicks and unsent text out of history", async ({ page, baseURL }) => {
    await ensureZhCnGuestContext(page, baseURL ?? "http://127.0.0.1:3198");
    await gotoAndWaitForTestId(page, "/chat?guest=1", "copilotkit-v2-input");
    const input = page.getByTestId("copilotkit-v2-input");
    const create = page.getByTestId("chat-thread-create");
    const history = () => page.evaluate(key => localStorage.getItem(key), GUEST_CHAT_THREADS_STORAGE_KEY);
    const before = await history();
    const writes: string[] = [];
    page.on("request", request => {
      const path = new URL(request.url()).pathname;
      if (request.method() === "POST" && /\/(?:threads\/mutate|agent\/[^/]+\/run)$/.test(path)) writes.push(path);
    });
    await expect(create).toHaveAccessibleName("新对话");
    await create.click();
    await expect(create).toHaveAccessibleName("新对话");
    await expect(create).not.toHaveAttribute("aria-busy", "true");
    await input.fill("   ");
    await input.press("Enter");
    await input.fill("先写草稿，稍后再发");
    await create.click();
    await create.click();
    await expect(input).toBeFocused();
    await expect(input).toHaveValue("先写草稿，稍后再发");
    await expect(page).toHaveURL(/\/chat\?guest=1$/);
    await expect(page.getByTestId("copilotkit-v2-thread-list").locator('[aria-current="page"]')).toHaveCount(0);
    expect(await history()).toBe(before);
    expect(writes).toEqual([]);
  });

  test("02. Chat & Skill Mount: zero /wx_local_* dev bar, skill popover loads, send message without crash", async ({
    page,
    baseURL,
  }) => {
    await ensureZhCnGuestContext(page, baseURL ?? "http://127.0.0.1:3198");
    const telemetry = attachTelemetry(page);

    try {
      await gotoAndWaitForTestId(page, "/chat?guest=1", "copilotkit-v2-input");
      await page.waitForTimeout(1000);

      const chatBody = await page.evaluate(() => document.body?.innerText ?? "");
      expect(chatBody).not.toContain("/wx_local_board_read");
      expect(chatBody).not.toContain("/wx_local_ocr");
      expect(chatBody).not.toContain("/wx_local_knowledge_search");

      await page.getByTestId("chat-composer-tools").click();
      const skillMountBtn = page.getByTestId("chat-skill-mount").first();
      await expect(skillMountBtn).toBeVisible();
      await skillMountBtn.click();

      const skillPicker = page.getByTestId("chat-skill-mount-picker");
      await expect(skillPicker).toBeVisible();
      await expect(page.getByTestId("chat-skill-mount-options")).toBeVisible();

      // Close skill picker before typing into composer.
      const cancelBtn = page.getByTestId("chat-skill-mount-cancel");
      if (await cancelBtn.isVisible().catch(() => false)) {
        await cancelBtn.click();
      } else {
        await page.keyboard.press("Escape");
      }

      const input = page.getByTestId("copilotkit-v2-input");
      await input.fill("Hello from E18 guest browser test");
      const sendBtn = page.getByTestId("copilotkit-v2-send").first();
      await expect(sendBtn).toBeEnabled();
      await sendBtn.click();

      await page.waitForTimeout(1500);
      await assertNoErrorBoundary(page, "/chat?guest=1");
      expect(telemetry.pageErrors, `Uncaught pageerrors on /chat?guest=1: ${telemetry.pageErrors.join("; ")}`).toEqual([]);

      await page.screenshot({ path: shotPath("e18-02-chat.png"), fullPage: false });
    } finally {
      telemetry.detach();
    }
  });

  test("03. Skills: catalog renders, fork template into draft (no dead-end), and run interactive Trial Run", async ({
    page,
    baseURL,
  }) => {
    await ensureZhCnGuestContext(page, baseURL ?? "http://127.0.0.1:3198");
    const telemetry = attachTelemetry(page);

    try {
      await gotoAndWaitForTestId(page, "/skill?guest=1", "skill-catalog-list");
      await expect(page.getByText("深度研究简报").first()).toBeVisible();

      await page.getByTestId("skill-create-open").click();
      await expect(page.getByTestId("skill-create-modal")).toBeVisible();
      const modalText = await page.getByTestId("skill-create-modal").innerText();
      expect(modalText).not.toContain("这条路径还没有后端");

      await expect(page.getByTestId("skill-create-template-fork")).toBeVisible();
      await page.getByTestId("skill-fork-name-input").fill("E18 季度洞察技能草稿");
      await page
        .getByTestId("skill-fork-prompt-input")
        .fill("请根据输入主题输出结构化洞察与行动建议。");
      await page.getByTestId("skill-fork-submit").click();

      await expect(page.getByTestId("skill-detail-panel")).toBeVisible();
      await expect(page.getByTestId("skill-trial-run-input")).toBeVisible();
      await page.getByTestId("skill-trial-run-input").fill("分析 Q4 企业协作产品趋势");
      await page.getByTestId("skill-trial-run-submit").click();

      const trialOutput = page.getByTestId("skill-detail-trialrun-output");
      await expect(trialOutput).toBeVisible();
      await expect(trialOutput).toContainText("分析 Q4 企业协作产品趋势");

      await assertNoErrorBoundary(page, "/skill?guest=1");
      expect(telemetry.pageErrors, `Uncaught pageerrors on /skill?guest=1: ${telemetry.pageErrors.join("; ")}`).toEqual([]);

      await page.screenshot({ path: shotPath("e18-03-skills.png"), fullPage: false });
    } finally {
      telemetry.detach();
    }
  });

  test("04. Digital Experts: all 7 official digital experts render without login", async ({
    page,
    baseURL,
  }) => {
    await ensureZhCnGuestContext(page, baseURL ?? "http://127.0.0.1:3198");
    const telemetry = attachTelemetry(page);

    try {
      await gotoAndWaitForTestId(page, "/agent?guest=1", "agent-directory-grid");

      for (const id of ["D001", "D002", "D003", "D004", "D005", "D006", "D007"]) {
        await expect(page.getByTestId(`agent-card-${id}`)).toBeVisible();
      }

      await assertNoErrorBoundary(page, "/agent?guest=1");
      expect(telemetry.pageErrors, `Uncaught pageerrors on /agent?guest=1: ${telemetry.pageErrors.join("; ")}`).toEqual([]);
    } finally {
      telemetry.detach();
    }
  });

  test("05. AIDT 1-Click Studio: /aidt?guest=1 opens AidtStudioFrame directly without empty group wrapper", async ({
    page,
    baseURL,
  }) => {
    await ensureZhCnGuestContext(page, baseURL ?? "http://127.0.0.1:3198");
    const telemetry = attachTelemetry(page);

    try {
      await gotoAndWaitForTestId(page, "/aidt?guest=1", "aidt-studio-frame");
      await expect(page.getByTestId("aidt-studio-iframe")).toBeVisible();

      const aidtBody = await page.evaluate(() => document.body?.innerText ?? "");
      expect(aidtBody).not.toContain("0 可进入的小组");
      await assertNoErrorBoundary(page, "/aidt?guest=1");
      expect(telemetry.pageErrors, `Uncaught pageerrors on /aidt?guest=1: ${telemetry.pageErrors.join("; ")}`).toEqual([]);

      await page.screenshot({ path: shotPath("e18-04-aidt-studio.png"), fullPage: false });
    } finally {
      telemetry.detach();
    }
  });

  test("06-09. Research, Digital Interview, Survey & Recording load cleanly with zero 401 error alerts", async ({
    page,
    baseURL,
  }) => {
    await ensureZhCnGuestContext(page, baseURL ?? "http://127.0.0.1:3198");
    const telemetry = attachTelemetry(page);

    try {
      // 06. Deep Research
      await gotoAndWaitForTestId(page, "/research?guest=1", "research-create");
      await page.waitForTimeout(800);
      await expect(page.getByTestId("research-history-error")).toHaveCount(0);
      await assertNoErrorBoundary(page, "/research?guest=1");

      // 07. Digital Interview
      await gotoAndWaitForTestId(page, "/itv?guest=1", "shell-rail");
      await page.waitForTimeout(800);
      await expect(page.getByTestId("itv-history-error")).toHaveCount(0);
      await expect(page.getByTestId("itv-experts-error")).toHaveCount(0);
      await assertNoErrorBoundary(page, "/itv?guest=1");

      // Switch to experts tab if present and verify built-in experts render without error.
      const expertsTab = page.getByRole("tab", { name: /专家|Experts/i }).first();
      if (await expertsTab.isVisible().catch(() => false)) {
        await expertsTab.click();
        await page.waitForTimeout(600);
        await expect(page.getByTestId("itv-experts-error")).toHaveCount(0);
      }

      // 08. Survey
      await gotoAndWaitForTestId(page, "/studio/survey?guest=1", "shell-rail");
      await page.waitForTimeout(800);
      await expect(page.getByTestId("err-survey-library")).toHaveCount(0);
      await assertNoErrorBoundary(page, "/studio/survey?guest=1");
      await page.screenshot({
        path: shotPath("e18-06-research-itv-survey.png"),
        fullPage: false,
      });

      // 09. Recording
      await gotoAndWaitForTestId(page, "/rec?guest=1", "shell-rail");
      await page.waitForTimeout(800);
      await expect(page.getByTestId("rec-history-error")).toHaveCount(0);
      await expect(page.getByTestId("rec-history-tag-error")).toHaveCount(0);
      await assertNoErrorBoundary(page, "/rec?guest=1");

      expect(telemetry.pageErrors, `Uncaught pageerrors on studio routes: ${telemetry.pageErrors.join("; ")}`).toEqual([]);
    } finally {
      telemetry.detach();
    }
  });

  test("10. Projects, Project New & Personal Brain render cleanly without 401 or denied StateShell", async ({
    page,
    baseURL,
  }) => {
    await ensureZhCnGuestContext(page, baseURL ?? "http://127.0.0.1:3198");
    const telemetry = attachTelemetry(page);

    try {
      // /projects?guest=1
      await gotoAndWaitForTestId(page, "/projects?guest=1", "projects-new");
      await page.waitForTimeout(800);
      await expect(page.getByTestId("projects-list-error")).toHaveCount(0);
      await assertNoErrorBoundary(page, "/projects?guest=1");

      // /project/new?mode=consulting&guest=1
      await gotoAndWaitForTestId(page, "/project/new?mode=consulting&guest=1", "shell-rail");
      await page.waitForTimeout(800);
      await assertNoErrorBoundary(page, "/project/new?mode=consulting&guest=1");

      // /brain?guest=1
      await gotoAndWaitForTestId(page, "/brain?guest=1", "brain-tabs");
      await expect(page.getByTestId("brain-tab-personal")).toBeVisible();
      await expect(page.getByTestId("state-denied")).toHaveCount(0);
      await expect(page.getByTestId("state-dep-failed")).toHaveCount(0);
      await assertNoErrorBoundary(page, "/brain?guest=1");

      await page.screenshot({
        path: shotPath("e18-05-projects-brain.png"),
        fullPage: false,
      });

      expect(telemetry.pageErrors, `Uncaught pageerrors on projects/brain: ${telemetry.pageErrors.join("; ")}`).toEqual([]);
    } finally {
      telemetry.detach();
    }
  });

  test("11. Bilingual Parity: toggle zh-CN -> en on /chat?guest=1 with zero uncaught pageerror", async ({
    page,
    baseURL,
  }) => {
    await ensureZhCnGuestContext(page, baseURL ?? "http://127.0.0.1:3198");
    const telemetry = attachTelemetry(page);

    try {
      await gotoAndWaitForTestId(page, "/chat?guest=1", "rail-profile-menu");
      await page.getByTestId("rail-profile-menu").click();
      const langToggle = page.getByTestId("rail-language-toggle");
      await expect(langToggle).toContainText("EN");

      await langToggle.click();
      await expect(langToggle).toContainText("中文");
      await expect(page.getByTestId("shell-rail")).toHaveAttribute(
        "aria-label",
        "Main navigation",
      );

      await assertNoErrorBoundary(page, "/chat?guest=1 (en)");
      expect(telemetry.pageErrors, `Uncaught pageerrors after locale toggle: ${telemetry.pageErrors.join("; ")}`).toEqual([]);
    } finally {
      telemetry.detach();
    }
  });
});
