import type { SharedStageValue } from "@repo/contracts/aidt-stages";
import { aidtContextCanonicalJson } from "@repo/contracts/aidt-run-context";
import { AIDT_TEST_GROUP_ROUND_PREFIX } from "@repo/contracts/aidt-return-reflection";
import { randomUUID } from "node:crypto";
import { clearGuideTestRound, liveGuideEvidence } from "./guide-evidence";
import { forTestBasis } from "./guide-workflow";
import type { Guarded } from "../security/permission-filter";
import { aidtGuideScopeKey } from "@repo/contracts/aidt-workshop/guide";
import { readAidtInterviews, readAidtInterviewMaterials, readAidtInterviewTranscript } from "@repo/contracts/aidt-workshop/aidt-interviews";
import { aidtTestGuideBasis, isAidtGuideFeedbackReference, readAidtTestGroups, updateAidtTestGroup } from "@repo/contracts/aidt-workshop/aidt-test-groups";
import type { StageTransaction } from "./ports";
import { AidtStageError } from "../../domain/aidt-stages/errors";

type Draft = SharedStageValue["content"]["draft"];
const same = (a: unknown, b: unknown) => a === b || (a !== undefined && b !== undefined && aidtContextCanonicalJson(a) === aidtContextCanonicalJson(b));
const readOnly = () => { throw new AidtStageError("AIDT_STAGE_READONLY"); };

/** The native editor submits full drafts. Only changes relative to the actor's own projection are edits.
 * Perform the merge on the locked CAS head before content validation. A redacted value is never a write. */
export async function reconcileGuideDraft(tx: StageTransaction, current: SharedStageValue, visible: SharedStageValue, submitted: Draft): Promise<Draft> {
  const stored = current.content.draft, view = visible.content.draft;
  if (stored === view) return submitted;
  const fields = { ...submitted.fields };
  const keys = new Set([...Object.keys(stored.fields),...Object.keys(view.fields),...Object.keys(fields)]);
  const newTranscripts = new Set<string>();
  if (current.stageId === 2) {
    for (const interview of readAidtInterviews(stored.fields)) {
      const key = "interviewTranscript:"+interview.id;
      if (!interview.consent?.notes || stored.fields[key] === view.fields[key] || submitted.fields[key] === view.fields[key]) continue;
      const old = readAidtInterviewTranscript(stored.fields,interview.id);
      const next = readAidtInterviewTranscript(submitted.fields,interview.id);
      if (!next || !old || stored.fields[old.sourceKey] || next.sourceKey === old.sourceKey) continue;
      const material = readAidtInterviewMaterials(submitted.fields,interview.id,current.projectId).find(item=>item.key === next.sourceKey);
      if (material && await tx.evidence?.readableFile(material.reference)) newTranscripts.add(key);
    }
  }
  // The native S6 group is one serialized resource: source selection, consent, location, and feedback must stay together.
  // The same comparison handles the S2 transcript, drawings, captured text and scalar legacy slots.
  for (const key of keys) {
    if (stored.fields[key] === view.fields[key] || newTranscripts.has(key)) continue;
    if (fields[key] !== view.fields[key]) readOnly();
    if (stored.fields[key] === undefined) delete fields[key];
    else fields[key] = stored.fields[key]!;
  }
  if (current.stageId === 6) {
    for (const { id } of readAidtTestGroups(stored.fields)) {
      const scope = aidtGuideScopeKey(6,id), key = "testGroup:"+id;
      if (!same(current.content.guideMaterials?.[scope],visible.content.guideMaterials?.[scope])
        && submitted.fields[key] !== view.fields[key]) readOnly();
    }
    return { ...submitted, fields };
  }

  const before = new Map(stored.discoveryCards?.map(card => [card.id,card]));
  const projected = new Map(view.discoveryCards?.map(card => [card.id,card]));
  const posted = new Map(submitted.discoveryCards?.map(card => [card.id,card]));
  const restricted = new Set<string>();
  for (const [id, card] of before) if (!same(card,projected.get(id))) restricted.add(id);
  for (const { id } of readAidtInterviews(stored.fields)) {
    const scope = aidtGuideScopeKey(2,id);
    if (!same(current.content.guideMaterials?.[scope], visible.content.guideMaterials?.[scope])
      || [...keys].some(key => interviewField(key,id) && stored.fields[key] !== view.fields[key])) restricted.add(id);
  }
  for (const id of restricted) {
    // Removing a card, editing its source or replacing the masked values would mutate the protected entity.
    if (!same(posted.get(id),projected.get(id)) || (submitted.discoveryCards?.filter(card => card.id === id).length ?? 0) > 1) readOnly();
    const transcript = readAidtInterviewTranscript(stored.fields,id);
    const hasBoundSource = !!(transcript && stored.fields[transcript.sourceKey]);
    for (const key of keys) {
      if (!interviewField(key,id) || submitted.fields[key] === view.fields[key] || newTranscripts.has(key)) continue;
      // Once an original has actually been detached, a fresh independent attachment may be added.
      if (!hasBoundSource && !stored.fields[key] && key.startsWith("interviewMaterial:"+id+":")) continue;
      readOnly();
    }
  }
  return { ...submitted, fields, ...(submitted.discoveryCards && {
    discoveryCards: submitted.discoveryCards.map(card => restricted.has(card.id) ? before.get(card.id)! : card),
  }) };
}

