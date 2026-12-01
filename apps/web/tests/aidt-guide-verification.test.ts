import { expect, it } from "vitest";
import { StageContent } from "@repo/contracts/aidt-stages";
import type { AidtGuideState } from "@repo/contracts/aidt-workshop/guide";
import { readAidtPrototypeEntityDraft, updateAidtPrototypeEntityDraft } from "@repo/contracts/aidt-workshop/aidt-prototype-handoff";
import { isVerificationQuestionConfirmed } from "@repo/contracts/aidt-workshop/aidt-verification-loop";
import { confirmAidtGuideVerification } from "@/features/aidt/lib/aidt-guide-verification";
import type { AidtSharedStage } from "@/features/aidt/lib/live-aidt-stages";
const id = "d2679ac0-b183-44aa-b859-efba7e1e9110", other = "f613c2ab-f157-48a6-a219-e726c4d2753d";
const question = "学生能否读懂时段提示并解释自己的选择？";
const base = { fields: {}, ideas: [], selectedIdeaId: "" };
const draft = updateAidtPrototypeEntityDraft(updateAidtPrototypeEntityDraft(base, id, old => ({ ...old, fields: { verificationQuestion: question,
  beforeTestBelief: "不确定", verificationBasis: "只有合成功能验收记录", verificationLimits: "不证明真实效果。",
  type: "设施示意", situation: "课间到馆借书时", task: "选择一个时段并解释原因" } })), other, old => ({ ...old, fields: { verificationQuestion: "另一个问题" } }));
const stage: AidtSharedStage = { projectId: "p", stageId: 5, revision: 4, sourceStageRevisions: [{ stageId: 4, revision: 8 }], updatedBy: "student", updatedAt: "2026-12-02T00:00:00Z", content: StageContent.parse({ schemaVersion: 1, draft }) };
const state: AidtGuideState = { stageId: 5, revision: 2, artifactRevision: 4, phase: "ready", currentField: null, proposal: null, waitingFor: null, confirmed: { verificationQuestion: question } };
it("confirms only the explicitly reviewed current question and preserves native limits and other prototypes", () => {
  const result = confirmAidtGuideVerification(stage, id, state);
  const entity = readAidtPrototypeEntityDraft(result, id)!;
  expect(isVerificationQuestionConfirmed(entity)).toBe(true);
  expect(entity.fields.verificationLimits).toBe("不证明真实效果。");
  expect(entity.fields.aidtPrototypeConfirmedHandoff).toBeUndefined();
  expect(entity.fields.prototypeTextConfirmation).toBeUndefined();
  expect(readAidtPrototypeEntityDraft(result, other)).toEqual(readAidtPrototypeEntityDraft(draft, other));
});
it("rejects stale, incomplete, blocked, mismatched and other-entity confirmation", () => {
  for (const current of [{ ...state, artifactRevision: 3 }, { ...state, phase: "collecting" as const }, { ...state, waitingFor: "先核对来源" }, { ...state, confirmed: { verificationQuestion: "已变化的问题" } }]) {
    expect(() => confirmAidtGuideVerification(stage, id, current)).toThrow();
  }
  expect(() => confirmAidtGuideVerification(stage, other, state)).toThrow();
  const incomplete = updateAidtPrototypeEntityDraft(draft, id, old => ({ ...old, fields: { ...old.fields, task: "" } }));
  expect(() => confirmAidtGuideVerification({ ...stage, content: StageContent.parse({ ...stage.content, draft: incomplete }) }, id, state)).toThrow();
});
