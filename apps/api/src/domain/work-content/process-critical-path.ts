import {BusinessInput} from '@repo/contracts/process-candidates';
import {createHash} from 'node:crypto';
/** Unconstrained-resource deterministic DAG analysis, not throughput, measured SLA or a capacity plan. */
export function evaluateProcessPath(raw:unknown){
 const input=BusinessInput.parse(raw);
 if(input.sourceProjectId!==input.projectId||input.sources.some(s=>s.sourceProjectId!==input.projectId))throw Error('DECLARED_SCOPE_REFUSED');
 if(new Set(input.sources.map(s=>s.id)).size!==input.sources.length||new Set(input.steps.map(s=>s.id)).size!==input.steps.length)throw Error('DUPLICATE_ID');
 const steps=new Map(input.steps.map(s=>[s.id,s]));
 for(const s of input.steps)if(new Set(s.after).size!==s.after.length||s.after.some(id=>!steps.has(id)||id===s.id))throw Error('INVALID_PREDECESSOR');
 const order:string[]=[],visiting=new Set<string>(),visited=new Set<string>();
 function visit(id:string){if(visiting.has(id))throw Error('PROCESS_CYCLE');if(visited.has(id))return;visiting.add(id);for(const pred of [...steps.get(id)!.after].sort())visit(pred);visiting.delete(id);visited.add(id);order.push(id);}
 for(const id of [...steps.keys()].sort())visit(id);
 const complete=input.steps.every(s=>s.touchMinutes!==null&&s.waitMinutes!==null),finish=new Map<string,number>(),paths=new Map<string,string[]>();
 if(complete)for(const id of order){const s=steps.get(id)!,best=[...s.after].sort((a,b)=>(finish.get(b)!-finish.get(a)!)||a.localeCompare(b))[0];finish.set(id,(best?finish.get(best)!:0)+s.touchMinutes!+s.waitMinutes!);paths.set(id,[...(best?paths.get(best)!:[]),id]);}
 const last=complete?[...steps.keys()].sort((a,b)=>(finish.get(b)!-finish.get(a)!)||a.localeCompare(b))[0]!:null,elapsedMinutes=last===null?null:finish.get(last)!,criticalPath=last===null?null:paths.get(last)!;
 const longestWait=complete?Math.max(...input.steps.map(s=>s.waitMinutes!)):null,waitingSteps=longestWait===null?null:input.steps.filter(s=>s.waitMinutes===longestWait).map(s=>s.id).sort();
 const markdown=`# 流程路径与等待（D050，合成、待复核）\n\n${input.label}；声明DAG、无限制并行资源、所有起点同时开始。不是实测SLA、吞吐或人员产能计划。\n\n| 步骤 | 前置 | 操作分钟 | 等待分钟 | 最早完成分钟 |\n|---|---|---|---|---|\n`+order.map(id=>{const s=steps.get(id)!;return `| ${id} | ${s.after.join(',')||'起点'} | ${s.touchMinutes??'未知'} | ${s.waitMinutes??'未知'} | ${finish.get(id)??'未知'} |`;}).join('\n')+`\n\n全部声明步骤完成分钟 ${elapsedMinutes??'未知'}；代表性最长路径 ${criticalPath?.join(' → ')??'未知'}；最长单步骤等待 ${longestWait??'未知'} 分钟，步骤 ${waitingSteps?.join(',')??'未知'}。\n\n并行分支不串行相加，同长路径按ID稳定取一个（不声称唯一）。未知时长不能用零补齐或宣称最长路径。最长等待是声明值，不等于已证实根因；不调整人员、不执行流程、不创建外部任务。\n`;
 return {order,elapsedMinutes,criticalPath,longestWait,waitingSteps,sideEffects:[],markdown,contentHash:createHash('sha256').update(markdown).digest('hex')};
}
