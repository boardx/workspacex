import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { chat, files } from "@repo/contracts";
import { AidtContextReceipt, AidtContextSelector } from "@repo/contracts/aidt-run-context";
import { AidtIntakeState, AidtTimerResponse, SharedStage, operations as aidtStageOperations } from "@repo/contracts/aidt-stages";
import { aidtRoundConfirmation, aidtRoundDigest, aidtRoundPayload } from "@repo/contracts/aidt-workshop/aidt-round-completion";
import { confirmAidtIdeaFromChat } from "../features/aidt/lib/aidt-idea-chat";
import { AIDT_IDEA_CLASSIFICATION_FIELDS, confirmAidtIdeaClassification, setAidtIdeaCategory, setAidtIdeaClassificationReason } from "../features/aidt/lib/aidt-idea-classification";
import { readAidtIdeaHandoff, readAidtIdeaHmwSource } from "../features/aidt/lib/aidt-idea-handoff";
import { AIDT_GUIDED_BRAINSTORM_METHOD, readAidtBrainstorm, readAidtBrainstormRoundSelection } from "@repo/contracts/aidt-brainstorm";
import { createAidtBrainstorm, addAidtBrainstormCandidates, confirmAidtBrainstormSelection, aidtBrainstormRoundClassificationDraft, confirmAidtBrainstormClassification, confirmAidtBrainstormCompletion, readAidtConfirmedBrainstormRounds } from "../features/aidt/lib/aidt-brainstorm";
import { readAidtPrototypeEntityDraft, readAidtPrototypeInputSelection } from "../features/aidt/lib/aidt-prototype-handoff";
import { AidtResearchMaterial, aidtResearchContentPath, researchMaterialKey } from "../features/aidt/lib/aidt-research-material-reference";
import type { AidtUiStageDraft } from "../features/aidt/lib/aidt-ui-drafts";
import { seedAidtConfirmedResearch } from "./aidt-confirmed-prerequisites";
import { confirmBrowserGuideFields } from "./aidt-guide-fixture";
import { verifyAidtPrototypeIntake } from "./aidt-prototype-intake";
import { FULLSTACK_E2E } from "./fullstack-smoke-fixture";
import { bearerOf, sendViaWorkbench } from "./chat-v2-send";

test.use({ launchOptions: { args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream",
    ...(process.env.AIDT_RECORDING_TEST_WAV ? ["--use-file-for-fake-audio-capture=" + process.env.AIDT_RECORDING_TEST_WAV] : [])] } });

const composer = (page: Page) => page.getByTestId("copilotkit-v2-input");

async function openInterview(page: Page, path: string) {
  const response = await page.goto(path);
  expect(response?.ok()).toBe(true);
  await expect(composer(page)).toBeVisible();
  await expect.poll(() => new URL(page.url()).searchParams.get("thread")).toMatch(/^thr_aidt_/);
  return new URL(page.url()).searchParams.get("thread")!;
}

test("ten interviews bind to ten native conversations and reopening never copies sibling state", async ({ page, context }) => {
  test.setTimeout(180_000);
  await page.goto("/login");
  await page.getByTestId("login-email").fill(FULLSTACK_E2E.leadEmail);
  await page.getByTestId("login-password").fill(FULLSTACK_E2E.leadPassword);
  await page.getByTestId("login-submit").click();
  await expect(page).toHaveURL(/\/home$/);
  await page.getByTestId("rail-aidt").click();
  await page.getByTestId("aidt-new").click();
  await page.getByTestId("project-new-name").fill("十个独立访谈 " + randomUUID().slice(0, 8));
  await page.getByTestId("project-new-create").click();
  await expect(page).toHaveURL(/\/aidt\/[^/?]+$/);
  const pathname = new URL(page.url()).pathname;
  const ids = Array.from({ length: 10 }, () => randomUUID());
  const problemId=randomUUID();
  const sourceProject=pathname.split("/").pop()!;
  const upstreamQuestion="新手司机夜间如何确认施工区车道？";
  const head=await page.request.put("/__fullstack_api/projects/"+sourceProject+"/aidt/stages/1",{
    headers:{Authorization:"Bearer "+await bearerOf(page)},
    data:{operationId:randomUUID(),expectedRevision:0,sourceStageRevisions:[],content:{schemaVersion:1,draft:{
      fields:{problemHandoffEntity:problemId,["problemEntity:"+problemId]:JSON.stringify({id:problemId,title:"高速施工区",archived:false}),
        ["problemDraft:"+problemId]:JSON.stringify({initial:upstreamQuestion,scene:"夜间高速",rewrittenTheme:upstreamQuestion})},ideas:[],selectedIdeaId:""}}}
  });
  expect(head.ok()).toBe(true);
  const fields = Object.fromEntries(ids.map((id, index) => {
    const code = "U" + (index + 1).toString().padStart(2, "0");
    return ["interviewRecord:" + id, JSON.stringify({
      version: 1, id, code, topicRevision: index===0 ? 1 : null, topic: "", goal: "", original: "",
      adopted: index ? code + " 的测试清单" : "", guideConfirmed: false, consent: null,
    })];
  }));
  const saved = await page.evaluate(async ({ path, fields, operationId }) => {
    const response = await fetch("/__fullstack_api/projects/" + path.split("/").pop() + "/aidt/stages/2", {
      method: "PUT",
      headers: { "content-type": "application/json", authorization: "Bearer " + localStorage.getItem("wsx.sessionToken") },
      body: JSON.stringify({ operationId, expectedRevision: 0, sourceStageRevisions: [],
        content: { schemaVersion: 1, draft: { fields, ideas: [], selectedIdeaId: "" } } }),
    });
    return response.status;
  }, { path: pathname, fields, operationId: randomUUID() });
  expect(saved).toBe(200);
  const listing = pathname + "?step=2";
  const urls = ids.map(id => listing + "&entity=" + id);
  await page.goto(listing);
  await expect(composer(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: /U01/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /U10/ })).toBeVisible();

  const secondTab = await context.newPage();
  const [first, duplicate] = await Promise.all([openInterview(page, urls[0]!), openInterview(secondTab, urls[0]!)]);
  expect(duplicate).toBe(first);
  await page.goto(urls[0]! + "&tool=outcome");
  const inspector = page.getByTestId("aidt-tool-panel");
  await expect(inspector).toBeVisible();
  await expect(inspector.getByRole("heading", { name: "访谈问题清单" })).toBeVisible();
  await expect(inspector.getByRole("textbox", { name: "学生提纲原稿" })).toHaveCount(0);
  await expect(page.getByTestId("aidt-chat-welcome")).toContainText("你准备问这位受访者哪些问题");
  await page.screenshot({ path: test.info().outputPath("interview-chat-start.png") });
  await expect(inspector.getByTestId("aidt-interview-output")).toContainText("U01 · 访谈产物");
  await expect(inspector.locator("input, textarea, select")).toHaveCount(0);
  await expect(inspector.getByLabel("访谈 / 观察提纲", { exact: true })).toHaveCount(0);
  await page.getByTestId("chat-task-workbench-inspector-collapse").click();
  await expect(inspector).toHaveCount(0);
  await expect.poll(() => new URL(page.url()).searchParams.get("entity")).toBe(ids[0]);
  await expect.poll(() => new URL(page.url()).searchParams.get("thread")).toBe(first);
  const message = "请回忆最近一次挑选新品的经历。当时你看了哪些信息？";
  const run = await sendViaWorkbench(page, message);
  expect(AidtContextSelector.parse(run.postDataJSON().forwardedProps?.aidtContext)).toMatchObject({
    entityId: ids[0], stageId: 2, stageRevisions: [{ stageId: 2, revision: 1 }],
  });
  await expect(page.getByText(message, { exact: true }).first()).toBeVisible();

  const bearer = await bearerOf(page);
  const headers = { Authorization: "Bearer " + bearer };
  let runId: string | null | undefined;
  await expect.poll(async () => {
    const response = await page.request.get("/__fullstack_api/chat/threads/" + encodeURIComponent(first) + "/messages?limit=100", { headers });
    expect(response.ok()).toBe(true);
    const { messages } = chat.operations.listMessages.out.parse(await response.json());
    runId = messages.find(row => row.authorKind === "human" && row.text === message)?.agentRunId;
    return runId;
  }).toBeTruthy();
  const receipt = await page.request.get("/__fullstack_api/agent-runs/" + encodeURIComponent(runId!) + "/aidt-context", { headers });
  expect(receipt.ok()).toBe(true);
  expect(AidtContextReceipt.parse(await receipt.json()).stageRevisions).toEqual([{ stageId: 2, revision: 1 }]);

  const parsed=AidtContextReceipt.parse(await receipt.json());
  expect(parsed.entityReferences).toContainEqual({stageId:1,revision:1,entityId:problemId});
  const sourceTab=await context.newPage();
  await sourceTab.goto(pathname+"?step=1&entity="+problemId+"&entityRevision=1");
  await expect(sourceTab.getByTestId("aidt-entity-history")).toContainText(upstreamQuestion);
  await sourceTab.getByRole("link",{name:"查看此产物的对话"}).click();
  await expect(composer(sourceTab)).toBeVisible();
  await sourceTab.close();

  const threads = [first];
  for (const [index, url] of urls.slice(1).entries()) {
    threads.push(await openInterview(page, url + "&tool=outcome"));
    const code = "U" + (index + 2).toString().padStart(2, "0");
    await expect(page.getByTestId("aidt-interview-question-list")).toContainText(code + " 的测试清单");
    await expect(page.getByText(message, { exact: true })).toHaveCount(0);
  }
  expect(new Set(threads).size).toBe(10);
  expect(await openInterview(page, urls[0]!)).toBe(first);
  await expect(page.getByText(message, { exact: true }).first()).toBeVisible();
  await page.reload();
  await expect(composer(page)).toBeVisible();
  await expect.poll(() => new URL(page.url()).searchParams.get("thread")).toBe(first);
  await page.getByRole("link", { name: /返回访谈列表/ }).click();
  await expect(composer(page)).toHaveCount(0);

  const versionsSaved = await page.evaluate(async ({ pathname, firstId, ids }) => {
    const endpoint = "/__fullstack_api/projects/" + pathname.split("/").pop() + "/aidt/stages/";
    const headers = { "content-type": "application/json", authorization: "Bearer " + localStorage.getItem("wsx.sessionToken") };
    const head = await (await fetch(endpoint + "2", { headers })).json();
    const original = JSON.parse(head.stage.content.draft.fields["interviewRecord:" + firstId]);
    const nextFields = { ...head.stage.content.draft.fields, ["interviewRecord:" + firstId]: JSON.stringify({ ...original, code: "U01 最新标题", original: "你怎样选新品？", adopted: "上次看了什么？" }) };
    const next = await fetch(endpoint + "2", { method: "PUT", headers, body: JSON.stringify({
      operationId: ids[0], expectedRevision: head.stage.revision, sourceStageRevisions: [],
      content: { schemaVersion: 1, draft: { fields: nextFields, ideas: [], selectedIdeaId: "" } },
    }) });
    const saveReport = (expectedRevision: number, confirmedAtRevision?: number) => fetch(endpoint + "6", {
      method: "PUT", headers, body: JSON.stringify({
        operationId: ids[expectedRevision + 1], expectedRevision, sourceStageRevisions: [],
        content: { schemaVersion: 1, draft: { fields: {}, ideas: [], selectedIdeaId: "" },
          summaryReport: { markdown: "# 访谈回顾", sourceStageRevisions: [{ stageId: 2, revision: 1 }], confirmedAtRevision } },
      }),
    });
    const draft = await saveReport(0);
    const confirmed = await saveReport(1, 2);
    return [next.status, draft.status, confirmed.status];
  }, { pathname, firstId: ids[0]!, ids: [randomUUID(), randomUUID(), randomUUID()] });
  expect(versionsSaved).toEqual([200, 200, 200]);
  await page.goto(pathname + "?step=6&summary=1&entity=group-report&tool=report");
  const reports = page.getByTestId("aidt-report-versions");
  await reports.getByText("已确认版本与导出", { exact: true }).click();
  await reports.getByRole("button", { name: "查看确认版 V2" }).click();
  await reports.getByRole("button", { name: "查看第 2 步 V1" }).click();
  await reports.getByRole("link", { name: "U01 · V1" }).click();
  await expect(page.getByTestId("aidt-entity-history")).toBeVisible();
  await expect(page).toHaveURL(new RegExp("entity=" + ids[0] + ".*entityRevision=1"));
  await expect(page.getByTestId("aidt-interview-output")).toContainText("U01 · 访谈产物");

  const reconcileUrl = new RegExp("/aidt/stages/2/entities/" + ids[0] + "/reconcile$");
  const unrelatedStageUrl = /\/aidt\/stages\/1$/;
  let releaseReconcile!: () => void;
  const reconcileGate = new Promise<void>(resolve => { releaseReconcile = resolve; });
  let releaseUnrelatedStage!: () => void;
  const unrelatedStageGate = new Promise<void>(resolve => { releaseUnrelatedStage = resolve; });
  let reconciling = false;
  await page.route(reconcileUrl, async route => {
    await reconcileGate;
    reconciling = true;
    await route.continue();
  });
  await page.route(unrelatedStageUrl, async route => {
    // If an interview readback reloads every stage, hold the unrelated request
    // until after confirmation so the old editor-unmount race is reproducible.
    if (reconciling) await unrelatedStageGate;
    await route.continue();
  });
  const question = "你上一次选新品时，哪一条信息影响了决定？";
  try {
    const reconcileRequest = page.waitForRequest(reconcileUrl);
    await page.goto(urls[0]! + "&tool=outcome");
    const actions = page.getByTestId("aidt-interview-chat-actions");
    await actions.getByRole("button", { name: "编辑这道问题" }).click();
    const editor = actions.getByLabel("修改问题");
    await editor.fill(question);
    await reconcileRequest;
    const stageReadback = page.waitForResponse(response => response.request().method() === "GET"
      && /\/aidt\/stages\/2$/.test(response.url()));
    releaseReconcile();
    expect((await stageReadback).ok()).toBe(true);
    await expect(editor).toHaveValue(question);
    await actions.getByRole("button", { name: "确认这份问题清单" }).click();
    await expect(page.getByTestId("aidt-interview-save-state")).toHaveText("已保存");
  } finally {
    releaseReconcile();
    releaseUnrelatedStage();
    await page.unroute(reconcileUrl);
    await page.unroute(unrelatedStageUrl);
  }
  await expect(page.getByTestId("aidt-interview-question-list")).toContainText(question);
  await page.reload();
  await expect(page.getByText(question, { exact: true }).first()).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("interview-chat-confirmed.png") });
  const artifactList = page.getByTestId("chat-artifacts-panel");
  const backToArtifacts = () => page.getByRole("button", { name: /产物列表/ }).click();
  await backToArtifacts();
  await expect(artifactList.getByTestId("chat-host-artifact")).toContainText("U01");
  await expect(artifactList.getByTestId("chat-artifacts-empty")).toHaveCount(0);
  await artifactList.getByTestId("chat-host-artifact").click();
  await expect(page.getByTestId("aidt-interview-question-list")).toContainText(question);
  await expect.poll(() => new URL(page.url()).searchParams.get("thread")).toBe(first);

  const second = await openInterview(page, urls[1]! + "&tool=outcome");
  expect(second).not.toBe(first);
  await expect(page.getByText(question, { exact: true })).toHaveCount(0);
  await backToArtifacts();
  await expect(artifactList.getByTestId("chat-host-artifact")).toContainText("U02");
  await expect(artifactList).not.toContainText("U01");
  await artifactList.getByTestId("chat-host-artifact").click();
  await expect(page.getByTestId("aidt-interview-question-list")).toContainText("U02 的测试清单");
  await expect.poll(() => new URL(page.url()).searchParams.get("thread")).toBe(second);
});

