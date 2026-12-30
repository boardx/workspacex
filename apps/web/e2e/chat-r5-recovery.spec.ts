import { expect, test, type Page, type Route } from "@playwright/test";
import { openFreshEchoAgentThread } from "./support/chat-path-coverage";
import { CHAT_READ_E2E, openFreshThread } from "./chat-task-workbench-fixture";
import { awaitAssistantReply, bearerOf, sendViaWorkbench, snapshotMessageIds } from "./chat-v2-send";

test.setTimeout(220_000);

const phone = { width: 390, height: 700 };
const historyUrl = (thread: string) => (url: URL) =>
  url.pathname.endsWith("/chat/threads/" + encodeURIComponent(thread) + "/messages")
  && url.searchParams.get("limit") === "100" && !url.searchParams.has("cursor");

// Reload clears the in-memory snapshot. Only fail the first hydration GET, never
// the limit=1 privacy probe, CORS preflight, POST or subsequent real retry.
async function failFirstHistoryRead(page: Page, thread: string, status: 403 | 503) {
  const match = historyUrl(thread);
  let injected = false;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const intercept = async (route: Route) => {
    if (injected || route.request().method() !== "GET") return route.continue();
    injected = true;
    await gate;
    await route.fulfill({ status, json: { reasonCode: status === 403 ? "FORBIDDEN" : "SERVICE_UNAVAILABLE" } });
  };
  await page.route(match, intercept);
  try {
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect.poll(() => injected, { timeout: 45_000 }).toBe(true);
    const region = page.getByTestId("copilotkit-v2-messages");
    await expect(region).toHaveAttribute("role", "region");
    await expect(region).toHaveAttribute("aria-busy", "true");
    await expect(page.getByTestId("copilotkit-v2-empty")).toHaveCount(0);
    const failure = page.waitForResponse((response) => match(new URL(response.url()))
      && response.request().method() === "GET" && response.status() === status);
    release();
    await failure;
    await expect(page.getByTestId("copilotkit-v2-history-error")).toBeVisible();
    await expect(page.getByTestId("copilotkit-v2-empty")).toHaveCount(0);
    await expect(page.getByTestId("chat-task-workbench-goal-headline")).toHaveCount(0);
    await expect(page.getByTestId("chat-starter-actions")).toHaveCount(0);
  } finally {
    release();
    await page.unroute(match, intercept);
  }
}

