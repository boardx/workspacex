import { problemDiscussion, problemInitial, problemRevision } from "../../api/scripts/loopback-aidt-problem";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { PDFDocument } from "pdf-lib";
import { chat, skills as skillContracts } from "@repo/contracts";
import { AidtContextSelector } from "@repo/contracts/aidt-run-context";
import { confirmBrowserGuideFields, seedLegacyStage, sendGuideMessage } from "./aidt-guide-fixture";
import { isAidtModuleEnabled } from "@/lib/aidt-module-config";
import { isProjectMemberChatEnabled } from "@/lib/project-member-chat-config";
import { FULLSTACK_E2E } from "./fullstack-smoke-fixture";
import { sendViaWorkbench, type PersistedMessage } from "./chat-v2-send";
import { observeAidtNativePrint, readAidtNativePrints } from "./support/aidt-v2-print-observation";

async function api(page: Page, path: string, method = "GET", body?: unknown) {
  return page.evaluate(async ({ path, method, body }) => {
    const response = await fetch(`/__fullstack_api${path}`, { method, headers: { "content-type": "application/json", authorization: `Bearer ${localStorage.getItem("wsx.sessionToken")}` }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: response.status, data: await response.json() };
  }, { path, method, body });
}
async function login(page: Page, member = false) {
  await page.goto("/login");
  await page.getByTestId("login-email").fill(member ? FULLSTACK_E2E.memberEmail : FULLSTACK_E2E.leadEmail);
  await page.getByTestId("login-password").fill(member ? FULLSTACK_E2E.memberPassword : FULLSTACK_E2E.leadPassword);
  await page.getByTestId("login-submit").click();
  await expect(page).toHaveURL(/\/home$/);
}

async function createProblem(page: Page, title: string) {
  await page.getByTestId("aidt-new-entity-card").click();
  const dialog = page.getByRole("dialog", { name: "新建问题" });
  await dialog.getByRole("textbox", { name: "问题名称", exact: true }).fill(title);
  await dialog.getByRole("button", { name: "创建问题", exact: true }).click();
  await expect.poll(() => new URL(page.url()).searchParams.get("thread")).toMatch(/^thr_aidt_/);
  await page.getByRole("link", { name: "返回问题列表" }).click();
  const card = page.getByRole("link", { name: title, exact: true });
  await expect(card).toBeVisible();
  return card;
}

/** The legacy aggregate workspace remains available through its compatibility URL. */
async function openHistoryTools(page: Page) {
  await expect.poll(() => new URL(page.url()).searchParams.get("step")).not.toBeNull();
  const url = new URL(page.url());
  if (url.searchParams.get("history") !== "1") {
    await expect(page.getByTestId("aidt-step-entity-directory")).toBeVisible();
    await expect(page.getByTestId("copilotkit-v2-input")).toHaveCount(0);
    url.searchParams.set("history", "1");
    await page.goto(url.toString());
  }
  await expect(page.getByTestId("aidt-workspace")).toBeVisible();
}

/** Preserve compact/mobile navigation while explicitly entering supported aggregate tools. */
async function selectHistoryStage(page: Page, stage: number) {
  if (new URL(page.url()).searchParams.has("entity")) {
    await page.getByRole("link", { name: /^返回(产物|访谈|问题)列表$/ }).click();
    await expect(page.getByTestId("aidt-step-entity-directory")).toBeVisible();
    await page.getByRole("link", { name: /^(项目总览|返回工作坊总览)$/ }).click();
    const url = new URL(page.url());
    url.search = new URLSearchParams({ step: String(stage), history: "1" }).toString();
    await page.goto(url.toString());
    await openHistoryTools(page);
    return;
  }
  if (new URL(page.url()).searchParams.get("step") === "1") {
    await page.getByRole("link", { name: "项目总览" }).click();
    const url = new URL(page.url());
    url.search = new URLSearchParams({ step: String(stage), history: "1" }).toString();
    await page.goto(url.toString());
    await openHistoryTools(page);
    return;
  }
  const desktop = page.getByTestId(`aidt-stage-desktop-${stage}`);
  if (await desktop.isVisible()) await desktop.click();
  else {
    const picker = page.getByTestId("aidt-mobile-steps");
    if ((await picker.getAttribute("open")) === null) await picker.locator("summary").first().click();
    await page.getByTestId(`aidt-stage-mobile-${stage}`).click();
  }
  await openHistoryTools(page);
}
async function closeTools(page: Page) {
  const close = page.getByRole("link", { name: "返回对话", exact: true });
  if (await close.isVisible()) await close.click();
  await expect(page.getByTestId("aidt-tool-panel")).toHaveCount(0);
}
async function openOutcome(page: Page) {
  if (new URL(page.url()).searchParams.has("entity")) {
    const mobile = page.getByRole("button", { name: "查看本步产物" });
    if (await mobile.isVisible()) await mobile.click();
    await expect(page.getByTestId("aidt-stage-output")).toBeVisible();
    return;
  }
  await page.getByTestId("aidt-open-output").click();
  await expect(page.getByTestId("aidt-stage-output")).toBeVisible();
}
async function openMaterials(page: Page) {
  await openOutcome(page);
  await page.getByRole("link", { name: "资料", exact: true }).click();
}
async function openAssistant(page: Page, expectedChatError = false) {
  await closeTools(page);
  const panel = page.getByTestId("aidt-assistant-panel");
  await expect(panel).toBeVisible();
  if (expectedChatError) return;
  const composer = page.getByTestId("copilotkit-v2-input");
  await expect(composer).toBeVisible();
  await expect(composer).toBeInViewport({ ratio: 0.8 });
  await expect.poll(() => composer.evaluate((node) => {
    const rect = node.getBoundingClientRect();
    const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
    return hit === node || node.contains(hit);
  })).toBe(true);
}
async function openGuidance(page: Page) {
  const scaffold = page.getByTestId("aidt-input-scaffold");
  const disclosure = page.getByText("不知道怎么开始？", { exact: true });
  await expect(scaffold.filter({ visible: true }).or(disclosure)).toBeVisible();
  if (!(await scaffold.isVisible())) await disclosure.click();
  await expect(scaffold).toBeVisible();
}
async function openStageTools(page: Page) {
  await openOutcome(page);
  await page.getByTestId("aidt-tools").click();
}
async function openPersonalCheckpoints(page: Page) {
  await openMaterials(page);
  const advanced = page.getByTestId("aidt-personal-checkpoints").locator("xpath=ancestor::details[1]");
  if ((await advanced.getAttribute("open")) === null) await advanced.locator(":scope > summary").click();
  const details = page.getByTestId("aidt-checkpoint-details");
  if ((await details.getAttribute("open")) === null) await details.locator("summary").click();
}

test("AIDT native entity entry and explicit history tools: durable Chat, mobile, resources and access boundaries", async ({ page, browser }) => {
  test.skip(!isAidtModuleEnabled(), "AIDT is optional; run this lane only with an explicitly enabled AIDT Web build and API bootstrap.");
  test.setTimeout(240_000);
  await login(page);
  // AIDT is explicitly selected at creation; ordinary projects remain ordinary.
  await page.getByTestId("rail-aidt").click();
  await expect(page).toHaveURL(/\/aidt$/);
  await page.getByTestId("aidt-new").click();
  await page.getByTestId("project-new-name").fill(`食堂体验探索 ${randomUUID().slice(0, 8)}`);
  await page.getByTestId("project-new-create").click();
  await expect(page).toHaveURL(/\/aidt\/[^/?]+$/);
  const projectId = new URL(page.url()).pathname.split("/").pop()!;
  const projectList = await api(page, `/projects?orgId=${FULLSTACK_E2E.orgId}`);
  const savedProject = projectList.data.find((it: { id: string }) => it.id === projectId);
  expect(savedProject.kind).toBe("general");
  expect(savedProject.tags).toContain("workspacex:aidt");
  await expect(page.getByTestId("aidt-dashboard")).toBeVisible();
  const base = `/aidt/${projectId}?`;
  await expect(page.getByTestId("aidt-step-2")).toHaveAttribute("aria-disabled", "true");
  const skipped = await api(page, `/projects/${projectId}/aidt/stages/2`, "PUT", {
    operationId: randomUUID(), expectedRevision: 0, sourceStageRevisions: [],
    content: { schemaVersion: 1, draft: { fields: { goal: "越步测试" }, ideas: [], selectedIdeaId: "" } },
  });
  expect(skipped.status).toBe(409);
  expect(skipped.data).toMatchObject({ reasonCode: "AIDT_STAGE_PREREQUISITE" });
  await page.goto(`${base}step=2`);
  await expect(page.getByText("请先确认第 1 步「理解与提出问题」的成果。")).toBeVisible();
  await page.goto("/projects");
  await expect(page.getByTestId(`projects-card-${FULLSTACK_E2E.projectId}`)).toBeVisible();
  await expect(page.getByTestId(`projects-card-${projectId}`)).toHaveCount(0);
  await page.getByTestId("rail-aidt").click();
  await page.screenshot({ path: test.info().outputPath("aidt-home.png"), fullPage: true });
  await page.getByTestId(`aidt-project-${projectId}`).click();
  await expect(page).toHaveURL(new RegExp(`/aidt/${projectId}$`));
  await expect(page.getByTestId("aidt-dashboard")).toBeVisible();
  for (const width of [375, 768, 1280]) {
    await page.setViewportSize({ width, height: width === 1280 ? 720 : 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    if (width === 1280) await expect(page.getByTestId("aidt-step-7")).toBeInViewport({ ratio: 1 });
    if (width === 375) await expect(page.getByTestId("mobile-tab-aidt")).toHaveCount(0);
    await page.screenshot({ path: test.info().outputPath(`aidt-dashboard-${width}.png`), fullPage: true });
  }
  await page.getByRole("link", { name: "回顾成果" }).click();
  await expect(page.getByTestId("aidt-workshop-review")).toContainText("确认步骤成果后，就能在这里回顾。");
  await page.getByRole("link", { name: "返回工作坊总览" }).click();
  await page.getByTestId("aidt-step-1").click();
  await expect(page.getByTestId("aidt-problem-directory")).toBeVisible();
  await expect(page.getByRole("complementary", { name: "本步产物" })).toHaveCount(0);
  await expect(page.getByTestId("copilotkit-v2-input")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "先新建一个问题" })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("aidt-native-problem-directory.png"), fullPage: true });
  const nativeProblemName = "本次原生入口的合成问题";
  const problemCard = await createProblem(page, nativeProblemName);
  await page.reload();
  const savedCard = page.getByTestId("aidt-entity-card").filter({ has: problemCard });
  await expect(savedCard.getByText("已保存", { exact: true })).toBeVisible();
  for (const width of [375, 768, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(problemCard).toBeVisible();
    const tracks = await savedCard.evaluate(card => getComputedStyle(card.parentElement!).gridTemplateColumns.split(" ").length);
    expect(tracks).toBe(width === 1280 ? 3 : width === 768 ? 2 : 1);
    const searchBox = await page.getByRole("textbox", { name: "搜索卡片名称或标签" }).boundingBox();
    expect(searchBox!.width).toBeLessThanOrEqual(384);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: test.info().outputPath(`aidt-problem-cards-${width}.png`), fullPage: true });
  }
  await problemCard.click();
  await expect(page.getByTestId("copilotkit-v2-input")).toBeVisible();
  await expect.poll(() => new URL(page.url()).searchParams.get("thread")).toMatch(/^thr_aidt_/);
  const nativeProblemId = new URL(page.url()).searchParams.get("entity")!;
  const nativeProblemThread = new URL(page.url()).searchParams.get("thread")!;
  expect(nativeProblemId).toBeTruthy();
  const nativeThreadPath = `/chat/threads/${encodeURIComponent(nativeProblemThread)}`;
  const nativeThread = await api(page, `${nativeThreadPath}?projectId=${encodeURIComponent(projectId)}`);
  expect(nativeThread.status).toBe(200);
  expect(nativeThread.data.thread.id).toBe(nativeProblemThread);
  expect(nativeThread.data.thread.projectId).toBe(projectId);
  // Missing scope is the personal-thread branch, not permission to infer the owning project.
  expect((await api(page, nativeThreadPath)).status).toBe(404);
  // This other project is the visible synthetic seed fixture, not an arbitrary or real project.
  expect(projectId).not.toBe(FULLSTACK_E2E.projectId);
  expect(projectList.data.some((item: { id: string }) => item.id === FULLSTACK_E2E.projectId)).toBe(true);
  expect((await api(page, `${nativeThreadPath}?projectId=${encodeURIComponent(FULLSTACK_E2E.projectId)}`)).status).toBe(404);
  await page.screenshot({ path: test.info().outputPath("aidt-native-problem-entity-chat.png"), fullPage: true });
  await page.getByRole("link", { name: "返回问题列表" }).click();
  const renamed = "修订后的合成问题";
  await page.getByRole("button", { name: `编辑问题 ${nativeProblemName}` }).click();
  const edit = page.getByRole("dialog", { name: "编辑问题" });
  await edit.getByRole("textbox", { name: "问题名称" }).fill(renamed);
  await edit.getByRole("button", { name: "保存修改" }).click();
  const renamedCard = page.getByRole("link", { name: renamed, exact: true });
  await expect(renamedCard).toHaveAttribute("href", `/aidt/${projectId}?step=1&entity=${nativeProblemId}`);
  await page.reload();
  await renamedCard.click();
  await expect.poll(() => new URL(page.url()).searchParams.get("thread")).toBe(nativeProblemThread);
  await page.getByRole("link", { name: "返回问题列表" }).click();
  await page.getByRole("button", { name: `删除问题 ${renamed}` }).click();
  await page.getByRole("dialog", { name: "删除问题" }).getByRole("button", { name: "确认删除" }).click();
  await expect(page.getByRole("heading", { name: "先新建一个问题" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "先新建一个问题" })).toBeVisible();
  // The history route is deliberately existing-only and never creates new
  // aggregate conversations. Build explicit, persisted compatibility fixtures
  // using the same native create/mount APIs exercised by the privacy checks.
  // No stage output or completion state is seeded by this setup.
  const historySkills = await api(page, `/skills?orgId=${FULLSTACK_E2E.orgId}&entry=library`);
  expect(historySkills.status).toBe(200);
  for (const [stage, stable] of [[1, "aidt-understand"], [2, "aidt-empathize"], [3, "aidt-define"], [4, "aidt-ideate"], [5, "aidt-prototype"], [6, "aidt-iterate"]] as const) {
    const skill = historySkills.data.items.find((item: { platformStableName: string }) => item.platformStableName === stable);
    expect(skill?.skillId).toBeTruthy();
    const created = await api(page, chat.operations.mutateThread.path, "POST", { op: "create", projectId, threadId: null, groupId: null, title: `[AIDT ${stage}] 历史兼容测试夹具`, visibilityScope: "plenary", expectedVersion: null, reason: null });
    expect(created.status, JSON.stringify(created.data)).toBeLessThan(300);
    const historyThread = created.data.threadId;
    const before = await api(page, `/threads/${historyThread}/skill-deviations?projectId=${projectId}`);
    expect(before.status).toBe(200);
    const mounted = await api(page, skillContracts.operations.mountSkillToThread.path.replace(":threadId", historyThread), "POST", { threadId: historyThread, skillIds: [skill.skillId], expectedVersion: before.data.version });
    expect(mounted.status, JSON.stringify(mounted.data)).toBeLessThan(300);
  }
  // Personal checkpoints and aggregate resource tools deliberately remain in
  // their visible history entry. This segment is not the six-entity student flow.
  await openHistoryTools(page);
  await expect(page.getByTestId("aidt-stage-navigation")).toHaveCount(0);
  await expect(page.getByTestId("copilotkit-v2-input")).toBeVisible();
  await openGuidance(page);
  await expect(page.getByTestId("aidt-input-scaffold")).toContainText("原始命题");
  await expect(page.getByText("调研市场并产出带来源的报告", { exact: true })).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath("aidt-teaching-step-1-start.png"), fullPage: true });
  await openOutcome(page);
  await expect(page.getByTestId("aidt-stage-output")).toBeVisible();
  await expect(page.getByTestId("aidt-assistant-panel")).toBeVisible();
  await page.setViewportSize({ width: 375, height: 900 });
  await expect(page.getByTestId("aidt-stage-output").getByRole("textbox")).toHaveCount(0);
  await openAssistant(page);
  await expect(page.getByTestId("copilotkit-v2-input")).toBeVisible();
  await page.getByTestId("copilotkit-v2-input").fill("尚未发送的移动端对话草稿");
  const mobileSend = page.getByTestId("copilotkit-v2-send");
  await expect(mobileSend).toBeEnabled();
  await expect(mobileSend).toBeInViewport({ ratio: 0.8 });
  await mobileSend.click({ trial: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: test.info().outputPath("aidt-teaching-mobile-start.png"), fullPage: true });
  if (isProjectMemberChatEnabled()) {
    // The human conversation remains usable above the mobile AI panel.
    await page.getByTestId("global-member-chat-open").click();
    await expect(page.getByTestId("project-member-input")).toBeInViewport({ ratio: 0.8 });
    await page.getByTestId("project-member-input").fill("与AI草稿分开的成员讨论草稿");
    expect(await page.getByTestId("project-member-input").evaluate((node) => {
      const rect = node.getBoundingClientRect();
      const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
      return hit === node || node.contains(hit);
    })).toBe(true);
    await page.screenshot({ path: test.info().outputPath("aidt-mobile-ai-with-member-chat.png"), fullPage: true });
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("global-member-chat-panel")).not.toBeVisible();
    await expect(page.getByTestId("aidt-assistant-panel")).toBeVisible();
    await expect(page.getByTestId("copilotkit-v2-input")).toHaveValue("尚未发送的移动端对话草稿");
  }
  await openOutcome(page);
  await expect(page.getByTestId("aidt-stage-output")).toBeVisible();
  await expect(page.getByTestId("aidt-stage-output").getByRole("textbox")).toHaveCount(0);
  await openAssistant(page);
  await expect(page.getByTestId("copilotkit-v2-input")).toHaveValue("尚未发送的移动端对话草稿");
  await page.getByTestId("copilotkit-v2-input").fill("");
  await openOutcome(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  // Reviewing a projection neither sends a message nor changes the group stage.
  await expect(page.getByTestId("aidt-stage-output")).toContainText("尚无工作坊问题草稿");
  const draftThreadId = new URL(page.url()).searchParams.get("thread")!;
  expect(draftThreadId).toBeTruthy();
  const beforeDraftSent = await api(page, `/chat/threads/${draftThreadId}/messages?limit=100`);
  expect(beforeDraftSent.data.messages).toHaveLength(0);
  await page.getByRole("link", { name: /^(项目总览|返回工作坊总览)$/ }).click();
  await expect(page.getByTestId("aidt-stage-save-1")).toHaveAttribute("data-completed", "false");
  await expect(page.getByTestId("aidt-materials")).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath("aidt-ui-v3-dashboard.png"), fullPage: true });
  await page.getByTestId("aidt-step-1").click();
  await openHistoryTools(page);
  const prompt = "我们先讨论学校食堂排队的问题，研究午休时间较短的学生。请先问我一个澄清问题，不要替小组做决定。";
  await openAssistant(page);
  const wire = await sendViaWorkbench(page, prompt);
  const selector = AidtContextSelector.parse(wire.postDataJSON().forwardedProps?.aidtContext);
  expect(selector).toMatchObject({ projectId, purpose: "stage", stageId: 1 });
  await expect.poll(() => new URL(page.url()).searchParams.get("thread")).toBeTruthy();
  const threadId = new URL(page.url()).searchParams.get("thread")!;
  // This fullstack lane uses its explicit same-origin API prefix; the chat-read
  // lane's unprefixed page.request helper targets a different rewrite surface.
  await expect.poll(async () => {
    const out = await api(page, `/chat/threads/${encodeURIComponent(threadId)}/messages?limit=100`);
    const messages = out.data.messages ?? [];
    return {
      status: out.status,
      human: messages.some((message: PersistedMessage) => message.authorKind === "human" && message.text === prompt),
      assistant: messages.some((message: PersistedMessage) => message.authorKind === "agent" && message.agentRunId !== null && message.text.trim().length > 0),
    };
  }, { timeout: 60_000 }).toEqual({ status: 200, human: true, assistant: true });
  await expect(page).toHaveURL(/\/aidt\//);
  await page.screenshot({ path: test.info().outputPath("aidt-native-chat.png"), fullPage: true });
  // Reuse the signed native Artifact draft path, with an explicit real human
  // source. The checkpoint is personal; it is not a group-confirmed outcome.
  const messagesBeforeCheckpoint = await api(page, `/chat/threads/${threadId}/messages?limit=100`);
  const sourceMessage = messagesBeforeCheckpoint.data.messages.find((message: PersistedMessage & { id: string }) => message.authorKind === "human" && message.text === prompt);
  expect(sourceMessage?.id).toBeTruthy();
  await openOutcome(page);
  await expect(page.getByTestId("aidt-stage-output")).not.toContainText("本步对话记录");
  await expect(page.getByTestId("aidt-stage-output").getByRole("textbox")).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath("aidt-step-1-chat-and-problem.png"), fullPage: true });
  await openPersonalCheckpoints(page);
  await page.getByTestId("aidt-checkpoint-reload").click();
  await expect(page.getByTestId("aidt-checkpoint-source").locator(`option[value="${sourceMessage.id}"]`)).toHaveCount(1);
  await page.getByTestId("aidt-checkpoint-source").selectOption(sourceMessage.id);
  const checkpointLanding = page.waitForResponse(response => response.request().method() === "POST" && response.url().includes(`/chat/threads/${threadId}/artifacts`));
  await page.getByTestId("aidt-checkpoint-save").click();
  const checkpointResponse = await checkpointLanding;
  expect(checkpointResponse.ok()).toBe(true);
  const checkpointArtifactId: string = (await checkpointResponse.json()).artifactId;
  await expect(page.getByTestId("aidt-checkpoint-receipt")).toContainText("已回读确认");
  await expect(page.getByTestId("aidt-checkpoint-receipt")).toContainText("仅自己可见，小组未同步");
  const checkpointSource = await api(page, `/chat/threads/${threadId}/artifacts/${checkpointArtifactId}/source?projectId=${projectId}`);
  expect(checkpointSource.status).toBe(200);
  expect(checkpointSource.data.immutableRevision).toMatch(/^artifact-v1:[1-9][0-9]*$/);
  expect(JSON.parse(checkpointSource.data.markdown)).toMatchObject({ sourceMessageId: sourceMessage.id, stageId: 1, visibility: "personal-draft", contentOrigin: "student-authored-unverified" });
  const messagesAfterCheckpoint = await api(page, `/chat/threads/${threadId}/messages?limit=100`);
  expect(messagesAfterCheckpoint.data.messages).toHaveLength(messagesBeforeCheckpoint.data.messages.length);
  await page.screenshot({ path: test.info().outputPath("aidt-personal-checkpoint-receipt.png"), fullPage: true });
  await page.reload();
  await expect(page.getByTestId("aidt-card-artifacts")).toHaveCount(0);
  await page.getByRole("link", { name: "返回对话", exact: true }).click();
  await expect(page.getByTestId("copilotkit-v2-input")).toBeVisible();
  await openOutcome(page);
  await expect(page.getByTestId("aidt-stage-output").getByRole("textbox")).toHaveCount(0);
  await openPersonalCheckpoints(page);
  const restoredCheckpointDetails = page.getByTestId("aidt-checkpoint-details");
  // Resolving the authenticated thread deliberately remounts scope-bound UI.
  // Open after its server read settles, so an early click cannot hit the old scope.
  await expect(restoredCheckpointDetails.locator("summary")).toContainText("1 份服务器保存稿");
  await openPersonalCheckpoints(page);
  const checkpointSelect = page.getByTestId("aidt-checkpoint-select");
  await expect(checkpointSelect).toBeVisible();
  await checkpointSelect.selectOption(JSON.stringify([checkpointArtifactId, checkpointSource.data.immutableRevision]));
  await page.getByTestId("aidt-checkpoint-restore").click();
  await page.getByTestId("aidt-checkpoint-restore-confirm-apply").click();
  await expect(page.getByTestId("aidt-checkpoint-restore-notice")).toContainText("尚未同步给小组");
  await openOutcome(page);
  await expect(page.getByTestId("aidt-stage-output")).not.toContainText("本页草稿：改善校园午餐排队");
  await closeTools(page);
  await selectHistoryStage(page, 2);
  await openAssistant(page);
  await expect(page.getByTestId("aidt-step-skill")).toContainText("共情用户");
  await expect.poll(() => new URL(page.url()).searchParams.get("thread")).not.toBe(threadId);
  await openGuidance(page);
  await page.screenshot({ path: test.info().outputPath("aidt-teaching-step-2-start.png"), fullPage: true });
  await openMaterials(page);
  await expect(page.getByTestId("aidt-stage-bridge")).toContainText("工作坊主题命题");
  await page.getByTestId("aidt-stage-bridge").locator("summary").click();
  await expect(page.getByTestId("aidt-stage-bridge")).not.toContainText("本页草稿：改善校园午餐排队");
  await page.screenshot({ path: test.info().outputPath("aidt-ui-v3-bridge.png"), fullPage: true });
  await page.setViewportSize({ width: 375, height: 900 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: test.info().outputPath("aidt-ui-v3-mobile.png"), fullPage: true });
  await page.setViewportSize({ width: 1280, height: 900 });
  await closeTools(page);
  const empathyThreadId = new URL(page.url()).searchParams.get("thread")!;
  expect(empathyThreadId).toBeTruthy();
  // Server read-back confirms actual, different skills mounted on separate durable threads.
  const skills = await api(page, `/skills?orgId=${FULLSTACK_E2E.orgId}&entry=library`);
  const catalog = skills.data.items;
  const understandSkill = catalog.find((it: { platformStableName: string }) => it.platformStableName === "aidt-understand");
  const empathySkill = catalog.find((it: { platformStableName: string }) => it.platformStableName === "aidt-empathize");
  const firstMounts = await api(page, `/threads/${threadId}/skill-deviations?projectId=${projectId}`);
  const secondMounts = await api(page, `/threads/${empathyThreadId}/skill-deviations?projectId=${projectId}`);
  expect(firstMounts.data.temporary).toContainEqual(expect.objectContaining({ skillId: understandSkill.skillId, removedAt: null }));
  const nativeMounts = await api(page, `/threads/${nativeProblemThread}/skill-deviations?projectId=${projectId}`);
  expect(nativeMounts.data.temporary).toContainEqual(expect.objectContaining({ skillId: understandSkill.skillId, removedAt: null }));
  expect(nativeProblemThread).not.toBe(threadId);
  expect(secondMounts.data.temporary).toContainEqual(expect.objectContaining({ skillId: empathySkill.skillId, removedAt: null }));
  const stageThreads = new Set([threadId, empathyThreadId]);
  for (const [number, stableName] of [[3, "aidt-define"], [4, "aidt-ideate"], [5, "aidt-prototype"], [6, "aidt-iterate"]] as const) {
    const skill = catalog.find((it: { platformStableName: string }) => it.platformStableName === stableName);
    await selectHistoryStage(page, number);
    await openAssistant(page);
    await expect(page.getByTestId("aidt-step-skill")).toHaveText(skill.name);
    const currentThread = new URL(page.url()).searchParams.get("thread")!;
    expect(currentThread).toBeTruthy();
    expect(stageThreads.has(currentThread)).toBe(false);
    stageThreads.add(currentThread);
    const mounted = await api(page, `/threads/${currentThread}/skill-deviations?projectId=${projectId}`);
    expect(mounted.data.temporary).toContainEqual(expect.objectContaining({ skillId: skill.skillId, removedAt: null }));
    await expect(page.getByTestId("copilotkit-v2-thread-sidebar")).toHaveCount(0);
    await openGuidance(page);
    await page.screenshot({ path: test.info().outputPath(`aidt-teaching-step-${number}-start.png`), fullPage: true });
    if (number === 4) {
      await openOutcome(page);
      await page.getByLabel("候选1名称", { exact: true }).fill("错峰取餐界面");
      await page.getByLabel("候选1核心说明", { exact: true }).fill("向学生展示取餐时间窗口。用静态界面先讨论是否容易理解。");
      await page.getByLabel("候选1参考图", { exact: true }).setInputFiles({ name: "ui-reference.webp", mimeType: "image/webp", buffer: await readFile(resolve(dirname(test.info().file), "../../home/assets/img/aidt-cocreation-640.webp")) });
      await expect(page.getByAltText("候选1参考图（未上传）")).toBeVisible();
      await expect(page.getByLabel("候选1名称", { exact: true })).toHaveValue("错峰取餐界面");
      await page.getByTestId("aidt-tool-panel").evaluate((element) => { element.scrollTop = 0; });
      await page.screenshot({ path: test.info().outputPath("aidt-ui-v2-idea-sheet.png"), fullPage: true });
      const noIdeaSave = await api(page, `/chat/threads/${currentThread}/messages?limit=100`);
      expect(noIdeaSave.data.messages).toHaveLength(0);
      await closeTools(page);
    }

  }
  expect(stageThreads.size).toBe(6);
  await openOutcome(page);
  // Historical Chat threads and private drafts leave the workshop gate locked.
  await page.getByRole("link", { name: "预览小组报告", exact: true }).click();
  await expect(page.getByText("请先确认第 1 步「理解与提出问题」的成果。")).toBeVisible();
  await expect(page.getByTestId("aidt-report-preview")).toHaveCount(0);
  await page.goBack();
  await expect(page.getByTestId("aidt-workspace")).toBeVisible();

  await selectHistoryStage(page, 2);
  await openAssistant(page);
  await expect(page.getByTestId("aidt-step-skill")).toContainText("共情用户");
  await page.reload();
  await expect(page.getByTestId("aidt-step-skill")).toContainText("共情用户");
  await expect.poll(() => new URL(page.url()).searchParams.get("thread")).toBe(empathyThreadId);
  await selectHistoryStage(page, 1);
  await openAssistant(page);
  await expect(page.getByTestId("aidt-step-skill")).toContainText("理解与提出问题");
  await expect.poll(() => new URL(page.url()).searchParams.get("thread")).toBe(threadId);
  await expect(page.getByText(prompt, { exact: true }).first()).toBeVisible();
  await selectHistoryStage(page, 2);
  await openAssistant(page);
  await expect(page.getByTestId("aidt-step-skill")).toContainText("共情用户");
  await openStageTools(page);
  await page.getByRole("menuitem", { name: "个人录音笔记", exact: true }).click();
  await expect(page.getByTestId("rec-history-page")).toBeVisible();
  await expect(page.getByTestId("aidt-native-chat")).toBeAttached();
  await page.screenshot({ path: test.info().outputPath("aidt-teaching-recording-panel.png"), fullPage: true });
  // This checks reuse and real reads only: no actual microphone or real ASR claim.
  const transcript = await api(page, "/recording/realtime-asr/sessions", "POST", { name: "AIDT self reflection", tags: [] });
  expect(transcript.status).toBeLessThan(300);
  const resourceId = transcript.data.sessionId;
  const linked = await api(page, `/projects/${projectId}/resources`, "POST", { projectId, kind: "personal_transcription", resourceId });
  expect(linked.status, JSON.stringify(linked.data)).toBeLessThan(300);
  const listed = await api(page, `/projects/${projectId}/resources`);
  expect(listed.data.items).toContainEqual(expect.objectContaining({ id: resourceId, kind: "personal_transcription" }));
  await page.goto(`${base}step=2&tool=transcript&history=1`);
  const linkedTranscript = page.getByTestId(`project-resource-${resourceId}`);
  await expect(linkedTranscript).toBeVisible();
  await expect(linkedTranscript).toHaveText("AIDT self reflection");
  // A visible Inspector must keep native resources readable inside its actual width,
  // even on a wide desktop viewport. Viewport-based three-column grids crushed titles.
  const resourceList = page.getByTestId("project-resources-list");
  expect(await resourceList.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
  const titleBox = await linkedTranscript.boundingBox();
  const listBox = await resourceList.boundingBox();
  expect(await linkedTranscript.evaluate(node => ({
    horizontalClipped: node.scrollWidth > node.clientWidth,
    verticalClipped: node.scrollHeight > node.clientHeight,
  }))).toEqual({ horizontalClipped: false, verticalClipped: false });
  expect(titleBox!.x).toBeGreaterThanOrEqual(listBox!.x);
  expect(titleBox!.x + titleBox!.width).toBeLessThanOrEqual(listBox!.x + listBox!.width + 1);
  await page.screenshot({ path: test.info().outputPath("aidt-native-project-resources.png"), fullPage: true });
  // Show failed reads as failures: browser transport fault, actual API data above remained real.
  await page.route(`**/projects/${projectId}/resources`, (route) => route.abort());
  await page.goto(`${base}step=5&tool=design&resource=missing&history=1`);
  await expect(page.getByTestId("aidt-resource-error")).toBeVisible();
  await page.unroute(`**/projects/${projectId}/resources`);
  // Round10: actual two-person group collaboration, with a separate browser/session.
  const memberAdded = await api(page, `/projects/${projectId}/collaborators`, "POST", { projectId, userId: FULLSTACK_E2E.memberUserId, role: "collaborator" });
  expect(memberAdded.status, JSON.stringify(memberAdded.data)).toBeLessThan(300);
  await page.goto(`/aidt/${projectId}`);
  await page.getByTestId("aidt-project-settings").click();
  const groupMembers = page.getByTestId("aidt-settings-dialog").getByTestId("aidt-group-members");
  await expect(groupMembers.getByTestId(`project-collaborator-${FULLSTACK_E2E.memberUserId}`)).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("aidt-group-members.png"), fullPage: true });
  await page.getByTestId("aidt-settings-dialog").getByTestId("dialog-close").click();
  const secondContext = await browser.newContext({ baseURL: new URL(page.url()).origin, locale: "zh-CN" });
  try {
    const second = await secondContext.newPage();
    await login(second, true);
    await second.goto(`${base}step=1&history=1`);
    await openAssistant(second);
    await expect(second.getByTestId("aidt-step-skill")).toContainText("理解与提出问题");
    await expect.poll(() => new URL(second.url()).searchParams.get("thread")).toBe(threadId);
    await expect(second.getByText(prompt, { exact: true }).first()).toBeVisible();
    const memberCheckpointList = await api(second, `/chat/threads/${threadId}/artifacts?projectId=${projectId}`);
    expect(memberCheckpointList.status).toBe(200);
    expect(memberCheckpointList.data.items.some((item: { artifactId: string }) => item.artifactId === checkpointArtifactId)).toBe(false);
    const memberCheckpointSource = await api(second, `/chat/threads/${threadId}/artifacts/${checkpointArtifactId}/source?projectId=${projectId}`);
    expect([403, 404]).toContain(memberCheckpointSource.status);
    const studentMessage = "本地测试消息：组员共同讨论。仅验证共享保存，不作为真实研究证据。";
    await sendViaWorkbench(second, studentMessage);
    await expect.poll(async () => {
      const out = await api(second, `/chat/threads/${threadId}/messages?limit=100`);
      return out.data.messages.some((m: PersistedMessage & { authorId: string }) => m.authorKind === "human" && m.authorId === FULLSTACK_E2E.memberUserId && m.text === studentMessage);
    }).toBe(true);
    await page.goto(`${base}step=1&history=1`);
    await openAssistant(page);
    await expect(page.getByText(studentMessage, { exact: true }).first()).toBeVisible();
    await page.screenshot({ path: test.info().outputPath("aidt-group-shared-chat.png"), fullPage: true });
    await page.setViewportSize({ width: 375, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: test.info().outputPath("aidt-group-mobile.png"), fullPage: true });
    await page.setViewportSize({ width: 1280, height: 900 });
    // A second group uses a distinct real project permission container.
    await page.goto("/aidt");
    await page.getByTestId("aidt-new").click();
    await page.getByTestId("project-new-name").fill("另一组 · 独立空间");
    await page.getByTestId("project-new-create").click();
    await expect(page).toHaveURL(/\/aidt\/[^/?]+$/);
    const otherGroupUrl = page.url();
    await second.goto(otherGroupUrl);
    await expect(second.getByTestId("aidt-access-denied")).toBeVisible();
    // The teacher/operator's private conversation must not become group consensus.
    const createdPrivate = await api(page, chat.operations.mutateThread.path, "POST", { op: "create", projectId, threadId: null, groupId: null, title: "个人思考·不要共享", visibilityScope: "private", expectedVersion: null, reason: null });
    expect(createdPrivate.status, JSON.stringify(createdPrivate.data)).toBeLessThan(300);
    const privateId = createdPrivate.data.threadId;
    const before = await api(page, `/threads/${privateId}/skill-deviations?projectId=${projectId}`);
    const mounted = await api(page, skillContracts.operations.mountSkillToThread.path.replace(":threadId", privateId), "POST", { threadId: privateId, skillIds: [understandSkill.skillId], expectedVersion: before.data.version });
    expect(mounted.status, JSON.stringify(mounted.data)).toBeLessThan(300);
    await page.goto(`${base}step=1&thread=${privateId}&history=1`);
    await openAssistant(page, true);
    await expect(page.getByTestId("aidt-chat-error")).toContainText("个人范围");
    const privateRead = await api(second, `/chat/threads/${privateId}?projectId=${projectId}`);
    expect([403, 404]).toContain(privateRead.status);
    // Two first-open requests can create two native threads: surface a choice, never silently merge.
    const duplicate = await api(page, chat.operations.mutateThread.path, "POST", { op: "create", projectId, threadId: null, groupId: null, title: "同组并发创建的第二条", visibilityScope: "plenary", expectedVersion: null, reason: null });
    expect(duplicate.status).toBeLessThan(300);
    const duplicateId = duplicate.data.threadId;
    const duplicateBefore = await api(page, `/threads/${duplicateId}/skill-deviations?projectId=${projectId}`);
    const duplicateMount = await api(page, skillContracts.operations.mountSkillToThread.path.replace(":threadId", duplicateId), "POST", { threadId: duplicateId, skillIds: [understandSkill.skillId], expectedVersion: duplicateBefore.data.version });
    expect(duplicateMount.status).toBeLessThan(300);
    await page.goto(`${base}step=1&history=1`);
    await openAssistant(page, true);
    await expect(page.getByTestId("aidt-chat-error")).toContainText("多个本步对话");
    await expect(page.getByRole("link", { name: /继续这条对话/ })).toHaveCount(2);
    await page.screenshot({ path: test.info().outputPath("aidt-group-conflict.png"), fullPage: true });
  } finally { await secondContext.close(); }
  // Fixture-only membership removal restores the original nonmember counterproof below.
  const removed = await api(page, `/projects/${projectId}/collaborators/${FULLSTACK_E2E.memberUserId}`, "DELETE");
  expect(removed.status, JSON.stringify(removed.data)).toBeLessThan(300);
  const archived = await api(page, `/projects/${projectId}/archive`, "POST", { projectId });
  expect(archived.status, JSON.stringify(archived.data)).toBeLessThan(300);
  await page.goto(`${base}step=2&tool=record&history=1`);
  await expect(page.getByTestId("aidt-readonly")).toBeVisible();
  await expect(page.getByTestId("rec-history-page")).toHaveCount(0);
  await page.context().clearCookies();
  await page.evaluate(() => localStorage.clear());
  await login(page, true);
  await page.goto(`${base}step=1&history=1`);
  await expect(page.getByTestId("aidt-access-denied")).toBeVisible();
  await expect(page.getByTestId("aidt-workspace")).toHaveCount(0);
});


