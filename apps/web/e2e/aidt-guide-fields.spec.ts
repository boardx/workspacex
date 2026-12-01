import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { designWorkbench, project } from "@repo/contracts";
import { operations, type SharedStageValue } from "@repo/contracts/aidt-stages";
import { AidtGuideState, type AidtGuideStage, readAidtGuideMaterials } from "@repo/contracts/aidt-workshop/guide";
import { createAidtTestGroup, updateAidtTestGroup } from "@repo/contracts/aidt-workshop/aidt-test-groups";
import { createAidtQuestionSnapshot } from "@repo/contracts/aidt-workshop/aidt-verification-loop";
import { aidtFixtureApi, seedLegacyDesignVersion, seedPriorWorkshopStages } from "./aidt-guide-fixture";
import { seedAidtConfirmedResearch } from "./aidt-confirmed-prerequisites";
import { bearerOf } from "./chat-v2-send";
import { FULLSTACK_E2E } from "./fullstack-smoke-fixture";

const cases = [
  [2, "访谈对象", "午休时段负责配餐的老师"],
  [3, "原先判断", "原先以为等候主要来自学生不知道在哪个窗口取餐"],
  [4, "使用过程", "学生先比较时段，再选择可以领取的窗口"],
  [5, "原型用途", "让学生在手机界面上看懂各个窗口的等待时长"],
  [6, "测试目标", "观察学生能否独立找到等待时间更短的窗口"],
  [7, "团队分工", "小组两人负责访谈，两人负责界面和测试"],
] as const;

async function prepare(page: Page, projectId: string, step: (typeof cases)[number][0]): Promise<string | undefined> {
  const path = `/projects/${projectId}/aidt/stages`;
  const id = randomUUID();
  const draft: SharedStageValue["content"]["draft"] = { fields: {}, ideas: [], selectedIdeaId: "" };
  if (step === 2 || step === 3) {
    const { evidenceId } = await seedAidtConfirmedResearch(page, projectId, { Authorization: "Bearer " + await bearerOf(page) });
    if (step === 2) return evidenceId;
    await page.goto(`/aidt/${projectId}?step=3`);
    await page.getByTestId("aidt-definition-directory").getByTestId("aidt-new-entity-card").click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: "新建意外发现" }).click();
    await dialog.getByRole("textbox", { name: "卡片名称" }).fill("合成夹具 · 课间观察");
    await dialog.getByRole("button", { name: "创建意外发现" }).click();
    await expect.poll(() => new URL(page.url()).searchParams.get("entity")).toBeTruthy();
    return new URL(page.url()).searchParams.get("entity")!;
  }
  if (step === 6) {
    const { stage } = await seedLegacyDesignVersion(page, projectId);
    const snapshot = createAidtQuestionSnapshot(stage.content.draft, stage.revision);
    if (!snapshot.ok) throw new Error(snapshot.reason);
    const group = createAidtTestGroup(snapshot.snapshot, id);
    if (!group) throw new Error("Expected the real saved Design snapshot.");
    const content = updateAidtTestGroup(draft, { ...group, name: "午休观察 · 软件验收", researchPath: "offline" });
    await aidtFixtureApi(page, path + "/6", "PUT", { operationId: randomUUID(), expectedRevision: 0,
      sourceStageRevisions: [{ stageId: 5, revision: stage.revision }], content: { schemaVersion: 1, draft: content } });
    return id;
  }
  const previous = await seedPriorWorkshopStages(page, projectId, step - 1);
  if (step === 7) return undefined;
  if (step === 5) {
    const design = designWorkbench.operations.createProject.out.parse(await aidtFixtureApi(page, "/pm-designs", "POST", { name: "软件验收 · 窗口看板", template: "ui" })).project;
    project.operations.linkProjectResource.out.parse(await aidtFixtureApi(page, `/projects/${projectId}/resources`, "POST", { projectId, kind: "design", resourceId: design.id }));
    return design.id;
  }
  draft.ideas = [{ id, title: "课间时段看板", description: "" }];
  await aidtFixtureApi(page, path + "/4", "PUT", { operationId: randomUUID(), expectedRevision: 0,
    sourceStageRevisions: [{ stageId: 3, revision: previous!.revision }], content: { schemaVersion: 1, draft } });
  return id;
}