test.describe("recording evidence in the interview Chat", () => {
  test.use({ permissions: ["microphone"] });

  test("authorized photo and checked recording make an illustrated, versioned finding card", async ({ page }) => {
    test.setTimeout(180_000);
    await page.goto("/login");
    await page.getByTestId("login-email").fill(FULLSTACK_E2E.leadEmail);
    await page.getByTestId("login-password").fill(FULLSTACK_E2E.leadPassword);
    await page.getByTestId("login-submit").click();
    await expect(page).toHaveURL(/\/home$/);
    await page.getByTestId("rail-aidt").click();
    await page.getByTestId("aidt-new").click();
    await page.getByTestId("project-new-name").fill("合成录音到发现卡 " + randomUUID().slice(0, 8));
    await page.getByTestId("project-new-create").click();
    await expect(page).toHaveURL(/\/aidt\/[^/?]+$/);
    const path = new URL(page.url()).pathname, projectId = path.split("/").pop()!;
    const first = randomUUID(), sibling = randomUUID();
    const problemId = randomUUID();
    const topic = "顾客在菜单前如何选择饮料？";
    const headers = { Authorization: "Bearer " + await bearerOf(page) };
    const projectStages = "/__fullstack_api/projects/" + projectId + "/aidt/stages";
    const problem = await page.request.put(projectStages + "/1", { headers, data: {
      operationId: randomUUID(), expectedRevision: 0, sourceStageRevisions: [],
      content: { schemaVersion: 1, draft: { fields: {
        problemHandoffEntity: problemId,
        ["problemEntity:" + problemId]: JSON.stringify({ id: problemId, title: "菜单饮料选择", archived: false }),
        ["problemDraft:" + problemId]: JSON.stringify({ initial: topic, scene: "顾客在菜单前比较饮料", rewrittenTheme: topic }),
      }, ideas: [], selectedIdeaId: "" } },
    } });
    expect(problem.ok()).toBe(true);
    const fields = Object.fromEntries([first, sibling].map((id, index) => ["interviewRecord:" + id,
      JSON.stringify({ version: 1, id, code: "U0" + (index + 1), topicRevision: 1, topic, goal: "了解选择",
        original: "怎么选饮料？", adopted: index === 0 ? "" : "上次怎么选的？", guideConfirmed: index !== 0,
        consent: { notes: true, photos: false, audio: true, capture: true, asr: false, observedAt: new Date().toISOString() } })]));
    const endpoint = projectStages + "/2";
    expect((await page.request.put(endpoint, { headers, data: { operationId: randomUUID(), expectedRevision: 0,
      sourceStageRevisions: [], content: { schemaVersion: 1, draft: { fields, selectedIdeaId: "", ideas: [] } } } })).ok()).toBe(true);
    const url = path + "?step=2&entity=" + first + "&tool=outcome";
    await openInterview(page, url);
    const materials = () => page.getByTestId("chat-task-workbench-inspector-tab-materials").click();
    const recordingTab = () => page.getByTestId("chat-task-workbench-inspector-tab-recording").click();
    await recordingTab();
    await page.getByRole("button", { name: "开始录音", exact: true }).click();
    await expect(page.getByRole("button", { name: "停止录音" })).toBeVisible();
    // Keep the capture open long enough to contain the synthetic spoken sample.
    await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 1800)));
    await page.getByRole("button", { name: "停止录音" }).click();
    await expect(page.locator("audio").first()).toBeAttached();
    await page.getByRole("button", { name: "保存本次录音原件" }).click();
    const stage = async () => (await (await page.request.get(endpoint, { headers })).json()).stage;
    const head = async () => (await stage()).content.draft;
    await expect.poll(async () => Object.keys((await head()).fields).some(key => key.startsWith("captured:interviewMaterial:" + first + ":"))).toBe(true);
    await page.reload();
    await recordingTab();
    const select = page.getByRole("combobox", { name: "转写原件", exact: true });
    await expect(select.getByRole("option")).toHaveCount(2);
    const recording = select.getByRole("option", { name: /^U01-.*\.wav$/ });
    await expect(recording).toHaveCount(1);
    await select.selectOption({ index: 1 });
    await expect(select.locator("option:checked")).toHaveText(/^U01-.*\.wav$/);
    await page.getByLabel("定位（如 01:42 或第 3 段）").fill("00:01");
    await page.getByLabel("校对后的摘录").fill("我先看口味");
    await page.getByLabel("已对照原始材料校对").check();
    await expect.poll(async () => JSON.parse((await head()).fields["interviewTranscript:" + first] || "{}").checked).toBe(true);
    await materials();
    const photoName = "U01-合成现场照片.png";
    const photoData = await page.evaluate(() => {
      const canvas = Object.assign(document.createElement("canvas"), { width: 720, height: 420 });
      const fixture = canvas.getContext("2d")!;
      fixture.fillStyle = "#f3dbc9";
      fixture.fillRect(0, 0, canvas.width, canvas.height);
      fixture.fillStyle = "#763d4a";
      fixture.fillRect(200, 55, 320, 310);
      fixture.fillStyle = "white";
      fixture.font = "30px sans-serif";
      fixture.fillText("合成测试 · 饮料菜单", 218, 117);
      for (const y of [155, 210, 265]) fixture.fillRect(241, y, 237, 15);
      return canvas.toDataURL("image/png").split(",")[1]!;
    });
    const scene = "午休时，她在食堂饮品窗口的菜单前逐项比较两种口味，随后选择熟悉的饮品。";
    const findingActions = page.getByTestId("aidt-interview-chat-actions");
    const editFinding = async () => {
      const editor = findingActions.getByTestId("aidt-interview-finding-editor");
      await expect(editor).toBeVisible();
      return editor;
    };
    const editor = await editFinding();
    await editor.getByRole("textbox", { name: "一句发现", exact: true }).fill("她先比较口味，最后仍选熟悉的饮品。");
    await editor.getByRole("textbox", { name: "具体情况", exact: true }).fill(scene);
    await expect.poll(async () => (await head()).discoveryCards?.find((card: { id: string }) => card.id === first)?.context).toBe(scene);
    const question = "你上次在菜单前是怎么选择饮料的？";
    expect(JSON.parse((await head()).fields["interviewRecord:" + first]).adopted).toBe("");
    await editor.getByRole("button", { name: "确认人物发现卡", exact: true }).click();
    const jumpToGuide = editor.getByRole("link", { name: "前往手动录入访谈问题" });
    await expect(jumpToGuide).toBeVisible();
    await jumpToGuide.click();
    const manualGuide = findingActions.getByRole("region", { name: "手动录入访谈问题" });
    await expect(manualGuide).toBeInViewport();
    await manualGuide.getByRole("button", { name: "确认这份问题清单" }).click();
    await expect(manualGuide.getByRole("alert")).toContainText("请至少填写一道实际问过的问题");
    expect(JSON.parse((await head()).fields["interviewRecord:" + first]).guideConfirmed).toBe(false);
    await manualGuide.getByRole("textbox").fill(question);
    await manualGuide.getByRole("button", { name: "确认这份问题清单" }).click();
    await expect.poll(async () => JSON.parse((await head()).fields["interviewRecord:" + first]))
      .toMatchObject({ original: "怎么选饮料？", adopted: question, guideConfirmed: true });
    await page.reload();
    await expect(findingActions.getByRole("button", { name: "已确认问题清单" })).toBeDisabled();
    await expect(findingActions.getByRole("checkbox", { name: question })).toBeChecked();
    await expect(editor.getByRole("button", { name: "上传照片", exact: true })).toHaveCount(0);
    await editor.getByRole("checkbox", { name: "已获受访者授权共享照片", exact: true }).check();
    await expect.poll(async () => JSON.parse((await head()).fields["interviewRecord:" + first]).consent.photos).toBe(true);
    const photoInput = editor.getByLabel("U01发现卡照片选择文件", { exact: true });
    await expect(editor.getByRole("button", { name: "上传照片", exact: true })).toBeVisible();
    await expect(photoInput).toHaveCSS("display", "none");
    const editorWidth = await editor.evaluate(element => ({ scroll: element.scrollWidth, visible: element.clientWidth }));
    expect(editorWidth.scroll).toBeLessThanOrEqual(editorWidth.visible);
    const photoFile = { name: photoName, mimeType: "image/png", buffer: Buffer.from(photoData, "base64") };
    const uploadPath = "/__fullstack_api/projects/" + projectId + "/artifacts/upload";
    let photoUploadRequests = 0;
    page.on("request", request => {
      if (request.method() === "POST" && new URL(request.url()).pathname === uploadPath) photoUploadRequests += 1;
    });

    // A cancelled file choice is neither an upload nor a saved photograph.
    const beforeCancel = await stage();
    await photoInput.setInputFiles(photoFile);
    await expect(editor.getByRole("button", { name: "保存照片", exact: true })).toBeVisible();
    await editor.getByRole("button", { name: "取消", exact: true }).click();
    await expect(editor.getByText("已取消本次关联，原照片与文字仍保留。", { exact: true })).toBeVisible();
    await expect(editor.getByRole("button", { name: "保存照片", exact: true })).toHaveCount(0);
    const cancelled = await stage();
    expect(cancelled.revision).toBe(beforeCancel.revision);
    expect(photoUploadRequests).toBe(0);
    expect(cancelled.content.draft.fields["discoveryPhoto:" + first] || "").toBe("");
    await expect(editor.getByRole("textbox", { name: "具体情况", exact: true })).toHaveValue(scene);

    await photoInput.setInputFiles(photoFile);
    await editor.getByRole("button", { name: "保存照片", exact: true }).click();
    await expect.poll(async () => JSON.parse((await head()).fields["discoveryPhoto:" + first] || "{}").name).toBe(photoName);
    const savedPhoto = JSON.parse((await head()).fields["discoveryPhoto:" + first]);
    expect(photoUploadRequests).toBe(1);
    expect(savedPhoto).toMatchObject({ projectId, name: photoName, sha256: createHash("sha256").update(photoFile.buffer).digest("hex") });
    expect(savedPhoto.versionId).toBeTruthy();
    await page.reload();
    await editFinding();
    await expect(editor.getByRole("textbox", { name: "具体情况", exact: true })).toHaveValue(scene);
    await expect.poll(() => editor.getByRole("img", { name: "U01 的授权访谈照片" }).evaluate((node: HTMLImageElement) => node.naturalWidth)).toBe(720);
    expect(JSON.parse((await head()).fields["discoveryPhoto:" + first])).toEqual(savedPhoto);

    // Reject one replacement request before it reaches storage; keep the real prior photo and text.
    await page.route(url => url.pathname === uploadPath, route => route.fulfill({
      status: 503, contentType: "application/json", body: JSON.stringify({ reasonCode: "SYNTHETIC_PHOTO_UPLOAD_FAILURE" }),
    }), { times: 1 });
    await photoInput.setInputFiles({ ...photoFile, name: "U01-取消替换.png" });
    await editor.getByRole("button", { name: "保存照片", exact: true }).click();
    await expect(editor.getByRole("alert")).toContainText("材料保存或回读未通过，尚未关联本次文件。");
    expect(photoUploadRequests).toBe(2);
    expect(JSON.parse((await head()).fields["discoveryPhoto:" + first])).toEqual(savedPhoto);
    await expect(editor.getByRole("textbox", { name: "具体情况", exact: true })).toHaveValue(scene);
    await expect(editor.getByRole("img", { name: "U01 的授权访谈照片" })).toBeVisible();
    await editor.getByRole("button", { name: "取消", exact: true }).click();

    await sendViaWorkbench(page, `合成访谈验收：${scene}请整理本次发现。`);
    await expect.poll(async () => (await head()).discoveryCards?.[0]?.sourceRef, { timeout: 60_000 }).toContain("00:01");
    await page.goto(url);
    const output = page.getByTestId("aidt-interview-finding");
    await output.getByText("发现详情与来源").click();
    await expect(output.getByText(scene, { exact: true })).toBeVisible();
    await expect(output).toContainText("我先看口味");
    await expect(output).toContainText("00:01");
    await expect(output.getByRole("textbox")).toHaveCount(0);
    await expect(output.getByText("受访者原话", { exact: true })).toBeVisible();
    const photo = output.getByRole("img", { name: "U01 的授权访谈照片" });
    await expect(photo).toBeVisible();
    await expect.poll(() => photo.evaluate((node: HTMLImageElement) => node.naturalWidth)).toBe(720);
    const download = page.waitForEvent("download");
    await output.getByRole("link", { name: "下载真实原件" }).click();
    const original = await download;
    expect(original.suggestedFilename()).toBe(photoName);
    expect(await readFile(await original.path())).toEqual(Buffer.from(photoData, "base64"));
    await editFinding();
    await editor.getByText("原话与来源", { exact: true }).click();
    await expect(editor.getByLabel("可定位的受访者原话", { exact: true })).toHaveValue("我先看口味");
    await editor.getByRole("button", { name: "确认人物发现卡", exact: true }).click();
    await expect.poll(async () => (await head()).fields["interviewConfirmed:" + first]).toBe("true");
    await expect(output.getByRole("button", { name: "导出人物发现卡 PDF", exact: true })).toBeEnabled();
    await output.locator("article").screenshot({ path: test.info().outputPath("illustrated-discovery-card.png") });
    await page.screenshot({ path: test.info().outputPath("sourced-recording-finding.png") });

    const savedStage = await stage();
    const photoArtifact = JSON.parse(savedStage.content.draft.fields["discoveryPhoto:" + first]).artifactId;
    const history = url + "&entityRevision=" + savedStage.revision + "&sourceId=" + encodeURIComponent(photoArtifact);
    const historyTab = await page.context().newPage();
    await historyTab.bringToFront();
    await historyTab.goto(history);
    const historyFinding = historyTab.getByTestId("aidt-interview-finding");
    const historyPhoto = historyFinding.getByRole("img", { name: "U01 的授权访谈照片" });
    await expect(historyPhoto).toBeVisible();
    await page.bringToFront();

    await openInterview(page, path + "?step=2&entity=" + sibling + "&tool=outcome");
    await expect(page.getByTestId("aidt-interview-finding")).not.toContainText("我先看口味");
    await expect(page.getByTestId("aidt-interview-finding").getByText("暂无授权照片。")).toBeVisible();
    await expect(photo).toHaveCount(0);

    await openInterview(page, url);
    await editFinding();
    await editor.getByRole("checkbox", { name: "已获受访者授权共享照片", exact: true }).uncheck();
    await expect.poll(async () => (await head()).fields["discoveryPhoto:" + first] || "").toBe("");
    const recheckedConsent = historyTab.waitForResponse(response => response.request().method() === "GET"
      && /\/aidt\/stages\/2$/.test(response.url()));
    await historyTab.bringToFront();
    await historyTab.evaluate(() => window.dispatchEvent(new Event("focus")));
    expect((await recheckedConsent).ok()).toBe(true);
    await expect(historyFinding.getByText("暂无授权照片。")).toBeVisible();
    await expect(historyPhoto).toHaveCount(0);
    await historyTab.reload();
    await expect(historyTab.getByTestId("aidt-entity-history").getByRole("alert")).toHaveText("此访谈版本无法查看该原件。");
    await expect(historyPhoto).toHaveCount(0);
    await historyTab.close();
    await page.goto(url);
    await expect(output.getByText("暂无授权照片。")).toBeVisible();
    await expect(photo).toHaveCount(0);
  });
});

