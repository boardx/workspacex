import { createHash } from "node:crypto";
import { aidtContextCanonicalJson } from "@repo/contracts/aidt-run-context";
import { readAidtBrainstorms } from "@repo/contracts/aidt-brainstorm";
import { readAidtQuestionSnapshot } from "@repo/contracts/aidt-return-reflection";
import type { SharedStageValue } from "@repo/contracts/aidt-stages";
import { readAidtConfirmedBrainstormRounds } from "@repo/contracts/aidt-workshop/aidt-brainstorm";
import { readAidtDefinition, readAidtDefinitionEvidenceRevision, AIDT_PRIMARY_SURPRISE_ID } from "@repo/contracts/aidt-workshop/aidt-definition";
import { aidtDefinitionEntityConfirmed, aidtDefinitionEntityKind } from "@repo/contracts/aidt-workshop/aidt-definition-chat";
import { isAidtIdeaChatConfirmed } from "@repo/contracts/aidt-workshop/aidt-idea-chat";
import { aidtIdeaClassificationFor } from "@repo/contracts/aidt-workshop/aidt-idea-classification";
import { readAidtIdeaHmwSource } from "@repo/contracts/aidt-workshop/aidt-idea-handoff";
import { aidtInterviewFindingReady, isAidtInterviewArchived, isAidtInterviewConfirmed, readAidtInterviewMaterials, readAidtInterviewPhoto, readAidtInterviewTranscript, readAidtInterviews } from "@repo/contracts/aidt-workshop/aidt-interviews";
import { listAidtProblems } from "@repo/contracts/aidt-workshop/aidt-problem-entities";
import { listAidtConfirmedPrototypeEntities, readAidtPrototypeEntityDraft } from "@repo/contracts/aidt-workshop/aidt-prototype-handoff";
import { readAidtPrototypeReference } from "@repo/contracts/aidt-workshop/aidt-prototype-reference";
import { parseAidtResearchMaterial, researchMaterialKey } from "@repo/contracts/aidt-workshop/aidt-research-material-reference";
import { parseAidtSurpriseReflection, readAidtSurpriseSourceRevision } from "@repo/contracts/aidt-workshop/aidt-surprise-reflection";
import { readPreparedAidtInterview, readAidtTestOutputPreparation } from "@repo/contracts/aidt-workshop/output-preparation";
import { isAidtTestGroupConfirmed, readAidtTestGroups } from "@repo/contracts/aidt-workshop/aidt-test-groups";
import { aidtProblemEntityHasConfirmation } from "@repo/contracts/aidt-workshop/completion";
import { readAidtGuideMaterials, type AidtGuideStage } from "@repo/contracts/aidt-workshop/guide";
import type { AidtOutputEditCommand, AidtOutputEditTarget } from "@repo/contracts/aidt-workshop/output-edits";
import { AidtStageError } from "../../domain/aidt-stages/errors";
import type { Guarded } from "../security/permission-filter";
import { interviewSyntheticAsrContext } from "./interview-skill-draft";
import { discloseGuideStage, liveGuideEvidence } from "./guide-evidence";
import type { StageTransaction } from "./ports";

const unavailable = (): never => { throw new AidtStageError("AIDT_STAGE_NOT_FOUND"); };
type StageReader = (stageId: number, revision?: number) => Promise<SharedStageValue>;
type Disclose = <T>(row: Guarded<T>) => T;
const fingerprint = (value: unknown) => createHash("sha256").update(aidtContextCanonicalJson(value)).digest("hex");

// Reuse only the same entity material across unrelated saves in its enclosing stage.
function scopedMaterial(stage: SharedStageValue, id: string) {
  const draft = stage.content.draft;
  return {
    fields: Object.fromEntries(Object.entries(draft.fields).filter(([key]) => key.split(":").includes(id))),
    guide: readAidtGuideMaterials(stage, stage.stageId as AidtGuideStage, id),
    idea: draft.ideas.find(idea => idea.id === id), card: draft.discoveryCards?.find(card => card.id === id),
  };
}

// Synthetic interview material has a separate provenance check: it is never accepted
// by the teaching guide as a real-world quote. The printable record retains that label.
async function interviewOutputEvidence(tx: StageTransaction, stage: SharedStageValue, id: string) {
  const fields = stage.content.draft.fields;
  const synthetic = interviewSyntheticAsrContext(fields, id, stage.projectId);
  if (!synthetic) return liveGuideEvidence(tx,stage,id);
  if (synthetic.status !== "matching-saved-source-not-reverified") return null;
  const transcript = readAidtInterviewTranscript(fields, id);
  const material = readAidtInterviewMaterials(fields, id, stage.projectId).find(row => row.key === transcript?.sourceKey);
  if (!transcript?.checked || !material || !await tx.evidence?.readableFile(material.reference)) return null;
  return fingerprint({ synthetic, transcript, material, consent: readAidtInterviews(fields).find(row => row.id === id)?.consent });
}

