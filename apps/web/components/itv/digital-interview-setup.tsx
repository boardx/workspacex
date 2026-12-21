"use client";
import { useI18n } from "@/lib/i18n/provider";

import * as React from "react";
import { useInterviewRevalidation, useInterviewSessionValue } from "./interview-session-provider";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api-client";
import { loadDigitalInterview, type DigitalInterviewWorkflowView } from "@/lib/itv-guest-runtime";
import type { MockDigitalInterviewDraft } from "@/lib/mock/digital-interview-drafts";
import { DigitalInterviewWorkflow, PersistentDigitalInterviewWorkflow, type WorkbenchStep } from "./digital-interview-workflow";
import { InterviewWorkspace } from "./studio/workspace";
import { InterviewMarkdownWorkbench } from "./interview-markdown-workbench";

export function DigitalInterviewSetup({ interviewId, initialWorkbenchStep, reportPin, canonicalNewInterview = false, requestedStep }: { interviewId: string; requestedStep?: string; initialWorkbenchStep?: WorkbenchStep; reportPin?: { documentId: string; version: number }; canonicalNewInterview?: boolean }) {
 const { t } = useI18n();
  const { cache, value: cachedIdentity } = useInterviewSessionValue<DigitalInterviewWorkflowView | MockDigitalInterviewDraft>(`identity/${interviewId}`);
  const [draft, setDraft] = React.useState<MockDigitalInterviewDraft | null>(null);
  const [workflow, setWorkflow] = React.useState<DigitalInterviewWorkflowView | null>(null);
  const [error, setError] = React.useState<{ id: string; detail: string } | null>(null);
  const [attempt, setAttempt] = React.useState(0);

  const refreshIdentity = React.useCallback(() => cache ? cache.read<DigitalInterviewWorkflowView | MockDigitalInterviewDraft>(`identity/${interviewId}`, () => loadDigitalInterview(interviewId)) : loadDigitalInterview(interviewId), [cache, interviewId]);
  useInterviewRevalidation(`identity/${interviewId}`, refreshIdentity);
  React.useEffect(() => {
    let active = true;
    void refreshIdentity().then(
      (loaded) => {
        if (!active) return;
        if (loaded.interviewId.startsWith("mock-batch-")) setDraft(loaded as MockDigitalInterviewDraft);
        else setWorkflow(loaded as DigitalInterviewWorkflowView);
      },
      (cause) => active && setError({ id: interviewId, detail: cause instanceof ApiError ? cause.reasonCode ?? cause.message : cause instanceof Error ? cause.message : "DEPENDENCY_UNAVAILABLE" }),
    );
    return () => { active = false; };
  }, [interviewId, refreshIdentity, attempt]);
  const currentWorkflow = (cachedIdentity && !cachedIdentity.interviewId.startsWith("mock-batch-") ? cachedIdentity as DigitalInterviewWorkflowView : null) ?? (workflow?.interviewId === interviewId ? workflow : null);

  if (error?.id === interviewId && !currentWorkflow) return <main className="flex flex-1 flex-col items-center justify-center gap-3 p-10 text-sm"><p role="alert">{t("itv.setup.failure", { detail: error.detail })}</p><Button variant="outline" onClick={() => { setError(null); setAttempt(value => value + 1); }}>{t("itv.retry")}</Button></main>;
  if (currentWorkflow && initialWorkbenchStep) return <InterviewMarkdownWorkbench identity={currentWorkflow} step={initialWorkbenchStep} reportPin={reportPin} />;
  if (currentWorkflow && canonicalNewInterview && currentWorkflow.currentStep === "topic") return <InterviewWorkspace identity={currentWorkflow} requestedStep={requestedStep} />;
  if (currentWorkflow) return <PersistentDigitalInterviewWorkflow initialView={currentWorkflow} />;
  if (!draft || draft.interviewId !== interviewId) return <State text={t("itv.setup.loading")} />;
  return <DigitalInterviewWorkflow initialDraft={draft} />;
}

function State({ text }: { text: string }) {
  return <main className="flex flex-1 items-center justify-center p-10 text-sm text-muted-foreground">{text}</main>;
}
