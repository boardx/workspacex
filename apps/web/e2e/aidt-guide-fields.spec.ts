import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { operations, StageDraft, type SharedStageValue } from "@repo/contracts/aidt-stages";
import { readAidtPrototypeEntityDraft, readAidtPrototypeInputSelection } from "@repo/contracts/aidt-workshop/aidt-prototype-handoff";
import { AidtGuideState, type AidtGuideStage } from "@repo/contracts/aidt-workshop/guide";
import { createAidtTestGroup, updateAidtTestGroup } from "@repo/contracts/aidt-workshop/aidt-test-groups";
import { isVerificationQuestionConfirmed } from "@repo/contracts/aidt-workshop/aidt-verification-loop";
import { createAidtQuestionSnapshot } from "@repo/contracts/aidt-workshop/aidt-verification-loop";
import { aidtFixtureApi, seedLegacyDesignVersion, seedPriorWorkshopStages, sendGuideMessage } from "./aidt-guide-fixture";
import { seedAidtConfirmedResearch } from "./aidt-confirmed-prerequisites";
import { syntheticReviewedSources, uploadIdeaImage } from "./aidt-formal-ideation-fixture";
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
  if (step === 5) {
    const headers = { Authorization: `Bearer ${await bearerOf(page)}` };
    const { evidenceId, interview, saveConfirmed } = await seedAidtConfirmedResearch(page, projectId, headers);
    const personaId = randomUUID();
    const hmw = { id, text: "如何帮助午休学生比较食堂窗口的预计等待时间？" };
    const definition = await saveConfirmed(3, { ...draft, fields: {
      surpriseStatus: "none", surpriseConfirmed: "true", definitionEvidenceRevision: String(interview.revision),
      [`definitionPersona:${personaId}`]: JSON.stringify({ id: personaId, name: "赶课学生", situation: "午间排队", behavior: "查看两个窗口",
        need: "按预计等候时间选择窗口", limits: "合成夹具，待实际测试", cardIds: [evidenceId], confirmed: true, archived: false }),
      [`definitionHmw:${id}`]: JSON.stringify({ ...hmw, rationale: "聚焦午间点单比较的合成观察", personaIds: [personaId], cardIds: [evidenceId], confirmed: true, archived: false }),
      definitionHmwId: id, hmw: hmw.text,
    } }, interview);
    const images = [];
    for (const filename of ["I1-分区牌.png", "I2-同伴指路.png", "I3-号码牌.png"]) {
      images.push(await uploadIdeaImage(page, projectId, headers, filename));
    }
    const source = syntheticReviewedSources(projectId, draft, { ...hmw, revision: definition.revision }, images);
    const ideation = await saveConfirmed(4, StageDraft.parse(source.draft), definition);
    await page.goto(`/aidt/${projectId}?step=5`);
    await page.getByTestId("aidt-prototype-directory").getByTestId("aidt-new-entity-card").click();
    const dialog = page.getByRole("dialog", { name: "新建原型", exact: true });
    await dialog.getByRole("textbox", { name: "原型名称", exact: true }).fill("软件验收 · 窗口看板");
    await dialog.getByRole("combobox", { name: "已确认 Ideation 列表", exact: true }).selectOption(source.brainstormId);
    await dialog.getByRole("checkbox", { name: source.chosenTitle, exact: true }).check();
    await dialog.getByRole("button", { name: "创建原型", exact: true }).click();
    const activeEntity = () => new URL(page.url()).searchParams.get("entity");
    await expect.poll(activeEntity).toBeTruthy();
    const entity = activeEntity()!;
    const { stage } = operations.get.out.parse(await aidtFixtureApi(page, path + "/5"));
    expect(readAidtPrototypeInputSelection(readAidtPrototypeEntityDraft(stage!.content.draft, entity)!)).toEqual({
      revision: ideation.revision, brainstormId: source.brainstormId, ideaIds: [source.selectedIds[0]!],
    });
    return entity;
  }
  const previous = await seedPriorWorkshopStages(page, projectId, step - 1);
  if (step === 7) return undefined;
  draft.ideas = [{ id, title: "课间时段看板", description: "" }];
  await aidtFixtureApi(page, path + "/4", "PUT", { operationId: randomUUID(), expectedRevision: 0,
    sourceStageRevisions: [{ stageId: 3, revision: previous!.revision }], content: { schemaVersion: 1, draft } });
  return id;
}

