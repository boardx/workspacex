import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { expect, test } from "@playwright/test";
import { CHAT_OVERVIEW_WIDTH, panelWidthStorageKey } from "../lib/chat-workbench/panel-width";
import { openFreshThread } from "./chat-task-workbench-fixture";
import { openAuthoritativeFreshThread } from "./support/authoritative-thread";

test.setTimeout(180_000);
test.use({ viewport: { width: 1440, height: 900 } });

test("#8825 #8796 · adjust the overview while writing, upload a source and find it again", async ({ page }, testInfo) => {
  const threadId = await openFreshThread(page);
  const draft = page.getByTestId("copilotkit-v2-input");
  await draft.fill("给这份来源补一段摘要。");
  await page.getByTestId("chat-task-workbench-inspector-expand").click();
  const divider = page.getByTestId("chat-task-workbench-inspector-resize");
  const panel = page.getByTestId("chat-task-workbench-inspector");
  const overview = page.getByTestId("chat-session-overview");
  const wide = page.getByTestId("chat-inspector-toggle-wide");
  await divider.hover();
  await expect(divider).toHaveCSS("cursor", "ew-resize");
  const widthHint = page.getByTestId("panel-width-hint");
  await expect(widthHint).toBeVisible();
  await expect(widthHint).toContainText("px");
  await divider.press("Home");
  await expect(divider).toHaveAccessibleDescription(/Esc.*Enter/);
  const boundary = page.getByTestId("panel-width-boundary");
  await expect(boundary).toHaveText(/最小宽度|Minimum width/);
  await divider.press("End");
  await expect(boundary).toHaveText(/最大宽度|Maximum width/);
  await divider.press("Enter");
  await expect(divider).toHaveAttribute("aria-valuenow", String(CHAT_OVERVIEW_WIDTH.reset));
  await page.getByTestId("chat-overview-undo-width").click();
  await expect(divider).toHaveAttribute("aria-valuenow", (await divider.getAttribute("aria-valuemax"))!);
  await expect(divider).toBeFocused();
  await divider.press("Enter");
  await divider.press("ArrowLeft");
  await expect(page.getByTestId("chat-overview-undo-width")).toBeHidden();
  await expect(divider).toHaveAttribute("aria-valuenow", "350");
  await wide.click();
  const max = Number(await divider.getAttribute("aria-valuemax"));
  expect(max).toBeGreaterThan(350);
  await expect(divider).toHaveAttribute("aria-valuenow", String(max));
  const editorBox = (await draft.boundingBox())!;
  expect(editorBox.x + editorBox.width).toBeLessThan((await panel.boundingBox())!.x);
  const key = panelWidthStorageKey(CHAT_OVERVIEW_WIDTH.id);
  const storedWidth = () => page.evaluate((name) => window.localStorage.getItem(name), key);
  const expandedBar = (await divider.boundingBox())!;
  const start = expandedBar.x + expandedBar.width / 2;
  const mid = expandedBar.y + expandedBar.height / 2;
  await page.mouse.move(start, mid);
  await page.mouse.down();
  await page.mouse.move(start + 40, mid);
  await expect(divider).toHaveAttribute("aria-valuenow", String(max - 40));
  expect(await storedWidth()).toBe("350");
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(divider).toHaveAttribute("aria-valuenow", String(max));
  expect(await storedWidth()).toBe("350");
  await wide.click();
  await expect(divider).toHaveAttribute("aria-valuenow", "350");

  const bar = (await divider.boundingBox())!;
  const x = bar.x + bar.width / 2;
  const y = bar.y + bar.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 540, y);
  await expect(divider).toHaveAttribute("aria-valuenow", String(max));
  await page.mouse.move(x - 520, y);
  await expect(divider).toHaveAttribute("aria-valuenow", String(max - 20));
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(divider).toHaveAttribute("aria-valuenow", "350");
  await expect(overview).toBeVisible();
  await expect(draft).toHaveValue("给这份来源补一段摘要。");

  const sources = page.getByTestId("chat-overview-toggle-sources");
  const outputs = page.getByTestId("chat-overview-toggle-artifacts");
  await expect(outputs).toHaveAttribute("aria-expanded", "false");
  await outputs.click();
  await expect(outputs).toHaveAttribute("aria-expanded", "true");
  await expect(sources).toHaveAttribute("aria-expanded", "false");
  await expect(overview.getByTestId("chat-materials-upload-trigger")).toBeEnabled();
  const name = "Interview-Notes-for-the-Ganzhou-Community-Football-Project.txt";
  const upload = page.waitForResponse((response) => response.request().method() === "POST"
    && new URL(response.url()).pathname.endsWith(`/chat/threads/${threadId}/attachments`));
  await overview.getByTestId("chat-materials-upload-input").setInputFiles({
    name, mimeType: "text/plain", buffer: Buffer.from("学校和社区的场地开放时间如何协调？"),
  });
  expect((await upload).status()).toBe(201);
  await expect(sources).toHaveAttribute("aria-expanded", "true");
  const direct = overview.getByTestId("chat-overview-direct-materials");
  await expect(direct.getByTitle(name)).toBeEnabled();
  await expect(outputs).toHaveAttribute("aria-expanded", "true");
  expect((await sources.boundingBox())!.y).toBeLessThan((await outputs.boundingBox())!.y);
  await expect(direct.getByRole("button", { name: /^(移除材料|Remove material) Interview-Notes/ })).toHaveCount(0);
  const original = direct.getByRole("button", { name: /查看原文|View original text/ });
  await original.click();
  await expect(direct).toContainText("学校和社区的场地开放时间如何协调？");
  await original.click();
  await expect(direct.getByText(name, { exact: true })).toHaveCSS("-webkit-line-clamp", "2");
  await expect.poll(() => overview.evaluate((node) => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);

  await sources.click();
  const toggle = page.getByTestId("chat-overview-search-toggle");
  await toggle.click();
  const search = page.getByTestId("chat-overview-search");
  await expect(search).toBeFocused();
  await search.fill(" ＮＯＴＥＳ ");
  await expect(direct.getByTitle(name)).toBeVisible();
  const hits = page.getByTestId("chat-overview-hits");
  await expect(hits).toHaveText(/找到 1 项|Matches: 1/);
  await search.fill("no-file-named-this");
  await expect(hits).toHaveText(/未找到匹配|No matching/);
  await expect(direct).toBeHidden();
  await page.getByTestId("chat-overview-search-clear").click();
  await expect(search).toHaveValue("");
  await expect(search).toBeFocused();
  await expect(sources).toHaveAttribute("aria-expanded", "false");
  await search.press("Escape");
  await expect(search).toBeHidden();
  await expect(toggle).toBeFocused();
  await expect(overview).toBeVisible();
  await sources.click();
  await page.screenshot({ path: testInfo.outputPath("r4-source.png") });
  const fileMore = direct.getByTestId("chat-source-more");
  const remove = page.getByTestId("chat-source-remove");
  await fileMore.click();
  await remove.click();
  const confirm = page.getByRole("dialog");
  await expect(confirm).toContainText(name);
  await expect(confirm).toContainText(/已上传的文件和消息不受影响|Uploaded files and messages are kept/);
  await page.keyboard.press("Escape");
  await expect(confirm).toBeHidden();
  await expect(fileMore).toBeFocused();
  await expect(direct.getByTitle(name)).toBeVisible();
  await fileMore.press("Enter");
  await remove.click();
  await page.getByTestId("chat-source-confirm").click();
  await expect(direct).toBeHidden();
  await expect(overview).toBeVisible();
  await expect(draft).toHaveValue("给这份来源补一段摘要。");
});

