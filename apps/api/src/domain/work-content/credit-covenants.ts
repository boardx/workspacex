import {BusinessInput} from '@repo/contracts/credit-candidates';
import {createHash} from 'node:crypto';
/** Caller-declared synthetic covenant arithmetic, never a credit rating or lending decision. */
export function evaluateCreditCovenants(raw:unknown){
 const input=BusinessInput.parse(raw);
 if(input.sourceProjectId!==input.projectId||input.sources.some(s=>s.sourceProjectId!==input.projectId))throw Error('DECLARED_SCOPE_REFUSED');
 for(const list of [input.sources,input.periods])if(new Set(list.map(x=>x.id)).size!==list.length)throw Error('DUPLICATE_ID');
 const rows=input.periods.map(p=>{
  const availableCash=p.operatingCash===null||p.maintenanceCapex===null?null:p.operatingCash-p.maintenanceCapex;
  const dscr=availableCash===null||p.debtService===null||p.debtService===0?null:availableCash/p.debtService;
  if(dscr!==null&&!Number.isFinite(dscr))throw Error('NON_FINITE_DSCR');
  const requiredCash=p.debtService===null||p.minimumDscr===null?null:p.debtService*p.minimumDscr;
  const cashHeadroom=availableCash===null||requiredCash===null?null:availableCash-requiredCash;
  const status=dscr===null||p.minimumDscr===null?'unknown':dscr>=p.minimumDscr?'declared-covenant-met':'declared-covenant-shortfall';
  return {id:p.id,availableCash,dscr,requiredCash,cashHeadroom,status,zeroDebtService:p.debtService===0};
 });
 const fmt=(n:number|null)=>n===null?'未知':Number(n.toFixed(4)).toString();
 const markdown=`# 偿债覆盖与契约余量（D051，合成、待复核）

${input.label}；币种 ${input.currency}。可用于偿债现金=经营现金-维持性资本支出；DSCR=可用于偿债现金/同期债务服务。最低DSCR由输入声明，不是平台授信政策。

| 期间 | 可用于偿债现金 | DSCR | 所需现金 | 现金余量 | 状态 |
|---|---|---|---|---|---|
`+rows.map(r=>`| ${r.id} | ${fmt(r.availableCash)} | ${fmt(r.dscr)} | ${fmt(r.requiredCash)} | ${fmt(r.cashHeadroom)} | ${r.status} |`).join('\n')+'\n\n未知现金或条款保留未知；零债务服务不补为无限覆盖。负现金和负余量保留。未验证财报、授信风险、抵押品、真实贷款条款或专业信用判断；不建议借贷、不批准或写入任何金融系统。\n';
 return {rows,sideEffects:[],markdown,contentHash:createHash('sha256').update(markdown).digest('hex')};
}
