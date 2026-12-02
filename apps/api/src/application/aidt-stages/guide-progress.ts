import { readAidtBrainstorm, readAidtBrainstorms } from "@repo/contracts/aidt-brainstorm";
import { liveGuideEvidence, sensitiveGuideFields } from "./guide-evidence";
import { missingGuideScopes } from "./guide-enrollment";
import { readAidtSituationDiagram } from "@repo/contracts/aidt-workshop/aidt-situation-diagram";
import { readAidtInterviewPhoto, readAidtInterviews } from "@repo/contracts/aidt-workshop/aidt-interviews";
import { aidtContextCanonicalJson } from "@repo/contracts/aidt-run-context";
import { checkedInterviewExcerpt, interviewSyntheticAsrContext } from "./interview-skill-draft";
import { createHash } from "node:crypto";
import type { SharedStageValue } from "@repo/contracts/aidt-stages";
import { AIDT_GUIDE_FIELDS, parseAidtStoryboard, type AidtGuideStage } from "@repo/contracts/aidt-workshop/guide";
import { aidtSavedEntityTitle, isAidtPrototypeEntityArchived } from "./entity-thread";
import { guideConfig, hasNativeDirectory } from "./guide-artifacts";
import type { StageTransaction } from "./ports";
import type { Guarded } from "../security/permission-filter";
import { readAidtWorkshopProgress } from "./save-workflow";
import { aidtTestGuideBasis, readAidtTestGroups } from "@repo/contracts/aidt-workshop/aidt-test-groups";
import { forTestBasis, type GuideRecord } from "./guide-workflow";

export type GuideHead = { stageId: AidtGuideStage; entityId: string; record: GuideRecord };
export function guideSources(stages: Readonly<Record<number, SharedStageValue>>, stageId: number) {
  return JSON.stringify(Object.values(stages).filter(stage => stage.stageId < stageId).map(stage => [stage.stageId,
    stage.stageId === 6 ? createHash("sha256").update(aidtContextCanonicalJson(stage.content.draft)).digest("hex") : stage.revision]));
}
/** Source changes retain only the report's own editable supplements, never old generated proposals. */
export function rebaseReportGuide(record: GuideRecord, sourceKey: string): GuideRecord {
  if (record.sourceKey === sourceKey) return record;
  const confirmed = Object.fromEntries(AIDT_GUIDE_FIELDS[7].filter(field => record.confirmed[field.id] !== undefined)
    .map(field => [field.id, record.confirmed[field.id]!]));
  return { revision: record.revision, sourceKey, confirmed, proposal: null };
}
export function pendingGuideHeads(stages: Readonly<Record<number, SharedStageValue>>, heads: GuideHead[]) {
  return heads.filter(({ stageId, entityId, record }) => {
    const stage = stages[Math.min(stageId, 6)] ?? null;
    if (stageId === 7) record = rebaseReportGuide(record, guideSources(stages, stageId));
    if (entityId && stageId === 5 && isAidtPrototypeEntityArchived(stage, entityId)) return false;
    if (stage && entityId && stageId < 7 && stageId !== 5 && !aidtSavedEntityTitle(stage, entityId, "stage")) return false;
    if (!entityId && hasNativeDirectory(stage)) return false;
    if (stage && stageId === 4 && entityId) {
      const fields = stage.content.draft.fields, sourceRevision = stages[3]?.revision;
      const session = readAidtBrainstorm(fields,entityId);
      if (session?.guided && session.source.revision !== sourceRevision
        && stage.sourceStageRevisions.some(ref => ref.stageId === 3 && ref.revision === sourceRevision)
        && readAidtBrainstorms(fields).some(other => other.guided && !other.archived && other.source.revision === sourceRevision)) return false;
    }
    if (stage && stageId === 2 && entityId) {
      const draft = stage.content.draft;
      const interview = readAidtInterviews(draft.fields).find(i => i.id === entityId);
      if (interview?.kind === "observation" && record.observationGuide) {
        const card = draft.discoveryCards?.find(c => c.id === entityId);
        if (!card || card.headline !== record.confirmed.observationFinding || card.context !== record.confirmed.context || card.quote) return true;
      }
      if (interview && interview.kind !== "observation" && !interviewSyntheticAsrContext(draft.fields, entityId, stage.projectId)) {
        const card = draft.discoveryCards?.find(c => c.id === entityId);
        const excerpt = checkedInterviewExcerpt(draft.fields, entityId, stage.projectId);
        if (!card?.quote || card.quote !== record.confirmed.quote || !excerpt?.text.includes(card.quote)
          || !(readAidtSituationDiagram(draft, entityId) || readAidtInterviewPhoto(draft, interview, stage.projectId) || (interview.consent?.photos && card.photoAttachment))) return true;
      }
    }
    if (stageId === 6 && stage) {
      const group = readAidtTestGroups(stage.content.draft.fields).find(item=>item.id === entityId);
      const basis = aidtTestGuideBasis(group);
      record = forTestBasis(record,basis);
      if (group && basis !== "field" && record.confirmed.evidenceGap && (group.evidenceGap !== record.confirmed.evidenceGap
        || group.said.trim() || group.did.trim() || (group.understandingChange && group.understandingChange !== "insufficient"))) return true;
    }
    const config = guideConfig(stageId, stage, entityId || undefined, record.confirmed, record.dialogue, record.observationGuide);
    return record.sourceKey !== guideSources(stages, stageId) || !!record.proposal || config.fields.some(f => !record.confirmed[f.id] || (stageId === 5 && f.id === "storyboard" && !parseAidtStoryboard(record.confirmed[f.id])) || config.waiting(f));
  });
}
export async function projectWorkshopProgress(tx: StageTransaction, disclose: <T>(r: Guarded<T>) => T, stages: Record<number, SharedStageValue>) {
  const heads = tx.guide ? disclose(await tx.guide.heads()) : [];
  const pending = await incompleteGuides(tx, disclose, stages, heads);
  const progress = await readAidtWorkshopProgress(stages, pending.map(head => head.stageId));
  return { ...progress, pending, heads };
}

export async function incompleteGuides(tx: StageTransaction, disclose: <T>(r: Guarded<T>) => T,
  stages: Record<number, SharedStageValue>, heads: GuideHead[], onlyStage?: number) {
  const pending = pendingGuideHeads(stages, heads);
  for (const head of heads) {
    if (!pending.includes(head) && head.stageId === 2 && head.record.confirmed.quote && tx.evidence) {
      const stage = stages[2], draft = stage?.content.draft;
      const interview = draft && readAidtInterviews(draft.fields).find(i => i.id === head.entityId);
      if (stage && draft && interview && !readAidtSituationDiagram(draft, head.entityId)) {
        const photo = readAidtInterviewPhoto(draft, interview, stage.projectId)?.reference;
        const attachment = draft.discoveryCards?.find(card => card.id === head.entityId)?.photoAttachment;
        if (!(photo && await tx.evidence.readableFile(photo)) && !(interview.consent?.photos && attachment && await tx.hasImageAttachment(attachment))) pending.push(head);
      }
    }
    if (pending.includes(head) || !sensitiveGuideFields(head.stageId).some(field => head.record.confirmed[field])) continue;
    const stage = stages[head.stageId];
    if (stage && aidtSavedEntityTitle(stage, head.entityId, "stage") &&
      (!head.record.evidenceKey || await liveGuideEvidence(tx, stage, head.entityId) !== head.record.evidenceKey)) pending.push(head);
  }
  return [...pending, ...await missingGuideScopes(tx, disclose, stages, heads, onlyStage)];
}