test("#8825 #8796 · find an output, compare revisions, return to the same list position", async ({ page }, testInfo) => {
  const threadId = await openFreshThread(page);
  // The session and workbench are real. Only the generated file catalogue and its
  // content are fixed so the long list, unavailable item and exact revisions coexist.
  function output(id: string, name: string, count = 1) {
    return {
      artifactId: id, threadId, name, kind: "other",
      versions: Array.from({ length: count }, (_, i) => ({
        version: i + 1, producedByRunId: "r4-run", producedByStepId: "r4-step",
        createdAt: "2026-12-05T00:00:00Z", sizeBytes: 15, changeNote: "Review",
        contentUrl: `/artifacts/${id}/versions/${i + 1}/content`,
      })),
    };
  }
  const word = await readFile(resolve(__dirname, "../../skill-sandbox/tests/fixtures/document-structure/native-locators.docx"));
  const files = [output("r4-stub", "Pending.md", 0), output("r4-empty", "Empty.txt"),
    { ...output("r4-word", "Board.docx"), kind: "docx" },
    ...Array.from({ length: 18 }, (_, i) => output(`r4-${i}`, `Interview-${i}.txt`))];
  await page.route(`**/agent-artifacts/threads/${threadId}*`, (route) =>
    route.fulfill({ json: { artifacts: files } }));
  await page.route("**/artifacts/r4-doc/versions/*/content", (route) => route.fulfill({
    contentType: "text/plain", body: "common\n".repeat(80) + (route.request().url().includes("/1/") ? "former" : "updated"),
  }));
  await page.route("**/artifacts/r4-word/versions/1/content", (route) => route.fulfill({
    contentType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", body: word,
  }));
  await page.route("**/artifacts/r4-empty/versions/1/content", (route) =>
    route.fulfill({ contentType: "text/plain", body: "" }));
  await page.getByTestId("chat-task-workbench-inspector-expand").click();
  const overview = page.getByTestId("chat-session-overview");
  await expect(overview.getByText(/暂无可预览版本|No version available/)).toBeVisible();
  await expect(overview.getByRole("button", { name: /Pending.md/ })).toHaveCount(0);
  const group = page.getByTestId("chat-overview-toggle-artifacts");
  await group.click();
  await expect(group).toHaveAttribute("aria-expanded", "false");
  await expect(overview.getByTitle("Empty.txt")).toBeHidden();
  await group.click();
  await overview.getByTitle("Empty.txt").click();
  await expect(page.getByTestId("chat-preview-empty")).toBeVisible();
  const back = page.getByRole("button", { name: /返回会话概览|Back to conversation overview/ });
  await back.click();
  await overview.getByTitle("Board.docx").click();
  await expect(page.getByTestId("chat-word-excerpt")).toContainText("Board summary", { timeout: 30_000 });
  const enlarge = page.getByTestId("artifact-version-enlarge");
  await expect(enlarge).toHaveAttribute("title", /文档预览|document preview/);
  await expect(page.getByTestId("chat-inspector-toggle-wide")).toHaveAttribute("title", /侧栏|sidebar/);
  await enlarge.click();
  await expect(page.getByRole("dialog").getByTestId("chat-word-excerpt")).toContainText("Board summary");
  await page.keyboard.press("Escape");
  await expect(enlarge).toBeFocused();
  await back.click();
  files.push(output("r4-doc", "Focus.md", 2));
  const more = page.getByTestId("chat-overview-more");
  await expect(page.getByTestId("chat-overview-refresh")).toHaveCount(0);
  await more.hover();
  await expect(page.getByRole("tooltip")).toHaveText(/更多概览操作|More overview actions/);
  await more.press("Enter");
  await page.getByTestId("chat-overview-refresh").click();
  const focus = overview.getByTitle("Focus.md");
  await expect(focus).toBeVisible();
  await page.getByTestId("chat-overview-search-toggle").click();
  const search = page.getByTestId("chat-overview-search");
  await search.fill("focus");
  await expect(focus).toBeVisible();
  await expect(overview.getByTitle("Empty.txt")).toBeHidden();
  await search.press("Escape");
  await focus.scrollIntoViewIfNeeded();
  const scrollTop = () => overview.evaluate((node) => node.scrollTop);
  await expect.poll(scrollTop).toBeGreaterThan(0);
  const position = await scrollTop();
  await focus.click();
  const content = page.getByTestId("chat-preview-content");
  await expect(content).toContainText("updated");
  await page.getByTestId("chat-preview-compare").click();
  await expect(page.getByTestId("chat-preview-diff-summary")).toHaveText(/新增 1 行，删除 1 行|1 added, 1 removed/);
  const diff = page.getByTestId("artifact-text-diff");
  const direction = page.getByTestId("chat-preview-diff-direction");
  await expect(direction).toHaveText(/v1 → v2/);
  const edit = page.getByTestId("chat-preview-edit");
  const editor = page.getByTestId("artifact-edit-instruction");
  await expect(edit).toHaveAttribute("aria-expanded", "false");
  await expect(editor).toBeHidden();
  await diff.hover();
  await page.mouse.wheel(0, 180);
  const diffTop = () => diff.evaluate((node) => node.scrollTop);
  await expect.poll(diffTop).toBeGreaterThan(0);
  const beforeEdit = await diffTop();
  await edit.click();
  await expect(editor).toBeFocused();
  await editor.fill("保留比较方向");
  await edit.click();
  await expect(editor).toBeHidden();
  await expect.poll(diffTop).toBe(beforeEdit);
  await edit.click();
  await expect(editor).toHaveValue("保留比较方向");
  await edit.click();
  await expect(diff).toContainText("common");
  const changes = page.getByTestId("chat-preview-diff-only");
  await changes.click();
  await expect(changes).toHaveAttribute("aria-pressed", "true");
  await expect(diff).not.toContainText("common");
  await expect(diff).toContainText("− former");
  await expect(diff).toContainText("+ updated");
  await page.screenshot({ path: testInfo.outputPath("r4-diff.png") });
  await changes.click();
  await expect(diff).toContainText("common");
  await page.getByTestId("artifact-version-picker").click();
  await page.getByRole("menuitemradio", { name: /^(版本 1|Version 1)$/ }).click();
  await expect(content).toContainText("former");
  await expect(direction).toBeHidden();
  await expect(page.getByTestId("chat-preview-compare")).toBeHidden();
  await expect(page.getByTestId("chat-preview-older")).toContainText("v1");
  await page.getByTestId("chat-preview-latest").click();
  await expect(page.getByTestId("chat-preview-older")).toBeHidden();
  await expect(content).toContainText("updated");
  await back.click();
  await expect.poll(scrollTop).toBeCloseTo(position, 0);
  await expect(focus).toBeInViewport();
});

