import { resolve } from "node:path";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { designPrototype, designWorkbench } from "@repo/contracts";
import { AidtIntakeState, SharedStage, operations as aidtStageOperations } from "@repo/contracts/aidt-stages";
import { readAidtTestGroups } from "@repo/contracts/aidt-workshop/aidt-test-groups";
import { readAidtPrototypeReference } from "@repo/contracts/aidt-workshop/aidt-prototype-reference";
import { readAidtGuideMaterials } from "@repo/contracts/aidt-workshop/guide";
import { readAidtPrototypeEntityDraft, readAidtPrototypeInputSelection } from "../features/aidt/lib/aidt-prototype-handoff";
import { openCardTools, returnToCardGuide } from "./aidt-card-tools";
import { confirmBrowserGuideFields } from "./aidt-guide-fixture";
import { sendViaWorkbench } from "./chat-v2-send";

const verificationQuestion = "赶课学生能否在十秒内用对照卡找出咖啡因较少的饮品？";
const prototypeType = "饮品窗口的静态对照卡和试饮入口示意图。";
const situation = "赶课学生在午间排到饮品窗口，想快速比较两个选项。";
const inputs = [
  ["verificationQuestion", "验证问题", verificationQuestion],
  ["beforeTestBelief", "测试前看法", "把两款饮品放在同一张卡上应该更容易比较。"],
  ["verificationBasis", "已有依据", "本轮有合成访谈练习和已确认的点子描述，仍待真实验证。"],
  ["verificationLimits", "验证范围", "静态图只核对信息理解与操作意向，实际点单行为待测试。"],
  ["type", "原型形式", prototypeType],
  ["situation", "使用情境", situation],
  ["task", "可观察的任务", "请指出咖啡因较少的饮品，并告诉我到哪里申请试饮。"],
] as const;
const nativeLinks = designPrototype.PrototypeLink.array().array().optional();
const nativeSummary = designWorkbench.PrototypeVersionSummary.extend({ links: nativeLinks });
const nativeVersion = designWorkbench.PrototypeVersion.extend({ links: nativeLinks });

