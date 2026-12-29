"use client";
import { researchRequirementText } from "@/lib/research-requirement-text";
import { DEFAULT_RESEARCH_NAME } from "@/lib/guided-research-heading";
import { ResearchDeliverables } from "./research-brief-scope";
import { IntakeDraft } from "./research-intake-draft";
import { researchBriefSuggestions, researchNameLimit } from "@/lib/research-brief-suggestions";
import { ResearchMethod } from "./guided-research-review";
import * as React from "react";
import { ResearchMaterials } from "./research-materials";
import { useI18n } from "@/lib/i18n/provider";
import type { MessageKey } from "@/lib/i18n/messages";
import { research as researchContract } from "@repo/contracts";
import { ArrowRight, Upload, Telescope, SlidersHorizontal } from "lucide-react";
import { InterviewVoiceInput } from "@/components/itv/interview-voice-input";
import { useOptionalSession } from "@/components/session/session-provider";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

import { WorkflowActionButton, WorkflowActionBar } from "./research-workflow-actions";
import { ResearchPlanLoading } from "./guided-research-plan-panel";
import { GuidedResearchStepLayout } from "./guided-research-step-layout";
import type { GuidedResearchCreateDraft } from "./create-guided-research-dialog";
import { createGuidedResearchSession, getResearchRuntime, executeResearchRuntime, confirmResearchBrief, executeGuidedResearchNodeCommand, getGuidedResearchSession, type GuidedResearchSession, type GuidedResearchWorkflowProjection } from "@/lib/research-guest-runtime";
type Brief = GuidedResearchSession["brief"];
type Step = "home" | "brief" | "directions" | "outline" | "search" | "report";
const briefShape = researchContract.GuidedResearchBrief.shape;
const goalLimit = briefShape.goal.maxLength!;
const optionalBriefLabels = { topic: "research.intake.topic", timeRange: "research.intake.timeRange", region: "research.intake.region", focus: "research.intake.focus" } as const;
const EMPTY_BRIEF: Brief = { topic: "", goal: "", timeRange: "", region: "", focus: "" };
function requestId(prefix: string) { return prefix + "-" + crypto.randomUUID(); }
function workflowGraphVersion(workflow: GuidedResearchWorkflowProjection | null) { return workflow?.graphVersion ?? null; }
function briefNodeState(session: GuidedResearchSession | null, brief: Brief) { return { name: session?.title ?? brief.topic, tags: session?.tags ?? [], topic: brief.topic, objective: brief.goal, timeRange: brief.timeRange, geography: brief.region, focus: brief.focus }; }
export const CREATE_DRAFT_KEY = "wsx.guidedResearch.createDraft";
const CREATE_IDEMPOTENCY_TAB_KEY = "wsx.guidedResearch.createTabId";
const CREATE_IDEMPOTENCY_STORAGE_PREFIX = "wsx.guidedResearch.createIdempotencyKey.";
const CREATE_IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;

function cleanStaleCreateIdempotencyKeys(now: number): void {
  for (let index = window.localStorage.length - 1; index >= 0; index -= 1) {
    const storageKey = window.localStorage.key(index);
    if (!storageKey?.startsWith(CREATE_IDEMPOTENCY_STORAGE_PREFIX)) continue;
    try {
      const stored = JSON.parse(window.localStorage.getItem(storageKey) ?? "null") as { createdAt?: number } | null;
      if (!stored?.createdAt || now - stored.createdAt > CREATE_IDEMPOTENCY_TTL_MS) window.localStorage.removeItem(storageKey);
    } catch {
      window.localStorage.removeItem(storageKey);
    }
  }
}

