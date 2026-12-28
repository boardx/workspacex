import { test, expect } from "@playwright/test";
import { ACCEPTANCE_DOC, expectAnchor, gapMessage, login, openChatEmptyState, warmUpCopilotRuntimeRoute } from "./chat-task-workbench-fixture";
import { capturePaperMatrix } from "./support/paper-visual-evidence";
import { mountPaperEmptyScrollFixture } from "./support/paper-empty-scroll-browser-fixture";

/**
 * issue #2068 —— **TW-P0-1 任务型空状态**（判据见 `${ACCEPTANCE_DOC}` TW-P0-1 一节）。
 *
 * 人类 2026-08-26 审计原话（本 spec 唯一要变成「会红的数字」的那段）：
 * > 中央不是「开始新的对话」，而是「今天想完成什么？描述目标，Agent 会先提出计划，
 * > 得到确认后再执行」+ 4 个真实任务模板；输入框上方显示已挂载上下文标签
 * > （项目 / 材料 N / 技能 N / 记忆范围）。
 *
 * ## 当前实现（2026-08-26 代码级勘探，`copilotkit-v2-panel.tsx:1375`）
 * `copilotkit-v2-empty` 是两行静态文字「开始新的对话」+ 一句提示，**没有**目标输入
 * 引导语、**没有**任务模板、**没有**上下文标签。因此本 spec 预期大面积红——
 * 那正是它的价值：把一段审计文字变成一个会红的数字。
 *
 * ⚠ 不许用 `test.skip` 糊过去：skip 掉的差距等于不存在。
 */

test.setTimeout(180_000);

test("PAPER：真实鉴权 Home 与 Chat 同视口明暗取证", async ({ page }) => {
  test.setTimeout(300_000);
  await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
  await warmUpCopilotRuntimeRoute(page);
  const homeResponse = page.waitForResponse(response => response.request().method() === "GET"
    && /\/organizations\/[^/]+\/home-config$/.test(new URL(response.url()).pathname), { timeout: 120_000 });
  await login(page);
  expect((await homeResponse).ok(), "Home must load its actual authorized API configuration").toBe(true);
  await expect(page.getByTestId("home-screen")).toBeVisible();
  await capturePaperMatrix(page, "home", "home-screen");
  await page.goto("/chat");
  await expect(page.getByTestId("copilotkit-v2-input")).toBeEnabled();
  await expect(page.getByTestId("copilotkit-v2-empty")).toBeVisible();
  await expect(page.getByTestId("chat-task-workbench-goal-headline")).toBeVisible();
  const templates = page.locator('[data-testid^="chat-task-workbench-template-"]');
  await expect(templates).toHaveCount(4);
  for (const template of await templates.all()) await expect(template).toBeVisible();
  await capturePaperMatrix(page, "chat-empty", "chat-task-workbench-composer");
});

test("TW-P0-1①：新对话中央是任务隐喻（目标 + 计划 + 确认），不是会话隐喻「开始新的对话」", async ({ page }) => {
  await openChatEmptyState(page);

  const headline = await expectAnchor(
    page,
    "chat-task-workbench-goal-headline",
    "TW-P0-1①",
    "新对话中央缺少「今天想完成什么？」这类任务型目标引导语",
    30_000,
  );

  const text = (await headline.innerText()).trim();
  // 判据逐字：引导语必须同时承载「计划」与「确认」两个概念——这正是把聊天工具
  // 与 agent 工作台区分开的那句话（先提计划、经确认再执行）。
  expect(text, gapMessage("TW-P0-1①", "chat-task-workbench-goal-headline", "引导语未提到「计划」")).toContain("计划");
  expect(text, gapMessage("TW-P0-1①", "chat-task-workbench-goal-headline", "引导语未提到「确认」")).toContain("确认");

  // 反证面：任务隐喻立起来之后，会话隐喻的旧文案不应再占据中央主标题。
  const legacy = page.getByTestId("copilotkit-v2-empty");
  if (await legacy.count()) {
    expect(
      (await legacy.innerText()).trim(),
      "TW-P0-1①：中央主标题仍是会话隐喻「开始新的对话」，任务隐喻没有真正替换它",
    ).not.toContain("开始新的对话");
  }
});

