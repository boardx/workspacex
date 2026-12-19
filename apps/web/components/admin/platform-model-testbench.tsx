"use client";
import Link from "next/link";
import { Activity, ArrowLeft, FlaskConical } from "lucide-react";
import { OperatorSessionBoundary } from "./operator-session-boundary";
import * as React from "react";
import { PlatformModelTestRequest, operations as ModelTestContract, type PlatformModelTestCapability } from "@repo/contracts/platform-model-test";
import { AdminScreen } from "./admin-screen";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Select } from "@/components/ui/select";
import { modelTestAmountToMicros, modelTestMicrosToAmount } from "@/lib/model-test-money";
import { useI18n } from "@/lib/i18n/provider";
import type { ModelTestbenchKey } from "@/lib/i18n/namespaces/model-testbench";
import { ApiError } from "@/lib/api-client";
import { listPlatformOrganizations, type OrganizationList } from "@/lib/live-platform-organizations";
import { getModelTestCandidates, startModelTest, getModelTest, cancelModelTest, type ModelTestCandidate, type PlatformModelTestRecord } from "@/lib/live-platform-model-test";
const capabilityLabels: Record<PlatformModelTestCapability, ModelTestbenchKey> = { text: "modelTestbench.capability.text", "image-generation": "modelTestbench.capability.image-generation", "text-to-speech": "modelTestbench.capability.text-to-speech", "speech-to-text": "modelTestbench.capability.speech-to-text", embedding: "modelTestbench.capability.embedding", rerank: "modelTestbench.capability.rerank" };
const states: Record<PlatformModelTestRecord["state"], ModelTestbenchKey> = { queued: "modelTestbench.state.queued", dispatching: "modelTestbench.state.dispatching", succeeded: "modelTestbench.state.succeeded", failed: "modelTestbench.state.failed", cancelled: "modelTestbench.state.cancelled", unknown: "modelTestbench.state.unknown" };
const reasonLabels: Record<string, ModelTestbenchKey> = { "trusted-adapter-price-or-bound-unavailable": "modelTestbench.reason.trusted-adapter-price-or-bound-unavailable", "native-asr-token-bound-unverified": "modelTestbench.reason.native-asr-token-bound-unverified", "adapter-unavailable": "modelTestbench.reason.adapter-unavailable", "admission-refused": "modelTestbench.reason.admission-refused", "dispatch-cancelled": "modelTestbench.reason.dispatch-cancelled", "provider-unconfirmed": "modelTestbench.reason.provider-unconfirmed", "dispatch-in-progress": "modelTestbench.reason.dispatch-in-progress", "accounting-unavailable": "modelTestbench.reason.accounting-unavailable" };
function reasonLabel(reason: string, t: ReturnType<typeof useI18n>["t"]): string {
  const key = Object.hasOwn(reasonLabels, reason) ? reasonLabels[reason] : undefined;
  return key ? t(key) : reason;
}
function explain(error: unknown): ModelTestbenchKey {
  if (error instanceof ApiError && error.status === 403) return "modelTestbench.error.permission";
  if (error instanceof ApiError && error.status === 404) return "modelTestbench.error.notFound";
  return "modelTestbench.error.unavailable";
}
function lookupFailure(error: unknown): ModelTestbenchKey {
  const reason = explain(error);
  return reason === "modelTestbench.error.unavailable" ? "modelTestbench.lookupFailure" : reason;
}
function candidateIssue(candidate: ModelTestCandidate): ModelTestbenchKey | null {
  if (!candidate.available) return "modelTestbench.reason.configuration-unconfirmed";
  if (!candidate.modelProvider || !candidate.runtimeModelId) return "modelTestbench.reason.route-unconfirmed";
  if (!candidate.currency) return "modelTestbench.reason.currency-unconfirmed";
  if (candidate.capability === "text" && candidate.maximumOutputTokens === null) return "modelTestbench.reason.output-unconfirmed";
  if (["image-generation", "text-to-speech", "speech-to-text"].includes(candidate.capability) && (!candidate.nativeUnit || candidate.maximumQuantity === null)) return "modelTestbench.reason.native-unconfirmed";
  return null;
}
const unsettled = (record: PlatformModelTestRecord | null) => !record || record.state === "queued" || record.state === "dispatching" || record.state === "unknown" || record.settlementState !== "settled";
/** lint-no-backend-badge:backed-by-children — candidates/start/get/cancel use validated live API responses. */
export function PlatformModelTestbench() {
  return <OperatorSessionBoundary><TestbenchBody /></OperatorSessionBoundary>;
}

