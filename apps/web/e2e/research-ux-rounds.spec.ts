import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { test, expect, type Page } from "@playwright/test";
import { research } from "@repo/contracts";
import { ReportFileRequest } from "@repo/contracts/report-files";
import { freshNoModelAccount } from "./no-model-account-fixture";
import { FULLSTACK_E2E } from "./fullstack-smoke-fixture";

interface AuditClient { query(sql: string, params: readonly unknown[]): Promise<{ rows: Record<string, unknown>[] }> }
const { PgDatabase } = createRequire(resolve(process.cwd(), "../api/package.json"))("./src/infrastructure/db/pg-database.ts");
async function asApp<T>(orgId: string, work: (client: AuditClient) => Promise<T>): Promise<T> {
  if (!process.env.WORKSPACEX_ISOLATION_ID || !process.env.WORKSPACEX_DB?.startsWith("wsx_")) throw new Error("owned isolated database required");
  const config = JSON.parse(execFileSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", "import {appConfig} from '../api/src/infrastructure/db/pg-config.ts'; process.stdout.write(JSON.stringify(appConfig()));"], { cwd: process.cwd(), encoding: "utf8" }));
  const db = new PgDatabase(config);
  try { return await db.withTenant(orgId, work); } finally { await db.close(); }
}

async function seedSavedPlan(page: Page, name: string, account: {orgId:string;email:string;password:string}=FULLSTACK_E2E) {
  const {orgId,email,password}=account;
  await page.goto("/login");
  await page.getByTestId("login-email").fill(email);
  await page.getByTestId("login-password").fill(password);
  await page.getByTestId("login-submit").click();
  await expect(page).toHaveURL(/\/home$/, { timeout: 30000 });
  const token = await page.evaluate(() => localStorage.getItem("wsx.sessionToken"));
  const headers = { authorization: `Bearer ${token}` };
  const created = await page.request.post("/__fullstack_api/research/guided-sessions", { headers, data: {
    title: name, tags: [], idempotencyKey: randomUUID(), collaboratorUserIds: [],
    brief: { topic: "采购验证", goal: "核对采购审批", timeRange: "", region: "", focus: "" },
  } });
  expect(created.ok()).toBeTruthy();
  const session = research.GuidedResearchSession.parse(await created.json());
  const path = `/__fullstack_api/research/guided-sessions/${session.sessionId}/runtime`;
  const initial = research.GuidedResearchRuntime.parse(await (await page.request.get(path, { headers })).json());
  const saved = research.GuidedResearchRuntime.parse({ ...initial, version: 1, currentNode: "outline", completed: false,
    availableNodes: ["brief", "directions", "outline"], generatedNodes: ["brief", "directions", "outline"],
    outline: [{ id: "chapter", title: "采购验证", questions: ["如何核验审批？"], enabled: true, order: 0 }] });
  await asApp(orgId, async c => {
    await c.query("UPDATE guided_research_runtime SET state=$3::jsonb WHERE org_id=$1 AND session_id=$2", [orgId, session.sessionId, JSON.stringify(saved)]);
    await c.query("UPDATE guided_research_sessions SET stage='outline',resume_stage='outline',status='active',progress=40,source_count=0,report_id=NULL,brief=$3::jsonb WHERE org_id=$1 AND id=$2", [orgId, session.sessionId, JSON.stringify(saved.brief)]);
  });
  return { orgId, session, path, headers, saved };
}

/** R2: one real save round trip, controlled transport delay, then normal reload. */
test("R2 plan saving feedback belongs to save and survives a real API/PG refresh", async ({ page }, testInfo) => {
  test.setTimeout(180000);
  const output = resolve(process.env.WX_RESEARCH_UX_EVIDENCE ?? testInfo.outputPath("evidence"));
  await mkdir(output, { recursive: true });
  const generationCommands: string[] = [];
  page.on("request", request => {
    if (request.method() !== "POST") return;
    const path = new URL(request.url()).pathname;
    if (/runtime\/commands/.test(path) && request.postDataJSON()?.action !== "save") generationCommands.push(path);
    if (/report-files|\/(?:generate|execute)(?:\/|$)/.test(path)) generationCommands.push(path);
  });
  const { orgId, session, path, headers, saved } = await seedSavedPlan(page, "研究 R2 保存反馈", await freshNoModelAccount(page));
  const activity = () => asApp(orgId, c => c.query("SELECT (SELECT count(*) FROM agent_runs WHERE org_id=$1)::int AS runs,(SELECT count(*) FROM model_request_starts WHERE org_id=$1)::int AS requests", [orgId])).then(result => result.rows[0]);
  const before = await activity();
  expect(before).toEqual({runs:0,requests:0});
  await page.goto(`/research/${session.sessionId}/plan`);
  await page.getByRole("button", { name: "编辑计划 1：采购验证", exact: true }).click();
  await page.getByRole("textbox", { name: "计划 1", exact: true }).fill("审批责任验证");
  await page.getByRole("textbox", { name: "计划 1", exact: true }).press("Enter");
  await page.getByRole("button", { name: "保存计划", exact: true }).click();
  let release!: () => void;
  let started!: () => void;
  const gate = new Promise<void>(done => { release = done; });
  const received = new Promise<void>(done => { started = done; });
  await page.route("**/runtime/commands", async route => {
    if (route.request().method() === "POST" && route.request().postDataJSON()?.action === "save") { started(); await gate; }
    await route.continue();
  });
  await page.getByRole("button", { name: "确认保存", exact: true }).click();
  let feedback: unknown;
  try {
    await received;
    const save = page.getByRole("button", { name: "保存计划", exact: true });
    const generate = page.getByTestId("research-plan-actions").getByRole("button", { name: "确认计划，开始研究", exact: true });
    await expect(save).toBeDisabled();
    feedback = { saveBusy: await save.getAttribute("aria-busy"), generateBusy: await generate.getAttribute("aria-busy"), saveSpinners: await save.locator(".animate-spin").count(), generateSpinners: await generate.locator(".animate-spin").count() };
    await page.screenshot({ path: resolve(output, "r2-saving.png"), fullPage: true });
  } finally { release(); }
  await expect(page.getByRole("button", { name: "保存计划", exact: true })).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("button", { name: "编辑计划 1：审批责任验证", exact: true })).toBeVisible();
  const persisted = research.GuidedResearchRuntime.parse(await (await page.request.get(path, { headers })).json());
  expect(persisted.outline[0]?.title).toBe("审批责任验证");
  expect(persisted.version).toBeGreaterThan(saved.version);
  const after = await activity();
  expect(after).toEqual(before);
  expect(generationCommands).toEqual([]);
  await writeFile(resolve(output, "r2-result.json"), JSON.stringify({ feedback, modelBefore: before, modelAfter: after, persistedVersion: persisted.version, persistedTitle: persisted.outline[0]?.title }, null, 2));
  await page.screenshot({ path: resolve(output, "r2-reloaded.png"), fullPage: true });
  expect(feedback).toEqual({ saveBusy: "true", generateBusy: null, saveSpinners: 1, generateSpinners: 0 });
});