test("AIDT Step 4 resumes Crazy 8s, records SCAMPER and confirms one illustrated idea", async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto("/login");
  await page.getByTestId("login-email").fill(FULLSTACK_E2E.leadEmail);
  await page.getByTestId("login-password").fill(FULLSTACK_E2E.leadPassword);
  await page.getByTestId("login-submit").click();
  await expect(page).toHaveURL(/\/home$/);
  await page.getByTestId("rail-aidt").click();
  await page.getByTestId("aidt-new").click();
  await page.getByTestId("project-new-name").fill(`疯狂八分钟 ${randomUUID().slice(0, 8)}`);
  await page.getByTestId("project-new-create").click();
  await expect(page).toHaveURL(/\/aidt\/[^/?]+$/);
  const dashboard = new URL(page.url()).pathname;
  const projectId = dashboard.split("/").at(-1)!;
  const headers = { Authorization: `Bearer ${await bearerOf(page)}` };
  const stageApi = `/__fullstack_api/projects/${projectId}/aidt/stages/4`;
  const { evidenceId, interview, saveConfirmed } = await seedAidtConfirmedResearch(page, projectId, headers);
  const personaId = randomUUID();
  const hmwId = randomUUID();
  const hmwText = "我们如何帮助赶课的学生在午间点单时快速比较饮品口味？";
  const definition = await saveConfirmed(3, {
    fields: {
      surpriseStatus: "none", surpriseConfirmed: "true", definitionEvidenceRevision: String(interview.revision),
      [`definitionPersona:${personaId}`]: JSON.stringify({
        id: personaId, name: "午间点单学生", situation: "午间赶课", behavior: "点单时比较两款饮品",
        need: "快速看懂口味差异", limits: "合成练习，待真实验证", cardIds: [evidenceId], confirmed: true, archived: false,
      }),
      [`definitionHmw:${hmwId}`]: JSON.stringify({
        id: hmwId, text: hmwText, rationale: "聚焦合成访谈笔记里的口味比较", personaIds: [personaId],
        cardIds: [evidenceId], confirmed: true, archived: false,
      }),
      definitionHmwId: hmwId, hmw: hmwText,
    }, ideas: [], selectedIdeaId: "",
  }, interview);

  await page.reload();
  const stepFour = page.getByTestId("aidt-step-4");
  await expect(stepFour).toHaveAttribute("href", /\?step=4$/);
  await stepFour.click();
  await page.getByRole("region", { name: "头脑风暴", exact: true }).getByTestId("aidt-new-entity-card").click();
  const dialog = page.getByRole("dialog", { name: "新建头脑风暴" });
  await expect(dialog.getByRole("combobox", { name: "发散方法", exact: true })).toHaveValue(AIDT_GUIDED_BRAINSTORM_METHOD);
  await dialog.getByRole("textbox", { name: "场次名称", exact: true }).fill("午间点单创意");
  await dialog.getByRole("combobox", { name: "HMW", exact: true }).selectOption(hmwId);
  await dialog.getByRole("button", { name: "开始头脑风暴", exact: true }).click();
  await expect(composer(page)).toBeVisible();
  const urlId = (key: string) => new URL(page.url()).searchParams.get(key);
  await expect.poll(() => urlId("entity")).toMatch(/^brainstorm-/);
  await expect.poll(() => urlId("thread")).toMatch(/^thr_aidt_/);
  const entityId = urlId("entity")!;
  const threadId = urlId("thread")!;
  const roundUrl = new URL(page.url());
  roundUrl.searchParams.set("tool", "outcome");
  const entityApi = `${stageApi}/entities/${entityId}`;
  const read = async (path: string): Promise<unknown> => {
    const response = await page.request.get(path, { headers });
    expect(response.ok(), await response.text()).toBe(true);
    return response.json();
  };
  const intake = async () => AidtIntakeState.parse(await read(`${entityApi}/intake`));
  const timerState = async () => AidtTimerResponse.parse(await read(`${entityApi}/timer`));
  const head = async () => SharedStage.parse(aidtStageOperations.get.out.parse(await read(stageApi)).stage);
  const session = async () => readAidtBrainstorm((await head()).content.draft.fields, entityId);
  const candidateIds = async () => (await session())?.candidates ?? [];
  expect(await session()).toMatchObject({ method: AIDT_GUIDED_BRAINSTORM_METHOD, source: { id: hmwId, text: hmwText, revision: definition.revision }, candidates: [] });

  const activity = page.getByRole("region", { name: "发散活动" });
  const start = activity.getByRole("button", { name: "开始 Crazy 8s", exact: true });
  const share = activity.getByRole("button", { name: "进入分享", exact: true });
  const record = activity.getByRole("button", { name: "记录为候选", exact: true });
  const selection = page.getByRole("region", { name: "筛选点子", exact: true });
  const confirmSelection = selection.getByRole("button", { name: "确认入选点子", exact: true });
  await expect(start).toBeEnabled();
  await expect(share).toHaveCount(0);
  await expect(record).toHaveCount(0);
  await expect(confirmSelection).toHaveCount(0);
  expect(await intake()).toMatchObject({ phase: "reviewing", nextField: null });

  await start.click();
  await expect(activity.getByRole("timer")).toContainText("第 1 / 8 格");
  await expect.poll(async () => (await timerState()).timer?.endsAtMs).toEqual(expect.any(Number));
  const deadline = (await timerState()).timer!.endsAtMs;
  await page.reload();
  await expect(activity.getByRole("timer")).toContainText("第 1 / 8 格");
  await expect.poll(() => urlId("thread")).toBe(threadId);
  expect((await timerState()).timer?.endsAtMs).toBe(deadline);
  await expect(confirmSelection).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath("crazy-8s-reloaded.png") });

  await share.click();
  await expect.poll(intake).toMatchObject({ phase: "collecting", nextField: { id: "sketchIdea", label: "速写点子" } });
  const sketch = activity.getByRole("textbox", { name: "速写点子", exact: true });
  await expect(sketch).toHaveValue("");
  expect(await candidateIds()).toEqual([]);
  expect(await intake()).toMatchObject({ nextField: { id: "sketchIdea" } });
  await expect(activity.getByRole("textbox", { name: "改造点子", exact: true })).toHaveCount(0);
  await sketch.fill("口味对比卡｜在点单窗口标出两款饮品的甜度和咖啡因差异。");
  await record.click();
  await expect.poll(candidateIds).toHaveLength(1);
  const [seedId] = await candidateIds();
  await activity.getByRole("combobox", { name: "改造起点", exact: true }).selectOption(seedId!);
  await activity.getByRole("combobox", { name: "改造维度", exact: true }).selectOption("C");
  await expect.poll(intake).toMatchObject({ phase: "collecting", nextField: { id: "scamperIdea", label: "改造点子" } });

  await page.reload();
  await expect(activity.getByRole("combobox", { name: "改造维度", exact: true })).toHaveValue("C");
  const variant = activity.getByRole("textbox", { name: "改造点子", exact: true });
  await expect(variant).toHaveValue("");
  expect(await candidateIds()).toEqual([seedId]);
  await expect(sketch).toHaveCount(0);
  await expect(confirmSelection).toHaveCount(0);
  await variant.fill("试饮与口味对比卡｜把试饮与口味对照放在一起，让赶课学生快速选饮品。");
  await record.click();
  await expect.poll(candidateIds).toHaveLength(2);
  const ids = await candidateIds();
  expect(ids[0]).toBe(seedId);
  expect(new Set(ids).size).toBe(2);
  expect(await session()).toMatchObject({ guided: { seedIdeaId: seedId, variants: [{ ideaId: ids[1], dimension: "C" }] } });
  await activity.getByRole("button", { name: "结束改造，进入筛选", exact: true }).click();
  await selection.getByText(/筛选点子 · 已选 0/).click();
  await selection.getByRole("radio", { name: /^口味对比卡/ }).check();
  const chosenTitle = "试饮与口味对比卡";
  const chosenId = ids[1]!;
  const chosen = selection.getByRole("radio", { name: new RegExp(`^${chosenTitle}`) });
  await chosen.check();
  await expect(selection.getByRole("radio", { checked: true })).toHaveCount(1);
  await expect(chosen).toBeChecked();
  await expect(confirmSelection).toBeEnabled();
  await confirmSelection.click();
  await expect(selection.getByRole("region", { name: "完成描述单与分类" })).toBeVisible();
  expect(readAidtBrainstormRoundSelection((await head()).content.draft.fields, entityId)?.selectedIds).toEqual([chosenId]);
  await expect(selection.getByRole("button", { name: "确认完成本阶段" })).toHaveCount(0);
  await expect(selection.getByRole("link", { name: "使用已确认轮进入原型制作" })).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath("scamper-variant-selected.png") });
  const description = "在饮品窗口放置一张甜度和咖啡因对照卡。学生可先试饮，再用对照卡挑选饮品。";
  const validationGoal = "观察学生能否依据对照卡独立选出偏好的饮品。";
  await confirmBrowserGuideFields(page, [
    ["速写点子", "口味对比卡"], ["改造起点", "口味对比卡"], ["SCAMPER 维度", "C"],
    ["改造点子", chosenTitle], ["入选方案", chosenTitle], ["使用过程", description], ["验证目标", validationGoal],
  ]);
  await page.goto(dashboard);
  await expect(page.getByTestId("aidt-stage-save-4")).toHaveAttribute("data-completed", "false");
  await expect(page.getByTestId("aidt-step-5")).toHaveAttribute("aria-disabled", "true");

  await page.goto(roundUrl.href);
  await expect(page.getByTestId("aidt-brainstorm-output")).toHaveCount(0);
  const review = selection.getByRole("region", { name: "完成描述单与分类" });
  await expect(review.getByRole("link", { name: /完善描述单：/ })).toHaveCount(1);
  await review.getByRole("link", { name: `完善描述单：${chosenTitle}`, exact: true }).click();
  await expect.poll(() => urlId("entity")).toBe(chosenId);
  const idea = page.getByRole("region", { name: "点子确认", exact: true });
  await confirmBrowserGuideFields(page, [["使用过程", description], ["验证目标", validationGoal]]);
  await idea.getByRole("textbox", { name: "点子描述草稿", exact: true }).fill(description);
  await idea.getByText("添加描述单配图", { exact: true }).click();
  const file = resolve("e2e/fixtures/aidt-v2/I1-分区牌.png");
  await idea.getByLabel("点子配图选择文件", { exact: true }).setInputFiles(file);
  await idea.getByRole("button", { name: "保存原始材料", exact: true }).click();
  await expect(idea.getByRole("status").filter({ hasText: "原件已保存并回读" })).toBeVisible();
  await idea.getByRole("button", { name: "确认点子产物", exact: true }).click();
  await expect(idea.getByText("点子已确认", { exact: true })).toBeVisible();
  const imageKey = researchMaterialKey("idea", chosenId);
  const reference = AidtResearchMaterial.parse(JSON.parse((await head()).content.draft.fields[imageKey]!));
  const original = await page.request.get(`/__fullstack_api${aidtResearchContentPath(reference)}`, { headers });
  expect(original.status()).toBe(200);
  expect(await original.body()).toEqual(await readFile(file));

  await page.goto(roundUrl.href);
  await review.getByRole("checkbox", { name: `已审阅描述单：${chosenTitle}`, exact: true }).check();
  const classification = review.getByRole("region", { name: "学生点子分类", exact: true });
  await classification.getByRole("checkbox", { name: `${chosenTitle} · 最容易实现的`, exact: true }).check();
  await classification.getByRole("textbox", { name: `${chosenTitle} · 分类理由`, exact: true }).fill("可先用现有试饮杯和纸卡验证。");
  await classification.getByRole("button", { name: "确认本组分类", exact: true }).click();
  await expect(classification.getByTestId("aidt-classification-status")).toHaveText("学生已确认分类");
  await review.getByRole("button", { name: "确认完成本阶段", exact: true }).click();
  await expect(review.getByText("本阶段已确认完成。", { exact: true })).toBeVisible();
  const confirmed = await head();
  const originalRound = readAidtConfirmedBrainstormRounds(confirmed.content.draft, projectId, { sessionId: entityId })[0];
  expect(originalRound).toMatchObject({
    selectedIds: [chosenId], sheetIds: [chosenId], source: { id: hmwId, text: hmwText, revision: definition.revision },
  });
  const output = page.getByTestId("aidt-brainstorm-output");
  await expect(output).toContainText(description);
  const image = output.getByRole("img", { name: "点子配图", exact: true });
  await expect(image).toBeVisible();
  await expect.poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth)).toBeGreaterThan(0);
  await page.screenshot({ path: test.info().outputPath("guided-idea-confirmed.png") });
  await page.goto(dashboard);
  await expect(page.getByTestId("aidt-stage-save-4")).toHaveAttribute("data-completed", "true");
  const stepFive = page.getByTestId("aidt-step-5");
  await expect(stepFive).toHaveAttribute("href", /\?step=5$/);
  await stepFive.click();
  await page.getByTestId("aidt-prototype-directory").getByTestId("aidt-new-entity-card").click();
  const prototype = page.getByRole("dialog", { name: "新建原型", exact: true });
  await prototype.getByRole("combobox", { name: "已确认 Ideation 列表", exact: true }).selectOption(entityId);
  const sourceIdeas = prototype.getByRole("group", { name: "来源点子", exact: true });
  await expect(sourceIdeas.getByRole("checkbox", { name: chosenTitle, exact: true })).toBeVisible();
  await expect(sourceIdeas.getByRole("checkbox", { name: "口味对比卡", exact: true })).toHaveCount(0);
  await expect(sourceIdeas.getByRole("checkbox")).toHaveCount(1);
  await prototype.screenshot({ path: test.info().outputPath("confirmed-idea-only-in-prototype.png") });

  await test.step("Step 5 collects one item at a time and supplies the confirmed Design version to Step 6", async () => {
    await verifyAidtPrototypeIntake({ page, dialog: prototype, projectId, chosenTitle, read,
      source: { revision: confirmed.revision, brainstormId: entityId, ideaIds: [chosenId] } });
  });

  // Reconfirm Step 3 through its authenticated public save contract with a new HMW
  // linked to the same already verified synthetic Step 2 evidence.
  const newHmwId = randomUUID();
  const newHmwText = "我们如何帮助赶课的学生在等餐时找到适合自己的饮品？";
  const nextHmw = { id: newHmwId, text: newHmwText, rationale: "围绕同一访谈线索，具体到等餐期间的选择。",
    personaIds: [personaId], cardIds: [evidenceId], confirmed: false, archived: false };
  const definitionPath = `/__fullstack_api/projects/${projectId}/aidt/stages/3`;
  const pending = structuredClone(definition.content);
  pending.draft.fields[`definitionHmw:${newHmwId}`] = JSON.stringify(nextHmw);
  delete pending.draft.fields.roundCompletion;
  const prepared = await page.request.put(definitionPath, { headers, data: {
    operationId: randomUUID(), expectedRevision: definition.revision, sourceStageRevisions: definition.sourceStageRevisions, content: pending,
  } });
  expect(prepared.ok(), await prepared.text()).toBe(true);
  await page.goto(`${dashboard}?step=3&entity=${newHmwId}`);
  await confirmBrowserGuideFields(page, [
    ["目标用户", "午间赶课的学生"], ["具体场景", "学生排队等餐时顺便选饮品"],
    ["核心阻碍", "排队期间看不清口味差异"], ["期望结果", "轮到点单前找到适合自己的口味"], ["HMW 原稿", newHmwText],
  ]);
  const guideHead = SharedStage.parse((await (await page.request.get(definitionPath, { headers })).json()).stage);
  const revisedContent = structuredClone(guideHead.content);
  const revisedDraft = revisedContent.draft;
  revisedDraft.fields[`definitionHmw:${newHmwId}`] = JSON.stringify({ ...nextHmw, confirmed: true });
  revisedDraft.fields.definitionHmwId = newHmwId;
  revisedDraft.fields.hmw = newHmwText;
  const references = definition.sourceStageRevisions;
  const digest = await aidtRoundDigest(aidtRoundPayload(projectId, 3, revisedDraft, references));
  revisedDraft.fields.roundCompletion = aidtRoundConfirmation(projectId, 3, digest);
  const revisedResponse = await page.request.put(definitionPath, { headers, data: {
    operationId: randomUUID(), expectedRevision: guideHead.revision, sourceStageRevisions: references, content: revisedContent,
  } });
  expect(revisedResponse.ok(), await revisedResponse.text()).toBe(true);
  const revisedDefinition = SharedStage.parse((await revisedResponse.json()).stage);
  expect(revisedDefinition.revision).toBeGreaterThan(definition.revision);

  await page.goto(dashboard);
  await expect(stepFour).toHaveAttribute("href", /\?step=4$/);
  await expect(page.getByTestId("aidt-stage-save-4")).toHaveAttribute("data-completed", "false");
  await expect(stepFive.getByText("待第 04 步确认后解锁", { exact: true })).toBeVisible();
  await page.goto(`${dashboard}?step=5`);
  await expect(page.getByTestId("aidt-stage-access")).toContainText(/请先确认第 4 步/);

  const historicDirectory = `${dashboard}?step=4&hmwRevision=${definition.revision}`;
  await page.goto(historicDirectory);
  const brainstormDirectory = page.getByRole("region", { name: "头脑风暴", exact: true });
  const oldTitle = "午间点单创意";
  const renamedOldTitle = "午间点单创意 · 已留档";
  const oldRoundLink = (title: string) => brainstormDirectory.getByRole("link", { name: `打开「${title}」对话`, exact: true });
  await expect(oldRoundLink(oldTitle)).toBeVisible();
  await brainstormDirectory.getByRole("button", { name: `编辑 ${oldTitle}`, exact: true }).click();
  const rename = page.getByRole("dialog", { name: "编辑头脑风暴", exact: true });
  await rename.getByRole("textbox", { name: "场次名称", exact: true }).fill(renamedOldTitle);
  await rename.getByRole("button", { name: "保存名称", exact: true }).click();
  await expect(oldRoundLink(renamedOldTitle)).toBeVisible();
  expect((await head()).sourceStageRevisions).toEqual(confirmed.sourceStageRevisions);

  await brainstormDirectory.getByTestId("aidt-new-entity-card").click();
  const updatedHmw = dialog.getByRole("combobox", { name: "HMW", exact: true });
  await expect(updatedHmw.getByRole("option", { name: newHmwText, exact: true })).toHaveAttribute("value", newHmwId);
  await updatedHmw.selectOption(newHmwId);
  await dialog.getByRole("textbox", { name: "场次名称", exact: true }).fill("等餐时的饮品选择");
  await dialog.getByRole("button", { name: "开始头脑风暴", exact: true }).click();
  await expect(activity).toContainText(newHmwText);
  await expect(start).toBeVisible();
  await expect.poll(() => urlId("entity")).toMatch(/^brainstorm-/);
  const newRoundId = urlId("entity")!;
  expect(newRoundId).not.toBe(entityId);
  const updatedStage = await head();
  expect(updatedStage.sourceStageRevisions).toContainEqual({ stageId: 3, revision: revisedDefinition.revision });
  expect(readAidtBrainstorm(updatedStage.content.draft.fields, newRoundId)).toMatchObject({
    source: { id: newHmwId, text: newHmwText, revision: revisedDefinition.revision },
    guided: { phase: "sketching" }, candidates: [],
  });
  expect(readAidtConfirmedBrainstormRounds(updatedStage.content.draft, projectId, { sessionId: entityId })[0]).toEqual(originalRound);
  await start.click();
  await share.click();
  await expect(activity.getByRole("textbox", { name: "速写点子", exact: true })).toBeVisible();
  expect(readAidtBrainstorm((await head()).content.draft.fields, newRoundId)?.guided?.phase).toBe("sharing");

  await page.goto(roundUrl.href);
  await expect(page.getByText(/第 03 步已更新，本轮仍使用原 HMW/)).toBeVisible();
  await expect(output).toContainText(description);
  await expect(output.getByRole("link", { name: `第 3 步 V${definition.revision}`, exact: true })).toBeVisible();
  await expect(image).toBeVisible();
  await expect(selection.getByRole("link", { name: "使用已确认轮进入原型制作", exact: true })).toHaveCount(0);
  await page.goto(historicDirectory);
  await brainstormDirectory.getByRole("button", { name: `删除 ${renamedOldTitle}`, exact: true }).click();
  const archive = page.getByRole("dialog", { name: "删除头脑风暴", exact: true });
  await archive.getByRole("button", { name: "确认删除", exact: true }).click();
  await expect(brainstormDirectory.getByText("已删除场次（1）", { exact: true })).toBeVisible();
  const archivedStage = await head();
  expect(readAidtBrainstorm(archivedStage.content.draft.fields, entityId)?.archived).toBe(true);
  expect(readAidtConfirmedBrainstormRounds(archivedStage.content.draft, projectId, { sessionId: entityId, includeArchived: true })[0]).toEqual(originalRound);
  await page.goto(dashboard);
  await expect(stepFive.getByText("待第 04 步确认后解锁", { exact: true })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("new-hmw-locks-prototype.png") });
});

