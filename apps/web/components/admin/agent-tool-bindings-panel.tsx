'use client';
import * as React from 'react';
import Link from 'next/link';
import {Button} from '@/components/ui/button';
import {getAgentCapabilityGraph} from '@/lib/live-agent-capability-graph';
import {listMcpServers} from '@/lib/live-mcp-admin';
import {listBindingTools,requestToolBindings,type BindingTool,type ToolBindingResult} from '@/lib/live-agent-tool-bindings';
import {ApiError} from '@/lib/api-client';
type Ready={agentId:string;tools:BindingTool[];available:Set<string>;entries:ToolBindingResult['entries']};
export function AgentToolBindingsPanel({agentId}:{agentId:string}){
 const [data,setData]=React.useState<Ready|null>(null),[selected,setSelected]=React.useState<Set<string>>(new Set()),[error,setError]=React.useState<string|null>(null),[saving,setSaving]=React.useState(false),[notice,setNotice]=React.useState<string|null>(null);
 const generation=React.useRef(0);
 const load=React.useCallback(async()=>{
  const ticket=++generation.current;setError(null);setData(null);
  try{
   const [graph,tools,servers]=await Promise.all([getAgentCapabilityGraph(agentId),listBindingTools(),listMcpServers()]);
   const readyServers=new Set(servers.filter(s=>['已连接','限流中'].includes(s.connectionStatus)&&['已放行','有条件放行'].includes(s.reviewStatus)).map(s=>s.serverId));
   if(ticket!==generation.current)return;
   setData({agentId,tools:tools.filter(t=>t.sideEffect==='只读'),available:new Set(tools.filter(t=>readyServers.has(t.serverId)).map(t=>t.fullName)),entries:graph.toolWhitelist});setSelected(new Set(graph.toolWhitelist.map(e=>e.toolFullName)));
  }catch(e){if(ticket===generation.current)setError(e instanceof ApiError?(e.reasonCode??e.message):'无法读取工具配置');}
 },[agentId]);
 React.useEffect(()=>{void load();},[load]);
 const currentData=data?.agentId===agentId?data:null;
 const save=async()=>{
  if(!data||data.agentId!==agentId||saving)return;
  const ticket=generation.current;setSaving(true);setError(null);setNotice(null);
  try{const result=await requestToolBindings(agentId,[...selected]);if(ticket!==generation.current)return;setData(d=>d?{...d,entries:result.entries}:d);setNotice(result.elevationRequests?'申请已保存，等待审核。新增申请尚未获执行授权。':'配置已保存。');}catch(e){if(ticket===generation.current)setError(e instanceof ApiError?(e.reasonCode??e.message):'保存失败');}finally{setSaving(false);}
 };
 return <section data-testid="agent-tool-bindings" className="space-y-3 rounded-lg border border-border p-4">
  <h3 className="text-13 font-medium">只读工具绑定申请</h3>
  <p className="text-12 text-muted-foreground">选择已完成服务器评审的只读工具。保存新增申请不会授予执行权限，仍需审核及任务许可。</p>
  {error?<div role="alert" data-testid="agent-tool-bindings-error" className="text-12 text-destructive">{error}<Button type="button" variant="outline" onClick={()=>void load()}>重新读取</Button></div>:null}
  {!currentData&&!error?<p role="status" className="text-12">读取工具配置中…</p>:null}
  {currentData?<>
   <ul data-testid="agent-tool-binding-records" className="space-y-1 text-12">{currentData.entries.map(e=><li key={e.toolFullName}>{e.toolFullName} · {e.state}</li>)}</ul>
   {currentData.tools.length===0?<p data-testid="agent-tool-bindings-empty" className="text-12 text-muted-foreground">当前组织没有可申请的只读工具。请先连接并评审服务器。</p>:currentData.tools.map(tool=><label key={tool.fullName} className="flex items-center gap-2 text-12"><input type="checkbox" data-testid={`agent-tool-binding-${tool.fullName}`} checked={selected.has(tool.fullName)} disabled={saving||!currentData.available.has(tool.fullName)} onChange={e=>setSelected(old=>{const next=new Set(old);if(e.target.checked)next.add(tool.fullName);else next.delete(tool.fullName);return next;})}/><span>{tool.fullName}{currentData.available.has(tool.fullName)?'':' · 服务器未就绪'}</span></label>)}
   <Button type="button" data-testid="agent-tool-bindings-save" disabled={saving||!!error||currentData.tools.length===0} onClick={()=>void save()}>{saving?'保存中…':'保存绑定申请'}</Button>
  </>:null}
  <Link href={`/agent/${encodeURIComponent(agentId)}`} className="text-12 underline">查看申请并按已分配职能会签</Link>
  {notice?<p role="status" data-testid="agent-tool-bindings-notice" className="text-12">{notice}</p>:null}
 </section>;
}
