import { readAidtSituationDiagram, setAidtSituationDiagram } from "@repo/contracts/aidt-workshop/aidt-situation-diagram";
import { currentReportSourceRefs, reportInStage, reportMatchesSources } from "./aidt-report-versions";
import { hasAidtReportChapters } from "@repo/contracts/aidt-workshop/report-chapters";
import { aidtProblemEntityHasConfirmation } from "@repo/contracts/aidt-workshop/completion";
import { aidtRoundConfirmation, aidtRoundDigest, aidtRoundMissingOutput, aidtRoundPayload } from "./aidt-round-completion";
import { readAidtProblemDirections } from "./aidt-problem-directions";
import { listAidtProblems, readAidtProblemEntityDraft, updateAidtProblemEntity } from "./aidt-problem-entities";
import { aidtInterviewFindingDiagram, aidtInterviewFindingMissing, confirmAidtInterviewFinding, getAidtInterviewFinding, isAidtInterviewArchived, isAidtInterviewConfirmed, readAidtInterviewPhoto, readAidtInterviews, writeAidtInterviewFinding } from "./aidt-interviews";
import { aidtDefinitionEntityConfirmed, aidtDefinitionEntityKind, confirmAidtDefinitionChatEntity } from "./aidt-definition-chat";
import { readAidtSurpriseSourceRevision } from "@repo/contracts/aidt-workshop/aidt-surprise-reflection";
import { AIDT_PRIMARY_SURPRISE_ID, chooseAidtDefinitionHmw, readAidtDefinition, readAidtDefinitionEvidenceRevision } from "./aidt-definition";
import { aidtAuthorizedDefinitionCards, aidtDefinitionSyntheticCardIds, loadAidtAuthorizedDefinitionEvidence } from "./aidt-definition-current-evidence";
import { readAidtBrainstorm } from "@repo/contracts/aidt-brainstorm";
import { confirmAidtBrainstormCompletion, readAidtBrainstormSelectionForSession, readAidtConfirmedBrainstormRounds } from "@repo/contracts/aidt-workshop/aidt-brainstorm";
import { canConfirmAidtIdeaText, confirmAidtIdeaFromChat, isAidtIdeaChatConfirmed } from "./aidt-idea-chat";
import { confirmAidtPrototypeEntityHandoff, listAidtConfirmedPrototypeEntities } from "./aidt-prototype-handoff";
import { isAidtTestGroupConfirmed, readAidtTestGroups } from "./aidt-test-groups";
import { readAidtGuideMaterials, type AidtGuideState } from "@repo/contracts/aidt-workshop/guide";
import type { AidtSharedStage } from "./live-aidt-stages";
import type { AidtUiStageDraft } from "./aidt-ui-drafts";

export async function confirmedAidtDefinitionEvidence(stage: AidtSharedStage, id: string, interviews?: AidtSharedStage, token?: string, signal?: AbortSignal) {
  if (!interviews || interviews.stageId !== 2 || interviews.projectId !== stage.projectId) return null;
  const draft = stage.content.draft;
  const primary = id === AIDT_PRIMARY_SURPRISE_ID;
  const pinned = (primary && draft.fields.surpriseStatus === "found" ? readAidtSurpriseSourceRevision(draft) : null)
    ?? readAidtDefinitionEvidenceRevision(draft.fields) ?? interviews.revision;
  const current = interviews.content.draft;
  const evidence = pinned === interviews.revision
    ? { cards: aidtAuthorizedDefinitionCards(current.discoveryCards ?? [], current.fields, current.fields), sourceFields: current.fields,
      revision: pinned, syntheticCardIds: aidtDefinitionSyntheticCardIds((current.discoveryCards ?? []).map(card => card.id), current.fields) }
    : token ? await loadAidtAuthorizedDefinitionEvidence({ projectId: stage.projectId, revision: pinned, sessionToken: token, signal }) : null;
  if (!evidence || !aidtDefinitionEntityConfirmed(draft, id, evidence.cards, pinned)) return null;
  if (primary) return evidence;
  const { personas, hmws, surprises } = readAidtDefinition(draft.fields);
  const selected = [...personas, ...hmws, ...surprises].find(item => item.id === id);
  return selected?.cardIds.every(source => evidence.cards.some(card => card.id === source)) ? evidence : null;
}