test("TW-P0-1②：4 个真实任务模板齐全，且点击后真的把目标填进输入框", async ({ page }) => {
  await openChatEmptyState(page);

  // 审计点名的四类：调研市场产出带来源报告 / 阅读材料整理决策建议 /
  // 需求拆成计划生成项目产物 / 分析数据发现异常制图。
  const templates: readonly { id: string; what: string }[] = [
    { id: "chat-task-workbench-template-research", what: "「调研市场并产出带来源的报告」模板" },
    { id: "chat-task-workbench-template-reading", what: "「阅读材料整理决策建议」模板" },
    { id: "chat-task-workbench-template-planning", what: "「需求拆成计划并生成项目产物」模板" },
    { id: "chat-task-workbench-template-analysis", what: "「分析数据发现异常并制图」模板" },
  ];

  for (const template of templates) {
    await expectAnchor(page, template.id, "TW-P0-1②", `空状态缺少${template.what}`, 20_000);
  }

  // 反伪造条款：模板必须**可点击且真的发起任务**，不是装饰卡片。
  const input = page.getByTestId("copilotkit-v2-input");
  await expect(input).toHaveValue("");
  const firstTemplateId = "chat-task-workbench-template-research";
  await page.getByTestId(firstTemplateId).click();
  await expect(
    input,
    gapMessage("TW-P0-1②", firstTemplateId, "模板点了没有把目标填进输入框——是装饰卡片，按反伪造条款判 0"),
  ).not.toHaveValue("", { timeout: 10_000 });
});

test("TW-P0-1③：从会话标题打开已挂载上下文（项目 / 材料 N / 技能 N / 记忆范围）", async ({ page }) => {
  await openChatEmptyState(page);

  await page.getByTestId("chat-context-toggle").click();
  const chips = [
    { id: "chat-task-workbench-context-chip-project", what: "「项目」上下文标签" },
    { id: "chat-task-workbench-context-chip-materials", what: "「材料 N」上下文标签" },
    { id: "chat-task-workbench-context-chip-skills", what: "「技能 N」上下文标签" },
    { id: "chat-task-workbench-context-chip-memory", what: "「记忆范围」上下文标签" },
  ];

  for (const chip of chips) {
    await expectAnchor(page, chip.id, "TW-P0-1③", `对话上下文缺少${chip.what}`, 20_000);
  }

  // 反伪造条款：材料/技能的数字必须来自真实后端读取，不得写死。这里断言标签
  // 暴露了数据来源标记（`data-source="live"`），使「写死一个 3」在机械上不可通过。
  for (const id of ["chat-task-workbench-context-chip-materials", "chat-task-workbench-context-chip-skills"]) {
    await expect(
      page.getByTestId(id),
      gapMessage("TW-P0-1③", id, "标签未声明数据来源；写死的数字与真实读取在界面上无法区分，按反伪造条款判 0"),
    ).toHaveAttribute("data-source", "live");
  }
});

