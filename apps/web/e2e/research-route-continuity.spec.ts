import { test, expect } from "@playwright/test";
import { research } from "@repo/contracts";
import { runtimeFixture } from "../tests/guided-runtime-fixture";

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("wsx.sessionToken", "research-route-test-identity");
    localStorage.setItem("wsx.session", JSON.stringify({ version: 1, userId: "route-test-user", orgs: ["route-test-org"], currentOrgId: "route-test-org", expiresAt: "2099-01-01T00:00:00Z" }));
  });
  await page.route("**/identity/me**", route => route.fulfill({ json: {
    org: { id: "route-test-org", name: "研究测试", kind: "enterprise", team: null, avatarUrl: null },
    orgRole: "lead", projectRole: null, teamId: null, groupId: null, displayName: "研究员", avatarUrl: null,
  } }));
});

test("real research routes retain data and edits while revalidating read-only backend changes", async ({ page }, info) => {
  let state = runtimeFixture("report", "route-continuity");
  let commands = 0, reads = 0;
  let release: (() => void) | undefined;
  let gate: Promise<void> | undefined;
  await page.route("**/research/guided-sessions/route-continuity**", async route => {
    const path = new URL(route.request().url()).pathname;
    if (route.request().method() === "POST") { commands++; await route.fulfill({ status: 500, body: "unexpected command" }); return; }
    let body: unknown = state;
    if (path.endsWith("/progress")) {
      reads++;
      await gate;
      body = research.GuidedResearchRuntimePatch.parse({ type: "patch", sessionId: state.sessionId, version: state.version, revision: state.revision, changes: { report: state.report }, removed: [] });
    } else if (!path.endsWith("/runtime")) body = research.GuidedResearchSession.parse({ sessionId: state.sessionId, title: "切换连续性研究", brief: state.brief,
      stage: "report", resumeStage: "report", status: "active", progress: 100, sourceCount: 1, reportId: null, createdAt: "2026-10-28", updatedAt: "2026-10-28" });
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
  });
  await page.goto("/research/route-continuity/import");
  const navigateStep = async (name: RegExp) => {
    await page.getByTitle("研究步骤", { exact: true }).click();
    await page.getByRole("navigation", { name: "研究步骤" }).getByRole("button", { name }).click();
  };
  const goal = page.getByRole("textbox", { name: "研究需求" });
  await expect(goal).toHaveValue(state.brief.goal, { timeout: 30000 });
  gate = new Promise<void>(resolve => { release = resolve; });
  await navigateStep(/研究计划$/);
  await expect(page.getByTestId("guided-research-plan-panel")).toBeVisible();
  await expect(page).toHaveURL(/\/plan$/);
  await expect.poll(() => reads).toBeGreaterThan(0);
  await expect(page.getByText("正在恢复研究会话…", { exact: true })).toHaveCount(0);
  await page.screenshot({ path: info.outputPath("plan-during-delayed-validation.png"), fullPage: true });
  state = { ...state, version: state.version + 1, revision: state.revision + 1, report: { ...state.report!, summary: "后端更新后的报告摘要" } };
  release?.(); gate = undefined;
  await expect(page.getByTestId("research-flow-progress")).toHaveCount(0);
  await page.getByRole("button", { name: "返回报告", exact: true }).click();
  await expect(page.getByTestId("research-report")).toContainText("后端更新后的报告摘要");
  await navigateStep(/确认研究内容$/);
  await goal.fill("浏览器保留的未提交需求");
  await navigateStep(/研究计划$/);
  await page.getByRole("button", { name: "继续编辑" }).click();
  await expect(goal).toHaveValue("浏览器保留的未提交需求");
  await page.screenshot({ path: info.outputPath("retained-draft.png"), fullPage: true });

  expect(commands).toBe(0);
});

