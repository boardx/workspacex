import { aidtContextCanonicalJson } from "@repo/contracts/aidt-run-context";
import { AIDT_TEST_GROUP_ROUND_PREFIX } from "@repo/contracts/aidt-return-reflection";
import { createHash, randomUUID } from "node:crypto";
import { isAidtInterviewOutlineEdit, AIDT_GUIDE_FIELDS, AidtGuideStage, aidtGuideScopeKey, type AidtGuideCommand, type AidtGuideField, type AidtGuideState, type AidtNativeGuideTurn } from "@repo/contracts/aidt-workshop/guide";
import { AidtEntityId, StageContent, isStageRequestTooLarge, type SharedStageValue } from "@repo/contracts/aidt-stages";
import { aidtProblemEntityHasConfirmation } from "@repo/contracts/aidt-workshop/completion";
import { listAidtProblems, readAidtProblemEntityDraft } from "@repo/contracts/aidt-workshop/aidt-problem-entities";
import { pastedAidtInterviewOriginal, aidtInterviewTopicLimit, isAidtInterviewConfirmed, aidtSituationDiagramKey, readAidtInterviewTranscript, writeAidtInterviewTranscript, readAidtInterviews } from "@repo/contracts/aidt-workshop/aidt-interviews";
import { aidtTestGuideBasis, readAidtTestGroups, updateAidtTestGroup } from "@repo/contracts/aidt-workshop/aidt-test-groups";
import { readAidtPrototypeEntityDraft, readAidtPrototypeInputSelection } from "@repo/contracts/aidt-workshop/aidt-prototype-handoff";
import { readAidtDefinitionEvidenceRevision } from "@repo/contracts/aidt-workshop/aidt-definition";
import { readAidtBrainstorm } from "@repo/contracts/aidt-brainstorm";
import { isAidtConfirmedHmwSource } from "@repo/contracts/aidt-stages";
import { AidtStageError } from "../../domain/aidt-stages/errors";
import { explicitInterviewSectionEdit, explicitInterviewTurn, recoverInterviewOutline, resumeInterviewGuide, reviewInterviewQuestions, studentQuestionList, suggestInterviewQuestions } from "./guide-interview";
import { checkedInterviewExcerpt, interviewSyntheticAsrContext } from "./interview-skill-draft";
import { clearGuideTestRound, evidenceBoundGuideFields, liveGuideEvidence, sensitiveGuideFields } from "./guide-evidence";
import { confirmedScopes } from "./guide-enrollment";
import { guideSources, projectWorkshopProgress, rebaseReportGuide } from "./guide-progress";
import { aidtSavedEntityTitle, isAidtPrototypeEntityArchived } from "./entity-thread";
import { forTestBasis, navigateDiscovery, selectedInterviewQuote, type GuideRecord } from "./guide-workflow";
import { runAidtGuide } from "./save-workflow";
import { applyGuideField, emptyGuideDraft, guideConfig, guideSuggestion, hasNativeDirectory } from "./guide-artifacts";
import { deferReportDetail, type GuideDialogueContext, type GuideDialogueResult } from "./guide-dialogue";
import type { StageTransaction, StageActor } from "./ports";
import type { Guarded } from "../security/permission-filter";

import { authorizedRoundIntent, isRoundCommand, roundInstruction } from "./guide-round";

type DialoguePass =
  | { native: AidtNativeGuideTurn; result: GuideDialogueResult }
  | { prepare(context: GuideDialogueContext, version: string): void }
  | { version: string; result: GuideDialogueResult };

