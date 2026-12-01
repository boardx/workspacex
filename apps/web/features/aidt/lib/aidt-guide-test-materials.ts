import type { AidtGuideState } from "@repo/contracts/aidt-workshop/guide";
import { readAidtTestGroups } from "@repo/contracts/aidt-workshop/aidt-test-groups";
import { aidtTestMaterialsKey, readAidtTestMaterials, type AidtTestMaterials } from "@repo/contracts/aidt-workshop/aidt-test-materials";
import type { AidtSharedStage } from "./live-aidt-stages";

/** Confirm plans only; feedback and research results remain unfilled until supplied. */
export function confirmAidtGuideTestMaterials(stage: AidtSharedStage, entityId: string, state: AidtGuideState) {
  if (stage.stageId !== 6 || state.stageId !== 6 || state.artifactRevision !== stage.revision || state.proposal)
    throw new Error("本轮测试信息已变化，请核对最新对话后再确认材料。");
  const group = readAidtTestGroups(stage.content.draft.fields).find(item => item.id === entityId && !item.archived);
  const answers = state.confirmed;
  if (!group || !answers.testGoal?.trim() || answers.testGoal !== group.task
    || !answers.testTask?.trim() || !answers.testQuestions?.trim() || !answers.testObservation?.trim())
    throw new Error("请先在对话中补齐本轮测试目标、任务、问题清单和观察重点。");
  const material: AidtTestMaterials = { schemaVersion: 1, stage5Revision: group.stage5Revision,
    designId: group.designId, versionId: group.versionId, goal: answers.testGoal.trim(),
    task: answers.testTask.trim(), questions: answers.testQuestions.trim(), observation: answers.testObservation.trim() };
  const next = { ...stage.content.draft, fields: { ...stage.content.draft.fields, [aidtTestMaterialsKey(group.id)]: JSON.stringify(material) } };
  if (!readAidtTestMaterials(next, group)) throw new Error("测试材料超出长度限制或原型引用已变化，请精简并核对后重试。");
  return next;
}
