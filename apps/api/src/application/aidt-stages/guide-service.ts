import { AIDT_TEST_GROUP_ROUND_PREFIX } from "@repo/contracts/aidt-return-reflection";
import { randomUUID } from "node:crypto";
import { isAidtInterviewOutlineEdit, AIDT_GUIDE_FIELDS, AidtGuideStage, aidtGuideScopeKey, type AidtGuideCommand, type AidtGuideState } from "@repo/contracts/aidt-workshop/guide";
import { AidtEntityId, StageContent, isStageRequestTooLarge, type SharedStageValue } from "@repo/contracts/aidt-stages";
import { aidtProblemEntityHasConfirmation } from "@repo/contracts/aidt-workshop/completion";
import { listAidtProblems, readAidtProblemEntityDraft } from "@repo/contracts/aidt-workshop/aidt-problem-entities";
import { aidtInterviewTopicLimit, isAidtInterviewConfirmed, aidtSituationDiagramKey, readAidtInterviews } from "@repo/contracts/aidt-workshop/aidt-interviews";
import { aidtTestGuideBasis, readAidtTestGroups, updateAidtTestGroup } from "@repo/contracts/aidt-workshop/aidt-test-groups";
import { readAidtPrototypeEntityDraft, readAidtPrototypeInputSelection } from "@repo/contracts/aidt-workshop/aidt-prototype-handoff";
import { readAidtDefinitionEvidenceRevision } from "@repo/contracts/aidt-workshop/aidt-definition";
import { readAidtBrainstorm } from "@repo/contracts/aidt-brainstorm";
import { isAidtConfirmedHmwSource } from "@repo/contracts/aidt-stages";
import { AidtStageError } from "../../domain/aidt-stages/errors";
import { explicitInterviewTurn, recoverInterviewOutline, resumeInterviewGuide, reviewInterviewQuestions, studentQuestionList, suggestInterviewQuestions } from "./guide-interview";
import { checkedInterviewExcerpt, interviewSyntheticAsrContext } from "./interview-skill-draft";
import { clearGuideTestRound, evidenceBoundGuideFields, liveGuideEvidence, sensitiveGuideFields } from "./guide-evidence";
import { guideSources, projectWorkshopProgress } from "./guide-progress";
import { aidtSavedEntityTitle, isAidtPrototypeEntityArchived } from "./entity-thread";
import { forTestBasis, type GuideRecord } from "./guide-workflow";
import { runAidtGuide } from "./save-workflow";
import { applyGuideField, emptyGuideDraft, guideConfig, guideSuggestion, hasNativeDirectory } from "./guide-artifacts";
import type { GuideDialogueContext, GuideDialogueResult } from "./guide-dialogue";
import type { StageTransaction, StageActor } from "./ports";
import type { Guarded } from "../security/permission-filter";

type DialoguePass =
  | { prepare(context: GuideDialogueContext, version: string): void }
  | { version: string; result: GuideDialogueResult };

