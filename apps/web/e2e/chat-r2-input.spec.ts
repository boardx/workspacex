import { expect, test } from "@playwright/test";
import { openChatEmptyState, openFreshThread } from "./chat-task-workbench-fixture";
import { awaitAssistantReply, bearerOf, listPersistedMessages, snapshotMessageIds } from "./chat-v2-send";

test.setTimeout(180_000);
const deviceId = "chat-task-workbench-composer-mic-devices";

test("空输入框聚焦不增高，换行后清空恢复单行", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 820 });
  await openChatEmptyState(page);
  const composer = page.getByTestId("chat-task-workbench-composer");
  const input = page.getByTestId("copilotkit-v2-input");
  const height = () => composer.evaluate(el => el.clientHeight);

  await input.blur();
  const singleLine = await height();
  await input.click();
  await expect(input).toBeFocused();
  await expect(input).toHaveAttribute("aria-keyshortcuts", "Enter Shift+Enter");
  await expect.poll(height).toBe(singleLine);
  await input.fill("一行文字");
  await expect.poll(height).toBe(singleLine);
  await input.press("Shift+Enter");
  await expect.poll(height).toBeGreaterThan(singleLine);
  await input.clear();
  await expect.poll(height).toBe(singleLine);

  await page.setViewportSize({ width: 320, height: 640 });
  await expect(input).toHaveAttribute("placeholder", "输入问题…");
  const sameRow = async () => {
    const editor = await input.boundingBox();
    const send = await page.getByTestId("copilotkit-v2-send").boundingBox();
    return editor && send && editor.width > 0 && editor.y < send.y + send.height && editor.y + editor.height > send.y;
  };
  await expect.poll(sameRow).toBe(true);
  await input.fill("试一下窄屏输入");
  await expect.poll(sameRow).toBe(false);
  await input.clear();
  await expect.poll(sameRow).toBe(true);
  await page.setViewportSize({ width: 1280, height: 820 });
  await expect(input).toHaveAttribute("placeholder", "输入问题，或拖入文件…");
});

test("草稿示例、预览撤销和组合键发送", async ({ page }) => {
  test.setTimeout(240_000);
  const thread = await openFreshThread(page);
  const token = await bearerOf(page);
  const before = await snapshotMessageIds(page, thread, token);
  const id = (name: string) => page.getByTestId(name);
  const input = id("copilotkit-v2-input");
  const menu = async (action: string) => {
    await id("chat-composer-tools").click();
    await id("draft-" + action).click();
  };
  await id("chat-task-workbench-template-research").click();
  await expect.poll(() => input.evaluate((el: HTMLTextAreaElement) =>
    el.value.slice(el.selectionStart, el.selectionEnd))).toEqual("当前");
  await page.keyboard.insertText("水果");
  const original = await input.inputValue();
  expect(original).toContain("水果市场");
  await menu("example");
  await id("draft-area").fill("赣州");
  await id("draft-range").fill("最近三个月");
  await id("draft-apply").click();
  const extended = await input.inputValue();
  expect(extended.startsWith(original)).toBe(true);
  expect(extended).toContain("赣州 · 最近三个月");
  await menu("preview");
  await expect(id("draft-text")).toHaveJSProperty("textContent", extended);
  await page.keyboard.press("Escape");
  await menu("clear");
  await expect(input).toHaveValue("");
  await id("draft-undo").click();
  await expect(input).toHaveValue(extended);
  await menu("keys");
  await input.press("End");
  await input.press("Enter");
  await expect(input).toHaveValue(extended + "\n");
  await page.keyboard.insertText("只给出研究提纲。");
  expect(await snapshotMessageIds(page, thread, token)).toEqual(before);
  await input.press("Control+Enter");
  const reply = await awaitAssistantReply(page, thread, token, before);
  expect(reply.text.trim()).not.toBe("");
});