export async function hasAidtGuideArtifact(stage: AidtSharedStage, step: number, id: string, interviews?: AidtSharedStage, token?: string, signal?: AbortSignal, stages?: Readonly<Record<number, AidtSharedStage>>) {
  const draft = stage.content.draft;
  switch (step) {
    case 1: return listAidtProblems(draft).some(row => row.id === id && !row.archived) && aidtProblemEntityHasConfirmation(stage, id);
    case 2: {
      const interview = readAidtInterviews(draft.fields).find(record => record.id === id);
      return Boolean(interview && isAidtInterviewConfirmed(draft.fields, id) && !isAidtInterviewArchived(draft.fields, id)
        && !aidtInterviewFindingMissing(draft, interview, stage.projectId).length);
    }
    case 3: return Boolean(await confirmedAidtDefinitionEvidence(stage, id, interviews, token, signal));
    case 4: return isAidtIdeaChatConfirmed(draft, id) || readAidtConfirmedBrainstormRounds(draft, stage.projectId, { sessionId: id }).length > 0;
    case 5: return listAidtConfirmedPrototypeEntities(draft).some(item => item.id === id);
    case 6: return readAidtTestGroups(draft.fields).some(item => item.id === id && !item.archived && isAidtTestGroupConfirmed(item));
    case 7: {
      const report = reportInStage(stage, id);
      if (!stages || !report?.confirmedAtRevision || !hasAidtReportChapters(report.markdown)) return false;
      const refs = currentReportSourceRefs(stage, stages);
      return !!refs && reportMatchesSources(report, stage, id, refs, token, signal);
    }
    default: return false;
  }
}

export async function confirmAidtProblemSelection(stage: AidtSharedStage, id: string) {
  const draft = stage.content.draft;
  const problem = readAidtProblemEntityDraft(draft, id);
  const directions = readAidtProblemDirections(problem.fields.problemDirections);
  const selected = directions.find(direction => direction.id === problem.fields.problemDirectionId);
  const theme = problem.fields.rewrittenTheme?.trim() || selected?.title;
  if (!theme) throw new Error("请先选用一个候选命题，或保存小组自拟命题。");
  const fields: Record<string, string> = { ...problem.fields, rewrittenTheme: theme, problemReflectionConfirmed: "true" };
  if (directions.length && !selected) {
    // Preserve existing candidates and use the group's reviewed wording for this round.
    const own = directions.find(direction => direction.title === theme) ?? { id: crypto.randomUUID(), title: theme, source: "group" as const };
    fields.problemDirections = JSON.stringify(directions.some(direction => direction.id === own.id) ? directions : [...directions, own]);
    fields.problemDirectionId = own.id;
  }
  const materials = readAidtGuideMaterials(stage, 1, id);
  for (const key of ["people", "scene", "initial"]) {
    if (materials[key]?.trim()) fields[key] = materials[key].trim();
  }
  const reviewed = { ...problem, fields };
  const missing = aidtRoundMissingOutput(1, reviewed);
  if (missing) throw new Error(missing);
  const digest = await aidtRoundDigest(aidtRoundPayload(stage.projectId, 1, reviewed, stage.sourceStageRevisions));
  return updateAidtProblemEntity(draft, id, () => ({ ...reviewed, fields: { ...fields, roundCompletion: aidtRoundConfirmation(stage.projectId, 1, digest) } }));
}

