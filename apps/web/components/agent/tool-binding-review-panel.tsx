'use client';
import * as React from 'react';
import {useSession} from '@/components/session/session-provider';
import {Button} from '@/components/ui/button';
import {getAgentCapabilityGraph,type AgentToolWhitelistEntry} from '@/lib/live-agent-capability-graph';
import {decideToolBinding} from '@/lib/live-agent-tool-bindings';
import {useAuthenticatedSessionScope} from '@/lib/authenticated-session-scope';
import {ApiError} from '@/lib/api-client';
/** Actual duties are checked by the server; selecting a signing slot grants no role. */
export function ToolBindingReviewPanel({agentId}:{agentId:string}){
 const scope=useAuthenticatedSessionScope();
 return scope===null?null:<BindingReview key={`${scope}:${agentId}`} agentId={agentId}/>;
}
function BindingReview({agentId}:{agentId:string}){
 const {session}=useSession();const [entries,setEntries]=React.useState<AgentToolWhitelistEntry[]>([]),[reason,setReason]=React.useState(''),[error,setError]=React.useState<string|null>(null),[busy,setBusy]=React.useState(false);
 const generation=React.useRef(0);
 const load=React.useCallback(async()=>{const ticket=++generation.current;setEntries([]);setError(null);try{const g=await getAgentCapabilityGraph(agentId);if(ticket===generation.current)setEntries(g.toolWhitelist);}catch(e){if(ticket===generation.current)setError(e instanceof ApiError?(e.reasonCode??e.message):'无法读取审核申请');}},[agentId]);
 React.useEffect(()=>{const counter=generation;void load();return()=>{counter.current++;};},[load]);
 async function decide(toolFullName:string,role:'securityReviewer'|'orgAdmin',verdict:'准'|'否'){
  if(!session?.userId||busy)return;setBusy(true);setError(null);const ticket=generation.current;
  try{await decideToolBinding({agentId,toolFullName,verdict,reason,signature:{role,actorId:session.userId}});if(ticket===generation.current){setReason('');await load();}}catch(e){if(ticket===generation.current)setError(e instanceof ApiError?(e.reasonCode??e.message):'审核未保存');}finally{setBusy(false);}
 }
 return <section className="space-y-3 rounded-lg border border-border p-4" data-testid="tool-binding-review">
  <h3 className="text-13 font-medium">工具申请会签</h3>
  <p className="text-12 text-muted-foreground">仅已获指派的安全评审人及独立组织管理员可以签署。申请人不能自审；两签齐全前工具不生效，任务许可仍单独检查。</p>
  {error?<p role="alert" data-testid="tool-binding-review-error">{error}</p>:null}
  <Button variant="outline" onClick={()=>void load()} disabled={busy}>重新读取申请</Button>
  <label className="block text-12">审核依据<textarea data-testid="tool-binding-review-reason" value={reason} maxLength={4000} onChange={e=>setReason(e.target.value)} className="block w-full rounded border border-border p-2"/></label>
  {entries.length===0?<p className="text-12">暂无工具申请</p>:entries.map(e=><div key={e.toolFullName} data-testid={`tool-binding-review-${e.toolFullName}`} className="space-y-2 text-12">
   <p>{e.toolFullName} · {e.state}</p><p>安全评审：{e.elevationDecision?.securityReviewerSig??'待签'}；管理员：{e.elevationDecision?.orgAdminSig??'待签'}</p>
   {e.state==='越权申请待确认'?<div className="flex flex-wrap gap-2">{(['securityReviewer','orgAdmin'] as const).map(role=><React.Fragment key={role}><Button disabled={busy||!reason.trim()} data-testid={`tool-binding-approve-${role}`} onClick={()=>void decide(e.toolFullName,role,'准')}>{role==='securityReviewer'?'安全评审签署':'管理员会签'}</Button><Button variant="outline" disabled={busy||!reason.trim()} data-testid={`tool-binding-deny-${role}`} onClick={()=>void decide(e.toolFullName,role,'否')}>{role==='securityReviewer'?'安全评审拒绝':'管理员拒绝'}</Button></React.Fragment>)}</div>:null}
  </div>)}
 </section>;
}