/** Authorize the specific images printed on a finding, including legacy rows without guide evidence. */
async function requireInterviewImages(tx: StageTransaction, source: SharedStageValue, head: SharedStageValue, id: string) {
  const draft = source.content.draft, latest = head.content.draft;
  const selected = draft.fields[researchMaterialKey("photo", id)];
  const attachment = draft.discoveryCards?.find(card => card.id === id)?.photoAttachment;
  if (!selected && !attachment) return;
  const interview = readAidtInterviews(draft.fields).find(row => row.id === id);
  const active = readAidtInterviews(latest.fields).find(row => row.id === id);
  if (!interview?.consent?.photos || !active?.consent?.photos || interview.consent.observedAt !== active.consent.observedAt
    || isAidtInterviewArchived(latest.fields, id)) return unavailable();
  if (selected) {
    const photo = readAidtInterviewPhoto(draft,interview,source.projectId)?.reference;
    const currentPhoto = readAidtInterviewPhoto(latest,active,head.projectId)?.reference;
    if (!photo || !currentPhoto || fingerprint(photo) !== fingerprint(currentPhoto) || !await tx.evidence?.readableFile(photo)) unavailable();
  }
  if (attachment) {
    const currentAttachment = latest.discoveryCards?.find(row => row.id === id)?.photoAttachment;
    if (!currentAttachment || fingerprint(attachment) !== fingerprint(currentAttachment) || !await tx.hasImageAttachment(attachment)) unavailable();
  }
}

// A frozen quote may have been withdrawn since its pinned version. Inspect the current authorization,
// including original-file and survey response access, for every immutable evidence dependency.
function sourceReader(tx: StageTransaction, disclose: Disclose, projectId: string) {
  const cache = new Map<string, SharedStageValue>();
  const read: StageReader = async (id, revision) => {
    const key = JSON.stringify([id, revision]);
    const cached = cache.get(key);
    if (cached) return cached;
    const head = disclose(await tx.current(id)) ?? unavailable();
    const source = revision === undefined || revision === head.revision ? head
      : tx.revision && disclose(await tx.revision(id, revision));
    if (!source || source.projectId !== projectId || source.stageId !== id || (revision && revision !== source.revision)) return unavailable();
    cache.set(key, source);
    return source;
  };
  const checked = new Set<string>();
  const check = async (id: number, revision: number, selectedIds?: readonly string[]) => {
    const key = JSON.stringify([id, revision, selectedIds]);
    if (checked.has(key)) return;
    const source = await read(id, revision), head = await read(id);
    const visible = await discloseGuideStage(tx, source, head);
    if (visible !== source && (!selectedIds || selectedIds.some(entity =>
      fingerprint(scopedMaterial(visible, entity)) !== fingerprint(scopedMaterial(source, entity))))) unavailable();
    if (id === 2) {
      const currentInterviews = readAidtInterviews(head.content.draft.fields);
      const originalInterviews = readAidtInterviews(source.content.draft.fields);
      if (selectedIds?.some(entity => !originalInterviews.some(row => row.id === entity && row.consent?.notes)
        || !source.content.draft.discoveryCards?.some(card => card.id === entity))) unavailable();
      for (const past of originalInterviews) {
        if (selectedIds && !selectedIds.includes(past.id)) continue;
        const current = currentInterviews.find(row => row.id === past.id);
        if (past.consent?.notes && (!current?.consent?.notes || isAidtInterviewArchived(head.content.draft.fields, past.id)
          || past.consent.observedAt !== current.consent.observedAt || (past.consent.audio && !current.consent.audio)
          || (past.consent.photos && !current.consent.photos))) unavailable();
        const transcript = readAidtInterviewTranscript(source.content.draft.fields,past.id);
        if (transcript?.checked || transcript?.nativeAudio) {
          const proof = await interviewOutputEvidence(tx,source,past.id);
          if (!proof || (head.revision !== revision && proof !== await interviewOutputEvidence(tx,head,past.id))) unavailable();
        }
        await requireInterviewImages(tx,source,head,past.id);
      }
    }
    if (id === 6) {
      for (const group of readAidtTestGroups(source.content.draft.fields)) {
        if (group.evidenceOrigin || group.researchPath === "virtual" || !(group.material || group.surveyResponseId)) continue;
        const proof = await liveGuideEvidence(tx,source,group.id);
        if (!proof || (head.revision !== revision && proof !== await liveGuideEvidence(tx,head,group.id))) unavailable();
      }
    }
    checked.add(key);
    for (const ref of source.sourceStageRevisions) await check(ref.stageId, ref.revision);
    const definitionEvidence = id === 3 && readAidtDefinitionEvidenceRevision(source.content.draft.fields);
    if (definitionEvidence) await check(2, definitionEvidence);
  };
  return { read, check };
}