function pendingCreateIdempotencyKey(intent: GuidedResearchCreateDraft & { brief: Brief; sourceMode?: string }): { key: string; storageKey: string } {
  const now = Date.now();
  cleanStaleCreateIdempotencyKeys(now);
  let tabId = window.sessionStorage.getItem(CREATE_IDEMPOTENCY_TAB_KEY);
  if (!tabId) {
    tabId = `tab-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    window.sessionStorage.setItem(CREATE_IDEMPOTENCY_TAB_KEY, tabId);
  }
  const fingerprint = JSON.stringify(intent);
  const storageKey = `${CREATE_IDEMPOTENCY_STORAGE_PREFIX}${tabId}.${encodeURIComponent(fingerprint)}`;
  const existing = window.localStorage.getItem(storageKey);
  if (existing) {
    const stored = JSON.parse(existing) as { key: string; createdAt: number };
    return { key: stored.key, storageKey };
  }
  const generated = `guided-${now}-${Math.random().toString(36).slice(2)}`;
  window.localStorage.setItem(storageKey, JSON.stringify({ key: generated, createdAt: now }));
  return { key: generated, storageKey };
}

type IntakeProps = {
  /** An embedding may own submission; the default remains the persisted workflow. */
  onConfirmBrief?: (brief: Brief) => void;
  projectId?: string | null;
  onDirtyChange?: (dirty: boolean) => void;
  initialBrief?: Brief;
  /** 新会话创建成功、拿到 id 之后立刻调用（项目中枢用它把会话挂回项目）；抛错由调用方自行吞掉。 */
  onCreated?: (sessionId: string) => Promise<void> | void;
  onClear?: (sessionId?: string) => void;
  onPending: (pending: boolean) => void;
  sessionId?: string;
  session: GuidedResearchSession | null;
  workflow: GuidedResearchWorkflowProjection | null;
  onSession: (session: GuidedResearchSession) => void;
  onWorkflow: (workflow: GuidedResearchWorkflowProjection | null) => void;
  onNavigate: (step: Step, sessionId?: string) => void;
};

export function ResearchIntake(props: IntakeProps) {
  const session = useOptionalSession()?.session;
  const draftKey = "wsx.research.intake." + JSON.stringify([session?.userId, session?.currentOrgId, props.projectId]);
  return <IntakeForm key={draftKey} {...props} draftKey={draftKey} />;
}

function IntakeForm({ draftKey, projectId, sessionId, session, workflow, onSession, onWorkflow, onNavigate, onPending,
  initialBrief = EMPTY_BRIEF, onClear, onCreated, onDirtyChange, onConfirmBrief }: IntakeProps & { draftKey: string }) {
  const { t } = useI18n();
  const [brief, setBrief] = React.useState(initialBrief);
  const [detailsOpen, setDetailsOpen] = React.useState(false);
  const optionalErrors = (Object.keys(optionalBriefLabels) as (keyof typeof optionalBriefLabels)[])
    .filter((key) => brief[key].trim().length > briefShape[key].maxLength!);
  const optionalErrorKey = optionalErrors.join(",");
  React.useEffect(() => { if (optionalErrorKey) setDetailsOpen(true); }, [optionalErrorKey]);
  const [selected, setSelected] = React.useState<string[] | null>(null);
  const briefValid = selected?.length !== 0 && researchContract.GuidedResearchBrief.safeParse({ ...brief, topic: brief.topic.trim() || DEFAULT_RESEARCH_NAME }).success;
  const missingTopic = Boolean(sessionId && !brief.topic.trim());
  const fieldConstraints = (key: keyof typeof optionalBriefLabels) => ({
    maxLength: Math.max(briefShape[key].maxLength!, brief[key].length),
    "aria-invalid": optionalErrors.includes(key) || (key === "topic" && missingTopic) || undefined,
    "aria-describedby": optionalErrors.includes(key) || (key === "topic" && missingTopic) ? `research-brief-${key}-error` : undefined,
  });
  const authSession = useOptionalSession()?.session;
  const [mounted, setMounted] = React.useState(false);
  React.useEffect(() => setMounted(true), []);
  const [voicePreview, setVoicePreview] = React.useState("");
  const [voiceBusy, setVoiceBusy] = React.useState(false);
  const [importBusy, setImportBusy] = React.useState(false);
  const [inputError, setInputError] = React.useState<MessageKey | null>(null);
  const [importedName, setImportedName] = React.useState<string | null>(null);
  const uploadButton = React.useRef<HTMLButtonElement>(null);
  const [expanded, setExpanded] = React.useState(false);
  const [pasteError, setPasteError] = React.useState(false);
  const goalInput = React.useRef<HTMLTextAreaElement>(null);
  const importErrorId = React.useId();
  const refocusImport = React.useRef(false);
  React.useLayoutEffect(() => {
    if (!refocusImport.current || importBusy) return;
    refocusImport.current = false;
    if (document.activeElement !== document.body && document.activeElement !== uploadButton.current) return;
    if (inputError) uploadButton.current?.focus();
    else if (goalInput.current) {
      goalInput.current.focus();
      const end = goalInput.current.value.length;
      goalInput.current.setSelectionRange(end, end);
    }
  }, [importBusy, inputError, importedName]);
  const fileInput = React.useRef<HTMLInputElement>(null);
  const [submitFailed, setSubmitFailed] = React.useState(false);
  const failureAlert = React.useRef<HTMLParagraphElement>(null);
  const appendInput = React.useCallback((text: string) => {
    setSubmitFailed(false);
    setBrief((current) => ({ ...current, goal: current.goal ? `${current.goal}\n\n${text}` : text }));
  }, []);
  async function importFile(file: File) {
    setImportBusy(true); setInputError(null); setImportedName(null);
    try {
      if (!/\.(txt|md|markdown|csv)$/i.test(file.name)) throw new Error("research.intake.fileType");
      if (file.size > 2 * 1024 * 1024) throw new Error("research.intake.fileSize");
      const text = researchRequirementText(await file.arrayBuffer());
      if (text.includes("\0")) throw new Error("research.intake.fileNull");
      if (!text.trim()) throw new Error("research.intake.fileEmpty");
      appendInput(text); setImportedName(file.name);
    } catch (cause) { setInputError(cause instanceof Error && ["research.intake.fileType", "research.intake.fileSize", "research.intake.fileEmpty", "research.intake.fileNull", "research.intake.fileEncoding"].includes(cause.message) ? cause.message as MessageKey : "research.intake.fileRead"); }
    finally { refocusImport.current = true; setImportBusy(false); }
  }
  const baseline = session?.brief ?? initialBrief;

  const pendingIntent = React.useRef<{ fingerprint: string; key: string; storageKey?: string } | null>(null);
  const active = React.useRef(true);
  React.useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  const [createDraft] = React.useState<GuidedResearchCreateDraft>(() => {
    try {
      const stored = window.sessionStorage.getItem(CREATE_DRAFT_KEY);
      if (!stored) return { title: DEFAULT_RESEARCH_NAME, tags: [] };
      const parsed = JSON.parse(stored) as Partial<GuidedResearchCreateDraft>;
      return {
        title: typeof parsed.title === "string" && parsed.title.trim() ? parsed.title.trim() : DEFAULT_RESEARCH_NAME,
        tags: Array.isArray(parsed.tags) ? parsed.tags.filter((tag): tag is string => typeof tag === "string").slice(0, 5) : [],
      };
    } catch {
      return { title: DEFAULT_RESEARCH_NAME, tags: [] };
    }
  });
  const initialName = createDraft.title === DEFAULT_RESEARCH_NAME || sessionId || onConfirmBrief ? "" : createDraft.title;
  const [name, setName] = React.useState(initialName);
  const newSession = !sessionId && !onConfirmBrief;
  const suggestions = React.useMemo(() => researchBriefSuggestions(brief.goal), [brief.goal]);
  const suggestedName = !name && newSession ? suggestions.title : "";
  const suggestedScope = (["topic", "timeRange", "region", "focus"] as const).filter(key => suggestions[key] && !brief[key]);
  const suggestionPreview = [...new Set([
    suggestedName,
    ...suggestedScope.map(key => suggestions[key]),
  ].filter(Boolean))].join(" · ");
  const scopePreview = [brief.topic, brief.region, brief.timeRange, brief.focus].filter(part => part && part !== name).join(" · ");
  const [submitting, setSubmitting] = React.useState(false);
  React.useEffect(() => {
    onDirtyChange?.(name !== initialName || selected !== null || voiceBusy || importBusy || Boolean(voicePreview) || JSON.stringify(brief) !== JSON.stringify(baseline));
  }, [name, initialName, selected, brief, baseline, voiceBusy, importBusy, voicePreview, onDirtyChange]);
  React.useEffect(() => {
    if (submitFailed && !submitting) failureAlert.current?.focus();
  }, [submitFailed, submitting]);
  const patch = (key: keyof typeof brief, value: string) => {
    setSubmitFailed(false);
    if (key === "goal") setPasteError(false);
    setBrief((current) => ({ ...current, [key]: value }));
  };
  const loadedBrief = React.useRef<{ id: string; value: string } | null>(null);
  React.useEffect(() => {
    if (!session) { loadedBrief.current = null; return; }
    const value = JSON.stringify(session.brief);
    if (loadedBrief.current?.id === session.sessionId && loadedBrief.current.value === value) return;
    loadedBrief.current = { id: session.sessionId, value };
    setBrief({ ...session.brief });
  }, [session]);
  const confirm = async () => {
    if (submitting || voiceBusy || importBusy || !briefValid || brief.goal.length > goalLimit || !brief.goal.trim()) return;
    // Preserve the full requirement as the goal. The saved model brief will supply a topic.
    const confirmedBrief = { ...brief, topic: brief.topic.trim() || DEFAULT_RESEARCH_NAME };
    if (onConfirmBrief) { onConfirmBrief(confirmedBrief); return; }
    setSubmitting(true);
    onPending(true);
    setSubmitFailed(false);
    try {
      if (sessionId && session) {
        const graphVersion = workflowGraphVersion(workflow);
        let updated: GuidedResearchSession;
        if (graphVersion === null) {
          updated = await confirmResearchBrief(sessionId, { briefVersion: session.briefVersion, brief });
        } else {
          const projection = await executeGuidedResearchNodeCommand(sessionId, {
            node: "brief", action: "confirm", requestId: requestId("brief-confirm"),
            expectedGraphVersion: graphVersion, nodeState: briefNodeState(session, brief),
          });
          if (!active.current) return;
          onWorkflow(projection);
          updated = await getGuidedResearchSession(sessionId);
        }
        if (!active.current) return;
        onClear?.(sessionId);
        onSession(updated);
        onNavigate("outline", sessionId);
        return;
      }
      const title = name.trim() || DEFAULT_RESEARCH_NAME;
      const intent = { ...createDraft, title, brief: confirmedBrief, sourceMode: "open", ...(selected ? { selected } : {}) };
      const fingerprint = JSON.stringify(intent);
      if (pendingIntent.current?.fingerprint !== fingerprint) {
        try {
          pendingIntent.current = { fingerprint, ...pendingCreateIdempotencyKey(intent) };
        } catch {
          // Keep retries idempotent for this mounted form if browser storage is unavailable.
          pendingIntent.current = { fingerprint, key: requestId("guided") };
        }
      }
      const pending = pendingIntent.current;
      const createdSession = await createGuidedResearchSession({ ...createDraft, title, tags: [...createDraft.tags], idempotencyKey: pending.key, collaboratorUserIds: [], brief: confirmedBrief });
      if (!active.current) return;
      // The creator can read the session immediately. Wait for project linking
      // before writing policy or navigating, and retry only the read on failure.
      const [initialRuntime] = await Promise.all([
        getResearchRuntime(createdSession.sessionId).catch(() => undefined),
        onCreated?.(createdSession.sessionId),
      ]);
      if (!active.current) return;
      let runtime = initialRuntime ?? await getResearchRuntime(createdSession.sessionId);
      if (!active.current) return;
      if (!runtime) throw new Error("RESEARCH_WORKFLOW_UNAVAILABLE");
      const matchesSelection = (ids?: readonly string[]) => !selected ||
        (ids?.length === selected.length && selected.every(id => ids.includes(id)));
      if (!(runtime.version > 0 && runtime.sourcePolicy?.mode === "open" && matchesSelection(runtime.sourcePolicy.internalSourceIds))) {
        const policyRequest = `source-policy-${createdSession.sessionId}-${runtime.version}-open`;
        runtime = await executeResearchRuntime({ sessionId: createdSession.sessionId, node: runtime.currentNode,
          action: "refine_source_policy", requestId: policyRequest, expectedVersion: runtime.version,
          expectedRevision: runtime.planRevision ?? 0, idempotencyKey: policyRequest,
          sourcePolicy: { mode: "open", domains: runtime.sourcePolicy?.domains ?? [], internalSourceIds: selected ?? runtime.sourcePolicy?.internalSourceIds ?? [], revision: (runtime.sourcePolicy?.revision ?? 0) + 1 } });
        if (!active.current) return;
        if (runtime.errorCode || runtime.sourcePolicy?.mode !== "open" || !matchesSelection(runtime.sourcePolicy.internalSourceIds)) throw new Error("RESEARCH_SOURCE_POLICY_INVALID");
      }
      try { if (pending.storageKey) window.localStorage.removeItem(pending.storageKey); } catch { /* Storage can be disabled after submission. */ }
      try { window.sessionStorage.removeItem(draftKey); window.sessionStorage.removeItem(CREATE_DRAFT_KEY); } catch { /* The server has already accepted the session. */ }
      pendingIntent.current = null;
      onClear?.();
      onSession(createdSession);
      const node = runtime?.currentNode;
      onNavigate(runtime?.version === 0 || runtime?.currentNode === "brief" || !runtime ? "outline" : node === "research" ? "search" : node ?? "outline", createdSession.sessionId);
    } catch {
      if (active.current) setSubmitFailed(true);
    } finally {
      if (active.current) {
        setSubmitting(false);
        onPending(false);
      }
    }
  };
  return (
    <GuidedResearchStepLayout>
      {submitting ? <ResearchPlanLoading topic={brief.topic} goal={brief.goal} /> : <div className="research-intake mx-auto w-full max-w-3xl space-y-5" data-density="compact-step">
      {sessionId && <p className="rounded-md border border-warning/30 bg-warning/5 p-3 text-12 text-warning-foreground">{t("research.intake.regenerate")}</p>}
        <p className="flex items-center justify-center gap-2 text-sm text-muted-foreground"><Telescope className="size-4" aria-hidden />{t("research.intake.mode")}</p>
        <h2 className="text-center text-2xl font-medium tracking-tight sm:text-3xl">{t("research.canvas.prompt")}</h2>
        <div className="research-prompt space-y-3 rounded-3xl bg-card p-4 sm:p-6">
            <Textarea ref={goalInput}
              aria-keyshortcuts="Control+Enter Meta+Enter"
              onKeyDown={event => {
                if (event.key !== "Enter" || !(event.ctrlKey || event.metaKey) || event.nativeEvent.isComposing || event.keyCode === 229) return;
                event.preventDefault();
                if (!missingTopic) void confirm();
              }}
              onPaste={event => {
                const field = event.currentTarget;
                const pasted = event.clipboardData.getData("text/plain").replace(/\r\n?/g, "\n");
                if (field.value.length - field.selectionEnd + field.selectionStart + pasted.length > goalLimit) {
                  event.preventDefault();
                  setPasteError(true);
                }
              }}
              style={expanded ? { height: "45dvh" } : undefined} value={voicePreview ? (brief.goal ? `${brief.goal}\n\n${voicePreview}` : voicePreview) : brief.goal} readOnly={voiceBusy || importBusy} maxLength={Math.max(goalLimit, brief.goal.length)} onChange={(event) => patch("goal", event.target.value)} data-testid="research-brief-goal" aria-label={t("research.intake.goal")} aria-invalid={brief.goal.length > goalLimit || undefined} aria-describedby={brief.goal.length > goalLimit ? "research-goal-error" : undefined} className="min-h-28 w-full overscroll-contain resize-y border-0 p-1 text-base leading-relaxed shadow-none focus-visible:ring-2" placeholder={t("research.intake.placeholder")} />
          {pasteError && <p role="alert" className="text-sm text-destructive">{t("research.goal.paste")}</p>}
          {!!brief.goal && !brief.goal.trim() && <p role="status" className="text-sm text-muted-foreground">{t("research.goal.blank")}</p>}
          {(expanded || brief.goal.length > 100 || brief.goal.includes("\n")) && <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span className="hidden sm:inline">{t("research.goal.shortcut")}</span>
            <button type="button" className="min-h-9 underline" aria-expanded={expanded} onClick={() => {
              setExpanded(!expanded);
              goalInput.current?.focus({ preventScroll: true });
            }}>{t(expanded ? "research.goal.fold" : "research.goal.expand")}</button>
          </div>}
          <div className="research-tools flex flex-wrap items-center gap-2">

              <InterviewVoiceInput sessionToken={mounted ? authSession?.sessionToken ?? "" : ""} disabled={submitting || importBusy} onAppend={appendInput} onPreview={setVoicePreview} onBusyChange={setVoiceBusy} />
              <WorkflowActionButton ref={uploadButton} title={t("research.goal.format")} variant="outline" loading={importBusy} aria-describedby={inputError ? importErrorId : "research-import-types"} disabled={submitting || voiceBusy || importBusy} onClick={() => fileInput.current?.click()}><Upload className="mr-2 size-4" />{t(importBusy ? "research.intake.importing" : "research.intake.upload")}</WorkflowActionButton>
              <input ref={fileInput} type="file" accept=".txt,.md,.markdown,.csv" aria-label={t("research.intake.uploadLabel")} hidden disabled={submitting || voiceBusy || importBusy} onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void importFile(file); }} />
            {brief.goal.length >= goalLimit * 0.9 && <span className="ml-auto text-xs font-semibold text-warning">{brief.goal.length} / {goalLimit}</span>}
            {!brief.goal && <button type="button" className="ml-auto min-h-10 px-3 text-sm font-medium" disabled={voiceBusy || importBusy}
              onClick={() => { patch("goal", t("research.intake.exampleText")); goalInput.current?.focus(); }}>{t("research.intake.example")}</button>}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-x-3 text-xs text-muted-foreground">
              <span id="research-import-types">{t("research.intake.uploadGuide")}</span>
              {newSession && <IntakeDraft storageKey={draftKey} value={{ name, brief }}
                disabled={voiceBusy || importBusy} canSave={briefValid && brief.goal.length <= goalLimit}
                restore={saved => { setBrief(saved.brief); setName(saved.name); setDetailsOpen(true); }} />}
            </div>
            {importedName && <p role="status" className="mt-2 break-words text-sm text-muted-foreground">{t("research.intake.importedFile", { name: importedName })}</p>}
            {inputError && <p id={importErrorId} role="alert" className="mt-2 text-sm text-destructive">{t(inputError)}</p>}
          {brief.goal.length > goalLimit && <p id="research-goal-error" role="alert" className="text-sm text-destructive">{t("research.intake.goalLimit", { count: goalLimit })}</p>}
        </div>
          {!sessionId && <p className="mx-3 text-xs leading-5 text-muted-foreground">
            <span>{t("research.intake.onlineRequired")}</span>{" "}{t("research.intake.searchGuide")}
          </p>}
          {projectId && !sessionId && !onConfirmBrief && <ResearchMaterials projectId={projectId} ids={selected} change={setSelected} />}
        <div className="research-options divide-y text-sm">
          <ResearchMethod goal={brief.goal} limit={goalLimit} disabled={submitting || voiceBusy || importBusy} change={goal => patch("goal", goal)} />
          <details open={detailsOpen} onToggle={(event) => setDetailsOpen(event.currentTarget.open)} className="text-sm"><summary className="cursor-pointer text-muted-foreground"><SlidersHorizontal aria-hidden className="size-4" />{t("research.intake.details")}</summary><div className="mt-3 space-y-3">
          {newSession && <Field label={t("research.intake.name")}><Input aria-label={t("research.intake.name")} placeholder={t("research.intake.autoName")} value={name}
            maxLength={researchNameLimit} onChange={event => setName(event.target.value)} /></Field>}
          <Field label={t(optionalBriefLabels.topic)}><Input value={brief.topic} {...fieldConstraints("topic")} onChange={(event) => patch("topic", event.target.value)} data-testid="research-brief-topic" aria-label={t("research.intake.topic")} /></Field>
          <div className="grid gap-4 md:grid-cols-2"><Field label={t(optionalBriefLabels.timeRange)}><Input value={brief.timeRange} {...fieldConstraints("timeRange")} onChange={(event) => patch("timeRange", event.target.value)} data-testid="research-brief-time" aria-label={t("research.intake.timeRange")} /></Field><Field label={t(optionalBriefLabels.region)}><Input value={brief.region} {...fieldConstraints("region")} onChange={(event) => patch("region", event.target.value)} data-testid="research-brief-region" aria-label={t("research.intake.region")} /></Field></div>
          <Field label={t(optionalBriefLabels.focus)}><Textarea value={brief.focus} {...fieldConstraints("focus")} onChange={(event) => patch("focus", event.target.value)} data-testid="research-brief-focus" aria-label={t("research.intake.focus")} /></Field>
          <ResearchDeliverables focus={brief.focus} change={focus => patch("focus", focus)} />
          <p className="text-xs leading-5 text-muted-foreground">{t("research.intake.boundary")}</p>
          </div></details>
          {newSession && suggestionPreview && <div className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
            <div className="min-w-0 flex-1 break-words text-muted-foreground">
              {t("research.intake.suggestions")} {suggestionPreview}
            </div>
            <button type="button" disabled={voiceBusy || importBusy} className="min-h-10 rounded-md px-2 font-medium transition-colors hover:bg-muted" onClick={() => {
              if (suggestedName) setName(suggestedName);
              setBrief(current => ({ ...current, ...Object.fromEntries(suggestedScope.filter(key => !current[key]).map(key => [key, suggestions[key]])) }));
              setDetailsOpen(true);
            }}>{t("research.intake.applySuggestions")}</button>
          </div>}
        </div>
        <div className="mx-3 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 flex-1 space-y-1 break-words text-xs leading-5 text-muted-foreground">
            {name && <p className="font-medium text-foreground">{name}</p>}
            <p className="line-clamp-2">{scopePreview || t("research.intake.completeness")}</p>
          </div>
          <WorkflowActionBar className="ml-auto"><WorkflowActionButton variant="primary" className="research-start rounded-full transition-colors" disabled={submitting || voiceBusy || importBusy || !briefValid || brief.goal.length > goalLimit || !brief.goal.trim() || missingTopic} onClick={() => void confirm()} data-testid="research-confirm-brief">{t(submitting ? "research.intake.creating" : "research.intake.next")}<ArrowRight className="size-4" aria-hidden /></WorkflowActionButton></WorkflowActionBar>
        </div>
          {missingTopic && <p id="research-brief-topic-error" role="alert" className="text-sm text-destructive">{t("research.intake.topicRequired")}</p>}
          {optionalErrors.map((key) => <p key={key} id={`research-brief-${key}-error`} role="alert" className="text-sm text-destructive">{t("research.intake.fieldLimit", { field: t(optionalBriefLabels[key]), count: briefShape[key].maxLength! })}</p>)}
          {submitFailed && <p className="text-sm text-destructive" ref={failureAlert} tabIndex={-1} role="alert" data-testid="err-research-create">{t("research.intake.createFailed")}</p>}
      </div>}
    </GuidedResearchStepLayout>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return <label className="flex flex-col gap-1.5 text-12 font-medium text-background-foreground">{label}{hint && <span className="font-normal text-muted-foreground">{hint}</span>}{children}</label>;
}
