import { research } from "@repo/contracts";
import { runtimeFixture } from "../tests/guided-runtime-fixture";
import { test, expect } from "@playwright/test";

test("research upload has one visible tab stop and the report has one main landmark", async ({ page }) => {
  await page.goto("/research/new");
  const upload = page.getByRole("button", { name: "上传文件", exact: true });
  await upload.focus();
  await page.keyboard.press("Tab");
  await expect(page.locator("summary")).toBeFocused();
  const picker = page.waitForEvent("filechooser");
  await upload.click();
  await (await picker).setFiles({ name: "goal.txt", mimeType: "text/plain", buffer: Buffer.from("测试研究材料") });
  await expect(page.getByTestId("research-brief-goal")).toHaveValue("测试研究材料");
  await page.goto("/research?preview=prototype-fidelity&stage=report");
  await expect(page.getByTestId("guided-research-report-body")).toBeVisible();
  await expect(page.getByRole("main")).toHaveCount(1);
});

for (const width of [1280, 768, 375]) {
  test(`R3 research entry, errors and assistant at ${width}`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/research/new");
    const goal = page.getByRole("textbox", { name: "研究目标", exact: true });
    await expect(goal).toBeVisible();
    const next = page.getByTestId("research-confirm-brief");
    await expect(next).toBeDisabled();
    await page.screenshot({ path: info.outputPath(`empty-entry-${width}.png`), fullPage: true });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await goal.fill("研究长内容与可访问性。".repeat(60));
    await expect(next).toBeEnabled();
    await page.getByRole("button", { name: "AI 助手", exact: true }).click();
    const close = page.getByRole("button", { name: "关闭研究助手" });
    await expect(close).toBeFocused();
    await page.screenshot({ path: info.outputPath(`assistant-${width}.png`), fullPage: true });
    await close.press("Escape");
    await expect(page.getByRole("button", { name: "AI 助手", exact: true })).toBeFocused();
    await page.locator('input[type="file"]').setInputFiles({ name: "unsupported.pdf", mimeType: "application/pdf", buffer: Buffer.from("invalid fixture") });
    await expect(page.getByTestId("research-step-main").getByRole("alert")).toContainText("请选择 TXT");
    await expect(goal).toHaveValue("研究长内容与可访问性。".repeat(60));
    await page.screenshot({ path: info.outputPath(`input-error-${width}.png`), fullPage: true });
    await page.locator('input[type="file"]').setInputFiles({ name: "requirements.txt", mimeType: "text/plain", buffer: Buffer.from("补充研究边界") });
    await expect(goal).toHaveValue(/补充研究边界/);
    await expect(page.getByTestId("research-step-main").getByRole("alert")).toHaveCount(0);
    // No credentials/backend/model: exercise visible create failure, not successful persistence.
    await next.click();
    await expect(page.getByTestId("err-research-create")).toBeVisible();
    await expect(goal).toHaveValue(/补充研究边界/);
    await expect(next).toBeEnabled();
    await page.screenshot({ path: info.outputPath(`create-recovery-${width}.png`), fullPage: true });
  });
  test(`R3 report directory and reference sample at ${width}`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/research?preview=prototype-fidelity&stage=report");
    await expect(page.getByTestId("guided-research-report-body")).toBeVisible();
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const toggle = page.getByRole("button", { name: "报告目录", exact: true });
    if (width < 1280) {
      await expect(toggle).toBeVisible();
      await expect(toggle).toHaveAttribute("aria-expanded", "false");
      await toggle.click();
      await expect(toggle).toHaveAttribute("aria-expanded", "true");
      await toggle.click();
    } else await expect(toggle).toBeHidden();
    await page.screenshot({ path: info.outputPath(`report-${width}.png`), fullPage: true });
  });
}

