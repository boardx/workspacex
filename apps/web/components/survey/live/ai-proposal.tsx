'use client';
import { WorkflowActionBar, WorkflowActionButton } from '@/components/research-studio/research-workflow-actions';
import * as React from 'react';
import { ImportReviewDialog, type ImportProgress } from "./import-review-dialog";
import { ImportLocal, type ImportMode } from "./import-local";
import type { SurveyCreationDraft } from "@/lib/survey/creation-draft";
import { ProposalExamples, revisionText, sendOnShortcut, type ProposalVersion } from "./proposal-iterations";
import { Paperclip, FileText, Sparkles, X } from 'lucide-react';
import { InterviewVoiceInput } from '@/components/itv/interview-voice-input';
import { getStoredSessionToken } from '@/lib/api-client';
import { Button } from '@/components/ui/button';
import { SURVEY_PROPOSAL_FILE_MAX_BYTES,SURVEY_PROPOSAL_TEXT_MAX_CHARS,SurveyMarkdownProposalSchema } from '@repo/contracts/survey-markdown-proposal';
import { guestAwareSurveyRequest as surveyRequest } from '@/lib/survey-guest-runtime';
import { listPersonalTranscriptions,type PersonalTranscriptionSummary } from '@/lib/live-personal-transcriptions';
import { useI18n } from '@/lib/i18n/provider';
import { displaySurveyMessage, surveyErrorMessage, type SurveyDisplayMessage } from '@/lib/survey/display-message';

const fileExtensions = [".md", ".markdown", ".txt", ".pdf", ".docx"];