test.describe("R5 移动端", () => {
  test.use({ hasTouch: true, viewport: phone });

  test("手机列表分层退出、触控操作与横向切换后恢复对话", async ({ page }, info) => {
    const thread = await openFreshThread(page);
    const id = (name: string) => page.getByTestId(name);
    const toggle = id("copilotkit-v2-mobile-list-toggle");
    const sidebar = id("copilotkit-v2-thread-sidebar");
    const search = id("chat-task-workbench-thread-search");
    const editor = id("copilotkit-v2-input");
    const current = id("chat-thread-" + thread);
    const menu = id("chat-thread-selection-actions").filter({ has: current }).getByTestId("chat-thread-card-menu-trigger");
    const draft = "先保留这段还没有发送的想法。";
    await editor.fill(draft);
    await expect(id("chat-share-open")).toHaveCount(0); // No messages to share yet.
    for (const control of [toggle, id("chat-context-toggle"), id("chat-task-workbench-mobile-open")]) {
      await expect(control).toBeInViewport({ ratio: 1 });
      expect(await control.evaluate((el) => el.getBoundingClientRect().height)).toBeGreaterThanOrEqual(40);
    }
    await id("chat-context-toggle").tap();
    const titleMenu = page.getByRole("dialog").filter({ has: id("copilotkit-v2-thread-topbar-visibility") });
    await expect(titleMenu).toBeInViewport({ ratio: 1 });
    await titleMenu.getByRole("button", { name: "关闭", exact: true }).tap();
    await expect(titleMenu).toBeHidden();
    await toggle.press("Enter");
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect(search).toBeFocused();
    await expect(editor).toBeHidden();
    await expect(current).toHaveAttribute("aria-current", "page");
    const actions = id("chat-thread-selection-actions").filter({ has: current });
    await expect(actions.getByTestId("chat-task-workbench-thread-pin")).toBeHidden();
    await expect(toggle).toHaveAccessibleName(/返回当前对话 · .+/);
    await expect(toggle).toContainText(await current.getByTestId("chat-task-workbench-thread-title").innerText());
    await expect(id("org-switcher-mobile")).toBeHidden();
    await expect(id("rail-profile-menu-mobile")).toBeHidden();
    await expect(id("mobile-feedback")).toBeHidden();
    await id("mobile-apps").tap();
    const directory = id("mobile-app-directory");
    for (const name of ["org-switcher-mobile", "rail-profile-menu-mobile", "mobile-feedback"]) {
      await expect(directory.getByTestId(name)).toBeInViewport();
    }
    await directory.getByTestId("dialog-close").tap();
    await expect(directory).toBeHidden();
    // A transparent icon passes toBeVisible(). Check its paint before hover or focus.
    await expect(menu).toBeInViewport();
    await expect.poll(() => menu.evaluate((el) => {
      const style = getComputedStyle(el);
      return style.opacity !== "0" && !["transparent", "rgba(0,0,0,0)"].includes(style.color.replaceAll(" ", ""));
    })).toBe(true);
    await page.screenshot({ path: info.outputPath("r5-mobile-list.png") });
    await menu.tap();
    await expect(id("chat-thread-card-menu")).toBeVisible();
    await expect(id("chat-thread-menu-pin")).toBeEnabled();
    await page.keyboard.press("Escape");
    await expect(id("chat-thread-card-menu")).toBeHidden();
    await expect(sidebar).toBeVisible();
    await menu.tap();
    await id("chat-thread-menu-pin").tap();
    await expect(current.getByTestId("chat-thread-pinned-mark")).toBeVisible();
    await menu.tap();
    await id("chat-thread-menu-pin").tap();
    await expect(current.getByTestId("chat-thread-pinned-mark")).toBeHidden();
    for (const [action, prompt] of [["chat-thread-rename", "chat-thread-title-input"], ["chat-thread-delete", "chat-thread-delete-confirm"]] as const) {
      await menu.tap();
      await id(action).click();
      await expect(id(prompt)).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(id(prompt)).toBeHidden();
      await expect(sidebar).toBeVisible();
      await expect(current).toBeFocused();
    }
    await search.fill("R5-search-reset");
    await search.press("Escape");
    await expect(search).toHaveValue("");
    await expect(search).toBeFocused();
    await expect(sidebar).toBeVisible();
    await search.press("Escape");
    await expect(sidebar).toBeHidden();
    await expect(toggle).toBeFocused();
    await expect(editor).toHaveValue(draft);
    await toggle.tap();
    await expect(sidebar).toBeVisible();
    await page.setViewportSize({ width: 1280, height: 800 });
    await expect(toggle).toBeHidden();
    await expect(editor).toBeVisible();
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await page.setViewportSize(phone);
    await expect(toggle).toBeVisible();
    await expect(sidebar).toBeHidden();
    await expect(editor).toBeVisible();
    await expect(editor).toHaveValue(draft);
  });

  test("极窄短屏离线后继续编辑，恢复联网保留草稿", async ({ page, context }, info) => {
    await openFreshThread(page);
    await page.setViewportSize({ width: 320, height: 360 });
    const editor = page.getByTestId("copilotkit-v2-input");
    const notice = page.getByTestId("chat-offline-notice");
    const send = page.getByTestId("copilotkit-v2-send");
    const draft = "学校能否在周末开放场地？";
    const continued = draft + "请再补充教练安排。";
    await editor.fill(draft);
    await expect(send).toBeEnabled();
    await expect(notice).toBeHidden();
    try {
      await context.setOffline(true);
      await expect(notice).toBeVisible();
      await expect(editor).toHaveValue(draft);
      await expect(editor).toBeEditable();
      await expect(notice).toContainText("本标签页刷新后恢复");
      await expect(page.getByTestId("chat-copy-offline-draft")).toBeHidden();
      const textArea = await editor.boundingBox();
      const sendButton = await send.boundingBox();
      expect(textArea!.width).toBeGreaterThan(220);
      expect(textArea!.y + textArea!.height).toBeLessThanOrEqual(sendButton!.y);
      await editor.fill(continued);
      await expect(send).toBeDisabled();
      await editor.press("Enter");
      await expect(editor).toHaveValue(continued);
      for (const control of [notice, editor, send, page.getByTestId("chat-composer-tools")]) {
        await expect(control).toBeInViewport({ ratio: 1 });
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.screenshot({ path: info.outputPath("r5-narrow-offline.png") });
    } finally {
      await context.setOffline(false);
    }
    await expect(notice).toBeHidden();
    await expect(page.getByTestId("chat-online-notice")).toHaveText("已联网，草稿尚未发送。");
    await expect(editor).toHaveValue(continued);
    await expect(send).toBeEnabled();
    await expect(send).toBeInViewport({ ratio: 1 });

    await page.setViewportSize(phone);
    await page.getByTestId("chat-composer-tools").click();
    await page.getByTestId("chat-decision-trigger").click();
    const question = page.getByTestId("chat-decision-dialog").locator("textarea").first();
    await question.fill(draft);
    const direct = page.getByTestId("chat-decision-send-now");
    await expect(direct).toBeEnabled();
    try {
      await context.setOffline(true);
      await expect(direct).toBeDisabled();
      await question.press("Enter");
      await expect(question).toHaveValue(draft);
      await page.getByTestId("chat-decision-use-draft").click();
      await expect(editor).toHaveValue(/学校能否在周末开放场地/);
      await expect(editor).toHaveValue(/请再补充教练安排/);
    } finally {
      await context.setOffline(false);
    }
  });
});

test("断网且存储与剪贴板均不可用时，保留草稿并可手动复制", async ({ page, context }) => {
  await openFreshThread(page);
  await page.setViewportSize({ width: 320, height: 360 });
  const input = page.getByTestId("copilotkit-v2-input");
  const draft = "离线完成这份调研提纲";
  await page.evaluate(() => {
    const previous = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (this === sessionStorage && key.startsWith("workbench-draft:")) {
        throw new DOMException("Storage full", "QuotaExceededError");
      }
      previous.call(this, key, value);
    };
    Object.defineProperty(navigator, "clipboard", { value: undefined });
  });
  try {
    await context.setOffline(true);
    await input.fill(draft);
    const notice = page.getByTestId("chat-offline-notice");
    await expect(notice).toContainText("刷新或关闭页面会丢失草稿");
    await page.getByTestId("chat-copy-offline-draft").click();
    await expect(notice).toContainText("请手动复制");
    await expect(input).toBeFocused();
    expect(await input.evaluate((el: HTMLTextAreaElement) => el.value.slice(el.selectionStart, el.selectionEnd))).toBe(draft);
  } finally {
    await context.setOffline(false);
  }
  await expect(input).toHaveValue(draft);
  await expect(page.getByTestId("copilotkit-v2-send")).toBeEnabled();
});