/** Floating controls must leave the actual mobile input and send hit areas clear. */
async function expectMobileTimerClearOfComposer(page: Page, stageId: AidtGuideStage) {
  const timer = page.getByTestId("aidt-card-timer");
  // Summary reports intentionally have no card timer.
  if (stageId === 7) {
    await expect(timer).toHaveCount(0);
    return;
  }
  await expect(timer).toBeVisible();
  await expect(timer.getByRole("button").first()).toHaveAttribute("aria-expanded", "false");
  await expect.poll(async () => {
    const timerBounds = await timer.boundingBox();
    const controls = await Promise.all([
      page.getByTestId("copilotkit-v2-input").boundingBox(),
      page.getByTestId("copilotkit-v2-send").boundingBox(),
    ]);
    if (!timerBounds || controls.some(bounds => !bounds)) return false;
    return controls.every(bounds => bounds && (
      timerBounds.x + timerBounds.width <= bounds.x ||
      bounds.x + bounds.width <= timerBounds.x ||
      timerBounds.y + timerBounds.height <= bounds.y ||
      bounds.y + bounds.height <= timerBounds.y
    ));
  }, { message: "Closed mobile timer must not overlap the textarea or send button" }).toBe(true);
}

async function checkField(page: Page, projectId: string, stageId: AidtGuideStage, entityId: string | undefined, label: string, answer: string) {
  const root = `/projects/${projectId}/aidt/stages`;
  const guidePath = root + "/" + stageId + "/guide" + (entityId ? "?" + new URLSearchParams({ entityId }) : "");
  const read = async () => AidtGuideState.parse(await aidtFixtureApi(page, guidePath));
  const before = await read();
  expect(before.currentField?.label).toBe(label);
  const transcript = page.getByTestId("aidt-guide-transcript");
  // Stage 2 resumes an already confirmed discovery card. The next turn amends it.
  await expect(page.getByTestId("chat-task-workbench-inspector")).toHaveCount(0);
  const formalPanel = page.locator("[data-aidt-artifact-stage]");
  if (stageId === 2) {
    await expect(transcript).toContainText("已生成发现卡");
    await expect(formalPanel).toHaveAttribute("data-aidt-artifact-stage", "2");
    await expect(formalPanel.locator("input, textarea, select, [role=tab]")).toHaveCount(0);
  } else {
    await expect(transcript).toContainText(before.currentField!.prompt);
    await expect(formalPanel).toHaveCount(0);
    await expect(page.getByRole("button", { name: "查看本步产物" })).toHaveCount(0);
  }
  if (stageId >= 3) {
    const desktopViewport = page.viewportSize()!;
    await page.setViewportSize({ width: 390, height: 844 });
    const composer = page.getByTestId("copilotkit-v2-input");
    await expect(composer).toBeVisible();
    await expect(composer).toBeEditable();
    await expect(composer).toBeInViewport();
    await expect.poll(() => composer.evaluate(element => {
      const bounds = element.getBoundingClientRect();
      return bounds.left >= 0 && bounds.right <= innerWidth && bounds.bottom <= innerHeight;
    })).toBe(true);
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await expect(formalPanel).toHaveCount(0);
    await expectMobileTimerClearOfComposer(page, stageId);
    await page.screenshot({ path: test.info().outputPath(`step-${stageId}-mobile-before-output.png`), fullPage: true });
    await page.setViewportSize(desktopViewport);
  }
  await expect(page.getByTestId("aidt-guide-confirm")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "提交本项" })).toHaveCount(0);
  await sendGuideMessage(page, answer);
  const after = await read();
  expect(after.confirmed[before.currentField!.id]).toBe(answer);
  expect(after.revision).toBeGreaterThan(before.revision);
  await page.reload();
  await expect(transcript).toContainText(answer);
  await page.screenshot({ path: test.info().outputPath(`step-${stageId}-conversation.png`), fullPage: true });

}

