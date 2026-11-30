import {createHash} from 'node:crypto';
import * as C from '@repo/contracts/controlled-sprint';
import {PrdArtifact} from '@repo/contracts/work-content';
import type {z} from 'zod';
export function buildControlledSprint(input:z.infer<typeof C.Input>,prd:z.infer<typeof PrdArtifact>,approvalGateId:string,targetReviewDigest?:string,carryoverPressure?:z.infer<typeof C.CarryoverPressure>){
 input=C.Input.parse(input);
 const days=(Date.parse(input.end+'T00:00:00Z')-Date.parse(input.start+'T00:00:00Z'))/86400000+1;
 if(days<1||days>30)throw Error('SPRINT_WINDOW_INVALID');
 if(new Set(input.items.map(i=>i.id)).size!==input.items.length||new Set(input.items.map(i=>i.requirementId)).size!==input.items.length)throw Error('SPRINT_DUPLICATE_ITEM');
 if(new Set(prd.requirements.map(r=>r.id)).size!==prd.requirements.length)throw Error('SPRINT_AMBIGUOUS_REQUIREMENT');
 const requirements=new Map(prd.requirements.map(r=>[r.id,r]));
 if(input.items.some(i=>!requirements.has(i.requirementId)))throw Error('SPRINT_UNKNOWN_REQUIREMENT');
 const estimated = input.items.flatMap(item => item.estimateHours === null ? [] : [{ ...item, estimateHours: item.estimateHours }]);
 if (estimated.length === 0) throw Error('SPRINT_ESTIMATE_UNKNOWN');
 const needsEstimateRequirementIds = input.items.filter(item => item.estimateHours === null).map(item => item.requirementId);
 const pendingEstimateDetails = needsEstimateRequirementIds.map(requirementId => ({ requirementId, text: requirements.get(requirementId)!.text }));
 const scheduledRequirements = new Set(estimated.map(item => item.requirementId));
 const totalHours=estimated.reduce((s,i)=>s+i.estimateHours,0);if(totalHours>input.capacityHours)throw Error('SPRINT_CAPACITY_EXCEEDED');
 const body={kind:'controlled-sprint-proposal' as const,scope:'CONTROLLED_PLAN_ONLY_NOT_W030_ACCEPTANCE' as const,projectId:input.projectId,title:'受控 Sprint 计划草案',goal:input.goal,start:input.start,end:input.end,capacityHours:input.capacityHours,totalHours,remainingHours:input.capacityHours-totalHours,items:estimated.map(i=>({...i,text:requirements.get(i.requirementId)!.text})),deferredRequirementIds:prd.requirements.filter(r=>!scheduledRequirements.has(r.id)).map(r=>r.id),...(needsEstimateRequirementIds.length ? { needsEstimateRequirementIds, pendingEstimateDetails } : {}),source:{instanceId:input.sourceInstanceId,reference:input.reference,approvalGateId,...(targetReviewDigest?{targetReviewDigest}:{})},...(carryoverPressure?{carryoverPressure}:{}),estimationSource:'DECLARED_SYNTHETIC_NOT_TEAM_CONFIRMED' as const,prototypeVerification:'NOT_CONNECTED' as const,qualifiedSkillExecution:false as const,boardWrite:false as const};
 return C.Proposal.parse({...body,digest:createHash('sha256').update(JSON.stringify(body)).digest('hex')});
}
function renderPendingEstimates(p: z.infer<typeof C.Proposal>): string {
 const ids = p.needsEstimateRequirementIds;
 if (!ids?.length) return "";
 const heading = `待补估时（未纳入计划）：${ids.join("、")}。\n`;
 if (!p.pendingEstimateDetails?.length) return heading;
 const textById = new Map(p.pendingEstimateDetails.map(({ requirementId, text }) => [requirementId, text]));
 const asPlain = (value: string) => value.replace(/\s+/gu, " ").replace(/[\x26<>]/gu, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[character]!);
 return heading + ids.flatMap(id => {
   const text = textById.get(id);
   return text === undefined ? [] : [`- ${asPlain(id)}：${asPlain(text)}\n`];
 }).join("");
}

function renderCarryover(p: z.infer<typeof C.Proposal>): string {
 const summary = p.carryoverPressure;
 if (!summary) return "";
 const comparison = summary.status === "carryover-alone-exceeds-limit" ? "仅结转已超上限" : "仅结转未超上限，仍需核算新增工作";
 const chronic = summary.chronicCarryoverIds.length ? `；反复低估待拆分：${summary.chronicCarryoverIds.join("、")}` : "";
 return `\n合成结转预检：剩余 ${summary.remainingPersonDays} 人日 / 预检上限 ${summary.committedLoadLimitPersonDays} 人日（${comparison}${chronic}）。该预检不计入上述声明小时。\n`
   + `预检回执 ${summary.receipt.trialRunId} / ${summary.receipt.versionId} / ${summary.receipt.sha256}。\n`;
}

export function renderControlledSprint(p:z.infer<typeof C.Proposal>){return `# ${p.title}\n\n目标：${p.goal}\n\n期间 ${p.start} 至 ${p.end}；声明容量 ${p.capacityHours} 小时；计划 ${p.totalHours} 小时；余量 ${p.remainingHours} 小时。\n\n| 草案 | PRD需求 | 文字 | 声明估时h |\n|---|---|---|---|\n`+p.items.map(i=>`| ${i.id} | ${i.requirementId} | ${i.text.replaceAll('|','\\|').replaceAll('\n',' ')} | ${i.estimateHours} |`).join('\n')+`\n\n未纳入需求：${p.deferredRequirementIds.join(',')||'无'}。\n${renderPendingEstimates(p)}\n来源文件 ${p.source.reference.artifactId} / ${p.source.reference.versionId} / ${p.source.reference.contentHash}，批准门 ${p.source.approvalGateId}。\n${renderCarryover(p)}\n仅受控演练草案：估时由调用者声明、没有团队确认；未连接定稿原型；未执行合格S067/S076/S068/S070/S142，未形成真实团队承诺、未创建看板卡片、未启动外部分发。\n`;}