test("R3 fixture intake and plan editing reach sources; report reading is a separate fixed sample", async ({ page }, info) => {
  await page.goto("/research?preview=prototype-fidelity&stage=import");
  await page.getByRole("textbox", { name: "研究目标", exact: true }).fill("核对研究界面交互的一致性");
  await page.getByTestId("research-confirm-brief").click();
  await expect(page).toHaveURL(/stage=topic/);
  await page.getByRole("link", { name: "下一步：研究计划" }).click();
  await expect(page).toHaveURL(/stage=plan/);
  await page.waitForLoadState("networkidle");
  const editor = page.getByTestId("guided-research-markdown-editor");
  await editor.fill((await editor.inputValue()).replace("执行摘要", "界面验收摘要"));
  await page.getByRole("button", { name: "保存 Markdown", exact: true }).click();
  await expect(page.getByTestId("guided-research-markdown-editor")).toHaveCount(0);
  await page.getByTestId("research-plan-actions").getByRole("button", { name: "确认计划，开始研究" }).click();
  await expect(page).toHaveURL(/stage=research/);
  // The three-step header already considers research part of report; it is not a model completion control.
  // This fixed preview does not execute a research engine, so inspect the report as a separate sample.
  await page.goto("/research?preview=prototype-fidelity&stage=report");
  await expect(page.getByTestId("guided-research-report-body")).toBeVisible();
  await page.screenshot({ path: info.outputPath("fixture-navigation.png"), fullPage: true });
});

for (const width of [1280, 375]) test(`report pipeline progress and saved prose survive reload at ${width}`, async ({ page }, info) => {
  await page.setViewportSize({ width, height: 900 });
  const base = runtimeFixture("report", "pipeline-browser");
  const state = research.GuidedResearchRuntime.parse({ ...base, report: null, busy: true, leaseUntil: "2099-01-01T00:00:00Z",
    outline: [...base.outline, { ...base.outline[0], id: "o2", title: "实施风险章节", order: 1 }],
    sources: [{ ...base.sources[0], document: { text: "Controlled source document", contentKind: "text", contentHash: "a".repeat(64), url: base.sources[0]!.url, retrievedAt: base.sources[0]!.retrievedAt, truncated: false } },
      { ...base.sources[0], id: "pending-source" }],
    reportCheckpoint: { basis: "b".repeat(64), chapters: base.report!.sections },
    activity: [{ id: "start", sequence: 1, stage: "reading", status: "started", summary: "开始读取", taskId: null, executionVersion: base.version, occurredAt: new Date(Date.now() - 125000).toISOString() }],
    reportTimeline: [
      { id: "evidence", stage: "evidence", status: "running", attempts: 1, completed: 1, total: 2 },
      { id: "chapter:o1", stage: "chapter", sectionId: "o1", status: "completed", attempts: 1 },
      { id: "review:o1", stage: "review", sectionId: "o1", status: "completed", attempts: 1 },
      { id: "chapter:o2", stage: "chapter", sectionId: "o2", status: "running", attempts: 1 },
    ],
  });
  await page.route("**/research/guided-sessions/pipeline-browser**", async route => {
    const path = new URL(route.request().url()).pathname;
    let body: unknown = state;
    if (path.endsWith("/progress")) body = research.GuidedResearchRuntimeProgress.parse({
      ...Object.fromEntries(research.GuidedResearchRuntimeProgress.keyof().options.map(key => [key, (state as any)[key]])), stream: null,
    });
    else if (!path.endsWith("/runtime")) body = research.GuidedResearchSession.parse({ sessionId: state.sessionId, title: "报告流水验证", brief: state.brief,
      stage: "report", resumeStage: "report", status: "active", progress: 60, sourceCount: 2, reportId: null, createdAt: "2026-10-20", updatedAt: "2026-10-20" });
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
  });
  await page.goto("/research/pipeline-browser/report");
  for (let iteration = 0; iteration < 2; iteration++) {
    await expect(page.getByTestId("execution-documents")).toContainText("已读取 1/2 个来源");
    await expect(page.getByTestId("execution-chapters")).toContainText("实施风险章节");
    await expect(page.getByTestId("research-execution-elapsed")).toContainText("已用时 2 分");
    await expect(page.getByTestId("research-report-preview-text")).toContainText("有来源支持的结论");
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    if (!iteration) await page.reload();
  }
  await page.screenshot({ path: info.outputPath(`pipeline-progress-${width}.png`), fullPage: true });
});

test("research creation failure and cancelled navigation keep the keyboard in the workflow", async ({ page }) => {
  await page.goto("/research/new");
  const goal = page.getByTestId("research-brief-goal");
  const next = page.getByTestId("research-confirm-brief");
  const back = page.getByTestId("research-flow-back");
  await goal.fill("评估采购流程");
  await back.click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(back).toBeFocused();
  await next.click();
  const failure = page.getByTestId("err-research-create");
  await expect(failure).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(next).toBeFocused();
  await goal.fill("评估采购审批流程");
  await expect(failure).toHaveCount(0);
  await expect(next).toBeEnabled();
});