test("R2 输入法确认、换行、工具导航和单次发送", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 820 });
  const thread = await openFreshThread(page);
  const composer = page.getByTestId("chat-task-workbench-composer");
  const input = page.getByTestId("copilotkit-v2-input");
  const tools = page.getByTestId("chat-composer-tools");
  const add = page.getByTestId("chat-attachment-input");
  await input.blur();
  await composer.click({ position: { x: 80, y: 5 } });
  await expect(input).toBeFocused();
  await expect(input).toHaveAttribute("aria-description", /Shift\+Enter/);
  const token = await bearerOf(page);
  const before = await snapshotMessageIds(page, thread, token);
  const draft = "帮我设计一个校园足球活动";
  await input.fill(draft);
  await input.evaluate((node) => {
    const event = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    Object.defineProperty(event, "keyCode", { value: 229 });
    node.dispatchEvent(event);
  });
  await expect(input).toHaveValue(draft);
  await input.dispatchEvent("keydown", { key: "Enter", repeat: true });
  await expect(input).toHaveValue(draft);
  await input.press("End");
  await input.press("Shift+Enter");
  await page.keyboard.insertText("仅列出三个步骤");
  await expect(input).toHaveValue(draft + "\n仅列出三个步骤");
  await tools.click();
  await expect(add).toBeFocused();
  await expect(composer.getByText(/Shift\+Enter/)).toBeVisible();
  await page.keyboard.press("End");
  await expect(page.getByTestId(deviceId)).toBeFocused();
  await page.keyboard.press("Home");
  await expect(add).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(page.getByTestId(deviceId)).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(tools).toBeFocused();
  await page.setViewportSize({ width: 390, height: 780 });
  await tools.click();
  await expect(page.getByTestId("chat-task-workbench-goal-headline")).toBeHidden();
  await expect(page.getByTestId("chat-composer-tools-agent")).toContainText(/助手 · 自动匹配|Assistant · Auto/);
  await expect(page.getByTestId("chat-skill-mount")).toContainText("#");
  await expect(page.getByTestId("chat-decision-trigger")).toBeVisible();
  await expect(add).toBeInViewport();
  expect(await add.evaluate((el) => el.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44);
  await page.keyboard.press("End");
  await expect(page.getByTestId(deviceId)).toBeInViewport();
  await page.keyboard.press("Home");
  await expect(add).toBeInViewport();
  await page.screenshot({ path: testInfo.outputPath("r2-touch-tools.png") });
  await page.keyboard.press("Escape");
  await expect(input).toHaveValue(draft + "\n仅列出三个步骤");
  expect(await snapshotMessageIds(page, thread, token)).toEqual(before);
  await input.press("Enter");
  await expect(input).toHaveValue("");
  const reply = await awaitAssistantReply(page, thread, token, before);
  expect(reply.text.trim()).not.toBe("");
  const rows = await listPersistedMessages(page, thread, token);
  expect(rows.filter((row) => row.authorKind === "human" && row.text.includes(draft))).toHaveLength(1);
});