function interviewField(key: string, id: string) {
  return key === "interviewRecord:"+id || key === "interviewConfirmed:"+id || key === "interviewArchived:"+id
    || key === "interviewTranscript:"+id || key === "interviewInterpretation:"+id || key === "interviewSituationDiagram:"+id
    || key === "discoveryFile:"+id || key === "discoveryPhoto:"+id || key.startsWith("interviewMaterial:"+id+":")
    || key.startsWith("captured:interviewMaterial:"+id+":");
}


/** Changing channels invalidates the result, even if the student switches back before opening the guide again. */
export async function changeTestGuideBasis(tx: StageTransaction, disclose: <T>(row:Guarded<T>)=>T,
  previous:SharedStageValue, content:SharedStageValue["content"]):Promise<SharedStageValue["content"]> {
  const before = new Map(readAidtTestGroups(previous.content.draft.fields).map(group=>[group.id,group]));
  let draft = content.draft;
  const materials = { ...content.guideMaterials }, evidence = { ...content.guideEvidence };
  let changed = false;
  for (const next of readAidtTestGroups(draft.fields)) {
    const old = before.get(next.id), basis = aidtTestGuideBasis(next);
    if (!old || aidtTestGuideBasis(old) === basis) continue;
    changed = true;
    const key = aidtGuideScopeKey(6,next.id);
    if (materials[key]) {
      const goal = materials[key].testGoal;
      materials[key] = goal ? { testGoal:goal } : {};
    }
    delete evidence[key];
    // A student can carry their plan forward, but real statements and observations belong to the original channel.
    draft = { ...draft, fields: updateAidtTestGroup(draft,{...next,said:"",did:"",confirmedFromMessageId:undefined,
      interpretation:next.interpretation === old.interpretation ? "" : next.interpretation,
      sourceLocation:next.sourceLocation === old.sourceLocation ? "" : next.sourceLocation,
      understandingChange:basis === "field" ? undefined : "insufficient"}).fields };
    draft = { ...draft, fields: { ...draft.fields } };
    clearGuideTestRound(draft.fields, next.id);
    if (!tx.guide) continue;
    const prior = disclose(await tx.guide.current(6,next.id));
    if (prior) await tx.guide.append(6,next.id,{...forTestBasis(prior,basis),revision:prior.revision+1},randomUUID(),"change-test-research-basis");
  }
  return changed ? { ...content,draft,...(content.guideMaterials && {guideMaterials:materials}),...(content.guideEvidence && {guideEvidence:evidence}) } : content;
}

/** A native save may reference an accepted conversational result only in the same live guide. */
export async function validateGuideTestReferences(tx: StageTransaction, disclose: <T>(row: Guarded<T>) => T,
  stage: SharedStageValue | null, submitted: Draft) {
  const previous = readAidtTestGroups(stage?.content.draft.fields ?? {});
  for (const group of readAidtTestGroups(submitted.fields)) {
    if (!isAidtGuideFeedbackReference(group)) continue;
    const before = previous.find(item => item.id === group.id);
    if (before && same(before, group)) continue;
    const record = tx.guide && disclose(await tx.guide.current(6, group.id));
    if (!stage || !before || !record || group.confirmedFromMessageId !== `guide:${record.revision}`
      || group.task !== record.confirmed.testGoal || group.reflection !== record.confirmed.improvement
      || !same(before.source, group.source) || !same(before.material, group.material) || before.sourceLocation !== group.sourceLocation
      || before.audioConsentAt !== group.audioConsentAt || before.surveyResponseId !== group.surveyResponseId
      || aidtTestGuideBasis(group) !== aidtTestGuideBasis(before)) throw new AidtStageError("AIDT_STAGE_PREREQUISITE");
    const prefix = AIDT_TEST_GROUP_ROUND_PREFIX + group.id + ":";
    for (const field of ["understandingChangeStatus", "returnStep", "returnReason", "afterTestBelief"]) {
      const reviewed = record.confirmed[field];
      if (reviewed && (submitted.fields[prefix + field] !== reviewed || (
        submitted.fields.reflectionSourceEntity === group.id && submitted.fields[field] !== reviewed))) {
        throw new AidtStageError("AIDT_STAGE_PREREQUISITE");
      }
    }
    if (aidtTestGuideBasis(group) === "field") {
      if (!record.confirmed.feedback || !record.evidenceKey || record.evidenceKey !== await liveGuideEvidence(tx, stage, group.id))
        throw new AidtStageError("AIDT_STAGE_PREREQUISITE");
    } else if (!group.evidenceGap || group.evidenceGap !== record.confirmed.evidenceGap) throw new AidtStageError("AIDT_STAGE_PREREQUISITE");
  }
}