/** Build only the active card's formal result against the same revision the student reviewed. */
export async function confirmAidtGuideArtifact(stage: AidtSharedStage, id: string, guide: AidtGuideState, token: string, interviews?: AidtSharedStage, signal?: AbortSignal): Promise<AidtUiStageDraft> {
  const draft = stage.content.draft;
  const answers = guide.confirmed;
  switch (stage.stageId) {
    case 1: return confirmAidtProblemSelection(stage, id);
    case 2: {
      const interview = readAidtInterviews(draft.fields).find(item => item.id === id);
      if (!interview || isAidtInterviewArchived(draft.fields, id)) throw new Error("找不到这张研究卡。");
      const finding = getAidtInterviewFinding(draft, interview);
      const observation = interview.kind === "observation";
      if (observation && (!answers.observationFinding?.trim() || answers.observationFinding.trim() !== finding.headline.trim())) {
        throw new Error("请在输入框重新核对这次观察的一句发现。");
      }
      if (answers.context && answers.context.trim() !== finding.context.trim()) throw new Error("请在输入框重新核对发现发生的具体情况。");
      if (!observation && answers.quote && finding.quote.trim() !== answers.quote.trim()) throw new Error("发现卡的原话已更新，请重新核对。");
      const quotedTitle = !finding.headline.trim() || finding.headlineKind !== "student-summary";
      const reviewed = !observation && answers.quote && quotedTitle
        ? writeAidtInterviewFinding(draft, interview, { headline: answers.quote, headlineKind: "quote" }) : draft;
      const missing = aidtInterviewFindingMissing(reviewed, interview, stage.projectId);
      if (missing.length) throw new Error(missing.join(" "));
      const card = reviewed.discoveryCards?.find(item => item.id === id);
      const hasIllustration = readAidtSituationDiagram(reviewed, id)
        || readAidtInterviewPhoto(reviewed, interview, stage.projectId)
        || (interview.consent?.photos && card?.photoAttachment);
      let illustrated: AidtUiStageDraft = reviewed;
      if (!observation && interview.photoChoice === "diagram" && !hasIllustration && answers.quote && answers.context) {
        illustrated = setAidtSituationDiagram(reviewed, id, aidtInterviewFindingDiagram(answers.context, answers.quote));
      }
      return confirmAidtInterviewFinding(illustrated, id, stage.projectId);
    }
    case 3: {
      const pinned = id === AIDT_PRIMARY_SURPRISE_ID && draft.fields.surpriseStatus === "found" ? readAidtSurpriseSourceRevision(draft) : null;
      const revision = pinned ?? readAidtDefinitionEvidenceRevision(draft.fields) ?? interviews?.revision;
      if (!revision) throw new Error("请先保存并确认本轮引用的访谈发现。");
      const { cards } = await loadAidtAuthorizedDefinitionEvidence({ projectId: stage.projectId, revision, sessionToken: token, signal });
      const next = confirmAidtDefinitionChatEntity(draft, id, cards, revision);
      if (!aidtDefinitionEntityConfirmed(next, id, cards, revision)) {
        if (aidtDefinitionEntityKind(draft, id) === "surprise") throw new Error("请打开「工具与历史对话」，在「编辑草稿和来源」中勾选本次引用的访谈发现卡，保存后回来确认。");
        throw new Error("请打开上方『工具与历史对话』，核对本卡引用的访谈发现、画像或 HMW，再回来确认。");
      }
      return aidtDefinitionEntityKind(next, id) === "hmw" ? chooseAidtDefinitionHmw(next, id, new Set(cards.map(card => card.id))) : next;
    }
    case 4: {
      const session = readAidtBrainstorm(draft.fields, id);
      if (!session) {
        const usage = answers.usage ?? "";
        const description = canConfirmAidtIdeaText(usage) ? usage :
          [usage, answers.verificationGoal].filter((text): text is string => Boolean(text))
            .map(text => /[。！？.!?]$/u.test(text) ? text : text + "。").join("");
        const next = confirmAidtIdeaFromChat(draft, id, description);
        if (next === draft) throw new Error("请用两三句话说明这个点子的使用过程和验证目标。");
        return next;
      }
      const selected = readAidtBrainstormSelectionForSession(draft, id);
      const reviewed = session.guided ? selected?.selectedIds ?? [] : session.candidates.filter(ideaId => isAidtIdeaChatConfirmed(draft, ideaId));
      const next = confirmAidtBrainstormCompletion(draft, id, reviewed, stage.projectId);
      if (next === draft) throw new Error("请打开上方『工具与历史对话』，记录小组投票选择，核对入选点子的图文描述单与分类，再回来确认。");
      return next;
    }
    case 5: {
      const next = confirmAidtPrototypeEntityHandoff(draft, id);
      if (next === draft) throw new Error("请打开上方『工具与历史对话』，核对验证问题，保存并确认文字设计，再生成或上传本轮实际原型图，完成后回来确认。");
      return next;
    }
    default: throw new Error("此步骤暂时无法生成产物。");
  }
}