for (const [stageId, label, answer] of cases) {
  test(`AIDT conversation and answers persist on the real step ${stageId} workspace`, async ({ page }) => {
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
    await page.goto(`/aidt/${projectId}?step=${Math.min(6, stageId)}` + (entityId ? "&" + new URLSearchParams({ entity: entityId }) : "&summary=1"));
    if (stageId === 7) {
      await page.getByRole("link", { name: /打开小组研究报告/ }).click();
      await expect.poll(() => new URL(page.url()).searchParams.get("entity")).toBe("group-report");
    }
    await checkField(page, projectId, stageId, entityId, label, answer);
    if (stageId === 5) {
      const during = async () => operations.get.out.parse(await aidtFixtureApi(page, `/projects/${projectId}/aidt/stages/5`)).stage!;
      const question = "学生能否独立从提示图识别等待较短的窗口？";
      for (const reply of [
        "清晰的食堂窗口示意图，用颜色区分示意等待时长，数据均标为待核实。", "设施示意", question,
        "目前不确定学生是否能理解窗口的等待时长提示，需要实际核对。",
        "依据只有本轮合成练习材料，尚无真实现场测试或用户行为证据。",
        "静态示意图只能帮助了解信息是否看懂，不能证明实际排队减少或选择行为改变。",
        "请学生在示意图中指出等待较短的窗口并说明依据，记录能否独立完成和解释。",
      ]) {
        await sendGuideMessage(page, reply);
      }
      await expect(page.getByTestId("aidt-guide-transcript")).toContainText("回复“确认验证问题”");
      await expect(page.getByTestId("aidt-guide-confirm")).toHaveCount(0);
      const unconfirmed = readAidtPrototypeEntityDraft((await during()).content.draft, entityId!)!;
      expect(isVerificationQuestionConfirmed(unconfirmed)).toBe(false);
      const composer = page.getByTestId("copilotkit-v2-input");
      await composer.fill("确认验证问题");
      const [savedResponse] = await Promise.all([
        page.waitForResponse(response => response.request().method() === "PUT" &&
          new URL(response.url()).pathname.endsWith(`/projects/${projectId}/aidt/stages/5`)),
        composer.press("Enter"),
      ]);
      expect(savedResponse.ok(), `verification confirmation returned ${savedResponse.status()}`).toBe(true);
      await expect.poll(async () => isVerificationQuestionConfirmed(readAidtPrototypeEntityDraft((await during()).content.draft, entityId!)!)).toBe(true);
      await page.reload();
      const confirmed = readAidtPrototypeEntityDraft((await during()).content.draft, entityId!)!;
      expect(isVerificationQuestionConfirmed(confirmed)).toBe(true);
      expect(confirmed.fields.verificationQuestion).toBe(question);
      await expect(page.getByRole("link", { name: "继续制作原型", exact: true })).toBeVisible();
      await expect(page.getByTestId("aidt-guide-transcript")).toContainText("保存并确认文字设计");
      await expect(page.locator("[data-aidt-artifact-stage]")).toHaveCount(0);
      await page.screenshot({ path: test.info().outputPath("step-5-verification-confirmed-before-image.png"), fullPage: true });
    }
    if (stageId === 6 || stageId === 7) {
      const during = async () => operations.get.out.parse(await aidtFixtureApi(page, `/projects/${projectId}/aidt/stages/6`)).stage!;
      if (stageId === 6) {
        const materialAnswers = ["请在已保存原型中指出等待较短的窗口，并解释选择依据。", "你先看哪里？哪些提示帮助你比较窗口？", "计划记录首次选择、解释和困惑，不把尚未执行的观察写成事实。"];
        for (const reply of materialAnswers) await sendGuideMessage(page, reply);
        await expect(page.getByTestId("aidt-guide-transcript")).toContainText("回复“确认测试材料”");
        const beforeMaterials = await during();
        expect(beforeMaterials.content.draft.fields["testMaterials:" + entityId]).toBeFalsy();
        const composer = page.getByTestId("copilotkit-v2-input");
        await composer.fill("确认测试材料");
        const [materialsResponse] = await Promise.all([
          page.waitForResponse(response => response.request().method() === "PUT" &&
            new URL(response.url()).pathname.endsWith(`/projects/${projectId}/aidt/stages/6`)),
          composer.press("Enter"),
        ]);
        expect(materialsResponse.ok(), `test material confirmation returned ${materialsResponse.status()}`).toBe(true);
        await expect.poll(async () => (await during()).content.draft.fields["testMaterials:" + entityId]).toBeTruthy();
        await page.reload();
        const savedMaterials = (await during()).content.draft;
        const frozenGroup = JSON.parse(savedMaterials.fields["testGroup:" + entityId]!);
        expect(JSON.parse(savedMaterials.fields["testMaterials:" + entityId]!)).toMatchObject({
          stage5Revision: frozenGroup.stage5Revision, designId: frozenGroup.designId, versionId: frozenGroup.versionId,
          goal: answer, task: materialAnswers[0], questions: materialAnswers[1], observation: materialAnswers[2],
        });
        await expect(page.locator("[data-aidt-artifact-stage]")).toHaveCount(0);
      }
      const replies = stageId === 6 ? [
        "没有做现场测试，目前还缺少真实用户反馈。", "要先改进取餐窗口的提示", "这次证据不足，还不能判断。", "我们决定回第五步。", "要先做好窗口提示再进行测试。",
      ] : ["目前完成访谈和纸面原型，尚待现场试点。", "还没有成效数据，将记录用户选择的时间。", "下一轮先补充对排队学生的观察。"];
      for (const reply of replies) await sendGuideMessage(page, reply);
      const button = page.getByTestId("aidt-guide-confirm");
      await expect(button).toBeEnabled();
      const unconfirmed = await during();
      if (stageId === 7) expect(unconfirmed.content.reports?.["group-report"]?.confirmedAtRevision).toBeFalsy();
      else expect(JSON.parse(unconfirmed.content.draft.fields["testGroup:" + entityId]!)).not.toHaveProperty("confirmedFromMessageId");
      const composer = page.getByTestId("copilotkit-v2-input");
      await composer.fill(stageId === 6 ? "确认生成测试迭代记录" : "确认生成小组研究报告");
      const [savedResponse] = await Promise.all([
        page.waitForResponse(response => response.request().method() === "PUT" &&
          new URL(response.url()).pathname.endsWith(`/projects/${projectId}/aidt/stages/6`)),
        composer.press("Enter"),
      ]);
      expect(savedResponse.ok(), `typed confirmation returned ${savedResponse.status()}`).toBe(true);
      await expect.poll(async () => {
        const saved = await during();
        return stageId === 7 ? !!saved.content.reports?.["group-report"]?.confirmedAtRevision :
          saved.content.draft.fields.reflectionConfirmed === "true";
      }).toBe(true);
      await page.reload();
      const output = await during();
      const confirmedPanel = page.locator(`[data-aidt-artifact-stage="${stageId}"]`);
      await expect(confirmedPanel).toBeVisible();
      await expect(confirmedPanel.locator("input, textarea, select, [role=tab]")).toHaveCount(0);
      const desktopViewport = page.viewportSize()!;
      await page.setViewportSize({ width: 390, height: 844 });
      const openOutput = page.getByRole("button", { name: "查看本步产物", exact: true });
      await expect(openOutput).toBeVisible();
      await expect(confirmedPanel).toBeHidden();
      await expect(page.getByTestId("copilotkit-v2-input")).toBeInViewport();
      await openOutput.click();
      await expect(confirmedPanel).toBeVisible();
      await expect(page.getByTestId("copilotkit-v2-input")).toBeHidden();
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.screenshot({ path: test.info().outputPath(`step-${stageId}-mobile-confirmed-output.png`), fullPage: true });
      await page.getByRole("button", { name: "返回对话", exact: true }).click();
      await expect(confirmedPanel).toBeHidden();
      await expect(page.getByTestId("copilotkit-v2-input")).toBeVisible();
      await expect(page.getByTestId("copilotkit-v2-input")).toBeEditable();
      await expect(page.getByTestId("copilotkit-v2-input")).toBeInViewport();
      await expectMobileTimerClearOfComposer(page, stageId);
      await page.setViewportSize(desktopViewport);
      if (stageId === 7) {
        await expect(confirmedPanel.getByRole("article", { name: "报告正文" })).toContainText(answer);
        expect(output.content.reports?.["group-report"]?.markdown).toContain(answer);
        expect(output.content.reports?.["group-report"]?.sourceStageRevisions).toHaveLength(6);
      } else {
        expect(output.content.draft.fields.returnStep).toBe("5");
        expect(output.content.draft.fields.returnReason).toBe(replies.at(-1));
      }
    }
  });
}