export function SurveyAiProposal({
  locked, onApply, storageKey, currentDesign, initialText = "", destination, progress, storageUnavailable = false, onRestart,
}: {
  destination?: SurveyCreationDraft;
  progress?: ImportProgress;
  onRestart?: () => void;
  storageUnavailable?: boolean;
  locked: boolean;
  onApply: (markdown: string) => void | Promise<void>;
  storageKey?: string;
  initialText?: string;
  currentDesign?: string;
}) {
  const { t, locale } = useI18n();
  const [text,setText]=React.useState(initialText);const [busy,setBusy]=React.useState(false);const [error,setError]=React.useState<SurveyDisplayMessage|null>(null);
  const input = React.useRef<HTMLTextAreaElement>(null);
  const [useDesign, setUseDesign] = React.useState(false);
  const [versions, setVersions] = React.useState<ProposalVersion[]>([]);
  const [selected, setSelected] = React.useState(1);
  const [localMarkdown, setLocalMarkdown] = React.useState("");
  const active = versions.find(version => version.number === selected);
  const proposal = active?.proposal ?? null;
  const markdown = active?.markdown ?? localMarkdown;
  function setMarkdown(value: string) {
    if (!active) setLocalMarkdown(value);
    else setVersions(current => current.map(item => item.number === selected ? { ...item, markdown: value } : item));
  }
  const [mode, setMode] = React.useState<ImportMode>("ai");
  const [localSource, setLocalSource] = React.useState("");
  const [reviewing, setReviewing] = React.useState(false);
  const [remember, setRemember] = React.useState(false);
  const [restoredSource, setRestoredSource] = React.useState(false);
  const [storageFailed, setStorageFailed] = React.useState(false);
  const [restored, setRestored] = React.useState(false);
  const completed = React.useRef(false);
  const applyingRef = React.useRef(false);
  const [transcriptionId,setTranscriptionId]=React.useState('');
  const [file,setFile]=React.useState<{name:string;base64:string}|null>(null);
  const [reading,setReading]=React.useState(false);
  const [recordings,setRecordings]=React.useState<PersonalTranscriptionSummary[]|null>(null);
  const [recordingCursor, setRecordingCursor] = React.useState<string | null>(null);
  const [loadingRecordings,setLoadingRecordings]=React.useState(false);
  const [recordingName,setRecordingName]=React.useState('');
  const [applying,setApplying]=React.useState(false);
  const fileInput=React.useRef<HTMLInputElement>(null);
  const [sessionToken,setSessionToken]=React.useState('');
  const [voicePreview,setVoicePreview]=React.useState('');
  const [voiceBusy,setVoiceBusy]=React.useState(false);
  React.useEffect(()=>{setSessionToken(getStoredSessionToken()??'');},[]);
  const appendVoice=React.useCallback((confirmed:string)=>{
    setVoicePreview('');
    setText(current=>[current,confirmed].filter(Boolean).join('\n\n'));
  },[]);
  const displayedText=[text,voicePreview].filter(Boolean).join('\n\n');
  const initialRequest = currentDesign && useDesign ? revisionText(currentDesign, text, locale === "en") : text;
  const requestLength = voicePreview
    ? (currentDesign && useDesign ? revisionText(currentDesign, displayedText, locale === "en") : displayedText).trim().length
    : initialRequest.trim().length;
  const overLimit = initialRequest.trim().length > SURVEY_PROPOSAL_TEXT_MAX_CHARS;
  React.useEffect(() => {
    if (!storageKey) return;
    try {
      const saved = window.sessionStorage.getItem(storageKey);
      if (!saved) return;
      const value = JSON.parse(saved);
      if (typeof value?.text === "string") setText(value.text);
      setRemember(value?.remember === true);
      setRestoredSource(value?.reselect === true);
      const valid = SurveyMarkdownProposalSchema.safeParse(value?.proposal);
      if (valid.success) {
        const number = Number.isSafeInteger(value.version) && value.version > 0 ? value.version : 1;
        setSelected(number);
        setVersions([{
          number, proposal: valid.data, request: "",
          markdown: typeof value.markdown === "string" ? value.markdown : valid.data.markdown,
        }]);
        setReviewing(value.reviewing !== false);
      }
    } catch { setStorageFailed(true); }
    finally { setRestored(true); }
  }, [storageKey]);
  const reselect = !!file || !!transcriptionId || restoredSource;
  React.useEffect(() => {
    if (!storageKey || !restored || completed.current) return;
    try {
      // Local imports, audio and uploaded bytes never enter browser storage.
      if (proposal) {
        window.sessionStorage.setItem(storageKey, JSON.stringify({
          text: remember || !destination ? text : undefined, version: selected, markdown, reviewing, remember, reselect,
          proposal: { ...proposal, source: { kind: proposal.source.kind, sha256: proposal.source.sha256 } },
        }));
      } else if (remember) {
        window.sessionStorage.setItem(storageKey, JSON.stringify({ text, remember, reselect }));
      } else {
        window.sessionStorage.removeItem(storageKey);
      }
    } catch { setStorageFailed(true); }
  }, [storageKey, restored, remember, reselect, text, markdown, proposal, selected, reviewing, destination]);
  async function chooseRecording(cursor?: string) {
    if (!cursor && recordings) { setRecordings(null); setRecordingCursor(null); return; }
    const id = revision.current;
    setError(null);
    setLoadingRecordings(true);
    try {
      const page = await listPersonalTranscriptions(cursor ? { cursor } : {});
      if (id !== revision.current) return;
      const available = page.items.filter(item => item.status === 'idle');
      setRecordings(current => {
        if (!cursor || !current) return available;
        const existing = new Set(current.map(item => item.sessionId));
        return [...current, ...available.filter(item => !existing.has(item.sessionId))];
      });
      setRecordingCursor(page.nextCursor === cursor ? null : page.nextCursor);
    } catch {
      if (id === revision.current) setError({key:'survey.import.loadRecordingsFailed'});
    } finally { setLoadingRecordings(false); }
  }
  const fileRevision=React.useRef(0);
  function upload(selected:File|undefined){
    if(!selected)return;
    const version = ++fileRevision.current;
    setError(null);
    setReading(false);
    if(selected.size>SURVEY_PROPOSAL_FILE_MAX_BYTES){setError({key:'survey.import.fileTooLarge',params:{max:SURVEY_PROPOSAL_FILE_MAX_BYTES/1024}});return;}
    if (!selected.size) { setError({ key: "survey.import.readFailed" }); return; }
    if (!fileExtensions.some(suffix => selected.name.toLowerCase().endsWith(suffix))) {
      setError({ key: "survey.import.fileTypes", params: { max: SURVEY_PROPOSAL_FILE_MAX_BYTES / 1024 } });
      return;
    }
    // A cancelled or failed replacement leaves the prior source intact.
    setReading(true);const reader=new FileReader();reader.onload=()=>{if(version!==fileRevision.current)return;setReading(false);
      const result=String(reader.result);setRestoredSource(false);setFile({name:selected.name,base64:result.slice(result.indexOf(',')+1)});setTranscriptionId('');setRecordingName('');};
    reader.onerror=()=>{if(version===fileRevision.current){setReading(false);setError({key:'survey.import.readFailed'});}};reader.readAsDataURL(selected);
  }
  const revision=React.useRef(0);const abort=React.useRef<AbortController|null>(null);
  function cancel(){revision.current++;abort.current?.abort();setBusy(false);}
  React.useEffect(()=>()=>{revision.current++;fileRevision.current++;abort.current?.abort();},[]);
  async function generate(change?: string) {
    if (voiceBusy || reading || busy || applyingRef.current) return;
    const base = change ? active : undefined;
    const body = base && change
      ? { text: revisionText(base.markdown, change, locale === "en") }
      : { text: initialRequest, ...(transcriptionId ? { transcriptionId } : {}), ...(file ? { file } : {}) };
    if (body.text.trim().length > SURVEY_PROPOSAL_TEXT_MAX_CHARS) return;
    const id = ++revision.current;
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    setBusy(true);
    setError(null);
    try {
      const result = await surveyRequest("/surveys/markdown-proposals", {
        method: "POST", body, signal: controller.signal,
      }, SurveyMarkdownProposalSchema);
      if (id !== revision.current || controller.signal.aborted) return;
      // Keep the last twenty proposals in memory. Only the selected draft is recoverable.
      const number = (versions.at(-1)?.number ?? 0) + 1;
      const history = versions.slice(-19).map(version =>
        version === base ? { ...version, pendingChange: "" } : version);
      setVersions([...history, {
        number, proposal: result, markdown: result.markdown, request: change ?? text,
        basedOn: base?.number, baseMarkdown: base?.markdown,
      }]);
      setSelected(number);
      setLocalSource("");
      setReviewing(true);
    } catch {
      if (id === revision.current && !controller.signal.aborted) setError({ key: "survey.import.generateFailed" });
    } finally {
      if (id === revision.current) setBusy(false);
    }
  }
  async function apply() {
    if (applyingRef.current || busy) return;
    applyingRef.current = true;
    setApplying(true);
    setError(null);
    try {
      await onApply(markdown);
      completed.current = true;
      setReviewing(false);
      setVersions([]);
      setLocalSource("");
    } catch (cause) {
      setError(surveyErrorMessage(cause, "survey.import.applyFailed"));
    } finally {
      applyingRef.current = false;
      setApplying(false);
    }
  }
  if (locked) return null;
  const disabled = busy || voiceBusy || reading || applying;
  const canGenerate = !disabled && !overLimit && !!(text.trim() || transcriptionId || file);
  const completedSave = progress === "saved" || progress === "changed";
  const cannotStore = storageFailed || storageUnavailable;
  return <section aria-label={t("survey.import.section")} className="min-w-0 space-y-4">
    {progress && !reviewing && <div className="flex flex-wrap items-center gap-2 text-13">
      <p role="status">{t(`survey.import.${progress}`)}</p>
      {onRestart && <Button variant="outline" disabled={disabled} onClick={() => { setError(null); onRestart(); }}>
        {t("survey.import.restart")}
      </Button>}
      {progress === "saved" && <Button disabled={disabled} onClick={() => void apply()}>{t("survey.import.relink")}</Button>}
    </div>}
    {!reviewing && error && <p role="alert" className="text-13 text-destructive">{displaySurveyMessage(error, t, locale)}</p>}
    {destination && !completedSave && <>
      <div role="group" aria-label={t("survey.import.mode")} className="flex flex-wrap justify-center gap-2">
        {(["ai", "table", "direct"] as const).map(key => <Button key={key} type="button"
          variant={mode === key ? "secondary" : "outline"} aria-pressed={mode === key} disabled={disabled}
          onClick={() => { setMode(key); setError(null); }}>
          {t(key === "ai" ? "survey.import.aiMode" : key === "table" ? "survey.import.table" : "survey.import.direct")}
        </Button>)}
      </div>
      <ImportLocal mode={mode} title={destination.name} onReview={source => {
        setVersions([]); setLocalSource(source); setLocalMarkdown(source); setError(null); setReviewing(true);
      }} />
    </>}
    {(proposal || localSource) && !reviewing && !completedSave && <Button type="button" variant="outline" disabled={disabled}
      onClick={() => { setReviewing(true); setError(null); }}>{t("survey.import.resume")}</Button>}
    {cannotStore && !reviewing && <p role="status" className="text-13">{t("survey.import.storageFailed")}</p>}
    <div hidden={mode !== "ai" || completedSave} className="mx-auto max-w-3xl space-y-4">
    <div className="space-y-3">
      <header className="space-y-2 pb-2 text-center">
        <span className="mx-auto grid size-12 place-items-center rounded-container border border-border bg-accent text-primary">
          <Sparkles aria-hidden className="size-6" />
        </span>
        <h2 className="text-24 font-semibold">{t("survey.import.prompt")}</h2>
        <p className="text-13 text-muted-foreground">{locale === "en"
          ? "Describe your goal, then refine the questions with AI before applying a draft."
          : "先描述调研目标，看到初稿后再与 AI 逐轮调整题目。"}</p>
      </header>
      {currentDesign && <label className="flex items-center gap-2 text-13">
        <input type="checkbox" disabled={disabled} checked={useDesign} onChange={event => setUseDesign(event.target.checked)}/>
        {locale === "en" ? "Include the current questionnaire in this AI request" : "基于当前问卷修改（将问卷内容一并发给 AI）"}
      </label>}
      <div role="group" aria-label={t("survey.import.inputGroup")} data-testid="survey-intake-composer" className="rounded-container border border-border bg-card shadow-sm focus-within:border-ring focus-within:ring-1 focus-within:ring-inset focus-within:ring-ring">
        <textarea ref={input} aria-label={t("survey.import.requirements")} maxLength={SURVEY_PROPOSAL_TEXT_MAX_CHARS}
          disabled={busy||voiceBusy} value={displayedText} onChange={event=>setText(event.target.value)}
          aria-keyshortcuts="Control+Enter Meta+Enter"
          onKeyDown={event => sendOnShortcut(event, () => { if (canGenerate && !reviewing) void generate(); })}
          className="min-h-36 w-full resize-y rounded-t-lg border-0 bg-transparent p-4 text-14 leading-relaxed outline-none focus-visible:ring-0 focus-visible:ring-offset-0 sm:min-h-44" placeholder={t("survey.import.placeholder")}/>
        <div className="flex flex-wrap items-start gap-2 px-3 pb-3">
          <input ref={fileInput} aria-label={t("survey.import.upload")} type="file" accept={fileExtensions.join(",")} disabled={busy||voiceBusy} onChange={event=>{const selected=event.currentTarget.files?.[0];event.currentTarget.value='';upload(selected);}} className="sr-only" tabIndex={-1}/>
          <Button variant="outline" disabled={busy||reading||voiceBusy} title={t("survey.import.fileTypes",{max:SURVEY_PROPOSAL_FILE_MAX_BYTES/1024})} onClick={()=>fileInput.current?.click()}><Paperclip className="mr-2 size-4" aria-hidden/>{t("survey.import.addFile")}</Button>
          <InterviewVoiceInput compact sessionToken={sessionToken} disabled={busy||reading||applying} onPreview={setVoicePreview} onAppend={appendVoice} onBusyChange={setVoiceBusy}/>
          <Button variant="outline" aria-expanded={!!recordings} disabled={busy||reading||voiceBusy||loadingRecordings} onClick={()=>void chooseRecording()}>{t("survey.import.chooseRecording")}</Button>
          {loadingRecordings && <span role="status" className="self-center text-12 text-muted-foreground">{t("survey.import.loadingRecordings")}</span>}
          {reading&&<span role="status" className="self-center text-12 text-muted-foreground">{t("survey.import.reading")}</span>}
          {file&&<span className="inline-flex min-w-0 max-w-full items-center gap-2 rounded-md bg-muted px-3 py-2 text-13"><FileText className="size-4 shrink-0" aria-hidden/><span className="truncate">{file.name}</span><button type="button" aria-label={t("survey.import.removeFile",{name:file.name})} disabled={busy||reading||voiceBusy} onClick={()=>{fileRevision.current++;setFile(null);if(fileInput.current)fileInput.current.value='';}} className="rounded-sm p-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><X className="size-4" aria-hidden/></button></span>}
          {recordingName&&<span className="inline-flex min-w-0 max-w-full items-center gap-2 rounded-md bg-muted px-3 py-2 text-13">
            <span className="truncate" title={recordingName}>{recordingName}</span>
            <button type="button" aria-label={t("survey.import.removeRecording",{name:recordingName})} disabled={busy||reading||voiceBusy} onClick={()=>{setTranscriptionId('');setRecordingName('');}} className="shrink-0 rounded-sm p-1 focus-visible:ring-2 focus-visible:ring-ring"><X className="size-4" aria-hidden/></button>
          </span>}
          <span className="ml-auto self-center whitespace-nowrap px-1 text-12 text-muted-foreground" aria-label={t("survey.import.characterCount")}>{requestLength.toLocaleString(locale)} / {SURVEY_PROPOSAL_TEXT_MAX_CHARS.toLocaleString(locale)}</span>
        </div>
        {recordings && <section aria-label={t("survey.import.recordings")} className="flex flex-wrap gap-2 border-t border-border p-3">
          {recordings.map(item => <Button key={item.sessionId} className="h-auto min-h-9 max-w-full whitespace-normal break-all text-left" variant="outline" disabled={busy || voiceBusy || reading || loadingRecordings} onClick={() => {
            setRestoredSource(false);setTranscriptionId(item.sessionId); setRecordingName(item.name); setFile(null); fileRevision.current++; setRecordings(null); setRecordingCursor(null);
          }}>{item.name}</Button>)}
          {!recordings.length && !recordingCursor && <p className="text-13 text-muted-foreground">{t("survey.import.noRecordings")}</p>}
          {recordingCursor && <Button variant="outline" disabled={busy || voiceBusy || reading || loadingRecordings} onClick={() => void chooseRecording(recordingCursor)}>{t("survey.import.moreRecordings")}</Button>}
        </section>}
      </div>
      {overLimit&&<p role="alert" className="mt-3 text-13 text-destructive">{t("survey.import.tooLong",{max:SURVEY_PROPOSAL_TEXT_MAX_CHARS,count:initialRequest.trim().length})}</p>}
      {storageKey && destination && <label className="flex items-center gap-2 text-13 text-muted-foreground">
        <input type="checkbox" checked={remember} onChange={event => setRemember(event.target.checked)} />
        {t("survey.import.remember")}
      </label>}
      {restoredSource && <p role="status" className="text-13">{t("survey.import.reselect")}</p>}
    </div>
    <WorkflowActionBar placement="footer">{busy?<WorkflowActionButton variant="outline" onClick={cancel}>{t("survey.import.cancel")}</WorkflowActionButton>:null}<WorkflowActionButton variant="primary" disabled={!canGenerate} onClick={()=>void generate()}>{t(busy?'survey.import.generating':'survey.import.generate')}</WorkflowActionButton></WorkflowActionBar>
    {!disabled && !displayedText && !file && !transcriptionId && !useDesign &&
      <ProposalExamples onSelect={value => { setText(value); input.current?.focus(); }}/>}
    </div>
    {reviewing && <ImportReviewDialog proposal={proposal}
      iterations={active && !completedSave ? {
        versions, active, busy, cancel, onRevise: change => void generate(change),
        onChangeRequest: pendingChange => setVersions(current => current.map(item =>
          item.number === selected ? { ...item, pendingChange } : item)),
        onSelect: number => { setSelected(number); setError(null); },
      } : undefined} destination={destination} original={proposal?.markdown ?? localSource}
      markdown={markdown} onChange={setMarkdown} progress={progress} applying={applying} storageFailed={cannotStore}
      error={error && progress !== "changed" ? displaySurveyMessage(error, t, locale) : undefined} onApply={() => void apply()}
      onClose={() => { if (busy) cancel(); setReviewing(false); setError(null); }} />}
  </section>;
}