async function checkField(page: Page, projectId: string, stageId: AidtGuideStage, entityId: string | undefined, label: string, answer: string) {
  const root = `/projects/${projectId}/aidt/stages`;
  const guidePath = root + "/" + stageId + "/guide" + (entityId ? "?" + new URLSearchParams({ entityId }) : "");
  const stagePath = root + "/" + Math.min(stageId, 6);
  const head = async () => operations.get.out.parse(await aidtFixtureApi(page, stagePath)).stage;
  const guide = page.getByTestId("aidt-field-guide");
  const field = guide.getByRole("textbox", { name: label, exact: true });
  await expect(field).toBeVisible();
  const prior = await head();
  const before = AidtGuideState.parse(await aidtFixtureApi(page, guidePath));
  const fieldId = before.currentField!.id;
  await field.fill(answer);
  await guide.getByRole("button", { name: "提交本项", exact: true }).click();
  await expect(guide.getByTestId("aidt-guide-proposal")).toHaveText(answer);
  expect(await head()).toEqual(prior);
  await page.reload();
  await expect(guide.getByTestId("aidt-guide-proposal")).toHaveText(answer);
  const pending = AidtGuideState.parse(await aidtFixtureApi(page, guidePath));
  expect(pending).toMatchObject({ phase: "reviewing", revision: before.revision + 1, proposal: { fieldId, value: answer } });
  expect(pending.confirmed[fieldId]).toBeUndefined();
  await page.screenshot({ path: test.info().outputPath(`step-${stageId}-proposal.png`), fullPage: true });
  await guide.getByRole("button", { name: "确认并继续", exact: true }).click();
  await expect.poll(async () => AidtGuideState.parse(await aidtFixtureApi(page, guidePath)).confirmed[fieldId]).toBe(answer);
  await expect.poll(async () => readAidtGuideMaterials(await head(), stageId, stageId === 7 ? "group-report" : entityId)[fieldId]).toBe(answer);
  await page.reload();
  const disclosure = guide.locator("summary").filter({ hasText: "查看已确认的信息" });
  await disclosure.click();
  await expect(guide.locator("dd").filter({ hasText: answer })).toBeVisible();
}

for (const [stageId, label, answer] of cases) {
  test(`AIDT guided field revisions persist on the real step ${stageId} workspace`, async ({ page }) => {
    test.setTimeout(100_000);
    await page.goto("/login");
    await page.getByTestId("login-email").fill(FULLSTACK_E2E.leadEmail);
    await page.getByTestId("login-password").fill(FULLSTACK_E2E.leadPassword);
    await page.getByTestId("login-submit").click();
    await expect(page).toHaveURL(/\/home$/);
    await page.getByTestId("rail-aidt").click();
    if (stageId === 2) {
      await expect(page.getByTestId("aidt-step-7")).toBeVisible();
      await page.screenshot({ path: test.info().outputPath("workshop-catalog.png"), fullPage: true });
    }
    await page.getByTestId("aidt-new").click();
    await page.getByTestId("project-new-name").fill(`字段核对 ${stageId} · ${randomUUID().slice(0, 8)}`);
    await page.getByTestId("project-new-create").click();
    await expect(page).toHaveURL(/\/aidt\/[^/?]+$/);
    if (stageId === 2) {
      const viewport = page.viewportSize()!;
      const tiles = page.getByTestId("aidt-dashboard").getByTestId(/^aidt-step-[1-7]$/);
      await expect(tiles).toHaveCount(7);
      await expect(tiles.nth(1)).toHaveAttribute("aria-disabled", "true");
      for (const [width, height, columns] of [[1440, 900, 3], [390, 844, 1]] as const) {
        await page.setViewportSize({ width, height });
        await expect.poll(() => tiles.evaluateAll(elements => new Set(elements.map(el => Math.round(el.getBoundingClientRect().left))).size)).toBe(columns);
        await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        await page.screenshot({ path: test.info().outputPath(`workshop-overview-${width}.png`), fullPage: true });
      }
      await page.setViewportSize(viewport);
    }
    const projectId = new URL(page.url()).pathname.split("/").at(-1)!;
    const entityId = await prepare(page, projectId, stageId);
    await page.goto(`/aidt/${projectId}?step=${Math.min(6, stageId)}` + (entityId ? "&" + new URLSearchParams({ entity: entityId }) : "&summary=1&tool=report"));
    await checkField(page, projectId, stageId, entityId, label, answer);
  });
}