test("report citation opens the same source and returns to the original sentence", async ({ page }, info) => {
  const state = runtimeFixture("report", "citation-roundtrip");
  const base = state.sources[0]!;
  state.completed = true;
  state.sources.unshift({ ...base, id: "uncited", title: "未采用的背景资料", url: "https://example.org/overview" });
  base.presentation = { title: "政策速览", summary: "本期政策" };
  base.verifiedExcerpt = "政策原文的可核验段落";
  state.report!.summary = "政策依据。[[source:source1]]";
  await page.route("**/research/guided-sessions/citation-roundtrip**", route => {
    const path = new URL(route.request().url()).pathname;
    const session = { sessionId: state.sessionId, title: state.brief.topic, brief: state.brief,
      stage: "report", resumeStage: "report", status: "completed", progress: 100, sourceCount: 2, reportId: null, createdAt: "2026-10-28", updatedAt: "2026-10-28" };
    return route.fulfill({ json: path.endsWith("/runtime") ? research.GuidedResearchRuntime.parse(state) : research.GuidedResearchSession.parse(session) });
  });
  await page.goto("/research/citation-roundtrip/report");
  const citation = page.getByTestId("research-inline-citation").first();
  await expect(citation).toHaveText("1", { timeout: 45000 });
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await citation.focus();
    await expect(page.getByRole("tooltip")).toContainText("Official policy");
    await expect(page.getByRole("tooltip")).toBeInViewport({ ratio: 1 });
    await page.keyboard.press("Enter");
    const list = page.getByTestId("guided-research-source-workspace");
    await expect(list.getByRole("listitem")).toHaveCount(1);
    await expect(list.getByLabel("引用 1", { exact: true })).toBeVisible();
    await expect(list.getByTestId("research-source-open-source1")).toHaveAttribute("href", base.url);
    await expect(list).toContainText(base.verifiedExcerpt);
    const back = list.getByRole("button", { name: "返回引用处" });
    await expect(back).toBeFocused();
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath(`source-${width}.png`) });
    await back.click();
    await expect(citation).toBeFocused();
    await page.screenshot({ path: info.outputPath(`report-${width}.png`) });
  }
});

test("home finds interrupted research by title and the new brief can be recovered on reload", async ({ page }, info) => {
  const brief = { topic: "江西赣南脐橙", goal: "核对渠道和价格", region: "", timeRange: "", focus: "" };
  const session = research.GuidedResearchSession.parse({
    sessionId: "interrupted", title: brief.topic, brief, stage: "failed", resumeStage: "researching",
    status: "failed", progress: 100, sourceCount: 18, reportId: null, createdAt: "2026-12-19", updatedAt: "2026-12-19",
  });
  await page.route("**/research/guided-sessions**", route => route.fulfill({ json: { items: [session] } }));
  await page.goto("/research");
  const card = page.getByTestId("research-history-interrupted");
  await expect(card).toContainText("流程中断");
  await page.getByTestId("research-history-search").fill("脐橙  赣南");
  await page.getByRole("button", { name: "需要处理 1 项研究" }).click();
  await expect(card.getByRole("link", { name: brief.topic })).toHaveAttribute("href", /interrupted/);
  await expect(card.getByRole("link", { name: "查看中断原因" })).toBeVisible();
  await expect(card.getByRole("progressbar")).toHaveCount(0);
  await page.screenshot({ path: info.outputPath("home-interrupted.png") });
  await page.getByTestId("research-create").click();
  const goal = page.getByRole("textbox", { name: "研究目标", exact: true });
  await page.getByRole("button", { name: "试用示例" }).click();
  const example = await goal.inputValue();
  expect(example).toContain("2024");
  await page.getByRole("button", { name: "暂存文字到此标签页" }).click();
  await expect(page.getByText("文字已暂存于此标签页")).toBeVisible();
  await page.reload();
  await expect(goal).toHaveValue("");
  await page.getByRole("button", { name: "恢复文字" }).click();
  await expect(goal).toHaveValue(example);
  await expect(page.getByTestId("research-confirm-brief")).toBeEnabled();
  await page.screenshot({ path: info.outputPath("intake-restored.png"), fullPage: true });
});
