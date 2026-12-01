import { expect, it } from "vitest";
import { StageContent } from "@repo/contracts/aidt-stages";
import type { AidtGuideState } from "@repo/contracts/aidt-workshop/guide";
import { createAidtTestGroup, updateAidtTestGroup } from "@repo/contracts/aidt-workshop/aidt-test-groups";
import { readAidtTestMaterials } from "@repo/contracts/aidt-workshop/aidt-test-materials";
import { confirmAidtGuideTestMaterials } from "@/features/aidt/lib/aidt-guide-test-materials";
import type { AidtSharedStage } from "@/features/aidt/lib/live-aidt-stages";
const id = "c405e67d-328d-4611-97b2-1efb6d24de92";
const source = { schemaVersion: 1 as const, question: "能否理解时段提示？", beforeTestBelief: "不确定", verificationBasis: "合成练习", verificationLimits: "不能证明真实效果", prototypeRef: "test-design / v1", prototypeDesignId: "test-design", prototypeVersionId: "v1", sourceStageRevision: 8 };
const group = { ...createAidtTestGroup(source, id)!, task: "观察能否解释时段选择" };
const draft = updateAidtTestGroup({ fields: {}, ideas: [], selectedIdeaId: "" }, group);
const stage: AidtSharedStage = { projectId: "p", stageId: 6, revision: 4, sourceStageRevisions: [{ stageId: 5, revision: 8 }], updatedBy: "student", updatedAt: "2026-12-02T00:00:00Z", content: StageContent.parse({ schemaVersion: 1, draft }) };
const state: AidtGuideState = { stageId: 6, revision: 2, artifactRevision: 4, phase: "collecting", currentField: { id: "feedback", label: "反馈", prompt: "记录实际反馈", maxLength: 600 }, proposal: null, waitingFor: "确认测试材料", confirmed: { testGoal: group.task, testTask: "选择借阅时段并解释", testQuestions: "你先注意到什么？为什么这样选？", testObservation: "记录指向哪个时段和原话" } };
it("confirms preparation against the actual frozen prototype without inventing feedback or a finished test", () => {
  const result = confirmAidtGuideTestMaterials(stage, id, state);
  expect(readAidtTestMaterials(result, group)).toEqual({ schemaVersion: 1, stage5Revision: 8, designId: "test-design", versionId: "v1", goal: group.task, task: state.confirmed.testTask, questions: state.confirmed.testQuestions, observation: state.confirmed.testObservation });
  expect(result.fields["testGroup:" + id]).toBe(draft.fields["testGroup:" + id]);
  expect(result.fields.reflectionConfirmed).toBe(draft.fields.reflectionConfirmed);
  expect(result.fields.reflectionConfirmed).not.toBe("true");
});
it("rejects stale, missing, overlong, mismatched and archived material confirmation", () => {
  for (const current of [{ ...state, artifactRevision: 3 }, { ...state, confirmed: { ...state.confirmed, testGoal: "另一个目标" } }, { ...state, confirmed: { ...state.confirmed, testQuestions: "" } }, { ...state, confirmed: { ...state.confirmed, testQuestions: "字".repeat(601) } }]) {
    expect(() => confirmAidtGuideTestMaterials(stage, id, current)).toThrow();
  }
  const archived = updateAidtTestGroup(draft, { ...group, archived: true });
  expect(() => confirmAidtGuideTestMaterials({ ...stage, content: StageContent.parse({ ...stage.content, draft: archived }) }, id, state)).toThrow();
});