test("历史读取 503 后原地重试，重新显示已落库消息并保留输入", async ({ page }, info) => {
  const thread = await openFreshThread(page);
  const token = await bearerOf(page);
  const known = await snapshotMessageIds(page, thread, token);
  const marker = "请列出三项校园足球试点的验收指标。";
  await sendViaWorkbench(page, marker);
  const reply = await awaitAssistantReply(page, thread, token, known);
  await expect(page.getByTestId("copilotkit-v2-running-indicator")).toBeHidden();
  await failFirstHistoryRead(page, thread, 503);
  const region = page.getByTestId("copilotkit-v2-messages");
  const editor = page.getByTestId("copilotkit-v2-input");
  const retry = page.getByTestId("chat-history-retry");
  const draft = "帮我按优先级排序。";
  await expect(region).toHaveAttribute("aria-busy", "false");
  await expect(retry).toBeEnabled();
  const history = region.getByTestId("copilotkit-v2-history-error");
  await expect(history.getByRole("heading")).toHaveText("加载历史");
  await expect(history).toContainText("暂时无法加载历史消息，输入已保留");
  const details = history.locator("details");
  expect(await history.innerText()).not.toMatch(/HTTP|mock/);
  await details.locator("summary").click();
  await expect(details).toContainText("503");
  await details.locator("summary").click();
  await editor.fill(draft);
  await page.screenshot({ path: info.outputPath("r5-history-failure.png") });
  const match = historyUrl(thread);
  let resume!: () => void;
  const pending = new Promise<void>(resolve => { resume = resolve; });
  const hold = async (route: Route) => {
    if (route.request().method() === "GET") await pending;
    await route.continue();
  };
  await page.route(match, hold);
  const [response] = await Promise.all([
    page.waitForResponse((res) => res.request().method() === "GET" && match(new URL(res.url()))),
    (async () => {
      try {
        await retry.click();
        await expect(region.getByTestId("chat-history-loading")).toBeVisible();
        await expect(region).toHaveAttribute("aria-busy", "true");
      } finally { resume(); }
    })(),
  ]);
  await page.unroute(match, hold);
  expect(response.status()).toBe(200);
  const result = await response.json() as { messages: { id: string; text: string; authorKind: string }[] };
  expect(result.messages.some((row) => row.id === reply.id && row.authorKind === "agent")).toBe(true);
  expect(result.messages.some((row) => row.authorKind === "human" && row.text.includes(marker))).toBe(true);
  await expect(region).toContainText(marker);
  await expect(region).toHaveAttribute("aria-busy", "false");
  await expect(page.getByTestId("copilotkit-v2-history-error")).toHaveCount(0);
  await expect(retry).toHaveCount(0);
  await expect(editor).toHaveValue(draft);
  await page.screenshot({ path: info.outputPath("r5-history-recovered.png") });
});

