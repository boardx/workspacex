import type { AidtSharedStage } from "./types";
import { AIDT_ROUND_COMPLETION_FIELD, aidtRoundConfirmation, aidtRoundDigest, aidtRoundPayload, aidtRoundMissingOutput } from "./aidt-round-completion";
import { listAidtProblems, readAidtProblemEntityDraft, readAidtProblemHandoffDraft } from "./aidt-problem-entities";
import { areAidtInterviewsComplete } from "./aidt-interviews";
import { allAidtDefinitionEntitiesConfirmed } from "./aidt-definition-chat";
import { readAidtDefinition, readAidtDefinitionSelection } from "./aidt-definition";
import { readAidtIdeaHandoff } from "./aidt-idea-handoff";
import { readAidtBrainstorms } from "../aidt-brainstorm";
import { readAidtConfirmedBrainstormRounds } from "./aidt-brainstorm";
import { aidtAllActivePrototypeEntitiesConfirmed } from "./aidt-prototype-handoff";
import { isAidtReflectionConfirmed } from "./aidt-verification-loop";
import { aidtTestGroupsComplete } from "./aidt-test-groups";

export async function aidtProblemEntityHasConfirmation(stage: AidtSharedStage, entityId: string): Promise<boolean> {
  const draft = readAidtProblemEntityDraft(stage.content.draft, entityId);
  if (aidtRoundMissingOutput(1, draft) !== null) return false;
  const digest = await aidtRoundDigest(aidtRoundPayload(stage.projectId, 1, draft, stage.sourceStageRevisions));
  return draft.fields[AIDT_ROUND_COMPLETION_FIELD] === aidtRoundConfirmation(stage.projectId, 1, digest, false);
}

export async function aidtStageHasConfirmation(stage: AidtSharedStage, stages?: Readonly<Record<number, AidtSharedStage>>): Promise<boolean> {
  const saved = stage.content.draft;
  if (stage.stageId === 1 && readAidtProblemHandoffDraft(saved) !== undefined) {
    const active = listAidtProblems(saved).filter(problem => !problem.archived);
    if (!active.length || !readAidtProblemHandoffDraft(saved)) return false;
    const confirmations = await Promise.all(active.map(problem => aidtProblemEntityHasConfirmation(stage, problem.id)));
    return confirmations.every(Boolean);
  }
  if (stage.stageId === 2 && Object.keys(saved.fields).some(key => key.startsWith("interviewRecord:"))) {
    return areAidtInterviewsComplete(saved, stage.projectId);
  }
  if (stage.stageId === 3) {
    const definition = readAidtDefinition(saved.fields);
    if (definition.invalid || definition.personas.length || definition.hmws.length || definition.surprises.length) {
      return allAidtDefinitionEntitiesConfirmed(saved) && Boolean(readAidtDefinitionSelection(saved.fields)) && aidtRoundMissingOutput(3, saved, {
        projectId: stage.projectId, cards: stages?.[2]?.content.draft.discoveryCards, cardsRevision: stages?.[2]?.revision,
      }) === null;
    }
  }
  if (stage.stageId === 4) {
    const guided = readAidtBrainstorms(saved.fields).filter(session => session.guided);
    if (guided.length || ["ideaHmwSource", "ideaSheetIds", "ideaHandoffIds"].some(key => Object.hasOwn(saved.fields, key))) {
      const handoff = readAidtIdeaHandoff(saved, stage.projectId);
      if (!handoff) return false;
      if (guided.length && !stage.sourceStageRevisions.some(source => source.stageId === 3 && source.revision === handoff.hmw.revision)) {
        return false;
      }
      const selectedSession = guided.find(session => session.candidates.some(id => handoff.selectedIds.includes(id)));
      return !selectedSession || readAidtConfirmedBrainstormRounds(saved, stage.projectId, { sessionId: selectedSession.id })
        .some(round => round.selectedIds[0] === handoff.selectedIds[0]);
    }
  }
  if (stage.stageId === 5 && Object.keys(saved.fields).some(key => key.startsWith("prototypeEntity:") || key === "prototypeHandoffEntity")) {
    const pinnedIdeas = stage.sourceStageRevisions.find(source => source.stageId === 4);
    const currentIdeas = stages?.[4];
    if (currentIdeas && (currentIdeas.projectId !== stage.projectId || (pinnedIdeas && pinnedIdeas.revision !== currentIdeas.revision))) return false;
    return aidtAllActivePrototypeEntitiesConfirmed(saved, currentIdeas?.revision ?? pinnedIdeas?.revision);
  }
  if (stage.stageId === 6 && Object.keys(saved.fields).some(key => key.startsWith("testGroup:"))) {
    return aidtTestGroupsComplete(saved) && isAidtReflectionConfirmed(saved);
  }
  const draft = stage.stageId === 1 ? readAidtProblemHandoffDraft(stage.content.draft) : undefined;
  if (draft === null) return false;
  const selected = draft ?? stage.content.draft;
  const record = selected.fields[AIDT_ROUND_COMPLETION_FIELD];
  if (!record) return false;
  const payload = aidtRoundPayload(stage.projectId, stage.stageId, selected, stage.sourceStageRevisions);
  const digest = await aidtRoundDigest(payload);
  return record === aidtRoundConfirmation(stage.projectId, stage.stageId, digest, stage.stageId === 4 || stage.stageId === 5);
}
