import { test, expect, type Page } from "@playwright/test";
import { SESSION_TOKEN_STORAGE_KEY } from "../lib/api-client";
import { PDFDocument } from "pdf-lib";
import { openFreshThread } from "./chat-task-workbench-fixture";

/**
 * issue #2046（CK-P1 + CK-P2，人类 2026-08-25 点名）—— `/chat`（#2044 路由原生化后）右栏
 * 「材料 + 产物」与 composer `@` 文件引用的真实浏览器取证。
 *
 * ## 取证链路
 *
 * - 材料：上传一个真实附件（真实 multipart → `chat_message_attachments`）、随消息
 *   发出（`forwardedProps.attachmentIds` → `acceptHumanMessage` 原子挂接）后，右栏
 *   「材料」列表必须出现该文件——数据来自 `listThreadAttachments`（只列已随消息
 *   发出的附件），刷新由面板 `onMessageSent`（run settle 后）触发。链上任何一环断
 *   （上传线程与消息线程不是同一条——正是本 issue 连带修的 #2032×#2028 合成 bug、
 *   attachmentIds 没透传、settle 后没刷新）文件都不会出现，断言如实红。
 * - `@` 引用：材料就位后在输入框敲 `@` + 文件名片段，候选下拉必须弹出该文件并在
 *   点击后把 `@文件名 ` 插进正文（候选与「材料」是同一份数据，见 shell 注释）。
 * - 产物：`landAsArtifact` 是旧轨道的能力（v2 的落地入口是 #2046 明确另开任务的
 *   TODO，见 issue 设计说明），这里直连 API 落一份草稿产物（个人线程创建者
 *   `artifact.land` 能力 2026-08-21 人类裁决放行，draft 模式），刷新页面后右栏
 *   「产物」列表必须读到它——证明产物栏接的是真实 `listThreadArtifacts` 读路径，
 *   不是空壳。
 */

test.setTimeout(180_000);

