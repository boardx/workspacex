import {BusinessInput} from '@repo/contracts/analytics-candidates';
import {createHash} from 'node:crypto';
/** Ratio-of-sums for disjoint supplied cohorts, never an average of cohort percentages. */
export function aggregateMetric(raw:unknown){const input=BusinessInput.parse(raw);
 if(input.sourceProjectId!==input.projectId||input.sources.some(s=>s.sourceProjectId!==input.projectId))throw Error('DECLARED_SCOPE_REFUSED');
 if(new Set(input.sources.map(s=>s.id)).size!==input.sources.length||new Set(input.cohorts.map(c=>c.id)).size!==input.cohorts.length)throw Error('DUPLICATE_ID');
 for(const c of input.cohorts)if(c.successes!==null&&c.trials!==null&&c.successes>c.trials)throw Error('NUMERATOR_EXCEEDS_DENOMINATOR');
 const rows=input.cohorts.map(c=>({...c,rate:c.successes===null||c.trials===null||c.trials===0?null:c.successes/c.trials,status:c.successes===null||c.trials===null?'missing-data':c.trials===0?'zero-denominator':'observed'}));
 const known=rows.filter(r=>r.successes!==null&&r.trials!==null),successes=known.reduce((s,r)=>s+r.successes!,0),trials=known.reduce((s,r)=>s+r.trials!,0);const allKnown=known.length===rows.length,knownRate=trials===0?null:successes/trials,fullRate=allKnown?knownRate:null;
 const pct=(r:number|null)=>r===null?'未知':(r*100).toFixed(4)+'%';
 const markdown=`# 指标分母与缺失分析（D040，合成、待复核）\n\n${input.label}；指标 ${input.metric}；范围 ${input.population}。声明各组互斥且口径一致，未读取SQL或验证源总体。\n\n| 分组 | 成功数 | 分母 | 比例 | 状态 |\n|---|---|---|---|---|\n`+rows.map(r=>`| ${r.id} | ${r.successes??'未知'} | ${r.trials??'未知'} | ${pct(r.rate)} | ${r.status} |`).join('\n')+`\n\n完整字段分组 ${known.length}/${rows.length}；已知子集成功数 ${successes}，分母 ${trials}，子集比例 ${pct(knownRate)}；全部声明分组比例 ${pct(fullRate)}。\n`+(!allKnown?'缺失分组未补零，已知子集不是总体；未知分母时无法声明加权覆盖率。\n':'')+'合计采用成功数之和/分母之和，不平均分组百分比。零分母不记0%。声明分组不证明总体完整、因果效应或统计显著性，不写仓库或发送报告。\n';
 return {rows,knownCohorts:known.length,successes,trials,knownRate,fullRate,sideEffects:[],markdown,contentHash:createHash('sha256').update(markdown).digest('hex')};}
