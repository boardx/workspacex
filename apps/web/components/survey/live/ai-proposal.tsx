'use client';
import { WorkflowActionBar, WorkflowActionButton } from '@/components/research-studio/research-workflow-actions';
import * as React from 'react';
import { ImportReviewDialog, type ImportProgress } from "./import-review-dialog";
import { ImportLocal, type ImportMode } from "./import-local";
import type { SurveyCreationDraft } from "@/lib/survey/creation-draft";
import { Paperclip, FileText, X } from 'lucide-react';
import { InterviewVoiceInput } from '@/components/itv/interview-voice-input';
import { getStoredSessionToken } from '@/lib/api-client';
import { Button } from '@/components/ui/button';
import { SURVEY_PROPOSAL_FILE_MAX_BYTES,SURVEY_PROPOSAL_TEXT_MAX_CHARS,SurveyMarkdownProposalSchema,type SurveyMarkdownProposal } from '@repo/contracts/survey-markdown-proposal';
import { guestAwareSurveyRequest as surveyRequest } from '@/lib/survey-guest-runtime';
import { listPersonalTranscriptions,type PersonalTranscriptionSummary } from '@/lib/live-personal-transcriptions';
import { useI18n } from '@/lib/i18n/provider';
import { displaySurveyMessage, surveyErrorMessage, type SurveyDisplayMessage } from '@/lib/survey/display-message';
export function SurveyAiProposal({
  locked, onApply, storageKey, initialText = "", destination, progress, storageUnavailable = false, onRestart,
}: {
  destination?: SurveyCreationDraft;
  progress?: ImportProgress;
  onRestart?: () => void;
  storageUnavailable?: boolean;
  locked: boolean;
  onApply: (markdown: string) => void | Promise<void>;
  storageKey?: string;
  initialText?: string;
}) {
  const { t, locale } = useI18n();
  const [text,setText]=React.useState(initialText);const [busy,setBusy]=React.useState(false);const [error,setError]=React.useState<SurveyDisplayMessage|null>(null);
  const [proposal,setProposal]=React.useState<SurveyMarkdownProposal|null>(null);const [markdown,setMarkdown]=React.useState('');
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
  const overLimit=text.trim().length>SURVEY_PROPOSAL_TEXT_MAX_CHARS;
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
        setProposal(valid.data);
        setMarkdown(typeof value.markdown === "string" ? value.markdown : valid.data.markdown);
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
          text: remember || !destination ? text : undefined, markdown, reviewing, remember, reselect,
          proposal: { ...proposal, source: { kind: proposal.source.kind, sha256: proposal.source.sha256 } },
        }));
      } else if (remember) {
        window.sessionStorage.setItem(storageKey, JSON.stringify({ text, remember, reselect }));
      } else {
        window.sessionStorage.removeItem(storageKey);
      }
    } catch { setStorageFailed(true); }
  }, [storageKey, restored, remember, reselect, text, markdown, proposal, reviewing, destination]);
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
    const version=++fileRevision.current;setFile(null);setError(null);setReading(false);setTranscriptionId('');setRecordingName('');
    if(!selected)return;
    if(selected.size>SURVEY_PROPOSAL_FILE_MAX_BYTES){setError({key:'survey.import.fileTooLarge',params:{max:SURVEY_PROPOSAL_FILE_MAX_BYTES/1024}});return;}
    setReading(true);const reader=new FileReader();reader.onload=()=>{if(version!==fileRevision.current)return;setReading(false);
      const result=String(reader.result);setRestoredSource(false);setFile({name:selected.name,base64:result.slice(result.indexOf(',')+1)});setTranscriptionId('');};
    reader.onerror=()=>{if(version===fileRevision.current){setReading(false);setError({key:'survey.import.readFailed'});}};reader.readAsDataURL(selected);
  }
  const revision=React.useRef(0);const abort=React.useRef<AbortController|null>(null);
  function cancel(){revision.current++;abort.current?.abort();setBusy(false);}
  React.useEffect(()=>()=>{revision.current++;fileRevision.current++;abort.current?.abort();},[]);
  async function generate(){
    if(voiceBusy||reading||busy||overLimit)return;
    const id=++revision.current;abort.current?.abort();const controller=new AbortController();abort.current=controller;setBusy(true);setError(null);
    try{const result=await surveyRequest('/surveys/markdown-proposals',{method:'POST',body:{text,...(transcriptionId?{transcriptionId}: {}),...(file?{file}: {})},signal:controller.signal},SurveyMarkdownProposalSchema);
      if(id!==revision.current||controller.signal.aborted)return;setProposal(result);setLocalSource('');setMarkdown(result.markdown);setReviewing(true);
    }catch{if(id===revision.current&&!controller.signal.aborted)setError({key:'survey.import.generateFailed'});}
    finally{if(id===revision.current)setBusy(false);}
  }
  async function apply() {
    if (applyingRef.current) return;
    applyingRef.current = true;
    setApplying(true);
    setError(null);
    try {
      await onApply(markdown);
      completed.current = true;
      setReviewing(false);
      setProposal(null);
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
      <div role="group" aria-label={t("survey.import.mode")} className="flex flex-wrap gap-2">
        {(["ai", "table", "direct"] as const).map(key => <Button key={key} type="button"
          variant={mode === key ? "secondary" : "outline"} aria-pressed={mode === key} disabled={disabled}
          onClick={() => { setMode(key); setError(null); }}>
          {t(key === "ai" ? "survey.import.aiMode" : key === "table" ? "survey.import.table" : "survey.import.direct")}
        </Button>)}
      </div>
      <ImportLocal mode={mode} title={destination.name} onReview={source => {
        setProposal(null); setLocalSource(source); setMarkdown(source); setError(null); setReviewing(true);
      }} />
    </>}
    {(proposal || localSource) && !reviewing && !completedSave && <Button type="button" variant="outline" disabled={disabled}
      onClick={() => { setReviewing(true); setError(null); }}>{t("survey.import.resume")}</Button>}
    {cannotStore && !reviewing && <p role="status" className="text-13">{t("survey.import.storageFailed")}</p>}
    <div hidden={mode !== "ai" || completedSave} className="space-y-4">
    <div className="space-y-3">
      <h2 className="text-20 font-semibold">{t("survey.import.prompt")}</h2>
      <div role="group" aria-label={t("survey.import.inputGroup")} data-testid="survey-intake-composer" className="rounded-lg border border-border bg-background focus-within:border-ring focus-within:ring-1 focus-within:ring-inset focus-within:ring-ring">
        <textarea aria-label={t("survey.import.requirements")} maxLength={SURVEY_PROPOSAL_TEXT_MAX_CHARS} disabled={busy||voiceBusy} value={displayedText} onChange={event=>setText(event.target.value)} className="min-h-56 w-full resize-y rounded-t-lg border-0 bg-transparent p-4 text-14 leading-relaxed outline-none focus-visible:ring-0 focus-visible:ring-offset-0 sm:min-h-60" placeholder={t("survey.import.placeholder")}/>
        <div className="flex flex-wrap items-start gap-2 px-3 pb-3">
          <input ref={fileInput} aria-label={t("survey.import.upload")} type="file" accept=".md,.markdown,.txt,.pdf,.docx" disabled={busy||voiceBusy} onChange={event=>{const selected=event.currentTarget.files?.[0];event.currentTarget.value='';upload(selected);}} className="sr-only" tabIndex={-1}/>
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
          <span className="ml-auto self-center whitespace-nowrap px-1 text-12 text-muted-foreground" aria-label={t("survey.import.characterCount")}>{displayedText.trim().length.toLocaleString(locale)} / {SURVEY_PROPOSAL_TEXT_MAX_CHARS.toLocaleString(locale)}</span>
        </div>
        {recordings && <section aria-label={t("survey.import.recordings")} className="flex flex-wrap gap-2 border-t border-border p-3">
          {recordings.map(item => <Button key={item.sessionId} className="h-auto min-h-9 max-w-full whitespace-normal break-all text-left" variant="outline" disabled={busy || voiceBusy || reading || loadingRecordings} onClick={() => {
            setRestoredSource(false);setTranscriptionId(item.sessionId); setRecordingName(item.name); setFile(null); fileRevision.current++; setRecordings(null); setRecordingCursor(null);
          }}>{item.name}</Button>)}
          {!recordings.length && !recordingCursor && <p className="text-13 text-muted-foreground">{t("survey.import.noRecordings")}</p>}
          {recordingCursor && <Button variant="outline" disabled={busy || voiceBusy || reading || loadingRecordings} onClick={() => void chooseRecording(recordingCursor)}>{t("survey.import.moreRecordings")}</Button>}
        </section>}
      </div>
      {overLimit&&<p role="alert" className="mt-3 text-13 text-destructive">{t("survey.import.tooLong",{max:SURVEY_PROPOSAL_TEXT_MAX_CHARS,count:text.trim().length})}</p>}
      {storageKey && destination && <label className="flex items-center gap-2 text-13 text-muted-foreground">
        <input type="checkbox" checked={remember} onChange={event => setRemember(event.target.checked)} />
        {t("survey.import.remember")}
      </label>}
      {restoredSource && <p role="status" className="text-13">{t("survey.import.reselect")}</p>}
    </div>
    <WorkflowActionBar placement="footer">{busy?<WorkflowActionButton variant="outline" onClick={cancel}>{t("survey.import.cancel")}</WorkflowActionButton>:null}<WorkflowActionButton variant="primary" disabled={busy||reading||voiceBusy||overLimit||(!text.trim()&&!transcriptionId&&!file)} onClick={()=>void generate()}>{t(busy?'survey.import.generating':'survey.import.generate')}</WorkflowActionButton></WorkflowActionBar>
    </div>
    {reviewing && <ImportReviewDialog proposal={proposal} destination={destination} original={proposal?.markdown ?? localSource}
      markdown={markdown} onChange={setMarkdown} progress={progress} applying={applying} storageFailed={cannotStore}
      error={error && progress !== "changed" ? displaySurveyMessage(error, t, locale) : undefined} onApply={() => void apply()}
      onClose={() => { setReviewing(false); setError(null); }} />}
  </section>;
}
