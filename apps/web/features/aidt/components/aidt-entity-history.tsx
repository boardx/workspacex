"use client";

import { AIDT_LEGACY_PROBLEM, isAidtLegacyProblem } from "@repo/contracts/aidt-stages";
import styles from "./aidt-workshop.module.css";
import * as React from "react";
import Link from "next/link";
import { readAidtBrainstorm } from "@repo/contracts/aidt-brainstorm";
import { AidtBrainstormOutput } from "./aidt-brainstorm";
import { AidtProblemWorkspace } from "./aidt-problem-workspace";
import { AidtInterviewOutput } from "./aidt-interview-output";
import { AidtTestGroupOutput } from "./aidt-test-conversation";
import { AidtStageOutput } from "./aidt-stage-output";
import { AidtDefinitionOutput } from "./aidt-definition";
import { AidtIdeaOutput } from "./aidt-idea-output";
import { readAidtGuideMaterials } from "@repo/contracts/aidt-workshop/guide";
import { AidtPrototypeEntityOutput } from "./aidt-prototype-handoff";
import { aidtHref, type AidtStep } from "../lib/project-aidt";
import { readAidtDefinitionEntities } from "../lib/aidt-definition";
import { readAidtIdeaDirectory } from "../lib/aidt-idea-handoff";
import { listAidtProblems, readAidtProblemEntityDraft } from "../lib/aidt-problem-entities";
import { readAidtInterviews } from "../lib/aidt-interviews";
import { readAidtPrototypeEntityDraft } from "../lib/aidt-prototype-handoff";
import { readAidtTestGroups } from "../lib/aidt-test-groups";
import { readAidtStage, readAidtStageRevision, type AidtSharedStage } from "../lib/live-aidt-stages";

