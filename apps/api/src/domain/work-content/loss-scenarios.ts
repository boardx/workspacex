import {BusinessInput} from '@repo/contracts/riskquant-candidates';
import {createHash} from 'node:crypto';
/** Declared mutually exclusive/exhaustive synthetic scenario table, not calibrated risk forecasts. */
export function evaluateLossScenarios(raw:unknown){
 const input=BusinessInput.parse(raw);
 if(input.sourceProjectId!==input.projectId||input.sources.some(s=>s.sourceProjectId!==input.projectId))throw Error('DECLARED_SCOPE_REFUSED');
 for(const list of [input.sources,input.scenarios])if(new Set(list.map(x=>x.id)).size!==list.length)throw Error('DUPLICATE_ID');
 const knownMass=input.scenarios.reduce((s,r)=>s+(r.probabilityBps??0),0);if(knownMass>10000)throw Error('PROBABILITY_MASS_EXCEEDS_ONE');
 const complete=knownMass===10000&&input.scenarios.every(s=>s.probabilityBps!==null&&s.loss!==null);
 const knownContribution=input.scenarios.reduce((s,r)=>s+(r.loss!==null&&r.probabilityBps!==null?r.loss*r.probabilityBps/10000:0),0);
 const expectedLoss=complete?knownContribution:null;
 let quantile:number|null=null;
 if(complete){let mass=0;for(const row of [...input.scenarios].sort((a,b)=>a.loss!-b.loss!||(a.id<b.id?-1:a.id>b.id?1:0))){mass+=row.probabilityBps!;if(mass>=input.confidenceBps){quantile=row.loss;break;}}}
 const fmt=(n:number|null)=>n===null?'未知':Number(n.toFixed(4)).toString();
 const markdown=`# 损失情景与分位数（D053，合成、待复核）

${input.label}；输入声明的互斥情景概率，非实测/校准概率。

| 情景 | 概率基点 | 损失 |
|---|---|---|
`+input.scenarios.map(s=>`| ${s.id} | ${fmt(s.probabilityBps)} | ${fmt(s.loss)} |`).join('\n')+`\n\n已知概率质量 ${knownMass}/10000；已知子集期望贡献（非总期望） ${fmt(knownContribution)}；完整表期望损失 ${fmt(expectedLoss)}；${input.confidenceBps}/10000离散损失分位数 ${fmt(quantile)}。\n\n只有概率完整且总和为10000、损失均已知才报告总期望与分位数。缺失不补零；分位数为累计概率首次达到输入阈值的损失，不是最大损失、风险承受政策或真实预测。不执行风险处置或外部动作。\n`;
 return {knownMass,knownContribution,expectedLoss,quantile,sideEffects:[],markdown,contentHash:createHash('sha256').update(markdown).digest('hex')};
}