test("AIDT first step starts in native Chat and hands a confirmed issue and reflection to interviews", async ({ page: guidePage }) => {
  let page = guidePage;
  test.skip(!isAidtModuleEnabled(), "Run with the explicit AIDT full-stack configuration.");
  test.setTimeout(210_000);
  await login(page);
  await page.getByTestId("rail-aidt").click();
  await expect(page.getByRole("heading", { name: "小组与项目工作台" })).toBeVisible();
  const logo = page.getByAltText("中国传媒大学设计思维学院");
  await expect(logo).toBeVisible();
  await expect.poll(() => logo.evaluate((element: HTMLImageElement) => element.naturalWidth)).toBeGreaterThan(0);
  await page.screenshot({ path: test.info().outputPath("aidt-home.png"), fullPage: true });

  await page.getByTestId("aidt-new").click();
  await page.getByTestId("project-new-name").fill(`第一步界面验收 ${randomUUID().slice(0, 8)}`);
  await page.getByTestId("project-new-create").click();
  await expect(page).toHaveURL(/\/aidt\/[^/?]+$/);
  const projectId = new URL(page.url()).pathname.split("/").pop()!;
  const stagePath = `/projects/${projectId}/aidt/stages`;
  await page.getByTestId("aidt-step-1").click();
  await expect(page.getByTestId("aidt-problem-directory")).toBeVisible();
  await expect(page.getByTestId("copilotkit-v2-input")).toHaveCount(0);
  const problemTitle = "校园奶茶新品";
  await (await createProblem(page, problemTitle)).click();
  await expect(page).toHaveURL(/step=1.*entity=/);
  const problemId = new URL(page.url()).searchParams.get("entity")!;
  await expect.poll(() => new URL(page.url()).searchParams.get("thread")).toMatch(/^thr_aidt_/);
  const problemThread = new URL(page.url()).searchParams.get("thread")!;
  await expect(page.getByTestId("aidt-stage-navigation")).toHaveCount(0);
  await expect(logo).toHaveCount(0);
  const openCardTools = async (card: Page) => {
    const opened = card.waitForEvent("popup");
    await card.getByLabel("讨论选项").click();
    await card.getByRole("link", { name: /工具与历史对话/ }).click();
    const tools = await opened;
    await expect(tools.getByRole("link", { name: "返回卡片引导" })).toBeVisible();
    await expect(tools).toHaveURL(/history=1/);
    expect(new URL(tools.url()).searchParams.get("entity")).toBe(new URL(card.url()).searchParams.get("entity"));
    return tools;
  };
  await expect(page.getByTestId("aidt-guide-transcript")).toContainText("你们想研究哪一类人");
  await expect(page.getByTestId("aidt-guide-confirm")).toHaveCount(0);
  page = await openCardTools(guidePage);
  await expect(page.getByRole("button", { name: "确认本轮成果并保存" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "继续第2步" })).toHaveCount(0);
  const composer = () => page.getByTestId("copilotkit-v2-input");
  const fillField = () => page.getByRole("button", { name: "填写当前项", exact: true });
  const intake = (stageId: 1 | 2, entityId: string) => api(page, `${stagePath}/${stageId}/entities/${entityId}/intake`);
  const expectField = async (stageId: 1 | 2, entityId: string, id: string, label: string) => {
    await expect.poll(() => intake(stageId, entityId)).toMatchObject({
      status: 200, data: { phase: "collecting", nextField: { id, label } },
    });
    await expect(page.getByText(`当前输入 · ${label}`, { exact: true })).toBeVisible();
  };
  const prepareField = async (label: string) => {
    await fillField().click();
    await expect(composer()).toHaveValue(`${label}：`);
  };
  await expectField(1, problemId, "people", "目标用户");
  const beforeFill = await intake(1, problemId);
  await prepareField("目标用户");
  expect(await intake(1, problemId)).toEqual(beforeFill);
  await composer().clear();
  await page.screenshot({ path: test.info().outputPath("aidt-first-answer.png"), fullPage: true });

  const initial = problemInitial;
  const confirmed = problemRevision;
  const runInChat = async (text: string, scope = { stageId: 1, entityId: problemId, threadId: problemThread }) => {
    const request = await sendViaWorkbench(page, text);
    const selector = AidtContextSelector.parse(request.postDataJSON().forwardedProps?.aidtContext);
    expect(selector).toMatchObject({ projectId, stageId: scope.stageId, entityId: scope.entityId });
    await expect.poll(async () => {
      const reply = await api(page, `/chat/threads/${scope.threadId}/messages?limit=100`);
      const rows: PersistedMessage[] = reply.data.messages;
      const human = rows.find(row => row.authorKind === "human" && row.text === text);
      return Boolean(human?.agentRunId && rows.some(row => row.authorKind === "agent" && row.agentRunId === human.agentRunId));
    }, { timeout: 60_000 }).toBe(true);
    const response = await request.response();
    expect(response?.ok()).toBe(true);
    expect(await response!.finished()).toBeNull();
    await expect(page.getByTestId("copilotkit-v2-send")).not.toHaveAttribute("title", /停止/);
    return selector;
  };
  await runInChat("你好");
  await expect(page.getByRole("heading", { name: "问题方向卡", exact: true })).toHaveCount(0);
  await expectField(1, problemId, "people", "目标用户");
  await runInChat("目标用户：午休时间有限的大学生");
  await expectField(1, problemId, "scene", "具体场景");
  await prepareField("具体场景");
  await runInChat("具体场景：午饭高峰时在校园食堂看见奶茶新品菜单");
  await expectField(1, problemId, "initial", "遇到的问题");
  await page.reload();
  await expectField(1, problemId, "initial", "遇到的问题");
  await prepareField("遇到的问题");
  await runInChat(`遇到的问题：${initial}`);
  await expectField(1, problemId, "whyWorthStudying", "选题理由");
  await runInChat("选题理由：了解买奶茶是否占用午休时间");
  await expectField(1, problemId, "sourceDetails", "问题来源");
  await runInChat("问题来源：两位同学看菜单后离开");
  await expect.poll(() => intake(1, problemId)).toMatchObject({ status: 200, data: { phase: "reviewing", nextField: null } });
  await expect(fillField()).toHaveCount(0);
  await expect(page.getByRole("button", { name: "确认本轮成果并保存" })).toHaveCount(0);
  const savedProblem = async () => {
    const stage = await api(page, stagePath + "/1");
    return JSON.parse(stage.data.stage.content.draft.fields["problemDraft:" + problemId] ?? "{}");
  };
  await runInChat(initial);
  await expect.poll(savedProblem).toMatchObject({ initial });
  await runInChat(problemDiscussion);
  await expect.poll(savedProblem).toMatchObject({ rewrittenTheme: confirmed, sourceDetails: "两位同学看菜单后离开" });
  await expect(page.getByRole("heading", { name: "问题方向卡", exact: true })).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId("aidt-round-completion")).toContainText(confirmed);
  await expect(page.getByRole("button", { name: "确认本轮成果并保存" })).toHaveCount(0);
  await page.close();
  page = guidePage;
  await page.reload();
  await confirmBrowserGuideFields(page, [
    ["目标用户", "午休时间有限的大学生"], ["具体场景", "午饭高峰时在校园食堂看见奶茶新品菜单"],
    ["遇到的问题", initial], ["选题理由", "了解买奶茶是否占用午休时间"], ["问题来源", "亲自观察"],
    ["来源描述", "两位同学看菜单后离开"],
  ]);
  await expect(page.getByTestId("aidt-stage-output")).toHaveCount(0);
  await page.getByTestId("aidt-guide-confirm").click();
  const output = page.getByTestId("aidt-stage-output");
  await expect(output.getByRole("heading", { name: "问题方向卡" })).toBeVisible();
  await expect(output.getByRole("button", { name: "导出 PDF / 打印", exact: true })).toBeVisible();
  const next = page.getByTestId("aidt-stage-next");
  await expect(next).toBeVisible();
  await expect.poll(() => intake(1, problemId)).toMatchObject({ status: 200, data: { phase: "confirmed", nextField: null } });
  const stored = await api(page, `${stagePath}/1`);
  expect(stored.status).toBe(200);
  const stage1Fields = stored.data.stage.content.draft.fields;
  expect(stage1Fields.problemHandoffEntity).toBe(problemId);
  expect(JSON.parse(stage1Fields["problemDraft:" + problemId])).toMatchObject({
    people: "午休时间有限的大学生", scene: "午饭高峰时在校园食堂看见奶茶新品菜单",
    initial, rewrittenTheme: confirmed, problemReflectionConfirmed: "true",
    sourceUncertainty: "离开的原因仍待核实",
  });
  await page.screenshot({ path: test.info().outputPath("aidt-first-confirmed.png"), fullPage: true });

  await next.click();
  await expect(page).toHaveURL(/step=2/);
  const directory = new URL(page.url()).searchParams;
  expect(directory.get("problemEntity")).toBe(problemId);
  expect(directory.get("problemRevision")).toBe(String(stored.data.stage.revision));
  await expect(page.getByTestId("aidt-step-entity-directory")).toBeVisible();
  await expect(page.getByTestId("copilotkit-v2-input")).toHaveCount(0);
  await page.getByTestId("aidt-new-entity-card").click();
  await page.getByRole("button", { name: "创建访谈" }).click();
  await expect.poll(() => new URL(page.url()).searchParams.get("thread")).toMatch(/^thr_aidt_/);
  const storedInterview = await api(page, `${stagePath}/2`);
  expect(storedInterview.status).toBe(200);
  const interviewFields: Record<string, string> = storedInterview.data.stage.content.draft.fields;
  const records = Object.entries(interviewFields).filter(([key]) => key.startsWith("interviewRecord:"));
  expect(records).toHaveLength(1);
  const [key, content] = records[0]!;
  const interviewId = key.slice("interviewRecord:".length);
  expect(JSON.parse(content)).toMatchObject({
    id: interviewId, problemEntityId: problemId, topicRevision: stored.data.stage.revision, topic: confirmed,
  });
  expect(new URL(page.url()).searchParams.get("entity")).toBe(interviewId);
  await expect(page).toHaveURL(/step=2.*entity=/);
  await expect.poll(() => new URL(page.url()).searchParams.get("thread")).toMatch(/^thr_aidt_/);
  const interviewThread = new URL(page.url()).searchParams.get("thread")!;
  expect(interviewThread).not.toBe(problemThread);
  await expect(guidePage.getByTestId("aidt-guide-transcript")).toContainText("你们要访问什么角色");
  await expect(page.getByRole("link", { name: /工具与历史对话/ })).toHaveCount(0);
  await sendGuideMessage(page, "午休时去食堂饮品窗口的学生");
  await sendGuideMessage(page, "了解学生在菜单前需要哪些信息");
  const interviewQuestions = "1、你上次选新品时看了哪些信息？\n2、哪一条信息影响了决定？";
  await sendGuideMessage(page, interviewQuestions);
  await sendGuideMessage(page, "就用这两题");
  await expect.poll(async () => {
    const saved = await api(page, stagePath + "/2");
    return JSON.parse(saved.data.stage.content.draft.fields[key]);
  }).toMatchObject({ problemEntityId: problemId, topicRevision: stored.data.stage.revision, adopted: interviewQuestions, guideConfirmed: true });
  await expect(page.getByTestId("aidt-approved-outline")).toContainText("哪一条信息影响了决定？");
  const projectStages = await api(page, stagePath);
  expect(projectStages.status).toBe(200);
  expect(projectStages.data.items).toContainEqual(expect.objectContaining({ stageId: 3, unlocked: false }));
  await page.screenshot({ path: test.info().outputPath("aidt-interview-handoff.png"), fullPage: true });
  await page.getByRole("link", { name: "返回访谈列表" }).click();
  await expect(page.getByTestId("aidt-step-entity-directory")).toBeVisible();
  const back = new URL(page.url()).searchParams;
  expect(back.get("problemEntity")).toBe(problemId);
  expect(back.get("problemRevision")).toBe(String(stored.data.stage.revision));
  expect(back.has("entity")).toBe(false);
});

