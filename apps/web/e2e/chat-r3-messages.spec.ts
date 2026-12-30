import { expect, test } from "@playwright/test";
import { openFreshEchoAgentThread, sendInV2AndAwaitStoredReply } from "./support/chat-path-coverage";

// Uses the chat-read seed, real login, thread, runtime, persisted assistant response and rating API.
test.setTimeout(240_000);

test("R3 复制两端原文，键盘跨消息移动，收起待改进草稿后再提交", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.emulateMedia({ reducedMotion: "reduce" });
  const thread = await openFreshEchoAgentThread(page);
  const marker = "R3-feedback-8795";
  const text = marker + "\n把本周的访谈结论整理成三条建议。";
  await sendInV2AndAwaitStoredReply(page, thread, text, marker);
  const messages = page.getByTestId("copilotkit-v2-messages");
  const mine = messages.getByTestId("copilot-user-message").filter({ hasText: marker });
  const reply = messages.getByTestId("copilot-assistant-message").filter({ hasText: marker });
  const userBar = mine.getByTestId("copilot-user-toolbar");
  const replyBar = reply.getByTestId("copilot-assistant-toolbar");
  await expect(replyBar).toBeAttached({ timeout: 30_000 });
  const trace = page.getByTestId("run-trace-toggle").last();
  await expect(trace).toHaveAttribute("aria-expanded", "false", { timeout: 30_000 });
  await trace.click();
  const counts = page.getByTestId("run-trace-counts").last();
  await expect(counts).toBeVisible();
  await expect(counts).toContainText(/实际调用|Skill calls/);
  await expect(trace).not.toContainText(/工具 0 次|Tools 0/);
  await trace.click();
  await expect(counts).toBeHidden();
  await expect(mine.getByTestId("chat-user-message-text")).toHaveText(text);
  await expect(userBar).toHaveAccessibleName(/我的消息操作|My message actions/);
  await expect(replyBar).toHaveAccessibleName(/回复操作|Response actions/);
  await expect(replyBar).toHaveAttribute("aria-keyshortcuts", "Alt+ArrowUp Alt+ArrowDown");
  await expect(replyBar).toHaveCSS("transition-duration", "0s");
  await mine.hover();
  const copyUser = mine.getByTestId("copilot-user-copy-button");
  const copyReply = reply.getByTestId("chat-message-copy");
  await expect(copyUser).toHaveAccessibleName(/复制消息|Copy message/);
  await copyUser.click();
  await expect(userBar.getByRole("status").filter({ hasText: /已复制|Copied/ })).toBeVisible();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(text);
  await copyUser.press("Alt+ArrowDown");
  await expect(copyReply).toBeFocused();
  await expect(replyBar).toHaveCSS("opacity", "1");
  await page.keyboard.press("Enter");
  await expect(replyBar.getByRole("status").filter({ hasText: /已复制|Copied/ })).toBeVisible();
  await expect(userBar.getByRole("status").filter({ hasText: /已复制|Copied/ })).toHaveCount(0);
  const replyText = await page.evaluate(() => navigator.clipboard.readText());
  expect(replyText).toContain(marker);
  expect(replyText).not.toBe(text);
  await page.keyboard.press("Alt+ArrowUp");
  await expect(copyUser).toBeFocused();
  await copyUser.press("Alt+ArrowDown");
  await expect(copyReply).toBeFocused();

  const down = reply.getByTestId("chat-message-rating-down");
  const reason = reply.getByTestId("chat-message-rating-reason-input");
  const submit = reply.getByTestId("chat-message-rating-reason-submit");
  await expect(down).toHaveAttribute("aria-expanded", "false");
  await down.click();
  await expect(reason).toBeFocused();
  await expect(down).toHaveAttribute("aria-expanded", "true");
  expect(await submit.evaluate((button) => button.clientWidth >= button.scrollWidth)).toBe(true);
  await expect(reason).toHaveAccessibleDescription(/回复编号|reply ID/);
  await expect(submit).toHaveAccessibleName(/提交评价|Submit rating/);
  const collapse = reply.getByTestId("chat-message-rating-collapse");
  await reason.fill("请补上每个结论的原始访谈依据");
  await reason.press("Shift+Enter");
  await expect(reason).toHaveValue("请补上每个结论的原始访谈依据\n");
  await reason.press("Tab");
  await expect(collapse).toBeFocused();
  await collapse.click();
  await expect(down).toBeFocused();
  await down.click();
  await expect(reason).toHaveValue("请补上每个结论的原始访谈依据\n");
  await reason.fill("请补上每个结论的原始访谈依据");
  await reason.press("Escape");
  await expect(reason).not.toBeAttached();
  await expect(down).toBeFocused();
  await down.press("Enter");
  await expect(reason).toBeFocused();
  await expect(reason).toHaveValue("请补上每个结论的原始访谈依据");
  await test.info().attach("R3-rating-draft", { body: await page.screenshot({ path: test.info().outputPath("r3-rating-draft.png") }), contentType: "image/png" });

  const accepted = page.waitForResponse((res) => /\/messages\/[^/]+\/rating$/.test(res.url()) &&
    res.request().method() === "POST");
  await reason.press("Enter");
  const response = await accepted;
  expect(response.ok()).toBe(true);
  expect(response.request().postDataJSON()).toMatchObject({
    verdict: "down", reason: "请补上每个结论的原始访谈依据",
    messageId: await reply.getByTestId("chat-message-rating-done").getAttribute("data-message-id"),
  });
  await expect(reply.getByTestId("chat-message-rating-done")).toHaveAttribute("role", "status");
});

