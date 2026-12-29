import { test, expect, type Page } from "@playwright/test";
import { openFreshThread } from "./chat-task-workbench-fixture";

/**
 * #3347 概览的来源直接上传，输入框的附件随消息发送。分别断言两个落区的实际请求、
 * 可点击的材料和刷新后的结果，避免把上传高亮或本地待发列表当成持久化证据。
 */
test.setTimeout(180_000);

/**
 * 真·拖拽落文件。Playwright 没有"把本地文件拖进页面"的原生 API，标准做法是在页面里
 * 构造 `DataTransfer` + `File` 后派发 dragenter/dragover/drop——这与浏览器真实投递给
 * 落区的事件形状一致（`dataTransfer.files` 里是真 `File`），而不是直接去调组件回调。
 */
async function dropFileOnto(page: Page, testId: string, name: string, content: string): Promise<void> {
  await page.getByTestId(testId).evaluate((target, payload) => {
    const dt = new DataTransfer();
    dt.items.add(new File([payload.content], payload.name, { type: "text/plain" }));
    for (const type of ["dragenter", "dragover", "drop"]) {
      target.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt }));
    }
  }, { name, content });
}

/** 拖入**非文件**（纯文本 / 链接）：`dataTransfer.files` 为空，这是真实浏览器的形状。 */
async function dropTextOnto(page: Page, testId: string): Promise<void> {
  await page.getByTestId(testId).evaluate((target) => {
    const dt = new DataTransfer();
    dt.setData("text/plain", "https://example.com/not-a-file");
    for (const type of ["dragenter", "dragover", "drop"]) {
      target.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt }));
    }
  });
}

const FILE_NAME = "materials-drop-fixture.txt";
const FILE_CONTENT = "issue #3347 右栏拖拽上传取证附件。";

test("issue #3347：右栏拖入来源，输入框拖入附件，发送后两份材料仍属于当前会话", async ({ page }) => {
  const threadId = await openFreshThread(page);
  const inspector = page.getByTestId("chat-task-workbench-inspector");
  const expand = page.getByTestId("chat-task-workbench-inspector-expand");
  const overview = page.getByTestId("chat-session-overview");
  await expand.click();
  await expect(overview.getByTestId("chat-materials-upload-trigger")).toBeEnabled();
  const sourcesGroup = overview.getByTestId("chat-overview-toggle-sources");
  await expect(sourcesGroup).toHaveAttribute("aria-expanded", "false", { timeout: 30_000 });
  await sourcesGroup.click();
  await expect(overview.getByText(/可上传文件或拖入材料|Upload files or drop them here/)).toBeVisible();

  const uploads: string[] = [];
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (request.method() === "POST" && /\/chat\/threads\/[^/]+\/attachments$/.test(path)) uploads.push(path);
  });
  await dropTextOnto(page, "chat-task-workbench-inspector");
  await expect(page.getByTestId("chat-materials-upload-notice")).toContainText("只支持拖入文件");
  expect(uploads).toHaveLength(0);

  const target = `/chat/threads/${threadId}/attachments`;
  async function uploadByDrop(testId: string, name: string): Promise<void> {
    const uploaded = page.waitForResponse(response =>
      response.request().method() === "POST" && new URL(response.url()).pathname === target);
    await dropFileOnto(page, testId, name, FILE_CONTENT);
    expect((await uploaded).status()).toBe(201);
  }

  // 从非文件提示所在的材料面板拖入，概览应自行切回来源并显示服务器已接收的文件。
  await uploadByDrop("chat-task-workbench-inspector", FILE_NAME);
  const direct = overview.getByTestId("chat-overview-direct-materials").getByTitle(FILE_NAME);
  await expect(direct).toBeEnabled();
  await expect(page.getByTestId("chat-attachment-list")).toHaveCount(0);

  const attachmentName = "composer-drop-fixture.txt";
  await uploadByDrop("chat-task-workbench-composer", attachmentName);
  await expect(page.getByTestId("chat-attachment-list")).toContainText(attachmentName);
  expect(uploads).toEqual([target, target]);
  await page.getByTestId("copilotkit-v2-input").fill("请看这份拖进来的材料");
  await page.getByTestId("copilotkit-v2-send").click();
  await expect(page.getByTestId("chat-attachment-list")).toHaveCount(0);
  const sent = overview.getByTitle(attachmentName);
  await expect(sent).toBeEnabled({ timeout: 60_000 });
  await expect(direct).toBeEnabled();

  // trial 做完整的可操作性检查，包含可见、无遮挡、可点击，但不进入预览。
  await direct.click({ trial: true });
  await sent.click({ trial: true });
  await page.reload();
  await expand.click();
  await expect(inspector).toBeVisible();
  await expect(direct).toBeEnabled();
  await expect(sent).toBeEnabled({ timeout: 60_000 });
});
