"use client";

import { readAidtBrainstorm } from "@repo/contracts/aidt-brainstorm";
import { readAidtGuideMaterials, type AidtGuideStage } from "@repo/contracts/aidt-workshop/guide";
import { readAidtProblemEntityDraft } from "../lib/aidt-problem-entities";
import { readAidtPrototypeEntityDraft } from "../lib/aidt-prototype-handoff";
import { reportInStage } from "../lib/aidt-report-versions";
import type { AidtSharedStage } from "../lib/live-aidt-stages";
import { AidtBrainstormOutput } from "./aidt-brainstorm";
import { AidtDefinitionOutput } from "./aidt-definition";
import { AidtIdeaOutput } from "./aidt-idea-output";
import { AidtInterviewOutput } from "./aidt-interview-output";
import { AidtProblemWorkspace } from "./aidt-problem-workspace";
import { AidtPrototypeEntityOutput } from "./aidt-prototype-handoff";
import { AidtReportOutput } from "./aidt-report-output";
import { AidtTestGroupOutput } from "./aidt-test-conversation";

/** The caller has verified the formal artifact against this exact server revision. */
export function AidtCardArtifact({ step, stage, entityId, interviewStage }: {
  step: AidtGuideStage; stage: AidtSharedStage; entityId: string; interviewStage?: AidtSharedStage;
}) {
  const { projectId, revision, content: { draft } } = stage;
  switch (step) {
    case 1: return <AidtProblemWorkspace projectId={projectId} draft={readAidtProblemEntityDraft(draft, entityId)} revision={revision} confirmed />;
    case 2: return <AidtInterviewOutput displayOnly projectId={projectId} entityId={entityId} draft={draft}
      guided={Object.keys(readAidtGuideMaterials(stage, 2, entityId)).length > 0} />;
    case 3: return <AidtDefinitionOutput formalOnly projectId={projectId} entityId={entityId} draft={draft} savedStage={stage} definitionRevision={revision}
      availableCards={interviewStage?.content.draft.discoveryCards ?? []} availableCardsRevision={interviewStage?.revision}
      discoveryCardFields={interviewStage?.content.draft.fields} readOnly update={() => undefined} />;
    case 4: {
      const session = readAidtBrainstorm(draft.fields, entityId);
      return session ? <AidtBrainstormOutput projectId={projectId} session={session} draft={draft} savedStage={stage} readOnly />
        : <AidtIdeaOutput projectId={projectId} entityId={entityId} draft={draft} savedDraft={draft} savedRevision={revision} savedStage={stage} />;
    }
    case 5: return <AidtPrototypeEntityOutput projectId={projectId} designId={entityId} stageDraft={draft} sheetOnly readOnly
      workflow={{ matchesServer: true, savedPrototype: stage }} update={() => undefined} />;
    case 6: return <AidtTestGroupOutput projectId={projectId} activeEntityId={entityId} draft={draft} savedDraft={draft} savedRevision={revision}
      savedStage={stage} readPrototypeEntity={readAidtPrototypeEntityDraft} historical sheetsOnly readOnly />;
    case 7: {
      const report = reportInStage(stage, entityId);
      return report?.confirmedAtRevision ? <AidtReportOutput shared={{ serverMarkdown: report.markdown, confirmedAtRevision: report.confirmedAtRevision }} /> : null;
    }
  }
}
