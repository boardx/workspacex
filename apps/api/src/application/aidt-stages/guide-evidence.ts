import { createHash } from "node:crypto";
import type { SharedStageValue } from "@repo/contracts/aidt-stages";
import { aidtContextCanonicalJson } from "@repo/contracts/aidt-run-context";
import { AIDT_TEST_GROUP_ROUND_PREFIX } from "@repo/contracts/aidt-return-reflection";
import { aidtGuideScopeKey } from "@repo/contracts/aidt-workshop/guide";
import { researchMaterialKey } from "@repo/contracts/aidt-workshop/aidt-research-material-reference";
import { interviewAudioText, aidtSituationDiagramKey, readAidtInterviewPhoto, readAidtInterviews, readAidtInterviewTranscript, readAidtInterviewMaterials, isAidtInterviewArchived } from "@repo/contracts/aidt-workshop/aidt-interviews";
import { aidtTestGuideBasis, readAidtTestGroups } from "@repo/contracts/aidt-workshop/aidt-test-groups";
import { checkedInterviewExcerpt } from "./interview-skill-draft";
import type { StageTransaction } from "./ports";

export function sensitiveGuideFields(stageId: number) {
  return stageId === 2 ? ["quote", "context", "observationFinding"] : stageId === 6 ? ["feedback"] : [];
}
/** A student's interpretation of a restricted field test may quote the same
 * source as the original feedback. Redact these with that source on read. */
export function evidenceBoundGuideFields(stageId: number) {
  return stageId === 6 ? [...sensitiveGuideFields(stageId), "afterTestBelief", "improvement", "returnReason"]
    : sensitiveGuideFields(stageId);
}
const hash = (data: unknown) => createHash("sha256").update(aidtContextCanonicalJson(data)).digest("hex");

/** Identity and permission both matter: a freshly authorized different file must not unlock old text. */
export async function liveGuideEvidence(tx: StageTransaction, stage: SharedStageValue | null, id: string) {
  if (!stage || !tx.evidence || !id) return null;
  const draft = stage.content.draft;
  if (stage.stageId === 2) {
    const interview = readAidtInterviews(draft.fields).find(item => item.id === id);
    const transcript = readAidtInterviewTranscript(draft.fields, id);
    const excerpt = checkedInterviewExcerpt(draft.fields, id, stage.projectId);
    const source = readAidtInterviewMaterials(draft.fields, id, stage.projectId).find(m => m.key === transcript?.sourceKey)?.reference;
    if (transcript?.nativeDocument) {
      const pin = transcript.nativeDocument;
      const source = excerpt && await tx.evidence.nativeDocument?.(id, pin.clientMessageId, pin.attachmentId);
      return source && excerpt && source.pin.name === pin.name && source.text.includes(excerpt.text)
        ? hash([pin, transcript.text, interview?.consent?.observedAt]) : null;
    }
    if (transcript?.nativeAudio) {
      const text = excerpt && interview?.consent?.asr && await tx.evidence.nativeTranscript?.(id, transcript.nativeAudio);
      return text && excerpt && text.includes(excerpt.text) ? hash([transcript.nativeAudio,interview?.consent?.observedAt]) : null;
    }
    if (!interview?.consent?.notes || isAidtInterviewArchived(draft.fields, id)
      || !excerpt || !source || !await tx.evidence.readableFile(source, transcript?.pasted ? transcript.text : undefined)) return null;
    const identity = [source, transcript, interview.consent.observedAt];
    return hash(interview.kind === "observation" ? ["observation", ...identity] : identity);
  }
  if (stage.stageId === 6) {
    const group = readAidtTestGroups(draft.fields).find(g => g.id === id);
    if (!group || group.archived || group.evidenceOrigin || group.researchPath === "virtual") return null;
    if (group.material) {
      if (group.material.mime.startsWith("audio/") && !group.audioConsentAt || !await tx.evidence.readableFile(group.material)) return null;
      return hash([group.material, group.source, group.sourceLocation, group.audioConsentAt ?? null]);
    }
    if (group.source?.kind === "survey" && group.surveyResponseId) {
      const answer = await tx.evidence.surveyResponseHash(group.source.id, group.surveyResponseId);
      if (answer) return hash([group.source.id, group.surveyResponseId, answer]);
    }
  }
  return null;
}

/** A published round mirrors its source group and student reflections in the
 * scoped fields and (for the active publication) in the compatibility fields. */
export function clearGuideTestRound(fields: Record<string, string>, id: string) {
  const prefix = AIDT_TEST_GROUP_ROUND_PREFIX + id + ":";
  for (const key of Object.keys(fields)) {
    if (!key.startsWith(prefix)) continue;
    const native = key.slice(prefix.length);
    if (fields.reflectionSourceEntity === id && fields[native] === fields[key]) delete fields[native];
    delete fields[key];
  }
}