function TestbenchBody() {
  const { t } = useI18n();
  const [linkedModel, setLinkedModel] = React.useState("");
  React.useEffect(() => {
    setLinkedModel(new URLSearchParams(window.location.search).get("modelId") ?? "");
  }, []);
  const [orgs, setOrgs] = React.useState<OrganizationList | null>(null), [search, setSearch] = React.useState("");
  const [directory, setDirectory] = React.useState<{ query: string; cursors: string[] }>({ query: "", cursors: [] });
  const orgSearchInput = React.useRef<HTMLInputElement>(null);
  const focusAfterReset = React.useRef(false);
  const [orgError, setOrgError] = React.useState<ModelTestbenchKey | null>(null);
  const [filter, setFilter] = React.useState("");
  const [readyOnly, setReadyOnly] = React.useState(false);
  const [candidateError, setCandidateError] = React.useState<ModelTestbenchKey | null>(null);
  const [retry, setRetry] = React.useState(0);
  const [orgId, setOrgId] = React.useState(""), [candidates, setCandidates] = React.useState<ModelTestCandidate[] | null>(null), [selected, setSelected] = React.useState("");
  const [prompt, setPrompt] = React.useState(""), [voice, setVoice] = React.useState(""), [language, setLanguage] = React.useState(""), [documents, setDocuments] = React.useState("");
  const [audio, setAudio] = React.useState(""), [sampleRate, setSampleRate] = React.useState("16000");
  const [cost, setCost] = React.useState(""), [timeout, setTimeoutValue] = React.useState(""), [output, setOutput] = React.useState(""), [quantity, setQuantity] = React.useState(""), [confirmed, setConfirmed] = React.useState(false);
  const [record, setRecord] = React.useState<PlatformModelTestRecord | null>(null), [busy, setBusy] = React.useState(false), [error, setError] = React.useState<ModelTestbenchKey | null>(null), [loadingOrgs, setLoadingOrgs] = React.useState(false);
  const [recoveryId, setRecoveryId] = React.useState("");
  const [recoveryTouched, setRecoveryTouched] = React.useState(false);
  const recoveryInput = React.useRef<HTMLInputElement>(null);
  const [acknowledgeHold, setAcknowledgeHold] = React.useState(false), [previous, setPrevious] = React.useState<{testId:string;orgId:string;record:PlatformModelTestRecord|null}[]>([]);
  const attempt = React.useRef<{ testId: string; orgId: string; modelId?: string; capability?: PlatformModelTestCapability } | null>(null), mounted = React.useRef(true), generation = React.useRef(0), orgGeneration = React.useRef(0);
  const [historyError, setHistoryError] = React.useState<ModelTestbenchKey | null>(null);
  const operationBusy = React.useRef(false);
  const active = React.useRef<AbortController | null>(null), candidateAbort = React.useRef<AbortController | null>(null);
  const candidate = candidates?.find((row, index) => String(index) === selected);
  const matches = (candidates ?? []).flatMap((row, index) => {
    if (readyOnly && candidateIssue(row)) return [];
    const fields = [row.displayName, row.modelId, t(capabilityLabels[row.capability])];
    return fields.some(value => value.toLowerCase().includes(filter.trim().toLowerCase())) ? [{ row, index }] : [];
  });
  const selectionHidden = !!candidate && !matches.some(({ index }) => String(index) === selected);
  // A failed GET carries no evidence of a dispatch or budget hold.
  const lookupOnly = attempt.current !== null && attempt.current.modelId === undefined && !record;
  const locked = busy || (attempt.current !== null && unsettled(record));
  React.useEffect(() => { mounted.current = true; return () => { mounted.current = false; active.current?.abort(); candidateAbort.current?.abort(); }; }, []);
  const directoryLocked = loadingOrgs || busy || attempt.current !== null;
  const queryEdited = search.trim() !== directory.query;
  const recoveryInvalid = !attempt.current && recoveryTouched && !!recoveryId.trim()
    && !ModelTestContract.get.in.shape.testId.safeParse(recoveryId.trim()).success;
  React.useEffect(() => {
    if (focusAfterReset.current && !directoryLocked) {
      focusAfterReset.current = false;
      orgSearchInput.current?.focus();
    }
  }, [directoryLocked, directory, orgError]);
  function clearInputs() {
    setCost(""); setTimeoutValue(""); setQuantity(""); setOutput("");
    setPrompt(""); setAudio(""); setVoice(""); setLanguage(""); setDocuments("");
    setSampleRate("16000"); setConfirmed(false);
  }
  function resetFilters() {
    setFilter(""); setReadyOnly(false);
  }
  function chooseOrganization(id: string) {
    if (id === orgId || attempt.current) return;
    clearInputs();
    resetFilters();
    setCandidates(null); setSelected(""); setCandidateError(null); setError(null);
    if (orgId) { setRecoveryId(""); setRecoveryTouched(false); }
    setOrgId(id);
  }
  async function loadOrganizations(query = search.trim(), cursors: string[] = []) {
    const version = ++orgGeneration.current;
    setLoadingOrgs(true); setOrgError(null);
    try {
      const value = await listPlatformOrganizations(query, cursors.at(-1));
      if (!mounted.current || version !== orgGeneration.current) return;
      // A hidden selection must never remain eligible for a billable request.
      if (!value.organizations.some(row => row.orgId === orgId)) chooseOrganization("");
      setOrgs(value);
      setDirectory({ query, cursors });
    } catch (cause) {
      if (mounted.current && version === orgGeneration.current) setOrgError(lookupFailure(cause));
    } finally {
      if (mounted.current && version === orgGeneration.current) setLoadingOrgs(false);
    }
  }
  React.useEffect(() => { void loadOrganizations(); /* initial empty search only */ }, []); // eslint-disable-line react-hooks/exhaustive-deps
  React.useEffect(() => {
    candidateAbort.current?.abort(); const abort = new AbortController(); candidateAbort.current = abort;
    const version = ++generation.current; setCandidates(null); setSelected(""); setConfirmed(false); setCandidateError(null);
    if (!orgId) return () => abort.abort();
    void getModelTestCandidates(orgId, abort.signal).then(value => { if (abort.signal.aborted || !mounted.current || version !== generation.current) return;
      setCandidates(value);
      // A link identifies a model, never a billable organization or permission to test.
      const index = value.findIndex(item => item.modelId === linkedModel && !candidateIssue(item));
      if (linkedModel && index >= 0) setSelected(String(index));
     })
      .catch(cause => { if (!abort.signal.aborted && mounted.current && version === generation.current) setCandidateError(lookupFailure(cause)); });
    return () => abort.abort();
  }, [orgId, retry, linkedModel]);
  const resetConfirmation = () => setConfirmed(false);
  const input = !candidate ? null : candidate.capability === "text" || candidate.capability === "image-generation" ? { prompt }
    : candidate.capability === "text-to-speech" ? { text: prompt, voice, ...(language ? { language } : {}) }
    : candidate.capability === "speech-to-text" ? { audioBase64: audio, sampleRateHz: Number(sampleRate), channels: 1, format: "pcm16" }
    : candidate.capability === "embedding" ? { texts: prompt.split("\n") } : { query: prompt, documents: documents.split("\n") };
  // Number() also accepts hexadecimal and scientific notation. These limits are decimal counts.
  const count = (value: string) => /^\d+$/.test(value.trim()) ? Number(value) : Number.NaN;
  const parsed = PlatformModelTestRequest.safeParse({ testId: "00000000-0000-4000-8000-000000000000", orgId, modelId: candidate?.modelId, capability: candidate?.capability, declaredNonConfidential: confirmed, input,
    bounds: { maximumCostMicros: modelTestAmountToMicros(cost) ?? "", timeoutMs: count(timeout), ...(candidate?.capability === "text" ? { maxOutputTokens: count(output) } : {}), ...(["image-generation", "text-to-speech", "speech-to-text"].includes(candidate?.capability ?? "") ? { maximumQuantity: quantity } : {}) } });
  const overBounds = !!candidate && ((candidate.maximumOutputTokens !== null && candidate.capability === "text" && count(output) > candidate.maximumOutputTokens)
    || (candidate.maximumQuantity !== null && /^(0|[1-9]\d{0,18})$/.test(quantity) && BigInt(quantity) > BigInt(candidate.maximumQuantity)));
  const canStart = !directoryLocked && !queryEdited && !selectionHidden && !orgError && !!candidate && candidateIssue(candidate) === null && parsed.success && !overBounds && !locked;
  function accept(value: PlatformModelTestRecord, current: { testId: string; orgId: string; modelId?: string; capability?: PlatformModelTestCapability }) {
    if (value.testId !== current.testId || value.orgId !== current.orgId || (current.modelId !== undefined && value.modelId !== current.modelId) || (current.capability !== undefined && value.capability !== current.capability)) throw new Error("response_identity_mismatch");
    if (mounted.current && attempt.current === current) setRecord(value);
  }
  async function update(cancel = false) {
    const current = attempt.current; if (!current || operationBusy.current || (cancel && lookupOnly)) return;
    operationBusy.current = true;
    active.current?.abort(); const abort = new AbortController(); active.current = abort; setBusy(true); setError(null);
    try { accept(await (cancel ? cancelModelTest : getModelTest)(current.testId, current.orgId, abort.signal), current); }
    catch (cause) { if (!abort.signal.aborted && mounted.current) setError(explain(cause)); }
    finally { operationBusy.current = false; if (mounted.current && attempt.current === current) setBusy(false); }
  }
  React.useEffect(() => {
    if (!record || busy || error || !["queued", "dispatching"].includes(record.state)) return;
    const timer = window.setTimeout(() => { void update(); }, 2000); return () => window.clearTimeout(timer);
  }, [record, busy, error]); // eslint-disable-line react-hooks/exhaustive-deps
  async function start() {
    if (!canStart || !parsed.success || attempt.current) return;
    const current = { testId: crypto.randomUUID(), orgId, modelId: parsed.data.modelId, capability: parsed.data.capability }; attempt.current = current; operationBusy.current = true;
    const abort = new AbortController(); active.current = abort; setBusy(true); setRecord(null); setError(null);
    try { accept(await startModelTest({ ...parsed.data, testId: current.testId }, abort.signal), current); }
    catch (cause) { if (!abort.signal.aborted && mounted.current) setError(explain(cause)); }
    finally { operationBusy.current = false; if (mounted.current && attempt.current === current) setBusy(false); }
  }
  async function recover() {
    if (operationBusy.current || attempt.current || loadingOrgs || orgError || queryEdited || !orgId || !recoveryId.trim()) return;
    const identity = ModelTestContract.get.in.safeParse({ testId: recoveryId.trim(), orgId });
    if (!identity.success) { setRecoveryTouched(true); recoveryInput.current?.focus(); return; }
    const current = identity.data; attempt.current = current; operationBusy.current = true;
    active.current?.abort(); const abort = new AbortController(); active.current = abort;
    setBusy(true); setError(null); setRecord(null); setSelected(""); setRecoveryId(current.testId);
    try { accept(await getModelTest(current.testId, current.orgId, abort.signal), current); }
    catch (cause) { if (!abort.signal.aborted && mounted.current) setError(explain(cause)); }
    finally { operationBusy.current = false; if (mounted.current && attempt.current === current) setBusy(false); }
  }
  function prepareAnother() {
    if (busy || (record && ["queued", "dispatching"].includes(record.state)) || (unsettled(record) && !acknowledgeHold)) return;
    const previousAttempt = attempt.current;
    if (previousAttempt) setPrevious(rows => [
      { ...previousAttempt, record },
      ...rows.filter(row => row.testId !== previousAttempt.testId || row.orgId !== previousAttempt.orgId),
    ]);
    active.current?.abort(); attempt.current = null; setRecord(null); setConfirmed(false); setAcknowledgeHold(false); setError(null);
    setRecoveryId(""); setRecoveryTouched(false); clearInputs();
  }
  async function refreshPrevious(testId: string, previousOrgId: string) {
    if (operationBusy.current) return;
    operationBusy.current = true;
    setBusy(true);
    setHistoryError(null);
    const abort = new AbortController();
    active.current = abort;
    try {
      const value = await getModelTest(testId, previousOrgId, abort.signal);
      if (value.testId !== testId || value.orgId !== previousOrgId) throw new Error("response_identity_mismatch");
      if (mounted.current) {
        setPrevious(rows => rows.map(row =>
          row.testId === testId && row.orgId === previousOrgId ? { ...row, record: value } : row));
      }
    } catch (cause) {
      // A history read must not stop polling or hide the current test's failure.
      if (!abort.signal.aborted && mounted.current) setHistoryError(explain(cause));
    } finally {
      operationBusy.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  function invalid(group: "input" | "bounds", key?: string) {
    return !parsed.success && parsed.error.issues.some(issue =>
      issue.path[0] === group && (!key || issue.path[1] === key));
  }
  function field(id: string, label: string, value: string, change: (value: string) => void, hint?: string) {
    const amount = id === "test-cost";
    const timeoutField = id === "test-timeout";
    const outputField = id === "test-output";
    const quantityField = id === "test-quantity";
    const numeric = timeoutField || outputField || quantityField;
    const problem = amount && invalid("bounds", "maximumCostMicros") ? t("modelTestbench.invalidCost")
      : timeoutField && invalid("bounds", "timeoutMs") ? t("modelTestbench.invalidTimeout")
      : (outputField && invalid("bounds", "maxOutputTokens")) || (quantityField && invalid("bounds", "maximumQuantity"))
        ? t("modelTestbench.invalidCount") : null;
    const showError = problem && (value || confirmed);
    const description = [hint && id + "-hint", showError && id + "-error"].filter(Boolean).join(" ");
    return (
      <div className="space-y-1">
        <label htmlFor={id} className="text-14 font-medium">{label}</label>
        <Input id={id} value={value} inputMode={amount ? "decimal" : numeric ? "numeric" : undefined}
          aria-invalid={!!showError || ((outputField || quantityField) && overBounds)}
          aria-describedby={description || undefined} disabled={locked || attempt.current !== null}
          onChange={event => { change(event.target.value); resetConfirmation(); }} />
        {hint && <p id={id + "-hint"} className="text-12 text-muted-foreground">{hint}</p>}
        {showError && <p id={id + "-error"} aria-live="polite" className="text-12 text-destructive">{problem}</p>}
      </div>
    );
  }
  return <AdminScreen titleAside={
    <Button variant="outline" asChild>
      <Link href={candidate ? "/platform-admin/model?modelId=" + encodeURIComponent(candidate.modelId) : "/platform-admin/model"}>
        <ArrowLeft className="h-4 w-4" aria-hidden />{t("model.pool")}
      </Link>
    </Button>
  } state="default" moduleLabel={t("modelTestbench.module")} title={t("modelTestbench.title")} hideOrgIdentity liveBacked intro={t("modelTestbench.intro")} emptyHint={t("modelTestbench.emptyHint")} denialReason={t("modelTestbench.denial")} successMessage={t("modelTestbench.success")}>
    <div data-testid="model-testbench-grid" className="grid min-w-0 items-start gap-5 text-13 xl:grid-cols-2 [&_button]:break-words [&_button]:whitespace-normal [&_button]:h-auto">
      <section data-testid="model-testbench-prepare" aria-label={t("modelTestbench.prepare")} className="min-w-0 space-y-4 rounded-card border bg-card p-4 sm:p-5">
        <h2 className="flex items-center gap-2 border-b pb-4 text-16 font-semibold">
          <FlaskConical className="h-4 w-4 text-brand-ink" aria-hidden />{t("modelTestbench.chooseHeading")}
        </h2>
        {linkedModel && !candidate && <p className="break-all rounded-control bg-muted p-2 text-12">
          {t(candidates ? "modelTestbench.notInPool" : "modelTestbench.linked", { name: linkedModel })}
        </p>}
        <form className="flex min-w-0 gap-2 [&>input]:min-w-0 [&>button]:shrink-0"
          onSubmit={event => { event.preventDefault(); if (!directoryLocked) void loadOrganizations(); }}>
          <Input ref={orgSearchInput} aria-label={t("modelTestbench.searchAria")} value={search} placeholder={t("modelTestbench.searchPlaceholder")}
            disabled={directoryLocked} onChange={event => { setSearch(event.target.value); resetConfirmation(); }} />
          <Button type="submit" variant="primary" disabled={directoryLocked}>{t("modelTestbench.search")}</Button>
        </form>
        {queryEdited && !loadingOrgs && <div className="flex flex-wrap items-center gap-2 text-12">
          <p role="status">{t("modelTestbench.edited")}</p>
          <Button variant="outline" disabled={directoryLocked} onClick={() => setSearch(directory.query)}>{t("modelTestbench.restore")}</Button>
        </div>}
        {loadingOrgs && <p data-testid="loading" role="status">{t("modelTestbench.loadingOrganizations")}</p>}
        {orgError && <p data-testid="err-test" role="alert" className="text-destructive">{t(orgError)}</p>}
        {orgs && <>
          <Select aria-label={t("modelTestbench.organizationAria")} placeholder={t("modelTestbench.organizationPlaceholder")}
            value={orgId} disabled={directoryLocked || queryEdited || !!orgError || !orgs.organizations.length} onValueChange={chooseOrganization}
            options={orgs.organizations.map(org => ({
              value: org.orgId,
              label: orgs.organizations.some(other => other.name === org.name && other.orgId !== org.orgId)
                ? org.name + " · " + org.orgId : org.name,
            }))}
            className="h-auto min-h-8 min-w-0 max-w-full whitespace-normal text-left [&>span]:break-words" />
          {orgId && <p className="break-all text-12 text-muted-foreground">{t("modelTestbench.orgIdentity", { orgId })}</p>}
          {!orgError && !loadingOrgs && !queryEdited && orgs.organizations.length === 0 && <div className="flex flex-wrap items-center gap-2">
            <p data-testid="empty" role="status">{t("modelTestbench.noOrganizations")}</p>
            {(!!directory.query || directory.cursors.length > 0) && <Button variant="outline" disabled={directoryLocked} onClick={() => {
              setSearch(""); resetConfirmation();
              focusAfterReset.current = true;
              void loadOrganizations("");
            }}>{t("modelTestbench.clearSearch")}</Button>}
          </div>}
          {(directory.cursors.length > 0 || !!orgs.nextCursor) && <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" disabled={directoryLocked || queryEdited || !directory.cursors.length}
              onClick={() => void loadOrganizations(directory.query, directory.cursors.slice(0, -1))}>
              {t("modelTestbench.previousOrganizations")}
            </Button>
            <span aria-live="polite" className="text-12 tabular-nums">{t("modelTestbench.orgPage", { page: directory.cursors.length + 1 })}</span>
            <Button variant="outline" disabled={directoryLocked || queryEdited || !orgs.nextCursor || directory.cursors.includes(orgs.nextCursor)}
              onClick={() => { if (orgs.nextCursor) void loadOrganizations(directory.query, [...directory.cursors, orgs.nextCursor]); }}>
              {t("modelTestbench.nextOrganizations")}
            </Button>
          </div>}
        </>}
        <p className="text-12 text-muted-foreground">{t("modelTestbench.attribution")}</p>
        {candidateError && <div className="space-y-2">
          <p role="alert" className="text-destructive">{t(candidateError)}</p>
          <Button variant="outline" disabled={directoryLocked || !!orgError} onClick={() => setRetry(value => value + 1)}>
            {t("modelTestbench.retryCandidates")}
          </Button>
        </div>}
        {orgId && candidates === null && !candidateError && <p data-testid="loading" role="status">{t("modelTestbench.loadingCandidates")}</p>}
        {candidates && candidates.length === 0 && <p data-testid="empty" role="status">{t("modelTestbench.noCandidates")}</p>}
        {candidates && candidates.length > 1 && <div className="space-y-2">
          <Input aria-label={t("modelTestbench.findCandidate")} placeholder={t("modelTestbench.findCandidate")}
            value={filter} disabled={directoryLocked} onChange={event => { setFilter(event.target.value); resetConfirmation(); }} />
          <div className="flex flex-wrap items-center gap-2 text-12">
            <Button disabled={directoryLocked} variant="outline" aria-pressed={readyOnly}
              className="aria-pressed:border-brand-ink aria-pressed:bg-accent"
              onClick={() => { setReadyOnly(!readyOnly); resetConfirmation(); }}>{t("modelTestbench.readyOnly")}</Button>
            <span role="status">{matches.length
              ? t("modelTestbench.candidateCount", { count: matches.length, total: candidates.length })
              : t("modelTestbench.noneMatch")}</span>
            {(filter || readyOnly) && <Button disabled={directoryLocked} variant="ghost" onClick={resetFilters}>{t("modelTestbench.resetFilters")}</Button>}
          </div>
        </div>}
        {candidates && <div className="grid max-h-60 min-w-0 gap-2 overflow-y-auto p-1 sm:grid-cols-2">
          {matches.map(({ row, index }) => {
            const issue = candidateIssue(row);
            return <div key={`${row.modelId}:${row.capability}`} className="min-w-0 space-y-1">
              <Button variant={selected === String(index) ? "secondary" : "outline"}
                className="h-auto w-full justify-start whitespace-normal py-2 text-left aria-pressed:border-brand-ink aria-pressed:bg-accent"
                aria-pressed={selected === String(index)} disabled={!!issue || locked || attempt.current !== null}
                onClick={() => { if (String(index) !== selected) { clearInputs(); setSelected(String(index)); } }}>
                {row.displayName} · {t(capabilityLabels[row.capability])}
              </Button>
              <p className="break-all text-12 text-muted-foreground">{row.modelId}</p>
              {issue && <p className="text-12">{t("modelTestbench.unavailable", {
                reason: !row.available && row.reason ? reasonLabel(row.reason, t) : t(issue),
              })}</p>}
            </div>;
          })}
        </div>}
        {candidate && <>{candidates && candidates.length > 1 && <p className="break-all rounded-control bg-muted p-2 text-12">{t("modelTestbench.selection", {
          name: candidate.displayName, capability: t(capabilityLabels[candidate.capability]), id: candidate.modelId,
        })}</p>}
          {selectionHidden && <p role="alert">{t("modelTestbench.hidden")}</p>}
          <h2 className="text-16 font-semibold">{t("modelTestbench.boundsHeading")}</h2>
          {candidate.capability !== "speech-to-text" && <div className="space-y-1"><label htmlFor="test-prompt">{candidate.capability === "embedding" ? t("modelTestbench.embeddingInput") : candidate.capability === "rerank" ? t("modelTestbench.rerankInput") : candidate.capability === "text-to-speech" ? t("modelTestbench.speechInput") : t("modelTestbench.prompt")}</label><Textarea id="test-prompt" value={prompt} disabled={locked || attempt.current !== null} onChange={event => { setPrompt(event.target.value); resetConfirmation(); }} /></div>}
          {candidate.capability === "text-to-speech" && <>{field("test-voice", t("modelTestbench.voice"), voice, setVoice)}{field("test-language", t("modelTestbench.language"), language, setLanguage)}</>}
          {candidate.capability === "rerank" && <div><label htmlFor="test-documents">{t("modelTestbench.documents")}</label><Textarea id="test-documents" value={documents} disabled={locked || attempt.current !== null} onChange={event => { setDocuments(event.target.value); resetConfirmation(); }} /></div>}
          {candidate.capability === "speech-to-text" && <><div><label htmlFor="test-audio">{t("modelTestbench.audio")}</label><Textarea id="test-audio" aria-describedby="test-audio-hint" value={audio} disabled={locked || attempt.current !== null} onChange={event => { setAudio(event.target.value); resetConfirmation(); }} /><p id="test-audio-hint" className="text-12 text-muted-foreground">{t("modelTestbench.audioHint")}</p></div><Select aria-label={t("modelTestbench.sampleRate")} value={sampleRate} disabled={locked || attempt.current !== null} onValueChange={value => { setSampleRate(value); resetConfirmation(); }} options={[{value:"16000",label:"16000 Hz"},{value:"24000",label:"24000 Hz"}]} /></>}
          <div className="grid min-w-0 gap-3 sm:grid-cols-2">
          {field("test-cost", t("modelTestbench.cost", { currency: candidate.currency ?? t("modelTestbench.unknownCurrency") }), cost, setCost, t("modelTestbench.costHint"))}
          {field("test-timeout", t("modelTestbench.timeout"), timeout, setTimeoutValue)}
          {candidate.capability === "text" && field("test-output", t("modelTestbench.output"), output, setOutput, candidate.maximumOutputTokens === null ? t("modelTestbench.outputHint") : t("modelTestbench.serverLimit", { limit: candidate.maximumOutputTokens }))}
          {["image-generation", "text-to-speech", "speech-to-text"].includes(candidate.capability) && field("test-quantity", t("modelTestbench.quantity", { unit: candidate.nativeUnit ?? t("modelTestbench.unknownUnit") }), quantity, setQuantity, candidate.maximumQuantity === null ? t("modelTestbench.quantityHint") : t("modelTestbench.serverLimit", { limit: candidate.maximumQuantity }))}
          </div>
          {confirmed && invalid("input") && <p className="text-12 text-destructive" aria-live="polite">{t("modelTestbench.invalidContent")}</p>}
          {overBounds && <p role="alert">{t("modelTestbench.overBounds")}</p>}
          <label className="flex items-start gap-2 text-14 [&>input]:shrink-0"><Checkbox aria-label={t("modelTestbench.consentAria")} checked={confirmed} disabled={locked || selectionHidden || queryEdited || attempt.current !== null} onChange={event => setConfirmed(event.target.checked)} />{t("modelTestbench.consent")}</label>
          <Button className="w-full py-2" variant="primary" disabled={!canStart || attempt.current !== null} onClick={() => void start()}>{t("modelTestbench.start")}</Button></>}
      </section>
      <section data-testid="model-testbench-results" aria-label={t("modelTestbench.results")} className="min-w-0 space-y-4 rounded-card border bg-card p-4 sm:p-5" aria-live="polite">
        <h2 className="border-b pb-4 text-16 font-semibold">{t("modelTestbench.resultsHeading")}</h2>
        {error && <p role="alert" data-testid="err-test" className="text-destructive">{t(error)}</p>}
        {!attempt.current && <p data-testid="empty" className="flex flex-col items-center gap-3 px-3 py-12 text-center text-muted-foreground"><Activity aria-hidden className="h-9 w-9" strokeWidth={1.5} />{t("modelTestbench.resultsEmpty")}</p>}
        {attempt.current && <><p className="break-all text-12 text-muted-foreground">{t("modelTestbench.testId", { id: attempt.current.testId })}</p><p role="status">{busy ? t("modelTestbench.requesting") : record ? t(states[record.state]) : t(lookupOnly ? "modelTestbench.lookupOnly" : "modelTestbench.startUnconfirmed")}</p>
          <div className="flex flex-wrap gap-2"><Button variant="outline" disabled={busy} onClick={() => void update()}>{t("modelTestbench.query")}</Button>
            {lookupOnly ? <Button variant="outline" disabled={busy} onClick={() => {
              if (operationBusy.current) return;
              attempt.current = null;
              setError(null);
              setRecoveryTouched(false);
              resetConfirmation();
              requestAnimationFrame(() => recoveryInput.current?.select());
            }}>{t("modelTestbench.editRecovery")}</Button> : <Button variant="outline" disabled={busy || (!!record && ["succeeded", "failed", "cancelled"].includes(record.state))} onClick={() => void update(true)}>{t("modelTestbench.cancel")}</Button>}
          </div>
          {!lookupOnly && <p className="text-12 text-muted-foreground">{t("modelTestbench.cancelWarning")}</p>}</>}
        {record && <><p>{t("modelTestbench.settlement", { state: record.settlementState === "settled" ? t("modelTestbench.settled") : record.settlementState === "held" ? t("modelTestbench.held") : t("modelTestbench.pending") })}</p>
          {unsettled(record) && <p className="rounded border bg-muted p-3">{t("modelTestbench.holdWarning")}</p>}
          {record.failureReason && <p>{t("modelTestbench.statusReason", { reason: reasonLabel(record.failureReason, t) })}</p>}
          <p>{t("modelTestbench.usageCost", { cost: record.usage?.costMicros == null || !record.usage.currency ? t("modelTestbench.unknown") : `${modelTestMicrosToAmount(record.usage.costMicros) ?? t("modelTestbench.unknown")} ${record.usage.currency}`, currency: record.usage?.currency ?? t("modelTestbench.unknown") })}</p><p>{t("modelTestbench.totalTokens", { tokens: record.usage?.tokens ?? t("modelTestbench.unknown") })}</p><p>{t("modelTestbench.partialTokens", { input: record.usage?.inputTokens ?? t("modelTestbench.unknown"), output: record.usage?.outputTokens ?? t("modelTestbench.unknown") })}</p><p>{t("modelTestbench.nativeQuantity", { quantity: record.usage?.nativeQuantity ?? t("modelTestbench.unknown"), unit: record.usage?.nativeUnit ?? "" })}</p>
          {record.result && <TestResult result={record.result} />}
          </>}
        {attempt.current && !lookupOnly && <>
          {unsettled(record) && <label className="flex items-start gap-2 text-14 [&>input]:shrink-0"><Checkbox aria-label={t("modelTestbench.holdAria")} checked={acknowledgeHold} disabled={busy} onChange={event=>setAcknowledgeHold(event.target.checked)} />{t("modelTestbench.holdConsent")}</label>}
          <Button variant="outline" disabled={busy || (!!record && ["queued","dispatching"].includes(record.state)) || (unsettled(record) && !acknowledgeHold)} onClick={prepareAnother}>{t("modelTestbench.prepareAnother")}</Button>
        </>}
        <form aria-label={t("modelTestbench.recoverAria")} className="space-y-2 rounded border p-3 [&>button]:h-auto [&>button]:whitespace-normal" onSubmit={event => { event.preventDefault(); void recover(); }}>
          <label htmlFor="test-recovery-id" className="text-14 font-medium">{t("modelTestbench.recoveryId")}</label>
          <Input ref={recoveryInput} id="test-recovery-id" value={recoveryId} disabled={busy || attempt.current !== null}
            aria-invalid={recoveryInvalid} aria-describedby={recoveryInvalid ? "test-recovery-error test-recovery-hint" : "test-recovery-hint"}
            onBlur={() => setRecoveryTouched(!!recoveryId.trim())}
            onChange={event => { setRecoveryId(event.target.value); if (!event.target.value.trim()) setRecoveryTouched(false); }}
            placeholder={t("modelTestbench.recoveryPlaceholder")} />
          {recoveryInvalid && <p id="test-recovery-error" data-testid="err-test" role="alert" className="text-12 text-destructive">{t("modelTestbench.error.recovery")}</p>}
          <p id="test-recovery-hint" className="text-12 text-muted-foreground">{t("modelTestbench.recoveryHint")}</p>
          <Button type="submit" variant="primary" disabled={!orgId || !recoveryId.trim() || queryEdited || directoryLocked || !!orgError}>{t("modelTestbench.recover")}</Button>
        </form>
        {previous.length > 0 && (
          <section aria-label={t("modelTestbench.previous")} className="space-y-2">
            <h3 className="text-14 font-semibold">{t("modelTestbench.previous")}</h3>
            {historyError && <p role="alert" className="text-destructive">{t(historyError)}</p>}
            {previous.map(row => (
              <div key={`${row.orgId}:${row.testId}`} className="rounded border p-3 text-12">
                <p className="break-all">{row.testId}</p>
                <p className="break-all">{t("modelTestbench.orgIdentity", { orgId: row.orgId })}</p>
                <p>
                  {row.record ? t(states[row.record.state]) : t("modelTestbench.resultUnconfirmed")} ·{" "}
                  {row.record?.settlementState === "settled" ? t("modelTestbench.settled") : t("modelTestbench.reservationUnconfirmed")}
                </p>
                <Button variant="outline" disabled={busy} onClick={() => void refreshPrevious(row.testId, row.orgId)}>
                  {t("modelTestbench.queryPrevious", { id: row.testId.slice(0, 8) })}
                </Button>
              </div>
            ))}
          </section>
        )}
      </section>
    </div>
  </AdminScreen>;
}
function TestResult({ result }: { result: NonNullable<PlatformModelTestRecord["result"]> }) {
  const { t } = useI18n();
  if (result.kind === "text") return <pre className="whitespace-pre-wrap break-words rounded bg-muted p-3 text-14">{result.text}</pre>;
  if (result.kind === "image") return <div className="grid gap-2">{result.assets.map((asset, index) => <a key={index} href={asset.url} target="_blank" rel="noopener noreferrer" className="break-all text-14 underline hover:text-primary transition-colors">{t("modelTestbench.image", { index: index + 1, mime: asset.mimeType })}</a>)}</div>;
  if (result.kind === "audio") return <div className="space-y-2"><audio controls preload="none" src={result.asset.url} className="w-full" aria-label={t("modelTestbench.audioAria")} /><p>{t("modelTestbench.duration", { duration: result.durationMs === null ? t("modelTestbench.unknown") : t("modelTestbench.milliseconds", { duration: result.durationMs }) })}</p></div>;
  if (result.kind === "embedding") return <div><p>{t("modelTestbench.vectors", { count: result.vectorCount, dimensions: result.dimensions })}</p><pre className="whitespace-pre-wrap break-all text-12">{JSON.stringify(result.preview)}</pre></div>;
  return <ol className="space-y-1">{result.results.map(row => <li key={row.index}>{t("modelTestbench.score", { index: row.index + 1, score: row.score })}</li>)}</ol>;
}
