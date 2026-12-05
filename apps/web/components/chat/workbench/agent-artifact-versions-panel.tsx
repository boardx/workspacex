"use client";
import {readChatAgentRun as getAgentRun} from "@/lib/chat-workbench/read-chat-agent-run";
import * as React from "react";
import { useI18n } from "@/lib/i18n/provider";
import Image from "next/image";
import { Download, FileText, Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { isTerminalRunStatus } from "@/lib/agent-run";
import { ARTIFACT_DIFF_LINE_LIMIT, continueAgentArtifact, diffArtifactLines, fetchArtifactContent, isTextArtifact, listAgentArtifacts,
  type AgentArtifact } from "@/lib/chat-workbench/agent-artifacts";

const PREVIEW_BYTES=256*1024;
type ArtifactErrorKey = "artifactVersions.requestUnconfirmed" | "artifactVersions.loadFailed" | "artifactVersions.adjustInstructions" | "artifactVersions.progressFailed";
type ArtifactRunNoticeKey = "artifactVersions.accepted" | "artifactVersions.running" | "artifactVersions.paused" | "artifactVersions.awaitingPermission" | "artifactVersions.succeeded" | "artifactVersions.failed" | "artifactVersions.cancelled";
export interface AgentArtifactVersionsPanelProps {
  readonly threadId: string; readonly projectId?: string | null; readonly sessionToken?: string;
  readonly refreshKey?: string | number;
  readonly canEdit?: boolean;
  readonly onRunStarted?: (runId: string) => void;
  /** 嵌进「产物」页签的统一外壳时为 true：标题、刷新、空态由外壳统一画（见
   * `ChatArtifactsPanel` 的 `versions`），这里只画成果本身；没有成果时什么都不画。 */
  readonly embedded?: boolean;
  /** 成果条数；`null` = 还在读或读失败，外壳据此决定是否下"没有产物"的结论。 */
  readonly onCountChange?: (count: number | null) => void;
}
export function AgentArtifactVersionsPanel({threadId,projectId,sessionToken,refreshKey,onRunStarted,canEdit=false,embedded=false,onCountChange}:AgentArtifactVersionsPanelProps) {
  const { t } = useI18n();
  const [artifacts,setArtifacts]=React.useState<AgentArtifact[]>([]);
  const [loadedThreadId,setLoadedThreadId]=React.useState<string|null>(null);
  const inputId=React.useId();
  const currentThread=React.useRef(threadId);currentThread.current=threadId;
  const [artifactId,setArtifactId]=React.useState("");
  const [version,setVersion]=React.useState<number|null>(null);
  const [loading,setLoading]=React.useState(true),[error,setError]=React.useState<{readonly key:ArtifactErrorKey}|null>(null);
  const [reload,setReload]=React.useState(0),[instruction,setInstruction]=React.useState("");
  const [submitting,setSubmitting]=React.useState(false),[activeRun,setActiveRun]=React.useState<string|null>(null);
  const [runNotice,setRunNotice]=React.useState<{readonly key:ArtifactRunNoticeKey}|null>(null);
  const requestRef=React.useRef<{signature:string;id:string}|null>(null);
  const latestOnRunStarted=React.useRef(onRunStarted);latestOnRunStarted.current=onRunStarted;
  const artifact=loadedThreadId===threadId?(artifacts.find(item=>item.artifactId===artifactId)??artifacts[0]):undefined;
  const selected=artifact?.versions.find(item=>item.version===version)??artifact?.versions.at(-1);
  const latestOnCountChange=React.useRef(onCountChange);latestOnCountChange.current=onCountChange;
  const count=loading||error||loadedThreadId!==threadId?null:artifacts.length;
  React.useEffect(()=>{latestOnCountChange.current?.(count);},[count]);

  React.useEffect(()=>{setArtifacts([]);setLoadedThreadId(null);setArtifactId("");setVersion(null);setInstruction("");setActiveRun(null);setRunNotice(null);setSubmitting(false);requestRef.current=null;},[threadId]);
  React.useEffect(()=>{
    const abort=new AbortController();setLoading(true);setError(null);
    void listAgentArtifacts(threadId,projectId,sessionToken,abort.signal).then(values=>{if(!abort.signal.aborted){setArtifacts(values);setLoadedThreadId(threadId);}})
      .catch(()=>{if(!abort.signal.aborted)setError({key:"artifactVersions.loadFailed"});}).finally(()=>{if(!abort.signal.aborted)setLoading(false);});
    return()=>abort.abort();
  },[threadId,projectId,sessionToken,refreshKey,reload]);
  React.useEffect(()=>{
    if(!activeRun)return;
    const abort=new AbortController();let timer:ReturnType<typeof setTimeout>|undefined;
    const poll=async()=>{
      try{
        const run=await getAgentRun(activeRun,sessionToken,abort.signal);
        if(abort.signal.aborted)return;
        if(isTerminalRunStatus(run.status)){
          setActiveRun(null);
          if(run.status==="succeeded"){setRunNotice({key:"artifactVersions.succeeded"});setVersion(null);setInstruction("");requestRef.current=null;setReload(v=>v+1);}
          else {setRunNotice({key:run.status==="cancelled"?"artifactVersions.cancelled":"artifactVersions.failed"});setError({key:"artifactVersions.adjustInstructions"});requestRef.current=null;}
          return;
        }
        setRunNotice({key:run.status==="paused"?"artifactVersions.paused":run.status==="awaiting_tool_permission"?"artifactVersions.awaitingPermission":"artifactVersions.running"});
        timer=setTimeout(()=>void poll(),1500);
      }catch{if(!abort.signal.aborted)setError({key:"artifactVersions.progressFailed"});}
    };void poll();return()=>{abort.abort();if(timer)clearTimeout(timer);};
  },[activeRun,sessionToken,reload]);

  async function submit(){
    if(!canEdit||!artifact||!selected||!instruction.trim()||submitting||activeRun)return;
    const signature=JSON.stringify([artifact.artifactId,selected.version,instruction]);
    if(requestRef.current?.signature!==signature)requestRef.current={signature,id:crypto.randomUUID()};
    const submittedThread=threadId;
    setSubmitting(true);setError(null);
    try{
      const result=await continueAgentArtifact(artifact.artifactId,selected.version,instruction,requestRef.current.id,sessionToken);
      if(currentThread.current!==submittedThread)return;
      setActiveRun(result.runId);setRunNotice({key:"artifactVersions.accepted"});latestOnRunStarted.current?.(result.runId);
    }catch{if(currentThread.current===submittedThread)setError({key:"artifactVersions.requestUnconfirmed"});}
    finally{if(currentThread.current===submittedThread)setSubmitting(false);}
  }
  if(embedded&&!loading&&!error&&!artifacts.length&&!runNotice)return null;
  return <section className="min-w-0 space-y-3" aria-label={t("artifactVersions.title")} data-testid="agent-artifact-versions-panel">
    {!embedded&&<div className="flex items-center justify-between gap-2"><h3 className="text-13 font-medium">{t("artifactVersions.title")}</h3>
      <Button variant="ghost" size="sm" aria-label={t("artifactVersions.refreshProgress")} onClick={()=>setReload(v=>v+1)}><RefreshCw className="h-4 w-4"/></Button></div>}
    {loading&&!embedded&&<p role="status" data-testid="loading" className="flex items-center gap-2 text-13 text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin"/>{t("artifactVersions.loading")}</p>}
    {error&&<div role="alert" data-testid="err-artifacts" className="rounded-container border border-border p-3 text-13">{t(error.key)}<Button variant="ghost" size="sm" onClick={()=>setReload(v=>v+1)}>{t("artifactVersions.refresh")}</Button></div>}
    {!embedded&&!loading&&!artifacts.length&&!error&&<p data-testid="empty" className="rounded-container border border-dashed border-border p-4 text-13 text-muted-foreground">{t("artifactVersions.empty")}</p>}
    {artifact&&selected&&<>
      <Select data-testid="artifact-picker" className="w-full min-w-0" options={artifacts.map(item=>({value:item.artifactId,label:item.name}))} value={artifact.artifactId}
        onValueChange={id=>{setArtifactId(id);setVersion(null);}}/>
      <div className="flex min-w-0 items-center gap-2"><FileText className="h-4 w-4 shrink-0 text-muted-foreground"/>
        {/* TW-P1-4 的「版本」锚点。此前挂在上面那行 `<h3>成果与版本</h3>` 上——标题在
            就算「版本能力齐」。套在真正能切版本的这个选择器外层：没有版本可切时它整个
            不存在，锚点也就不该在。内层保留 `artifact-version-picker` 给既有两条测试。 */}
        <span className="flex min-w-0 flex-1" data-testid="chat-task-workbench-artifact-versions"><Select data-testid="artifact-version-picker" className="min-w-0 flex-1" options={[...artifact.versions].reverse().map(item=>({value:String(item.version),label:item.basedOnVersion?t("artifactVersions.basedVersion",{version:item.version,base:item.basedOnVersion}):t("artifactVersions.version",{version:item.version})}))}
          value={String(selected.version)} onValueChange={value=>setVersion(Number(value))}/></span></div>
      <ArtifactPreview key={`${artifact.artifactId}:${selected.version}`} artifact={artifact} version={selected.version} sessionToken={sessionToken}/>
      <p className="line-clamp-3 text-11 text-muted-foreground" title={selected.changeNote}>{selected.changeNote}</p>
      {canEdit&&<div className="space-y-2"><Label htmlFor={inputId}>{t("artifactVersions.editLabel",{version:selected.version})}</Label>
        <Textarea id={inputId} data-testid="artifact-edit-instruction" value={instruction} onChange={event=>setInstruction(event.target.value)}
          placeholder={t("artifactVersions.editPlaceholder")} disabled={submitting||!!activeRun}/>
        <Button variant="primary" data-testid="artifact-continue" size="sm" onClick={()=>void submit()} disabled={!instruction.trim()||submitting||!!activeRun}>
          {submitting?<Loader2 className="h-4 w-4 animate-spin"/>:null}{t(submitting?"artifactVersions.submitting":"artifactVersions.generate")}</Button></div>}
    </>}
    {runNotice&&<p role="status" className="text-13 text-muted-foreground">{t(runNotice.key)}</p>}
  </section>;
}

function ArtifactPreview({artifact,version,sessionToken}:{artifact:AgentArtifact;version:number;sessionToken?:string}) {
  const { t } = useI18n();
  const [blob,setBlob]=React.useState<Blob|null>(null),[url,setUrl]=React.useState<string|null>(null);
  const [text,setText]=React.useState<string|null>(null),[error,setError]=React.useState(false),[retry,setRetry]=React.useState(0);
  const compareAbort=React.useRef<AbortController|null>(null);
  React.useEffect(()=>()=>compareAbort.current?.abort(),[]);
  const [diff,setDiff]=React.useState<ReturnType<typeof diffArtifactLines>|null>(null),[diffBusy,setDiffBusy]=React.useState(false);
  const selected=artifact.versions.find(item=>item.version===version)!;
  const base=selected.basedOnVersion??artifact.versions.filter(item=>item.version<version).at(-1)?.version;
  React.useEffect(()=>{
    const abort=new AbortController();let objectUrl:string|null=null;setError(false);
    void fetchArtifactContent(artifact.artifactId,version,sessionToken,abort.signal).then(async value=>{
      if(abort.signal.aborted)return;setBlob(value);objectUrl=URL.createObjectURL(value);setUrl(objectUrl);
      if(isTextArtifact(artifact.name)){const valueText=await value.slice(0,PREVIEW_BYTES).text();if(!abort.signal.aborted)setText(valueText);}
    }).catch(()=>{if(!abort.signal.aborted)setError(true);});
    return()=>{abort.abort();if(objectUrl)URL.revokeObjectURL(objectUrl);};
  },[artifact.artifactId,artifact.name,version,sessionToken,retry]);
  async function compare(){
    if(!base||text===null)return;setDiffBusy(true);
    compareAbort.current?.abort();const abort=new AbortController();compareAbort.current=abort;
    try{
      const prior=await fetchArtifactContent(artifact.artifactId,base,sessionToken,abort.signal);
      const priorText=await prior.slice(0,PREVIEW_BYTES).text();
      if(!abort.signal.aborted){const result=diffArtifactLines(priorText,text);setDiff({...result,truncated:result.truncated||prior.size>PREVIEW_BYTES||!!blob&&blob.size>PREVIEW_BYTES});}
    }catch{if(!abort.signal.aborted)setError(true);}finally{if(!abort.signal.aborted)setDiffBusy(false);}
  }
  if(error)return <div role="alert" className="text-13">{t("artifactVersions.previewFailed")}<Button variant="ghost" size="sm" onClick={()=>setRetry(v=>v+1)}>{t("artifactVersions.retryPreview")}</Button></div>;
  if(!url)return <p role="status" className="text-13 text-muted-foreground">{t("artifactVersions.loadingVersion")}</p>;
  return <div className="space-y-2">
    <div className="flex flex-wrap gap-2"><Button data-testid="chat-task-workbench-artifact-export" variant="outline" size="sm" onClick={()=>{const anchor=document.createElement("a");anchor.href=url;anchor.download=artifact.name;anchor.click();}}><Download className="h-4 w-4"/>{t("artifactVersions.download")}</Button>
      {isTextArtifact(artifact.name)&&base&&<Button variant="ghost" size="sm" disabled={diffBusy} onClick={()=>void compare()}>{t("artifactVersions.compare",{version:base})}</Button>}</div>
    {diff?<div data-testid="artifact-text-diff" className="max-h-64 overflow-auto rounded-container border border-border p-3 font-mono text-11">
      {diff.lines.map((line,index)=><div key={index} className="whitespace-pre-wrap break-all" aria-label={t(line.kind==="added"?"artifactVersions.added":line.kind==="removed"?"artifactVersions.removed":"artifactVersions.unchanged")}>{line.kind==="added"?"+ ":line.kind==="removed"?"− ":"  "}{line.text}</div>)}
      {diff.truncated&&<p className="font-sans text-muted-foreground">{t("artifactVersions.comparisonLimit",{lines:ARTIFACT_DIFF_LINE_LIMIT,kib:PREVIEW_BYTES/1024})}</p>}</div>
      :text!==null?<pre className="max-h-64 overflow-auto whitespace-pre-wrap [overflow-wrap:anywhere] rounded-container border border-border p-3 text-11">{text}</pre>
      :artifact.kind==="png"?<Image unoptimized src={url} width={1024} height={768} alt={t("artifactVersions.mediaTitle",{name:artifact.name,version})} className="max-h-64 w-full rounded-container object-contain"/>
      :artifact.kind==="pdf"?<iframe src={url} title={t("artifactVersions.mediaTitle",{name:artifact.name,version})} className="h-64 w-full rounded-container border border-border"/>
      :<p className="rounded-container border border-border p-3 text-13 text-muted-foreground">{t("artifactVersions.unsupported")}</p>}
    {blob&&blob.size>PREVIEW_BYTES&&isTextArtifact(artifact.name)&&<p className="text-11 text-muted-foreground">{t("artifactVersions.previewLimit",{kib:PREVIEW_BYTES/1024})}</p>}
  </div>;
}