test("R2 粘贴附件、识别长文件名、本地预览与移除", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 820 });
  const thread = await openFreshThread(page);
  const input = page.getByTestId("copilotkit-v2-input");
  const list = page.getByTestId("chat-attachment-list");
  const draft = "比较两份活动计划";
  const filename = "school-football-plan-".repeat(4) + "final.txt";
  const posts: string[] = [];
  page.on("request", request => {
    if (request.method() === "POST" && new URL(request.url()).pathname.endsWith("/chat/threads/" + thread + "/attachments")) posts.push(request.url());
  });
  await input.fill(draft);
  await expect(page.getByTestId("chat-composer-tools")).toBeEnabled();
  const uploaded = page.waitForResponse((response) => response.request().method() === "POST"
    && new URL(response.url()).pathname.endsWith("/chat/threads/" + thread + "/attachments"), { timeout: 30_000 });
  const allowNativeText = await input.evaluate((node, name) => {
    const transfer = new DataTransfer();
    transfer.items.add(new File(["第一份草稿 <b>安全显示原文</b>"], name, { type: "text/plain" }));
    transfer.items.add(new File(["第二份草稿"], "second.txt", { type: "text/plain" }));
    transfer.setData("text/plain", "文字也要保留");
    return node.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: transfer }));
  }, filename);
  expect(allowNativeText).toBe(true);
  expect((await uploaded).status()).toBe(201);
  await expect(list.locator('li[data-status="uploaded"]')).toHaveCount(2, { timeout: 30_000 });
  await expect(input).toHaveValue(draft);
  await page.setViewportSize({ width: 390, height: 780 });
  const first = list.locator("li").filter({ hasText: "school-football-plan" });
  await expect(first.getByTestId("chat-attachment-extension")).toHaveText(".txt");
  await expect(first.getByTestId("chat-attachment-extension")).toBeInViewport();
  const version = first.getByTestId("chat-attachment-version");
  await expect(version).toContainText("final");
  await expect(version).toBeInViewport();
  await expect(first).toContainText(/仅本次|This message/);
  await expect(first).toContainText(/可供助手读取|Ready for the assistant/);
  await expect(page.getByTestId("chat-attachment-count")).toHaveText("2");
  await expect(page.getByTestId("chat-composer-tools").getByTestId("chat-attachment-count")).toHaveCount(0);
  const boxes = await list.locator('[data-testid^="chat-attachment-remove-"]').evaluateAll(buttons =>
    buttons.map(button => {
      const { x, width, height } = button.getBoundingClientRect();
      return { x, width, height };
    }));
  expect(boxes).toHaveLength(2);
  expect(boxes[0]?.x).toEqual(boxes[1]?.x);
  expect(boxes.every(button => button.width >= 44 && button.height >= 44)).toBe(true);
  expect(await list.evaluate((node) => getComputedStyle(node).overflowY)).toBe("auto");
  expect(await list.evaluate((node) => node.getBoundingClientRect().height <= innerHeight * 0.24 + 1)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath("r2-attachments.png") });
  await first.locator('[data-testid^="chat-attachment-open-"]').click();
  const preview = page.getByTestId("chat-attachment-draft-preview-text");
  await expect(preview).toHaveText("第一份草稿 <b>安全显示原文</b>");
  await expect(preview.locator("b")).toHaveCount(0);
  await page.getByTestId("chat-attachment-draft-preview-dismiss").click();
  await first.locator('[data-testid^="chat-attachment-remove-"]').click();
  await expect(first).toHaveCount(0);
  await expect(input).toBeFocused();
  await page.getByTestId("chat-attachment-undo").click();
  await expect(list.locator("li").first()).toContainText(filename);
  await expect(list.locator("li").last()).toContainText("second.txt");
  expect(posts).toHaveLength(2);
  await first.locator('[data-testid^="chat-attachment-remove-"]').click();
  await expect(first).toHaveCount(0);
  await list.locator('[data-testid^="chat-attachment-remove-"]').click();
  await expect(list).toHaveCount(0);
  await expect(input).toBeFocused();
  await expect(input).toHaveValue(draft);
  // Undo both removals, then verify keyboard access beyond the initial scrollport.
  await page.getByTestId("chat-attachment-undo").click();
  await page.getByTestId("chat-attachment-undo").click();
  await expect(list.locator("li")).toHaveCount(2);
  expect(posts).toHaveLength(2);
  await input.evaluate(node => {
    const transfer = new DataTransfer();
    for (let i = 0; i < 3; i++) transfer.items.add(new File(["草稿"], "extra-" + i + ".txt", { type: "text/plain" }));
    node.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: transfer }));
  });
  await expect(list.locator('li[data-status="uploaded"]')).toHaveCount(5);
  await expect(page.getByTestId("chat-attachment-below")).toBeVisible();
  await list.locator("li").last().locator("button").first().focus();
  await expect(page.getByTestId("chat-attachment-above")).toBeVisible();
  await expect.poll(() => list.evaluate(node => {
    const row = node.lastElementChild!.getBoundingClientRect();
    const box = node.getBoundingClientRect();
    return row.top >= box.top - 1 && row.bottom <= box.bottom + 1;
  })).toBe(true);
});

