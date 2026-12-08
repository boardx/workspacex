"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import { useOptionalSession } from "@/components/session/session-provider";
import type { AidtGuideStage } from "@repo/contracts/aidt-workshop/guide";
import { readAidtOutputDocuments, type AidtOutputDocument } from "../lib/aidt-output-documents";
import { AidtTestResultReadError } from "../lib/aidt-output-documents-model";
import type { AidtSharedStage } from "../lib/live-aidt-stages";
import { readPreparedAidtInterview } from "../lib/aidt-output-documents-preparation";
import { getAidtInterviewFinding, readAidtInterviewPhoto } from "../lib/aidt-interviews";
import { AidtResearchMaterialPreview } from "./aidt-research-material";
import { AidtOutputSheet } from "./aidt-output-sheet";
import { AidtOutputActions } from "./aidt-output-actions";

/** Each document comes from its own confirmed data on this exact server revision. */
export function AidtCardArtifact({ step, stage, entityId, interviewStage, canEdit = false }: {
  step: AidtGuideStage; stage: AidtSharedStage; entityId: string; interviewStage?: AidtSharedStage; canEdit?: boolean;
}) {
  const session = useOptionalSession()?.session;
  const token = session?.sessionToken;
  const scope = JSON.stringify([stage.projectId, step, entityId, stage.revision, interviewStage?.revision, session?.currentOrgId, session?.userId, token]);
  const [attempt, retry] = React.useReducer(n => n + 1, 0);
  const [result, setResult] = React.useState<{ scope: string; docs?: AidtOutputDocument[]; resultError?: string }>();
  React.useEffect(() => {
    if (!token) return;
    const request = new AbortController();
    void readAidtOutputDocuments({ step, stage, entityId, interviewStage, sessionToken: token,
      userId: session?.userId, currentOrgId: session?.currentOrgId, signal: request.signal }).then(docs => {
        if (!request.signal.aborted) setResult({ scope, docs });
      }).catch((error: unknown) => {
        if (!request.signal.aborted) setResult(error instanceof AidtTestResultReadError
          ? { scope, docs: error.prepared, resultError: error.message } : { scope });
      });
    return () => request.abort();
  }, [scope, step, stage, entityId, interviewStage, session?.currentOrgId, session?.userId, token, attempt]);
  if (!token || result?.scope !== scope) return <p role="status">正在读取已确认的产物…</p>;
  if (!result.docs) return <div role="alert">无法核对此版本的产物。<Button size="xs" variant="outline" onClick={retry}>重试</Button></div>;
  if (!result.docs.length) return <p role="status">当前没有可查看的已确认产物。</p>;
  const draft = stage.content.draft;
  const interview = step === 2 && !result.docs.some(doc => doc.code === "2-2") && readPreparedAidtInterview(stage, entityId);
  const finding = interview && interview.kind !== "observation" && getAidtInterviewFinding(draft, interview);
  const photo = finding && interview && readAidtInterviewPhoto(draft, interview, stage.projectId);
  const values = {quote: interview && interview.consent?.notes && finding ? finding.quote : "", scene: interview && interview.consent?.notes && finding ? finding.context : "", behavior: interview && interview.consent?.notes && finding && finding.headlineKind === "student-summary" ? finding.headline : "", photo:""};
  return <div className="space-y-5" data-testid={step === 1 ? "aidt-stage-output" : step === 2 ? "aidt-interview-output" : step === 7 ? "aidt-report-preview" : undefined}>
    {(values.quote || values.scene || values.behavior || photo) && <AidtOutputSheet draft version={stage.revision} editRevision={0} values={values} document={{id:"2-2",code:"2-2",title:"人物发现卡（草稿）",values,labels:{quote:"受访者原话",scene:"当时情境",behavior:"观察到的行为",photo:"现场照片"},media:photo ? {photo:<AidtResearchMaterialPreview projectId={stage.projectId} reference={photo.reference} compact />} : undefined}} />}
    {result.docs.map(doc => <AidtOutputActions key={scope + doc.id} document={doc} canEdit={canEdit} token={token}
      target={{ projectId: stage.projectId, stageId: stage.stageId, sourceRevision: stage.revision, entityId, templateId: doc.id }} />)}
    {result.resultError && <div role="alert">{result.resultError} <Button size="xs" variant="outline" onClick={retry}>重试读取测试反馈</Button></div>}
  </div>;
}