/** R3: one controlled failed delivery, explicit keep-draft and user retry. */
test("R3 a failed save keeps the plan draft available for explicit retry", async ({ page }, testInfo) => {
  test.setTimeout(180000);
  const output = resolve(process.env.WX_RESEARCH_UX_EVIDENCE ?? testInfo.outputPath("evidence"));
  await mkdir(output, { recursive: true });
  const { orgId, session, path, headers } = await seedSavedPlan(page, "研究 R3 保存恢复", await freshNoModelAccount(page));
  const activity = () => asApp(orgId, c => c.query("SELECT (SELECT count(*) FROM agent_runs WHERE org_id=$1)::int AS runs,(SELECT count(*) FROM model_request_starts WHERE org_id=$1)::int AS requests", [orgId])).then(result => result.rows[0]);
  const before = await activity();
  expect(before).toEqual({runs:0,requests:0});
  let attempts = 0;
  const generationCommands: string[] = [];
  await page.route("**/runtime/commands", async route => {
    const input = route.request().postDataJSON();
    if (route.request().method() === "POST" && input?.action === "save") {
      attempts += 1;
      if (attempts === 1 || attempts === 3) {
        await route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: { code: "SERVICE_UNAVAILABLE", message: "Controlled R3 delivery failure" } }) });
        return;
      }
    } else if (route.request().method() === "POST") generationCommands.push(route.request().url());
    await route.continue();
  });
  await page.goto(`/research/${session.sessionId}/plan`);
  await page.getByRole("button", { name: "新增计划", exact: true }).click();
  await page.getByRole("textbox", { name: "计划 2", exact: true }).fill("失败前的新计划标题");
  await page.getByRole("textbox", { name: "计划 2", exact: true }).press("Enter");
  await page.getByRole("button", { name: "保存计划", exact: true }).click();
  await page.getByRole("button", { name: "确认保存", exact: true }).click();
  await expect(page.getByText("计划未保存，请重试。", { exact: true })).toBeVisible();
  await page.getByTestId("research-recovery").locator("summary").first().click();
  const keep = page.getByRole("button", { name: "继续编辑保留的草稿", exact: true });
  await expect(keep).toBeEnabled();
  await page.screenshot({ path: resolve(output, "r3-recovery.png"), fullPage: true });
  await keep.click();
  await expect(page.getByTestId("research-recovery")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "编辑计划 2：失败前的新计划标题", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "编辑计划 2：失败前的新计划标题", exact: true }).click();
  await page.getByRole("textbox", { name: "计划 2", exact: true }).fill("重试时的新计划标题");
  await page.getByRole("textbox", { name: "计划 2", exact: true }).press("Enter");
  const old = research.GuidedResearchRuntime.parse(await (await page.request.get(path, { headers })).json());
  expect(old.outline[0]?.title).toBe("采购验证");
  const save = page.getByRole("button", { name: "保存计划", exact: true });
  await writeFile(resolve(output, "r3-before-retry.json"), JSON.stringify({ saveCount: await save.count(), persistedTitle: old.outline[0]?.title, persistedVersion: old.version, attempts, modelBefore: before, modelNow: await activity() }, null, 2));
  await page.screenshot({ path: resolve(output, "r3-kept-draft.png"), fullPage: true });
  await expect(save).toBeEnabled();
  await save.click();
  await page.getByRole("button", { name: "确认保存", exact: true }).click();
  await expect(save).toHaveCount(0);
  const current = research.GuidedResearchRuntime.parse(await (await page.request.get(path, { headers })).json());
  expect(current.outline[1]?.title).toBe("重试时的新计划标题");
  expect(current.outline[1]?.questions[0]).toContain("重试时的新计划标题");
  expect(current.outline[1]?.questions[0]).not.toContain("失败前的新计划标题");
  expect(current.outline[0]?.questions).toEqual(old.outline[0]?.questions);
  expect(current.version).toBeGreaterThan(old.version);
  await page.reload();
  await expect(page.getByRole("button", { name: "编辑计划 2：重试时的新计划标题", exact: true })).toBeVisible();
  expect(attempts).toBe(2);
  expect(generationCommands).toEqual([]);
  expect(await activity()).toEqual(before);
  await writeFile(resolve(output, "r3-retried.json"), JSON.stringify({ attempts, persistedOutline: current.outline, persistedVersion: current.version, modelAfter: await activity() }, null, 2));
  await page.screenshot({ path: resolve(output, "r3-retried.png"), fullPage: true });
  // A second controlled failure exercises explicit cancellation to acknowledgement.
  await page.getByRole("button", { name: "编辑计划 2：重试时的新计划标题", exact: true }).click();
  await page.getByRole("textbox", { name: "计划 2", exact: true }).fill("取消时丢弃的草稿");
  await page.getByRole("textbox", { name: "计划 2", exact: true }).press("Enter");
  await page.getByRole("button", { name: "保存计划", exact: true }).click();
  await page.getByRole("button", { name: "确认保存", exact: true }).click();
  await expect(page.getByText("计划未保存，请重试。", { exact: true })).toBeVisible();
  await page.getByTestId("research-recovery").locator("summary").first().click();
  await page.getByRole("button", { name: "继续编辑保留的草稿", exact: true }).click();
  await expect(page.getByRole("button", { name: "保存计划", exact: true })).toBeEnabled();
  await page.getByRole("button", { name: "取消", exact: true }).click();
  await expect(page.getByRole("button", { name: "保存计划", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "编辑计划 2：重试时的新计划标题", exact: true })).toBeVisible();
  await expect(page.getByText("计划未保存，请重试。", { exact: true })).toHaveCount(0);
  const cancelled = research.GuidedResearchRuntime.parse(await (await page.request.get(path, { headers })).json());
  expect(cancelled.version).toBe(current.version);
  expect(cancelled.outline).toEqual(current.outline);
  expect(attempts).toBe(3);
  expect(await activity()).toEqual(before);
  await writeFile(resolve(output, "r3-cancelled.json"), JSON.stringify({ attempts, persistedVersion: cancelled.version, persistedOutline: cancelled.outline, modelAfter: await activity() }, null, 2));
  await page.screenshot({ path: resolve(output, "r3-cancelled.png"), fullPage: true });
});

