import {createHash} from 'node:crypto';
import {BusinessInput} from '@repo/contracts/lease-candidates';
/** Inclusive UTC lease days within one declared month. No appraisal or calibrated vacancy forecast. */
export function evaluateLeaseCashflow(raw:unknown){
 const input=BusinessInput.parse(raw);
 if(input.sourceProjectId!==input.projectId||input.sources.some(s=>s.sourceProjectId!==input.projectId))throw Error('DECLARED_SCOPE_REFUSED');
 for(const rows of [input.sources,input.leases])if(new Set(rows.map(r=>r.id)).size!==rows.length)throw Error('DUPLICATE_ID');
 const [year,month]=input.month.split('-').map(Number);
 if(year!<1900||year!>9998||month!<1||month!>12)throw Error('INVALID_MONTH');
 const first=Date.UTC(year!,month!-1,1),next=Date.UTC(year!,month!,1),day=86400000,days=(next-first)/day;
 const rows=input.leases.map(r=>{
  if(r.start!==null&&r.end!==null&&r.start>r.end)throw Error('LEASE_DATE_ORDER');
  if(r.start===null||r.end===null)return {id:r.id,days:null,rent:null};
  const overlap=Math.max(0,(Math.min(next-day,Date.parse(r.end+'T00:00:00Z'))-Math.max(first,Date.parse(r.start+'T00:00:00Z')))/day+1);
  return {id:r.id,days:overlap,rent:overlap===0?0:r.monthlyRent===null?null:r.monthlyRent*overlap/days};
 });
 const scheduledRent=rows.every(r=>r.rent!==null)?rows.reduce((s,r)=>s+r.rent!,0):null;
 const collected=scheduledRent!==null&&input.collectionLossBps!==null?scheduledRent*(1-input.collectionLossBps/10000):null;
 const noi=collected!==null&&input.operatingExpense!==null?collected-input.operatingExpense:null;
 const annualizedNoi=noi===null?null:noi*12;
 const illustrativeCapRate=annualizedNoi!==null&&input.assetValue!==null?annualizedNoi/input.assetValue:null;
 const fmt=(n:number|null)=>n===null?'未知':Number(n.toFixed(4)).toString();
 const markdown=`# 租赁期间现金流（D058，合成、待复核）\n\n${input.month}，${input.currency}；按该月${days}个UTC自然日、租期起止均含当日分摊。\n\n| 租约 | 本月有效天数 | 应计租金 |\n|---|---|---|\n`+rows.map(r=>`| ${r.id} | ${fmt(r.days)} | ${fmt(r.rent)} |`).join('\n')+`\n\n本月应计租金 ${fmt(scheduledRent)}；扣声明收款损失后 ${fmt(collected)}；本月运营净额 ${fmt(noi)}；机械年化净额 ${fmt(annualizedNoi)}；声明资产价值对应的年化比率 ${fmt(illustrativeCapRate)}。\n\n缺少租期/金额/收款假设/运营费用时相应总额未知，不补零。已知完全不在期间的租约贡献为零。机械年化假设本月重复12次，不代表预测或市场资本化率，不含融资、税、折旧、资本开支或资产估值；不签约、不付款、不连接市场资料。\n`;
 return {rows,scheduledRent,collected,noi,annualizedNoi,illustrativeCapRate,markdown,contentHash:createHash('sha256').update(markdown).digest('hex')};
}
