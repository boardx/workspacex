'use client';
import {useEffect,useState} from 'react';
import * as C from '@repo/contracts/project-creation-audit';
import {apiRequest} from '@/lib/api-client';
import {useAuthenticatedSessionScope} from '@/lib/authenticated-session-scope';
export function CreationAuditStatus({projectId}:{projectId:string}){const scope=useAuthenticatedSessionScope();return scope===null?null:<State key={scope+projectId} projectId={projectId}/>;}
function State({projectId}:{projectId:string}){
 const [value,setValue]=useState<ReturnType<typeof C.Output.parse>|null>(null),[error,setError]=useState(false);
 useEffect(()=>{let active=true;void apiRequest(C.read.path.replace(':projectId',encodeURIComponent(projectId))).then(x=>{const parsed=C.Output.parse(x);if(active)setValue(parsed);}).catch(()=>{if(active)setError(true);});return()=>{active=false;};},[projectId]);
 return <section data-testid="project-creation-audit" className="rounded border border-border p-3 text-12"><h3>创建审计记录（只读）</h3>{error?<p role="alert">无法读取创建审计状态；这不等于记录缺失。</p>:!value?<p>正在读取…</p>:value.status==='recorded'?<p>已保存真实创建记录：{value.eventId} · {value.recordedAt}</p>:value.status==='missing'?<p>缺少原始创建审计记录；仅表示当前没有可回查记录，不推断创建者或时间，不补造、不回写。项目已有内容仍按现有权限读取。</p>:<p>存在多条创建记录，无法唯一归因；请核对原始记录，本页不选择或修复。</p>}</section>;
}
