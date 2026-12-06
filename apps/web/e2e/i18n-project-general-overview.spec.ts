import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { PDFDocument } from "pdf-lib";
import { setShellLocale } from "./shell-locale";
import { createHash, randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { chat as Chat, project as C, whiteboard as W } from "@repo/contracts";
import { FsObjectStore } from "../../api/src/infrastructure/storage/fs-object-store";
import { FsPhysicalPurge } from "../../api/src/infrastructure/storage/fs-physical-purge";
import { objectStoreRoot } from "../../api/src/infrastructure/storage/object-store-root";
import { versionContentHash } from "../../api/src/domain/artifact/content-hash";
import { knowledgeGraph as KG } from "@repo/contracts/chat-knowledge-graph";
import { FULLSTACK_E2E as F } from "./fullstack-smoke-fixture";
import { boardApi, boardLogin, canonicalRows, canonicalBoardSnapshot } from "./board-acceptance-support";
import { captureBoardLogin } from "./support/board-login-capture.mjs";
import { parseCreatedProject } from "./project-create-contract";
import { createNativeSticky, observeNativeStickyWrites } from "./support/board-native-sticky-create";
import { expectBoardSynced } from "./support/board-sync-status";
import { CONSULTING_PILOT_KEY, CONSULTING_VERIFICATION_KEY, WorkflowInstanceProjection, workflowRuntime } from "@repo/contracts/workflow-runtime";
import { operations as ReleaseOps } from "@repo/contracts/consulting-release";
import { operations as PilotOps } from "@repo/contracts/consulting-pilot";
import { consultingPilotDefinition } from "../../api/src/infrastructure/workflow/consulting-pilot-graph";
import { consultingVerificationDefinition } from "../../api/src/infrastructure/workflow/consulting-verification-graph";

const pathOf = (url: string | URL) => new URL(url).pathname.replace(/^\/__fullstack_api/, "");
const overviewHref = (id: string) => `/projects/${encodeURIComponent(id)}?org=${encodeURIComponent(F.orgId)}&tab=overview`;
async function login(page: Page, member = false) {
  const result = await captureBoardLogin(page, () => boardLogin(page, member ? F.memberEmail : F.leadEmail, member ? F.memberPassword : F.leadPassword));
  expect(result.posts).toBe(1); expect(result.status).toBe(200);
  expect(result.body).toMatchObject({ userId: member ? F.memberUserId : F.leadUserId });
  await page.getByTestId("language-switcher").selectOption("en");
  if (typeof result.token !== "string" || result.token.length === 0) throw new Error("Real seeded login must return its session token");
  return result.token;
}
async function create(page: Page, label: string) {
  const token = await login(page);
  const name = `原始概览 ${label} ${randomUUID()}`;
  const response = await boardApi(page.request, token, "POST", "/projects", C.operations.createProject.in.parse({ orgId: F.orgId, name, kind: "general", blueprintVersionId: null }));
  expect(response.status()).toBe(201);
  const created = parseCreatedProject(await response.json());
  expect(created.kind).toBe("general");
  return { id: created.id, name, token };
}
function paths(id: string) {
  return [`/projects/${id}/overview`, `/projects/${id}/collaborators`, `/projects/${id}/resources`, `/chat/projects/${id}/threads`, `/knowledge-graph/projects/${id}`, `/knowledge-graph/projects/${id}/reasoning`];
}
async function readRealOverview(page: Page, id: string, navigate: () => Promise<unknown> = () => page.goto(overviewHref(id))) {
  const waits = paths(id).map(path => page.waitForResponse(r => pathOf(r.url()) === path && r.request().method() === "GET"));
  await navigate(); const responses = await Promise.all(waits);
  responses.forEach(response => expect(response.status()).toBe(200));
  expect(C.operations.getProjectOverview.out.parse(await responses[0]!.json())).toMatchObject({ projectId: id, kind: "general" });
  C.operations.listNonWorkshopMembers.out.parse(await responses[1]!.json());
  const resources = C.operations.listProjectResources.out.parse(await responses[2]!.json());
  Chat.operations.listThreads.out.parse(await responses[3]!.json());
  KG.getProjectKnowledge.out.parse(await responses[4]!.json()); KG.getProjectReasoning.out.parse(await responses[5]!.json());
  return resources;
}
function monitor(page: Page, id: string) {
  const endpoint = new Set(paths(id)); const calls: string[] = [];
  const listener = (request: import("@playwright/test").Request) => { if (endpoint.has(pathOf(request.url()))) calls.push(`${request.method()} ${pathOf(request.url())}`); };
  page.on("request", listener);
  return { calls, stop: () => page.off("request", listener) };
}
async function locale(page: Page, value: "en" | "zh-CN") {
  await setShellLocale(page, value);
  await expect(page.getByTestId("project-general-overview-head")).toContainText(value === "en" ? "Project members" : "项目成员");
}
async function pictures(page: Page, name: string) {
  for (const width of [375, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    for (const language of ["zh-CN", "en"] as const) {
      await locale(page, language);
      const guide = page.getByTestId("project-general-overview-start");
      await (await guide.count() ? guide : page.getByTestId("project-general-overview-head")).scrollIntoViewIfNeeded();
      const box = await page.getByTestId("project-general-overview").boundingBox(); expect(box).not.toBeNull();
      expect(box!.x).toBeGreaterThanOrEqual(0); expect(box!.x + box!.width).toBeLessThanOrEqual(width + 1);
      await page.screenshot({ path: test.info().outputPath(`overview-${name}-${width}-${language}-top.png`), fullPage: true });
      await page.getByTestId("project-general-overview-workflow-runs").scrollIntoViewIfNeeded();
      await page.screenshot({ path: test.info().outputPath(`overview-${name}-${width}-${language}-bottom.png`), fullPage: true });
    }
  }
}

test("project overview empty real owner page preserves raw name, links and reads through locale and reload", async ({ page }) => {
  const project = await create(page, "empty"); const resources = await readRealOverview(page, project.id);
  expect(resources.items).toHaveLength(0);
  await expect(page.getByTestId("project-title")).toHaveText(project.name);
  await expect(page.getByTestId("project-general-overview-start")).toContainText("Get started with this project");
  const link = page.getByTestId("project-general-overview-start-content"); const href = await link.getAttribute("href"); const node = await link.elementHandle();
  const observed = monitor(page, project.id);
  await pictures(page, "empty"); expect(observed.calls).toEqual([]);
  expect(await link.evaluate((current, previous) => current === previous, node)).toBe(true);
  await expect(link).toHaveAttribute("href", href!); await expect(page.getByTestId("project-title")).toHaveText(project.name);
  observed.stop(); await readRealOverview(page, project.id, () => page.reload());
  await expect(page.getByTestId("project-general-overview-head")).toContainText("Project members");
  await expect(page.getByTestId("project-general-overview-start")).toBeVisible();
});

test("project overview real linked whiteboard keeps canonical counts, raw title and href while projecting categories and date", async ({ page }) => {
  const project = await create(page, "populated"); const rawTitle = `白板原文 {raw} ${project.id}`;
  const boardResponse = await boardApi(page.request, project.token, "POST", W.operations.createBoard.path, W.CreateBoard.parse({ requestId: randomUUID(), name: rawTitle }));
  expect(boardResponse.status()).toBe(201); const board = W.Board.parse(await boardResponse.json());
  const input = C.operations.linkProjectResource.in.parse({ projectId: project.id, kind: "whiteboard", resourceId: board.id });
  const linked = await boardApi(page.request, project.token, "POST", C.operations.linkProjectResource.path.replace(":projectId", project.id), input);
  C.operations.linkProjectResource.out.parse(await linked.json());
  const resources = await readRealOverview(page, project.id); expect(resources.items).toHaveLength(1); expect(resources.items[0]).toMatchObject({ id: board.id, title: rawTitle, kind: "whiteboard" });
  const recent = page.getByTestId(`project-general-overview-recent-whiteboard-${board.id}`);
  await expect(recent).toHaveText(new RegExp("Whiteboard")); await expect(recent).toContainText(rawTitle);
  await expect(page.getByTestId("project-general-overview-count-whiteboard")).toContainText("1");
  const date = await page.evaluate(iso => new Date(iso).toLocaleDateString("en"), resources.items[0]!.updatedAt); await expect(recent).toContainText(date);
  const href = await recent.getAttribute("href"); const node = await recent.elementHandle(); const observed = monitor(page, project.id);
  await pictures(page, "populated"); expect(observed.calls).toEqual([]); observed.stop();
  expect(await recent.evaluate((current, previous) => current === previous, node)).toBe(true); await expect(recent).toHaveAttribute("href", href!); await expect(recent).toContainText(rawTitle);
  await readRealOverview(page, project.id, () => page.reload()); await expect(recent).toContainText(rawTitle); await expect(page.getByTestId("project-general-overview-head")).toContainText("Project members");
});

test("board back control returns to the project or board library according to its entry", async ({ page }) => {
  const project = await create(page, "board navigation");
  const name = `Navigation board ${randomUUID()}`;
  const created = await boardApi(page.request, project.token, "POST", W.operations.createBoard.path, W.CreateBoard.parse({ requestId: randomUUID(), name }));
  expect(created.status()).toBe(201);
  const board = W.Board.parse(await created.json());
  const input = C.operations.linkProjectResource.in.parse({ projectId: project.id, kind: "whiteboard", resourceId: board.id });
  const linked = await boardApi(page.request, project.token, "POST", C.operations.linkProjectResource.path.replace(":projectId", project.id), input);
  C.operations.linkProjectResource.out.parse(await linked.json());

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(overviewHref(project.id));
  await page.getByTestId(`project-general-overview-recent-whiteboard-${board.id}`).click();
  const header = page.getByTestId("board-editor-header");
  const backToProject = header.getByRole("button", { name: "Back to project" });
  await expect(backToProject.getByText("Back to project")).toBeVisible();
  await page.reload();
  await backToProject.click();
  await expect(page).toHaveURL(`/projects/${project.id}?tab=research&sub=whiteboard`);
  await expect(page.getByTestId("project-content")).toHaveAttribute("data-filter", "whiteboard");
  await expect(page.getByTestId(`project-resource-${board.id}`)).toBeVisible();

  await page.setViewportSize({ width: 375, height: 900 });
  await page.goto("/studio/board");
  await page.getByTestId("board-search").fill(name);
  await page.getByTestId(`board-open-${board.id}`).click();
  const backToBoards = header.getByRole("button", { name: "Back to boards" });
  await expect(backToBoards).toBeVisible();
  await expect(backToBoards.locator("svg")).toBeVisible();
  await backToBoards.click();
  await expect(page).toHaveURL("/studio/board");
  await expect(page.getByTestId("whiteboard-library")).toBeVisible();
});

test("project overview independent real nonmember receives the existing access denial instead of body data", async ({ page, browser }) => {
  const project = await create(page, "private"); const baseURL = test.info().project.use.baseURL;
  if (typeof baseURL !== "string") throw new Error("Canonical seeded baseURL is required");
  const outsider = await browser.newContext({ baseURL });
  try {
    const deniedPage = await outsider.newPage(); await login(deniedPage, true);
    const response = deniedPage.waitForResponse(r => pathOf(r.url()) === `/projects/${project.id}/overview` && r.request().method() === "GET");
    await deniedPage.goto(overviewHref(project.id)); const denied = await response; expect(denied.status()).toBe(403); expect(await denied.json()).toMatchObject({ reasonCode: "NO_PROJECT_ROLE" });
    const observed = monitor(deniedPage, project.id); await deniedPage.setViewportSize({ width: 375, height: 900 });
    for (const language of ["zh-CN", "en"] as const) {
      await setShellLocale(deniedPage, language);
      await expect(deniedPage.getByTestId("project-access-denied")).toContainText(language === "en" ? "You are not in this project yet" : "你还不在这个项目里");
      await expect(deniedPage.getByTestId("project-general-overview")).toHaveCount(0); await expect(deniedPage.getByTestId("project-title")).not.toHaveText(project.name);
      await deniedPage.screenshot({ path: test.info().outputPath(`overview-real-denied-375-${language}.png`), fullPage: true });
    }
    expect(observed.calls).toEqual([]); observed.stop();
  } finally { await outsider.close(); }
});

test("project overview explicitly injected read failures project owned fallbacks in place without retrying on locale", async ({ page }) => {
  test.info().annotations.push({ type: "controlled-network-fault", description: "UI-only GET aborts after real owner/project creation; not a server denial, model or database failure verdict." });
  const project = await create(page, "read-failure");
  const failed = new Set([`/projects/${project.id}/collaborators`, `/knowledge-graph/projects/${project.id}`, `/knowledge-graph/projects/${project.id}/reasoning`]);
  const match = (url: URL) => failed.has(pathOf(url));
  await page.route(match, route => route.request().method() === "GET" ? route.abort("failed") : route.continue());
  try {
    const overview = page.waitForResponse(r => pathOf(r.url()) === `/projects/${project.id}/overview`);
    await page.goto(overviewHref(project.id)); expect((await overview).status()).toBe(200);
    const member = page.getByTestId("project-general-overview-members-error"); const brain = page.getByTestId("project-general-overview-brain-error");
    await expect(member).toContainText("Members are temporarily unavailable."); await expect(brain).toContainText("The project brain is temporarily unavailable.");
    const node = await member.elementHandle(); const observed = monitor(page, project.id); await page.setViewportSize({ width: 375, height: 900 });
    for (const language of ["zh-CN", "en"] as const) {
      await locale(page, language); await expect(member).toContainText(language === "en" ? "Members are temporarily unavailable." : "成员暂时读不到。");
      await expect(brain).toContainText(language === "en" ? "The project brain is temporarily unavailable." : "项目大脑暂时读不到。");
      await brain.scrollIntoViewIfNeeded(); await page.screenshot({ path: test.info().outputPath(`overview-controlled-read-failure-375-${language}.png`), fullPage: true });
    }
    expect(observed.calls).toEqual([]); expect(await member.evaluate((current, previous) => current === previous, node)).toBe(true); observed.stop();
  } finally { await page.unroute(match); }
});

test("growth workbench shares a linked board in the project and hands off an unsent AI draft", async ({ page }) => {
  const project = await create(page, "growth");
  const created = await boardApi(page.request, project.token, "POST", W.operations.createBoard.path,
    W.CreateBoard.parse({ requestId: randomUUID(), name: "Growth working board" }));
  expect(created.status()).toBe(201);
  const board = W.Board.parse(await created.json());
  const link = C.operations.linkProjectResource;
  const linked = await boardApi(page.request, project.token, "POST", link.path.replace(":projectId", project.id),
    link.in.parse({ projectId: project.id, kind: "whiteboard", resourceId: board.id }));
  expect(linked.ok()).toBe(true);
  link.out.parse(await linked.json());

  await readRealOverview(page, project.id);
  await page.getByTestId("project-tab-growth").click();
  await expect(page.getByTestId("growth-current-question")).toContainText("Why would a customer choose us?");
  await page.getByTestId("growth-mode-facilitate").click();
  await page.getByTestId("growth-step-loop").click();
  await expect(page.getByTestId("growth-facilitator-note")).toContainText("delivery capability");
  await page.getByTestId("growth-primary-action").click();
  await expect(page.getByTestId("growth-embedded-board")).toContainText(board.name);
  await expect(page.getByTestId("board-editor-region")).toBeVisible();
  expect(new URL(page.url()).searchParams.get("sub")).toBe(`facilitate:loop:${board.id}`);
  await page.reload();
  await expect(page.getByTestId("growth-embedded-board")).toContainText(board.name);
  await expect(page.getByTestId("board-editor-region")).toBeVisible();
  await page.getByTestId("growth-ai-chat").click();
  await expect(page.getByTestId("copilotkit-v2-input")).toHaveValue(/What makes the next round of growth easier\?/);
  expect(new URL(page.url()).searchParams.get("projectId")).toBe(project.id);
  expect(new URL(page.url()).pathname).toBe("/chat");
});

test("growth workbench two project members share a digital teammate handoff and the same board after reload", async ({ page, browser }) => {
  test.setTimeout(180_000);
  const project = await create(page, "澄海零售 · growth collaboration");
  const created = await boardApi(page.request, project.token, "POST", W.operations.createBoard.path,
    W.CreateBoard.parse({ requestId: randomUUID(), name: "Growth collaboration board" }));
  expect(created.status()).toBe(201);
  const board = W.Board.parse(await created.json());
  const link = C.operations.linkProjectResource;
  const linked = await boardApi(page.request, project.token, "POST", link.path.replace(":projectId", project.id),
    link.in.parse({ projectId: project.id, kind: "whiteboard", resourceId: board.id }));
  expect(linked.ok()).toBe(true);
  link.out.parse(await linked.json());

  const addMember = C.operations.addNonWorkshopMember;
  const added = await boardApi(page.request, project.token, "POST", addMember.path.replace(":projectId", project.id),
    addMember.in.parse({ projectId: project.id, userId: F.memberUserId, role: "collaborator" }));
  expect(added.ok()).toBe(true);
  addMember.out.parse(await added.json());
  const grant = W.operations.putMember;
  const granted = await boardApi(page.request, project.token, "PUT", grant.path.replace(":boardId", board.id),
    grant.in.parse({ userId: F.memberUserId, role: "editor" }));
  expect(granted.ok()).toBe(true);
  grant.out.parse(await granted.json());

  const baseURL = test.info().project.use.baseURL;
  if (typeof baseURL !== "string") throw new Error("The seeded full-stack base URL is required");
  const context = await browser.newContext({ baseURL });
  try {
    const member = await context.newPage();
    const memberToken = await login(member, true);
    await setShellLocale(page, "zh-CN");
    await setShellLocale(member, "zh-CN");
    const ownerUpdates = observeNativeStickyWrites(page, board.id);
    const memberUpdates = observeNativeStickyWrites(member, board.id);
    const shared = new URL(overviewHref(project.id), baseURL);
    shared.searchParams.set("tab", "growth");
    shared.searchParams.set("sub", `facilitate:loop:${board.id}`);
    await Promise.all([page.goto(shared.href), member.goto(shared.href)]);
    await Promise.all([expectBoardSynced(page, 30_000), expectBoardSynced(member, 30_000)]);
    await expect(page.getByTestId("growth-embedded-board")).toContainText(board.name);
    await expect(member.getByTestId("growth-embedded-board")).toContainText(board.name);

    const ownerText = "Owner growth insight " + randomUUID();
    const memberText = "Member growth experiment " + randomUUID();
    const write = async (actor: Page, text: string, token: string, updates: () => number) => {
      await actor.getByTestId("board-fabric-surface").scrollIntoViewIfNeeded();
      return createNativeSticky(actor, text, { api: actor.request, token, boardId: board.id, updates });
    };
    await write(page, ownerText, project.token, ownerUpdates);
    await expect.poll(async () => (await canonicalRows(member)).map(row => row.text)).toContain(ownerText);
    await write(member, memberText, memberToken, memberUpdates);
    await expect.poll(async () => (await canonicalRows(page)).map(row => row.text)).toContain(memberText);

    await Promise.all([page.reload(), member.reload()]);
    for (const actor of [page, member]) {
      await expectBoardSynced(actor, 30_000);
      await expect.poll(async () => (await canonicalRows(actor)).map(row => row.text)).toEqual(expect.arrayContaining([ownerText, memberText]));
    }
    const room = page.getByTestId("growth-project-room");
    const agent = room.getByTestId("growth-room-agent");
    await expect(agent.locator("option").filter({ hasText: F.agentDisplayName })).toHaveCount(1);
    await agent.selectOption(F.agentId);
    await room.getByText("试用 3D 走查", { exact: true }).click();
    await room.getByRole("button", { name: "向右转" }).click();
    await room.getByRole("button", { name: "首次获得价值" }).click();
    await expect(room.getByText("走查位置 · 首次获得价值")).toBeVisible();
    await room.getByText("线下工作坊 · 附现场材料").click();
    await room.locator('input[type="file"]').setInputFiles({
      name: "chenghai-workshop.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("Synthetic workshop notes for Chenghai Retail."),
    });
    const assignment = "澄海零售：为首响改善复购假设准备验证方案";
    await room.getByLabel("交代一件事").fill(assignment);
    const accepted = page.waitForResponse(response => /\/chat\/threads\/[^/]+\/messages$/.test(pathOf(response.url())) && response.request().method() === "POST");
    await room.getByRole("button", { name: "交给数字人 · 项目内共享" }).click();
    const acceptance = await accepted;
    expect(acceptance.ok(), await acceptance.text()).toBe(true);
    const ack = Chat.operations.createMessage.out.parse(await acceptance.json());
    expect(ack.message.text).toContain("首次获得价值");
    expect(ack.message.text).toContain(`/projects/${project.id}?`);
    await expect(room.getByTestId("growth-room-receipt")).toBeVisible();
    const href = await room.getByTestId("growth-room-receipt").getAttribute("href");
    const threadId = new URL(href!, baseURL).searchParams.get("thread");
    expect(threadId).toBeTruthy();

    await member.reload();
    const stages = member.getByTestId("growth-stage-results");
    for (const stage of ["customer", "loop", "experiment", "review"]) {
      await expect(stages.getByTestId(`growth-result-${stage}`).locator("summary")).toBeVisible();
    }
    const handoff = stages.getByTestId("growth-result-loop").getByTestId("growth-handoff").filter({ hasText: assignment });
    await expect(handoff).toBeVisible();
    await expect(handoff.getByRole("link", { name: "打开对话接手" })).toHaveAttribute("href", new RegExp(threadId!));
    await expect.poll(async () => {
      const response = await boardApi(member.request, memberToken, "GET", `/chat/threads/${threadId}/messages`);
      if (!response.ok()) return null;
      const { messages } = Chat.operations.listMessages.out.parse(await response.json());
      return {
        files: messages.find(message => message.id === ack.message.id)?.attachments?.map(item => item.filename),
        replies: messages.filter(message => message.authorKind === "agent" && message.agentId === F.agentId && message.replyToMessageId === ack.message.id).map(message => message.text),
      };
    }, { timeout: 60_000 }).toEqual({
      files: expect.arrayContaining(["chenghai-workshop.txt"]),
      replies: expect.arrayContaining([expect.stringContaining(assignment)]),
    });
    await handoff.getByRole("button", { name: "查看回稿与版本" }).click();
    await expect(handoff).toContainText(assignment);
    await handoff.getByRole("button", { name: "在当前白板预览便签" }).click();
    await expect.poll(() => member.getByTestId("board-bulk-text").inputValue()).toContain(assignment);
    const sharedDraft = "澄海零售 · 组员采纳的验证草稿";
    await member.getByTestId("board-bulk-text").fill(sharedDraft);
    await member.getByTestId("board-bulk-apply").click();
    await expect.poll(async () => (await canonicalRows(page)).map(row => row.text)).toContain(sharedDraft);
    await Promise.all([page.reload(), member.reload()]);
    for (const actor of [page, member]) {
      await expectBoardSynced(actor, 30_000);
      await expect.poll(async () => (await canonicalRows(actor)).map(row => row.text)).toContain(sharedDraft);
    }
    await expect(member.getByTestId("growth-result-loop").getByTestId("growth-handoff").filter({ hasText: assignment })).toBeVisible();
    await member.screenshot({ path: test.info().outputPath("chenghai-handoff-readback.png"), fullPage: true });

    const persisted = await canonicalBoardSnapshot(page.request, project.token, board.id);
    expect(persisted.objects.map(row => row.text)).toEqual(expect.arrayContaining([ownerText, memberText]));
    expect(ownerUpdates()).toBeGreaterThan(0);
    expect(memberUpdates()).toBeGreaterThan(0);
  } finally {
    await context.close();
  }
});

test("consulting delivery directory keeps the project shell and all seven stages in the product", async ({ page }) => {
  test.setTimeout(120_000);
  const project = await create(page, "Consulting delivery directory");
  await setShellLocale(page, "zh-CN");
  await page.goto(overviewHref(project.id));
  await page.getByTestId("project-tab-results").click();
  await page.getByRole("link", { name: "客户交付评审", exact: true }).click();
  const delivery = page.getByTestId("project-delivery-review");
  const directory = delivery.getByRole("region", { name: "七阶段交付清单" });
  await expect(directory.getByRole("link")).toHaveCount(7);
  await expect(page.getByTestId("project-tab-results")).toHaveAttribute("aria-current", "page");
  await delivery.getByRole("searchbox", { name: "搜索阶段成果" }).fill("A14-T14");
  await delivery.getByRole("link", { name: /A14-T14.*离线评测/ }).click();
  const item = delivery;
  await expect(item.getByTestId("consulting-delivery-canvas").locator("canvas.lower-canvas")).toBeVisible({ timeout: 45_000 });
  await expect(item).toContainText("待附固定版");
  const [pdfDownload] = await Promise.all([
    page.waitForEvent("download"),
    item.getByRole("button", { name: "下载 A3 PDF" }).click(),
  ]);
  const pdfPath = await pdfDownload.path();
  expect(pdfPath).not.toBeNull();
  const pdf = await PDFDocument.load(await readFile(pdfPath!));
  expect(pdf.getPageCount()).toBe(1);
  expect(pdf.getPage(0).getWidth()).toBeCloseTo(420 * 72 / 25.4, 1);
  expect(pdf.getPage(0).getHeight()).toBeCloseTo(297 * 72 / 25.4, 1);

  const [boardDownload] = await Promise.all([
    page.waitForEvent("download"),
    item.getByRole("button", { name: "下载可编辑白板包" }).click(),
  ]);
  const boardPath = await boardDownload.path();
  expect(boardPath).not.toBeNull();
  const portable = JSON.parse(await readFile(boardPath!, "utf8"));
  expect(portable.format).toBe("workspacex.board.v1");
  expect(portable.objects).toEqual(expect.arrayContaining([
    expect.objectContaining({ kind: "text", text: "数据与证据" }),
  ]));

  await page.reload();
  await expect(item).toContainText("离线评测与失败样本报告");
  await expect(item).toContainText("待附固定版");

  await page.setViewportSize({ width: 390, height: 844 });
  expect(await delivery.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  await delivery.getByRole("link", { name: "返回阶段" }).click();
  await delivery.getByRole("link", { name: "全部阶段" }).click();
  await directory.getByRole("link", { name: /价值复盘与扩围/ }).click();
  await expect(page.getByTestId("project-delivery-A24-D03")).toContainText("续约范围与下一步决定单");
});

test("pinned consulting source populates independent workshop notes and exports verified text", async ({ page, browser, baseURL }, info) => {
  test.setTimeout(720_000);
  const compose = process.env.COMPOSE_PROJECT_NAME;
  const database = process.env.PGDATABASE;
  if (!compose?.startsWith("wsx-") || !database?.startsWith("wsx_")) throw new Error("Isolated database required");
  execFileSync("docker", ["compose", "-f", "../api/docker-compose.dev.yml", "-p", compose, "exec", "-T", "postgres",
    "psql", "-U", "postgres", "-d", database, "-v", "ON_ERROR_STOP=1", "-v", `org=${F.orgId}`,
    "-v", `key=${CONSULTING_VERIFICATION_KEY}`, "-v", `pilot=${CONSULTING_PILOT_KEY}`], {
    input: "INSERT INTO workflow_definitions (org_id, key) VALUES (:'org', :'key'), (:'org', :'pilot') ON CONFLICT DO NOTHING;",
    stdio: ["pipe", "pipe", "pipe"],
  });
  const adminContext = await browser.newContext({ baseURL });
  try {
    const admin = await adminContext.newPage();
    const token = await boardLogin(admin, F.adminEmail, F.adminPassword);
    const publish = workflowRuntime.publishDefinitionVersion;
    for (const definition of [consultingVerificationDefinition(), consultingPilotDefinition()]) {
      const response = await boardApi(admin.request, token, "POST", publish.path.replace(":key", definition.key), definition);
      expect(publish.out.parse(await response.json()).status).toBe("published");
    }
  } finally {
    await adminContext.close();
  }
  const project = await create(page, "Pinned consulting source");
  const notes = ["E01 含 20 条合成工单", "首响中位数 12→8 分钟", "首次解决率会上升吗？", "复购率会上升吗？"];
  const maauQuestion = "首次解决率能提升吗？";
  const buffer = Buffer.from([
    "## 数据与证据", `1. ${notes[0]}；${notes[1]}`, `2. ${notes[2]}｜${notes[3]}`, "",
    "## 意图 Intent", `- ${maauQuestion}`, "", "## 人与 Agent 分工", "- 客服复核草稿", "- 客服决定是否发送", "",
  ].join("\n"));
  const name = "E01 复算.txt";
  // The AIDT upload route is scoped to courses. Seed an existing project file in this
  // disposable stack, then exercise the ordinary project owner's real pin controls.
  const artifactId = `art-${randomUUID()}`;
  const versionId = `ver-${randomUUID()}`;
  const v2Id = `ver-${randomUUID()}`;
  const v2Buffer = Buffer.concat([buffer, Buffer.from("\n## 下一步\n- 补试点回执\n")]);
  const objectKey = `${F.orgId}/artifacts/${artifactId}/v1/original`;
  const v2Key = `${F.orgId}/artifacts/${artifactId}/v2/original`;
  const v2Hash = versionContentHash([createHash("sha256").update(v2Buffer).digest("hex")]);
  const storedHash = versionContentHash([createHash("sha256").update(buffer).digest("hex")]);
  const objects = new FsObjectStore(objectStoreRoot());
  await objects.putOnce(objectKey, buffer, "application/octet-stream");
  try {
    await objects.putOnce(v2Key, v2Buffer, "application/octet-stream");
    execFileSync("docker", ["compose", "-f", "../api/docker-compose.dev.yml", "-p", compose, "exec", "-T", "postgres",
      "psql", "-U", "postgres", "-d", database, "-v", "ON_ERROR_STOP=1", "-v", `project=${project.id}`,
      "-v", `org=${F.orgId}`, "-v", `actor=${F.leadUserId}`,
      "-v", `artifact=${artifactId}`, "-v", `version=${versionId}`,
      "-v", `object_key=${objectKey}`, "-v", `hash=${storedHash}`, "-v", `size=${buffer.length}`, "-v", `title=${name}`,
      "-v", `v2=${v2Id}`, "-v", `v2_key=${v2Key}`, "-v", `v2_hash=${v2Hash}`, "-v", `v2_size=${v2Buffer.length}`], {
      input: `BEGIN;
        INSERT INTO artifacts (id, org_id, project_id, source, title, created_by, synthesized)
        VALUES (:'artifact', :'org', :'project', 'upload', :'title', :'actor', false);
        INSERT INTO artifact_versions (id, org_id, artifact_id, version_number, object_storage_key, content_hash, mime, size_bytes, pinned_by)
        VALUES (:'version', :'org', :'artifact', 1, :'object_key', :'hash', 'application/octet-stream', :'size', :'actor'),
               (:'v2', :'org', :'artifact', 2, :'v2_key', :'v2_hash', 'application/octet-stream', :'v2_size', :'actor');
      COMMIT;`,
      stdio: ["pipe", "pipe", "pipe"],
    });
    await setShellLocale(page, "zh-CN");
    await page.goto(overviewHref(project.id).replace("tab=overview", "tab=results&sub=delivery-A14-T14"));
    await page.getByRole("button", { name: "选择项目成果定版" }).click();
    await page.getByRole("button", { name }).click();
    await page.getByRole("button", { name: "版本 1", exact: true }).click();
    await page.getByRole("button", { name: "确认定版" }).click();
    const canvas = page.getByTestId("consulting-delivery-canvas");
    const readVersion = page.getByRole("button", { name: "读取固定版原文" });
    await readVersion.click();
    await expect(page.getByRole("region", { name: "固定版原文" })).toContainText("已核验版本 1");
    for (const note of notes) await expect(canvas.getByText(note, { exact: true })).toBeVisible();
    const [download] = await Promise.all([page.waitForEvent("download"), canvas.getByRole("button", { name: "下载可编辑白板包" }).click()]);
    const board = JSON.parse(await readFile((await download.path())!, "utf8"));
    expect(board.objects.filter((item: { kind: string }) => item.kind === "sticky")).toEqual(notes.map(text =>
      expect.objectContaining({ text, geometry: expect.objectContaining({ width: 132, height: 132 }) })));
    await page.reload();
    await readVersion.click();
    await expect(canvas.getByText(notes[1]!, { exact: true })).toBeVisible();

    const addMember = C.operations.addNonWorkshopMember;
    await boardApi(page.request, project.token, "POST", addMember.path.replace(":projectId", project.id),
      addMember.in.parse({ projectId: project.id, userId: F.memberUserId, role: "collaborator" }));
    await page.reload();
    const ownerReview = page.getByRole("region", { name: "固定版评审" });
    await ownerReview.getByLabel("评审人").selectOption(F.memberUserId);
    await ownerReview.getByRole("button", { name: "发起评审" }).click();
    await expect(ownerReview).toContainText("待评审");
    await expect(ownerReview.getByRole("button", { name: "确认成果" })).toHaveCount(0);

    const context = await browser.newContext({ baseURL });
    try {
      const member = await context.newPage();
      await login(member, true);
      await setShellLocale(member, "zh-CN");
      await member.goto(overviewHref(project.id).replace("tab=overview", "tab=results&sub=delivery-A14-T14"));
      const reviewer = member.getByRole("region", { name: "固定版评审" });
      await reviewer.getByLabel("评审意见").fill("证据页可核查");
      await reviewer.getByRole("button", { name: "确认成果" }).click();
      await expect(reviewer).toContainText("已确认");
      await member.reload();
      await expect(reviewer).toContainText("证据页可核查");
      await page.reload();
      await expect(ownerReview).toContainText("已确认");
      await expect(reviewer.getByRole("button", { name: "运行固定版核验" })).toHaveCount(0);
      await ownerReview.getByRole("button", { name: "运行固定版核验" }).click();
      const digitalTeammate = ownerReview.getByLabel("选择负责核验的数字人");
      await expect.poll(() => digitalTeammate.locator("option").count()).toBeGreaterThan(1);
      await digitalTeammate.selectOption({ index: 1 });
      const requestPath = `/workflows/${CONSULTING_VERIFICATION_KEY}/instances`;
      const [created] = await Promise.all([
        page.waitForResponse(response => pathOf(response.url()) === requestPath && response.request().method() === "POST", { timeout: 30_000 }),
        ownerReview.getByRole("button", { name: "核验原件" }).click(),
      ]);
      expect(created.status(), await created.text()).toBe(201);
      const trigger = created.request().postDataJSON();
      const { instanceId } = await created.json();
      await page.waitForURL(url => url.pathname === `/workflows/runs/${instanceId}`, { timeout: 90_000 });
      const receipt = page.getByRole("region", { name: "固定版核验回执" });
      await expect(receipt).toContainText("A14-T14 · v1");
      const hash = createHash("sha256").update(buffer).digest("hex");
      await expect(receipt).toContainText(hash);
      await page.reload();
      await expect(receipt).toContainText(hash);
      const saved = WorkflowInstanceProjection.parse(await (await boardApi(page.request, project.token, "GET",
        `/workflow-instances/${instanceId}`)).json());
      expect(saved.consultingVerification).toMatchObject({
        projectId: project.id, deliveryCode: "A14-T14", bindingId: trigger.input.bindingId,
        artifactId, artifactVersionId: versionId, version: 1, reviewDecidedBy: F.memberUserId, sha256: hash,
      });
      await page.screenshot({ path: info.outputPath("consulting-verification-receipt.png") });
      await receipt.getByRole("link", { name: "A14-T14 · v1" }).click();
      await expect(ownerReview).toContainText("已确认");

      await page.getByRole("button", { name: "更换固定版" }).click();
      await page.getByRole("button", { name }).click();
      await page.getByRole("button", { name: "版本 2", exact: true }).click();
      await page.getByRole("button", { name: "确认定版" }).click();
      await expect(ownerReview).toContainText("当前固定版待发起评审");
      await expect(ownerReview.getByRole("button", { name: "运行固定版核验" })).toHaveCount(0);
      const rejected = await page.evaluate(async ({ path, body }) => {
        const token = localStorage.getItem("wsx.sessionToken");
        const result = await fetch(path, {
          method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({ ...body, requestId: crypto.randomUUID() }),
        });
        return { status: result.status, body: await result.json() };
      }, { path: `/__fullstack_api${requestPath}`, body: trigger });
      expect(rejected.status, JSON.stringify(rejected.body)).toBe(403);
      await ownerReview.getByText("历史评审", { exact: true }).click();
      await expect(ownerReview).toContainText("v1 · 已确认");
      await page.screenshot({ path: test.info().outputPath("consulting-review-version-history.png") });

      const authorizationHref = overviewHref(project.id).replace("tab=overview", "tab=results&sub=delivery-A16-T16");
      await page.goto(authorizationHref);
      await page.getByRole("button", { name: "选择项目成果定版" }).click();
      await page.getByRole("button", { name }).click();
      await page.getByRole("button", { name: "版本 1", exact: true }).click();
      await page.getByRole("button", { name: "确认定版" }).click();
      await ownerReview.getByLabel("评审人").selectOption(F.memberUserId);
      await ownerReview.getByRole("button", { name: "发起评审" }).click();
      await member.goto(authorizationHref);
      await reviewer.getByRole("button", { name: "确认成果" }).click();
      await expect(reviewer).toContainText("已确认");
      await page.reload();

      await ownerReview.getByRole("button", { name: "申请隔离试点" }).click();
      const pilotActor = ownerReview.getByLabel("选择负责核验的数字人");
      await pilotActor.selectOption({ index: 1 });
      await ownerReview.getByLabel("队列代号").fill("CS-LOW");
      await ownerReview.getByLabel("样本上限").fill("20");
      const [pilotStart] = await Promise.all([
        page.waitForResponse(res => pathOf(res.url()) === `/workflows/${CONSULTING_PILOT_KEY}/instances` &&
          res.request().method() === "POST", { timeout: 30_000 }),
        ownerReview.getByRole("button", { name: "提交试点审批" }).click(),
      ]);
      expect(pilotStart.status(), await pilotStart.text()).toBe(201);
      const pilotRun = (await pilotStart.json()).instanceId;
      const pilotHref = `/workflows/runs/${pilotRun}?projectId=${project.id}`;
      await expect(page.getByTestId("workflow-approval-not-approver")).toBeVisible();
      await expect(page.getByRole("region", { name: "隔离试点开通回执" })).toHaveCount(0);
      await member.goto(pilotHref);
      await expect(member.getByTestId("workflow-approval-preview")).toContainText("CS-LOW");
      await expect(member.getByTestId("workflow-approval-preview")).toContainText("20");
      await member.getByTestId("workflow-approve").click();
      await member.getByTestId("workflow-approve-confirm").click();
      const batchReceipt = page.getByRole("region", { name: "隔离试点开通回执" });
      await expect(batchReceipt).toContainText("CS-LOW");
      await page.reload();
      await expect(batchReceipt).toContainText("样本上限 20");
      const opened = WorkflowInstanceProjection.parse(await (await boardApi(page.request, project.token, "GET",
        `/workflow-instances/${pilotRun}`)).json());
      expect(opened.consultingPilot).toMatchObject({
        projectId: project.id, deliveryCode: "A16-T16", artifactVersionId: versionId, originRunId: pilotRun,
        queue: "CS-LOW", sampleLimit: 20, environment: "isolated", approvedBy: F.memberUserId,
      });
      const rows = execFileSync("docker", ["compose", "-f", "../api/docker-compose.dev.yml", "-p", compose, "exec", "-T",
        "postgres", "psql", "-U", "postgres", "-d", database, "-At", "-v", "ON_ERROR_STOP=1", "-v", `run=${pilotRun}`], {
        input: "SELECT id FROM consulting_pilot_batches WHERE origin_run_id = :'run';", encoding: "utf8",
      });
      expect(rows.trim()).toBe(opened.consultingPilot!.batchId);
      await page.screenshot({ path: info.outputPath("consulting-isolated-pilot-receipt.png") });

      await batchReceipt.getByRole("link", { name: "查看 A17 试点记录" }).click();
      const ownerLedger = page.getByRole("region", { name: "隔离试点记录" });
      await expect(ownerLedger).toContainText("本批次还没有样本");
      const ledgerHref = page.url();
      await ownerLedger.getByText("登记合成样本", { exact: true }).click();
      const samples = [
        { sampleId: "SYN-01", risk: "routine", policyRef: "POL-V1", label: "待复核" },
        { sampleId: "SYN-02", risk: "routine", policyRef: "", label: "已转人工" },
        { sampleId: "SYN-03", risk: "high", policyRef: "POL-V1", label: "已转人工" },
      ];
      for (const sample of samples) {
        await ownerLedger.getByLabel("合成样本编号").fill(sample.sampleId);
        await ownerLedger.getByLabel("政策编号（可空）").fill(sample.policyRef);
        await ownerLedger.getByLabel("风险").selectOption(sample.risk);
        await ownerLedger.getByRole("button", { name: "登记样本" }).click();
        await expect(ownerLedger.getByRole("listitem").filter({ hasText: sample.sampleId })).toContainText(sample.label);
      }
      await expect(ownerLedger.getByRole("button", { name: "确认草稿" })).toHaveCount(0);
      const ledgerEndpoint = PilotOps.ledger.path.replace(":projectId", project.id);
      const writeEndpoint = PilotOps.recordEvent.path.replace(":projectId", project.id).replace(":batchId", opened.consultingPilot!.batchId);
      const denied = await page.evaluate(async ({ path, command }) => {
        const token = localStorage.getItem("wsx.sessionToken");
        const response = await fetch(path, { method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify(command) });
        return response.status;
      }, { path: `/__fullstack_api${writeEndpoint}`, command: { action: "confirm_draft", sampleId: "SYN-01", resolutionRef: "REV-OWNER" } });
      expect(denied).toBe(403);

      await member.goto(ledgerHref);
      const memberLedger = member.getByRole("region", { name: "隔离试点记录" });
      for (const [sampleId, button, resolutionRef, label] of [
        ["SYN-01", "确认草稿", "REV-01", "草稿已确认"],
        ["SYN-02", "登记人工处置", "MAN-02", "人工处置完成"],
        ["SYN-03", "登记人工处置", "MAN-03", "人工处置完成"],
      ] as const) {
        const line = memberLedger.getByRole("listitem").filter({ hasText: sampleId });
        await line.getByLabel("复核或处置凭证编号").fill(resolutionRef);
        await line.getByRole("button", { name: button }).click();
        await expect(line).toContainText(label);
      }
      await page.reload();
      await expect(ownerLedger).toContainText("草稿已确认");
      await expect(ownerLedger.getByRole("listitem").filter({ hasText: "SYN-03" })).toContainText("人工处置完成");
      const backed = PilotOps.ledger.out.parse(await (await boardApi(page.request, project.token, "GET", ledgerEndpoint)).json());
      expect(backed.events).toHaveLength(6);
      expect(backed.events.filter(event => event.resolutionRef).map(event => event.actorId)).toEqual(Array(3).fill(F.memberUserId));
      const replay = PilotOps.recordEvent.out.parse(await (await boardApi(page.request, project.token, "POST", writeEndpoint, {
        action: "register", sampleId: "SYN-02", risk: "routine", policyRef: null,
      })).json());
      expect(replay.id).toBe(backed.events.find(event => event.sampleId === "SYN-02" && event.kind === "manual_required")!.id);
      const [pilotBoard] = await Promise.all([
        page.waitForEvent("download"),
        page.getByTestId("consulting-delivery-canvas").getByRole("button", { name: "下载可编辑白板包" }).click(),
      ]);
      const pilotExport = JSON.parse(await readFile((await pilotBoard.path())!, "utf8"));
      expect(pilotExport.objects.filter((item: { kind: string }) => item.kind === "sticky")).toEqual(
        expect.arrayContaining(["已登记 3 条样本", "已确认 1 个草稿", "人工处置 2 条", "处置负责人为 A16 指定评审人"].map(text =>
          expect.objectContaining({ text, geometry: expect.objectContaining({ width: 132, height: 132 }) }))),
      );
      await pilotBoard.saveAs(info.outputPath("A17-isolated-pilot.board.json"));
      const [pilotPdf] = await Promise.all([
        page.waitForEvent("download"),
        page.getByTestId("consulting-delivery-canvas").getByRole("button", { name: "下载 A3 PDF" }).click(),
      ]);
      const report = await PDFDocument.load(await readFile((await pilotPdf.path())!));
      expect(report.getPageCount()).toBe(1);
      expect(report.getPage(0).getWidth()).toBeCloseTo(420 * 72 / 25.4, 1);
      expect(report.getPage(0).getHeight()).toBeCloseTo(297 * 72 / 25.4, 1);
      await pilotPdf.saveAs(info.outputPath("A17-isolated-pilot-A3.pdf"));
      const [pilotData] = await Promise.all([
        page.waitForEvent("download"),
        ownerLedger.getByRole("button", { name: "下载回执数据" }).click(),
      ]);
      const exported = PilotOps.ledger.out.parse(JSON.parse(await readFile((await pilotData.path())!, "utf8")));
      expect(exported).toEqual(backed);
      await pilotData.saveAs(info.outputPath("A17-isolated-pilot.ledger.json"));
      await page.screenshot({ path: info.outputPath("consulting-isolated-pilot-ledger.png") });
      await page.setViewportSize({ width: 390, height: 844 });
      await expect(ownerLedger).toContainText("草稿已确认");
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
      await ownerLedger.scrollIntoViewIfNeeded();
      await page.screenshot({ path: info.outputPath("consulting-isolated-pilot-ledger-mobile.png") });
      await page.setViewportSize({ width: 1280, height: 720 });

      await ownerLedger.getByRole("link", { name: "查看 A18 试点复评" }).click();
      const outcome = page.getByRole("region", { name: "试点复评依据" });
      await expect(outcome).toContainText("A18 成效报告需要定版并确认");
      const reportHref = page.url();
      await outcome.getByRole("link", { name: "打开 A18 去留决定单" }).click();
      const ownerDecision = page.getByRole("region", { name: "试点去留决定" });
      await expect(ownerDecision).toContainText("由 A16 指定评审人");
      await expect(ownerDecision.getByRole("button", { name: "登记决定" })).toHaveCount(0);
      const decisionHref = page.url();
      await member.goto(decisionHref);
      const reviewerDecision = member.getByRole("region", { name: "试点去留决定" });
      await expect(reviewerDecision.locator("option[value=submit_release_review]")).toHaveAttribute("disabled", "");
      await reviewerDecision.getByLabel("决定依据").fill("三条样本处置完成，等待确认成效报告");
      await reviewerDecision.getByRole("button", { name: "登记决定" }).click();
      await expect(reviewerDecision).toContainText("等待确认成效报告");
      await member.reload();
      await expect(reviewerDecision).toContainText("等待确认成效报告");

      await page.goto(reportHref);
      await page.getByRole("button", { name: "选择项目成果定版" }).click();
      await page.getByRole("button", { name }).click();
      await page.getByRole("button", { name: "版本 1", exact: true }).click();
      await page.getByRole("button", { name: "确认定版" }).click();
      await ownerReview.getByLabel("评审人").selectOption(F.memberUserId);
      await ownerReview.getByRole("button", { name: "发起评审" }).click();
      await member.goto(reportHref);
      await reviewer.getByRole("button", { name: "确认成果" }).click();
      await expect(reviewer).toContainText("已确认");
      await member.reload();
      const assessmentCanvas = member.getByTestId("consulting-delivery-canvas");
      await expect(assessmentCanvas.getByText("成效报告已确认 v1", { exact: true })).toBeVisible();
      const [reportDownload] = await Promise.all([
        member.waitForEvent("download"),
        assessmentCanvas.getByRole("button", { name: "下载 A3 PDF" }).click(),
      ]);
      const reportPdf = await PDFDocument.load(await readFile((await reportDownload.path())!));
      expect(reportPdf.getPageCount()).toBe(1);
      expect(reportPdf.getPage(0).getWidth()).toBeCloseTo(420 * 72 / 25.4, 1);
      expect(reportPdf.getPage(0).getHeight()).toBeCloseTo(297 * 72 / 25.4, 1);
      await reportDownload.saveAs(info.outputPath("A18-pilot-outcomes-A3.pdf"));
      const [reportBoard] = await Promise.all([
        member.waitForEvent("download"),
        assessmentCanvas.getByRole("button", { name: "下载可编辑白板包" }).click(),
      ]);
      await reportBoard.saveAs(info.outputPath("A18-pilot-outcomes.board.json"));
      await member.goto(decisionHref);
      await expect(reviewerDecision).toContainText("已确认的成效报告");
      await expect(reviewerDecision).toContainText("依据已更新");
      await reviewerDecision.getByLabel("决定", { exact: true }).selectOption("submit_release_review");
      await reviewerDecision.getByLabel("决定依据").fill("处置证据齐全，提交下一阶段评估");
      await reviewerDecision.getByRole("button", { name: "登记决定" }).click();
      await expect(reviewerDecision).toContainText("处置证据齐全");
      await page.goto(decisionHref);
      await expect(ownerDecision).toContainText("处置证据齐全");
      await expect(ownerDecision.getByRole("link", { name: "打开 A19 放行评估" })).toBeVisible();
      const assessmentEndpoint = PilotOps.assessment.path.replace(":projectId", project.id);
      const assessment = PilotOps.assessment.out.parse(await (await boardApi(page.request, project.token, "GET", assessmentEndpoint)).json());
      expect(assessment.decisions[0]).toMatchObject({
        choice: "submit_release_review", batchId: opened.consultingPilot!.batchId, decidedBy: F.memberUserId,
        evidence: { registered: 3, draftsConfirmed: 1, manualResolved: 2, pending: 0, report: { version: 1 } },
      });
      expect(assessment.decisions[0]!.evidence.eventIds).toEqual(expect.arrayContaining(backed.events.map(event => event.id)));
      const [decisionData] = await Promise.all([
        page.waitForEvent("download"),
        ownerDecision.getByRole("button", { name: "下载试点决定数据" }).click(),
      ]);
      expect(JSON.parse(await readFile((await decisionData.path())!, "utf8"))).toEqual(assessment.decisions[0]);
      await decisionData.saveAs(info.outputPath("A18-pilot-decision.json"));
      const decisionCanvas = page.getByTestId("consulting-delivery-canvas");
      await expect(decisionCanvas.getByText("提交 A19 放行评估", { exact: true })).toBeVisible();
      const [decisionBoard, decisionPdf] = await Promise.all([
        page.waitForEvent("download", value => value.suggestedFilename().endsWith(".board.json")),
        page.waitForEvent("download", value => value.suggestedFilename().endsWith(".pdf")),
        (async () => {
          await decisionCanvas.getByRole("button", { name: "下载可编辑白板包" }).click();
          await decisionCanvas.getByRole("button", { name: "下载 A3 PDF" }).click();
        })(),
      ]);
      const decisionFile = await PDFDocument.load(await readFile((await decisionPdf.path())!));
      expect(decisionFile.getPageCount()).toBe(1);
      expect(decisionFile.getPage(0).getWidth()).toBeCloseTo(420 * 72 / 25.4, 1);
      expect(decisionFile.getPage(0).getHeight()).toBeCloseTo(297 * 72 / 25.4, 1);
      await decisionBoard.saveAs(info.outputPath("A18-pilot-decision.board.json"));
      await decisionPdf.saveAs(info.outputPath("A18-pilot-decision-A3.pdf"));
      await page.screenshot({ path: info.outputPath("A18-pilot-decision.png") });
      await page.setViewportSize({ width: 390, height: 844 });
      await expect(ownerDecision).toContainText("处置证据齐全");
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
      await ownerDecision.scrollIntoViewIfNeeded();
      await page.screenshot({ path: info.outputPath("A18-pilot-decision-mobile.png") });
      await page.setViewportSize({ width: 1280, height: 720 });

      await boardApi(page.request, project.token, "POST", addMember.path.replace(":projectId", project.id),
        addMember.in.parse({ projectId: project.id, userId: F.adminUserId, role: "collaborator" }));
      const a19Batch = opened.consultingPilot!.batchId;
      const stageHref = (code: string) => overviewHref(project.id).replace("tab=overview", `tab=results&sub=delivery-${code}&pilotBatch=${a19Batch}`);
      await ownerDecision.getByRole("link", { name: "打开 A19 放行评估" }).click();
      const readiness = page.getByRole("region", { name: "放行就绪核对" });
      await expect(readiness).toContainText("A11 候选版本需要定版并确认");
      async function acceptVersion(code: string) {
        await page.goto(stageHref(code));
        await page.getByRole("button", { name: "选择项目成果定版" }).click();
        await page.getByRole("button", { name }).click();
        await page.getByRole("button", { name: "版本 1", exact: true }).click();
        await page.getByRole("button", { name: "确认定版" }).click();
        await ownerReview.getByLabel("评审人").selectOption(F.memberUserId);
        await ownerReview.getByRole("button", { name: "发起评审" }).click();
        await member.goto(stageHref(code));
        await reviewer.getByRole("button", { name: "确认成果" }).click();
        await expect(reviewer).toContainText("已确认");
      }
      await acceptVersion("A11-T11");
      await readVersion.click();
      await expect(page.getByTestId("consulting-delivery-canvas").getByText(maauQuestion, { exact: true })).toBeVisible();
      const [maauPdf] = await Promise.all([
        page.waitForEvent("download"),
        page.getByTestId("consulting-delivery-canvas").getByRole("button", { name: "下载 A1 PDF" }).click(),
      ]);
      expect(maauPdf.suggestedFilename()).toBe("A11-T11-A1.pdf");
      const maau = await PDFDocument.load(await readFile((await maauPdf.path())!));
      expect(maau.getPageCount()).toBe(1);
      expect(maau.getPage(0).getWidth()).toBeCloseTo(841 * 72 / 25.4, 1);
      expect(maau.getPage(0).getHeight()).toBeCloseTo(594 * 72 / 25.4, 1);
      await maauPdf.saveAs(info.outputPath("A11-MAAU-A1.pdf"));
      await acceptVersion("A19-T19");
      await page.reload();
      await expect(readiness).toContainText("候选版本 · v1");
      await expect(readiness).toContainText("就绪核对单 · v1");
      const [checklistPdf] = await Promise.all([
        page.waitForEvent("download"),
        page.getByTestId("consulting-delivery-canvas").getByRole("button", { name: "下载 A3 PDF" }).click(),
      ]);
      await checklistPdf.saveAs(info.outputPath("A19-readiness-A3.pdf"));
      await readiness.getByRole("link", { name: "打开 A19 联合签认" }).click();
      const ownerRelease = page.getByRole("region", { name: "业务与 IT 联合签认" });
      await ownerRelease.getByLabel("选择 IT 签认人").selectOption(F.adminUserId);
      await ownerRelease.getByLabel("首批样本上限").fill("2");
      const time = await page.evaluate(() => {
        const here = Date.now() - new Date().getTimezoneOffset() * 60_000;
        return [-5, 30].map(minutes => new Date(here + minutes * 60_000).toISOString().slice(0, 16));
      });
      await ownerRelease.getByLabel("窗口开始").fill(time[0]!);
      await ownerRelease.getByLabel("窗口结束").fill(time[1]!);
      await ownerRelease.getByLabel("回退凭证编号").fill("R01-DRILL");
      await ownerRelease.getByRole("button", { name: "发起联合签认" }).click();
      await expect(ownerRelease).toContainText("R01-DRILL");
      await expect(ownerRelease.getByRole("button", { name: "提交签认" })).toHaveCount(0);
      const releaseHref = page.url();
      await member.goto(releaseHref);
      const businessRelease = member.getByRole("region", { name: "业务与 IT 联合签认" });
      await businessRelease.getByLabel("签认意见").fill("业务确认首批范围");
      await businessRelease.getByRole("button", { name: "提交签认" }).click();
      await expect(businessRelease).toContainText("业务确认首批范围");
      await expect(businessRelease).toContainText("待联合签认");
      await expect(businessRelease.getByRole("link", { name: "查看 A20 灰度与回退" })).toHaveCount(0);
      const itContext = await browser.newContext({ baseURL });
      try {
        const itReviewer = await itContext.newPage();
        await boardLogin(itReviewer, F.adminEmail, F.adminPassword);
        await setShellLocale(itReviewer, "zh-CN");
        await itReviewer.goto(releaseHref);
        const itRelease = itReviewer.getByRole("region", { name: "业务与 IT 联合签认" });
        await itRelease.getByLabel("签认意见").fill("IT 确认窗口及回退凭证");
        await itRelease.getByRole("button", { name: "提交签认" }).click();
        await expect(itRelease).toContainText("联合签认完成");
      } finally {
        await itContext.close();
      }
      await page.reload();
      await expect(ownerRelease).toContainText("联合签认完成");
      await expect(ownerRelease.getByRole("link", { name: "查看 A20 灰度与回退" })).toBeVisible();
      const releaseEndpoint = ReleaseOps.overview.path.replace(":projectId", project.id);
      const releaseView = ReleaseOps.overview.out.parse(await (await boardApi(page.request, project.token, "GET", releaseEndpoint)).json());
      expect(releaseView.state).toBe("authorized");
      expect(releaseView.signoffs.map(signoff => signoff.actorId)).toEqual([F.memberUserId, F.adminUserId]);
      expect(releaseView.packet).toMatchObject({ batchId: a19Batch, queue: "CS-LOW", firstWaveLimit: 2, rollbackRef: "R01-DRILL" });
      const [releaseData] = await Promise.all([page.waitForEvent("download"),
        ownerRelease.getByRole("button", { name: "下载放行决定数据" }).click()]);
      const data = JSON.parse(await readFile((await releaseData.path())!, "utf8"));
      expect(data).toMatchObject({ state: "authorized", signoffs: releaseView.signoffs });
      await releaseData.saveAs(info.outputPath("A19-release-decision.json"));
      const releaseCanvas = page.getByTestId("consulting-delivery-canvas");
      await expect(releaseCanvas.getByText("联合签认完成", { exact: true })).toBeVisible();
      const [releaseBoard] = await Promise.all([page.waitForEvent("download"),
        releaseCanvas.getByRole("button", { name: "下载可编辑白板包" }).click()]);
      await releaseBoard.saveAs(info.outputPath("A19-release-decision.board.json"));
      const [releasePdf] = await Promise.all([page.waitForEvent("download"),
        releaseCanvas.getByRole("button", { name: "下载 A3 PDF" }).click()]);
      const pdf = await PDFDocument.load(await readFile((await releasePdf.path())!));
      expect(pdf.getPageCount()).toBe(1);
      expect(pdf.getPage(0).getWidth()).toBeCloseTo(420 * 72 / 25.4, 1);
      expect(pdf.getPage(0).getHeight()).toBeCloseTo(297 * 72 / 25.4, 1);
      await releasePdf.saveAs(info.outputPath("A19-release-decision-A3.pdf"));
      await page.screenshot({ path: info.outputPath("A19-release-decision.png") });
      await page.setViewportSize({ width: 390, height: 844 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
      await ownerRelease.scrollIntoViewIfNeeded();
      await page.screenshot({ path: info.outputPath("A19-release-decision-mobile.png") });
      await page.setViewportSize({ width: 1280, height: 720 });

      await boardApi(page.request, project.token, "POST", addMember.path.replace(":projectId", project.id),
        addMember.in.parse({ projectId: project.id, userId: F.userId, role: "collaborator" }));
      const customerContext = await browser.newContext({ baseURL });
      const rolloutContext = await browser.newContext({ baseURL });
      try {
        const customer = await customerContext.newPage();
        const rollout = await rolloutContext.newPage();
        await boardLogin(customer, F.email, F.password);
        await setShellLocale(customer, "zh-CN");
        await boardLogin(rollout, F.adminEmail, F.adminPassword);
        await setShellLocale(rollout, "zh-CN");
        const panel = (actor: Page) => actor.getByRole("region", { name: "阶段交接记录" });
        const record = async (actor: Page, code: string, action: string, receipt: string, fill?: () => Promise<unknown>) => {
          await actor.goto(stageHref(code));
          const section = panel(actor);
          await section.getByRole("button", { name: action, exact: true }).click();
          if (receipt) await section.getByLabel("凭证编号或确认说明").fill(receipt);
          await fill?.();
          await section.getByRole("button", { name: "保存交接记录" }).click();
          await expect(section.getByRole("listitem").filter({ hasText: action })).toContainText(receipt || "R01-DRILL");
        };
        await record(rollout, "A20-T20", "登记灰度已开始", "SYNTH-ROLLOUT-01", () => panel(rollout).getByLabel("首批实际样本数").fill("2"));
        await acceptVersion("A20-T20");
        await record(member, "A20-T20", "确认首批观察结果", "SYNTH-BUSINESS-OK");
        await record(page, "A21-T21", "指定客户接手人", "SYNTH-HANDOFF", () => panel(page).getByRole("combobox").selectOption(F.userId));
        await acceptVersion("A21-T21");
        await record(customer, "A21-T21", "客户确认接管", "SYNTH-CUSTOMER-READBACK");
        await customer.reload();
        await expect(panel(customer)).toContainText("SYNTH-CUSTOMER-READBACK");
        await expect(panel(customer).getByRole("link", { name: "打开下一步 A22-D03" })).toBeVisible();
        await acceptVersion("A22-T22");
        await acceptVersion("A22-D03");
        await record(member, "A22-D03", "确认验收与移交", "SYNTH-ACCEPTANCE");
        await acceptVersion("A23-T23");
        await acceptVersion("A23-S02");
        await record(customer, "A23-T23", "提交价值复盘", "SYNTH-VALUE-REVIEW");
        await acceptVersion("A24-T24");
        await acceptVersion("A24-D03");
        await record(member, "A24-D03", "确认续约和扩围决定", "SYNTH-DECISION", () => panel(member).getByRole("combobox").selectOption("hold"));
        await member.reload();
        await expect(panel(member)).toContainText("暂缓扩围");
        const [handoffData] = await Promise.all([member.waitForEvent("download"),
          panel(member).getByRole("button", { name: "导出交接记录" }).click()]);
        const handoffs = JSON.parse(await readFile((await handoffData.path())!, "utf8"));
        expect(handoffs.followthrough).toHaveLength(7);
        expect(handoffs.followthrough[3]).toMatchObject({ action: "takeover", actorId: F.userId });
        await handoffData.saveAs(info.outputPath("A20-A24-handoffs.json"));
        await panel(member).scrollIntoViewIfNeeded();
        await member.screenshot({ path: info.outputPath("A20-A24-handoffs.png") });
        await boardApi(page.request, project.token, "POST", writeEndpoint, {
          action: "register", sampleId: "SYN-04", risk: "high", policyRef: null,
        });
        await record(rollout, "A20-T20", "登记已回退", "");
        await page.goto(stageHref("A20-T20"));
        await expect(panel(page)).toContainText("依据或项目成员已变化");
        await expect(panel(page)).toContainText("R01-DRILL");
        await panel(page).scrollIntoViewIfNeeded();
        await page.screenshot({ path: info.outputPath("A20-stale-rollback.png") });
      } finally {
        await customerContext.close();
        await rolloutContext.close();
      }
      await page.goto(releaseHref);
      await page.reload();
      await expect(ownerRelease).toContainText("依据已失效");
      await expect(ownerRelease).toContainText("业务确认首批范围");
      await expect(ownerRelease).toContainText("IT 确认窗口及回退凭证");
      await expect(ownerRelease.getByRole("link", { name: "查看 A20 灰度与回退" })).toHaveCount(0);
      await page.goto(decisionHref);
      await expect(ownerDecision).toContainText("依据已更新");
      await expect(ownerDecision.getByRole("link", { name: "打开 A19 放行评估" })).toHaveCount(0);

      const requestPilot = pilotStart.request().postDataJSON();
      const secondPilot = await boardApi(page.request, project.token, "POST",
        `/workflows/${CONSULTING_PILOT_KEY}/instances`, { ...requestPilot, requestId: randomUUID() });
      const pendingId = (await secondPilot.json()).instanceId as string;
      await member.goto(`/workflows/runs/${pendingId}?projectId=${project.id}`);
      await expect(member.getByTestId("workflow-approve")).toBeVisible();
      await page.goto(authorizationHref);
      await page.getByRole("button", { name: "更换固定版" }).click();
      await page.getByRole("button", { name }).click();
      await page.getByRole("button", { name: "版本 2", exact: true }).click();
      await page.getByRole("button", { name: "确认定版" }).click();
      await expect(ownerReview).toContainText("当前固定版待发起评审");
      await member.getByTestId("workflow-approve").click();
      const [blockedApproval] = await Promise.all([
        member.waitForResponse(res => pathOf(res.url()).startsWith(`/workflow-instances/${pendingId}/`) &&
          res.request().method() === "POST", { timeout: 30_000 }),
        member.getByTestId("workflow-approve-confirm").click(),
      ]);
      expect(blockedApproval.status(), await blockedApproval.text()).toBe(409);
      const blocked = WorkflowInstanceProjection.parse(await (await boardApi(page.request, project.token, "GET",
        `/workflow-instances/${pendingId}`)).json());
      expect(blocked.consultingPilot).toBeUndefined();
      const blockedRows = execFileSync("docker", ["compose", "-f", "../api/docker-compose.dev.yml", "-p", compose, "exec", "-T",
        "postgres", "psql", "-U", "postgres", "-d", database, "-At", "-v", "ON_ERROR_STOP=1", "-v", `run=${pendingId}`], {
        input: "SELECT COUNT(*) FROM consulting_pilot_batches WHERE origin_run_id = :'run';", encoding: "utf8",
      });
      expect(blockedRows.trim()).toBe("0");
    } finally {
      await context.close();
    }
  } finally {
    for (const key of [objectKey, v2Key]) {
      const tag = (await objects.head(key))?.versionTag;
      if (tag) await new FsPhysicalPurge(objectStoreRoot()).purgeExact(key, tag);
    }
  }
});
