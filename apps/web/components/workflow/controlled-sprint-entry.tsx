'use client';
import {useState,useEffect} from 'react';
import {useRouter} from 'next/navigation';
import * as C from '@repo/contracts/controlled-sprint';
import {workflowRuntime} from '@repo/contracts/workflow-runtime';
import {apiRequest} from '@/lib/api-client';
import {listProjects} from '@/lib/live-projects';
import {useSession} from '@/components/session/session-provider';
import {type WorkflowInstanceOutput,workflowErrorCode} from '@/lib/workflow-runtime-api';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
export function ControlledSprintEntry({instanceId,agentId,output}:{instanceId:string;agentId:string;output:WorkflowInstanceOutput}){
 const {session}=useSession(),router=useRouter();
 const [projects,setProjects]=useState<{id:string;name:string}[]>([]),[project,setProject]=useState(''),[goal,setGoal]=useState(''),[start,setStart]=useState(''),[end,setEnd]=useState(''),[capacity,setCapacity]=useState('20'),[hours,setHours]=useState<Record<string,string>>({}),[ack,setAck]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 useEffect(()=>{if(session?.currentOrgId)void listProjects(session.currentOrgId).then(setProjects).catch(()=>setError('无法加载可访问工作区'));},[session?.currentOrgId]);
 const prd=output.output?.kind==='prd'?output.output:null;
 if(!prd||!output.file||output.prdApproval?.status!=='approved_current')return null;
 async function submit(){setBusy(true);setError('');try{const file=output.file!;const input=C.Input.parse({sourceInstanceId:instanceId,reference:{artifactId:file.artifactId,versionId:file.versionId,contentHash:file.contentHash},projectId:project,syntheticOnly:ack,goal,start,end,capacityHours:Number(capacity),items:prd!.requirements.map(r=>({id:r.id,requirementId:r.id,estimateHours:hours[r.id]?.trim()?Number(hours[r.id]):null}))});const result=workflowRuntime.startInstance.out.parse(await apiRequest(workflowRuntime.startInstance.path.replace(':key','prd-to-sprint'),{method:'POST',body:{version:2,agentId,requestId:crypto.randomUUID(),input}}));router.push(`/workflows/runs/${encodeURIComponent(result.instanceId)}`);}catch(e){setError(workflowErrorCode(e)??'输入无效或未配置受控流程；请确认日期、工作区及全部声明估时');}finally{setBusy(false);}}
 return <section className="space-y-3 rounded border p-4" data-testid="controlled-sprint-entry"><h3>受控 Sprint 草案</h3><p>仅合成演练与声明容量计算；不代表完整 W030、真实团队估算、原型核验或看板承诺。提交后须按现有规则审阅。</p><label>工作区<select data-testid="sprint-project" value={project} onChange={e=>setProject(e.target.value)}><option value="">请选择</option>{projects.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label><label>目标<Input data-testid="sprint-goal" value={goal} onChange={e=>setGoal(e.target.value)}/></label><label>开始<Input data-testid="sprint-start" type="date" value={start} onChange={e=>setStart(e.target.value)}/></label><label>结束<Input data-testid="sprint-end" type="date" value={end} onChange={e=>setEnd(e.target.value)}/></label><label>声明容量（小时）<Input data-testid="sprint-capacity" type="number" value={capacity} onChange={e=>setCapacity(e.target.value)}/></label>{prd.requirements.map(r=><label className="block" key={r.id}>{r.id}：{r.text}<Input aria-label={`${r.id}声明估时`} data-testid={`sprint-hours-${r.id}`} type="number" value={hours[r.id]??''} onChange={e=>setHours({...hours,[r.id]:e.target.value})}/></label>)}<label><input data-testid="sprint-synthetic" type="checkbox" checked={ack} onChange={e=>setAck(e.target.checked)}/>确认仅使用合成数据和声明估时</label><Button data-testid="sprint-submit" disabled={busy||!ack} onClick={()=>void submit()}>生成受控草案并请求审阅</Button>{error?<p role="alert">{error}</p>:null}</section>;
}