test.describe("R3 触屏阅读", () => {
  test.use({ hasTouch: true });
  test("窄屏查看长编号，点按复制，检查操作区与评分输入框", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const thread = await openFreshEchoAgentThread(page);
    const marker = "R3-touch-8795";
    const text = marker + " 这份采访的编号是 " + "UX2026".repeat(18);
    await sendInV2AndAwaitStoredReply(page, thread, text, marker);
    await page.setViewportSize({ width: 360, height: 780 });
    const mine = page.getByTestId("copilot-user-message").filter({ hasText: marker });
    const reply = page.getByTestId("copilot-assistant-message").filter({ hasText: marker });
    const bar = reply.getByTestId("copilot-assistant-toolbar");
    await expect(bar).toHaveCSS("opacity", "1", { timeout: 30_000 });
    await expect(mine.getByTestId("copilot-user-toolbar")).toHaveCSS("opacity", "1");
    await expect(reply.locator(".chat-markdown p").first()).toHaveCSS("overflow-wrap", "anywhere");
    const copy = mine.getByTestId("copilot-user-copy-button");
    const read = reply.getByTestId("assistant-read-aloud-btn");
    for (const action of [copy, read, reply.getByTestId("chat-message-copy")]) {
      expect(await action.evaluate((el) => Math.min(el.clientHeight, el.clientWidth))).toBeGreaterThanOrEqual(36);
    }
    await expect(read).toHaveAttribute("aria-pressed", "false");
    await copy.tap();
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(text);
    await reply.getByTestId("chat-message-rating-down").tap();
    await expect(reply.getByTestId("chat-message-rating-reason-input")).toHaveCSS("font-size", "16px");
    for (const box of [mine, reply, bar]) {
      expect(await box.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    }
    await test.info().attach("R3-360-touch", { body: await page.screenshot({ path: test.info().outputPath("r3-360-touch.png") }), contentType: "image/png" });
  });
});

test("R03 短答首字、键盘更多操作和保存草稿", async ({ page }) => {
  const thread = await openFreshEchoAgentThread(page);
  const marker = "42";
  const prompt = "只回答计算结果：6 × 7";
  await sendInV2AndAwaitStoredReply(page, thread, prompt, marker);
  const reply = page.getByTestId("copilot-assistant-message").filter({ hasText: marker });
  await expect(reply.locator(".chat-markdown")).toHaveText(marker);
  const more = reply.getByTestId("chat-reply-more");
  await expect(more).toHaveAttribute("aria-expanded", "false", { timeout: 30_000 });
  await expect(reply.getByTestId("chat-message-copy")).toBeVisible();
  await expect(reply.getByTestId("chat-message-rating-up")).toBeVisible();
  const read = reply.getByTestId("assistant-read-aloud-btn");
  await expect(read).toBeHidden();
  await more.press("Enter");
  await expect(read).toBeVisible();
  await read.press("Escape");
  await expect(more).toBeFocused();
  await more.press("Space");
  const save = reply.locator('[data-testid^="chat-land-artifact-open-"]');
  await expect(save).toBeVisible();
  await save.click();
  const title = page.locator('[data-testid^="chat-land-artifact-title-"]');
  await title.fill("R03 短答草稿");
  const accepted = page.waitForResponse(r => r.request().method() === "POST" && /\/artifacts$/.test(r.url()));
  await page.locator('[data-testid^="chat-land-artifact-submit-"]').click();
  expect((await accepted).ok()).toBe(true);
  await page.locator('[data-testid^="chat-land-artifact-expand-"]').click();
  await expect(page.locator('[data-testid^="chat-land-artifact-content-"]')).toContainText(marker);
  const samples = await page.evaluate(() => performance.getEntriesByType("measure")
    .filter(x => x.name.startsWith("chat.turn.")).map(x => ({ name: x.name, ms: x.duration })));
  expect(samples.map(x => x.name)).toEqual(expect.arrayContaining(["chat.turn.submit", "chat.turn.first-text", "chat.turn.complete"]));
  await test.info().attach("chat-turn-timings", { body: JSON.stringify(samples), contentType: "application/json" });
});
