import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";

const SCREENSHOT_DIR =
  process.env.WSX_E2E_SHOT_DIR || path.join(os.tmpdir(), "wsx-e2e-shots");

const RAW_I18N_KEY_PATTERN =
  /\b(?:shell|chat|project|projects|aiCatalog|common|ui|entry|auth|survey|research|interview|recording|workflowGrants)\.[a-zA-Z][a-zA-Z0-9_.-]*\b/;

function shotPath(fileName: string): string {
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  return path.join(SCREENSHOT_DIR, fileName);
}

async function assertZeroRawI18nKeys(page: Page, label: string): Promise<void> {
  const visibleBodyText = await page.evaluate(() => document.body?.innerText ?? "");
  const match = visibleBodyText.match(RAW_I18N_KEY_PATTERN);
  expect(
    match,
    `Expected zero raw i18n dot keys on ${label}, but found "${match?.[0] ?? ""}"`,
  ).toBeNull();
}

async function getLocaleCookie(context: BrowserContext): Promise<string | undefined> {
  const cookies = await context.cookies();
  return cookies.find((c) => c.name === "workspacex-locale")?.value;
}

async function resetLocaleToZhCn(page: Page, context: BrowserContext, baseURL: string): Promise<void> {
  const originUrl = new URL(baseURL);
  await context.addCookies([
    {
      name: "workspacex-locale",
      value: "zh-CN",
      domain: originUrl.hostname,
      path: "/",
    },
  ]);
  await page.addInitScript(() => {
    try {
      window.localStorage.setItem("wsx.guestMode.v1", "1");
    } catch {
      // Ignore restricted storage during early navigation frames.
    }
  });
}

interface BilingualRouteCase {
  readonly slug: string;
  readonly route: string;
  readonly toggleTestId: string;
  readonly assertZh: (page: Page) => Promise<void>;
  readonly assertEn: (page: Page) => Promise<void>;
}

const BILINGUAL_ROUTE_CASES: readonly BilingualRouteCase[] = [
  {
    slug: "chat",
    route: "/chat?guest=1",
    toggleTestId: "rail-language-toggle",
    assertZh: async (page) => {
      await expect(page.getByTestId("shell-rail")).toHaveAttribute("aria-label", "主导航", {
        timeout: 150_000,
      });
      await expect(page.getByTestId("onboarding-stage-label")).toContainText("访客");
    },
    assertEn: async (page) => {
      await expect(page.getByTestId("shell-rail")).toHaveAttribute("aria-label", "Main navigation");
      await expect(page.getByTestId("guest-register-claim-cta")).toContainText(/Register|Sync|Cloud/i);
    },
  },
  {
    slug: "skill",
    route: "/skill?guest=1",
    toggleTestId: "rail-language-toggle",
    assertZh: async (page) => {
      await expect(page.getByTestId("shell-rail")).toHaveAttribute("aria-label", "主导航");
      await expect(page.getByRole("button", { name: "本组织可用" }).or(page.getByRole("button", { name: /组织/ }).first())).toBeVisible();
    },
    assertEn: async (page) => {
      await expect(page.getByTestId("shell-rail")).toHaveAttribute("aria-label", "Main navigation");
      await expect(page.getByRole("button", { name: "Available to organization" })).toBeVisible();
      await expect(page.getByRole("button", { name: "Platform catalog" })).toBeVisible();
    },
  },
  {
    slug: "agent",
    route: "/agent?guest=1",
    toggleTestId: "rail-language-toggle",
    assertZh: async (page) => {
      await expect(page.getByTestId("shell-rail")).toHaveAttribute("aria-label", "主导航");
      await expect(page.getByRole("button", { name: "平台公共目录" }).or(page.getByRole("button", { name: /平台|组织/ }).first())).toBeVisible();
    },
    assertEn: async (page) => {
      await expect(page.getByTestId("shell-rail")).toHaveAttribute("aria-label", "Main navigation");
      await expect(page.getByRole("button", { name: "Available to organization" })).toBeVisible();
      await expect(page.getByRole("button", { name: "Platform catalog" })).toBeVisible();
    },
  },
  {
    slug: "project-new",
    route: "/project/new?guest=1",
    toggleTestId: "rail-language-toggle",
    assertZh: async (page) => {
      await expect(page.getByTestId("project-new")).toBeVisible();
      await expect(page.getByTestId("project-new-name")).toHaveAttribute("aria-label", "项目名称");
      await expect(page.getByTestId("project-new-create")).toHaveText("创建");
    },
    assertEn: async (page) => {
      await expect(page.getByTestId("shell-rail")).toHaveAttribute("aria-label", "Main navigation");
      await expect(page.getByTestId("project-new-name")).toHaveAttribute("aria-label", "Project name");
      await expect(page.getByTestId("project-new-create")).toHaveText("Create");
    },
  },
  {
    slug: "consulting-wizard",
    route: "/project/new?mode=consulting&guest=1",
    toggleTestId: "rail-language-toggle",
    assertZh: async (page) => {
      await expect(page.getByTestId("consulting-wizard-title")).toContainText("新建 AI 转型咨询项目");
      await expect(page.getByTestId("consulting-wizard-step-pill-1")).toContainText("行业方法包与步骤预设");
    },
    assertEn: async (page) => {
      await expect(page.getByTestId("consulting-wizard-title")).toContainText(
        "Create AI Consulting Engagement (Project Brain v1.0)",
      );
      await expect(page.getByTestId("consulting-wizard-step-pill-1")).toContainText(
        "1. Industry Pack & Step Preset",
      );
      await expect(page.getByTestId("consulting-wizard-load-s01-h17")).toContainText(
        "Load S01 CloudIsle Lakeside H17 Baseline",
      );
    },
  },
  {
    slug: "project-brain",
    route: "/project/demo-h17/brain?guest=1",
    toggleTestId: "project-brain-lang-toggle",
    assertZh: async (page) => {
      await expect(page.getByTestId("project-brain-header-title")).toContainText("云屿旅宿");
      await expect(page.getByTestId("project-brain-view-tab-portfolio")).toContainText("组合总览");
      await expect(page.getByTestId("brain-sidebar-tab-qa")).toContainText("项目大脑问答");
    },
    assertEn: async (page) => {
      await expect(page.getByTestId("project-brain-header-title")).toContainText(
        "Yunyu Lakeside H17 Project Brain",
      );
      await expect(page.getByTestId("project-brain-view-tab-portfolio")).toContainText("Portfolio");
      await expect(page.getByTestId("project-brain-view-tab-consulting-path")).toContainText("Consulting Path");
      await expect(page.getByTestId("brain-sidebar-tab-qa")).toContainText("Brain Q&A");
    },
  },
];