test("a student can skip a problem question and review inferred gaps before confirming the direction card", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto("/login");
  await page.getByTestId("login-email").fill(FULLSTACK_E2E.leadEmail);
  await page.getByTestId("login-password").fill(FULLSTACK_E2E.leadPassword);
  await page.getByTestId("login-submit").click();
  await expect(page).toHaveURL(/\/home$/);
  await page.goto("/aidt");
  await page.getByTestId("aidt-new").click();
  await page.getByTestId("project-new-name").fill("问题卡推理验收 " + randomUUID().slice(0, 8));
  await page.getByTestId("project-new-create").click();
  await expect(page).toHaveURL(/\/aidt\/[^/?]+$/);
  await page.getByTestId("aidt-step-1").click();
  await page.getByTestId("aidt-new-entity-card").click();
  await page.getByRole("textbox", { name: "问题名称", exact: true }).fill("test");
  await page.getByRole("button", { name: "创建问题", exact: true }).click();
  await sendGuideMessage(page, "北京退休人员");
  await sendGuideMessage(page, "跳过这个问题");
  const transcript = page.getByTestId("aidt-guide-transcript");
  await expect(transcript.getByLabel("引导回复").last()).toContainText("跳过「具体场景」");
  await expect(transcript.getByLabel("引导回复").last()).toContainText("具体阻碍");
  await page.reload();
  await sendGuideMessage(page, "直接进入下一步，不够的信息直接推理");
  const confirm = page.getByRole("button", { name: "确认并生成问题方向卡" });
  await expect(confirm).toBeEnabled();
  await expect(transcript.locator("dd").filter({ hasText: "待验证假设" })).toHaveCount(3);
  await expect(transcript.locator("dd", { hasText: "我们的猜测" })).toBeVisible();
  await expect(page.getByTestId("aidt-stage-output")).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath("step-1-assumptions-before-confirmation.png") });
  await confirm.click();
  const output = page.getByTestId("aidt-stage-output");
  await expect(output.getByRole("heading", { name: "问题方向卡" })).toBeVisible();
  await page.reload();
  await expect(output).toContainText("北京退休人员");
  await expect(output).toContainText("待验证假设");
  await expect(page.getByTestId("aidt-stage-next")).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("step-1-confirmed-assumptions-after-reload.png") });
});
