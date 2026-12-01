import type { AidtGuideState } from "@repo/contracts/aidt-workshop/guide";
import { AIDT_PROTOTYPE_INTAKE_FIELDS } from "@repo/contracts/aidt-stages";
import { readAidtPrototypeEntityDraft, updateAidtPrototypeEntityDraft } from "@repo/contracts/aidt-workshop/aidt-prototype-handoff";
import { confirmAidtVerificationQuestion } from "@repo/contracts/aidt-workshop/aidt-verification-loop";
import type { AidtSharedStage } from "./live-aidt-stages";

/** An explicit dialogue confirmation binds the exact saved question, not an artifact or image. */
export function confirmAidtGuideVerification(stage: AidtSharedStage, entityId: string, state: AidtGuideState) {
  if (stage.stageId !== 5 || state.stageId !== 5 || state.phase !== "ready" || state.waitingFor
    || state.artifactRevision !== stage.revision) throw new Error("本轮信息已变化，请核对最新对话后确认验证问题。");
  const entity = readAidtPrototypeEntityDraft(stage.content.draft, entityId);
  if (!entity || !state.confirmed.verificationQuestion || state.confirmed.verificationQuestion !== entity.fields.verificationQuestion)
    throw new Error("本轮验证问题已变化，请先在对话中补齐并核对。");
  if (!AIDT_PROTOTYPE_INTAKE_FIELDS.every(field => entity.fields[field]?.trim()))
    throw new Error("请先在对话中补齐当前看法、依据、验证范围和可观察的任务；不确定或尚无证据也可以如实说明。");
  if (AIDT_PROTOTYPE_INTAKE_FIELDS.some(field => state.confirmed[field] && state.confirmed[field] !== entity.fields[field]))
    throw new Error("本轮测试说明已变化，请核对最新内容后再确认。");
  const confirmed = confirmAidtVerificationQuestion(entity);
  if (!confirmed) throw new Error("请先在对话中写下本轮最想验证的问题。");
  return updateAidtPrototypeEntityDraft(stage.content.draft, entityId, () => confirmed);
}