test("#8796 · switching conversations during a batch upload preserves both source lists", async ({ page }) => {
  const first = await openFreshThread(page);
  const second = await openAuthoritativeFreshThread(page);
  const switchTo = async (id: string) => {
    const button = page.getByTestId(`chat-thread-${id}`);
    await button.click();
    await expect(button).toHaveAttribute("aria-current", "page");
    await expect(page.getByTestId("chat-session-overview")).toBeVisible();
  };
  const file = (name: string) => ({ name, mimeType: "text/plain", buffer: Buffer.from("访谈来源 " + name) });
  const overview = page.getByTestId("chat-session-overview");
  const picker = overview.getByTestId("chat-materials-upload-input");
  const direct = overview.getByTestId("chat-overview-direct-materials");
  await page.getByTestId("chat-task-workbench-inspector-expand").click();
  await expect(overview.getByTestId("chat-materials-upload-trigger")).toBeEnabled();
  await expect(picker).toBeEnabled();
  await picker.setInputFiles(file("B-only.txt"));
  await expect(direct.getByTitle("B-only.txt")).toBeEnabled();

  await switchTo(first);
  await expect(direct).toBeHidden();
  await expect(overview.getByTestId("chat-materials-upload-trigger")).toBeEnabled();
  await expect(picker).toBeEnabled();
  // Only delay the first POST. Both files still go to the real attachment service.
  const target = `/chat/threads/${first}/attachments`;
  let release!: () => void;
  const resumed = new Promise<void>((resolve) => { release = resolve; });
  await page.route((url) => url.pathname.endsWith(target), async (route) => {
    if (route.request().method() === "POST") await resumed;
    await route.continue();
  });
  const starts = page.waitForRequest((req) => req.method() === "POST" && new URL(req.url()).pathname.endsWith(target), { timeout: 25_000 });
  try {
    await picker.setInputFiles([file("A-first.txt"), file("A-next.txt")]);
    await starts;
    await switchTo(second);
    const progress = page.getByTestId(`chat-thread-${first}`).getByTestId("chat-thread-upload-progress");
    await expect(progress).toContainText("0/2");
    await expect(page.getByTestId(`chat-thread-${second}`).getByTestId("chat-thread-upload-progress")).toHaveCount(0);
    await expect(direct).toContainText(/会话可用|This chat/);
    await expect(direct.getByTitle("B-only.txt")).toBeVisible();
    const next = page.waitForRequest((req) => req.method() === "POST" && new URL(req.url()).pathname.endsWith(target), { timeout: 25_000 });
    release();
    expect((await (await starts).response())?.status()).toBe(201);
    expect((await (await next).response())?.status()).toBe(201);
    await expect(progress).toContainText("2/2");
    await expect(direct).not.toContainText("A-");
    await expect(direct.getByTitle("B-only.txt")).toBeVisible();
  } finally {
    release();
  }
  await switchTo(first);
  await expect(direct.getByTitle("A-first.txt")).toBeEnabled();
  await expect(direct.getByTitle("A-next.txt")).toBeEnabled();
  await expect(direct).not.toContainText("B-only.txt");
  await switchTo(second);
  await expect(direct.getByTitle("B-only.txt")).toBeEnabled();
  await expect(direct).not.toContainText("A-");
});
