"use client";
import { displaySurveyReportIssue } from "@/lib/survey/display-report-issue";
import { surveyRuntimeMessages } from "@/lib/survey/runtime-error-copy";
import type { MessageKey } from "@/lib/i18n/messages";
import { displaySurveyRuntimeError, SurveyDesignDiagnosticsError } from "@/lib/survey/display-runtime-error";
import { DesignChecks, DesignMetrics } from "./design-checks";
import { useCollectionClock } from "@/lib/survey/use-collection-clock";
import { useI18n } from "@/lib/i18n/provider";
import { WorkflowActionBar, WorkflowActionButton } from "@/components/research-studio/research-workflow-actions";

import * as React from "react";
import { SurveyTemplateDialog } from "./survey-template-picker";
import { InsightStudio } from "../insight/studio";
import { MoreHorizontal, ArrowLeft, Sparkles, LayoutGrid } from "lucide-react";
import { parseSurveyDesignMarkdown, serializeSurveyDesignMarkdown, serializeSurveyReportTemplateMarkdown } from "@repo/contracts/survey-source";
import { useSurveyUnsavedNavigation } from "@/lib/survey/use-unsaved-navigation";
import { useRouter } from "next/navigation";
import { projectResearchHref, withProjectId } from "@/components/project/project-breadcrumb";
import { linkProjectResource } from "@/lib/live-project-resources";
import { survey } from "@repo/contracts";
import { isValidSurveyResponse, surveyReportShareBlockedReason } from "@repo/contracts/survey-report";
import { surveyCollectionAccessError } from "@repo/contracts/survey-collection-window";
import { CollectionScheduleFields, collectionScheduleError, collectionScheduleInput } from "./collection-schedule";
import {
  activeSurveyBatchId, currentSurveyReport, surveyBatchResponses,
  SurveyRuntimeSchema,
  SurveyDraftInputSchema,
  type SurveyRuntime,
  type SurveyDraftInput,
} from "@repo/contracts/survey-runtime";
import type { SurveyPublishBlocker } from "@repo/contracts/survey";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { guestAwareSurveyRequest as surveyRequest } from "@/lib/survey-guest-runtime";
import {
  SurveyPublishBlockedError,
  SurveySystemError,
  SurveyConflictError,
} from "@/lib/survey/runtime-client";
import { FlexibleReportEditor } from "../report/template-editor";
import { SurveyReportDocument } from "../report/report-document";
import {
  exportSurveyReportWord,
  printSurveyReport,
} from "../report/report-export";
import { SurveyQuestionEditor } from "./question-editor";
import { MarkdownSurveyEditor } from "./markdown-survey-editor";
import { SurveyAiProposal } from './ai-proposal';
import { downloadReportMarkdown, surveyReportMarkdown } from "../report/report-markdown";
import { CollectionOverview, RecentCollectionActivity } from "./collection-overview";
import { CollectionInvitation } from "./collection-invitation";
import { mayIdentifyParticipant } from "@/lib/survey/identifying-fields";
import { SurveyShareCode } from "./share-code";
import { useSurveyAutosave } from "./use-survey-autosave";
import { SurveyDraftCopy } from "./survey-draft-copy";
import { SurveyCollectionSettingsEditor } from './collection-settings';
import { SurveyTemplateActions } from "../library/template-actions";
import { LiveResponseList } from "./response-list";
import { assessPublishReadiness } from "@/lib/survey/publish-readiness";
import { clearPendingAiImport } from "@/lib/survey/pending-ai-import";
import { surveyPath, type SurveyDestination } from "@/lib/survey/paths";
import { evaluateSurveyForPublish } from "@repo/contracts/survey-publish-readiness";
import { WorkflowTimeline } from "./workflow-timeline";
const STEPS = [
  ["design", "survey.workspace.designStep"],
  ["publish", "survey.workspace.publishStep"],
  ["responses", "survey.workspace.responsesStep"],
  ["report", "survey.workspace.reportStep"],
] as const;
const IMPORT_STEPS = [["import", "survey.workspace.importStep"], ...STEPS] as const;
function collectionStatusKey(publication: SurveyRuntime["publication"], now: number): MessageKey {
  const state = publication ? surveyCollectionAccessError(publication, now) : null;
  return state === "closed" ? "survey.workspace.closed" : state === "expired" ? "survey.workspace.expired" : state === "not_started" ? "survey.workspace.pending" : "survey.workspace.collecting";
}
function emptyDraft(title: string, reportTitle: string): SurveyDraftInput {
  return {
    title,
    questions: [],
    template: { id: crypto.randomUUID(), title: reportTitle, sections: [] },
  };
}
export function LiveSurveyWorkspace({
  surveyId,
  initialStep = "design",
  creationMode,
  projectId = null,
}: {
  surveyId: string;
  initialStep?: string;
  creationMode?: "ai";
  /**
   * 项目中枢 B2-S2：带 `?projectId=` 进来的新建问卷，首次 `POST /surveys` 成功后立即
   * `linkProjectResource` 挂到该项目；挂失败不回滚问卷（问卷已经存在），只提示。
   */
  projectId?: string | null;
}) {
  const { t, locale } = useI18n();
  const creationText = React.useRef(t);
  creationText.current = t;
  const router = useRouter();
  const [runtime, setRuntime] = React.useState<SurveyRuntime | null>(null);
  const [draft, updateDraft] = React.useState<SurveyDraftInput | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [autosaving, setAutosaving] = React.useState(false);
  const blockingBusy = busy && !autosaving;
  const isComposingRef = React.useRef(false);
  const latestDraftRef = React.useRef<SurveyDraftInput | null>(null);
  latestDraftRef.current = draft;
  const [operation, setOperation] = React.useState<"idle" | "saving" | "processing">("idle");
  const [templateOpen, setTemplateOpen] = React.useState(false);
  const [generatingReport, setGeneratingReport] = React.useState(false);
  const [secondaryActionsOpen, setSecondaryActionsOpen] = React.useState(false);
  const secondaryActions = React.useRef<HTMLDivElement>(null);
  const secondaryTrigger = React.useRef<HTMLButtonElement>(null);
  React.useEffect(() => {
    if (!secondaryActionsOpen) return;
    const dismissOutside = (event: PointerEvent) => {
      if (event.target instanceof Element && !secondaryActions.current?.contains(event.target) && !document.querySelector('[role="dialog"]')) {
        setSecondaryActionsOpen(false);
      }
    };
    document.addEventListener("pointerdown", dismissOutside);
    return () => document.removeEventListener("pointerdown", dismissOutside);
  }, [secondaryActionsOpen]);
  const [error, setError] = React.useState<string | Error>("");
  const [retryable, setRetryable] = React.useState(false);
  const [blockers, setBlockers] = React.useState<SurveyPublishBlocker[]>([]);
  const [templateAutosaveDraft, setTemplateAutosaveDraft] = React.useState<string | null>(null);
  const setDraft = React.useCallback((next: SurveyDraftInput | null) => {
    latestDraftRef.current = next;
    setBlockers([]);
    setTemplateAutosaveDraft(null);
    updateDraft(next);
  }, []);
  const responseLinkInput = React.useRef<HTMLInputElement>(null);
  const [notice, setNotice] = React.useState<MessageKey | "">("");
  const [step, setStep] = React.useState(initialStep);
  const [repairQuestionId, setRepairQuestionId] = React.useState<string | null>(null);
  const [expires, setExpires] = React.useState("");
  const [starts, setStarts] = React.useState("");
  const scheduleError = collectionScheduleError(starts, expires);
  const [selectedBatchId, setSelectedBatchId] = React.useState<string | null>(null);
  const [markdown, setMarkdownState] = React.useState("");
  const latestMarkdownRef = React.useRef("");
  latestMarkdownRef.current = markdown;
  const setMarkdown = React.useCallback((next: React.SetStateAction<string>) => {
    setMarkdownState((prev) => {
      const resolved = typeof next === "function" ? next(prev) : next;
      latestMarkdownRef.current = resolved;
      return resolved;
    });
  }, []);
  const [savedMarkdown, setSavedMarkdown] = React.useState("");
  const [publicationMarkdown, setPublicationMarkdownState] = React.useState('# 发布与回收\n');
  const latestPubMarkdownRef = React.useRef('# 发布与回收\n');
  latestPubMarkdownRef.current = publicationMarkdown;
  const setPublicationMarkdown = React.useCallback((next: React.SetStateAction<string>) => {
    setPublicationMarkdownState((prev) => {
      const resolved = typeof next === "function" ? next(prev) : next;
      latestPubMarkdownRef.current = resolved;
      return resolved;
    });
  }, []);
  const [markdownNeedsApply, setMarkdownNeedsApply] = React.useState(false);
  const [conflicted, setConflicted] = React.useState(false);
  const [remoteVersion, setRemoteVersion] = React.useState<SurveyRuntime | null>(null);
  const reportRef = React.useRef<HTMLDivElement>(null);
  const lock = React.useRef(false);
  const accept = React.useCallback((value: SurveyRuntime) => {
    setRuntime(value);
    setSelectedBatchId(activeSurveyBatchId(value));
    setConflicted(false);
    setRemoteVersion(null);
    const text = value.source?.documents.design.markdown ?? serializeSurveyDesignMarkdown(value);
    setMarkdown(text);
    setSavedMarkdown(text);
    setPublicationMarkdown(value.publication?.sourceSnapshot?.documents.publication.markdown ?? value.source?.documents.publication.markdown ?? '# 发布与回收\n');
    setMarkdownNeedsApply(false);
    setDraft({
      title: value.title,
      tags: value.tags,
      appearance: value.appearance,
      questions: value.questions,
      template: value.template,
    });
  }, [setDraft, setMarkdown, setPublicationMarkdown]);
  React.useEffect(() => {
    setStep(initialStep);
  }, [initialStep]);
  React.useEffect(() => {
    let active = true;
    setError("");
    setRuntime(null);
    setDraft(null);
    if (surveyId === "new") {
      const title = creationText.current("survey.design.untitledSurvey");
      setDraft(emptyDraft(title, creationText.current("survey.workspace.newReportDefault")));
      setMarkdown(`# ${title}\n\n## q1 [open]\n${creationText.current("survey.workspace.newFeedbackDefault")}\n`);
      return;
    }
    void surveyRequest(`/surveys/${encodeURIComponent(surveyId)}`, {}, SurveyRuntimeSchema)
      .then((data) => {
        if (active) accept(data);
      })
      .catch((e) => {
        if (active) setError(e instanceof Error ? e : surveyRuntimeMessages.operation);
      });
    return () => {
      active = false;
    };
  }, [surveyId, accept, setDraft, setMarkdown]);
  const dirty =
    publicationMarkdown !== (runtime?.publication?.sourceSnapshot?.documents.publication.markdown ?? runtime?.source?.documents.publication.markdown ?? '# 发布与回收\n') ||
    markdown !== savedMarkdown ||
    !!draft &&
    (!runtime ||
      JSON.stringify(draft) !==
        JSON.stringify({
          title: runtime.title,
          tags: runtime.tags,
          appearance: runtime.appearance,
          questions: runtime.questions,
          template: runtime.template,
        }));
  const staleSaveNotice = dirty && (notice === "survey.workspace.saved" || notice === "survey.workspace.templateSaved");
  useSurveyUnsavedNavigation(dirty);
  const previousCollectionStep = React.useRef(step);
  // Refresh collection data on return and while viewing results. Never replace local edits.
  React.useEffect(() => {
    if (surveyId === "new" || !runtime || dirty || busy) return;
    let active = true;
    let pending = false;
    const reload = async () => {
      if (pending || document.visibilityState === "hidden") return;
      pending = true;
      try {
        const next = await surveyRequest(`/surveys/${encodeURIComponent(surveyId)}`, {}, SurveyRuntimeSchema);
        if (!active || !next || next.version < runtime.version) return;
        if (next.version !== runtime.version) {
          // Never pair a newer write version with an older, now "dirty" design.
          accept(next);
          setNotice("");
          if (selectedBatchId && selectedBatchId !== activeSurveyBatchId(runtime) &&
            next.collectionBatches?.some(batch => batch.id === selectedBatchId)) {
            setSelectedBatchId(selectedBatchId);
          }
        } else if (next.answerRevision >= runtime.answerRevision) {
          setRuntime(next);
        }
      } catch { /* Keep the last successful snapshot; manual refresh exposes errors. */ }
      finally { pending = false; }
    };
    window.addEventListener("focus", reload);
    document.addEventListener("visibilitychange", reload);
    if (previousCollectionStep.current !== step && (step === "responses" || step === "report")) void reload();
    previousCollectionStep.current = step;
    const timer = window.setInterval(reload, 15_000);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", reload);
      document.removeEventListener("visibilitychange", reload);
    };
  }, [surveyId, runtime, dirty, busy, step, accept, selectedBatchId]);

  const execute = async (
    action: () => Promise<void>,
    nextOperation: "saving" | "processing" = "processing",
    options: { background?: boolean } = {},
  ) => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setAutosaving(Boolean(options.background));
    setOperation(nextOperation);
    setError("");
    setRetryable(false);
    setNotice("");
    try {
      await action();
    } catch (e) {
      if (e instanceof SurveyPublishBlockedError) { setBlockers(e.blockers); selectStep("design"); }
      else {
        setConflicted(e instanceof SurveyConflictError);
        setError(e instanceof Error ? e : surveyRuntimeMessages.operation);
        setRetryable(e instanceof SurveySystemError);
      }
    } finally {
      lock.current = false;
      setBusy(false);
      setAutosaving(false);
      setOperation("idle");
    }
  };
  const applyPersistedSave = (
    persisted: SurveyRuntime,
    snapshot: {
      background: boolean;
      submittedMarkdown: string;
      submittedPubMarkdown: string;
      submittedTemplateJson: string;
      submittedAppearance?: SurveyDraftInput["appearance"];
    },
  ) => {
    const persistedText = persisted.source?.documents.design.markdown ?? serializeSurveyDesignMarkdown(persisted);
    const persistedPubText = persisted.publication?.sourceSnapshot?.documents.publication.markdown ?? persisted.source?.documents.publication.markdown ?? '# 发布与回收\n';
    const hasNewerLocalEdit =
      snapshot.background &&
      (latestDraftRef.current?.appearance !== snapshot.submittedAppearance ||
        latestMarkdownRef.current !== snapshot.submittedMarkdown ||
        latestPubMarkdownRef.current !== snapshot.submittedPubMarkdown ||
        JSON.stringify(latestDraftRef.current?.template ?? null) !== snapshot.submittedTemplateJson ||
        isComposingRef.current);
    if (hasNewerLocalEdit) {
      setRuntime(persisted);
      setSelectedBatchId(activeSurveyBatchId(persisted));
      setConflicted(false);
      setRemoteVersion(null);
      setSavedMarkdown(persistedText);
      return;
    }
    if (
      snapshot.background &&
      latestDraftRef.current &&
      persistedText === latestMarkdownRef.current &&
      JSON.stringify({
        title: persisted.title,
        tags: persisted.tags,
        appearance: persisted.appearance,
        questions: persisted.questions,
        template: persisted.template,
      }) === JSON.stringify({
        title: latestDraftRef.current.title,
        tags: latestDraftRef.current.tags,
        appearance: latestDraftRef.current.appearance,
        questions: latestDraftRef.current.questions,
        template: latestDraftRef.current.template,
      })
    ) {
      setRuntime(persisted);
      setSelectedBatchId(activeSurveyBatchId(persisted));
      setConflicted(false);
      setRemoteVersion(null);
      setSavedMarkdown(persistedText);
      setPublicationMarkdown(persistedPubText);
      setMarkdownNeedsApply(false);
      return;
    }
    accept(persisted);
  };
  const save = async (options: { background?: boolean } = {}) => {
    if (!draft) throw new Error(surveyRuntimeMessages.notLoaded);
    const submittedMarkdown = latestMarkdownRef.current;
    const submittedPubMarkdown = latestPubMarkdownRef.current;
    const submittedTemplateJson = JSON.stringify(draft.template);
    const sourceParsed = parseSurveyDesignMarkdown(submittedMarkdown);
    if (!sourceParsed.ok) throw new SurveyDesignDiagnosticsError(sourceParsed.diagnostics);
    if (markdownNeedsApply) throw new Error(surveyRuntimeMessages.applyMarkdown);
    const parsed = SurveyDraftInputSchema.safeParse({ ...draft, title: sourceParsed.draft.title, tags: sourceParsed.draft.tags, questions: sourceParsed.draft.questions });
    if (!parsed.success)
      throw new Error(surveyRuntimeMessages.invalidDraft);
    const next = runtime ?? await surveyRequest("/surveys", {
        method: "POST",
        body: {
          ...parsed.data,
        },
      }, SurveyRuntimeSchema);
    // Retain the created identity even if the following source mutation fails.
    // A retry must update that draft rather than POST a duplicate survey.
    if (!runtime) {
      setRuntime(next);
      router.replace(withProjectId(surveyPath(next.id, step as SurveyDestination), projectId));
    }
    if (next.publication) {
      const persisted = await surveyRequest(`/surveys/${next.id}`, { method: "PUT", body: { ...parsed.data, expectedVersion: next.version } }, SurveyRuntimeSchema);
      applyPersistedSave(persisted, { background: Boolean(options.background), submittedMarkdown, submittedPubMarkdown, submittedTemplateJson, submittedAppearance: draft.appearance });
      setNotice("survey.workspace.templateSaved");
      return persisted;
    }
    const persisted = await surveyRequest(`/surveys/${next.id}/source`, { method: "PUT", body: {
      expectedVersion: next.version,
      appearance: parsed.data.appearance,
      documents: { design: submittedMarkdown, publication: submittedPubMarkdown, reportTemplate: serializeSurveyReportTemplateMarkdown(parsed.data.template) },
    } }, SurveyRuntimeSchema);
    applyPersistedSave(persisted, { background: Boolean(options.background), submittedMarkdown, submittedPubMarkdown, submittedTemplateJson, submittedAppearance: draft.appearance });
    setNotice("survey.workspace.saved");
    if (surveyId === "new") {
      if (projectId) {
        try {
          await linkProjectResource({ projectId, kind: "survey", resourceId: next.id });
          setNotice("survey.workspace.createdLinked");
        } catch {
          setNotice("survey.workspace.createdNotLinked");
        }
      }
      router.replace(withProjectId(surveyPath(next.id, step as SurveyDestination), projectId));
    }
    return persisted;
  };
  const command = async (name: string, extra: Record<string, unknown> = {}) => {
    const current = dirty ? await save() : runtime;
    if (!current) throw new Error(surveyRuntimeMessages.saveFirst);
    const action = name === "begin-collection" ? current.status === "ready" ? "start-collection" : "publish" : name;
    const next = await surveyRequest(`/surveys/${current.id}/${action}`, {
        method: "POST",
        body: { expectedVersion: current.version, ...extra },
      }, SurveyRuntimeSchema);
    accept(next);
    setBlockers([]);
    setNotice("survey.workspace.operationDone");
  };
  const refresh = () =>
    execute(async () => {
      if (!runtime) return;
      if (dirty && !window.confirm(t("survey.workspace.refreshConfirm"))) return;
      accept(await surveyRequest(`/surveys/${runtime.id}`, {}, SurveyRuntimeSchema));
    });
  const collectionBatches = runtime?.collectionBatches ?? [];
  const activeBatchId = runtime ? activeSurveyBatchId(runtime) : null;
  const selectedBatch = collectionBatches.find((batch) => batch.id === selectedBatchId) ??
    collectionBatches.find((batch) => batch.id === activeBatchId) ?? null;
  const preceding = collectionBatches[collectionBatches.findIndex(batch => batch.id === selectedBatch?.id) - 1];
  const previousBatch = React.useMemo(() => runtime && preceding ? {
    questions: preceding.questions,
    responses: surveyBatchResponses(runtime, preceding.id),
  } : undefined, [runtime, preceding]);
  const selectedPublication = selectedBatch ?? runtime?.publication ?? null;
  const collectionNow = useCollectionClock(runtime?.publication ? [...collectionBatches, runtime.publication] : collectionBatches);
  React.useEffect(() => {
    if (runtime?.publication?.token) { setStarts(""); setExpires(""); }
  }, [runtime?.publication?.token]);
  const selectedIsActive = !selectedBatch || selectedBatch.id === activeBatchId;
  const activeResponses = React.useMemo(() => runtime ? surveyBatchResponses(runtime) : [], [runtime]);
  const selectedResponses = React.useMemo(() => runtime && selectedBatch && !selectedIsActive
    ? surveyBatchResponses(runtime, selectedBatch.id) : activeResponses, [runtime, selectedBatch, selectedIsActive, activeResponses]);
  const report = runtime && currentSurveyReport(runtime);
  const batchPicker = collectionBatches.length > 1 && (
    <label className="flex flex-wrap items-center gap-2 text-13 font-medium">
      {t("survey.workspace.batch")}
      <select aria-label={t("survey.workspace.batch")} className="h-9 min-w-0 max-w-full rounded-md border border-border bg-card px-3 text-13 font-normal"
        value={selectedBatch?.id ?? activeBatchId ?? ""} onChange={event => setSelectedBatchId(event.target.value)}>
        {collectionBatches.map((batch, index) => (
          <option key={batch.id} value={batch.id}>
            {index + 1}. {t(collectionStatusKey(batch, collectionNow))} · {new Date(batch.createdAt).toLocaleString(locale)}
          </option>
        ))}
      </select>
    </label>
  );
  const link = selectedPublication && typeof window !== "undefined"
    ? `${window.location.origin}/surveys/${encodeURIComponent(selectedPublication.token)}`
    : "";
  const compiled = React.useMemo(() => {
    if (!draft) return null;
    const valid = survey.SurveyReportTemplateSchema.safeParse(draft.template);
    return valid.success
      ? survey.compileSurveyReport(
          valid.data,
          draft.questions,
          activeResponses,
        )
      : null;
  }, [draft, activeResponses]);
  const designBlockers = React.useMemo(() => blockers.length ? blockers : draft ? evaluateSurveyForPublish(draft) : [], [draft, blockers]);
  const readiness = React.useMemo(
    () => assessPublishReadiness({ questions: draft?.questions ?? [], blockers: designBlockers }),
    [draft?.questions, designBlockers],
  );
  const reportIsStale = !!report && !!runtime && (dirty || runtime.reportBasisVersion !== runtime.version - 1 || runtime.reportBasisAnswerRevision !== runtime.answerRevision);
  const reportAnswersChanged = !!report && runtime?.reportBasisAnswerRevision !== runtime?.answerRevision;
  const reportShareBlockedReason = report
    ? surveyReportShareBlockedReason(report)
    : undefined;
  const hasImportStep = creationMode === "ai" || initialStep === "import" || step === "import";
  const workflowSteps = (hasImportStep ? IMPORT_STEPS : STEPS).map(([id, key]) => [id, t(key)] as const);
  React.useEffect(() => {
    // The editor consumes a navigation request in its layout effect. Release
    // it for repeat clicks while keeping template mapping targets persistent.
    if (step === "design" && repairQuestionId && draft?.questions.some(q => q.id === repairQuestionId)) {
      setRepairQuestionId(null);
    }
  }, [step, repairQuestionId, draft?.questions]);
  React.useEffect(() => {
    if (surveyId === "new") return;
    const restoreStep = () => {
      const prefix = `/studio/survey/${encodeURIComponent(surveyId)}/`;
      if (!window.location.pathname.startsWith(prefix)) return;
      const destination = window.location.pathname.slice(prefix.length);
      if (!(["import", "design", "publish", "responses", "template", "report"] as string[]).includes(destination)) return;
      setStep(destination);
      setRepairQuestionId(null);
    };
    window.addEventListener("popstate", restoreStep);
    return () => window.removeEventListener("popstate", restoreStep);
  }, [surveyId]);
  const collectionAccessError = selectedPublication ? surveyCollectionAccessError(selectedPublication, collectionNow) : null;
  const collectionExpired = collectionAccessError === "expired";
  const collectionPending = collectionAccessError === "not_started";
  const shareable = selectedIsActive && !!selectedPublication?.token && selectedPublication.status === "collecting" && !collectionExpired;
  const sensitiveFields = runtime?.anonymity === "anonymous" ? draft?.questions.filter(mayIdentifyParticipant) ?? [] : [];
  const collectionLabel = t(collectionStatusKey(selectedPublication, collectionNow));
  const selectStep = (next: string, targetQuestionId?: string) => {
    if (step !== next) setNotice("");
    setStep(next);
    setRepairQuestionId(targetQuestionId ?? null);
    if (surveyId !== "new" && next !== step) window.history.pushState(null, "", withProjectId(surveyPath(surveyId, next as SurveyDestination, hasImportStep ? "ai" : undefined), projectId));
  };
  const projectedInSync = !!draft && !markdownNeedsApply;
  const autosaveEligible = !!draft && ((!runtime?.publication && step === "design") || (step === "template" && templateAutosaveDraft === JSON.stringify(draft))) && dirty &&
    !busy && !error && !conflicted && projectedInSync && parseSurveyDesignMarkdown(markdown).ok;
  useSurveyAutosave(autosaveEligible ? JSON.stringify([runtime?.version, markdown, draft?.template, draft?.appearance]) : null,
    () => execute(async () => { await save({ background: true }); }, "saving", { background: true }));
  const openPublish = () => {
    if (conflicted || busy) return;
    if (!dirty) { selectStep("publish"); return; }
    void execute(async () => {
      const persisted = await save();
      selectStep("publish");
      if (surveyId === "new") router.replace(withProjectId(surveyPath(persisted.id, "publish"), projectId));
    }, "saving");
  };
  return (
    <main
      onCompositionStartCapture={() => { isComposingRef.current = true; }}
      onCompositionEndCapture={() => { isComposingRef.current = false; }}
      className={`min-w-0 bg-background ${step === "design" ? "lg:flex lg:h-full lg:min-h-0 lg:flex-col lg:overflow-hidden" : ""}`}
    >
      <header className="relative flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1 border-b border-border bg-card px-3 pt-2 sm:gap-x-3 sm:px-5 xl:grid xl:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] xl:py-2">
        <div className="contents xl:flex xl:min-w-0 xl:items-center xl:gap-2">
          <Button
            variant="ghost"
            className="px-2"
            aria-label={projectId ? t("survey.workspace.backProject") : t("survey.workspace.backList")}
            title={projectId ? t("survey.workspace.backProject") : t("survey.workspace.backList")}
            onClick={() => {
              if (!dirty || window.confirm(t("survey.workspace.backConfirm")))
                router.push(projectId ? projectResearchHref(projectId, "survey") : "/studio/survey");
            }}
          >
            <ArrowLeft aria-hidden className="size-4" />
          </Button>
          <div className="min-w-0 flex-1">
            <Input
              aria-label={t("survey.workspace.name")}
              className="max-w-xl border-transparent bg-transparent text-18 font-semibold shadow-none focus-visible:border-border"
              disabled={!draft}
              readOnly={busy}
              value={draft?.title ?? ""}
              onChange={(e) =>
                draft && (() => { const next = { ...draft, title: e.target.value }; setDraft(next); setMarkdown((text) => text.replace(/^#\s+.*$/m, () => `# ${e.target.value}`)); })()
              }
            />
            <p className="truncate pl-3 text-11 text-muted-foreground">
              {operation === "saving" ? step === "design" ? t("survey.workspace.autosaving") : t("survey.workspace.saving") : dirty
                ? t("survey.workspace.unsaved")
                : runtime
                  ? t("survey.workspace.savedAt", { date: new Date(runtime.updatedAt).toLocaleString(locale) })
                  : t("survey.workspace.loadingShort")}
            </p>
          </div>
        </div>
        <WorkflowTimeline
          steps={workflowSteps}
          activeStep={step === "template" ? "design" : step}
          onSelect={(next) => step === "design" && next === "publish" ? openPublish() : selectStep(next)}
        />
        <div className="contents xl:flex xl:items-center xl:justify-end xl:gap-3">
          {step === "design" && draft && !runtime?.publication && <div className="flex items-center gap-1">
            {!draft.questions.length && <Button variant="ghost" className="px-2" disabled={busy || !projectedInSync} aria-label={t("survey.workspace.useTemplate")} title={t("survey.workspace.useTemplate")} onClick={() => setTemplateOpen(true)}>
              <LayoutGrid aria-hidden className="size-4" /><span className="hidden xl:inline">{t("survey.workspace.useTemplate")}</span>
            </Button>}
            <Button variant="ghost" className="px-2 text-primary" disabled={busy || !projectedInSync} aria-label={t("survey.workspace.aiIterate")} title={t("survey.workspace.aiIterate")} onClick={() => selectStep("import")}>
              <Sparkles aria-hidden className="size-4" /><span className="hidden sm:inline">{t("survey.workspace.aiIterate")}</span>
            </Button>
          </div>}
          <div ref={secondaryActions} className="ml-auto sm:relative" onKeyDown={event => {
            if (secondaryActionsOpen && event.key === "Escape" && secondaryActions.current?.contains(event.target as Node)) {
              event.preventDefault();
              setSecondaryActionsOpen(false);
              secondaryTrigger.current?.focus();
            }
          }}>
            <Button ref={secondaryTrigger} variant="outline" className="px-2 sm:px-3.5" aria-expanded={secondaryActionsOpen} aria-controls="survey-secondary-actions" onClick={() => setSecondaryActionsOpen(value => !value)}>
              <MoreHorizontal aria-hidden className="size-4 sm:hidden" />
              <span className="sr-only sm:not-sr-only">{t("survey.workspace.more")}</span>
            </Button>
            {secondaryActionsOpen && (
              <div id="survey-secondary-actions" className="absolute inset-x-4 top-full z-20 mt-2 flex sm:left-auto sm:right-0 sm:min-w-52 flex-col gap-1 rounded-lg border border-border bg-card p-2 shadow-md">
                {step === "design" && draft && <SurveyTemplateActions saveOnly kind="question" draft={draft} onApply={() => undefined} locked={!!runtime?.publication} disabled={busy || !projectedInSync} />}
                <Button variant="ghost" className="justify-start" onClick={() => { setSecondaryActionsOpen(false); selectStep("template"); }}>{t("survey.workspace.designReportOptional")}</Button>
                {runtime && <Button variant="ghost" className="justify-start" onClick={() => { setSecondaryActionsOpen(false); selectStep("report"); }}>{t("survey.workspace.reportOptional")}</Button>}
                {runtime?.publication && <SurveyDraftCopy runtime={runtime} projectId={projectId} disabled={busy} onCreated={id => router.push(withProjectId(surveyPath(id, "design"), projectId))} />}
                <Button variant="ghost" className="justify-start" disabled={busy || !runtime} onClick={() => { setSecondaryActionsOpen(false); void refresh(); }}>{t("survey.workspace.refresh")}</Button>
              </div>
            )}
          </div>
          {step === "design" ? <Button variant="primary" className="px-2 sm:px-3.5" disabled={busy || !draft || conflicted} onClick={openPublish}>{t("survey.workspace.publishStep")}</Button> : <Button
            variant="primary"
            disabled={busy || !draft || !dirty}
            onClick={() =>
              void execute(async () => {
                await save();
              }, "saving")
            }
          >
            {operation === "saving" ? t("survey.workspace.savingButton") : error && dirty && !conflicted ? t("survey.workspace.retrySave") : busy ? t("survey.workspace.processing") : t("survey.workspace.save")}
          </Button>}
        </div>
      </header>
      {draft && !draft.questions.length && !runtime?.publication && templateOpen && <SurveyTemplateDialog open onOpenChange={setTemplateOpen} onApply={({ questions, template }) => {
        const next = { ...draft, questions, template };
        setDraft(next);
        setMarkdown(serializeSurveyDesignMarkdown(next));
        setTemplateOpen(false);
      }}/>}
      {error && (
        <div
          role="alert"
          className="m-4 rounded-md border border-destructive/30 p-3 text-12 text-destructive"
        >
          <p>{displaySurveyRuntimeError(error, t, locale)}</p>
          {step === "design" && dirty && !conflicted && <>
            <p role="status">{t("survey.workspace.saveFailed")}</p>
            <Button variant="primary" disabled={busy} onClick={() => void execute(async () => { await save(); }, "saving")}>{t("survey.workspace.retrySave")}</Button>
          </>}
          {retryable && step === "publish" && runtime?.status === "draft" && (
            <Button
              className="mt-3"
              variant="outline"
              disabled={!!scheduleError}
              onClick={() => void execute(() => command("begin-collection", collectionScheduleInput(starts, expires)))}
            >{t("survey.workspace.retryPublish")}</Button>
          )}
        </div>
      )}
      {notice && !staleSaveNotice && (
        <p role="status" className={step === "design" ? "sr-only" : "px-5 pt-3 text-12 text-success"}>
          {t(notice)}
        </p>
      )}
      {conflicted && runtime && (
        <section className="m-5 space-y-3 rounded-lg border border-border bg-card p-4" aria-label={t("survey.workspace.conflictRegion")}>
          <p>{t("survey.workspace.conflictHelp")}</p>
          <Button variant="outline" disabled={busy} onClick={() => void execute(async () => {
            const latest = await surveyRequest(`/surveys/${runtime.id}`, {}, SurveyRuntimeSchema);
            setRemoteVersion(latest);
          })}>{t("survey.workspace.readLatest")}</Button>
          {remoteVersion && <>
            <textarea aria-label={t("survey.workspace.remoteMarkdown")} className="min-h-48 w-full rounded-md border border-border p-3 font-mono text-13" readOnly value={remoteVersion.source?.documents.design.markdown ?? serializeSurveyDesignMarkdown(remoteVersion)} />
            <Button disabled={busy} onClick={() => {
              setRuntime(remoteVersion);
              setSavedMarkdown(remoteVersion.source?.documents.design.markdown ?? serializeSurveyDesignMarkdown(remoteVersion));
              setConflicted(false); setRemoteVersion(null); setError("");
              setNotice("survey.workspace.localKept");
            }}>{t("survey.workspace.keepLocal")}</Button>
            <Button variant="outline" disabled={busy} onClick={() => {
              if (window.confirm(t("survey.workspace.remoteConfirm"))) accept(remoteVersion);
            }}>{t("survey.workspace.useRemote")}</Button>
          </>}
        </section>
      )}
      {!draft && !error && <p className="p-8">{t("survey.workspace.loading")}</p>}
      {draft && (
        <fieldset disabled={blockingBusy} className={`min-w-0 ${step === "design" ? "lg:flex lg:min-h-0 lg:flex-1 lg:flex-col lg:overflow-hidden" : ""}`}>
          {step === "import" && (<section className="mx-auto max-w-6xl space-y-5 p-5" aria-label={t("survey.workspace.importRegion")}>
            <div><h1 className="text-24 font-semibold">{t("survey.workspace.importStep")}</h1><p className="mt-1 text-13 text-muted-foreground">{t("survey.workspace.importHelp")}</p></div>
            <SurveyAiProposal currentDesign={draft.questions.length ? serializeSurveyDesignMarkdown(draft) : undefined} locked={!!runtime?.publication} onApply={text=>{
              const result=parseSurveyDesignMarkdown(text);if(!result.ok)return;
              const canonical=result.draft.tags===undefined&&draft.tags?.length
                ? serializeSurveyDesignMarkdown({...result.draft,tags:draft.tags}) : text;
              setMarkdown(canonical);setMarkdownNeedsApply(false);setError('');
              setDraft({...draft,title:result.draft.title,tags:result.draft.tags??draft.tags,questions:result.draft.questions});
              clearPendingAiImport(surveyId);
              selectStep("design");
            }}/>
            <details className="rounded-lg border border-border bg-card p-4"><summary className="cursor-pointer text-13 font-medium">{t("survey.workspace.editMarkdown")}</summary>
              <div className="mt-4"><MarkdownSurveyEditor value={markdown} locked={!!runtime?.publication} onChange={(text) => { setMarkdown(text); setMarkdownNeedsApply(true); }} onPreview={() => {
                const result = parseSurveyDesignMarkdown(markdown);
                if (!result.ok) { setError(new SurveyDesignDiagnosticsError(result.diagnostics)); return; }
                setError(""); setDraft({ ...draft, title: result.draft.title, tags: result.draft.tags, questions: result.draft.questions });
                setMarkdownNeedsApply(false);clearPendingAiImport(surveyId);selectStep("design");
              }} /></div>
            </details>
            <div className="flex justify-end"><Button variant="outline" onClick={() => {clearPendingAiImport(surveyId);selectStep("design");}}>{t("survey.workspace.skipImport")}</Button></div>
          </section>)}
          {(step === "design" || step === "template") && (
            <DesignChecks draft={draft} readiness={readiness} locked={!!runtime?.publication || step !== "design"} onRepair={selectStep} />
          )}
          {step === "design" && (<>
            <fieldset disabled={!projectedInSync} className="lg:flex lg:min-h-0 lg:flex-1 lg:flex-col lg:overflow-hidden">
            {!projectedInSync && <p className="px-5 text-12 text-muted-foreground">{t("survey.workspace.applyBeforeEditing")}</p>}
            <SurveyQuestionEditor
              onTitleChange={title => {
                const next = { ...draft, title };
                setDraft(next);
                setMarkdown(serializeSurveyDesignMarkdown(next));
              }}
              studioLayout
              singleStepTrial
              surveyTitle={draft.title}
              appearance={runtime?.publication ? runtime.publication.appearance : draft.appearance}
              anonymity={runtime?.anonymity ?? "anonymous"}
              onAppearanceChange={appearance => setDraft({ ...draft, appearance })}
              disabled={blockingBusy || !projectedInSync}
              questions={draft.questions}
              locked={!!runtime?.publication}
              selectedQuestionId={repairQuestionId}
              onChange={(questions) => { const next = { ...draft, questions }; setDraft(next); setMarkdown(serializeSurveyDesignMarkdown(next)); }}
            />
            </fieldset>
          </>)}
          {step === "template" && (<>
            <SurveyTemplateActions kind="report" draft={draft} onApply={(next, action) => {
              setDraft(next);
              if (action === "unbind" || action === "undo-unbind") setTemplateAutosaveDraft(JSON.stringify(next));
            }} disabled={busy} />
            {repairQuestionId && (
              <p
                data-testid="survey-mapping-repair-target"
                className="border-b border-warning/40 bg-warning/5 px-5 py-3 text-12"
              >
                {t("survey.workspace.mappingTarget", { question: draft.questions.find((question) => question.id === repairQuestionId)?.title ?? repairQuestionId })}
              </p>
            )}
            <FlexibleReportEditor
              template={draft.template}
              onChange={(template) => setDraft({ ...draft, template })}
              questions={draft.questions}
              responses={activeResponses}
            />
          </>)}
          {step === "publish" && (
            <section className="mx-auto max-w-screen-2xl space-y-4 p-4 sm:p-5 lg:p-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h1 className="text-20 font-semibold">{t("survey.workspace.publishHeading")}</h1>
                {batchPicker}
              </div>
              <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.8fr)_minmax(18rem,1fr)]">
              <div className="space-y-4">
              <section aria-label={t("survey.workspace.collectionStatus")} className="rounded-lg border border-border bg-card p-4">
                <p className="text-12 font-medium text-muted-foreground">{selectedPublication ? t("survey.workspace.collectionStatus") : t("survey.workspace.collectionSettings")}</p>
                <h2 className="mt-3 text-24 font-semibold">{selectedPublication ? t(collectionAccessError === "closed" ? "survey.workspace.closedHeading" : collectionExpired ? "survey.workspace.expiredHeading" : collectionPending ? "survey.workspace.pendingHeading" : "survey.workspace.collectingHeading") : t("survey.workspace.notCollecting")}</h2>
                <p className="mt-2 text-13 text-muted-foreground">{selectedPublication ? collectionExpired || selectedPublication.status === "closed" ? t("survey.workspace.closedHelp") : collectionPending ? t("survey.workspace.pendingHelp") : t("survey.workspace.collectingHelp") : t("survey.workspace.unpublishedHelp")}</p>
                {!selectedPublication && <div className="mt-4 space-y-3 border-t border-border pt-3">
                  <DesignMetrics readiness={readiness} />
                  <p className="text-13 text-muted-foreground">{t("survey.workspace.accessNotice")}</p>
                </div>}
                {selectedPublication && <p className="mt-4 text-12 text-muted-foreground">{t("survey.workspace.publishedVersion", { version: selectedPublication.version })}</p>}
                {selectedPublication && <p className="mt-2 text-13 font-medium">{t("survey.workspace.responsesCount", { state: collectionLabel, count: selectedResponses.length })}</p>}
                {selectedPublication && <Button variant="outline" size="sm" className="mt-3" onClick={() => selectStep("responses")}>{t("survey.workspace.viewBatch")}</Button>}
                {selectedPublication && !selectedIsActive && <p className="mt-2 text-12 font-medium text-muted-foreground">{t("survey.workspace.historical")}</p>}
              </section>
              {runtime && (runtime.status === "draft" || runtime.status === "ready") ? (
                <section className="space-y-4 rounded-lg border border-border bg-card p-4">
                  <div>
                    <h2 className="text-16 font-semibold">{t("survey.workspace.schedule")}</h2>
                    {designBlockers.length > 0 && <p className="mt-2 text-12 text-warning">{t("survey.workspace.fixBeforeCollect", { count: designBlockers.length })}</p>}
                  </div>
                  <CollectionScheduleFields error={scheduleError} starts={starts} expires={expires} onStartChange={setStarts} onEndChange={setExpires} disabled={busy} />
                  <WorkflowActionBar placement="footer">
                    <WorkflowActionButton variant="outline" onClick={() => selectStep("design")}>{t("survey.workspace.backEditing")}</WorkflowActionButton>
                    <WorkflowActionButton
                      variant="primary"
                      disabled={designBlockers.length > 0 || !!scheduleError}
                      onClick={() => void execute(() => command("begin-collection", collectionScheduleInput(starts, expires)))}
                    >{t("survey.workspace.startCollection")}</WorkflowActionButton>
                  </WorkflowActionBar>
                </section>
              ) : runtime && selectedPublication ? (
                <>
                  <CollectionOverview runtime={runtime} batchId={selectedBatch?.id} />
                  <section aria-label={t("survey.workspace.share")} className="space-y-4 rounded-lg border border-border bg-card p-4">
                    <div>
                      <h2 className="text-16 font-semibold">{t("survey.workspace.share")}</h2>
                      <p className="mt-1 text-12 text-muted-foreground">{t(shareable ? "survey.workspace.shareHelp" : "survey.workspace.disabledLink")}{" "}{selectedPublication.startsAt && <>{t("survey.workspace.shareStart", { date: new Date(selectedPublication.startsAt).toLocaleString(locale) })}</>}{t("survey.workspace.shareEnd", { date: new Date(selectedPublication.expiresAt).toLocaleString(locale) })}</p>
                    </div>
                    <Input ref={responseLinkInput} aria-label={t("survey.workspace.responseLink")} readOnly value={link} />
                    {shareable && <div className="flex flex-wrap items-center gap-4">
                      <SurveyShareCode link={link} />
                      <div className="flex flex-wrap gap-2">
                    <Button
                      variant="outline"
                      onClick={() =>
                        void (async () => {
                          try {
                            await navigator.clipboard.writeText(link);
                            setNotice("survey.workspace.linkCopied");
                          } catch {
                            responseLinkInput.current?.focus();
                            responseLinkInput.current?.select();
                            setNotice("survey.workspace.manualCopy");
                          }
                        })()
                      }
                    >{t("survey.workspace.copyLink")}</Button>
                    <a
                      className="rounded-md border border-border px-4 py-2 text-12"
                      href={link}
                      target="_blank"
                      rel="noreferrer"
                    >{t("survey.workspace.openForm")}</a>
                      </div>
                    </div>}
                    {shareable && <CollectionInvitation key={link + locale} publication={selectedPublication} link={link} anonymity={runtime.anonymity} title={runtime.title} />}
                  </section>
                  {selectedIsActive && selectedPublication.status === "collecting" && (
                      <Button
                        variant="outline"
                        onClick={() => {
                          if (
                            window.confirm(
                              t("survey.workspace.stopConfirm"),
                            )
                          )
                            void execute(() => command("close"));
                        }}
                      >{t("survey.workspace.stopCollection")}</Button>
                    )}
                  {selectedIsActive && selectedPublication.status === "closed" && (
                    <section aria-label={t("survey.workspace.republishSettings")} className="space-y-4 rounded-lg border border-border bg-card p-4">
                      <h2 className="text-16 font-semibold">{t("survey.workspace.republish")}</h2>
                      <CollectionScheduleFields error={scheduleError} starts={starts} expires={expires} onStartChange={setStarts} onEndChange={setExpires} disabled={busy} />
                      <Button disabled={busy || !!scheduleError} onClick={() => void execute(() => command("republish", collectionScheduleInput(starts, expires)))}>{t("survey.workspace.republish")}</Button>
                    </section>
                  )}
                </>
              ) : (
                <p className="text-12 text-muted-foreground">{t("survey.workspace.syncStatus")}</p>
              )}
              </div>
              <aside className="space-y-4" aria-label={t("survey.workspace.settingsPanel")}>
                {runtime && !runtime.publication && <section className="rounded-lg border border-border bg-card p-4">
                  <label className="flex items-center gap-2 text-13 font-medium">
                    <input type="checkbox" disabled checked={runtime.anonymity === "anonymous"} />
                    {t("survey.workspace.anonymous")}
                  </label>
                  <p className="mt-2 text-12 text-muted-foreground">{t("survey.workspace.anonymousHelp")}</p>
                  {sensitiveFields.length > 0 && (
                    <p className="mt-3 break-words rounded-control bg-warning/10 p-3 text-13 text-warning">
                      {t("survey.workspace.sensitiveFields", { fields: sensitiveFields.map(q => q.title).join(locale === "en" ? ", " : "、") })}
                    </p>
                  )}
                </section>}
                <SurveyCollectionSettingsEditor markdown={selectedPublication?.sourceSnapshot?.documents.publication.markdown ?? publicationMarkdown} locked={busy || !!selectedPublication} onChange={setPublicationMarkdown}/>
                {selectedPublication && <div className="rounded-lg border border-border bg-card p-4 text-13"><h2 className="font-semibold">{t("survey.workspace.publishedSettings")}</h2><p className="mt-3">{t("survey.workspace.startPrefix")}{selectedPublication.startsAt ? new Date(selectedPublication.startsAt).toLocaleString(locale) : t("survey.workspace.immediate")}</p><p className="mt-2">{t("survey.workspace.endPrefix")}{new Date(selectedPublication.expiresAt).toLocaleString(locale)}</p><p className="mt-2">{t("survey.workspace.anonymousPrefix")}{runtime?.anonymity === "anonymous" ? t("survey.workspace.on") : t("survey.workspace.off")}</p><p className="mt-2 text-12 text-muted-foreground">{t("survey.workspace.frozenSettings")}</p></div>}
                {runtime && selectedPublication && <RecentCollectionActivity runtime={runtime} batchId={selectedBatch?.id} />}
              </aside>
              </div>
            </section>
          )}
          {step === "responses" && (<>
            {batchPicker && <div className="flex flex-wrap items-center gap-3 px-5 pt-5">
              {batchPicker}
              {selectedIsActive && <p className="text-12 text-muted-foreground">{t("survey.workspace.batchReport")}</p>}
            </div>}
            <LiveResponseList
              key={selectedBatch?.id ?? runtime?.id}
              readOnly={!selectedIsActive}
              anonymity={runtime?.anonymity}
              surveyId={runtime?.id}
              responses={selectedResponses}
              previousBatch={previousBatch}
              questions={selectedPublication?.questions ?? draft.questions}
              busy={busy}
              onAnalysis={(id, analysis, exclusionReason) =>
                void execute(async () => {
                  const current = dirty ? await save() : runtime;
                  if (!current) return;
                  accept(
                    SurveyRuntimeSchema.parse(
                      await surveyRequest(
                        `/surveys/${current.id}/responses/${id}`,
                        {
                          method: "PATCH",
                          body: {
                            expectedVersion: current.version,
                            analysis,
                            ...(analysis === "excluded" ? { exclusionReason } : {}),
                          },
                        },
                      ),
                    ),
                  );
                })
              }
              onReview={(id, quality) =>
                void execute(async () => {
                  const current = dirty ? await save() : runtime;
                  if (!current) return;
                  accept(
                    SurveyRuntimeSchema.parse(
                      await surveyRequest(
                        `/surveys/${current.id}/responses/${id}`,
                        {
                          method: "PATCH",
                          body: { expectedVersion: current.version, quality },
                        },
                      ),
                    ),
                  );
                })
              }
            />
            {!selectedIsActive && selectedBatch?.reportSnapshot && (
              <details className="mx-5 mb-5 rounded-lg border border-border bg-card p-4">
                <summary className="cursor-pointer text-14 font-semibold">
                  {t("survey.workspace.archivedReport")}
                  {selectedBatch.reportSnapshot.generatedAt && (
                    <time className="ml-3 text-12 font-normal text-muted-foreground" dateTime={selectedBatch.reportSnapshot.generatedAt}>
                      {new Date(selectedBatch.reportSnapshot.generatedAt).toLocaleString(locale)}
                    </time>
                  )}
                </summary>
                {selectedBatch.reportSnapshot.answersChanged && <p className="my-3 text-13 text-warning">{t("survey.workspace.archivedChanges")}</p>}
                <SurveyReportDocument report={selectedBatch.reportSnapshot.report} />
              </details>
            )}
            {selectedIsActive && <details aria-label={t("survey.workspace.reportOptional")} className="group mx-5 mb-5 rounded-lg border border-border bg-card p-4">
              <summary className="cursor-pointer list-none text-14 font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <span aria-hidden="true" className="mr-2 inline-block transition-transform group-open:rotate-90">›</span>{t("survey.workspace.reportOptional")}<span className="ml-2 text-12 font-normal text-muted-foreground">{report ? reportIsStale ? t("survey.workspace.pendingUpdate") : t("survey.workspace.generated") : t("survey.workspace.notGenerated")}</span>
              </summary>
              <div className="mt-4 space-y-4 border-t border-border pt-4">
                <p className="text-12 text-muted-foreground">{t("survey.workspace.reportHelp")}</p>
                <p className="text-12 text-muted-foreground">{report
                  ? reportIsStale ? t("survey.workspace.reportNeedsUpdate") : t("survey.workspace.reportSample", { count: report.sampleSummary?.included ?? activeResponses.filter(isValidSurveyResponse).length })
                  : t("survey.workspace.reportNotGenerated")}</p>
                <div className="flex flex-wrap gap-2"><Button variant="outline" onClick={() => selectStep('template')}>{t("survey.workspace.designReport")}</Button><Button variant="outline" onClick={() => selectStep('report')}>{report ? t("survey.workspace.viewReport") : t("survey.workspace.makeAnalysis")}</Button></div>
              </div>
            </details>}
          </>)}
          {step === "report" && <>
            <InsightStudio
              key={[runtime?.id, selectedBatch?.id, selectedPublication?.version].join("/")}
              title={selectedPublication?.sourceSnapshot?.compiled.title ?? draft.title}
              batchPicker={batchPicker}
              batchVersion={selectedPublication?.version}
              questions={selectedPublication?.questions ?? []}
              responses={selectedResponses}
              onRefresh={runtime ? refresh : undefined}
            >
            {selectedIsActive && <section className="space-y-5 rounded-xl border border-border bg-card p-4 sm:p-6">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="w-full text-20 font-semibold sm:w-auto sm:flex-1">{t("survey.workspace.analysisReport")}</h1>
                <Button variant="primary" aria-busy={generatingReport} onClick={() => void execute(async () => {
                  setGeneratingReport(true);
                  try {
                    await command("report");
                    setNotice("survey.workspace.reportRegenerated");
                  } finally { setGeneratingReport(false); }
                })}>
                  {generatingReport ? t("survey.workspace.generatingReport") : report ? t("survey.workspace.regenerateReport") : t("survey.workspace.generateReport")}
                </Button>
                {report && (
                  <>
                    <Button variant="outline" disabled={reportAnswersChanged || !!reportShareBlockedReason} onClick={() => void execute(async () => { downloadReportMarkdown(report); })}>{t("survey.workspace.exportMarkdown")}</Button>
                    <Button
                      variant="outline"
                      disabled={reportAnswersChanged || !!reportShareBlockedReason}
                      onClick={() =>
                        void execute(async () => {
                          await exportSurveyReportWord(report);
                        })
                      }
                    >{t("survey.workspace.exportWord")}</Button>
                    <Button
                      variant="outline"
                      disabled={reportAnswersChanged || !!reportShareBlockedReason}
                      onClick={() =>
                        void execute(async () => {
                          if (reportRef.current)
                            await printSurveyReport(reportRef.current, report);
                        })
                      }
                    >{t("survey.workspace.exportPdf")}</Button>
                  </>
                )}
              </div>
              {collectionBatches.length > 1 && <p className="text-13 text-muted-foreground">{t("survey.workspace.batchReport")}</p>}
              {reportAnswersChanged && <p className="text-13 text-warning">{t("survey.workspace.refreshBeforeExport")}</p>}
              {reportShareBlockedReason && (
                <p
                  className="rounded-md border border-warning/30 bg-warning/10 p-3 text-12"
                  data-testid="survey-report-share-privacy-warning"
                  role="status"
                >
                  {displaySurveyReportIssue(reportShareBlockedReason, t)}
                </p>
              )}
              {report && runtime?.reportGeneratedAt && (
                <p className="text-12 text-muted-foreground" data-testid="survey-report-generated-at">{t("survey.workspace.generatedPrefix")}{new Date(runtime.reportGeneratedAt).toLocaleString(locale)}
                </p>
              )}
              {!report && (
                <p className="rounded-md bg-muted p-4 text-12">{t("survey.workspace.optionalReportHelp")}</p>
              )}
              {compiled?.issues.length ? (
                <div className="rounded-md border border-warning/30 p-4 text-12">
                  <p className="font-medium">{t("survey.workspace.checkBeforeGenerating")}</p>
                  <ul className="mt-2 list-inside list-disc">
                    {[...new Set(compiled.issues)].map((issue) => (
                      <li key={issue}>{displaySurveyReportIssue(issue, t)}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {reportIsStale && (
                  <p className="text-12 text-muted-foreground">{t("survey.workspace.staleReport")}</p>
                )}
              {report && (
                <div className="rounded-lg bg-muted p-3 sm:p-6">
                  {!reportAnswersChanged && !reportShareBlockedReason && <details className="mb-4 rounded-md border border-border bg-card p-3">
                    <summary className="cursor-pointer text-13">{t("survey.workspace.reportMarkdown")}</summary>
                    <textarea aria-label={t("survey.workspace.reportMarkdown")} readOnly className="mt-3 min-h-48 w-full rounded-md border border-border bg-card p-3 font-mono text-12" value={surveyReportMarkdown(report)} />
                  </details>}
                <div ref={reportRef}>
                  <SurveyReportDocument report={report} />
                </div>
                </div>
              )}
            </section>}
            </InsightStudio>
          </>}
        </fieldset>
      )}
    </main>
  );
}