async function outputKey(tx: StageTransaction, disclose: Disclose, target: AidtOutputEditTarget, stage: SharedStageValue,
  sources: ReturnType<typeof sourceReader>) {
  const id = target.entityId, code = target.templateId;
  const { draft } = stage.content, { fields } = draft;
  const head = await sources.read(stage.stageId);
  if (code === "7-1" && stage.stageId === 6) {
    const report = stage.content.reports?.[id] ?? (id === "group-report" ? stage.content.summaryReport : undefined);
    if (!report?.confirmedAtRevision) return unavailable();
    for (const ref of report.sourceStageRevisions) await sources.check(ref.stageId, ref.revision);
    return fingerprint(report);
  }
  if (code === "2-1" && stage.stageId === 2) {
    const plan = readPreparedAidtInterview(stage,id) ?? unavailable();
    if (plan.topicRevision) await sources.check(1,plan.topicRevision);
    return fingerprint({ adopted:plan.adopted, kind:plan.kind ?? "interview", topic:plan.topic, topicRevision:plan.topicRevision,
      problemEntityId:plan.problemEntityId, code:plan.code, displayName:plan.displayName });
  }
  if ((code === "6-1" || code === "6-2:blank") && stage.stageId === 6) {
    const plan = readAidtTestOutputPreparation(stage,id);
    if (!plan?.checklist) return unavailable();
    const { group, checklist } = plan;
    const pinned = await sources.read(5,group.stage5Revision);
    const draft = pinned.content.draft;
    const prototype = group.prototypeEntity ? readAidtPrototypeEntityDraft(draft,group.prototypeEntity) : draft;
    const reference = prototype && readAidtPrototypeReference(prototype);
    if (!reference || reference.designId !== group.designId || reference.versionId !== group.versionId
      || !tx.linkedPrototypeDesign || !disclose(await tx.linkedPrototypeDesign(group.designId))
      || !tx.prototypeVersion || !disclose(await tx.prototypeVersion(group.designId,group.versionId))) return unavailable();
    await sources.check(5,group.stage5Revision);
    return fingerprint({ checklist, prototypeEntity:group.prototypeEntity });
  }
  if (!code.startsWith(stage.stageId + "-")) return unavailable();
  for (const ref of stage.sourceStageRevisions) {
    if (stage.stageId !== 3 || ref.stageId !== 2) await sources.check(ref.stageId, ref.revision);
  }
  const scoped = scopedMaterial(stage, id);
  const visible = await discloseGuideStage(tx, stage, head);
  if (visible !== stage && fingerprint(scopedMaterial(visible, id)) !== fingerprint(scoped)) unavailable();
  let extra: unknown;
  switch (stage.stageId) {
    case 1:
      if (code !== "1-1" || !listAidtProblems(draft).some(row => row.id === id && !row.archived)
        || !await aidtProblemEntityHasConfirmation(stage, id)) unavailable();
      break;
    case 2: {
      const interview = readAidtInterviews(fields).find(item => item.id === id);
      if (!interview?.consent?.notes || !isAidtInterviewConfirmed(fields,id) || isAidtInterviewArchived(fields,id)) return unavailable();
      if (code !== "2-2" || !aidtInterviewFindingReady(draft,interview,stage.projectId)) unavailable();
      await requireInterviewImages(tx,stage,head,id);
      extra = await interviewOutputEvidence(tx,stage,id) ?? unavailable();
      if (head.revision !== stage.revision && extra !== await interviewOutputEvidence(tx,head,id)) unavailable();
      break;
    }
    case 3: {
      const kind = aidtDefinitionEntityKind(draft, id);
      if (code !== ({persona:"3-1",hmw:"3-2",surprise:"3-3"} as const)[kind ?? "surprise"] || !kind) unavailable();
      const pinned = (id === AIDT_PRIMARY_SURPRISE_ID && readAidtSurpriseSourceRevision(draft)) || readAidtDefinitionEvidenceRevision(fields);
      const interview = await sources.read(2, pinned || undefined);

      const cards = interview.content.draft.discoveryCards ?? [];
      if (!aidtDefinitionEntityConfirmed(draft,id,cards,interview.revision)) unavailable();
      const records = readAidtDefinition(fields), hmw = records.hmws.find(row => row.id === id);
      const primary = id === AIDT_PRIMARY_SURPRISE_ID ? parseAidtSurpriseReflection(draft,cards,interview.revision) : undefined;
      const record = [...records.personas,...records.surprises,...records.hmws].find(row => row.id === id);
      await sources.check(2, interview.revision, primary?.cardIds ?? record?.cardIds);
      extra = { pinned: interview.revision, primary,
        personas: hmw?.personaIds.map(persona => scopedMaterial(stage,persona)) };
      break;
    }
    case 4: {
      const ideaId = code === "4-1" ? id : /^4-1:([\w-]+)$/u.exec(code)?.[1];
      if (!ideaId) return unavailable();
      const round = code !== "4-1" && readAidtConfirmedBrainstormRounds(draft,stage.projectId,{ sessionId:id }).find(r => r.sheetIds.includes(ideaId));
      if (code !== "4-1" ? !round : !isAidtIdeaChatConfirmed(draft,id)) unavailable();
      const idea = (round ? round.ideas : draft.ideas).find(row => row.id === ideaId);
      const media = parseAidtResearchMaterial((round ? round.draft : draft).fields[researchMaterialKey("idea",ideaId)]);
      if (media && !await tx.evidence?.readableFile(media) || idea?.imageAttachment && !await tx.hasImageAttachment(idea.imageAttachment)) unavailable();
      const hmw = round ? round.source : readAidtBrainstorms(fields).find(session => session.candidates.includes(id))?.source ?? readAidtIdeaHmwSource(draft,ideaId);
      if (hmw) await sources.check(3,hmw.revision);
      if (round) {
        // A confirmed sheet renders the frozen idea, even while its live draft is being edited.
        return fingerprint({
          round: round.stableId, title: round.title, selected: round.selectedIds.includes(ideaId),
          idea, media, hmw, classification: aidtIdeaClassificationFor(round.classificationDraft, ideaId),
          usage: scoped.guide.usage, verificationGoal: scoped.guide.verificationGoal,
        });
      }
      extra = { idea: scopedMaterial(stage,ideaId), hmw };
      break;
    }
    case 5: {
      const prototype = listAidtConfirmedPrototypeEntities(draft).find(row => row.id === id);
      const design = prototype && readAidtPrototypeReference(prototype.draft);
      if (code !== "5-1" || !design || !tx.linkedPrototypeDesign || !disclose(await tx.linkedPrototypeDesign(design.designId))
        || !tx.prototypeVersion || !disclose(await tx.prototypeVersion(design.designId,design.versionId))) unavailable();
      extra = prototype?.draft;
      break;
    }
    case 6: {
      const group = readAidtTestGroups(fields).find(row => row.id === id && !row.archived);
      if ((code !== "6-2" && code !== "6-3") || !group || !isAidtTestGroupConfirmed(group)) return unavailable();
      const live = await liveGuideEvidence(tx, stage, id);
      if ((group.material || group.surveyResponseId) && !group.evidenceOrigin && group.researchPath !== "virtual"
        && (!live || (head.revision !== stage.revision && live !== await liveGuideEvidence(tx,head,id)))) unavailable();
      await sources.check(5, group.stage5Revision);
      extra = { question: readAidtQuestionSnapshot(draft), live };
      break;
    }
    default: return unavailable();
  }
  return fingerprint({ scoped, extra, references: stage.sourceStageRevisions });
}