test("six brainstorm methods keep their explicit method, frozen HMW and independent Chat without completing the stage", async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto("/login");
  await page.getByTestId("login-email").fill(FULLSTACK_E2E.leadEmail);
  await page.getByTestId("login-password").fill(FULLSTACK_E2E.leadPassword);
  await page.getByTestId("login-submit").click();
  await expect(page).toHaveURL(/\/home$/);
  await page.getByTestId("rail-aidt").click();
  await page.getByTestId("aidt-new").click();
  await page.getByTestId("project-new-name").fill("六种发散方法 " + randomUUID().slice(0, 8));
  await page.getByTestId("project-new-create").click();
  await expect(page).toHaveURL(/\/aidt\/[^/?]+$/);
  const path = new URL(page.url()).pathname, projectId = path.split("/").pop()!;
  const headers = { Authorization: "Bearer " + await bearerOf(page) };
  const stagePath = "/__fullstack_api/projects/" + projectId + "/aidt/stages/";
  const selectedHmw = { id: "method-hmw", text: "如何帮助午休赶课的学生预估等候时间？" };
  const otherHmw = { id: "method-hmw-other", text: "如何帮助学生看懂领取饮品的顺序？" };
  const { evidenceId, interview, saveConfirmed } = await seedAidtConfirmedResearch(page, projectId, headers);
  const personaId = randomUUID();
  const hmwFields = { rationale: "合成方法交互验收来源", cardIds: [evidenceId], personaIds: [personaId], confirmed: true, archived: false };
  const definition = await saveConfirmed(3, { fields: {
      surpriseStatus: "none", surpriseConfirmed: "true", definitionEvidenceRevision: String(interview.revision),
      [`definitionPersona:${personaId}`]: JSON.stringify({
        id: personaId, name: "午间就餐学生", situation: "午休赶课", behavior: "比较口味和等候时间",
        need: "快速选择并领取饮品", limits: "合成练习，待真实验证", cardIds: [evidenceId], confirmed: true, archived: false,
      }),
      [`definitionHmw:${selectedHmw.id}`]: JSON.stringify({ ...selectedHmw, ...hmwFields }),
      [`definitionHmw:${otherHmw.id}`]: JSON.stringify({ ...otherHmw, ...hmwFields }),
      definitionHmwId: selectedHmw.id, hmw: selectedHmw.text,
    }, ideas: [], selectedIdeaId: "" }, interview);
  const methods = [
    { id: "free", label: "自由联想", prompt: /联想/ },
    { id: "reverse", label: "逆向思考", prompt: /更糟/ },
    { id: "scamper", label: "SCAMPER", prompt: /替代/ },
    { id: "analogy", label: "类比迁移", prompt: /其他领域|不同场景/ },
    { id: "role", label: "换位思考", prompt: /待验证|猜测/ },
    { id: "brainwriting", label: "静默脑写", prompt: /独立|安静/ },
  ] as const;
  const entityIds = new Set<string>(), threadIds = new Set<string>();
  const bindings: { entityId: string; threadId: string; source: typeof selectedHmw & { revision: number } }[] = [];
  let nativeModelRequests = 0;
  page.on("request", request => {
    if (request.method() === "POST" && /\/copilotkit\/agent\/[^/]+\/run$/.test(new URL(request.url()).pathname)) nativeModelRequests += 1;
  });
  const stage4 = async () => (await (await page.request.get(stagePath + "4", { headers })).json()).stage;
  for (const [index, method] of methods.entries()) {
    const chosenHmw = index % 2 === 0 ? selectedHmw : otherHmw;
    const source = { ...chosenHmw, revision: definition.revision };
    await page.goto(path + "?step=4");
    await page.getByRole("region", { name: "头脑风暴", exact: true }).getByTestId("aidt-new-entity-card").click();
    const dialog = page.getByRole("dialog", { name: "新建头脑风暴", exact: true });
    const selector = dialog.getByRole("combobox", { name: "发散方法", exact: true });
    const hmwSelector = dialog.getByRole("combobox", { name: "HMW", exact: true });
    await expect(hmwSelector).toHaveValue("");
    expect(await hmwSelector.getByRole("option").evaluateAll(options => options.map(option => (option as HTMLOptionElement).value).filter(Boolean))).toEqual([selectedHmw.id, otherHmw.id]);
    await expect(selector).toHaveValue(AIDT_GUIDED_BRAINSTORM_METHOD);
    expect(await selector.getByRole("option").evaluateAll(options => options.map(option => (option as HTMLOptionElement).value)))
      .toEqual([AIDT_GUIDED_BRAINSTORM_METHOD, ...methods.map(item => item.id)]);
    const title = "方法验收 · " + method.label;
    await dialog.getByRole("textbox", { name: "场次名称", exact: true }).fill(title);
    await hmwSelector.selectOption(chosenHmw.id);
    await selector.selectOption(method.id);
    await expect(selector.locator("option:checked")).toHaveText(method.label);
    await expect(dialog.getByTestId("aidt-brainstorm-method-guide")).toContainText(method.prompt);
    const count = dialog.getByRole("spinbutton", { name: "希望探索的点子数", exact: true });
    await expect(count).toBeEditable();
    await expect(count).toHaveValue("5");
    await dialog.screenshot({ path: test.info().outputPath("brainstorm-method-" + method.id + ".png") });
    await dialog.getByRole("button", { name: "开始头脑风暴", exact: true }).click();
    await expect.poll(() => new URL(page.url()).searchParams.get("entity")).toMatch(/^brainstorm-/);
    await expect.poll(() => new URL(page.url()).searchParams.get("thread")).toMatch(/^thr_aidt_/);
    const entityId = new URL(page.url()).searchParams.get("entity")!;
    const threadId = new URL(page.url()).searchParams.get("thread")!;
    expect(entityIds.has(entityId)).toBe(false);
    expect(threadIds.has(threadId)).toBe(false);
    entityIds.add(entityId); threadIds.add(threadId);
    bindings.push({ entityId, threadId, source });
    expect(JSON.parse((await stage4()).content.draft.fields["ideaBrainstorm:" + entityId])).toMatchObject({ id: entityId, title, source, method: method.id, count: 5, candidates: [] });
    await page.goto(path + "?step=4");
    const openRound = page.getByRole("link", { name: "打开「" + title + "」对话", exact: true });
    const card = page.getByTestId("aidt-entity-card").filter({ has: openRound });
    await expect(card.getByText(method.label, { exact: true })).toBeVisible();
    await openRound.click();
    await expect.poll(() => new URL(page.url()).searchParams.get("thread")).toBe(threadId);
    await page.reload();
    await expect(composer(page)).toBeVisible();
    await expect.poll(() => new URL(page.url()).searchParams.get("thread")).toBe(threadId);
    expect(new URL(page.url()).searchParams.get("entity")).toBe(entityId);
    expect(JSON.parse((await stage4()).content.draft.fields["ideaBrainstorm:" + entityId])).toMatchObject({ source, method: method.id, count: 5, candidates: [] });
    // No student message was sent, so open the same owned entity's inspector explicitly.
    const outcome = new URL(page.url());
    outcome.searchParams.set("tool", "outcome");
    expect(await openInterview(page, outcome.pathname + outcome.search)).toBe(threadId);
    expect(new URL(page.url()).searchParams.get("entity")).toBe(entityId);
    const output = page.getByTestId("aidt-brainstorm-output");
    await expect(output).toBeVisible();
    await expect(output).toContainText(method.label);
    await expect(output.getByRole("link", { name: "第 3 步 V" + source.revision, exact: true })).toHaveAttribute("href", path + "?step=3&entity=" + chosenHmw.id + "&entityRevision=" + source.revision);
    await expect(page.getByRole("region", { name: "筛选点子", exact: true }).getByRole("link", { name: "进入原型制作", exact: true })).toHaveCount(0);
    await page.goto(path);
    await expect(page.getByTestId("aidt-stage-save-4")).toContainText("已保存草稿");
    await expect(page.getByTestId("aidt-stage-save-4")).toHaveAttribute("data-completed", "false");
  }
  expect(entityIds.size).toBe(6);
  expect(threadIds.size).toBe(6);
  // Archive the original as the team selects another confirmed HMW. Existing rounds retain their frozen source.
  const changedDefinition = structuredClone(definition);
  const changedFields = changedDefinition.content.draft.fields;
  changedFields[`definitionHmw:${selectedHmw.id}`] = JSON.stringify({ ...selectedHmw, ...hmwFields, archived: true });
  changedFields.definitionHmwId = otherHmw.id;
  changedFields.hmw = otherHmw.text;
  expect((await page.request.put(stagePath + "3", { headers, data: { operationId: randomUUID(), expectedRevision: definition.revision,
    sourceStageRevisions: definition.sourceStageRevisions, content: changedDefinition.content } })).ok()).toBe(true);
  for (const binding of bindings.slice(0, 2)) {
    await openInterview(page, path + "?" + new URLSearchParams({ step: "4", entity: binding.entityId, thread: binding.threadId, tool: "outcome" }));
    await expect.poll(() => new URL(page.url()).searchParams.get("thread")).toBe(binding.threadId);
    const output = page.getByTestId("aidt-brainstorm-output");
    await expect(output).toContainText(binding.source.text);
    expect(JSON.parse((await stage4()).content.draft.fields["ideaBrainstorm:" + binding.entityId]).source).toEqual(binding.source);
  }
  await page.goto(path + "?step=4");
  await page.getByRole("region", { name: "头脑风暴", exact: true }).getByTestId("aidt-new-entity-card").click();
  const newRoundHmw = page.getByRole("dialog", { name: "新建头脑风暴", exact: true }).getByRole("combobox", { name: "HMW", exact: true });
  await expect(newRoundHmw).toHaveValue("");
  expect(await newRoundHmw.getByRole("option").evaluateAll(options => options.map(option => (option as HTMLOptionElement).value).filter(Boolean))).toEqual([otherHmw.id]);
  expect(nativeModelRequests).toBe(0);
});

