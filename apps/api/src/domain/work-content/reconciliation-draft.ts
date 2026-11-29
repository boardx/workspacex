/** D032 bounded supplied-ledger component. No installed role, S083 package, bank access or posting. */
import {z} from 'zod';
import {createHash} from 'node:crypto';
const id=z.string().regex(/^[A-Za-z0-9_-]{1,80}$/);
const line=z.object({id,projectId:id,reference:id,currency:z.string().regex(/^[A-Z]{3}$/),amountMinor:z.number().int().min(-1_000_000_000_000).max(1_000_000_000_000).nullable(),sourceRef:z.string().regex(/^synthetic:[A-Za-z0-9:_-]{1,100}$/)}).strict();
export const ReconciliationInput=z.object({projectId:id,ledger:z.array(line).max(100),statement:z.array(line).max(100),syntheticOnly:z.literal(true)}).strict();
export function draftReconciliation(raw:unknown){
 const input=ReconciliationInput.parse(raw);
 for(const side of [input.ledger,input.statement])if(new Set(side.map(l=>l.id)).size!==side.length)throw Error('DUPLICATE_LEDGER_LINE');
 const groups=new Map<string,{currency:string;reference:string;ledger:z.infer<typeof line>[];statement:z.infer<typeof line>[]} >();let deniedCount=0;
 for(const name of ['ledger','statement'] as const)for(const l of input[name]){if(l.projectId!==input.projectId){deniedCount++;continue;}const key=l.currency+':'+l.reference;const group=groups.get(key)??{currency:l.currency,reference:l.reference,ledger:[],statement:[]};group[name].push(l);groups.set(key,group);}
 const results=[...groups.values()].sort((a,b)=>(a.currency+':'+a.reference).localeCompare(b.currency+':'+b.reference)).map(g=>{
  const missingAmount=[...g.ledger,...g.statement].some(l=>l.amountMinor===null),ambiguous=g.ledger.length>1||g.statement.length>1;
  const left=g.ledger.reduce((n,l)=>n+(l.amountMinor??0),0),right=g.statement.reduce((n,l)=>n+(l.amountMinor??0),0);
  const status=missingAmount?'amount-unknown':ambiguous?'ambiguous-reference':!g.ledger.length?'statement-only':!g.statement.length?'ledger-only':left===right?'matched-declared-amounts':'amount-mismatch';
  return {currency:g.currency,reference:g.reference,status,ledgerKnownMinor:left,statementKnownMinor:right,deltaMinor:missingAmount?null:left-right,sources:[...g.ledger,...g.statement].map(l=>l.sourceRef)};
 });
 const markdown='# 合成对账草稿（D032，待人工复核）\n\n金额单位为声明币种最小单位；不做汇率转换，不认证来源，不形成审计意见或账务过账。\n\n| 币种 | 对账引用 | 状态 | 账簿已知额 | 对单已知额 | 差额 |\n|---|---|---|---|---|---|\n'+results.map(r=>`| ${r.currency} | ${r.reference} | ${r.status} | ${r.ledgerKnownMinor} | ${r.statementKnownMinor} | ${r.deltaMinor===null?'未知':r.deltaMinor} |`).join('\n')+`\n\n范围不符行数：${deniedCount}。这些行的内容与来源不写入产物。缺失金额不作为零，不自动冲销或生成凭证。\n`;
 return {roleRef:'D032' as const,status:'draft' as const,humanReviewRequired:true,results,deniedCount,sideEffects:[] as never[],markdown,contentHash:createHash('sha256').update(markdown).digest('hex')};
}
