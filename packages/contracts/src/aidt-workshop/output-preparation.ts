import type { SharedStageValue } from "../aidt-stages";
import { readAidtTestMaterials } from "./aidt-test-materials";
import { readAidtGuideMaterials, type AidtGuideStage } from "./guide";
import { isAidtInterviewArchived, readAidtInterviews } from "./aidt-interviews";
import { readAidtTestGroups } from "./aidt-test-groups";

/** Fieldwork plans are available as soon as their own contents have been confirmed. */
export function readPreparedAidtInterview(stage: SharedStageValue, entityId: string) {
  if (stage.stageId !== 2 || isAidtInterviewArchived(stage.content.draft.fields, entityId)) return undefined;
  return readAidtInterviews(stage.content.draft.fields).find(item => item.id === entityId && item.guideConfirmed && item.adopted.trim());
}

export function readAidtTestOutputPreparation(stage: SharedStageValue, entityId: string) {
  if (stage.stageId !== 6) return null;
  const group = readAidtTestGroups(stage.content.draft.fields).find(item => item.id === entityId && !item.archived);
  if (!group) return null;
  const goal = readAidtGuideMaterials(stage, 6, entityId).testGoal;
  const checklist = readAidtTestMaterials(stage.content.draft, group);
  return { group, checklist: checklist && (!goal || checklist.goal === goal) ? checklist : null };
}

export function hasAidtPreparationOutput(stage: SharedStageValue, step: AidtGuideStage, entityId: string) {
  if (step === 2) return Boolean(readPreparedAidtInterview(stage, entityId));
  if (step === 6) return Boolean(readAidtTestOutputPreparation(stage, entityId)?.checklist);
  return false;
}
