'use client';
import {useSession} from '@/components/session/session-provider';
import {useState} from 'react';
import {useRouter} from 'next/navigation';
import {operations,PrdRevisionInput} from '@repo/contracts/work-content';
import {workflowRuntime} from '@repo/contracts/workflow-runtime';
import {apiRequest,ApiError} from '@/lib/api-client';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {Textarea} from '@/components/ui/textarea';
import {workflowErrorCode,type WorkflowInstanceOutput} from '@/lib/workflow-runtime-api';
export function PrdRevisionEditor({instanceId,agentId,ownerUserId,output}:{instanceId:string;agentId:string;ownerUserId:string;output:WorkflowInstanceOutput}){
 const {session}=useSession();const router=useRouter(),prd=output.output?.kind==='prd'?output.output:null;
 const [open,setOpen]=useState(false),[title,setTitle]=useState(prd?.title??''),[texts,setTexts]=useState<Record<string,string>>(Object.fromEntries(prd?.requirements.map(r=>[r.id,r.text])??[])),[busy,setBusy]=useState(false),[error,setError]=useState<string|null>(null),[check,setCheck]=useState<string|null>(null);
 if(!prd||!output.file||!output.prdApproval)return null;
 const file=output.file;
 async function submit(){setBusy(true);setError(null);try{const input=PrdRevisionInput.parse({sourceInstanceId:instanceId,expectedVersionId:file.versionId,expectedHeadVersion:output.prdApproval!.currentHeadVersion,title,requirementTexts:prd!.requirements.map(r=>({id:r.id,text:texts[r.id]}))});const started=workflowRuntime.startInstance.out.parse(await apiRequest(workflowRuntime.startInstance.path.replace(':key','problem-to-prd'),{method:'POST',body:{version:3,agentId,requestId:crypto.randomUUID(),input}}));router.push(`/workflows/runs/${encodeURIComponent(started.instanceId)}`);}catch(e){setError(e instanceof ApiError?(workflowErrorCode(e)==='workflow_version_not_published'?'本组织尚未配置可选的版本修订流程':workflowErrorCode(e)??e.message):'修订输入无效或无法提交');}finally{setBusy(false);}}
 async function checkReference(){setBusy(true);setError(null);setCheck(null);try{const result=operations.checkPrdHandoff.out.parse(await apiRequest(operations.checkPrdHandoff.path.replace(':instanceId',encodeURIComponent(instanceId)),{method:'POST',body:{artifactId:file.artifactId,versionId:file.versionId,contentHash:file.contentHash}}));setCheck(`仅批准版本引用可用（v${result.approval.versionNumber}）；W030 内容执行尚未接通，未启动下一流程。`);}catch(e){setError(e instanceof ApiError?(workflowErrorCode(e)==='prd_review_required'?'此版本尚未获得当前批准，须正常重审后才能交接':workflowErrorCode(e)??e.message):'无法检查批准引用');}finally{setBusy(false);}}
 return <section className="space-y-3 rounded border p-4" data-testid="prd-revision-editor"><p className="text-13">以当前展示的已审阅历史版本为基底另存新版本，不覆盖其他版本；旧批准不覆盖新内容；须按本组织现有流程重新审阅。这里不调用新模型、改变优先级或指标，也不自动启动 W030。</p><p className="text-12">基底 v{file.versionNumber} · 当前文件头 v{output.prdApproval.currentHeadVersion}，提交时会检查版本冲突。</p><Button data-testid="prd-revision-open" disabled={busy||session?.userId!==ownerUserId} onClick={()=>setOpen(!open)}>编辑并重新审批</Button><Button data-testid="prd-handoff-check" variant="outline" disabled={busy} onClick={()=>void checkReference()}>检查批准版本引用</Button>{open?<div className="space-y-3"><label>修订标题<Input data-testid="prd-revision-title" value={title} onChange={e=>setTitle(e.target.value)}/></label>{prd.requirements.map(r=><label className="block" key={r.id}>{r.id} 需求文字<Textarea data-testid={`prd-revision-text-${r.id}`} value={texts[r.id]} onChange={e=>setTexts({...texts,[r.id]:e.target.value})}/></label>)}<Button data-testid="prd-revision-submit" disabled={busy} onClick={()=>void submit()}>保存新版本并请求重审</Button></div>:null}{error?<p role="alert" data-testid="prd-revision-error">{error}</p>:null}{check?<p role="status" data-testid="prd-handoff-result">{check}</p>:null}</section>;
}
