import type { SharedStageValue } from "@repo/contracts/aidt-stages";
import { aidtContextCanonicalJson } from "@repo/contracts/aidt-run-context";
import { aidtProblemEntityHasConfirmation, aidtStageHasConfirmation } from "@repo/contracts/aidt-workshop/completion";
import { listAidtProblems, readAidtProblemEntityDraft } from "@repo/contracts/aidt-workshop/aidt-problem-entities";
import { readAidtInterviews, aidtInterviewFindingReady, isAidtInterviewConfirmed, isAidtInterviewArchived } from "@repo/contracts/aidt-workshop/aidt-interviews";
import { readAidtDefinition } from "@repo/contracts/aidt-workshop/aidt-definition";
import { readAidtBrainstorms } from "@repo/contracts/aidt-brainstorm";
import { readAidtConfirmedBrainstormRounds } from "@repo/contracts/aidt-workshop/aidt-brainstorm";
import { listAidtConfirmedPrototypeEntities } from "@repo/contracts/aidt-workshop/aidt-prototype-handoff";
import { isAidtTestGroupConfirmed, readAidtTestGroups } from "@repo/contracts/aidt-workshop/aidt-test-groups";
import { isAidtIdeaChatConfirmed } from "@repo/contracts/aidt-workshop/aidt-idea-chat";
import { readAidtIdeaHandoff } from "@repo/contracts/aidt-workshop/aidt-idea-handoff";
import type { AidtGuideStage } from "@repo/contracts/aidt-workshop/guide";
import type { StageTransaction } from "./ports";
import type { Guarded } from "../security/permission-filter";
import type { GuideHead } from "./guide-progress";

/** Only a final native output enrolls a scope; outlines, test plans, card creation, etc. remain ordinary drafts. */
export async function confirmedScopes(stage: SharedStageValue | null, stages: Readonly<Record<number, SharedStageValue>>) {
  const result = new Map<string, string>();
  if (!stage) return result;
  const draft = stage.content.draft, fields = draft.fields;
  const add = (id: string, payload: unknown) => result.set(id, aidtContextCanonicalJson([stage.sourceStageRevisions, payload]));
  switch (stage.stageId) {
    case 1:
      for (const p of listAidtProblems(draft)) if (!p.archived && await aidtProblemEntityHasConfirmation(stage, p.id)) add(p.id, readAidtProblemEntityDraft(draft, p.id));
      break;
    case 2:
      for (const i of readAidtInterviews(fields)) if (!isAidtInterviewArchived(fields, i.id) && isAidtInterviewConfirmed(fields, i.id) && aidtInterviewFindingReady(draft, i, stage.projectId))
        add(i.id, [i, draft.discoveryCards?.find(c => c.id === i.id) ?? null, fields["interviewTranscript:" + i.id] ?? null]);
      break;
    case 3: {
      const defs = readAidtDefinition(fields);
      for (const d of [...defs.personas, ...defs.hmws, ...defs.surprises]) if (!d.archived && d.confirmed) add(d.id, d);
      if (fields.definitionPrimaryEntity === "true" && fields.surpriseConfirmed === "true") add("primary-surprise",
        [fields.surpriseStatus ?? null, fields.priorBelief ?? null, fields.surprisingFinding ?? null, fields.surpriseInterpretation ?? null]);
      break;
    }
    case 4: {
      const rounds = readAidtConfirmedBrainstormRounds(draft, stage.projectId);
      // A room retains finished rounds from former HMW revisions when a new activity starts.
      for (const r of rounds) result.set(r.sessionId, aidtContextCanonicalJson([r.source, r.draft]));
      const handoff = readAidtIdeaHandoff(draft, stage.projectId);
      const sessions = readAidtBrainstorms(fields);
      for (const idea of draft.ideas) if (!sessions.some(r => r.guided && r.candidates.includes(idea.id)) && !rounds.some(r => r.sheetIds.includes(idea.id))
        && (isAidtIdeaChatConfirmed(draft, idea.id) || handoff?.selectedIds.includes(idea.id))) add(idea.id, idea);
      break;
    }
    case 5:
      for (const p of listAidtConfirmedPrototypeEntities(draft)) add(p.id, p.draft);
      break;
    case 6:
      for (const g of readAidtTestGroups(fields)) if (!g.archived && isAidtTestGroupConfirmed(g)) add(g.id, g);
      break;
  }
  if (!result.size && await aidtStageHasConfirmation(stage, stages)) add("", draft);
  return result;
}

export async function missingGuideScopes(tx: StageTransaction, disclose: <T>(r: Guarded<T>) => T,
  stages: Readonly<Record<number, SharedStageValue>>, heads: readonly GuideHead[], onlyStage?: number) {
  const missing: GuideHead[] = [];
  if (!tx.guide?.legacy) return missing;
  for (const stage of Object.values(stages)) {
    if (onlyStage && onlyStage !== stage.stageId) continue;
    const scope = await confirmedScopes(stage, stages);
    const needed = [...scope].filter(([entityId]) => !heads.some(head => head.stageId === stage.stageId && head.entityId === entityId));
    if (!needed.length) continue;
    const before = disclose(await tx.guide.legacy(stage.stageId));
    const legacy = await confirmedScopes(before, stages);
    for (const [entityId, fingerprint] of needed) if (legacy.get(entityId) !== fingerprint) {
      missing.push({ stageId: stage.stageId as AidtGuideStage, entityId, record: { revision: 0, sourceKey: "", proposal: null, confirmed: {} } });
    }
  }
  return missing;
}