export function AidtEntityHistory({ projectId, entityId, step, revision, token, timestamp, sourceId }: {
  projectId: string;
  entityId: string;
  step: AidtStep;
  revision: number;
  token: string;
  timestamp: string | null;
  sourceId: string | null;
}) {
  const [stage, setStage] = React.useState<AidtSharedStage | null>();
  const [failed, setFailed] = React.useState(false);
  const photoScope = JSON.stringify([projectId, entityId, revision, token]);
  const [consent, setConsent] = React.useState<{ scope: string; photos: boolean; audio: boolean; notes: boolean } | null>(null);

  React.useEffect(() => {
    if (step.id !== 2) return;
    let pending: AbortController | null = null;
    const invalidate = () => {
      pending?.abort();
      pending = null;
      setConsent(null);
    };
    const verify = () => {
      if (pending || document.visibilityState !== "visible") return;
      const request = new AbortController();
      pending = request;
      setConsent(null);
      void readAidtStage(projectId, 2, token, request.signal).then(({ stage }) => {
        if (request.signal.aborted) return;
        const interview = stage && readAidtInterviews(stage.content.draft.fields).find(row => row.id === entityId);
        setConsent({ scope: photoScope, photos: Boolean(interview?.consent?.photos), notes: Boolean(interview?.consent?.notes), audio: Boolean(interview?.consent?.audio) });
      }).catch(() => {
        if (!request.signal.aborted) setConsent({ scope: photoScope, photos: false, notes: false, audio: false });
      }).finally(() => { if (pending === request) pending = null; });
    };
    const onVisibility = () => document.visibilityState === "visible" ? verify() : invalidate();
    verify();
    window.addEventListener("focus", verify);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      pending?.abort();
      window.removeEventListener("focus", verify);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [projectId, step.id, entityId, token, photoScope]);

  React.useEffect(() => {
    const abort = new AbortController();
    void readAidtStageRevision(projectId, step.id, revision, token, abort.signal).then(
      value => { if (!abort.signal.aborted) setStage(value); },
      () => { if (!abort.signal.aborted) setFailed(true); },
    );
    return () => abort.abort();
  }, [projectId, step.id, revision, token]);

  const currentConsent = consent?.scope === photoScope ? consent : null;
  const backHref = aidtHref(projectId, step.id);
  const draft = stage?.content.draft;
  const fields = draft?.fields ?? {};
  const legacy = step.id === 1 && entityId === AIDT_LEGACY_PROBLEM && isAidtLegacyProblem(fields);
  const brainstorm = step.id === 4 ? readAidtBrainstorm(fields, entityId) : null;
  const belongs = draft && (
    legacy || (step.id === 1 && listAidtProblems(draft).some(row => row.id === entityId))
    || (step.id === 2 && readAidtInterviews(fields).some(row => row.id === entityId))
    || (step.id === 3 && readAidtDefinitionEntities(fields).some(row => row.id === entityId))
    || (step.id === 4 && (brainstorm || readAidtIdeaDirectory(draft).some(row => row.id === entityId)))
    || (step.id === 5 && readAidtPrototypeEntityDraft(draft, entityId))
    || (step.id === 6 && readAidtTestGroups(fields).some(row => row.id === entityId))
  );
  return <section className="flex min-h-0 flex-1 flex-col overflow-auto" data-testid="aidt-entity-history">
    <header className={styles["stage-header"]}>
      <Link className="text-12 text-primary underline" href={backHref}>返回产物列表</Link>
      <h1 className="text-16 font-semibold">{step.title} · V{revision}</h1>
    </header>
    <div className="mx-auto w-full max-w-4xl space-y-4 p-4">
      {failed || stage !== undefined && !belongs
        ? <p role="alert">无法查看此产物的历史版本。</p>
        : stage === undefined
          ? <p role="status">正在读取历史版本…</p>
          : stage && draft && <>
            <p className="text-12 text-muted-foreground">已保存的历史版本。 <Link className="underline" href={backHref + (legacy ? "&history=1" : "&entity=" + encodeURIComponent(entityId))}>查看此产物的对话</Link></p>
            {timestamp && <p className="text-12">来源定位 {timestamp}</p>}
            {step.id === 1
              ? <AidtProblemWorkspace draft={legacy ? draft : readAidtProblemEntityDraft(draft, entityId)} revision={revision} confirmed={Boolean(readAidtProblemEntityDraft(draft, entityId).fields.roundCompletion)} />
              : step.id === 2
              ? <AidtInterviewOutput projectId={projectId} entityId={entityId} draft={draft} frozenSourceId={sourceId} guided={Object.keys(readAidtGuideMaterials(stage, 2, entityId)).length > 0}
                  photoAllowed={!!currentConsent?.photos} notesAllowed={!!currentConsent?.notes} audioAllowed={!!currentConsent?.audio} />
              : brainstorm
              ? <AidtBrainstormOutput projectId={projectId} session={brainstorm} draft={draft} savedStage={stage} />
              : step.id === 5
              ? <AidtPrototypeEntityOutput projectId={projectId} designId={entityId} stageDraft={draft}
                  update={() => undefined} workflow={{ matchesServer: true, savedPrototype: stage }} presentationOnly readOnly />
              : step.id === 6
              ? <AidtTestGroupOutput projectId={projectId} activeEntityId={entityId} draft={draft} savedDraft={draft} savedStage={stage} savedRevision={revision} readPrototypeEntity={readAidtPrototypeEntityDraft} historical />
              : step.id === 3
              ? <AidtDefinitionOutput projectId={projectId} entityId={entityId} draft={draft} savedStage={stage}
                  update={() => undefined} availableCards={[]} readOnly />
              : readAidtIdeaDirectory(draft).some(idea => idea.id === entityId && idea.archived)
              ? <AidtStageOutput projectId={projectId} step={step} draft={draft} readOnly update={() => undefined} toolHref={() => backHref} ideaEntityId={entityId} />
              : <AidtIdeaOutput projectId={projectId} entityId={entityId} draft={draft} savedDraft={draft} savedRevision={revision} savedStage={stage} />}
          </>}
    </div>
  </section>;
}