test("历史读取 403 时不允许重试或发送，可返回个人对话", async ({ page }) => {
  const thread = await openFreshThread(page);
  await failFirstHistoryRead(page, thread, 403);
  const error = page.getByTestId("copilotkit-v2-history-error");
  await expect(page.getByTestId("chat-history-retry")).toHaveCount(0);
  await expect(page.getByTestId("copilotkit-v2-send")).toHaveCount(0);
  await expect(page.getByTestId("copilotkit-v2-input")).toHaveCount(0);
  await expect(error).toContainText("没有权限");
  await expect(error.getByTestId("chat-restricted-organization")).toHaveText(/当前组织为「.+」/);
  await error.getByRole("button", { name: "切换组织" }).click();
  await expect(page.getByTestId("org-menu-restricted")).toBeVisible();
  await page.keyboard.press("Escape");
  const back = error.getByRole("link");
  await expect(back).toHaveAttribute("href", "/chat");
  await back.click();
  await expect(page).toHaveURL((url) => url.pathname === "/chat");
  await expect(error).toBeHidden();
  await expect(page.getByTestId("copilotkit-v2-input")).toBeEditable();
});

test("可对话但未公开技能配置的助手不误报会话丢失，也不开放全部技能", async ({ page }) => {
  // Keep this unavailable-directory branch testable if the seed agent is later listed.
  await page.route("**/agents/directory/" + CHAT_READ_E2E.agentId + "/profile", route =>
    route.request().method() === "GET"
      ? route.fulfill({ status: 404, json: { reasonCode: "AGENT_NOT_FOUND" } })
      : route.continue());
  await openFreshEchoAgentThread(page);
  const input = page.getByTestId("copilotkit-v2-input");
  const draft = "保留这条消息，稍后再发";
  await input.fill(draft);
  await page.getByTestId("chat-composer-tools").click();
  await page.getByTestId("chat-skill-mount").click();
  const status = page.getByTestId("chat-skill-profile-unavailable");
  await expect(status).toBeVisible();
  await expect(status).toContainText("仍可正常对话，暂时不能选择");
  await expect(page.locator('[data-testid^="chat-skill-mount-option-"]')).toHaveCount(0);
  await expect(page.getByTestId("chat-skill-mount-failure")).toHaveCount(0);
  await expect(page.getByTestId("chat-skill-mount-cancel")).toHaveText("返回输入框");
  await page.getByTestId("chat-skill-mount-cancel").click();
  await expect(input).toBeFocused();
  await expect(input).toHaveValue(draft);
  await expect(page.getByTestId("copilotkit-v2-send")).toBeEnabled();
});
