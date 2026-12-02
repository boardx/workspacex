"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import { useOptionalSession } from "@/components/session/session-provider";
import type { AidtGuideStage } from "@repo/contracts/aidt-workshop/guide";
import { readAidtOutputDocuments, type AidtOutputDocument } from "../lib/aidt-output-documents";
import { AidtTestResultReadError } from "../lib/aidt-output-documents-model";
import type { AidtSharedStage } from "../lib/live-aidt-stages";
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
  return <div className="space-y-5" data-testid={step === 1 ? "aidt-stage-output" : step === 2 ? "aidt-interview-output" : step === 7 ? "aidt-report-preview" : undefined}>
    {result.docs.map(doc => <AidtOutputActions key={scope + doc.id} document={doc} canEdit={canEdit} token={token}
      target={{ projectId: stage.projectId, stageId: stage.stageId, sourceRevision: stage.revision, entityId, templateId: doc.id }} />)}
    {result.resultError && <div role="alert">{result.resultError} <Button size="xs" variant="outline" onClick={retry}>重试读取测试反馈</Button></div>}
  </div>;
}