test("directory creation saves named problems, findings, ideas and native Design prototypes before opening their chat", async ({ page }) => {
  test.setTimeout(150_000);
  await page.goto("/login");
  await page.getByTestId("login-email").fill(FULLSTACK_E2E.leadEmail);
  await page.getByTestId("login-password").fill(FULLSTACK_E2E.leadPassword);
  await page.getByTestId("login-submit").click();
  await expect(page).toHaveURL(/\/home$/);
  await page.getByTestId("rail-aidt").click();
  await page.getByTestId("aidt-new").click();
  await page.getByTestId("project-new-name").fill("建卡持久化 " + randomUUID().slice(0, 8));
  await page.getByTestId("project-new-create").click();
  await expect(page).toHaveURL(/\/aidt\/[^/?]+$/);
  const pathname = new URL(page.url()).pathname;
  const threads = new Set<string>();
  const projectId = pathname.split("/").at(-1)!;
  const headers = { Authorization: "Bearer " + await bearerOf(page) };
  type SourceDraft = AidtUiStageDraft;
  let prototypeSource: { revision: number; brainstormId: string; ideaIds: string[]; chosenTitle: string } | undefined;
  const stagesPath = "/__fullstack_api/projects/" + projectId + "/aidt/stages/";
  async function readStage(stageId: number) {
    const response = await page.request.get(stagesPath + stageId, { headers });
    expect(response.ok()).toBe(true);
    const { stage } = await response.json();
    expect(stage).toMatchObject({ projectId, stageId });
    return stage;
  }
  async function seedSourceStage(stageId: number, transform: (previous: SourceDraft) => SourceDraft | void, sourceStageRevisions?: { stageId: number; revision: number }[]) {
    const stage = await readStage(stageId), draft = stage.content.draft;
    const response = await page.request.put(stagesPath + stageId, { headers, data: { operationId: randomUUID(), expectedRevision: stage.revision,
      sourceStageRevisions: sourceStageRevisions ?? stage.sourceStageRevisions, content: { ...stage.content, draft: transform(draft) ?? draft } } });
    expect(response.ok()).toBe(true);
    const saved = (await response.json()).stage, reloaded = await readStage(stageId);
    expect(reloaded.revision).toBe(saved.revision);
    return reloaded;
  }
  function syntheticReviewedSources(draft: SourceDraft, source: { id: string; text: string; revision: number }, images: readonly Awaited<ReturnType<typeof uploadIdeaImage>>[]) {
    // Helper-prepared formal source data. Original images are uploaded/read back
    // through the API below; this does not claim student UI or model acceptance.
    expect(images).toHaveLength(3);
    const items = [
      { title: "合成来源 · 等候比较卡", description: "用纸卡展示两处队列的预计等候。学生比较后选择队列。" },
      { title: "合成来源 · 领取路线图", description: "用箭头展示领取食品的顺序。学生按图寻找领取位置。" },
      { title: "合成来源 · 课间预约单", description: "用纸质清单记录可领取的时段。学生选择合适时段并登记。" },
    ];
    const brainstormId = "brainstorm-directory-" + randomUUID();
    let reviewed: SourceDraft = createAidtBrainstorm(draft, { id: brainstormId, title: "合成目录正式来源轮", source, method: "free", count: 3, candidates: [] });
    reviewed = addAidtBrainstormCandidates(reviewed, brainstormId, [{ messageId: "fixture-" + randomUUID(), items }]);
    const sheetIds = readAidtBrainstorm(reviewed.fields, brainstormId)!.candidates;
    const fixtures = sheetIds.map(id => reviewed.ideas.find(idea => idea.id === id)!);
    for (const [index, idea] of fixtures.entries()) {
      const reference = AidtResearchMaterial.parse(images[index]);
      expect(reference.projectId).toBe(projectId);
      reviewed.fields["ideaFile:" + idea.id] = JSON.stringify(reference);
      reviewed = confirmAidtIdeaFromChat(reviewed, idea.id, idea.description);
    }
    const selectedIds = sheetIds.slice(0, 2);
    reviewed = confirmAidtBrainstormSelection(reviewed, brainstormId, selectedIds);
    let classification = aidtBrainstormRoundClassificationDraft(reviewed, brainstormId, sheetIds);
    classification = setAidtIdeaCategory(classification, fixtures[0]!.id, "easy", true);
    classification = setAidtIdeaClassificationReason(classification, fixtures[0]!.id, "合成分类理由：纸卡材料容易准备。");
    classification = confirmAidtIdeaClassification(classification);
    const fields = Object.fromEntries(Object.values(AIDT_IDEA_CLASSIFICATION_FIELDS).map(key => [key, classification.fields[key]!]));
    reviewed = confirmAidtBrainstormClassification(reviewed, brainstormId, sheetIds, fields);
    const completed = confirmAidtBrainstormCompletion(reviewed, brainstormId, sheetIds, projectId);
    expect(completed).not.toBe(reviewed);
    expect(readAidtConfirmedBrainstormRounds(completed, projectId, { sessionId: brainstormId })[0]).toMatchObject({ sheetIds, selectedIds, legacy: false });
    expect(readAidtIdeaHandoff(completed, projectId)).toMatchObject({ hmw: source, sheetIds, selectedIds });
    return { draft: completed, brainstormId, sheetIds, selectedIds, chosenTitle: fixtures[0]!.title };
  }

  async function uploadIdeaImage(name: string) {
    const buffer = await readFile(resolve("e2e/fixtures/aidt-v2", name));
    const sha256 = createHash("sha256").update(buffer).digest("hex");
    const meta = files.operations.uploadArtifact.in.parse({ projectId, agendaSegmentId: null,
      files: [{ filename: name, sizeBytes: buffer.length, sha256 }], confidential: false,
      visibilityScope: "org-wide", onDuplicate: "use-existing" });
    const uploaded = await page.request.post("/__fullstack_api/projects/" + projectId + "/artifacts/upload", { headers,
      multipart: { meta: JSON.stringify(meta), files: { name, mimeType: "image/png", buffer } } });
    expect(uploaded.status()).toBe(201);
    const { runs } = files.operations.uploadArtifact.out.parse(await uploaded.json());
    expect(runs).toHaveLength(1);
    const runId = runs[0]!.ingestionRunId;
    const original = await page.request.get("/__fullstack_api" + aidtResearchContentPath({ projectId, runId }), { headers });
    expect(original.ok()).toBe(true);
    expect(await original.body()).toEqual(buffer);
    expect(original.headers()["x-content-sha256"]).toBe(sha256);
    expect(original.headers()["x-artifact-id"]).toBe(runs[0]!.artifactId);
    return AidtResearchMaterial.parse({ projectId, runId, artifactId: runs[0]!.artifactId,
      versionId: original.headers()["x-artifact-version-id"], mime: original.headers()["content-type"]?.split(";")[0],
      name, sha256, bytes: buffer.length });
  }

  for (const [step, kind] of [[1, "问题"], [1, "问题"], [3, "意外发现"], [4, "点子"], [4, "头脑风暴"], [5, "原型"]] as const) {
    const title = kind + randomUUID().slice(0, 6);
    const directory = pathname + "?step=" + step;
    if (step === 4) await seedSourceStage(3, draft => {
      const persona = { id: "student", name: "午休赶课的学生", situation: "课间休息", behavior: "先看排队长度", need: "预估排队时间", limits: "合成来源", cardIds: [], confirmed: true, archived: false };
      draft.fields["definitionPersona:" + persona.id] = JSON.stringify(persona);
      for (const [id, text] of [["hmw-primary", "如何帮助学生挑选饮料？"], ["hmw-second", "如何预估等候时间？"]] as const) {
        draft.fields["definitionHmw:" + id] = JSON.stringify({ id, text, rationale: "合成建卡来源", cardIds: [], personaIds: [persona.id], confirmed: true, archived: false });
      }
      draft.fields.definitionHmwId = "hmw-primary";
      draft.fields.hmw = "如何帮助学生挑选饮料？";
    });
    if (step === 5) {
      await seedSourceStage(4, draft => {
        for (const idea of draft.ideas) idea.description = "制作比较卡";
        draft.fields.ideaHandoffIds = JSON.stringify(draft.ideas.map(idea => idea.id));
      });
      // The old single-sentence selection is still an editable draft, not S5 input.
      await page.goto(directory);
      await page.getByTestId("aidt-new-entity-card").click();
      const incomplete = page.getByRole("dialog");
      await incomplete.getByRole("textbox", { name: "原型名称", exact: true }).fill(title);
      await expect(incomplete.getByRole("group", { name: "来源点子", exact: true }).getByRole("checkbox")).toHaveCount(0);
      await expect(incomplete.getByRole("button", { name: "创建原型", exact: true })).toBeDisabled();
      await incomplete.getByRole("button", { name: "取消", exact: true }).click();
      const definitionResponse = await page.request.get("/__fullstack_api/projects/" + projectId + "/aidt/stages/3", { headers });
      expect(definitionResponse.ok()).toBe(true);
      const { stage: definition } = await definitionResponse.json();
      const source = { id: "hmw-second", text: "如何预估等候时间？", revision: definition.revision };
      expect(JSON.parse(definition.content.draft.fields["definitionHmw:" + source.id])).toMatchObject({ id: source.id, text: source.text, confirmed: true, archived: false });
      const original = await readStage(4) as { content: { draft: AidtUiStageDraft } };
      expect(original.content.draft.ideas).toHaveLength(1);
      const existingIdeaId = original.content.draft.ideas[0]!.id;
      const existingIdeaSource = readAidtIdeaHmwSource(original.content.draft, existingIdeaId);
      expect(existingIdeaSource).toMatchObject({ id: source.id, text: source.text, revision: expect.any(Number) });
      expect(existingIdeaSource!.revision).toBeLessThanOrEqual(source.revision);
      const images: Awaited<ReturnType<typeof uploadIdeaImage>>[] = [];
      for (const imageName of ["I1-分区牌.png", "I2-同伴指路.png", "I3-号码牌.png"]) images.push(await uploadIdeaImage(imageName));
      let selectedIds: string[] = [];
      let brainstormId = "";
      let chosenTitle = "";
      const saved = await seedSourceStage(4, draft => {
        const fixture = syntheticReviewedSources(draft, source, images);
        Object.assign(draft, fixture.draft);
        selectedIds = fixture.selectedIds;
        brainstormId = fixture.brainstormId;
        chosenTitle = fixture.chosenTitle;
      }, [{ stageId: 3, revision: source.revision }]);
      expect(JSON.parse(saved.content.draft.fields.ideaHmwSource)).toEqual(source);
      expect(readAidtIdeaHmwSource(saved.content.draft, existingIdeaId)).toEqual(existingIdeaSource);
      expect(readAidtIdeaHandoff(saved.content.draft, projectId)?.selectedIds).toEqual(selectedIds);
      prototypeSource = { revision: saved.revision, brainstormId, ideaIds: [selectedIds[0]!], chosenTitle };
      test.info().annotations.push({ type: "fixture-scope", description: "Directory-only fixture: three original images are API uploaded and byte/hash/version read back; formal source round, classification and sheets are helper-prepared API data. This is not UI upload, model or full teaching-journey acceptance." });
    }
    await page.goto(directory);
    if (kind === "点子") await page.getByRole("button", { name: "新建点子", exact: true }).click();
    else if (kind === "头脑风暴") await page.getByRole("region", { name: "头脑风暴", exact: true }).getByTestId("aidt-new-entity-card").click();
    else await page.getByTestId("aidt-new-entity-card").click();
    if (step === 3) await page.getByRole("button", { name: "新建" + kind, exact: true }).click();
    {
      const dialog = page.getByRole("dialog");
      await dialog.getByRole("textbox", { name: /名称/ }).fill(title);
      await dialog.getByTestId("card-create-tag-input").fill("课堂 QA");
      if (kind === "点子") await dialog.getByLabel("来源 HMW").selectOption("hmw-second");
      if (kind === "头脑风暴") {
        await dialog.getByRole("combobox", { name: "HMW", exact: true }).selectOption("hmw-second");
        await dialog.getByRole("combobox", { name: "发散方法" }).selectOption("reverse");
        await dialog.getByRole("spinbutton", { name: "希望探索的点子数" }).fill("7");
      }
      if (kind === "原型") {
        const sources = dialog.getByRole("group", { name: "来源点子", exact: true });
        const rounds = dialog.getByRole("combobox", { name: "已确认 Ideation 列表", exact: true });
        await expect(rounds).toHaveValue("");
        await expect(sources.getByRole("checkbox")).toHaveCount(0);
        await expect(dialog.getByRole("button", { name: "创建原型", exact: true })).toBeDisabled();
        await rounds.selectOption(prototypeSource!.brainstormId);
        await expect(sources.getByRole("checkbox")).toHaveCount(3);
        for (const checkbox of await sources.getByRole("checkbox").all()) await expect(checkbox).not.toBeChecked();
        await expect(dialog.getByRole("button", { name: "创建原型", exact: true })).toBeDisabled();
        await sources.getByRole("checkbox", { name: prototypeSource!.chosenTitle, exact: true }).check();
        await expect(dialog.getByRole("button", { name: "创建原型", exact: true })).toBeEnabled();
      }
      const screenshot = kind === "头脑风暴" ? "stage-4-brainstorm-dialog.png" : "stage-" + step + "-creation-dialog.png";
      await page.screenshot({ path: test.info().outputPath(screenshot) });
      const submit = dialog.locator('button[type="submit"]');
      if (!threads.size) {
        const pattern = "**/projects/*/aidt/stages/1";
        let lost: { operationId: string } | undefined;
        await page.route(pattern, async route => {
          if (route.request().method() !== "PUT" || lost) return route.continue();
          lost = route.request().postDataJSON();
          const committed = await route.fetch();
          expect(committed.ok()).toBe(true);
          await route.abort("failed");
        });
        await submit.click();
        await expect(dialog.getByRole("alert")).toBeVisible();
        const retry = page.waitForRequest(request => request.method() === "PUT" && request.url().endsWith("/aidt/stages/1"));
        await submit.click();
        expect((await retry).postDataJSON().operationId).toBe(lost?.operationId);
        await page.unroute(pattern);
      } else await submit.click();
    }
    await expect.poll(() => new URL(page.url()).searchParams.get("thread")).toMatch(/^thr_aidt_/);
    const created = new URL(page.url());
    const id = created.searchParams.get("entity")!;
    const thread = created.searchParams.get("thread")!;
    expect(id).toBeTruthy();
    if (step === 4) {
      const { stage } = await (await page.request.get("/__fullstack_api/projects/" + projectId + "/aidt/stages/4", { headers })).json();
      const definition = await (await page.request.get("/__fullstack_api/projects/" + projectId + "/aidt/stages/3", { headers })).json();
      const hmw = { id: "hmw-second", text: "如何预估等候时间？", revision: definition.stage.revision };
      if (kind === "头脑风暴") {
        expect(JSON.parse(stage.content.draft.fields["ideaBrainstorm:" + id])).toMatchObject({ id, title, source: hmw, method: "reverse", count: 7 });
      } else expect(JSON.parse(stage.content.draft.fields["ideaHmwSource:" + id])).toEqual(hmw);
    }
    if (step === 5) {
      const viewport = page.viewportSize()!;
      await page.setViewportSize({ width: 1200, height: 650 });
      const messages = page.getByTestId("copilotkit-v2-messages");
      const prototype = messages.getByRole("region", { name: "原型对话操作" });
      await expect(prototype.getByRole("textbox", { name: "可编辑文字设计" })).toBeVisible();
      await messages.hover({ position: { x: 20, y: 30 } });
      await page.mouse.wheel(0, 1800);
      await expect(prototype.getByRole("button", { name: "确认本原型", exact: true })).toBeInViewport();
      await expect(composer(page)).toBeInViewport();
      await page.setViewportSize(viewport);
      const response = await page.request.get("/__fullstack_api/projects/" + projectId + "/aidt/stages/5", { headers });
      expect(response.ok()).toBe(true);
      const { stage } = await response.json();
      const entity = JSON.parse(stage.content.draft.fields["prototypeEntity:" + id]);
      expect(JSON.parse(entity.prototypeIdeaSource)).toEqual({ revision: prototypeSource!.revision, brainstormId: prototypeSource!.brainstormId, ideaIds: prototypeSource!.ideaIds });
      const entityDraft = readAidtPrototypeEntityDraft(stage.content.draft, id);
      expect(entityDraft && readAidtPrototypeInputSelection(entityDraft)).toEqual({
        revision: prototypeSource!.revision, brainstormId: prototypeSource!.brainstormId, ideaIds: prototypeSource!.ideaIds,
      });
    }
    expect(threads.has(thread)).toBe(false);
    threads.add(thread);
    await page.goto(directory);
    const card = page.locator('a[href*="entity=' + id + '"]').first();
    await expect(card).toBeVisible();
    await expect(card.locator("xpath=ancestor::li[1]").getByRole("list", { name: "卡片标签" })).toContainText("课堂 QA");
    await card.click();
    await expect.poll(() => new URL(page.url()).searchParams.get("thread")).toBe(thread);
    await page.reload();
    await expect(composer(page)).toBeVisible();
    expect(new URL(page.url()).searchParams.get("entity")).toBe(id);
  }
});