test.describe("R20 Bilingual Full Parity E2E Gate", () => {
  for (const routeCase of BILINGUAL_ROUTE_CASES) {
    test(`zh-CN <-> en toggle, cookie persistence, and zero raw keys on ${routeCase.route}`, async ({
      page,
      context,
      baseURL,
    }) => {
      const effectiveBaseUrl = baseURL ?? "http://127.0.0.1:3297";
      await page.setViewportSize({ width: 1440, height: 900 });
      await resetLocaleToZhCn(page, context, effectiveBaseUrl);

      await page.goto(routeCase.route, { waitUntil: "domcontentloaded" });
      await expect(page.locator("html")).toHaveAttribute("lang", "zh-CN");
      await routeCase.assertZh(page);
      await assertZeroRawI18nKeys(page, `${routeCase.slug} (zh-CN)`);
      await page.screenshot({ path: shotPath(`r20-${routeCase.slug}-zh.png`) });

      const accountMenu = routeCase.toggleTestId === "rail-language-toggle";
      if (accountMenu) await page.getByTestId("rail-profile-menu").click();
      const toggle = page.getByTestId(routeCase.toggleTestId);
      if (accountMenu) await expect(toggle).toContainText("EN");
      await expect(toggle).toBeVisible();
      await toggle.click();
      if (accountMenu) await page.keyboard.press("Escape");

      await expect(page.locator("html")).toHaveAttribute("lang", "en");
      expect(await getLocaleCookie(context)).toBe("en");
      await routeCase.assertEn(page);
      await assertZeroRawI18nKeys(page, `${routeCase.slug} (en)`);
      await page.screenshot({ path: shotPath(`r20-${routeCase.slug}-en.png`) });

      await page.reload({ waitUntil: "domcontentloaded" });
      await expect(page.locator("html")).toHaveAttribute("lang", "en");
      expect(await getLocaleCookie(context)).toBe("en");
      await routeCase.assertEn(page);
      await assertZeroRawI18nKeys(page, `${routeCase.slug} (en after reload)`);

      if (accountMenu) {
        await page.getByTestId("rail-profile-menu").click();
        await expect(toggle).toContainText("中文");
      }
      await toggle.click();
      if (accountMenu) await page.keyboard.press("Escape");
      await expect(page.locator("html")).toHaveAttribute("lang", "zh-CN");
      expect(await getLocaleCookie(context)).toBe("zh-CN");
      await routeCase.assertZh(page);
    });
  }

  test("mobile 375x812 bilingual toggle renders zero horizontal overflow and zero raw keys", async ({
    page,
    context,
    baseURL,
  }) => {
    const effectiveBaseUrl = baseURL ?? "http://127.0.0.1:3297";
    await page.setViewportSize({ width: 375, height: 812 });
    await resetLocaleToZhCn(page, context, effectiveBaseUrl);

    await page.goto("/project/demo-h17/brain?guest=1", { waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("a1-structured-list-view")).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);

    await page.getByTestId("project-brain-lang-toggle").click();
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.getByTestId("a1-structured-list-view")).toContainText(
      "Structured A1 Keyboard & Mobile List View",
    );
    await assertZeroRawI18nKeys(page, "mobile project-brain (en)");
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    await page.screenshot({ path: shotPath("r20-mobile-375x812-brain-en.png") });
  });
});