/** Apply current-source disclosure to all stage read surfaces, including immutable history and CAS receipts. */
export async function discloseGuideStage(tx: StageTransaction, row: SharedStageValue, latest: SharedStageValue | null) {
  const sensitive = sensitiveGuideFields(row.stageId);
  if (!sensitive.length) return row;
  const bound = evidenceBoundGuideFields(row.stageId);
  const materials = { ...row.content.guideMaterials };
  const keys = new Set([...Object.keys(materials), ...Object.keys(row.content.guideEvidence ?? {}),
    ...Object.keys(latest?.content.guideMaterials ?? {}), ...Object.keys(latest?.content.guideEvidence ?? {})]);
  const draft = row.content.draft;
  const fields = { ...draft.fields };
  let cards = draft.discoveryCards;
  let changed = false;
  if (row.stageId === 2) {
    const latestFields = latest?.content.draft.fields ?? {};
    for (const interview of readAidtInterviews(fields)) {
      const id = interview.id, key = aidtSituationDiagramKey(id);
      const active = readAidtInterviews(latestFields).find(item => item.id === id);
      const scope = aidtGuideScopeKey(2,id);
      const native = readAidtInterviewTranscript(fields, id);
      if (native?.nativeAudio || native?.nativeDocument || native?.pasted) keys.add(scope);
      const card = cards?.find(item => item.id === id);
      if (keys.has(scope) && (card?.photoRef || card?.photoAttachment || fields[researchMaterialKey("photo",id)])) {
        const oldPhoto = readAidtInterviewPhoto(draft, interview,row.projectId)?.reference;
        const currentPhoto = latest && active && readAidtInterviewPhoto(latest.content.draft,active,row.projectId)?.reference;
        const currentAttachment = latest?.content.draft.discoveryCards?.find(item => item.id === id)?.photoAttachment;
        const imageAllowed = active?.consent?.photos && oldPhoto && currentPhoto && hash(currentPhoto) === hash(oldPhoto)
          && await tx.evidence?.readableFile(oldPhoto);
        const attachmentAllowed = active?.consent?.photos && card?.photoAttachment && currentAttachment
          && hash(card.photoAttachment) === hash(currentAttachment) && await tx.hasImageAttachment(currentAttachment);
        if (!imageAllowed && !attachmentAllowed) {
          delete fields[researchMaterialKey("photo",id)];
          cards = cards?.map(item => item.id === id ? {...item,photoRef:"",photoAttachment:undefined} : item);
          changed = true;
        }
      }
      if (!fields[key]) continue;
      const sameNotes = !!active?.consent?.notes && active.consent.observedAt === interview.consent?.observedAt
        && !isAidtInterviewArchived(latestFields, id) && latestFields[key] === fields[key];
      const bound = readAidtInterviewTranscript(fields, id)?.checked || interviewAudioText(fields, id, row.projectId);
      const live = bound && sameNotes ? await liveGuideEvidence(tx, latest, id) : null;
      const prior = row.content.guideEvidence?.[scope];
      if (!sameNotes || (bound && (!live || (prior && live !== prior) || (row.revision !== latest?.revision && await liveGuideEvidence(tx, row, id) !== live)))) {
        delete fields[key];
        changed = true;
      }
    }
  }
  for (const key of keys) {
    const saved = materials[key] ?? {};
    let scope: unknown;
    try { scope = JSON.parse(key); } catch { continue; }
    if (!Array.isArray(scope) || scope[0] !== row.stageId) continue;
    const id = typeof scope[1] === "string" ? scope[1] : "";
    const pinned = row.content.guideEvidence?.[key];
    const hasSavedText = sensitive.some(field => saved[field]);
    const card = row.stageId === 2 && cards?.find(c => c.id === id);
    const historicalNative = row.stageId === 2
      ? !!readAidtInterviewTranscript(fields,id)?.pasted || !!readAidtInterviewTranscript(fields,id)?.nativeDocument || !!readAidtInterviewTranscript(fields,id)?.nativeAudio || !!readAidtInterviewTranscript(fields,id)?.checked || !!interviewAudioText(fields, id, row.projectId) || !!(card && (card.context || card.quote))
      : readAidtTestGroups(fields).some(g => g.id === id && aidtTestGuideBasis(g) === "field" && (g.said || g.did || g.interpretation));
    if (!pinned && !hasSavedText && !historicalNative) continue;
    const live = await liveGuideEvidence(tx, latest, id);
    const priorSource = !pinned && !hasSavedText && historicalNative && live
      ? (row.revision === latest?.revision ? live : await liveGuideEvidence(tx, row, id)) : null;
    if (live && live === (pinned ?? priorSource)) continue;
    changed = true;
    if (materials[key]) materials[key] = Object.fromEntries(Object.entries(saved).filter(([field]) => !bound.includes(field)));
    if (row.stageId === 2) {
      // Replacement evidence remains available for the student to inspect and confirm again.
      if (!live || (row.revision !== latest?.revision && await liveGuideEvidence(tx, row, id) !== live)) {
        delete fields["interviewTranscript:" + id];
        for (const field of Object.keys(fields)) if (field.startsWith("captured:interviewMaterial:" + id + ":")) delete fields[field];
      }
      delete fields["interviewInterpretation:" + id];
      cards = cards?.map(c => c.id === id ? { ...c, quote: "", context: "", headline: "", sourceRef: "", photoRef: "", photoAttachment: undefined } : c);
      if (!id) { delete fields.quote; delete fields.context; }
    } else {
      clearGuideTestRound(fields, id);
      const group = readAidtTestGroups(fields).find(g => g.id === id);
      if (group) fields["testGroup:" + id] = JSON.stringify({ ...group, said: "", did: "", interpretation: "", sourceLocation: "",
        ...(group.reflection && { reflection: "" }), ...(group.decisionReason && { decisionReason: "" }),
        ...(group.afterTestBelief && { afterTestBelief: "" }) });
      if (!id && fields.inference === saved.feedback) delete fields.inference;
    }
  }
  return changed ? { ...row, content: { ...row.content, guideMaterials: materials, draft: { ...draft, fields, ...(cards && { discoveryCards: cards }) } } } : row;
}
