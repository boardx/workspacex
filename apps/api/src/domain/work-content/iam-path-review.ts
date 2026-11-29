import {createHash} from 'node:crypto';
import {BusinessInput} from '@repo/contracts/iam-candidates';
/** Offline reachability of explicitly declared synthetic IAM rules; never changes permissions. */
export function evaluateIam(raw:unknown){
 const input=BusinessInput.parse(raw);
 if(input.sourceProjectId!==input.projectId||input.sources.some(s=>s.sourceProjectId!==input.projectId))throw Error('DECLARED_SCOPE_REFUSED');
 const sources=new Set(input.sources.map(s=>s.id));
 for(const ids of [input.sources.map(s=>s.id),input.rules.map(r=>r.id),input.checks.map(r=>r.id)])if(new Set(ids).size!==ids.length)throw Error('DUPLICATE_ID');
 if(input.rules.some(r=>!sources.has(r.sourceId))||input.checks.some(r=>!sources.has(r.sourceId)))throw Error('UNKNOWN_SOURCE');
 const edges=new Map<string,string[]>();for(const edge of input.memberships){const list=edges.get(edge.member)??[];if(list.includes(edge.group))throw Error('DUPLICATE_EDGE');list.push(edge.group);edges.set(edge.member,list);}
 const rows=input.checks.map(c=>{
  const paths=new Map<string,string[]>([[c.subject,[c.subject]]]),queue=[c.subject];
  for(let i=0;i<queue.length;i++)for(const target of edges.get(queue[i]!)??[])if(!paths.has(target)){paths.set(target,[...paths.get(queue[i]!)!,target]);queue.push(target);}
  const matching=input.rules.filter(r=>paths.has(r.principal)&&r.resource===c.resource&&r.action===c.action);
  const denied=matching.filter(r=>r.effect==='deny'),allowed=matching.filter(r=>r.effect==='allow');
  const status=denied.length?'declared_deny':!input.policyComplete?'unknown':allowed.length?'declared_allow':'declared_no_grant';
  return {...c,status,paths:matching.map(r=>({ruleId:r.id,path:paths.get(r.principal)!,effect:r.effect,sourceId:r.sourceId}))};
 });
 const markdown='# IAM 声明路径审阅（D042，合成待复核）\n\n仅按显式输入的 deny-overrides 规则求可达路径；不是平台实际授权结果。未声明完整策略时，无匹配保留未知。循环通过已访问集合终止。\n\n| 检查 | 身份 | 资源 | 动作 | 声明结果 | 规则路径与来源 |\n|---|---|---|---|---|---|\n'+rows.map(r=>`| ${r.id} | ${r.subject} | ${r.resource} | ${r.action} | ${r.status} | ${r.paths.map(p=>p.ruleId+':'+p.path.join('→')+'@'+p.sourceId).join(';')||'无已知路径'} |`).join('\n')+'\n\n没有扫描、漏洞利用、真实身份核验、权限变更或外发；不能据此宣称安全合规。\n';
 return {rows,markdown,contentHash:createHash('sha256').update(markdown).digest('hex')};
}
