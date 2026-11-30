'use client';
import {useState,useEffect} from 'react';
import {useRouter} from 'next/navigation';
import * as Q from '@repo/contracts/canonical-prd-questions';
import * as B from '@repo/contracts/controlled-prd-boundary';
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
 const [blocking,setBlocking]=useState(false),[question,setQuestion]=useState(''),[boundary,setBoundary]=useState('');
 const [projects,setProjects]=useState<{id:string;name:string}[]>([]),[project,setProject]=useState(''),[goal,setGoal]=useState(''),[start,setStart]=useState(''),[end,setEnd]=useState(''),[capacity,setCapacity]=useState('20'),[hours,setHours]=useState<Record<string,string>>({}),[ack,setAck]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 useEffect(()=>{if(session?.currentOrgId)void listProjects(session.currentOrgId).then(setProjects).catch(()=>setError('无法加载可访问工作区'));},[session?.currentOrgId]);
 const [carryover,setCarryover]=useState({trialRunId:'',versionId:'',expectedSha256:''});
 const canAttachCarryover=!!project&&project===output.sprintCarryoverProjectId;
 const wantsCarryover=canAttachCarryover&&Object.values(carryover).some(value=>value.trim());
 const carryoverRef=C.CarryoverReceiptRef.safeParse({
  trialRunId:carryover.trialRunId.trim(),versionId:carryover.versionId.trim(),expectedSha256:carryover.expectedSha256.trim(),
 });
 const prd=output.output?.kind==='prd'?output.output:null;
 if(!prd||!output.file||output.prdApproval?.status!=='approved_current')return null;
 async function submit(){setBusy(true);setError('');try{const file=output.file!;const input=C.Input.parse({sourceInstanceId:instanceId,reference:{artifactId:file.artifactId,versionId:file.versionId,contentHash:file.contentHash},projectId:project,...(wantsCarryover&&carryoverRef.success?{carryoverReceipt:carryoverRef.data}:{}),syntheticOnly:ack,goal,start,end,capacityHours:Number(capacity),items:prd!.requirements.map(r=>({id:r.id,requirementId:r.id,estimateHours:hours[r.id]?.trim()?Number(hours[r.id]):null}))});const boundary=B.Output.parse(await apiRequest(B.check.path.replace(':instanceId',encodeURIComponent(instanceId)),{method:'POST',body:{reference:input.reference,declaration:{kind:'caller-declared-synthetic-questions',openQuestions:blocking?[{id:'declared-Q1',blocking:true,text:question}]:[]}}}));setBoundary(boundary.status+'：'+boundary.reason);if(boundary.status!=='controlled_input_clear')return;if(output.canonicalQuestions){const canonical=Q.Output.parse(await apiRequest(Q.check.path.replace(':instanceId',encodeURIComponent(instanceId)),{method:'POST',body:input.reference}));setBoundary(canonical.status+'：'+canonical.reason);if(canonical.status!=='canonical_input_clear_not_s067')return;}const result=workflowRuntime.startInstance.out.parse(await apiRequest(workflowRuntime.startInstance.path.replace(':key','prd-to-sprint'),{method:'POST',body:{version:2,agentId,requestId:crypto.randomUUID(),input}}));router.push(`/workflows/runs/${encodeURIComponent(result.instanceId)}`);}catch(e){setError(workflowErrorCode(e)??'输入无效或未配置受控流程；请确认日期、工作区及声明估时');}finally{setBusy(false);}}
 return <section className="space-y-3 rounded border p-4" data-testid="controlled-sprint-entry"><h3>受控 Sprint 草案</h3><p>仅合成演练与声明容量计算；不代表完整 W030、真实团队估算、原型核验或看板承诺。提交后须按现有规则审阅。</p><label>工作区<select data-testid="sprint-project" value={project} onChange={e=>{setProject(e.target.value);setCarryover({trialRunId:'',versionId:'',expectedSha256:''});}}><option value="">请选择</option>{projects.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label><label>目标<Input data-testid="sprint-goal" value={goal} onChange={e=>setGoal(e.target.value)}/></label><label>开始<Input data-testid="sprint-start" type="date" value={start} onChange={e=>setStart(e.target.value)}/></label><label>结束<Input data-testid="sprint-end" type="date" value={end} onChange={e=>setEnd(e.target.value)}/></label><label>声明容量（小时）<Input data-testid="sprint-capacity" type="number" value={capacity} onChange={e=>setCapacity(e.target.value)}/></label><p>至少填写一项估时。留空的需求会标记为待补估时，并留在计划之外。</p>{prd.requirements.map(r=><label className="block" key={r.id}>{r.id}：{r.text}<Input aria-label={`${r.id}声明估时`} data-testid={`sprint-hours-${r.id}`} type="number" value={hours[r.id]??''} onChange={e=>setHours({...hours,[r.id]:e.target.value})}/></label>)}{canAttachCarryover?<fieldset className="space-y-2">
   <legend>合成结转预检回执（可选）</legend>
   <p>提交同一工作区和冲刺日期的回执。结转预检按人日单独展示。</p>
   <label className="block">试运行 ID<Input value={carryover.trialRunId} onChange={e=>setCarryover({...carryover,trialRunId:e.target.value})}/></label>
   <label className="block">Skill 版本 ID<Input value={carryover.versionId} onChange={e=>setCarryover({...carryover,versionId:e.target.value})}/></label>
   <label className="block">产物 SHA256<Input value={carryover.expectedSha256} onChange={e=>setCarryover({...carryover,expectedSha256:e.target.value})}/></label>
   {wantsCarryover&&!carryoverRef.success?<p role="status">请填写试运行 ID、版本 ID 和完整 SHA256。</p>:null}
  </fieldset>:null}<label><input data-testid="sprint-synthetic" type="checkbox" checked={ack} onChange={e=>setAck(e.target.checked)}/>确认仅使用合成数据和声明估时</label><label><input data-testid="sprint-blocking" type="checkbox" checked={blocking} onChange={e=>setBlocking(e.target.checked)}/>声明存在阻塞问题（独立保守预检，不代表S067）</label>{blocking?<Input data-testid="sprint-question" value={question} onChange={e=>setQuestion(e.target.value)} aria-label="声明阻塞问题"/>:null}{boundary?<p role="status" data-testid="sprint-boundary-result">{boundary}</p>:null}<Button data-testid="sprint-submit" disabled={busy||!ack||!prd.requirements.some(r=>hours[r.id]?.trim())||(wantsCarryover&&!carryoverRef.success)} onClick={()=>void submit()}>生成受控草案并请求审阅</Button>{error?<p role="alert">{error}</p>:null}</section>;
}
