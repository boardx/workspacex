'use strict';
// Original deterministic supplied-structured-material compiler. No model/network/authority/publication.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const key=r=>JSON.stringify([r.kind,r.id,r.version]);
const fail=(code,detail)=>{throw Object.assign(new Error(code),{code,detail});};
function compile(x){
 if(x.syntheticOnly!==true)fail('E_SOURCE_FORBIDDEN','candidate accepts synthetic supplied material only');
 if(x.mode==='revise'&&!x.currentSopRef)fail('E_REVISE_WITHOUT_CURRENT');
 if(!x.sources?.length||!x.materials?.length)fail('E_INSUFFICIENT_SOURCE');
 const declared=new Set(x.sources.map(key));if(declared.size!==x.sources.length)fail('E_INVARIANT_FAILED','duplicate source');
 // Refuse missing/excess/duplicate source snapshots; never silently compile a partial view.
 if(x.materials.length!==x.sources.length||new Set(x.materials.map(m=>key(m.ref))).size!==declared.size||x.materials.some(m=>!declared.has(key(m.ref))))fail('E_SOURCE_FORBIDDEN','source snapshot set mismatch');
 const m=x.materials[0];
 if(!m.steps?.length||m.processName!==x.processName)fail('E_INSUFFICIENT_SOURCE');
 // Multi-source conflicting process bodies are not reconciled by guessing timestamps/authority.
 if(x.materials.some(a=>JSON.stringify({...a,ref:null})!==JSON.stringify({...m,ref:null})))fail('E_SOURCE_CONFLICT_UNRESOLVABLE');
 const gaps=[],add=(kind,question,stepId)=>gaps.push({kind,question,...(stepId?{stepId}:{})});
 for(const field of ['trigger','endState','purpose'])if(!m[field]?.trim())add('boundary',`Source does not specify ${field}`);
 if(!m.scopeIn.length) add('boundary','Source does not specify included scope');
 const ids=new Set(m.steps.map(s=>s.id)),roles=new Map(m.roles.map(r=>[r.role,r]));
 if(ids.size!==m.steps.length||!ids.has('S1')||roles.size!==m.roles.length)fail('E_INVARIANT_FAILED','I1/I2 duplicate identities or missing S1');
 const improvement=new Set((x.improvementRefs??[]).map(r=>r.kind+':'+r.id));
 const edges=new Map();
 for(let i=0;i<m.steps.length;i++){
  const s=m.steps[i],next=m.steps[i+1]?.id??'END';
  if(!roles.has(s.performerRole)||roles.get(s.performerRole).raci[s.id]!=='R'||m.roles.filter(r=>r.raci[s.id]==='A').length!==1)fail('E_INVARIANT_FAILED','I3:'+s.id);
  if(!s.evidence?.length||s.evidence.some(r=>!declared.has(key(r))))fail('E_INVARIANT_FAILED','I5:'+s.id);
  if(s.changeOrigin&&s.changeOrigin.kind!=='as-is'&&!improvement.has(s.changeOrigin.kind+':'+s.changeOrigin.id))fail('E_INVARIANT_FAILED','I5 change origin:'+s.id);
  if(s.critical&&(!s.record?.what?.trim()||!s.record?.where?.trim()))fail('E_INVARIANT_FAILED','I4 missing critical record:'+s.id);
  if(s.irreversible&&!s.rollback?.trim())fail('E_INVARIANT_FAILED','I4 rollback/confirmation unverified:'+s.id);
  if(/适当|及时|必要时|as needed|appropriately|ASAP/i.test(s.action))fail('E_INVARIANT_FAILED','I6 indeterminate source action:'+s.id);
  if(/\band\b|以及|并且|并提交/i.test(s.action))add('acceptance','Source action may combine independent actions; requires source-author split',s.id);
  if(!s.action.trim()||!s.output.trim())add('acceptance','Step lacks observable source action or output',s.id);
  if(x.audience.literacy==='operator'&&(/\p{Script=Han}/u.test(s.action)?[...s.action].length>40:s.action.trim().split(/\s+/).length>25))add('acceptance','Operator action exceeds contract readability bound',s.id);
  const targets=s.decision?[s.decision.ifTrue,s.decision.ifFalse]:[next];
  if(targets.some(t=>t!=='END'&&!ids.has(t)))fail('E_INVARIANT_FAILED','I1 dangling branch:'+s.id);
  if(s.decision&&!s.decision.criterion.trim())add('threshold','Decision criterion absent in source',s.id);
  edges.set(s.id,targets);
 }
 const visit=start=>{const seen=new Set(),queue=[start];while(queue.length){const n=queue.shift();if(seen.has(n))continue;seen.add(n);for(const t of edges.get(n)??[])queue.push(t);}return seen;};
 const reached=visit('S1');if(!reached.has('END')||[...ids].some(id=>!reached.has(id))||[...ids].some(id=>!visit(id).has('END')))fail('E_INVARIANT_FAILED','I2 unreachable step or no end path');
 for(const e of m.exceptions)if(!roles.has(e.escalateTo)||e.evidence.some(r=>!declared.has(key(r))))fail('E_INVARIANT_FAILED','exception source/role');
 // Candidate does not resolve S162: no caller-provided KPI link/number is treated as its output.
 for(const metric of m.metrics){if(metric.stepId&&!ids.has(metric.stepId))fail('E_INVARIANT_FAILED','metric step absent');if(metric.target===null)add('threshold','Source metric target unknown: '+metric.name);}
 if(m.metrics.some(metric=>metric.kpiRef))fail('E_SOURCE_FORBIDDEN','S162 exact output adapter not implemented');
 const authorityRoles=m.roles.map(r=>r.role);if(!authorityRoles.includes(m.documentOwnerRole))fail('E_INVARIANT_FAILED','document owner role absent');
 const approver=authorityRoles.find(r=>r!==m.documentOwnerRole);if(!approver)fail('E_INVARIANT_FAILED','I10 distinct drafter/approver');
 const slot=role=>({role,signedBy:null,signedAt:null});
 const digest=crypto.createHash('sha256').update(JSON.stringify(x)).digest('hex');
 return {status:'draft',readiness:gaps.length?'blocked':'ready-for-review',processName:x.processName,purpose:m.purpose,scopeIn:m.scopeIn,scopeOut:m.scopeOut,trigger:m.trigger,endState:m.endState,roles:m.roles,roleMappings:[],steps:m.steps,exceptions:m.exceptions,removedSteps:[],metrics:m.metrics,approvalBlock:{drafter:slot(m.documentOwnerRole),reviewer:slot(approver),approver:slot(approver)},glossary:m.glossary,gaps,complianceFlags:[{code:'CANDIDATE_STRUCTURED_SOURCE_ONLY',note:'Supplied synthetic facts only; no authorization/semantic extraction/regulatory judgement or human signature.'}],docControl:{draftId:'sop-'+digest.slice(0,24),version:'0.1.0',ownerRole:m.documentOwnerRole,reviewCadence:m.reviewCadence,...(x.mode==='revise'?{supersedes:x.currentSopRef.id+'@'+x.currentSopRef.version}:{})},provenance:x.sources};
}
module.exports={compile};
if(require.main===module){const input=JSON.parse(fs.readFileSync(path.join(process.env.SKILL_SANDBOX_INPUT_DIR,'request.json'),'utf8'));fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR,'sop-draft.json'),JSON.stringify(compile(input),null,2));}