test("TW-P0-1④：桌面和手机的标题、输入框、模板作为一组居中，窄屏可直接输入", async ({ page }) => {
  await openChatEmptyState(page);
  const column = page.getByTestId("chat-task-workbench-preattach-dropzone");
  const empty = page.getByTestId("copilotkit-v2-empty");
  const composer = page.getByTestId("chat-task-workbench-composer");
  const shortcuts = page.locator('[data-testid^="chat-task-workbench-template-"]');
  await expect(shortcuts).toHaveCount(4);
  for (const viewport of [{ width: 1440, height: 900 }, { width: 375, height: 812 }]) {
    await page.setViewportSize(viewport);
    await expect(composer).toBeInViewport({ ratio: 1 });
    const frame = (await column.boundingBox())!;
    const start = (await empty.boundingBox())!;
    const input = (await composer.boundingBox())!;
    const first = (await shortcuts.first().boundingBox())!;
    const last = (await shortcuts.last().boundingBox())!;
    expect(start.y).toBeGreaterThanOrEqual(frame.y);
    expect(start.y + start.height).toBeLessThanOrEqual(input.y);
    expect(input.y + input.height).toBeLessThanOrEqual(first.y);
    expect(last.y + last.height).toBeLessThanOrEqual(frame.y + frame.height);
    const center = (start.y + last.y + last.height) / 2;
    expect(Math.abs(center - frame.y - frame.height / 2)).toBeLessThan(frame.height * 0.12);
    expect(Math.abs(input.x + input.width / 2 - frame.x - frame.width / 2)).toBeLessThan(2);
    expect(await column.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  }
});

// Local React/browser proof of the captured 375px failure height chain.
// These execute actual production code without API; authenticated matrix above remains required.
test("PAPER-layout: empty opening stays at top through content ResizeObserver", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await mountPaperEmptyScrollFixture(page);
  const pane = page.getByTestId("copilotkit-v2-messages");
  await expect.poll(() => pane.evaluate(el => el.scrollTop)).toBe(0);
  const frame = (await pane.boundingBox())!;
  for (const target of await page.locator('[data-testid="chat-task-workbench-goal-headline"],[data-testid^="chat-task-workbench-template-"]').all()) {
    const box = (await target.boundingBox())!;
    expect(box.y).toBeGreaterThanOrEqual(frame.y);
    expect(box.y + box.height).toBeLessThanOrEqual(frame.y + frame.height);
  }
  await page.screenshot({ path: test.info().outputPath("local-component-opening.png") });
  const before = await pane.evaluate(el => el.scrollHeight);
  await page.locator("#empty-grow").click();
  await expect.poll(() => pane.evaluate(el => el.scrollHeight)).toBeGreaterThan(before);
  await expect.poll(() => pane.evaluate(el => el.scrollTop)).toBe(0);
});

test("PAPER-layout: first message, restore, clear and new thread retain scrolling semantics", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await mountPaperEmptyScrollFixture(page);
  const pane = page.getByTestId("copilotkit-v2-messages");
  const gap = () => pane.evaluate(el => el.scrollHeight - el.clientHeight - el.scrollTop);
  await page.locator("#first").click();
  await expect.poll(gap).toBeLessThanOrEqual(2);
  await page.locator("#delta").click();
  await expect.poll(gap).toBeLessThanOrEqual(2);
  await page.locator("#resize").click();
  await expect.poll(gap).toBeLessThanOrEqual(2);
  await page.locator("#clear").click();
  await expect.poll(() => pane.evaluate(el => el.scrollTop)).toBe(0);
  await page.locator("#restore").click();
  await expect.poll(gap).toBeLessThanOrEqual(2);
  await page.locator("#new").click();
  await expect.poll(() => pane.evaluate(el => el.scrollTop)).toBe(0);
  await expect(page.getByTestId("chat-task-workbench-goal-headline")).toBeVisible();
  expect(Number(await page.locator("#renders").innerText())).toBeLessThan(40);
});

test("PAPER-layout: nonempty upward reading resists stream and resize until jump", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await mountPaperEmptyScrollFixture(page);
  const pane = page.getByTestId("copilotkit-v2-messages");
  await page.locator("#restore").click();
  await expect.poll(() => pane.evaluate(el => el.scrollTop)).toBeGreaterThan(500);
  await pane.hover();
  await page.mouse.wheel(0, -10000);
  await expect.poll(() => pane.evaluate(el => el.scrollTop)).toBeLessThan(2);
  await expect(page.locator("#following")).toHaveText("false");
  const y = (await page.locator("#reading-anchor").boundingBox())!.y;
  await page.locator("#delta").click();
  await page.locator("#resize").click();
  await expect.poll(async () => Math.abs((await page.locator("#reading-anchor").boundingBox())!.y - y)).toBeLessThan(2);
  await expect(page.locator("#following")).toHaveText("false");
  await page.locator("#jump").click();
  await expect.poll(() => pane.evaluate(el => el.scrollHeight - el.clientHeight - el.scrollTop)).toBeLessThanOrEqual(2);
  await page.locator("#delta").click();
  await expect.poll(() => pane.evaluate(el => el.scrollHeight - el.clientHeight - el.scrollTop)).toBeLessThanOrEqual(2);
  expect(Number(await page.locator("#renders").innerText())).toBeLessThan(40);
});