test("AIDT Step 7 opens after six confirmed stages and persists the reviewed Markdown report", async ({ page }, info) => {
  test.skip(!isAidtModuleEnabled(), "Run with the explicit AIDT full-stack configuration.");
  test.setTimeout(120_000);
  await login(page);
  await page.getByTestId("rail-aidt").click();
  await page.getByTestId("aidt-new").click();
  await page.getByTestId("project-new-name").fill(`七步报告验收 ${randomUUID().slice(0, 8)}`);
  await page.getByTestId("project-new-create").click();
  await expect(page).toHaveURL(/\/aidt\/[^/?]+$/);
  const overview = page.url();
  const projectId = new URL(overview).pathname.split("/").pop()!;
  const stagePath = `/projects/${projectId}/aidt/stages`;
  const reportCard = page.getByTestId("aidt-step-7");
  const reportLink = page.getByRole("link", { name: "打开项目报告" });
  await expect(reportCard).toContainText("待前六步全部确认后解锁");
  await expect(reportLink).toHaveCount(0);

  // The six legacy snapshots represent a group resuming at the report step after migration.
  const snapshots: Record<string, string>[] = [
    { rewrittenTheme: "学生如何安排午间用餐？" },
    { interviewObject: "食堂值班经理" },
    { hmw: "如何帮助学生辨认可领取的餐品？" },
    { chosenIdea: "错峰取餐界面" },
    { prototypeDesign: "以静态界面展示可取餐时间" },
    { reflection: "还需要在真实午饭高峰中复测。" },
  ];
  const confirmedSources: { stageId: number; revision: number }[] = [];
  for (const [index, snapshot] of snapshots.entries()) {
    const stageId = index + 1;
    const sourceStageRevisions = confirmedSources.slice(-1);
    const draft = { fields: { ...snapshot }, ideas: [], selectedIdeaId: "" };
    const stage = await seedLegacyStage(page, projectId, stageId, draft, sourceStageRevisions);
    confirmedSources.push({ stageId, revision: stage.revision });
    if (stageId === 5) {
      await page.reload();
      await expect(page.getByTestId("aidt-stage-save-5")).toHaveAttribute("data-completed", "true");
      await expect(reportLink).toHaveCount(0);
    }
  }

  await page.reload();
  await expect(reportLink).toBeVisible();
  await reportLink.click();
  await expect(page.getByTestId("aidt-step-entity-directory")).toBeVisible();
  await page.getByRole("link", { name: "打开小组研究报告" }).click();
  await expect(page.getByTestId("aidt-guide-transcript")).toContainText("小组研究报告");
  await expect(page.getByTestId("aidt-report-preview")).toHaveCount(0);
  await confirmBrowserGuideFields(page, [
    ["团队分工", "小组记录员整理材料，组员共同核对。"], ["实施进展", "已制作静态方案并讨论测试记录。"],
    ["成效证据", "尚待真实午间复测。"], ["团队反思", "下轮应当记录取餐时间。"],
  ]);
  const afterGuide = (await api(page, `${stagePath}/6`)).data.stage.revision as number;
  confirmedSources[5] = { stageId: 6, revision: afterGuide };
  const reviewText = "下轮应当记录取餐时间。";
  const summary = page.getByTestId("aidt-guide-transcript");
  await expect(summary).toContainText(reviewText);
  const preConfirmation = await api(page, stagePath + "/6");
  expect(preConfirmation.data.stage.content.reports?.["group-report"]?.confirmedAtRevision).toBeFalsy();
  await page.getByTestId("aidt-guide-confirm").click();
  const preview = page.getByTestId("aidt-report-preview");
  await expect(preview.getByTestId("aidt-report-save-state")).toContainText(new RegExp(`已确认.*V${afterGuide + 2}`));
  await expect(preview.getByLabel("报告正文")).toContainText(reviewText);
  await expect(preview.getByLabel("报告正文")).toContainText("团队反思");

  const persisted = await api(page, `${stagePath}/6`);
  expect(persisted.status).toBe(200);
  expect(persisted.data.stage.content.reports["group-report"]).toMatchObject({
    markdown: expect.stringContaining(reviewText), sourceStageRevisions: confirmedSources, confirmedAtRevision: afterGuide + 2,
  });
  expect(persisted.data.stage.content.draft.fields.reflection).toBe(snapshots[5]!.reflection);

  const opened = page.waitForEvent("popup");
  await page.getByLabel("讨论选项").click();
    await page.getByRole("link", { name: /工具与历史对话/ }).click();
  const toolsPage = await opened;
  const actions = toolsPage.getByTestId("aidt-report-chat-actions");
  await actions.getByRole("button", { name: "编辑 Markdown" }).click();
  const editor = actions.getByRole("textbox", { name: "报告 Markdown 正文" });
  const markdown = await editor.inputValue();
  expect(markdown).toContain(reviewText);
  const edited = "本组将在真实午饭高峰中复测。";
  await editor.fill(markdown + "\n\n" + edited);
  await actions.getByRole("button", { name: "保存报告草稿" }).click();
  await expect.poll(async () => {
    const stage = (await api(toolsPage, stagePath + "/6")).data.stage;
    return stage.content.reports["group-report"];
  }).toMatchObject({ markdown: expect.stringContaining(edited) });
  await actions.getByRole("button", { name: "确认小组报告", exact: true }).click();
  const editedRevision = afterGuide + 4;
  await expect(actions).toContainText("小组报告已确认 · V" + editedRevision);
  await toolsPage.close();
  await page.reload();
  await expect(preview.getByLabel("报告正文")).toContainText(edited);
  await expect(preview.getByTestId("aidt-report-save-state")).toContainText("已确认 · V" + editedRevision);

  await observeAidtNativePrint(page, true, "research-print-pages");
  const versions = page.getByTestId("aidt-report-versions");
  if (await versions.getAttribute("open") === null) await versions.locator(":scope > summary").click();
  await versions.getByRole("button", { name: `打印 V${editedRevision} PDF`, exact: true }).click();
  const printPreview = page.getByRole("dialog", { name: "打印预览", exact: true });
  const printContent = printPreview.getByTestId("research-print-pages").contentFrame().getByLabel("打印正文");
  await expect(printContent.getByRole("heading", { name: "学生设计思维项目报告", exact: true })).toBeAttached();
  await expect(printContent).toContainText(edited);
  await printPreview.getByTestId("research-print-confirm").click();
  await expect.poll(() => readAidtNativePrints(page)).toContainEqual(expect.objectContaining({
    event: "beforeprint", text: expect.stringContaining(edited),
  }));
  const [printDocument] = await readAidtNativePrints(page);
  expect(printDocument?.printableHtml).toBeTruthy();
  for (const chapter of ["项目背景", "团队介绍", "用户与问题", "项目过程", "成果与影响", "团队反思"]) {
    expect(printDocument?.text).toContain(chapter);
  }
  // Generate PDF bytes from the exact document captured during the product print event.
  const printed = await page.context().newPage();
  try {
    await printed.setContent(printDocument!.printableHtml!, { waitUntil: "load" });
    await printed.evaluate(async () => { await document.fonts.ready; });
    const path = info.outputPath("confirmed-step-7-report.pdf");
    const pdf = await PDFDocument.load(await printed.pdf({ path, format: "A4", preferCSSPageSize: true, printBackground: true }));
    expect(pdf.getPageCount()).toBeGreaterThan(0);
    for (const { width, height } of pdf.getPages().map(sheet => sheet.getSize())) {
      expect(Math.abs(width - 595.28)).toBeLessThan(2);
      expect(Math.abs(height - 841.89)).toBeLessThan(2);
    }
    await info.attach("confirmed-step-7-report", { path, contentType: "application/pdf" });
  } finally {
    await printed.close();
  }
  if (await printPreview.isVisible()) await printPreview.getByTestId("research-print-cancel").click();
  await page.screenshot({ path: test.info().outputPath("aidt-report-confirmed.png"), fullPage: true });
  await page.getByRole("link", { name: /工作坊总览|项目总览/ }).first().click();
  await expect(page).toHaveURL(overview);
  await expect(reportCard).toContainText("已确认");
  await page.reload();
  await expect(reportCard).toContainText("已确认");
});

