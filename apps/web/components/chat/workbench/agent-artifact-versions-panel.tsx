"use client";
import {readChatAgentRun as getAgentRun} from "@/lib/chat-workbench/read-chat-agent-run";
import * as React from "react";
import { useI18n } from "@/lib/i18n/provider";
import { FileText, Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { isTerminalRunStatus } from "@/lib/agent-run";
import { AgentArtifactPreview } from "@/components/chat/workbench/agent-artifact-preview";
import { continueAgentArtifact, listAgentArtifacts, type AgentArtifact } from "@/lib/chat-workbench/agent-artifacts";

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
  const [reload,setReload]=React.useState(0);
  const [drafts, setDrafts] = React.useState<Record<string, string>>({});
  const [submitting,setSubmitting]=React.useState(false),[activeRun,setActiveRun]=React.useState<string|null>(null);
  const [runNotice,setRunNotice]=React.useState<{readonly key:ArtifactRunNoticeKey}|null>(null);
  const requestRef=React.useRef<{signature:string;id:string}|null>(null);
  const latestOnRunStarted=React.useRef(onRunStarted);latestOnRunStarted.current=onRunStarted;
  const artifact=loadedThreadId===threadId?(artifacts.find(item=>item.artifactId===artifactId)??artifacts[0]):undefined;
  const selected=artifact?.versions.find(item=>item.version===version)??artifact?.versions.at(-1);
  const draftKey = artifact && selected ? JSON.stringify([artifact.artifactId, selected.version]) : "";
  const instruction = drafts[draftKey] ?? "";
  const latestOnCountChange=React.useRef(onCountChange);latestOnCountChange.current=onCountChange;
  const count=loading||error||loadedThreadId!==threadId?null:artifacts.length;
  React.useEffect(()=>{latestOnCountChange.current?.(count);},[count]);

  React.useEffect(()=>{setArtifacts([]);setLoadedThreadId(null);setArtifactId("");setVersion(null);setDrafts({});setActiveRun(null);setRunNotice(null);setSubmitting(false);requestRef.current=null;},[threadId]);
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
          if(run.status==="succeeded"){setRunNotice({key:"artifactVersions.succeeded"});setVersion(null);setDrafts({});requestRef.current=null;setReload(v=>v+1);}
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
      <Select data-testid="artifact-picker" className="w-full min-w-0" aria-label={t("artifactVersions.chooseArtifact", { name: artifact.name })} options={artifacts.map(item=>({value:item.artifactId,label:item.name}))} value={artifact.artifactId}
        onValueChange={id=>{setArtifactId(id);setVersion(null);}}/>
      <div className="flex min-w-0 items-center gap-2"><FileText className="h-4 w-4 shrink-0 text-muted-foreground"/>
        {/* TW-P1-4 的「版本」锚点。此前挂在上面那行 `<h3>成果与版本</h3>` 上——标题在
            就算「版本能力齐」。套在真正能切版本的这个选择器外层：没有版本可切时它整个
            不存在，锚点也就不该在。内层保留 `artifact-version-picker` 给既有两条测试。 */}
        <span className="flex min-w-0 flex-1" data-testid="chat-task-workbench-artifact-versions"><Select data-testid="artifact-version-picker" className="min-w-0 flex-1" aria-label={t("artifactVersions.chooseVersion", { version: selected.version })} options={[...artifact.versions].reverse().map(item=>({value:String(item.version),label:item.basedOnVersion?t("artifactVersions.basedVersion",{version:item.version,base:item.basedOnVersion}):t("artifactVersions.version",{version:item.version})}))}
          value={String(selected.version)} onValueChange={value=>setVersion(Number(value))}/></span></div>
      <AgentArtifactPreview key={draftKey} artifact={artifact} selected={selected} sessionToken={sessionToken} />
      {selected.changeNote.trim() && <details key={`note:${draftKey}`} className="rounded-control text-12 text-muted-foreground">
        <summary className="cursor-pointer rounded-control focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{t("artifactVersions.changeNote")}</summary>
        <p className="mt-1 whitespace-pre-wrap [overflow-wrap:anywhere]">{selected.changeNote}</p>
      </details>}
      {canEdit&&<div className="space-y-2"><Label htmlFor={inputId}>{t("artifactVersions.editLabel",{version:selected.version})}</Label>
        <Textarea id={inputId} data-testid="artifact-edit-instruction" value={instruction} onChange={event => {
            const value = event.target.value;
            setDrafts((current) => ({ ...current, [draftKey]: value }));
          }}
          placeholder={t("artifactVersions.editPlaceholder")} disabled={submitting||!!activeRun}/>
        <Button variant="primary" data-testid="artifact-continue" size="sm" onClick={()=>void submit()} disabled={!instruction.trim()||submitting||!!activeRun}>
          {submitting?<Loader2 className="h-4 w-4 animate-spin"/>:null}{t(submitting?"artifactVersions.submitting":"artifactVersions.generate")}</Button></div>}
    </>}
    {runNotice&&<p role="status" className="text-13 text-muted-foreground">{t(runNotice.key)}</p>}
  </section>;
}