/** 直连 API 的鉴权头（同 `blueprint-contract-gap-audit.spec.ts` 的既有规矩）。 */
async function authHeaders(page: Page): Promise<Record<string, string>> {
  const token = await page.evaluate((key) => window.localStorage.getItem(key), SESSION_TOKEN_STORAGE_KEY);
  expect(token, "登录之后 localStorage 里应有 session token").toBeTruthy();
  return { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
}

/**
 * 本 spec 跑在 `playwright.chat-read.config.ts` 下（`CHAT_READ_E2E_API_ORIGIN`
 * 同源代理，`prefix = ""`，见 `next.config.mjs` rewrites）——直连 API 用裸路径，
 * 不是 fullstack 配置的 `/__fullstack_api` 前缀。
 */
const API = "";

const FILE_NAME = "right-panel-material-fixture.txt";
const FILE_CONTENT = "issue #2046 右栏材料取证附件。";
const ARTIFACT_TITLE = `右栏产物取证-${Date.now().toString(36)}`;

test("issue #2046：上传附件随消息发出后右栏「材料」出现；@ 弹出候选并插入引用；落地产物后右栏「产物」读到", async ({ page }) => {
  // 预置持久化空线程，验证上传始终关联当前会话。
  const threadId = await openFreshThread(page);

  // V2 收起时不占内容宽度，用户主动打开后，产物和来源在同一概览中可见。
  const inspector = page.getByTestId("chat-task-workbench-inspector");
  const open = page.getByTestId("chat-task-workbench-inspector-expand");
  const overview = page.getByTestId("chat-session-overview");
  await expect(inspector).toBeHidden();
  await open.click();
  const artifactsGroup = overview.getByTestId("chat-overview-toggle-artifacts");
  await expect(artifactsGroup).toHaveAttribute("aria-expanded", "false", { timeout: 30_000 });
  await artifactsGroup.click();
  await expect(overview.getByText(/生成的文件会出现在这里|Generated files will appear here/)).toBeVisible({ timeout: 30_000 });
  const sourcesGroup = overview.getByTestId("chat-overview-toggle-sources");
  await expect(sourcesGroup).toHaveAttribute("aria-expanded", "false", { timeout: 30_000 });
  await sourcesGroup.click();
  await expect(overview.getByText(/可上传文件或拖入材料|Upload files or drop them here/)).toBeVisible();

  /* ═══════════ ② 上传附件 → 随消息发出 → 材料列表出现该文件 ═══════════ */
  await page.getByTestId("chat-composer-tools").click();
  const attachButton = page.getByTestId("chat-attachment-input");
  // issue #2046 连带修复的直接断言面：`[threadId]` 页上不再另建附件线程，上传
  // 直接落本线程——按钮从首帧就可用（不再等待第二条线程异步创建）。
  await expect.poll(async () => attachButton.isDisabled(), { timeout: 20_000 }).toBe(false);
  await attachButton.click();
  await expect(page.getByTestId("chat-attach-material-portal")).toBeVisible();

  const uploadResponsePromise = page.waitForResponse((response) => (
    response.request().method() === "POST"
    && /\/chat\/threads\/[^/]+\/attachments$/.test(new URL(response.url()).pathname)
  ));
  await page.getByTestId("chat-attachment-file-input").setInputFiles({
    name: FILE_NAME,
    mimeType: "text/plain",
    buffer: Buffer.from(FILE_CONTENT, "utf8"),
  });
  const uploadResponse = await uploadResponsePromise;
  expect(uploadResponse.status()).toBe(201);
  // 上传必须落在 URL 里这条线程上（#2032×#2028 合成 bug 的回归锚点）。
  expect(new URL(uploadResponse.url()).pathname).toContain(`/chat/threads/${threadId}/attachments`);

  await page.getByTestId("chat-attach-material-confirm").click();
  await expect(page.getByTestId("chat-attach-material-portal")).toHaveCount(0);

  await page.getByTestId("copilotkit-v2-input").fill("请看这份材料");
  await page.getByTestId("copilotkit-v2-send").click();
  // run settle → onMessageSent → 右栏刷新：材料列表出现该文件（不刷新页面）。
  await expect(overview).toContainText(FILE_NAME, { timeout: 60_000 });

  /* ═══════════ ③ `@` 引用：候选来自同一份材料数据，点击即插入 ═══════════ */
  const input = page.getByTestId("copilotkit-v2-input");
  await input.click();
  await input.pressSequentially("@right-panel");
  await expect(page.getByTestId("chat-attachment-mention-picker")).toBeVisible();
  await page.locator('[data-testid^="chat-attachment-mention-option-"]').first().click();
  await expect(input).toHaveValue(`@${FILE_NAME} `);
  await expect(page.getByTestId("chat-attachment-mention-picker")).toHaveCount(0);
  await input.fill("");

  /* ═══════════ ④ 产物：直连 API 落一份草稿，右栏「产物」读到 ═══════════ */
  const headers = await authHeaders(page);
  const messagesResponse = await page.request.get(
    `${API}/chat/threads/${threadId}/messages?limit=10`,
    { headers },
  );
  expect(messagesResponse.ok()).toBe(true);
  const { messages } = await messagesResponse.json() as { messages: Array<{ id: string }> };
  expect(messages.length).toBeGreaterThan(0);

  const landResponse = await page.request.post(
    `${API}/chat/threads/${threadId}/artifacts`,
    {
      headers,
      data: {
        threadId,
        messageId: messages[0]!.id,
        mode: "draft",
        title: ARTIFACT_TITLE,
        payloadRef: "issue #2046 右栏产物取证正文。",
      },
    },
  );
  expect(landResponse.ok(), `landAsArtifact 应成功：${landResponse.status()}`).toBe(true);

  // 落地发生在面板刷新时机之外（直连 API），刷新页面走 shell 的首载读取——
  // 断言的是「产物栏接的是真实 listThreadArtifacts 读路径」。
  await page.reload();
  await open.click();
  await expect(overview).toContainText(ARTIFACT_TITLE, { timeout: 30_000 });
  await overview.getByRole("button", { name: /查看产物与版本|View artifacts and versions/ }).click();
  await expect(page.getByTestId("chat-artifacts-panel")).toContainText(ARTIFACT_TITLE, { timeout: 30_000 });
});

test("chat overview resizes alongside the draft and keeps its width for PDF preview and reload", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1366, height: 850 });
  const threadId = await openFreshThread(page);
  const fileName = `综合测试报告-${"very-long-unbroken-report-name-".repeat(9)}.pdf`;
  const artifactUrl = "/artifacts/layout-report/versions";
  const pdf = await PDFDocument.create();
  pdf.addPage().drawText("Chat artifact preview geometry");
  const bytes = Buffer.from(await pdf.save());
  await page.route(`**/agent-artifacts/threads/${threadId}*`, (route) => route.fulfill({
    json: { artifacts: [{
      artifactId: "layout-report", threadId, name: fileName, kind: "pdf",
      versions: [1, 2].map((version) => ({
        version, producedByRunId: "fixture-run", producedByStepId: "fixture-step",
        createdAt: "2026-12-05T00:00:00Z", sizeBytes: bytes.length, changeNote: "Layout fixture",
        contentUrl: `${artifactUrl}/${version}/content`,
      })),
    }] },
  }));
  await page.route(`**${artifactUrl}/*/content`, (route) => route.fulfill({ contentType: "application/pdf", body: bytes }));

  const sidebar = page.getByTestId("copilotkit-v2-thread-sidebar");
  const center = page.getByTestId("copilotkit-v2-thread-topbar");
  const splitter = page.getByTestId("chat-session-resize");
  const toggle = page.getByTestId("chat-session-list-toggle");
  const inspector = page.getByTestId("chat-task-workbench-inspector");
  const open = page.getByTestId("chat-task-workbench-inspector-expand");
  await expect(splitter).toHaveAttribute("aria-valuenow", "18");
  const initialWidth = (await sidebar.boundingBox())!.width;
  const handle = (await splitter.boundingBox())!;
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
  await page.mouse.down();
  await page.mouse.move(handle.x + 72, handle.y + handle.height / 2, { steps: 4 });
  await page.mouse.up();
  const widened = (await sidebar.boundingBox())!.width;
  expect(widened).toBeGreaterThan(initialWidth + 35);
  await splitter.focus();
  await splitter.press("ArrowLeft");
  const adjusted = (await sidebar.boundingBox())!.width;
  expect(adjusted).toBeLessThan(widened);
  await page.reload();
  await expect.poll(async () => (await sidebar.boundingBox())!.width).toBeCloseTo(adjusted, -1);
  const restored = (await sidebar.boundingBox())!.width;
  await toggle.click();
  await expect(sidebar).toBeHidden();
  expect((await center.boundingBox())!.x).toBeLessThan(restored);
  await page.keyboard.press("Control+k");
  await expect(page.getByTestId("chat-task-workbench-thread-search")).toBeFocused();
  await expect.poll(async () => (await sidebar.boundingBox())!.width).toBe(restored);

  const draft = page.getByTestId("copilotkit-v2-input");
  const text = "需要逐项核对本学期试点安排和报名情况。".repeat(4);
  await draft.fill(text);
  const initialHeight = (await draft.boundingBox())!.height;
  await open.click();
  const divider = page.getByTestId("chat-task-workbench-inspector-resize");
  await expect(divider).toHaveAttribute("aria-valuenow", "340");
  const bar = (await divider.boundingBox())!;
  await page.mouse.move(bar.x + bar.width / 2, bar.y + bar.height / 2);
  await page.mouse.down();
  await page.mouse.move(bar.x - 100, bar.y + bar.height / 2, { steps: 6 });
  await page.mouse.up();
  const resized = (await inspector.boundingBox())!.width;
  expect(resized).toBeGreaterThan(425);
  await divider.press("ArrowLeft");
  await expect.poll(async () => (await inspector.boundingBox())!.width).toBe(resized + 10);
  await expect.poll(async () => (await draft.boundingBox())!.height).toBeGreaterThan(initialHeight);
  await expect(draft).toHaveValue(text);
  const overview = (await inspector.boundingBox())!;
  const composer = (await page.getByTestId("chat-task-workbench-composer").boundingBox())!;
  expect(composer.x + composer.width).toBeLessThan(overview.x);
  await page.getByTestId("chat-task-workbench-inspector-collapse").click();
  await expect.poll(async () => (await draft.boundingBox())!.height).toBe(initialHeight);
  await page.reload();
  await open.click();
  await expect(divider).toHaveAttribute("aria-valuenow", String(overview.width));
  await page.getByTestId("chat-session-overview").getByRole("button", { name: /综合测试报告/ }).click();
  const picker = page.getByTestId("artifact-picker");
  await expect(picker).toBeVisible();
  await expect(inspector.locator("iframe")).toBeVisible();
  const preview = (await inspector.boundingBox())!;
  const conversation = (await center.boundingBox())!;
  expect(preview.width).toBe(overview.width);
  expect(conversation.width).toBeGreaterThanOrEqual(480);
  expect(conversation.x + conversation.width).toBeLessThanOrEqual(preview.x);
  await expect(sidebar).toBeVisible();
  await expect.poll(() => inspector.evaluate((node) => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
  await picker.click();
  const menu = (await page.getByRole("menu").boundingBox())!;
  expect(menu.x + menu.width).toBeLessThanOrEqual(1366);
  await page.keyboard.press("Escape");
  await page.screenshot({ path: testInfo.outputPath("chat-docked-pdf.png") });

  const versionPicker = page.getByTestId("artifact-version-picker");
  await versionPicker.click();
  await page.getByRole("menuitemradio", { name: /^(版本 1|Version 1)$/ }).click();
  const versionName = /选择版本，当前为版本 1|Choose a version, selected version 1/;
  await expect(versionPicker).toHaveAccessibleName(versionName);
  const enlarge = page.getByTestId("artifact-version-enlarge");
  await enlarge.click();
  const largePreview = page.getByRole("dialog").filter({ has: page.getByTestId("artifact-version-enlarge-close") });
  await expect(largePreview.getByText(/^(版本 1|Version 1)$/)).toBeVisible();
  expect((await largePreview.locator("iframe").boundingBox())!.height).toBeGreaterThan(400);
  await page.screenshot({ path: testInfo.outputPath("chat-enlarged-pdf.png") });
  await page.keyboard.press("Escape");
  await expect(largePreview).toBeHidden();
  await expect(enlarge).toBeFocused();
  await page.getByTestId("chat-task-workbench-inspector-collapse").click();
  await expect(inspector).toBeHidden();
  await expect(sidebar).toBeVisible();
  expect((await sidebar.boundingBox())!.width).toBe(restored);
  await open.click();
  await expect(versionPicker).toHaveAccessibleName(versionName);

  await divider.dblclick();
  await expect(divider).toHaveAttribute("aria-valuenow", "340");
  await page.setViewportSize({ width: 1024, height: 768 });
  await expect(sidebar).toBeHidden();
  await expect(center).toBeVisible();
  await expect(divider).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(inspector).toHaveAttribute("data-overview-page", "true");
  await expect(versionPicker).toBeVisible();
  await expect(center).toBeHidden();
  await expect(divider).toBeHidden();
  await page.getByTestId("chat-task-workbench-inspector-collapse").click();
  await expect(splitter).toBeHidden();
  await expect(toggle).toBeHidden();
  await expect(page.getByTestId("copilotkit-v2-mobile-list-toggle")).toBeVisible();
});