/** R4: saved synthetic long content, three widths and keyboard traversal. */
test("R4 saved long research content and file controls remain readable and keyboard usable", async ({ page }, testInfo) => {
  test.setTimeout(180000);
  const output = resolve(process.env.WX_RESEARCH_UX_R4_EVIDENCE ?? testInfo.outputPath("evidence"));
  await mkdir(output, { recursive: true });
  const { orgId, session, path, headers, saved } = await seedSavedPlan(page, "研究 R4 长内容与键盘", await freshNoModelAccount(page));
  const activity = () => asApp(orgId, c => c.query("SELECT (SELECT count(*) FROM agent_runs WHERE org_id=$1)::int AS runs,(SELECT count(*) FROM model_request_starts WHERE org_id=$1)::int AS requests", [orgId])).then(result => result.rows[0]);
  const before = await activity();
  expect(before).toEqual({runs:0,requests:0});
  const longTitle = "VeryLongResearchTitle".repeat(10).slice(0, 190);
  const outline = Array.from({ length: 3 }, (_, index) => ({ id: `long-${index}`, title: `${index + 1} ${longTitle}`, questions: ["如何核对审批责任？"], enabled: true, order: index }));
  const paragraph = "这是一段用于阅读交互验收的合成文本，说明审批步骤、核对责任与后续确认事项。";
  const complete = research.GuidedResearchRuntime.parse({ ...saved, version: 2, currentNode: "report", completed: true,
    availableNodes: ["brief", "directions", "outline", "research", "report"], generatedNodes: ["brief", "directions", "outline", "research", "report"], outline,
    report: { title: longTitle, summary: "合成长内容阅读验收，不代表真实研究结论。", introduction: "只验证保存后的阅读与导航。",
      sections: outline.map((item, index) => ({ sectionId: item.id, body: Array.from({ length: 24 }, (_, n) => `第${n + 1}段 ${paragraph.repeat(2)}`).join("\n\n") + ` R4-END-${index}`, sourceIds: [] })), conclusion: "需要真实来源验证后才能用于决策。" } });
  await asApp(orgId, async c => {
    await c.query("UPDATE guided_research_runtime SET state=$3::jsonb WHERE org_id=$1 AND session_id=$2", [orgId, session.sessionId, JSON.stringify(complete)]);
    await c.query("UPDATE guided_research_sessions SET stage='report',resume_stage='report',status='completed',progress=100,source_count=0,report_id=$3 WHERE org_id=$1 AND id=$2", [orgId, session.sessionId, `guided-${session.sessionId}-${complete.revision}`]);
  });
  const forbidden: string[] = [];
  page.on("request", request => { if (request.method() === "POST" && /runtime\/commands|report-files|\/(?:generate|execute)(?:\/|$)/.test(new URL(request.url()).pathname)) forbidden.push(new URL(request.url()).pathname); });
  const metrics: unknown[] = [];
  for (const width of [375, 768, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/research");
    await page.getByTestId("research-history-search").fill("研究 R4 长内容与键盘");
    await expect(page.getByTestId(`research-history-${session.sessionId}`)).toBeVisible();
    await page.screenshot({ path: resolve(output, `r4-list-${width}.png`) });
    await page.getByTestId(`research-view-${session.sessionId}`).focus(); await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/report$/);
    await expect(page.getByTestId("research-report")).toContainText("R4-END-2");
    const reportMetric = await page.evaluate(() => ({ width: innerWidth, scrollWidth: document.documentElement.scrollWidth, textLength: document.querySelector('[data-testid="research-report"]')?.textContent?.length }));
    metrics.push({ state: "report", ...reportMetric });
    await writeFile(resolve(output, "r4-metrics.json"), JSON.stringify(metrics, null, 2));
    await page.screenshot({ path: resolve(output, `r4-report-top-${width}.png`) });
    expect(reportMetric.scrollWidth).toBeLessThanOrEqual(width);
    await page.getByRole("button", { name: "分享和导出", exact: true }).press("Enter");
    const exportsPanel = page.getByRole("group", { name: "文件导出", exact: true });
    await expect(exportsPanel).toBeVisible();
    const pdf = page.getByRole("button", { name: "生成 PDF", exact: true });
    const word = page.getByRole("button", { name: "生成 Word", exact: true });
    await expect(pdf).toBeEnabled(); await expect(word).toBeEnabled();
    await pdf.focus(); await page.keyboard.press("Tab"); await expect(word).toBeFocused();
    await page.screenshot({ path: resolve(output, `r4-report-exports-${width}.png`) });
    const overlay = await page.getByRole("button", { name: /AI\s*助手/ }).evaluate(node => { const r = node.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom }; });
    const controls = await exportsPanel.locator("button").evaluateAll(nodes => nodes.map(node => { const r = node.getBoundingClientRect(); return { text: node.textContent, left: r.left, right: r.right, top: r.top, bottom: r.bottom }; }));
    const covered = controls.filter(r => r.right > r.left && r.bottom > r.top && Math.min(r.right, overlay.right) > Math.max(r.left, overlay.left) && Math.min(r.bottom, overlay.bottom) > Math.max(r.top, overlay.top));
    metrics.push({ state: "exports", width, covered });
    await writeFile(resolve(output, "r4-metrics.json"), JSON.stringify(metrics, null, 2));
    expect(covered).toEqual([]);
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "更多操作", exact: true }).press("Enter");
    await page.getByRole("menuitem", { name: "研究计划", exact: true }).press("Enter");
    await expect(page).toHaveURL(/\/plan$/);
    await expect(page.getByTestId("research-flow-progress")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "返回报告", exact: true })).toBeVisible();
    const planMetric = await page.evaluate(() => ({ width: innerWidth, scrollWidth: document.documentElement.scrollWidth, rows: [...document.querySelectorAll('button[aria-label^="编辑计划"]')].map(node => ({ width: node.clientWidth, scroll: node.scrollWidth })) }));
    metrics.push({ state: "plan", ...planMetric });
    await writeFile(resolve(output, "r4-metrics.json"), JSON.stringify(metrics, null, 2));
    await page.screenshot({ path: resolve(output, `r4-plan-${width}.png`) });
    expect(planMetric.scrollWidth).toBeLessThanOrEqual(width);
    expect(planMetric.rows.every(row => row.scroll <= row.width + 1)).toBe(true);
    const edit = page.getByRole("button", { name: /^编辑计划 1/ });
    await edit.focus(); await page.keyboard.press("Enter");
    await expect(page.getByRole("textbox", { name: "计划 1", exact: true })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("button", { name: "保存计划", exact: true })).toHaveCount(0);
  }
  await page.getByRole("button", { name: "返回报告", exact: true }).press("Enter");
  await expect(page).toHaveURL(/\/report$/);
  await page.reload();
  await expect(page.getByTestId("research-report")).toContainText("R4-END-2");
  const final = research.GuidedResearchRuntime.parse(await (await page.request.get(path, { headers })).json());
  expect(final.version).toBe(complete.version);
  expect(final.report).toEqual(complete.report);
  expect(forbidden).toEqual([]); expect(await activity()).toEqual(before);
  await writeFile(resolve(output, "r4-result.json"), JSON.stringify({ modelBefore: before, modelAfter: await activity(), version: final.version, reportCharacters: final.report?.sections.reduce((sum, section) => sum + section.body.length, 0), forbidden }, null, 2));
});