export async function verifyAidtPrototypeIntake({ page, dialog, projectId, source, chosenTitle, read }: {
  page: Page;
  dialog: Locator;
  projectId: string;
  source: { revision: number; brainstormId: string; ideaIds: string[] };
  chosenTitle: string;
  read: (path: string) => Promise<unknown>;
}) {
  const getStage = async (stageId: 5 | 6) => SharedStage.parse(aidtStageOperations.get.out.parse(
    await read(`/__fullstack_api/projects/${projectId}/aidt/stages/${stageId}`),
  ).stage);
  const routeId = (key: string) => new URL(page.url()).searchParams.get(key);
  const name = "试饮对照卡 · 合成原型";
  await dialog.getByRole("textbox", { name: "原型名称", exact: true }).fill(name);
  await dialog.getByRole("checkbox", { name: chosenTitle, exact: true }).check();
  await dialog.getByRole("button", { name: "创建原型", exact: true }).click();
  await expect.poll(() => routeId("entity")).toBeTruthy();
  await expect.poll(() => routeId("thread")).toMatch(/^thr_aidt_/);
  const designId = routeId("entity")!;
  await openCardTools(page);
  const stageSavePath = `/projects/${projectId}/aidt/stages/5`;
  const entityDraft = async () => readAidtPrototypeEntityDraft((await getStage(5)).content.draft, designId)!;
  const intake = async () => AidtIntakeState.parse(await read(`/__fullstack_api/projects/${projectId}/aidt/stages/5/entities/${designId}/intake`));
  const designApi = `/__fullstack_api/pm-designs/${encodeURIComponent(designId)}`;
  const workbench = page.getByRole("region", { name: "原型对话操作", exact: true });
  const editor = page.getByTestId("copilotkit-v2-input");
  const fillCurrent = page.getByRole("button", { name: "填写当前项", exact: true });
  const saveDraft = workbench.getByRole("button", { name: "保存原型草稿", exact: true });
  const confirmQuestion = workbench.getByRole("button", { name: "确认验证问题", exact: true });
  const confirmPrototype = workbench.getByRole("button", { name: "确认本原型", exact: true });
  const next = page.getByTestId("aidt-stage-next");
  expect(readAidtPrototypeInputSelection(await entityDraft())).toEqual(source);
  await expect(workbench).toBeVisible();
  const ideaSource = workbench.locator("section").filter({ has: page.getByRole("heading", { name: "本轮入选点子", exact: true }) });
  await expect(ideaSource).toContainText(`固定引用第 4 步 V${source.revision}`);
  await expect(ideaSource).toContainText(chosenTitle);
  const sourceLink = ideaSource.getByRole("link", { name: "查看已确认来源列表", exact: true });
  const sourceUrl = new URL((await sourceLink.getAttribute("href"))!, page.url());
  expect(sourceUrl.searchParams.get("entity")).toBe(source.brainstormId);
  expect(sourceUrl.searchParams.get("entityRevision")).toBe(String(source.revision));
  await expect(confirmQuestion).toHaveCount(0);
  await expect(confirmPrototype).toHaveCount(0);

  for (const [index, [id, label, value]] of inputs.entries()) {
    const finalField = index === inputs.length - 1;
    await expect.poll(intake).toMatchObject({ phase: "collecting", nextField: { id, label } });
    await expect(page.getByText(`当前输入 · ${label}`, { exact: true })).toBeVisible();
    await fillCurrent.click();
    await expect(editor).toHaveValue(`${label}：`);
    expect(await intake()).toMatchObject({ nextField: { id } });
    expect((await entityDraft()).fields[id] ?? "").toBe("");
    await sendViaWorkbench(page, `${label}：${value}`);
    const action = finalField ? confirmQuestion : saveDraft;
    await expect(action).toBeEnabled({ timeout: 15_000 });
    expect((await entityDraft()).fields[id] ?? "").toBe("");
    if (!finalField) await expect(confirmQuestion).toHaveCount(0);
    await expect(confirmPrototype).toHaveCount(0);
    await action.click();
    await expect.poll(async () => (await entityDraft()).fields[id]).toBe(value);
    if (index === 0) {
      await page.reload();
      await expect(page.getByText("当前输入 · 测试前看法", { exact: true })).toBeVisible();
      expect((await entityDraft()).fields.verificationQuestion).toBe(verificationQuestion);
      await page.screenshot({ path: test.info().outputPath("prototype-intake-resumed.png") });
    }
  }
  await expect.poll(intake).toMatchObject({ phase: "reviewing", nextField: null });
  await expect(confirmPrototype).toHaveCount(0);
  await expect(next).toHaveCount(0);

  const visualBrief = "展示饮品窗口的双列对照卡和试饮入口，使用易辨认的静态界面。";
  await returnToCardGuide(page);
  await confirmBrowserGuideFields(page, [["原型用途", situation], ["展示图说明", visualBrief], ["原型形式", prototypeType]]);
  await expect.poll(async () => readAidtGuideMaterials(await getStage(5), 5, designId)).toMatchObject({
    purpose: situation, visualBrief, prototypeType,
  });
  await openCardTools(page);

  const textDesign = workbench.getByTestId("aidt-prototype-text-design");
  await textDesign.getByRole("textbox", { name: "可编辑文字设计", exact: true }).fill(
    "窗口摆放一张双列饮品对照卡，标出甜度和咖啡因。学生找到咖啡因较少的饮品后，指向卡片上的试饮入口。本轮观察能否快速理解标签，真实点单效果待验证。",
  );
  const [savedText] = await Promise.all([
    page.waitForResponse(response => response.request().method() === "PUT"
      && new URL(response.url()).pathname.endsWith(stageSavePath), { timeout: 15_000 }),
    textDesign.getByRole("button", { name: "保存文字设计", exact: true }).click({ timeout: 15_000 }),
  ]);
  expect(savedText.ok(), await savedText.text()).toBe(true);
  await textDesign.getByRole("button", { name: "确认已保存文字设计", exact: true }).click({ timeout: 15_000 });

  const editedQuestion = "赶课学生能否在十五秒内用对照卡找出咖啡因较少的饮品？";
  const verificationDetails = workbench.getByText("验证问题与制作说明", { exact: true });
  const questionEditor = workbench.getByRole("textbox", { name: "通过这次制作原型，你最想知道什么？", exact: true });
  await verificationDetails.click();
  await expect(questionEditor).toHaveValue(verificationQuestion);
  await questionEditor.fill(editedQuestion);
  await confirmQuestion.click();
  await expect.poll(async () => (await entityDraft()).fields.verificationQuestion).toBe(editedQuestion);
  await page.reload();
  await verificationDetails.click();
  await expect(questionEditor).toHaveValue(editedQuestion);

  await expect(workbench.getByRole("region", { name: "原型共创工作台" })).toBeVisible();
  // Existing synthetic QA art, uploaded through native Design as student material.
  const imageName = "I2-同伴指路.png";
  await workbench.getByLabel("上传原型图片", { exact: true }).setInputFiles(resolve("e2e/fixtures/aidt-v2", imageName));
  const patch = page.waitForResponse(response => response.request().method() === "POST"
    && new URL(response.url()).pathname === `${designApi}/prototype/patch`, { timeout: 15_000 });
  await workbench.getByRole("button", { name: "保存上传图片方案", exact: true }).click();
  const patched = await patch;
  expect(patched.ok(), await patched.text()).toBe(true);
  const { items } = designWorkbench.operations.listPrototypeVersions.out.extend({ items: nativeSummary.array() }).parse(await read(`${designApi}/versions`));
  expect(items).toHaveLength(1);
  const [summary] = items;
  expect(summary).toMatchObject({ source: "user", frames: [expect.any(String)] });
  const { version } = designWorkbench.operations.getPrototypeVersion.out.extend({ version: nativeVersion }).parse(await read(`${designApi}/versions/${encodeURIComponent(summary!.id)}`));
  expect(version.prototype).toEqual([expect.objectContaining({ type: "image", props: expect.objectContaining({ src: expect.stringMatching(/^data:image\//) }) })]);

  await expect.poll(async () => readAidtPrototypeReference(await entityDraft()), { timeout: 15_000 }).toMatchObject({
    designId, versionId: version.id, generatedFrameCount: 1,
  });
  await expect(confirmPrototype).toBeVisible();
  await confirmPrototype.click();
  await expect.poll(intake).toMatchObject({ phase: "confirmed", nextField: null });
  const confirmed = await getStage(5);
  expect(confirmed.content.draft.fields.prototypeHandoffEntity).toBe(designId);
  await expect(next).toBeVisible();
  expect(new URL(await next.getAttribute("href") ?? "", page.url()).searchParams.get("prototypeRevision")).toBe(String(confirmed.revision));
  await next.click();
  await page.getByTestId("aidt-test-group-directory").getByTestId("aidt-new-entity-card").click();
  const testCard = page.getByRole("dialog", { name: "新建测试卡片", exact: true });
  await testCard.getByRole("button", { name: "预览所选原型版本", exact: true }).click();
  const versionPreview = testCard.getByRole("region", { name: "被测原型预览", exact: true });
  await expect(versionPreview).toContainText(`固定版本 ${version.id} · 1/1 页可预览`);
  const image = versionPreview.getByRole("img", { name: imageName, exact: true });
  await expect(image).toBeVisible();
  await expect.poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth)).toBeGreaterThan(0);
  await expect(testCard).toContainText(`第 5 步 V${confirmed.revision}`);
  await expect(testCard).toContainText(editedQuestion);
  await testCard.screenshot({ path: test.info().outputPath("step-6-pinned-prototype-version.png") });
  await testCard.getByRole("checkbox", { name: "确认使用所选原型的已保存版本开展本轮研究", exact: true }).check();
  await testCard.getByRole("combobox", { name: "研究路径", exact: true }).selectOption("offline", { timeout: 10_000 });
  await testCard.getByRole("textbox", { name: "测试名称", exact: true }).fill("试饮卡 · 待线下测试");
  await testCard.getByRole("button", { name: "创建测试卡片", exact: true }).click();
  await expect(testCard).toHaveCount(0);
  expect(readAidtTestGroups((await getStage(6)).content.draft.fields)).toEqual([expect.objectContaining({
    prototypeEntity: designId, designId, versionId: version.id, stage5Revision: confirmed.revision, researchPath: "offline",
  })]);
}
