import { expect, test } from "@playwright/test";
import { openFreshThread, sendAndSettle } from "./chat-task-workbench-fixture";

test("find, rename, pin and safely cancel deletion of a real conversation", async ({ page }, info) => {
  test.setTimeout(220_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const id = await openFreshThread(page);
  const byId = (key: string) => page.getByTestId(key);
  const current = byId(`chat-thread-${id}`);
  const actions = byId("chat-thread-selection-actions").filter({ has: current });
  const search = byId("chat-task-workbench-thread-search");
  const menu = actions.getByTestId("chat-thread-card-menu-trigger");
  const pin = actions.getByTestId("chat-task-workbench-thread-pin");
  const title = "春季校际足球联赛 " + Date.now();
  const edit = byId("chat-thread-title-input");
  await expect(current).toHaveAttribute("aria-current", "page");
  await expect(search).toHaveAttribute("aria-keyshortcuts", "Meta+K Control+K");
  await page.keyboard.press("Control+Shift+k");
  await expect(search).not.toBeFocused();
  await page.keyboard.press("Control+k");
  await expect(search).toBeFocused();
  const requests: string[] = [];
  page.on("request", req => {
    const url = new URL(req.url());
    if (url.pathname === "/chat/threads") requests.push(url.searchParams.get("q") ?? "");
  });
  await search.dispatchEvent("compositionstart");
  await search.fill("chunji");
  // Pause longer than the search debounce, as a user selecting an IME candidate would.
  await page.waitForTimeout(500);
  expect(requests).not.toContain("chunji");
  await search.fill("");
  await search.dispatchEvent("compositionend");
  await current.dblclick();
  await edit.fill(title);
  await page.keyboard.press("Enter");
  await expect(current).toContainText(title);
  await expect(current).toBeFocused();
  await expect(menu).toHaveAccessibleName(new RegExp(title));
  await expect(pin).toHaveAttribute("title", "置顶");
  await search.fill("不会命中" + Date.now());
  await expect(byId("chat-task-workbench-thread-search-empty")).toBeVisible();
  await expect(byId("chat-context-toggle")).toContainText(title);
  await page.getByRole("button", { name: "清除条件" }).click();
  await expect(current).toBeVisible();
  await expect(search).toBeFocused();

  // Inject a rejected write, then repeat through the real API.
  await page.route("**/chat/threads/mutate", route => route.fulfill({ status: 503, json: {} }), { times: 1 });
  await current.hover();
  await pin.click();
  await expect(page.getByText("置顶状态未更新，请重试。")).toBeVisible();
  await expect(pin).toHaveAttribute("aria-pressed", "false");
  await pin.click();
  await expect(pin).toHaveAttribute("aria-pressed", "true");
  await page.reload();
  await expect(pin).toHaveAttribute("title", "取消置顶");
  await current.hover();
  await pin.click();
  await expect(pin).toHaveAttribute("aria-pressed", "false");
  await menu.click();
  await byId("chat-thread-delete").click();
  await expect(byId("chat-thread-delete-confirm")).toContainText(title);
  await page.screenshot({ path: info.outputPath("delete-confirmation.png") });
  await page.keyboard.press("Escape");
  await expect(current).toBeFocused();
  await current.dblclick();
  await edit.fill("草稿");
  await page.keyboard.press("Escape");
  await expect(current).toContainText(title);
  await expect(current).toBeFocused();

  await search.fill(title);
  await expect.poll(() => requests.includes(title)).toBe(true);
  await current.dblclick();
  await edit.fill("已归档的联赛筹备记录");
  await edit.press("Enter");
  await expect(byId("chat-task-workbench-thread-search-empty")).toBeVisible();
  await page.getByRole("button", { name: "清除条件" }).click();
  await expect(current).toContainText("已归档的联赛筹备记录");
});

test("#8820 · find a real message by body, preview results, then return to an unsent draft", async ({ page }, info) => {
  test.setTimeout(240_000);
  const id = await openFreshThread(page);
  const current = page.getByTestId(`chat-thread-${id}`);
  const title = "计算17与课后复盘的完整测试标题 " + Date.now();
  await current.dblclick();
  const edit = page.getByTestId("chat-thread-title-input");
  await edit.fill(title);
  await edit.press("Enter");
  await expect(current).toContainText(title);
  const marker = "WX体验" + Date.now();
  await sendAndSettle(page, marker + "，请计算17加3。");
  await expect(page.locator("[data-kg-message-id]").filter({ hasText: marker }).first()).toBeVisible({ timeout: 60_000 });
  await page.reload();
  await expect(current).toContainText(title);
  const draft = page.getByTestId("copilotkit-v2-input");
  const search = page.getByTestId("chat-task-workbench-thread-search");
  await draft.fill("还要检查单位");
  await draft.press("ArrowLeft");
  await page.keyboard.press("Control+k");
  await search.fill(title);
  const row = page.getByTestId("thread-discovery-row").filter({ has: current });
  await expect(row.getByTestId("thread-preview-toggle")).toBeVisible();
  await current.focus();
  await expect(row.getByTestId("thread-full-title")).toContainText(title);
  await expect(row.locator("time[title]")).toHaveCount(1);
  await row.getByTestId("thread-preview-toggle").click();
  await expect(row.getByTestId("thread-recent-preview")).not.toHaveText(/加载中|Loading/);
  await search.fill(marker);
  const empty = page.getByTestId("chat-task-workbench-thread-search-empty");
  await expect(empty).toContainText(/更短的词|shorter term/);
  await expect(page.getByTestId("thread-match-count")).toContainText(/待续任务不计入|excluded from results/);
  await page.getByTestId("thread-filter-body").click();
  const hit = row.getByTestId("thread-message-hit").filter({ hasText: marker }).first();
  await hit.click();
  await expect(page.locator('[data-kg-source-highlight="true"]')).toContainText(marker);
  await page.screenshot({ path: info.outputPath("thread-message-search.png") });
  await search.press("Escape");
  await expect(search).toHaveValue("");
  await expect(search).toBeFocused();
  await search.press("Escape");
  await expect(draft).toBeFocused();
  await expect(draft).toHaveValue("还要检查单位");
  await expect(draft).toHaveJSProperty("selectionStart", "还要检查单".length);
});

test("#8820 · only inspect a failed run and its files without retrying it", async ({ page }) => {
  test.setTimeout(180_000);
  const id = await openFreshThread(page);
  // Reuse a real authorized thread. Only its historical failure, legacy title and artifact projections are fixtures.
  const legacy = "（用户已请求重试这次失败的任务，请重新执行。）";
  await page.route(url => url.pathname === "/chat/threads", async route => {
    const original = await route.fetch();
    const json = await original.json();
    for (const group of json.groups) {
      for (const card of group.cards) {
        if (card.id === id) Object.assign(card, {
          status: "failed", artifactCount: 1, lastActivityAt: "2020-06-09T12:05:00Z", title: legacy,
        });
      }
    }
    await route.fulfill({ response: original, json });
  });
  const original = "春季联赛的费用表";
  await page.route(url => url.pathname === `/chat/threads/${id}/messages`, route => route.fulfill({
    json: { messages: [{ id: "history-a", authorKind: "human", authorId: "test", text: original,
      agentRunId: "r4-example", createdAt: "2020-06-09T12:05:00Z", agentId: null, clientMessageId: null, replyToMessageId: null }], nextCursor: null },
  }));
  await page.route("**/agent-runs/r4-example", route => route.fulfill({
    json: { threadId: id, runId: "r4-example", status: "failed", error: "CHAT_WRITEBACK_FAILED", steps: [] },
  }));
  await page.route(url => url.pathname === `/chat/threads/${id}/artifacts`, route => route.fulfill({
    json: { items: [{ artifactId: "sample", title: "联赛.pdf", mode: "draft", version: 1,
      pinnedBy: null, pinnedAt: null, hasSource: false, messageId: "history-a" }] },
  }));
  const writes: string[] = [];
  page.on("request", request => {
    if (request.method() === "POST" && /retries|retry|\/messages$/.test(request.url())) writes.push(request.url());
  });
  await page.reload();
  const current = page.getByTestId(`chat-thread-${id}`);
  const row = page.getByTestId("thread-discovery-row").filter({ has: current });
  await expect(current).toContainText(original);
  await expect(current).not.toContainText(legacy);
  const search = page.getByTestId("chat-task-workbench-thread-search");
  await Promise.all([
    page.waitForResponse(response => {
      const url = new URL(response.url());
      return url.pathname === "/chat/threads" && url.searchParams.get("q") === original;
    }),
    search.fill(original),
  ]);
  await expect(current).toContainText(original);
  await page.getByTestId("thread-filter-failed").click();
  await expect(row.locator("time[title]")).toHaveText("06/09");
  await expect(row.getByTestId("thread-failure-reason")).toContainText(/写入对话失败|writing it back/i);
  await current.click();
  await page.getByTestId("thread-filter-files").click();
  await expect(row.getByTestId("thread-file-summary")).toContainText(/1.+PDF/);
  expect(writes).toEqual([]);
});

test("#8820 · find an ordinary sent attachment without counting pending uploads or requiring an artifact", async ({ page }, info) => {
  test.setTimeout(180_000);
  const id = await openFreshThread(page);
  const current = page.getByTestId(`chat-thread-${id}`);
  const row = page.getByTestId("thread-discovery-row").filter({ has: current });
  const path = `/chat/threads/${id}/attachments`;
  const name = "课程安排.txt";
  await page.getByTestId("chat-composer-tools").click();
  await page.getByTestId("chat-attachment-input").click();
  await expect(page.getByTestId("chat-attach-material-portal")).toBeVisible();
  const upload = page.waitForResponse(response =>
    response.request().method() === "POST" && new URL(response.url()).pathname.endsWith(path));
  await page.getByTestId("chat-attachment-file-input").setInputFiles({
    name, mimeType: "text/plain", buffer: Buffer.from("每周二下午集中学习"),
  });
  expect((await upload).status()).toBe(201);
  await page.getByTestId("chat-attach-material-confirm").click();
  await expect(page.getByTestId("chat-attach-material-portal")).toHaveCount(0);
  await expect(page.getByTestId("chat-attachment-list")).toContainText(name);
  const filter = page.getByTestId("thread-filter-files");
  await page.getByTestId("chat-task-workbench-thread-search").click();
  const pending = page.waitForResponse(response =>
    response.request().method() === "GET" && new URL(response.url()).pathname.endsWith(path));
  await filter.click();
  expect((await (await pending).json()).items).toHaveLength(0);
  await expect(current).toHaveCount(0);
  await filter.click();
  await expect(current).toBeVisible();
  await sendAndSettle(page, "请确认课程的日期。");
  await expect(page.getByTestId("chat-attachment-list")).toHaveCount(0);
  await expect(page.locator("[data-kg-message-id]").filter({ hasText: name }).first()).toBeVisible({ timeout: 60_000 });
  await page.reload();
  await expect(current).toBeVisible();
  await page.getByTestId("chat-task-workbench-thread-search").click();
  await filter.click();
  await expect(row.getByTestId("thread-file-summary")).toContainText(/1.+TXT/, { timeout: 30_000 });
  await page.screenshot({ path: info.outputPath("find-uploaded-file.png") });
});

test("标题内改名、验证和本设备归档还原", async ({ page }) => {
  test.setTimeout(220_000);
  const thread = await openFreshThread(page);
  const id = (name: string) => page.getByTestId(name);
  const row = id("chat-thread-" + thread);
  const menu = id("chat-thread-selection-actions").filter({ has: row }).getByTestId("chat-thread-card-menu-trigger");
  const title = "周末校园联赛筹备" + Date.now();
  await id("chat-context-toggle").click();
  await id("chat-header-rename").click();
  const edit = id("chat-thread-title-input");
  await edit.fill("   ");
  await expect(edit).toHaveAttribute("aria-invalid", "true");
  await edit.fill("联".repeat(201));
  await expect(edit).toHaveValue("联".repeat(201));
  await expect(edit).toHaveAttribute("aria-invalid", "true");
  await edit.fill(title);
  await edit.press("Enter");
  await expect(row).toContainText(title);
  await page.keyboard.press("Escape");
  await menu.click();
  await id("chat-thread-file").click();
  await expect(row).toHaveCount(0);
  await page.reload({ waitUntil: "domcontentloaded" });
  await id("chat-filed").click();
  await expect(row).toContainText(title);
  await menu.click();
  await id("chat-thread-file").click();
  await expect(id("chat-filed")).toHaveCount(0);
  await expect(row).toContainText(title);
});
