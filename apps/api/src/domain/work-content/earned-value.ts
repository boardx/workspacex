import {BusinessInput} from '@repo/contracts/construction-candidates';
import {createHash} from 'node:crypto';
/** Declared same-unit earned-value snapshot; no verification of physical progress or schedule forecast. */
export function evaluateEarnedValue(raw:unknown){
 const input=BusinessInput.parse(raw);
 if(input.sourceProjectId!==input.projectId||input.sources.some(s=>s.sourceProjectId!==input.projectId))throw Error('DECLARED_SCOPE_REFUSED');
 if(new Set(input.sources.map(s=>s.id)).size!==input.sources.length)throw Error('DUPLICATE_SOURCE');
 const bac=input.budgetAtCompletion,pv=bac===null||input.plannedPercent===null?null:bac*input.plannedPercent/100,ev=bac===null||input.earnedPercent===null?null:bac*input.earnedPercent/100,ac=input.actualCost;
 const costVariance=ev===null||ac===null?null:ev-ac,scheduleVariance=ev===null||pv===null?null:ev-pv;
 const cpi=ev===null||ac===null||ac===0?null:ev/ac,spi=ev===null||pv===null||pv===0?null:ev/pv;
 const estimateAtCompletion=bac===null||cpi===null||cpi<=0?null:bac/cpi;
 for(const n of [pv,ev,costVariance,scheduleVariance,cpi,spi,estimateAtCompletion])if(n!==null&&!Number.isFinite(n))throw Error('NON_FINITE_RESULT');
 const fmt=(n:number|null)=>n===null?'未知':Number(n.toFixed(4)).toString();
 const markdown=`# 挣值与成本偏差（D057，合成、待复核）

${input.label}；币种 ${input.currency}。PV=BAC×计划完成比例；EV=BAC×已挣得比例；比例由输入声明，不核验现场进度。

PV ${fmt(pv)}；EV ${fmt(ev)}；AC ${fmt(ac)}；成本偏差 ${fmt(costVariance)}；进度价值偏差 ${fmt(scheduleVariance)}；CPI ${fmt(cpi)}；SPI ${fmt(spi)}；假设效率延续EAC ${fmt(estimateAtCompletion)}。\n\nEAC仅假设未来成本效率与当前相同，非已批准预测。缺失保留未知；零分母与非正CPI不生成EAC；不推断竣工日期、RFI、变更批准或真实项目风险，不写入工程/成本系统。\n`;
 return {pv,ev,costVariance,scheduleVariance,cpi,spi,estimateAtCompletion,sideEffects:[],markdown,contentHash:createHash('sha256').update(markdown).digest('hex')};
}