export async function useOutputEdits(tx: StageTransaction, disclose: Disclose, target: AidtOutputEditTarget, command?: AidtOutputEditCommand) {
  if (!tx.outputEdits) throw new AidtStageError("AIDT_STAGE_UNAVAILABLE");
  const sources = sourceReader(tx, disclose, target.projectId);
  const head = await sources.read(target.stageId);
  const currentKey = await outputKey(tx, disclose, target, head, sources);
  const key = target.sourceRevision === head.revision ? currentKey
    : await outputKey(tx, disclose, target, await sources.read(target.stageId,target.sourceRevision), sources);
  // Immutable history can be read while its underlying evidence remains authorized; publication
  // of a different source version prevents writing stale edits into either version.
  if (command && key !== currentKey) throw new AidtStageError("AIDT_STAGE_SOURCE_STALE");
  const current = disclose(await tx.outputEdits.read(target,key)) ?? { revision: 0, fields: {} };
  if (!command) return current;
  if (fingerprint(command.fields) === fingerprint(current.fields) && [current.revision, current.revision - 1].includes(command.expectedRevision)) return current;
  if (command.expectedRevision !== current.revision) throw new AidtStageError("AIDT_STAGE_REVISION_CONFLICT");
  const next = { revision: current.revision + 1, fields: command.fields };
  await tx.outputEdits.append(target,key,next);
  return next;
}
