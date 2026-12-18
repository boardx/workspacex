import { expect, test, type Page } from "@playwright/test";
import { createSurveyQuestion } from "@repo/contracts/survey-question-types";
import { SurveyRuntimeSchema } from "@repo/contracts/survey-runtime";

// Keep the real studio route and shell. Only identity and API data are fixtures.
const survey = SurveyRuntimeSchema.parse({
  id: "survey-layout", title: "服务回访", version: 1, updatedAt: "2026-12-18T00:00:00.000Z",
  questions: [
    {
      ...createSurveyQuestion("single", "region", 1), title: "您所在的地区是？",
      config: undefined, options: ["华东", "华南", "华中", "华北", "西南", "西北", "东北", "其他地区"],
    },
    ...Array.from({ length: 9 }, (_, i) => ({
      ...createSurveyQuestion(i === 8 ? "open" : "short", `q${i + 2}`, i + 2),
      title: i === 8 ? "对于进一步改善我们的产品和客户服务体验，您还有哪些建议？" : `您对第 ${i + 2} 项服务有什么建议？`,
    })),
  ],
  template: { id: "report", title: "报告", sections: [] },
  responses: [], publication: null, report: null, reportBasisVersion: null, reportGeneratedAt: null,
});

test.use({ locale: "zh-CN" });

async function openDesigner(page: Page, width: number, height: number) {
  await page.setViewportSize({ width, height });
  await page.addInitScript(() => {
    localStorage.setItem("wsx.sessionToken", "browser-test-token");
    localStorage.setItem("wsx.session", JSON.stringify({
      version: 2, revision: "layout", userId: "operator", orgs: ["org-internal"],
      currentOrgId: "org-internal", expiresAt: "2099-01-01T00:00:00.000Z",
    }));
    localStorage.setItem("wsx.sessionCommit", "layout");
  });
  await page.route(url => url.port === "3200" || /^\/(?:api|__fullstack_api)\//.test(url.pathname), async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace(/^\/(?:api|__fullstack_api)\//, "/");
    const headers = {
      "access-control-allow-origin": new URL(page.url()).origin,
      "access-control-allow-credentials": "true",
      "access-control-allow-headers": "authorization,content-type",
      "access-control-allow-methods": "GET,OPTIONS",
    };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (path === "/identity/me") return route.fulfill({ headers, json: {
      org: { id: "org-internal", name: "测试组织", kind: "organization", team: null, avatarUrl: null },
      orgRole: "admin", teamId: null, projectRole: null, groupId: null, displayName: "测试", avatarUrl: null,
    } });
    if (path === `/surveys/${survey.id}` && request.method() === "GET") return route.fulfill({ headers, json: survey });
    return route.fulfill({ headers, json: {} });
  });
  await page.goto(`/studio/survey/${survey.id}/design`, { waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("survey-designer-canvas-scroll")).toBeVisible({ timeout: 30_000 });
  await page.evaluate(() => document.fonts.ready);
}

async function selectLastQuestion(page: Page) {
  await page.getByRole("button", { name: "题目大纲", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: /^选择题目 10：/ }).click();
  const card = page.locator('[data-survey-question-id="q10"]');
  await expect(card).toBeFocused();
  await expect(card).toBeInViewport();
}

async function expectFixedShell(page: Page) {
  await expect(page.getByRole("textbox", { name: "问卷名称" })).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole("button", { name: "发布回收", exact: true })).toBeInViewport({ ratio: 1 });
  for (const surface of [page.locator("html"), page.getByTestId("app-shell"), page.getByTestId("shell-main")]) {
    await expect.poll(() => surface.evaluate(node => ({
      overflow: node.scrollHeight - node.clientHeight,
      scrolled: node.scrollTop,
    }))).toEqual({ overflow: 0, scrolled: 0 });
  }
}

test("大纲定位和试填退出保留题目，滚动画布时设置跟随且外壳不移动", async ({ page }) => {
  await openDesigner(page, 1710, 818);
  const canvas = page.getByTestId("survey-designer-canvas-scroll");
  const type = page.getByTestId("survey-designer-settings").getByRole("combobox", { name: "题型", exact: true });
  await selectLastQuestion(page);
  await expect(type).toHaveValue("open");
  await expectFixedShell(page);
  await page.getByRole("button", { name: "试填问卷", exact: true }).click();
  await page.getByRole("button", { name: "平板预览" }).click();
  await page.getByRole("button", { name: "退出试填" }).click();
  await expect(page.getByRole("button", { name: "平板预览" })).toHaveAttribute("aria-pressed", "true");
  await expect(canvas.locator('[data-survey-question-id="q10"]')).toBeInViewport();
  await expect(type).toHaveValue("open");
  await expectFixedShell(page);
  await canvas.evaluate(node => { node.scrollTop = 0; });
  await expect(canvas.locator('[data-survey-question-id="region"]')).toBeInViewport();
  await expect(type).toHaveValue("single");
  await expectFixedShell(page);
  await canvas.evaluate(node => { node.scrollTop = node.scrollHeight; });
  await expect(type).toHaveValue("open");
  await expectFixedShell(page);
});

test("点相邻题只需一次，跨越桌面断点仍能看到当前题", async ({ page }) => {
  await openDesigner(page, 1366, 768);
  await page.getByRole("button", { name: "题目大纲", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: /^选择题目 3：/ }).click();
  const fourth = page.locator('[data-survey-question-id="q4"]');
  await fourth.getByRole("button", { name: /^编辑第 4 题：/ }).click();
  await expect(fourth.getByRole("textbox", { name: "问题内容" })).toBeFocused();
  await page.keyboard.press("Escape");
  await selectLastQuestion(page);
  await page.setViewportSize({ width: 768, height: 844 });
  await expect(page.locator('[data-survey-question-id="q10"]')).toBeInViewport();
  await page.setViewportSize({ width: 1366, height: 768 });
  await expect(page.locator('[data-survey-question-id="q10"]')).toBeInViewport();
  await expectFixedShell(page);
});

for (const width of [320, 390, 768]) {
  test(`窄屏 ${width}px 可从大纲跳到最后一题且无横向溢出`, async ({ page }) => {
    await openDesigner(page, width, 844);
    await selectLastQuestion(page);
    for (const surface of [page.locator("html"), page.getByTestId("shell-main"), page.getByTestId("survey-designer-canvas-scroll")]) {
      await expect.poll(() => surface.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
    }
  });
}

test("手机题型库关闭后焦点和视口落在刚添加的题目上", async ({ page }) => {
  await openDesigner(page, 390, 844);
  await page.getByRole("button", { name: "在末尾添加题目" }).click();
  const toolbox = page.getByRole("dialog", { name: "添加题目" });
  await toolbox.getByTestId("add-kind-short").click();
  await expect(toolbox).toBeHidden();
  await expect(page.locator("[data-survey-question-id]")).toHaveCount(11);
  const added = page.locator("[data-survey-question-id]").nth(10);
  await expect(added).toBeFocused();
  await expect(added).toBeInViewport();
});
