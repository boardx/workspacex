import { createHash, randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { files } from "@repo/contracts";
import { AidtContextReceipt, AidtContextSelector } from "@repo/contracts/aidt-run-context";
import { AidtResearchMaterial, aidtResearchContentPath, researchMaterialKey } from "@repo/contracts/aidt-workshop/aidt-research-material-reference";
import { aidtRoundConfirmation, aidtRoundDigest, aidtRoundPayload } from "@repo/contracts/aidt-workshop/aidt-round-completion";
import { FULLSTACK_E2E } from "./fullstack-smoke-fixture";
import { bearerOf, sendViaWorkbench, type PersistedMessage } from "./chat-v2-send";

function routeId(page: Page, key: string) {
  return new URL(page.url()).searchParams.get(key);
}

test("AIDT Step 3 advances one sent item at a time in each native definition Chat", async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto("/login");
  await page.getByTestId("login-email").fill(FULLSTACK_E2E.leadEmail);
  await page.getByTestId("login-password").fill(FULLSTACK_E2E.leadPassword);
  await page.getByTestId("login-submit").click();
  await expect(page).toHaveURL(/\/home$/);
  await page.getByTestId("rail-aidt").click();
  await page.getByTestId("aidt-new").click();
  await page.getByTestId("project-new-name").fill(`综合定义 ${randomUUID().slice(0, 8)}`);
  await page.getByTestId("project-new-create").click();
  await expect(page).toHaveURL(/\/aidt\/[^/?]+$/);
  const projectUrl = page.url();
  const projectId = new URL(projectUrl).pathname.split("/").at(-1)!;
  const evidenceId = randomUUID();
  const headers = { Authorization: "Bearer " + await bearerOf(page) };
  const stageApi = `/__fullstack_api/projects/${projectId}/aidt/stages`;
  const confirmedPrerequisites: { stageId: number; revision: number }[] = [];
  const topic = "学生如何在午间点单时比较饮品口味？";
  const note = "合成访谈笔记：午间学生站在食堂点单，先比较两款饮品的口味。";
  const name = `U01-合成访谈-${evidenceId.slice(0, 8)}.txt`;
  const buffer = Buffer.from(note);
  const sha256 = createHash("sha256").update(buffer).digest("hex");
  const meta = files.operations.uploadArtifact.in.parse({ projectId, agendaSegmentId: null,
    files: [{ filename: name, sizeBytes: buffer.length, sha256 }], confidential: false,
    visibilityScope: "org-wide", onDuplicate: "use-existing" });
  const uploaded = await page.request.post(`/__fullstack_api/projects/${projectId}/artifacts/upload`, {
    headers, multipart: { meta: JSON.stringify(meta), files: { name, mimeType: "text/plain", buffer } },
  });
  expect(uploaded.status(), await uploaded.text()).toBe(201);
  const { runs } = files.operations.uploadArtifact.out.parse(await uploaded.json());
  expect(runs).toHaveLength(1);
  const { ingestionRunId: runId, artifactId } = runs[0]!;
  const original = await page.request.get(`/__fullstack_api${aidtResearchContentPath({ projectId, runId })}`, { headers });
  expect(original.ok()).toBe(true);
  expect(await original.body()).toEqual(buffer);
  expect(original.headers()["x-content-sha256"]).toBe(sha256);
  expect(original.headers()["x-artifact-id"]).toBe(artifactId);
  const source = AidtResearchMaterial.parse({ projectId, runId, artifactId, name, sha256, bytes: buffer.length,
    versionId: original.headers()["x-artifact-version-id"], mime: original.headers()["content-type"]?.split(";")[0] });
  const sourceKey = `interviewMaterial:${evidenceId}:${source.artifactId}`;
  const snapshots = [
    { fields: { rewrittenTheme: topic } },
    {
      fields: {
        interviewObject: "午间学生",
        [`interviewConfirmed:${evidenceId}`]: "true",
        [sourceKey]: JSON.stringify(source),
        [researchMaterialKey("source", evidenceId)]: JSON.stringify(source),
        [`interviewTranscript:${evidenceId}`]: JSON.stringify({ sourceKey, text: note, locator: "第 1 行", checked: true }),
        [`interviewRecord:${evidenceId}`]: JSON.stringify({
          version: 1, id: evidenceId, code: "U01", displayName: "午间学生",
          topic, topicRevision: 1, goal: "如何比较口味", original: "如何比较？", adopted: "当时如何判断口味？", guideConfirmed: true,
          consent: { observedAt: new Date().toISOString(), notes: true, audio: false, photos: false },
        }),
      },
      discoveryCards: [{ id: evidenceId, participantCode: "U01", headlineKind: "student-summary" as const, headline: "难以比较口味", context: "午间点单", quote: "", sourceRef: `${name} · 第 1 行`, photoRef: "" }],
    },
  ];
  // Save confirmed prerequisites through the normal service. The test exercises Step 3 in the browser.
  for (const [index, snapshot] of snapshots.entries()) {
    const stageId = index + 1;
    const draft = { ...snapshot, fields: { ...snapshot.fields } as Record<string, string>, ideas: [], selectedIdeaId: "" };
    const sourceStageRevisions = confirmedPrerequisites.slice(-1);
    const digest = await aidtRoundDigest(aidtRoundPayload(projectId, stageId, draft, sourceStageRevisions));
    const saved = await page.request.put(`${stageApi}/${stageId}`, {
      headers, data: { operationId: randomUUID(), expectedRevision: 0, sourceStageRevisions,
        content: { schemaVersion: 1, draft: { ...draft, fields: { ...draft.fields, roundCompletion: aidtRoundConfirmation(projectId, stageId, digest) } } } },
    });
    expect(saved.status(), await saved.text()).toBe(200);
    confirmedPrerequisites.push({ stageId, revision: (await saved.json()).stage.revision });
  }
  const sourceRevision = confirmedPrerequisites[1]!.revision;
  const readIntake = async (entityId: string) => {
    const response = await page.request.get(`${stageApi}/3/entities/${entityId}/intake`, { headers });
    return { status: response.status(), data: await response.json() };
  };
  const readDefinition = async () => {
    const result = await page.request.get(`${stageApi}/3`, { headers });
    expect(result.status()).toBe(200);
    return (await result.json()).stage;
  };
  await page.reload();
  await page.getByTestId("aidt-step-3").click();
  const directory = page.getByTestId("aidt-definition-directory");
  await expect(directory).toBeVisible();
  const composer = page.getByTestId("copilotkit-v2-input");
  const demo = page.getByRole("button", { name: "填入演示资料", exact: true });
  const expectField = async (entityId: string, id: string, label: string) => {
    await expect.poll(() => readIntake(entityId)).toMatchObject({ status: 200, data: { phase: "collecting", nextField: { id, label } } });
    await expect(page.getByText(`当前示例 · ${label}`, { exact: true })).toBeVisible();
  };
  await expect(composer).toHaveCount(0);
  const newCard = directory.getByTestId("aidt-new-entity-card");
  await newCard.click();
  await expect(page.getByRole("dialog").getByRole("button", { name: "新建画像" })).toBeDisabled();
  await page.getByRole("dialog").getByRole("button", { name: "新建意外发现" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: "卡片名称" }).fill("午休发现");
  await dialog.getByRole("button", { name: "创建意外发现" }).click();
  await expect(composer).toBeVisible();
  const artifact = page.getByRole("region", { name: "对话产物确认" });
  const confirm = artifact.getByRole("button", { name: "确认当前产物", exact: true });
  const surpriseEntity = routeId(page, "entity")!;
  await expectField(surpriseEntity, "priorBelief", "原先想法");
  await expect(confirm).toHaveCount(0);
  await page.setViewportSize({ width: 1200, height: 650 });
  await artifact.getByRole("button", { name: "编辑草稿和来源", exact: true }).click();
  await expect(artifact.getByRole("button", { name: "收起编辑区", exact: true })).toHaveAttribute("aria-expanded", "true");
  await artifact.getByRole("radio", { name: "有意外发现" }).check();
  await expect(artifact.getByRole("textbox", { name: "原先我们怎么想", exact: true })).toBeVisible();
  await expect(artifact.getByRole("textbox", { name: "意外发现的原始材料与定位", exact: true })).toBeVisible();
  const messages = page.getByTestId("copilotkit-v2-messages");
  const footer = messages.getByTestId("aidt-surprise-confirm");
  await messages.hover();
  await page.mouse.wheel(0, 1800);
  await expect(footer).toBeInViewport();
  await expect(composer).toBeInViewport();
  await artifact.getByRole("radio", { name: "暂无意外发现" }).check();
  await expect(confirm).toBeEnabled();
  await confirm.click();
  await expect(artifact.getByText("意外发现 · 已确认", { exact: true })).toBeVisible();
  await expect.poll(() => readIntake(surpriseEntity)).toMatchObject({ status: 200, data: { phase: "confirmed", nextField: null } });
  await expect(demo).toHaveCount(0);
  await page.getByRole("link", { name: "返回产物列表" }).click();
  const newPersona = page.getByRole("dialog").getByRole("button", { name: "新建画像" });
  const personas = directory.getByRole("link", { name: "打开用户画像对话" });
  await newCard.click();
  await newPersona.click();
  await dialog.getByLabel("卡片名称").fill("访谈画像 " + randomUUID().slice(0, 5));
  await dialog.getByRole("checkbox", { name: /U01/ }).check();
  await dialog.getByRole("button", { name: "创建画像" }).click();
  await expect.poll(() => routeId(page, "thread")).toMatch(/^thr_aidt_/);
  await page.getByRole("link", { name: "返回产物列表" }).click();
  await expect(personas).toHaveCount(1);
  await newCard.click();
  await newPersona.click();
  await dialog.getByLabel("卡片名称").fill("访谈画像 " + randomUUID().slice(0, 5));
  await dialog.getByRole("checkbox", { name: /U01/ }).check();
  await dialog.getByRole("button", { name: "创建画像" }).click();
  await expect.poll(() => routeId(page, "thread")).toMatch(/^thr_aidt_/);
  await page.getByRole("link", { name: "返回产物列表" }).click();
  await expect(personas).toHaveCount(2);
  const first = (await personas.nth(0).getAttribute("href"))!;
  const second = (await personas.nth(1).getAttribute("href"))!;
  expect(first).not.toBe(second);
  await personas.nth(0).click();
  await expect(composer).toBeVisible();
  await expect.poll(() => routeId(page, "thread")).toBeTruthy();
  const firstThread = routeId(page, "thread")!;
  const firstEntity = routeId(page, "entity")!;
  await expectField(firstEntity, "personaSituation", "典型情境");
  await expect(confirm).toHaveCount(0);
  const beforeFill = await readIntake(firstEntity);
  await demo.click();
  await expect(composer).toHaveValue(/^典型情境：[^\n]+\n（演示资料）$/);
  expect(await readIntake(firstEntity)).toEqual(beforeFill);

  const send = async (message: string) => {
    const current = await readDefinition();
    const request = await sendViaWorkbench(page, message);
    const selector = AidtContextSelector.parse(request.postDataJSON().forwardedProps?.aidtContext);
    expect(selector).toMatchObject({ projectId, stageId: 3, entityId: firstEntity, stageRevisions: [{ stageId: 3, revision: current.revision }] });
    let runId: string | null | undefined;
    await expect.poll(async () => {
      const response = await page.request.get(`/__fullstack_api/chat/threads/${firstThread}/messages?limit=100`, { headers });
      if (!response.ok()) return false;
      const { messages }: { messages: PersistedMessage[] } = await response.json();
      runId = messages.find(row => row.authorKind === "human" && row.text === message)?.agentRunId;
      return Boolean(runId && messages.some(row => row.authorKind === "agent" && row.agentRunId === runId));
    }, { timeout: 60_000 }).toBe(true);
    const receipt = await page.request.get(`/__fullstack_api/agent-runs/${runId}/aidt-context`, { headers });
    expect(receipt.status(), await receipt.text()).toBe(200);
    expect(AidtContextReceipt.parse(await receipt.json()).entityReferences).toContainEqual({ stageId: 2, revision: sourceRevision, entityId: evidenceId });
  };
  await send("典型情境：午休时在食堂点单\n用户行为：比较两款饮品的口味");
  await expectField(firstEntity, "personaBehavior", "用户行为");
  await composer.fill("第一张画像尚未发送的草稿");
  await page.goto(second);
  await expect(composer).toBeVisible();
  await expect.poll(() => routeId(page, "thread")).toBeTruthy();
  const secondThread = routeId(page, "thread");
  const secondEntity = routeId(page, "entity");
  expect(firstEntity).toBeTruthy();
  expect(secondEntity).toBeTruthy();
  expect(secondEntity).not.toBe(firstEntity);
  expect(secondThread).not.toBe(firstThread);
  await expect(composer).toHaveValue("");
  await expectField(secondEntity!, "personaSituation", "典型情境");
  await page.reload();
  await expect(composer).toBeVisible();
  await expect.poll(() => routeId(page, "thread")).toBe(secondThread);
  await expect.poll(() => routeId(page, "entity")).toBe(secondEntity);
  await page.goto(`${projectUrl}?step=3`);
  await expect(directory).toBeVisible();
  await expect(composer).toHaveCount(0);
  await page.goto(first);
  await expect(composer).toBeVisible();
  await expect.poll(() => routeId(page, "thread")).toBe(firstThread);
  await expectField(firstEntity, "personaBehavior", "用户行为");
  await expect(composer).toHaveValue("第一张画像尚未发送的草稿");
  await composer.clear();
  await demo.click();
  await expect(composer).toHaveValue(/^用户行为：[^\n]+\n（演示资料）$/);
  const behavior = "比较两款饮品的甜度";
  const need = "点单前能看清口味差异";
  await send(`用户行为：${behavior}`);
  await expectField(firstEntity, "personaNeed", "核心需求");
  const storedBeforeReview = await readDefinition();
  await send(`核心需求：${need}`);
  await expect.poll(() => readIntake(firstEntity)).toMatchObject({ status: 200, data: { phase: "reviewing", nextField: null } });
  await expect(demo).toHaveCount(0);
  expect(await readDefinition()).toEqual(storedBeforeReview);
  await expect(confirm).toHaveCount(0);
  await artifact.getByLabel("用户情境", { exact: true }).fill("午休时在食堂点单");
  await artifact.getByLabel("可观察的行为", { exact: true }).fill(behavior);
  await artifact.getByLabel("需求", { exact: true }).fill(need);
  await expect(confirm).toBeEnabled();
  expect(await readDefinition()).toEqual(storedBeforeReview);
  await confirm.click();
  await expect(artifact.getByText("用户画像 · 已确认", { exact: true })).toBeVisible();
  await expect.poll(() => readIntake(firstEntity)).toMatchObject({ status: 200, data: { phase: "confirmed", nextField: null } });
  const saved = await readDefinition();
  expect(saved.sourceStageRevisions).toContainEqual({ stageId: 2, revision: sourceRevision });
  expect(JSON.parse(saved.content.draft.fields[`definitionPersona:${firstEntity}`])).toMatchObject({
    confirmed: true, cardIds: [evidenceId], behavior, need,
  });
  await page.reload();
  await expect(artifact.getByText("用户画像 · 已确认", { exact: true })).toBeVisible();
  await expect(demo).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath("aidt-step3-confirmed-persona.png"), fullPage: true });
});
