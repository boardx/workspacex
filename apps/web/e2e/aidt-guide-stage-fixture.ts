import { randomUUID } from "node:crypto";
import { expect, type Page } from "@playwright/test";
import { operations, StageDraft, type SharedStageValue } from "@repo/contracts/aidt-stages";
import { addAidtProblem } from "@repo/contracts/aidt-workshop/aidt-problem-entities";
import { readAidtPrototypeEntityDraft, readAidtPrototypeInputSelection } from "@repo/contracts/aidt-workshop/aidt-prototype-handoff";
import { createAidtTestGroup, updateAidtTestGroup } from "@repo/contracts/aidt-workshop/aidt-test-groups";
import { createAidtQuestionSnapshot } from "@repo/contracts/aidt-workshop/aidt-verification-loop";
import { aidtFixtureApi, seedLegacyDesignVersion, seedPriorWorkshopStages } from "./aidt-guide-fixture";
import { seedAidtConfirmedResearch } from "./aidt-confirmed-prerequisites";
import { syntheticReviewedSources, uploadIdeaImage } from "./aidt-formal-ideation-fixture";
import { bearerOf } from "./chat-v2-send";

export async function prepareGuideStage(page: Page, projectId: string, step: 1|2|3|4|5|6|7, freshInterview = false): Promise<string | undefined> {
  const path = `/projects/${projectId}/aidt/stages`;
  const id = randomUUID();
  const draft: SharedStageValue["content"]["draft"] = { fields: {}, ideas: [], selectedIdeaId: "" };
  if (step === 1) {
    await aidtFixtureApi(page, path + "/1", "PUT", { operationId: randomUUID(), expectedRevision: 0, sourceStageRevisions: [],
      content: {schemaVersion: 1, draft: addAidtProblem(draft, id, "晚班接驳体验")} });
    return id;
  }
  if (step === 2 && freshInterview) {
    const prior = await seedPriorWorkshopStages(page, projectId, 1);
    draft.fields["interviewRecord:" + id] = JSON.stringify({version:1, id, code:"U01", topicRevision:prior!.revision,
      topic:"研究午休排队", goal:"", original:"", adopted:"", guideConfirmed:false, consent:null});
    await aidtFixtureApi(page, path + "/2", "PUT", { operationId: randomUUID(), expectedRevision:0,
      sourceStageRevisions:[{stageId:1,revision:prior!.revision}], content:{schemaVersion:1,draft} });
    return id;
  }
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