export async function useAidtGuide(tx: StageTransaction, disclose: <T>(r: Guarded<T>) => T, actor: StageActor,
  stageId: AidtGuideStage, entity: string | undefined, command?: AidtGuideCommand, dialogue?: DialoguePass,
  readNativeFields?: (fields: AidtGuideField[]) => void): Promise<AidtGuideState> {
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
  let record: GuideRecord = stageId === 7 && saved ? rebaseReportGuide(saved, sourceKey)
    : saved?.sourceKey === sourceKey ? saved : { revision: saved?.revision ?? 0, sourceKey, confirmed: {}, proposal: null };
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
    const supplemental = ["whyWorthStudying", "sourceUncertainty"];
    for (const id of supplemental) if (problemValues[id]?.trim()) confirmed[id] = problemValues[id]!;
    const reopen = record.round && supplemental.some(id => !confirmed[id]) &&
      ["people", "scene", "initial"].every(id => confirmed[id]) &&
      !!guideSuggestion(current!, 1, entityId, "rewrittenTheme");
    record = { ...record, confirmed, ...(reopen && { round: undefined }) };
  }
  const interview = stageId === 2 && entityId && current
    ? readAidtInterviews(current.content.draft.fields).find(item => item.id === entityId) : undefined;
  const fieldInterview = interview && current
    && !interviewSyntheticAsrContext(current.content.draft.fields, interview.id, actor.projectId) ? interview : undefined;
  if (fieldInterview) record = resumeInterviewGuide(record, fieldInterview);
  if ((command || readNativeFields) && current && fieldInterview?.kind === "observation" && !isAidtInterviewConfirmed(current.content.draft.fields, fieldInterview.id)) {
    record = { ...record, observationGuide: true };
  }
  const testGroup = stageId === 6 && current ? readAidtTestGroups(current.content.draft.fields).find(item => item.id === entityId) : undefined;
  const basis = aidtTestGuideBasis(testGroup);
  const basisChanged = stageId === 6 && (record.testBasis ?? "field") !== basis;
  if (stageId === 6) record = forTestBasis(record,basis);
  const native = dialogue && "native" in dialogue ? dialogue.native : undefined;
  const nativeTurn = native && {runId:native.runId, chatMessageId:native.chatMessageId};
  const requestKey = native ? createHash("sha256").update(aidtContextCanonicalJson(["native",stageId,entityId,native])).digest("hex")
    : command && isRoundCommand(command) ? JSON.stringify([stageId,entityId ?? null,command.action,command.expectedRevision,command.expectedArtifactRevision])
    : command && JSON.stringify([stageId, entityId ?? null, command.expectedRevision, command.action, command.action === "message" ? null : command.fieldId,
    command.action === "confirm" ? null : command.value,
    ...(command.action === "message" && command.expectedArtifactRevision !== undefined ? [command.expectedArtifactRevision] : [])]);
  const receipt = command && disclose(await tx.guide.receipt(command.operationId));
  if (receipt && receipt.requestKey !== requestKey) throw new AidtStageError("AIDT_STAGE_OPERATION_CONFLICT");
  const sensitive = sensitiveGuideFields(stageId);
  const protectedFields = evidenceBoundGuideFields(stageId);
  const transcript = current && stageId === 2 && entityId ? readAidtInterviewTranscript(current.content.draft.fields, entityId) : null;
  const nativeAudio = transcript?.nativeAudio;
  let loadedFull: string | null | undefined;
  async function quoteSource() {
    if (!current || !entityId) return;
    if (!nativeAudio) return checkedInterviewExcerpt(current.content.draft.fields, entityId, actor.projectId)?.text;
    if (!evidenceKey) return;
    if (loadedFull === undefined) loadedFull = await tx.evidence?.nativeTranscript?.(entityId,nativeAudio) ?? null;
    return loadedFull ?? undefined;
  }

  const evidenceKey = sensitive.length && entityId ? await liveGuideEvidence(tx, current, entityId) : null;
  const roundBinding = {artifactRevision:before,evidenceKey};
  if (record.round && (record.roundBinding?.artifactRevision !== before || record.roundBinding.evidenceKey !== evidenceKey)) {
    // The explicit native publication immediately after closing advances the physical revision.
    // Source rebases already discarded this round; revoked evidence can never carry it forward.
    const mayBePublished = current && record.round.phase === "closed" && !record.round.missing.length && !record.round.blockers.length
      && record.roundBinding?.evidenceKey === evidenceKey;
    const published = mayBePublished && (stageId === 7 ? !!(current.content.reports?.[entityId ?? "group-report"]
      ?? (entityId === "group-report" ? current.content.summaryReport : undefined))?.confirmedAtRevision
      : (await confirmedScopes(current,stages)).has(entityId ?? ""));
    if (!published) record = {...record, round:undefined, roundBinding:undefined};
  }
  const permitted = !!evidenceKey && record.evidenceKey === evidenceKey;
  const activeDialogue = !!readNativeFields || command?.action === "message" && (!testGroup?.confirmedFromMessageId ||
    (dialogue && ("prepare" in dialogue || dialogue.result.answers.length > 0)));
  const configFor = (artifact: SharedStageValue | null, confirmed: Record<string, string>) => {
    const base = guideConfig(stageId, artifact, entityId, confirmed, record.dialogue || activeDialogue || !!record.round || !!(command && isRoundCommand(command)), record.observationGuide);
    return { ...base, waiting: (field: (typeof base.fields)[number]) => base.waiting(field) ?? (
      sensitive.includes(field.id) && !evidenceKey ? (stageId === 2 ? "请先关联可访问的原始记录。可使用已有录音的转写文字，或核对一份文字摘录。"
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
  function availableDialogueFields() {
    const available = config(record.confirmed);
    const fields = available.fields.filter(field => !available.waiting(field));
    if (canDeclareGap) fields.push(AIDT_GUIDE_FIELDS[6].find(field => field.id === "evidenceGap")!);
    return fields;
  }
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
  if (change && "expectedArtifactRevision" in change && change.expectedArtifactRevision !== undefined && change.expectedArtifactRevision !== before)
    throw new AidtStageError("AIDT_STAGE_REVISION_CONFLICT");
  if (recovered && change?.action === "confirm") throw new AidtStageError("AIDT_STAGE_REVISION_CONFLICT");
  const editingOutline = !!fieldInterview && change?.action === "message" && (isAidtInterviewOutlineEdit(change.value)
    || (record.proposal?.fieldId === "interviewQuestions" && !!explicitInterviewTurn({
      stageId, fields: [...config(record.confirmed).fields], confirmed: record.confirmed, currentField: null,
      proposal: record.proposal, waitingFor: null, message: change.value,
    })?.approveInterviewQuestions));
  // Saving a projected, redacted record would delete another member's evidence.
  if (change && !editingOutline && !basisChanged && !evidenceKey && saved && (saved.transcriptEvidenceKey || saved.evidenceKey || sensitive.some(field => saved.confirmed[field])
    || (saved.proposal && sensitive.includes(saved.proposal.fieldId)))) throw new AidtStageError("AIDT_STAGE_READONLY");
  if (change?.action === "message") {
    if (change.expectedRevision !== record.revision || (change.expectedArtifactRevision !== undefined && change.expectedArtifactRevision !== before)) throw new AidtStageError("AIDT_STAGE_REVISION_CONFLICT");
    if (fieldInterview?.guideConfirmed && requestKey) {
      const moved = navigateDiscovery(record, config(record.confirmed), change.value);
      if (moved) {
        const nextRecord = { ...moved, nativeTurn };
        if (isStageRequestTooLarge(nextRecord)) throw new AidtStageError("AIDT_STAGE_TOO_LARGE");
        await tx.guide.append(stageId, entityId ?? "", nextRecord, change.operationId, requestKey);
        return (await runAidtGuide({ stageId, config, record: nextRecord, artifactRevision: before })).view;
      }
    }
    const version = JSON.stringify([before, record.revision, sourceKey, evidenceKey]);
    if (dialogue && "prepare" in dialogue) {
      const { view } = await runAidtGuide({ stageId, config, record, artifactRevision: before });
      const { suggestedValue } = withSuggestion(view, current);
      const fields = availableDialogueFields();
      const problemCard = problemValues ? {
        title: entityId ? aidtSavedEntityTitle(current, entityId, "stage") ?? undefined : undefined,
        values: problemValues,
      } : undefined;
      dialogue.prepare({ stageId, ...(fieldInterview && { interviewTopic: fieldInterview.topic }), ...(problemCard && { problemCard }), ...(record.skippedProblemFields?.length && { skippedProblemFields: record.skippedProblemFields }), ...(fieldInterview?.kind === "observation" && { observation: true }), message: change.value, confirmed: record.confirmed,
        proposal: view.proposal, suggestedValue, waitingFor: view.waitingFor, currentField: view.currentField,
        exchanges: record.exchanges?.slice(-12),
        fields,
      }, version);
      return view;
    }
    if (!dialogue || ("version" in dialogue && dialogue.version !== version)) throw new AidtStageError("AIDT_STAGE_REVISION_CONFLICT");
  }
  let interpreted = change?.action === "message" && dialogue && "result" in dialogue ? dialogue.result : undefined;
  if (native && interpreted && change?.action === "message") {
    if (stageId === 7) {
      const { view } = await runAidtGuide({ stageId, config, record, artifactRevision: before });
      interpreted = deferReportDetail(stageId, view.currentField, change.value) ?? interpreted;
    }
    if (fieldInterview?.guideConfirmed && pastedAidtInterviewOriginal(change.value) !== undefined) {
      // The material workflow owns this submission. Speaker names and quoted
      // instructions are source text, never edits to the approved interview.
      interpreted = { intent: "clarify", answers: [], reply: "请在本次访谈中核对原文保存状态，再选择需要引用的一句话。" };
    }
    if (fieldInterview) {
      const edited = explicitInterviewSectionEdit({
        message: change.value, proposal: record.proposal, confirmed: record.confirmed,
        observation: fieldInterview.kind === "observation" ? true : undefined,
      });
      if (edited) interpreted = edited;
    }
    const literal = roundInstruction(change.value);
    let action = literal ?? interpreted.roundAction;
    if (action && !authorizedRoundIntent(change.value, action)) {
      // A guessed control cannot override the student. Keep independently
      // grounded answers on their normal validation path when only the control is wrong.
      const groundedAnswers = interpreted.answers.length > 0
        && interpreted.answers.every(answer => native.message.includes(answer.value));
      // Some providers attach resumeRound to a request for an explanation.
      // During collection there is no round to resume. Keep the clarification
      // and discard the redundant control, without confirming any material.
      const clarificationDuringCollection = action === "resumeRound" && !record.round
        && interpreted.intent === "clarify" && interpreted.answers.length === 0;
      if ((!groundedAnswers && !clarificationDuringCollection) || interpreted.suggestions?.length) throw new AidtStageError("AIDT_STAGE_INVALID");
      action = undefined;
    }
    // Some native replies place hypotheses in answers. An explicit inference
    // request may only produce review suggestions; the round reducer filters
    // them against eligible missing fields and never commits them as evidence.
    if (stageId === 2 && action === "inferMissing" && interpreted.answers.length) {
      interpreted = { ...interpreted, suggestions: [...(interpreted.suggestions ?? []), ...interpreted.answers], answers: [] };
    }
    interpreted = {...interpreted, roundAction:action};
    if (!action && fieldInterview && record.proposal?.fieldId === "interviewQuestions") {
      const approved = explicitInterviewTurn({stageId, fields:[...config(record.confirmed).fields], message:change.value,
        observation:fieldInterview.kind === "observation" ? true : undefined, confirmed:record.confirmed, proposal:record.proposal,
        waitingFor:null,currentField:null});
      if (approved?.approveInterviewQuestions) interpreted = approved;
    }
    if (!action && interpreted.answers.some(answer =>
      ["feedback","quote","observationFinding","observation","impact","implementation","team"].includes(answer.fieldId)
      && !change.value.includes(answer.value)
      && !(stageId === 2 && answer.fieldId === "quote" && current && entityId))) throw new AidtStageError("AIDT_STAGE_INVALID");
    if (interpreted.suggestions?.length && action !== "inferMissing") throw new AidtStageError("AIDT_STAGE_INVALID");
  }
  // A student may supply a final fact and request closure in one message.
  // Apply that fact through its normal native/evidence validation before freezing the review.
  const afterAnswer = native && interpreted?.roundAction && interpreted.answers.length ? interpreted.roundAction : undefined;
  if (afterAnswer && interpreted) {
    if (afterAnswer === "inferMissing" || interpreted.answers.some(item => !native!.message.includes(item.value)))
      throw new AidtStageError("AIDT_STAGE_INVALID");
    interpreted = {...interpreted, roundAction:undefined};
  }
  if (change && (isRoundCommand(change) || interpreted?.roundAction)) {
    const result = await runAidtGuide({stageId, config, record, roundBinding, artifactRevision:before,
      command:change, dialogue:interpreted});
    const nextRecord = {...result.record, nativeTurn};
    if (isStageRequestTooLarge(nextRecord)) throw new AidtStageError("AIDT_STAGE_TOO_LARGE");
    await tx.guide.append(stageId, entityId ?? "", nextRecord, change.operationId, requestKey!);
    return result.view;
  }
  // An answer or edit invalidates a previously reviewed snapshot. Ordinary questions leave it intact.
  if (change && (change.action === "propose" || change.action === "confirm" || interpreted?.answers.length))
    record = {...record,round:undefined,roundBinding:undefined};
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
    if (questionDraft && fieldInterview.kind !== "observation" && !record.proposal && !record.confirmed.interviewQuestions
      && change?.action === "message" && !/[一二三四五六七八九十0-9]+(?:个|条|道|题)/u.test(change.value)) {
      const grouped = suggestInterviewQuestions(record.confirmed.goal || fieldInterview.topic || "本次访谈", false, questionDraft);
      if (grouped.length <= 1000) questionDraft = grouped;
    }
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
  if (change && (change.action === "confirm" || change.action === "propose") && stageId === 2 && entityId && current && change.fieldId === "quote") {
    const quote = change.action === "propose" ? change.value : record.proposal?.value;
    const excerpt = await quoteSource();
    if (!quote || !excerpt?.includes(quote)) throw new AidtStageError("AIDT_STAGE_INVALID");
  }
  const messageQuote = learned.find(answer => answer.fieldId === "quote");
  if (messageQuote && stageId === 2 && entityId && current && (
    change?.action !== "message" || !selectedInterviewQuote(change.value, messageQuote.value,
      await quoteSource()))) {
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
  if (!change || !requestKey) {
    readNativeFields?.(availableDialogueFields());
    return withSuggestion(transition.view, current);
  }
  const previous = record;
  record = transition.record;
  const written = change.action === "confirm" ? [change.fieldId]
    : Object.keys(record.confirmed).filter(id => learned.some(answer => answer.fieldId === id) && (
      previous.confirmed[id] !== record.confirmed[id] || interpreted?.reviewProblem && problemValues?.[id] !== record.confirmed[id]));
  const clearedReason = stageId === 6 && change.action === "message"
    && learned.some(answer => answer.fieldId === "returnReason" && answer.value === "");
  if (evidenceKey && (change.action === "message" ? written.some(id => protectedFields.includes(id)) : "fieldId" in change && protectedFields.includes(change.fieldId))) {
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
    if (nativeAudio && transcript && entityId && written.includes("quote") && !transcript.text.includes(record.confirmed.quote!)) {
      base = writeAidtInterviewTranscript(base, entityId, { ...transcript, text: record.confirmed.quote! }, actor.projectId);
    }
    let nextDraft = base;
    for (const id of written) nextDraft = applyGuideField(stageId, nextDraft, entityId, id, record.confirmed[id]!, stages, previous.proposal?.originalQuestions);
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
  if (fieldInterview && change.action === "message" && (fieldInterview.kind !== "observation" || (record.confirmed.participant && record.confirmed.goal))) {
    const changedPlan = written.some(id => id === "goal" || id === "participant");
    if (changedPlan && studentQuestionList(fieldInterview.goal)) questionDraft = fieldInterview.goal;
    else if (changedPlan && fieldInterview.kind === "observation" && !questionDraft) questionDraft = suggestInterviewQuestions(record.confirmed.goal!, true);
    else if (changedPlan && fieldInterview.kind !== "observation" && !/[？?]/u.test(change.value) && !isAidtInterviewOutlineEdit(change.value)) {
      questionDraft = undefined;
      const last = record.exchanges!.at(-1)!;
      record = { ...record, proposal: null, exchanges: [...record.exchanges!.slice(0, -1), { ...last,
        assistant: "围绕这个目标，你们最想问受访者哪些问题？可以先写自己的问题，也可以让我根据访谈目标帮你拟题。" }] };
    }
    if (questionDraft) {
      const last = record.exchanges!.at(-1)!;
      const studentInput = change.value.trim();
      const providedQuestions = studentInput.length <= 1000 && (studentQuestionList(studentInput)
        || (questionDraft.includes(studentInput) && /[？?]$/u.test(studentInput)));
      const originalQuestions = previous.proposal?.originalQuestions ?? (providedQuestions ? studentInput : undefined);
      record = { ...record, proposal: { value: questionDraft, fieldId: "interviewQuestions", artifactRevision, originalQuestions },
        exchanges: [...record.exchanges!.slice(0, -1), { ...last, assistant: reviewInterviewQuestions(questionDraft, fieldInterview.kind === "observation") }] };
    }
  }
  if (afterAnswer && interpreted) {
    const result = await runAidtGuide({stageId, config:next, command:change, artifactRevision,
      roundBinding:{artifactRevision,evidenceKey}, record:{...record, revision:previous.revision},
      dialogue:{...interpreted, roundAction:afterAnswer}});
    record = result.record;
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
  // Native Chat already owns the immutable conversation for this run.
  record = {...record, nativeTurn, ...(native && {exchanges:previous.exchanges})};
  if (isStageRequestTooLarge(record)) throw new AidtStageError("AIDT_STAGE_TOO_LARGE");
  await tx.guide.append(stageId, entityId ?? "", record, change.operationId, requestKey);
  return withSuggestion({ ...view, exchanges:record.exchanges }, artifact, clearedReason);
}
