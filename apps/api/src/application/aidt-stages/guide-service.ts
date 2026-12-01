import { randomUUID } from "node:crypto";
import { AidtGuideStage, aidtGuideScopeKey, type AidtGuideCommand, type AidtGuideState } from "@repo/contracts/aidt-workshop/guide";
import { AidtEntityId, StageContent, isStageRequestTooLarge, type SharedStageValue } from "@repo/contracts/aidt-stages";
import { aidtSituationDiagramKey, readAidtInterviews } from "@repo/contracts/aidt-workshop/aidt-interviews";
import { aidtTestGuideBasis, readAidtTestGroups, updateAidtTestGroup } from "@repo/contracts/aidt-workshop/aidt-test-groups";
import { readAidtPrototypeEntityDraft, readAidtPrototypeInputSelection } from "@repo/contracts/aidt-workshop/aidt-prototype-handoff";
import { readAidtDefinitionEvidenceRevision } from "@repo/contracts/aidt-workshop/aidt-definition";
import { readAidtBrainstorm } from "@repo/contracts/aidt-brainstorm";
import { isAidtConfirmedHmwSource } from "@repo/contracts/aidt-stages";
import { AidtStageError } from "../../domain/aidt-stages/errors";
import { checkedInterviewExcerpt } from "./interview-skill-draft";
import { liveGuideEvidence, sensitiveGuideFields } from "./guide-evidence";
import { guideSources, projectWorkshopProgress } from "./guide-progress";
import { aidtSavedEntityTitle, isAidtPrototypeEntityArchived } from "./entity-thread";
import { forTestBasis, type GuideRecord } from "./guide-workflow";
import { runAidtGuide } from "./save-workflow";
import { applyGuideField, emptyGuideDraft, guideConfig, guideSuggestion, hasNativeDirectory } from "./guide-artifacts";
import type { StageTransaction, StageActor } from "./ports";
import type { Guarded } from "../security/permission-filter";