/** Controlled file transport; genuine saved report/binding, no native model dispatch. */
test('R5 report completion removes source diagnostics and submits both strict file requests', async ({ page }, testInfo) => {
  test.setTimeout(180000);
  const output = testInfo.outputPath('evidence');
  await mkdir(output, { recursive: true });
  const { orgId, session, saved } = await seedSavedPlan(page, '研究报告交付 5829');
  const complete = research.GuidedResearchRuntime.parse({ ...saved, version: 2, currentNode: 'report', completed: true,
    availableNodes: ['brief', 'directions', 'outline', 'research', 'report'], generatedNodes: ['brief', 'directions', 'outline', 'research', 'report'],
    sources: [{ id: 'source-5829', taskId: 'task', title: 'Controlled evidence', url: 'https://example.org/evidence', content: 'Controlled evidence', decision: 'accepted', retrievedAt: '2026-10-19', documentError: 'unavailable' }],
    reportTimeline: [{ id: 'validation', stage: 'validation', status: 'completed', attempts: 1 }],
    report: { title: 'Controlled report', summary: 'Controlled saved report for transport verification.', sections: [{ sectionId: 'chapter', body: 'Saved conclusion [[source:source-5829]].', sourceIds: ['source-5829'] }] } });
  await asApp(orgId, async c => {
    await c.query('UPDATE guided_research_runtime SET state=$3::jsonb WHERE org_id=$1 AND session_id=$2', [orgId, session.sessionId, JSON.stringify(complete)]);
    await c.query("UPDATE guided_research_sessions SET stage='report',resume_stage='report',status='completed',progress=100,source_count=1,report_id=$3 WHERE org_id=$1 AND id=$2", [orgId, session.sessionId, `guided-${session.sessionId}-2`]);
  });
  const submissions: unknown[] = [];
  // Return an explicit controlled server verdict: the regression was *before*
  // POST and cannot be tested by mocking generateReportFile in a component.
  await page.route('**/report-files', async route => {
    const body = route.request().postDataJSON();
    ReportFileRequest.parse(body); submissions.push(body);
    await route.fulfill({ status: 200, json: { id: randomUUID(), source: body.source, format: body.format, status: 'failed', errorCode: 'INVALID_FILE', createdAt: new Date().toISOString() } });
  });
  await page.goto(`/research/${session.sessionId}/report`);
  await expect(page.getByText(/查看研究资料/)).toHaveCount(0);
  await expect(page.getByTestId('execution-documents')).toHaveText('读取并整理真实来源已完成');
  await expect(page.getByRole('heading', { name: '参考来源', exact: true })).toBeVisible();
  await page.screenshot({ path: resolve(output, 'report-completed.png'), fullPage: true });
  for (const label of ['PDF', 'Word']) {
    await page.getByRole('button', { name: `生成 ${label}`, exact: true }).click();
    await expect(page.getByText(`${label}：文件生成失败，请重试。`, { exact: true })).toBeVisible();
  }
  expect(submissions).toHaveLength(2);
  await writeFile(resolve(output, 'requests.json'), JSON.stringify(submissions, null, 2));
  await page.screenshot({ path: resolve(output, 'report.png'), fullPage: true });
});