export async function useAidtGuide(tx: StageTransaction, disclose: <T>(r: Guarded<T>) => T, actor: StageActor,
  stageId: AidtGuideStage, entity: string | undefined, command?: AidtGuideCommand, dialogue?: DialoguePass): Promise<AidtGuideState> {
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
    if (interview && interview.topicRevision !== null && interview.topicRevision !== stages[1]?.revision) {
      const problemId = interview.problemEntityId;
      const currentDirectorySource = current.sourceStageRevisions.some(ref => ref.stageId === 1 && ref.revision === stages[1]?.revision);
      const historical = currentDirectorySource && problemId && tx.revision
        ? disclose(await tx.revision(1, interview.topicRevision)) : null;
      if (!historical || historical.projectId !== actor.projectId || historical.stageId !== 1 || historical.revision !== interview.topicRevision
        || !problemId || !listAidtProblems(historical.content.draft).some(p => p.id === problemId && !p.archived)
        || readAidtProblemEntityDraft(historical.content.draft, problemId).fields.rewrittenTheme?.slice(0, aidtInterviewTopicLimit) !== interview.topic
        || !await aidtProblemEntityHasConfirmation(historical, problemId)) throw new AidtStageError("AIDT_STAGE_SOURCE_STALE");
    }
    if ((group && group.stage5Revision !== stages[5]?.revision)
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
  // Report supplements are the students' own editable statements, not generated source output.
  // A source refresh still discards old proposals/exchanges; final reports require fresh confirmation.
  const retainedSupplements = stageId === 7 && saved ? Object.fromEntries(AIDT_GUIDE_FIELDS[7]
    .filter(field => saved.confirmed[field.id] !== undefined).map(field => [field.id, saved.confirmed[field.id]!])) : {};
  let record: GuideRecord = saved?.sourceKey === sourceKey ? saved
    : { revision: saved?.revision ?? 0, sourceKey, confirmed: retainedSupplements, proposal: null };
  // Native edits also apply to an ongoing card conversation, including a field
  // deliberately cleared since its earlier chat answer. Leave new fields for review.
  const problemValues = stageId === 1 && current
    ? Object.fromEntries(AIDT_GUIDE_FIELDS[1].map(field => [field.id, guideSuggestion(current, 1, entityId, field.id) ?? ""])) : undefined;
  if (problemValues) {
    const confirmed = { ...record.confirmed };
    for (const id of Object.keys(confirmed)) {
      if (problemValues[id]?.trim()) confirmed[id] = problemValues[id]!;
      else delete confirmed[id];
    }
    record = { ...record, confirmed };
  }
  const interview = stageId === 2 && entityId && current
    ? readAidtInterviews(current.content.draft.fields).find(item => item.id === entityId) : undefined;
  const fieldInterview = interview && current
    && !interviewSyntheticAsrContext(current.content.draft.fields, interview.id, actor.projectId) ? interview : undefined;
  if (fieldInterview) record = resumeInterviewGuide(record, fieldInterview);
  if (command && current && fieldInterview?.kind === "observation" && !isAidtInterviewConfirmed(current.content.draft.fields, fieldInterview.id)) {
    record = { ...record, observationGuide: true };
  }
  const testGroup = stageId === 6 && current ? readAidtTestGroups(current.content.draft.fields).find(item => item.id === entityId) : undefined;
  const basis = aidtTestGuideBasis(testGroup);
  const basisChanged = stageId === 6 && (record.testBasis ?? "field") !== basis;
  if (stageId === 6) record = forTestBasis(record,basis);
  const requestKey = command && JSON.stringify([stageId, entityId ?? null, command.expectedRevision, command.action, command.action === "message" ? null : command.fieldId,
    command.action === "confirm" ? null : command.value,
    ...(command.action === "message" && command.expectedArtifactRevision !== undefined ? [command.expectedArtifactRevision] : [])]);
  const receipt = command && disclose(await tx.guide.receipt(command.operationId));
  if (receipt && receipt.requestKey !== requestKey) throw new AidtStageError("AIDT_STAGE_OPERATION_CONFLICT");
  const sensitive = sensitiveGuideFields(stageId);
  const protectedFields = evidenceBoundGuideFields(stageId);
  const evidenceKey = sensitive.length && entityId ? await liveGuideEvidence(tx, current, entityId) : null;
  const permitted = !!evidenceKey && record.evidenceKey === evidenceKey;
  const activeDialogue = command?.action === "message" && (!testGroup?.confirmedFromMessageId ||
    (dialogue && ("prepare" in dialogue || dialogue.result.answers.length > 0)));
  const configFor = (artifact: SharedStageValue | null, confirmed: Record<string, string>) => {
    const base = guideConfig(stageId, artifact, entityId, confirmed, record.dialogue || activeDialogue, record.observationGuide);
    return { ...base, waiting: (field: (typeof base.fields)[number]) => base.waiting(field) ?? (
      sensitive.includes(field.id) && !evidenceKey ? (stageId === 2 ? "请先关联可访问的原始记录，定位并核对摘录。"
        : "请先关联可访问的现场材料或有效问卷答卷。") : null) };
  };
  let dialogueStage = current;
  let switchingToGap = false;
  const config = (confirmed: Record<string, string>) => {
    const base = configFor(dialogueStage, confirmed);
    return switchingToGap ? { ...base, waiting: (field: (typeof base.fields)[number]) =>
      field.id === "evidenceGap" ? null : base.waiting(field) } : base;
  };
  // An explicit lack of evidence is a possible student answer only for an
  // empty field-research group. Never detach an existing source via dialogue.
  const canDeclareGap = testGroup && basis === "field" && !testGroup.source && !testGroup.material &&
    !testGroup.said && !testGroup.did && !testGroup.interpretation && !record.confirmed.feedback && !record.evidenceKey;
  if (record.transcriptEvidenceKey && record.transcriptEvidenceKey !== evidenceKey) {
    record = { ...record, transcriptEvidenceKey: undefined, exchanges: undefined };
  }
  if (sensitive.length && !permitted) {
    const hidden = record.evidenceKey ? protectedFields : sensitive;
    const confirmed = Object.fromEntries(Object.entries(record.confirmed).filter(([id]) => !hidden.includes(id)));
    record = { ...record, confirmed, evidenceKey: undefined,
      proposal: record.proposal && !hidden.includes(record.proposal.fieldId) ? record.proposal : null };
  }
  const recovered = fieldInterview && saved && !saved.confirmed.interviewQuestions
    ? recoverInterviewOutline(record, fieldInterview) : undefined;
  if (recovered) record = { ...record, proposal: { fieldId: "interviewQuestions", value: recovered, artifactRevision: before } };
  const change = receipt ? undefined : command;
  if (recovered && change?.action === "confirm") throw new AidtStageError("AIDT_STAGE_REVISION_CONFLICT");
  const editingOutline = !!fieldInterview && change?.action === "message" && (isAidtInterviewOutlineEdit(change.value)
    || (record.proposal?.fieldId === "interviewQuestions" && !!explicitInterviewTurn({
      stageId, fields: [...config(record.confirmed).fields], confirmed: record.confirmed, currentField: null,
      proposal: record.proposal, waitingFor: null, message: change.value,
    })?.approveInterviewQuestions));
  if (change && !editingOutline && !basisChanged && !evidenceKey && saved && (saved.transcriptEvidenceKey || saved.evidenceKey || sensitive.some(field => saved.confirmed[field])
    || (saved.proposal && sensitive.includes(saved.proposal.fieldId)))) throw new AidtStageError("AIDT_STAGE_READONLY");
  if (change?.action === "message") {
    if (change.expectedRevision !== record.revision || (change.expectedArtifactRevision !== undefined && change.expectedArtifactRevision !== before)) throw new AidtStageError("AIDT_STAGE_REVISION_CONFLICT");
    const version = JSON.stringify([before, record.revision, sourceKey, evidenceKey]);
    if (dialogue && "prepare" in dialogue) {
      const { view } = await runAidtGuide({ stageId, config, record, artifactRevision: before });
      const available = config(record.confirmed);
      const { suggestedValue } = withSuggestion(view, current);
      const fields = available.fields.filter(f => !available.waiting(f));
      if (canDeclareGap) fields.push(AIDT_GUIDE_FIELDS[6].find(field => field.id === "evidenceGap")!);
      const problemCard = problemValues ? {
        title: entityId ? aidtSavedEntityTitle(current, entityId, "stage") ?? undefined : undefined,
        values: problemValues,
      } : undefined;
      dialogue.prepare({ stageId, ...(problemCard && { problemCard }), ...(record.skippedProblemFields?.length && { skippedProblemFields: record.skippedProblemFields }), ...(fieldInterview?.kind === "observation" && { observation: true }), message: change.value, confirmed: record.confirmed,
        proposal: view.proposal, suggestedValue, waitingFor: view.waitingFor, currentField: view.currentField,
        exchanges: record.exchanges?.slice(-12),
        fields,
      }, version);
      return view;
    }
    if (!dialogue || dialogue.version !== version) throw new AidtStageError("AIDT_STAGE_REVISION_CONFLICT");
  }
  let interpreted = change?.action === "message" && dialogue && "result" in dialogue ? dialogue.result : undefined;
  // A client predating artifact-revision binding first pins the recovered list in a normal proposal.
  if (recovered && change?.action === "message" && change.expectedArtifactRevision === undefined && interpreted?.approveInterviewQuestions) {
    interpreted = { ...interpreted, approveInterviewQuestions: undefined };
  }
  let questionDraft: string | undefined;
  if (fieldInterview && interpreted && !interpreted.approveInterviewQuestions) {
    if (editingOutline && interpreted.answers.some(answer => answer.fieldId !== "interviewQuestions")) throw new AidtStageError("AIDT_STAGE_INVALID");
    const outlines = interpreted.answers.filter(answer => answer.fieldId === "interviewQuestions");
    if (outlines.length > 1) throw new AidtStageError("AIDT_STAGE_INVALID");
    questionDraft = outlines[0]?.value;
    if (questionDraft && questionDraft.length > 1000) throw new AidtStageError("AIDT_STAGE_INVALID");
    const revising = interpreted.intent === "correct";
    const answers = interpreted.answers.filter(({ fieldId }) => fieldId !== "interviewQuestions"
      && (revising || !record.confirmed[fieldId] || (fieldId !== "participant" && fieldId !== "goal")));
    interpreted = { ...interpreted, answers };
  }
  const learned = interpreted?.answers ?? [];
  const gap = learned.find(answer => answer.fieldId === "evidenceGap");
  if (gap && canDeclareGap && current && testGroup) {
    if (gap.value.length > 400) throw new AidtStageError("AIDT_STAGE_INVALID");
    const nextDraft = updateAidtTestGroup(current.content.draft, { ...testGroup, evidenceGap: gap.value,
      understandingChange: "insufficient", confirmedFromMessageId: undefined });
    if (aidtTestGuideBasis(readAidtTestGroups(nextDraft.fields).find(g => g.id === testGroup.id)) !== "gap") {
      throw new AidtStageError("AIDT_STAGE_INVALID");
    }
    dialogueStage = { ...current, content: { ...current.content, draft: { ...current.content.draft, fields: nextDraft.fields } } };
    record = { ...forTestBasis(record, "gap"), exchanges: record.exchanges };
    switchingToGap = true;
  }
  if (change && change.action !== "message" && stageId === 2 && entityId && current && change.fieldId === "quote") {
    const quote = change.action === "propose" ? change.value : record.proposal?.value;
    const excerpt = checkedInterviewExcerpt(current.content.draft.fields, entityId, actor.projectId);
    if (!quote || !excerpt?.text.includes(quote)) throw new AidtStageError("AIDT_STAGE_INVALID");
  }
  const messageQuote = learned.find(answer => answer.fieldId === "quote");
  if (messageQuote && stageId === 2 && entityId && current &&
    !checkedInterviewExcerpt(current.content.draft.fields, entityId, actor.projectId)?.text.includes(messageQuote.value)) {
    throw new AidtStageError("AIDT_STAGE_INVALID");
  }
  const transition = await runAidtGuide({ stageId, config, record, artifactRevision: before, command: change, dialogue: interpreted, existingProblemValues: problemValues });
  function withSuggestion(view: AidtGuideState, stage: SharedStageValue | null, withdrawnReason = false) {
    const field = view.currentField;
    if (!field || view.proposal || (withdrawnReason && field.id === "returnReason")) return view;
    if (!permitted && (sensitive.includes(field.id) || (saved?.evidenceKey && protectedFields.includes(field.id)))) return view;
    const suggestion = guideSuggestion(stage, stageId, entityId, field.id) || (!basisChanged && saved?.confirmed[field.id]);
    return suggestion && suggestion.length <= field.maxLength ? { ...view, suggestedValue: suggestion } : view;
  }
  if (!change || !requestKey) return withSuggestion(transition.view, current);
  const previous = record;
  record = transition.record;
  const written = change.action === "confirm" ? [change.fieldId]
    : Object.keys(record.confirmed).filter(id => learned.some(answer => answer.fieldId === id) && (
      previous.confirmed[id] !== record.confirmed[id] || interpreted?.reviewProblem && problemValues?.[id] !== record.confirmed[id]));
  const clearedReason = stageId === 6 && change.action === "message"
    && learned.some(answer => answer.fieldId === "returnReason" && answer.value === "");
  if (evidenceKey && (change.action === "message" ? written.some(id => protectedFields.includes(id)) : protectedFields.includes(change.fieldId))) {
    record = { ...record, evidenceKey };
  }
  if (evidenceKey && change.action === "message") record = { ...record, transcriptEvidenceKey: evidenceKey };
  let artifact = current;
  const scope = aidtGuideScopeKey(stageId, entityId);
  const previousMaterials = current?.content.guideMaterials?.[scope];
  const materialsChanged = interpreted?.reviewProblem && Object.entries(record.confirmed).some(([id, value]) => previousMaterials?.[id] !== value);
  if (written.length || materialsChanged || clearedReason) {
    let base = current?.content.draft ?? emptyGuideDraft();
    const previousEvidence = current?.content.guideEvidence?.[scope];
    if (stageId === 2 && entityId && evidenceKey && previousEvidence && previousEvidence !== evidenceKey) {
      const fields = { ...base.fields };
      delete fields[aidtSituationDiagramKey(entityId)];
      delete fields["interviewInterpretation:"+entityId];
      base = { ...base, fields, discoveryCards: base.discoveryCards?.map(card => card.id === entityId
        ? { ...card, quote: "", context: "", headline:"", sourceRef:"" } : card) };
    }
    if (stageId === 6 && entityId && evidenceKey && previousEvidence && previousEvidence !== evidenceKey && written.some(id => protectedFields.includes(id))) {
      const group = readAidtTestGroups(base.fields).find(item => item.id === entityId);
      if (group) base = updateAidtTestGroup(base,{...group,said:"",did:"",interpretation:"",reflection:"",decisionReason:"",afterTestBelief:undefined,confirmedFromMessageId:undefined});
      const fields = { ...base.fields };
      clearGuideTestRound(fields, entityId);
      base = { ...base, fields };
    }
    let nextDraft = base;
    for (const id of written) nextDraft = applyGuideField(stageId, nextDraft, entityId, id, record.confirmed[id]!, stages);
    if (clearedReason && entityId) {
      nextDraft = applyGuideField(stageId, nextDraft, entityId, "returnReason", "", stages);
      const fields = { ...nextDraft.fields };
      const prefix = AIDT_TEST_GROUP_ROUND_PREFIX + entityId + ":";
      delete fields[prefix + "returnReason"];
      fields[prefix + "reflectionConfirmed"] = "";
      if (fields.reflectionSourceEntity === entityId) {
        delete fields.returnReason;
        fields.reflectionConfirmed = "";
      }
      nextDraft = { ...nextDraft, fields };
    } else if (clearedReason) {
      const fields = { ...nextDraft.fields };
      delete fields.returnReason;
      fields.reflectionConfirmed = "";
      delete fields.roundCompletion;
      nextDraft = { ...nextDraft, fields };
    }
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
  const next = (confirmed: Record<string, string>) => configFor(artifact, confirmed);
  const artifactRevision = artifact?.revision ?? 0;
  if (fieldInterview && change.action === "message" && record.confirmed.participant && record.confirmed.goal) {
    const changedPlan = written.some(id => id === "goal" || id === "participant");
    if (changedPlan && studentQuestionList(fieldInterview.goal)) questionDraft = fieldInterview.goal;
    else if (changedPlan && !questionDraft) questionDraft = suggestInterviewQuestions(record.confirmed.goal, fieldInterview.kind === "observation");
    if (questionDraft) {
      const last = record.exchanges!.at(-1)!;
      record = { ...record, proposal: { value: questionDraft, fieldId: "interviewQuestions", artifactRevision },
        exchanges: [...record.exchanges!.slice(0, -1), { ...last, assistant: reviewInterviewQuestions(questionDraft, fieldInterview.kind === "observation") }] };
    }
  }
  const { view } = await runAidtGuide({ stageId, config: next, record, artifactRevision });
  // A brief acknowledgement still needs a next question. Use the actual state
  // after native writes (some answers change the allowed next activity).
  const last = record.exchanges?.at(-1);
  const interviewPrompt = fieldInterview && (written.includes("interviewQuestions") || written.includes("participant"))
    && !view.proposal ? view.waitingFor || view.currentField?.prompt : null;
  if (change.action === "message" && last && (interviewPrompt || (view.currentField && !view.proposal && !/[？?]/u.test(last.assistant)))) {
    const prompt = (interviewPrompt || view.currentField!.prompt).slice(0, 1000);
    const assistant = last.assistant.slice(0, 1998 - prompt.length) + "\n\n" + prompt;
    record = { ...record, exchanges: [...record.exchanges!.slice(0, -1), { ...last, assistant }] };
  }
  if (isStageRequestTooLarge(record)) throw new AidtStageError("AIDT_STAGE_TOO_LARGE");
  await tx.guide.append(stageId, entityId ?? "", record, change.operationId, requestKey);
  return withSuggestion({ ...view, ...(record.exchanges && { exchanges: record.exchanges }) }, artifact, clearedReason);
}
