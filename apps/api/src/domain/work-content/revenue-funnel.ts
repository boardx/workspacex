import {BusinessInput} from '@repo/contracts/revenue-candidates';
import {createHash} from 'node:crypto';
function day(s:string){const n=Date.parse(s+'T00:00:00Z');if(!Number.isFinite(n)||new Date(n).toISOString().slice(0,10)!==s)throw Error('INVALID_DATE');return n;}
/** Snapshot arithmetic only. Explicit probabilities are assumptions, never inferred CRM truth. */
export function evaluateRevenueFunnel(raw:unknown){
 const input=BusinessInput.parse(raw),start=day(input.asOf),end=day(input.horizon);
 if(end<start)throw Error('INVALID_HORIZON');
 if(input.sourceProjectId!==input.projectId||input.sources.some(s=>s.sourceProjectId!==input.projectId))throw Error('DECLARED_SCOPE_REFUSED');
 if(new Set(input.sources.map(s=>s.id)).size!==input.sources.length||new Set(input.opportunities.map(o=>o.id)).size!==input.opportunities.length)throw Error('DUPLICATE_ID');
 const rows=input.opportunities.map(o=>{const close=o.closeDate===null?null:day(o.closeDate);
  if(o.stage==='won'&&(close===null||close>start))throw Error('INCONSISTENT_WON_DATE');
  const classification=o.stage==='lost'?'lost-excluded':o.stage==='won'?'won-snapshot':close===null?'unknown-close-date':close<start?'overdue-open':close>end?'beyond-horizon':'in-horizon';
  // Numerator in cent-basis-points remains exact; avoid per-row rounding bias.
  const weightedNumerator=classification==='in-horizon'&&o.amountCents!==null&&o.probabilityBps!==null?o.amountCents*o.probabilityBps:null;
  if(weightedNumerator!==null&&!Number.isSafeInteger(weightedNumerator))throw Error('UNSAFE_WEIGHTED_AMOUNT');
  return {...o,classification,weightedNumerator};
 });
 const currencies=[...new Set(rows.map(o=>o.currency))].sort().map(currency=>{const group=rows.filter(r=>r.currency===currency),eligible=group.filter(r=>r.classification==='in-horizon'),won=group.filter(r=>r.classification==='won-snapshot');
  const complete=input.snapshotComplete===true&&group.every(r=>r.classification!=='unknown-close-date')&&eligible.every(r=>r.weightedNumerator!==null)&&won.every(r=>r.amountCents!==null);
  const weightedNumerator=complete?eligible.reduce((n,r)=>n+r.weightedNumerator!,0):null;
  const wonCents=complete?won.reduce((n,r)=>n+r.amountCents!,0):null;
  if((weightedNumerator!==null&&!Number.isSafeInteger(weightedNumerator))||(wonCents!==null&&!Number.isSafeInteger(wonCents)))throw Error('UNSAFE_TOTAL');
  return {currency,inHorizon:eligible.length,wonCents,weightedNumerator,weightedOpenCents:weightedNumerator===null?null:weightedNumerator/10000,status:complete?'declared-snapshot-only':'unknown-incomplete'};
 });
 const markdown=`# 收入漏斗与预测（D045，合成、待复核）\n\n${input.label}；快照 ${input.asOf}，预测截止 ${input.horizon}。概率为用户声明假设，不是校准预测。\n\n| 商机 | 币种 | 阶段 | 日期归类 | 加权分子（分×基点） |\n|---|---|---|---|---|\n`+rows.map(r=>`| ${r.id} | ${r.currency} | ${r.stage} | ${r.classification} | ${r.weightedNumerator??'未知/不适用'} |`).join('\n')+'\n\n| 币种 | 期内开放数 | 快照已赢金额（分） | 期内加权开放金额（分） | 状态 |\n|---|---|---|---|---|\n'+currencies.map(r=>`| ${r.currency} | ${r.inHorizon} | ${r.wonCents??'未知'} | ${r.weightedOpenCents??'未知'} | ${r.status} |`).join('\n')+'\n\n各币种独立，不换汇、不跨币种求和。未知金额、概率、日期或不完整快照不补零；逾期开放单独提示，不计未来期内预测。已赢是所给快照总量，不冒充期间收入/会计确认。无CRM连接、写入或外发。\n';
 return {rows,currencies,sideEffects:[],markdown,contentHash:createHash('sha256').update(markdown).digest('hex')};
}