test("R2 技能检索、空结果恢复和麦克风选项", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 820 });
  await openFreshThread(page);
  const tools = page.getByTestId("chat-composer-tools");
  await tools.click();
  await page.getByTestId("chat-skill-mount").click();
  const picker = page.getByTestId("chat-skill-mount-picker");
  const search = picker.getByRole("searchbox");
  const first = picker.locator('button[data-testid^="chat-skill-mount-option-"]:enabled').first();
  await expect(first).toBeVisible({ timeout: 30_000 });
  await search.press("ArrowDown");
  await expect(first).toBeFocused();
  await expect(picker.getByTestId("chat-skill-key-hint")).toContainText("Esc");
  await page.keyboard.press("ArrowUp");
  await expect(search).toBeFocused();
  await search.fill("NoMatchingSkill".repeat(36));
  const empty = picker.getByTestId("chat-skill-mount-mention-no-match");
  await expect(empty).toHaveAttribute("role", "status");
  await expect(empty).toBeVisible();
  expect(await empty.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await expect(page.getByTestId("chat-skill-mount-cancel")).toBeInViewport();
  await picker.getByTestId("chat-skill-categories").getByRole("button").last().click();
  await expect(first).toBeVisible();
  await expect(search).toHaveValue("NoMatchingSkill".repeat(36));
  await picker.getByRole("button", { name: "清除搜索" }).click();
  await expect(search).toBeFocused();
  await expect(search).toHaveValue("");
  await expect(first).toBeVisible();
  await page.getByTestId("chat-skill-mount-cancel").click();
  await expect(picker).toBeHidden();
  await tools.click();
  const device = page.getByTestId(deviceId);
  await expect(device).toHaveAccessibleName("输入设备");
  await expect(device).toContainText("系统默认麦克风");
  await device.click();
  const menu = page.getByTestId(deviceId + "-listbox");
  const options = menu.locator("button:enabled");
  await expect(menu.getByRole("menuitemradio", { checked: true })).toBeFocused();
  await page.keyboard.press("End");
  await expect(options.last()).toBeFocused();
  await page.keyboard.press("Home");
  await expect(options.first()).toBeFocused();
  await page.screenshot({ path: testInfo.outputPath("r2-devices.png") });
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(tools).toBeFocused();
  const arrow = page.getByTestId("chat-mic-devices-toggle");
  await arrow.click();
  await expect(menu).toBeVisible();
  const devices = menu.getByRole("menuitemradio");
  const heights = await devices.evaluateAll(items => items.map(item => item.getBoundingClientRect().height));
  expect(new Set(heights).size).toBe(1);
  await page.keyboard.press("Escape");
  await expect(arrow).toBeFocused();
  const input = page.getByTestId("copilotkit-v2-input");
  await input.fill("#");
  await expect(picker.getByTestId("chat-skill-example")).toContainText("#");
  await input.fill("确定试点活动方案");
  await page.setViewportSize({ width: 390, height: 780 });
  const heading = page.getByTestId("chat-task-workbench-goal-headline");
  await expect(heading).toBeVisible();
  await tools.click();
  await expect(heading).toBeHidden();
  await expect(input).toBeInViewport();
  await page.getByTestId("chat-decision-trigger").click();
  await page.getByTestId("chat-decision-dialog").locator("textarea").first().fill("先试点哪所学校？");
  await page.getByTestId("chat-decision-use-draft").click();
  await expect(input).toHaveValue(/先试点哪所学校/);
  await page.getByTestId("chat-decision-exit").click();
  await expect(input).toHaveValue("确定试点活动方案");
  await expect(heading).toBeVisible();
});

test("#8823 · cancelling the first recording and testing the level never opens a transcription connection", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 820 });
  await openFreshThread(page);
  const sockets: string[] = [];
  page.on("websocket", socket => {
    if (new URL(socket.url()).pathname.endsWith("/chat/asr-draft")) sockets.push(socket.url());
  });
  // Provide a silent synthetic track. This test never opens physical audio input.
  await page.evaluate(() => {
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
      configurable: true,
      value: async () => {
        const audio = new AudioContext();
        const stream = audio.createMediaStreamDestination().stream;
        const track = stream.getAudioTracks()[0]!;
        const stop = track.stop.bind(track);
        document.body.dataset.micTest = "opened";
        track.stop = () => { stop(); document.body.dataset.micTest = track.readyState; void audio.close(); };
        return stream;
      },
    });
  });
  const mic = page.getByTestId("chat-task-workbench-composer-mic");
  await mic.click();
  await expect(page.getByRole("dialog").filter({ has: page.getByTestId("chat-mic-cancel-start") })).toContainText(/额度|credits/);
  await page.getByTestId("chat-mic-cancel-start").click();
  expect(await page.locator("body").getAttribute("data-mic-test")).toBeNull();
  await page.getByTestId("chat-mic-devices-toggle").click();
  await page.getByTestId("chat-mic-level-test").click();
  await expect(page.locator("body")).toHaveAttribute("data-mic-test", "opened");
  await expect(page.locator("meter")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("body")).toHaveAttribute("data-mic-test", "ended");
  await expect(mic).toHaveAttribute("aria-pressed", "false");
  expect(sockets).toEqual([]);
});
