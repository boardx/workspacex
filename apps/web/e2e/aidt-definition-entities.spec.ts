import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { AidtContextReceipt, AidtContextSelector } from "@repo/contracts/aidt-run-context";
import { seedAidtConfirmedResearch } from "./aidt-confirmed-prerequisites";
import { confirmBrowserGuideFields } from "./aidt-guide-fixture";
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
  const headers = { Authorization: "Bearer " + await bearerOf(page) };
  const stageApi = `/__fullstack_api/projects/${projectId}/aidt/stages`;
  const { evidenceId, interview } = await seedAidtConfirmedResearch(page, projectId, headers);
  const sourceRevision = interview.revision;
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
  const stepThree = page.getByTestId("aidt-step-3");
  await expect(stepThree).toHaveAttribute("href", /\?step=3$/);
  await stepThree.click();
  const directory = page.getByTestId("aidt-definition-directory");
  await expect(directory).toBeVisible();
  const composer = page.getByTestId("copilotkit-v2-input");
  const fillField = page.getByRole("button", { name: "填写当前项", exact: true });
  const expectField = async (entityId: string, id: string, label: string) => {
    await expect.poll(() => readIntake(entityId)).toMatchObject({ status: 200, data: { phase: "collecting", nextField: { id, label } } });
    const input = page.getByText(`当前输入 · ${label}`, { exact: true });
    await expect(input).toBeAttached();
    const details = input.locator("xpath=ancestor::details[1]");
    await expect(async () => {
      if (await details.getAttribute("open") === null) await details.locator(":scope > summary").click();
      await expect(input).toBeVisible({ timeout: 1_000 });
    }).toPass({ timeout: 10_000 });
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
  await confirmBrowserGuideFields(page, [
    ["原先判断", "原来判断学生点单前都会先查看口味说明。"],
    ["意外发现", "这一轮合成笔记没有记录足以改变判断的新发现。"],
  ]);
  const editSources = artifact.getByRole("button", { name: "编辑草稿和来源", exact: true });
  if (await editSources.isVisible()) await editSources.click();
  await artifact.getByRole("radio", { name: "暂无意外发现" }).check();
  await expect(confirm).toBeEnabled();
  await confirm.click();
  await expect(artifact.getByText("意外发现 · 已确认", { exact: true })).toBeVisible();
  await expect.poll(() => readIntake(surpriseEntity)).toMatchObject({ status: 200, data: { phase: "confirmed", nextField: null } });
  await expect(fillField).toHaveCount(0);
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
  await fillField.click();
  await expect(composer).toHaveValue("典型情境：");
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
    const response = await request.response();
    expect(response?.ok()).toBe(true);
    expect(await response!.finished()).toBeNull();
    await expect(page.getByTestId("copilotkit-v2-send")).not.toHaveAttribute("title", /停止/);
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
  await fillField.click();
  await expect(composer).toHaveValue("用户行为：");
  const behavior = "比较两款饮品的甜度";
  const need = "点单前能看清口味差异";
  await send(`用户行为：${behavior}`);
  await expectField(firstEntity, "personaNeed", "核心需求");
  const storedBeforeReview = await readDefinition();
  await send(`核心需求：${need}`);
  await expect.poll(() => readIntake(firstEntity)).toMatchObject({ status: 200, data: { phase: "reviewing", nextField: null } });
  await expect(fillField).toHaveCount(0);
  expect(await readDefinition()).toEqual(storedBeforeReview);
  await expect(confirm).toHaveCount(0);
  await confirmBrowserGuideFields(page, [
    ["画像名称", "午休赶课的学生"], ["核心需求", need], ["画像侧重点", "突出点单时的决策需求"],
    ["目标用户", "午休赶课且在食堂选饮品的学生"], ["具体场景", "午休时在食堂点单"],
    ["核心阻碍", "柜台信息没有直接呈现两种饮品的口味差异"], ["期望结果", "点单前能看清口味差异"],
  ]);
  const reviewed = await readDefinition();
  await expect(artifact.getByRole("textbox", { name: "用户情境", exact: true })).toHaveValue("午休时在食堂点单");
  await expect(artifact.getByRole("textbox", { name: "需求", exact: true })).toHaveValue(need);
  await artifact.getByRole("textbox", { name: "可观察的行为", exact: true }).fill(behavior);
  await expect(confirm).toBeEnabled();
  expect(await readDefinition()).toEqual(reviewed);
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
  await expect(fillField).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath("aidt-step3-confirmed-persona.png"), fullPage: true });
});
