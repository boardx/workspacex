import {createHash} from 'node:crypto';
import {BusinessInput} from '@repo/contracts/statements-candidates';
export function evaluateStatements(raw:unknown){
 const input=BusinessInput.parse(raw);if(input.sourceProjectId!==input.projectId||input.sources.some(s=>s.sourceProjectId!==input.projectId))throw Error('DECLARED_SCOPE_REFUSED');
 const sourceIds=new Set(input.sources.map(s=>s.id));if(sourceIds.size!==input.sources.length)throw Error('DUPLICATE_SOURCE');
 for(const section of [input.balance,input.cashflow,input.equity]){if(section.periodId!==input.periodId)throw Error('STATEMENT_PERIOD_MISMATCH');if(!sourceIds.has(section.sourceId))throw Error('UNKNOWN_SOURCE');}
 const add=(values:(number|null)[])=>values.some(v=>v===null)?null:values.reduce<number>((n,v)=>n+v!,0),diff=(a:number|null,b:number|null)=>a===null||b===null?null:a-b;
 const balanceGap=diff(input.balance.assets,add([input.balance.liabilities,input.balance.equity]));
 const expectedCash=add([input.cashflow.opening,input.cashflow.operating,input.cashflow.investing,input.cashflow.financing,input.cashflow.fx]),cashGap=diff(input.cashflow.closing,expectedCash);
 const expectedEquity=add([input.equity.opening,input.equity.profit,input.equity.oci,input.equity.ownerContributions,input.equity.dividends===null?null:-input.equity.dividends]),equityGap=diff(input.balance.equity,expectedEquity);
 const gaps=[balanceGap,cashGap,equityGap],unknown=gaps.some(v=>v===null),mismatch=gaps.some(v=>v!==null&&v!==0),status=unknown?mismatch?'known_mismatch_with_incomplete_data':'needs_statement_data':mismatch?'declared_bridge_mismatch':'declared_bridges_reconcile';
 const fmt=(v:number|null)=>v===null?'未知':String(v);
 const markdown='# 同期间报表勾稽（D008，合成待复核）\n\n只核对声明数据的恒等关系，金额为声明币种最小单位；不审计来源、不推导缺值或生成平账分录。不是预算利润差异、逐笔对账或未来现金预测。\n\n| 勾稽 | 声明额 | 计算参照额 | 差额 | 来源 |\n|---|---|---|---|---|\n'+`| 资产=负债+权益 | ${fmt(input.balance.assets)} | ${fmt(add([input.balance.liabilities,input.balance.equity]))} | ${fmt(balanceGap)} | ${input.balance.sourceId} |\n| 期末现金=期初+经营+投资+筹资+汇兑 | ${fmt(input.cashflow.closing)} | ${fmt(expectedCash)} | ${fmt(cashGap)} | ${input.cashflow.sourceId} |\n| 期末权益=期初+利润+OCI+所有者投入-分红 | ${fmt(input.balance.equity)} | ${fmt(expectedEquity)} | ${fmt(equityGap)} | ${input.equity.sourceId} |\n\n状态 ${status}；期间 ${input.periodId}；币种 ${input.currency}。\n\n`+'相符只说明这份合成数据算术勾稽，不是已结账、会计准则合规、审计意见或真实报表认证。不记账、不调账、不外发。\n';
 return {balanceGap,expectedCash,cashGap,expectedEquity,equityGap,status,markdown,contentHash:createHash('sha256').update(markdown).digest('hex')};
}
