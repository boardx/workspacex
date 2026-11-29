import {createHash} from 'node:crypto';
import {BusinessInput} from '@repo/contracts/spc-candidates';
export function evaluateSpc(raw:unknown){
 const input=BusinessInput.parse(raw);if(input.sourceProjectId!==input.projectId||input.sources.some(s=>s.sourceProjectId!==input.projectId))throw Error('DECLARED_SCOPE_REFUSED');
 const sourceIds=new Set(input.sources.map(s=>s.id));if(sourceIds.size!==input.sources.length)throw Error('DUPLICATE_SOURCE');
 if(new Set(input.measurements.map(m=>m.id)).size!==input.measurements.length)throw Error('DUPLICATE_MEASUREMENT');if(input.measurements.some(m=>!sourceIds.has(m.sourceId)))throw Error('UNKNOWN_SOURCE');
 if(input.lowerSpec!==null&&input.upperSpec!==null&&input.lowerSpec>=input.upperSpec)throw Error('SPEC_ORDER_INVALID');
 const known=input.measurements.every(m=>m.value!==null),values=input.measurements.map(m=>m.value!);
 const mean=known?values.reduce((a,b)=>a+b,0)/values.length:null;
 const mr=known?values.slice(1).reduce((n,v,i)=>n+Math.abs(v-values[i]!),0)/(values.length-1):null;
 const sigma=mr===null?null:mr/1.128,lower=mean===null||sigma===null?null:mean-3*sigma,upper=mean===null||sigma===null?null:mean+3*sigma;
 const outliers=known&&lower!==null&&upper!==null?input.measurements.filter(m=>m.value!<lower||m.value!>upper).map(m=>m.id):[];
 const state=!known?'unknown':sigma===0?'zero_variation_unassessed':outliers.length?'signal_requires_investigation':'no_point_beyond_limits';
 const cp=sigma===null||sigma===0||input.lowerSpec===null||input.upperSpec===null?null:(input.upperSpec-input.lowerSpec)/(6*sigma);
 const cpk=sigma===null||sigma===0||mean===null||input.lowerSpec===null||input.upperSpec===null?null:Math.min(input.upperSpec-mean,mean-input.lowerSpec)/(3*sigma);
 const fmt=(x:number|null)=>x===null?'未知':Number(x.toFixed(6)).toString();
 const markdown='# I-MR过程信号与描述性能力（D013，合成待复核）\n\n按声明顺序的单值序列，MRbar/d2，d2=1.128；仅检测点超三西格玛，不声称完整SPC规则或稳定性认证。控制界限不等于规格界限。缺测不压缩时间序列，整体推断未知。\n\n'+`样本 ${values.length}；均值 ${fmt(mean)}；MRbar ${fmt(mr)}；估计sigma ${fmt(sigma)}；控制下限 ${fmt(lower)}；控制上限 ${fmt(upper)}。\n\n状态 ${state}；超界点 ${outliers.join(',')||'无或未知'}；描述性Cp ${fmt(cp)}；描述性Cpk ${fmt(cpk)}。\n\n`+input.measurements.map(m=>`- ${m.id}: ${fmt(m.value)}；来源 ${m.sourceId}`).join('\n')+'\n\n同批小样本仅作探索，不证明独立性、正态性、长期能力或产品合格，不自动调整生产参数。\n';
 return {mean,mr,sigma,lower,upper,state,outliers,cp,cpk,markdown,contentHash:createHash('sha256').update(markdown).digest('hex')};
}
