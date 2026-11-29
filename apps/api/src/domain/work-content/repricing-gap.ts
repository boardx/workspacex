import {createHash} from 'node:crypto';
import {BusinessInput} from '@repo/contracts/repricing-candidates';
export function evaluateRepricing(raw:unknown){
 const input=BusinessInput.parse(raw);if(input.sourceProjectId!==input.projectId||input.sources.some(s=>s.sourceProjectId!==input.projectId))throw Error('DECLARED_SCOPE_REFUSED');
 const sourceIds=new Set(input.sources.map(s=>s.id));if(sourceIds.size!==input.sources.length)throw Error('DUPLICATE_SOURCE');
 if(new Set(input.positions.map(p=>p.id)).size!==input.positions.length||new Set(input.buckets.map(b=>b.id)).size!==input.buckets.length)throw Error('DUPLICATE_POSITION_OR_BUCKET');
 if(input.buckets.some((b,i)=>i>0&&b.throughDays<=input.buckets[i-1]!.throughDays)||input.buckets.at(-1)!.throughDays!==input.horizonDays)throw Error('INVALID_BUCKET_COVERAGE');
 for(const p of input.positions){if(!sourceIds.has(p.sourceId))throw Error('UNKNOWN_SOURCE');if(!p.reprices&&p.resetDays!==null)throw Error('NON_REPRICING_WITH_RESET');if(p.reprices&&p.resetDays!==null&&p.resetDays>input.horizonDays)throw Error('RESET_AFTER_HORIZON');}
 const rows=input.positions.map(p=>{const bucket=!p.reprices?'beyond-horizon':p.resetDays===null?'unknown-reset':input.buckets.find(b=>p.resetDays!<=b.throughDays)!.id;
 const deltaNiiMinor=!p.reprices?0:p.balanceMinor===null||p.resetDays===null||p.betaBps===null||input.shockBps===null?null:(p.side==='asset'?1:-1)*p.balanceMinor*(input.shockBps/10000)*(p.betaBps/10000)*(input.horizonDays-p.resetDays)/input.yearDays;
 if(deltaNiiMinor!==null&&(!Number.isFinite(deltaNiiMinor)||Math.abs(deltaNiiMinor)>Number.MAX_SAFE_INTEGER))throw Error('NUMERIC_RANGE_EXCEEDED');return {...p,bucket,deltaNiiMinor};});
 const unassigned=rows.filter(p=>p.bucket==='unknown-reset').map(p=>p.id),sum=(a:typeof rows,key:'balanceMinor'|'deltaNiiMinor')=>a.some(p=>p[key]===null)?null:a.reduce((n,p)=>n+p[key]!,0);
 const buckets=input.buckets.map(b=>{const group=rows.filter(p=>p.bucket===b.id),assetMinor=unassigned.length?null:sum(group.filter(p=>p.side==='asset'),'balanceMinor'),liabilityMinor=unassigned.length?null:sum(group.filter(p=>p.side==='liability'),'balanceMinor');return {...b,assetMinor,liabilityMinor,gapMinor:assetMinor===null||liabilityMinor===null?null:assetMinor-liabilityMinor,deltaNiiMinor:unassigned.length?null:sum(group,'deltaNiiMinor')};});
 const totalDeltaNiiMinor=sum(rows,'deltaNiiMinor'),status=unassigned.length||totalDeltaNiiMinor===null?'needs_position_data':'declared_sensitivity_only';
 if(totalDeltaNiiMinor!==null&&(!Number.isFinite(totalDeltaNiiMinor)||Math.abs(totalDeltaNiiMinor)>Number.MAX_SAFE_INTEGER))throw Error('NUMERIC_RANGE_EXCEEDED');
 const fmt=(v:number|null)=>v===null?'未知':Number(v.toFixed(6)).toString();
 const markdown='# 声明重定价期限与利率敏感性（D022，合成待复核）\n\n固定余额、单次平行利率冲击、声明传导比例与日数约定；不是KYC/AML、授信、监管计量或投资建议。仅分析在窗口内重定价的声明头寸，窗口外必须显式标不重定价；归期未知不推断完整分桶。\n\n| 桶（截至日，含边界） | 资产最小单位 | 负债最小单位 | 净缺口 | ΔNII最小单位 |\n|---|---|---|---|---|\n'+buckets.map(b=>`| ${b.id} (${b.throughDays}) | ${fmt(b.assetMinor)} | ${fmt(b.liabilityMinor)} | ${fmt(b.gapMinor)} | ${fmt(b.deltaNiiMinor)} |`).join('\n')+`\n\n总ΔNII ${fmt(totalDeltaNiiMinor)}；状态 ${status}；未归期 ${unassigned.join(',')||'无'}；冲击bps ${fmt(input.shockBps)}；窗口 ${input.horizonDays}日；年基数 ${input.yearDays}；币种 ${input.currency}。\n\n`+rows.map(p=>`- ${p.id}: ${p.side}, 桶 ${p.bucket}, reset ${fmt(p.resetDays)}, beta bps ${fmt(p.betaBps)}, ΔNII ${fmt(p.deltaNiiMinor)}, 来源 ${p.sourceId}`).join('\n')+'\n\n冲击从下一重定价日至窗口末按简单计息近似；不含余额迁移、利率底限、复利、行为校准或经济价值估值。不交易、不联系账户、不改变利率或银行记录。\n';
 return {rows,buckets,unassigned,totalDeltaNiiMinor,status,markdown,contentHash:createHash('sha256').update(markdown).digest('hex')};
}