test("AIDT guided fields preserve their review, form a direction card and unlock the next step", async ({ page }) => {
  test.skip(!isAidtModuleEnabled(), "Run in the AIDT full-stack lane.");
  test.setTimeout(180_000);
  await login(page);
  await page.goto("/aidt");
  await page.getByTestId("aidt-new").click();
  await page.getByTestId("project-new-name").fill("逐项确认 " + randomUUID().slice(0, 8));
  await page.getByTestId("project-new-create").click();
  await expect(page.getByTestId("aidt-step-2")).toHaveAttribute("aria-disabled", "true");
  await page.getByTestId("aidt-step-1").click();
  await (await createProblem(page, "图书馆预约取书")).click();
  const transcript = page.getByTestId("aidt-guide-transcript");
  const confirm = page.getByTestId("aidt-guide-confirm");
  await expect(transcript).toContainText("你们想研究哪一类人");
  await expect(confirm).toHaveCount(0);
  await expect(page.getByRole("button", { name: "提交本项" })).toHaveCount(0);
  await sendGuideMessage(page, "你能举例解释一下目标用户吗？");
  await expect(confirm).toHaveCount(0);
  await sendGuideMessage(page, "第一次到馆领取预约书的新生");
  await sendGuideMessage(page, "我改一下，目标用户是第一次到馆领取预约书的新生和转学生");
  await page.reload();
  await expect(transcript).toContainText("新生和转学生");
  for (const answer of [
    "借阅大厅的预约架前", "新生怎样找到预约书所在的书架？", "了解现场标识和取书耗时之间的关系",
    "我们的猜测", "这是小组提出的假设，仍待访谈核实。",
  ]) await sendGuideMessage(page, answer);
  await expect(confirm).toBeEnabled();
  await expect(page.getByRole("heading", { name: "问题方向卡", exact: true })).toHaveCount(0);
  await confirm.click();
  await expect(page.getByTestId("aidt-stage-output").getByRole("heading", { name: "问题方向卡" })).toBeVisible();
  await page.reload();
  const output = page.getByTestId("aidt-stage-output");
  const card = output.locator("article");
  await expect(card).toContainText("第一次到馆领取预约书的新生和转学生");
  await output.getByRole("button", { name: "编辑", exact: true }).click();
  const editor = page.getByRole("dialog", { name: "问题方向卡" });
  const editedReason = "核实新生取书时最常需要哪种现场提示。";
  await editor.getByRole("textbox", { name: "为什么值得研究" }).fill(editedReason);
  await editor.getByRole("button", { name: "保存编辑" }).click();
  await expect(editor).toBeHidden();
  await page.reload();
  await expect(card).toContainText(editedReason);
  await output.getByRole("button", { name: "放大" }).click();
  const headingHeight = () => editor.getByRole("heading", { name: "问题方向卡" }).last().evaluate(node => {
    const range = document.createRange();
    range.selectNodeContents(node);
    return range.getBoundingClientRect().height;
  });
  const initialHeight = await headingHeight();
  await editor.getByRole("combobox", { name: "缩放" }).selectOption("150");
  await expect.poll(headingHeight).toBeGreaterThan(initialHeight * 1.4);
  await expect(editor.locator("article")).toContainText(editedReason);
  await page.keyboard.press("Escape");
  const values = await card.locator("dd").allTextContents();
  expect(values).toHaveLength(5);
  await observeAidtNativePrint(page, true, "research-print-pages");
  await output.getByRole("button", { name: "导出 PDF / 打印", exact: true }).click();
  const preview = page.getByRole("dialog", { name: "打印预览" });
  const printed = preview.getByTestId("research-print-pages").contentFrame().locator(".paper article").first();
  await expect(printed.locator("dt")).toHaveText(["目标用户", "具体场景", "遇到的问题", "为什么值得研究", "仍需了解什么"]);
  await expect(printed.locator("dd")).toHaveText(values);
  await expect(printed.locator("header img")).toHaveAttribute("alt", "WorkspaceX");
  await expect(printed.locator("dl")).toHaveCSS("display", "grid");
  await expect(printed.locator("dl > div").first()).toHaveCSS("border-top-style", "solid");
  await expect(printed.locator("footer")).toHaveText(await card.locator("footer").innerText(), { useInnerText: true });
  await expect(printed).not.toContainText("问题反思记录");
  await preview.getByTestId("research-print-confirm").click();
  await expect.poll(() => readAidtNativePrints(page)).toEqual([expect.objectContaining({
    event: "beforeprint", imagesLoaded: true, text: expect.stringContaining("Problem Direction"),
  })]);
  const [event] = await readAidtNativePrints(page);
  for (const value of values) expect(event!.text).toContain(value);
  expect(event!.text).not.toContain("问题反思记录");
  const pdfPage = await page.context().newPage();
  try {
    await pdfPage.setContent(event!.printableHtml!, { waitUntil: "load" });
    const pdf = await PDFDocument.load(await pdfPage.pdf({
      path: test.info().outputPath("problem-direction-card.pdf"), preferCSSPageSize: true, printBackground: true,
    }));
    expect(pdf.getPageCount()).toBe(1);
  } finally { await pdfPage.close(); }
  if (await preview.isVisible()) await preview.getByTestId("research-print-cancel").click();
  await page.getByTestId("aidt-stage-next").click();
  await expect(page.getByTestId("aidt-step-entity-directory")).toBeVisible();
  await expect(page).toHaveURL(/step=2/);
});