export async function useAidtGuide(tx: StageTransaction, disclose: <T>(r: Guarded<T>) => T, actor: StageActor,
  stageId: AidtGuideStage, entity: string | undefined, command?: AidtGuideCommand): Promise<AidtGuideState> {
  if (!tx.guide) throw new AidtStageError("AIDT_STAGE_UNAVAILABLE");
  const entityId = stageId === 7 ? entity ?? "group-report" : entity;
  if (!AidtGuideStage.safeParse(stageId).success || (entityId !== undefined && !AidtEntityId.safeParse(entityId).success)) {
    throw new AidtStageError("AIDT_STAGE_INVALID");
  }
  const physicalId = Math.min(stageId, 6);
  const stages: Record<number, SharedStageValue> = {};
  for (let id = 1; id <= physicalId; id++) {
    const stage = disclose(await tx.current(id));
    if (stage) stages[id] = stage;
  }
  if (!(await projectWorkshopProgress(tx, disclose, stages)).unlocked.has(stageId)) throw new AidtStageError("AIDT_STAGE_PREREQUISITE");
  const current = stages[physicalId] ?? null;
  const resource = stageId === 5 && entityId && tx.projectResources
    && disclose(await tx.projectResources())?.some(item => item.kind === "design" && item.id === entityId && item.status !== "archived");
  const valid = entityId ? stageId === 5 ? resource && !isAidtPrototypeEntityArchived(current, entityId)
    : aidtSavedEntityTitle(current, entityId, stageId === 7 ? "report" : "stage") !== null
    : !!current && !hasNativeDirectory(current);
  if (!valid) throw new AidtStageError("AIDT_STAGE_NOT_FOUND");
  const before = current?.revision ?? 0;
  if (current?.sourceStageRevisions.some(ref => ref.revision !== stages[ref.stageId]?.revision)) throw new AidtStageError("AIDT_STAGE_SOURCE_STALE");
  if (current && entityId) {
    const draft = current.content.draft;
    const interview = stageId === 2 && readAidtInterviews(draft.fields).find(item => item.id === entityId);
    const group = stageId === 6 && readAidtTestGroups(draft.fields).find(item => item.id === entityId);
    const prototype = stageId === 5 && readAidtPrototypeEntityDraft(draft, entityId);
    const source = prototype && readAidtPrototypeInputSelection(prototype);
    if ((interview && interview.topicRevision !== null && interview.topicRevision !== stages[1]?.revision)
      || (group && group.stage5Revision !== stages[5]?.revision)
      || (source && source.revision !== stages[4]?.revision)) throw new AidtStageError("AIDT_STAGE_SOURCE_STALE");
  }
  if (stageId === 3 && current) {
    const rev = readAidtDefinitionEvidenceRevision(current.content.draft.fields);
    if (rev !== null && rev !== stages[2]?.revision) throw new AidtStageError("AIDT_STAGE_SOURCE_STALE");
  }
  if (stageId === 4 && current && entityId) {
    const session = readAidtBrainstorm(current.content.draft.fields, entityId);
    if (session?.guided && !isAidtConfirmedHmwSource(stages[3] ?? null, session.source)) throw new AidtStageError("AIDT_STAGE_SOURCE_STALE");
  }
  const sources = Object.values(stages).filter(stage => stage.stageId < stageId);
  const sourceKey = guideSources(stages, stageId);
  const stored = await tx.guide.current(stageId, entityId ?? "");
  const saved = disclose(stored);
  let record: GuideRecord = saved?.sourceKey === sourceKey ? saved : { revision: saved?.revision ?? 0, sourceKey, confirmed: {}, proposal: null };
  const testGroup = stageId === 6 && current ? readAidtTestGroups(current.content.draft.fields).find(item => item.id === entityId) : undefined;
  const basis = aidtTestGuideBasis(testGroup);
  const basisChanged = stageId === 6 && (record.testBasis ?? "field") !== basis;
  if (stageId === 6) record = forTestBasis(record,basis);
  const requestKey = command && JSON.stringify([stageId, entityId ?? null, command.expectedRevision, command.action, command.fieldId,
    command.action === "propose" ? command.value : null]);
  const receipt = command && disclose(await tx.guide.receipt(command.operationId));
  if (receipt && receipt.requestKey !== requestKey) throw new AidtStageError("AIDT_STAGE_OPERATION_CONFLICT");
  const sensitive = sensitiveGuideFields(stageId);
  const evidenceKey = sensitive.length && entityId ? await liveGuideEvidence(tx, current, entityId) : null;
  const permitted = !!evidenceKey && record.evidenceKey === evidenceKey;
  const configFor = (artifact: SharedStageValue | null, confirmed: Record<string, string>) => {
    const base = guideConfig(stageId, artifact, entityId, confirmed);
    return { ...base, waiting: (field: (typeof base.fields)[number]) => base.waiting(field) ?? (
      sensitive.includes(field.id) && !evidenceKey ? (stageId === 2 ? "请先关联可访问的访谈原件，定位并核对摘录。"
        : "请先关联可访问的现场材料或有效问卷答卷。") : null) };
  };
  const config = (confirmed: Record<string, string>) => configFor(current, confirmed);
  if (sensitive.length && !permitted) {
    const confirmed = Object.fromEntries(Object.entries(record.confirmed).filter(([id]) => !sensitive.includes(id)));
    record = { ...record, confirmed, evidenceKey: undefined,
      proposal: record.proposal && !sensitive.includes(record.proposal.fieldId) ? record.proposal : null };
  }
  const change = receipt ? undefined : command;
  if (change && !basisChanged && !evidenceKey && saved && (sensitive.some(field => saved.confirmed[field])
    || (saved.proposal && sensitive.includes(saved.proposal.fieldId)))) throw new AidtStageError("AIDT_STAGE_READONLY");
  if (change && stageId === 2 && entityId && current && change.fieldId === "quote") {
    const quote = change.action === "propose" ? change.value : record.proposal?.value;
    const excerpt = checkedInterviewExcerpt(current.content.draft.fields, entityId, actor.projectId);
    if (!quote || !excerpt?.text.includes(quote)) throw new AidtStageError("AIDT_STAGE_INVALID");
  }
  const transition = await runAidtGuide({ stageId, config, record, artifactRevision: before, command: change });
  function withSuggestion(view: AidtGuideState, stage: SharedStageValue | null) {
    const field = view.currentField;
    if (!field || view.proposal) return view;
    if (sensitive.includes(field.id) && !permitted) return view;
    const suggestion = guideSuggestion(stage, stageId, entityId, field.id) || (!basisChanged && saved?.confirmed[field.id]);
    return suggestion && suggestion.length <= field.maxLength ? { ...view, suggestedValue: suggestion } : view;
  }
  if (!change || !requestKey) return withSuggestion(transition.view, current);
  record = transition.record;
  if (evidenceKey && sensitive.includes(change.fieldId)) record = { ...record, evidenceKey };
  let artifact = current;
  if (change.action === "confirm") {
    let base = current?.content.draft ?? emptyGuideDraft();
    const scope = aidtGuideScopeKey(stageId, entityId);
    const previousEvidence = current?.content.guideEvidence?.[scope];
    if (stageId === 2 && entityId && evidenceKey && previousEvidence && previousEvidence !== evidenceKey) {
      const fields = { ...base.fields };
      delete fields[aidtSituationDiagramKey(entityId)];
      delete fields["interviewInterpretation:"+entityId];
      base = { ...base, fields, discoveryCards: base.discoveryCards?.map(card => card.id === entityId
        ? { ...card, quote: "", context: "", headline:"", sourceRef:"" } : card) };
    }
    if (stageId === 6 && entityId && evidenceKey && previousEvidence && previousEvidence !== evidenceKey && sensitive.includes(change.fieldId)) {
      const group = readAidtTestGroups(base.fields).find(item => item.id === entityId);
      if (group) base = updateAidtTestGroup(base,{...group,said:"",did:"",interpretation:"",confirmedFromMessageId:undefined});
    }
    const nextDraft = applyGuideField(stageId, base, entityId, change.fieldId, record.confirmed[change.fieldId]!, stages);
    let reportContent = current?.content;
    if (stageId === 7 && reportContent) {
      const reports = { ...reportContent.reports };
      const id = entityId!;
      if (reports[id]?.confirmedAtRevision) reports[id] = { ...reports[id], confirmedAtRevision: undefined };
      reportContent = { ...reportContent, ...(reportContent.reports && { reports }),
        ...(id === "group-report" && reportContent.summaryReport && { summaryReport: { ...reportContent.summaryReport, confirmedAtRevision: undefined } }) };
    }
    const content = StageContent.safeParse({ schemaVersion: 1, ...reportContent, draft: nextDraft,
      ...(record.evidenceKey && { guideEvidence: { ...current?.content.guideEvidence, [scope]: record.evidenceKey } }),
      guideMaterials: { ...current?.content.guideMaterials, [scope]: record.confirmed } });
    if (!content.success) throw new AidtStageError("AIDT_STAGE_INVALID");
    if (isStageRequestTooLarge(content.data)) throw new AidtStageError("AIDT_STAGE_TOO_LARGE");
    const refs = current && (stageId === 7 || current.sourceStageRevisions.length) ? current.sourceStageRevisions : sources.filter(s => s.stageId < physicalId)
      .map(s => ({ stageId: s.stageId, revision: s.revision }));
    artifact = disclose(await tx.append({ projectId: actor.projectId, stageId: physicalId, operationId: randomUUID(),
      expectedRevision: before, content: content.data, sourceStageRevisions: refs }, requestKey));
  }
  await tx.guide.append(stageId, entityId ?? "", record, change.operationId, requestKey);
  const next = (confirmed: Record<string, string>) => configFor(artifact, confirmed);
  return withSuggestion((await runAidtGuide({ stageId, config: next, record, artifactRevision: artifact?.revision ?? 0 })).view, artifact);
}
