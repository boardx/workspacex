// Original bounded field-presence method. Never an audit opinion or an external action.
'use strict';
const fs=require('node:fs');
const path=require('node:path');
const input=JSON.parse(fs.readFileSync(path.join(process.env.SKILL_SANDBOX_INPUT_DIR,'request.json'),'utf8'));
const fail=()=>{throw new Error('S086_CANDIDATE_INVALID_INPUT');};
const exact=(x,keys)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).every(k=>keys.includes(k))&&keys.every(k=>Object.hasOwn(x,k));
const text=(x,n)=>typeof x==='string'&&x.length>0&&x.length<=n;
const ref=x=>text(x,200)&&/^synthetic:[A-Za-z0-9:_-]+$/.test(x);
if(!exact(input,['intent','syntheticOnly','scope','samples'])||input.intent!=='control-field-checks'||input.syntheticOnly!==true||!exact(input.scope,['projectId','engagementRef'])||!text(input.scope.projectId,100)||!ref(input.scope.engagementRef)||!Array.isArray(input.samples)||!input.samples.length||input.samples.length>50)fail();
const seen=new Set();
for(const s of input.samples){
 if(!exact(s,['sampleId','sourceProjectId','sourceRef','requiredFields','fields'])||!text(s.sampleId,100)||seen.has(s.sampleId)||!text(s.sourceProjectId,100)||!ref(s.sourceRef)||!Array.isArray(s.requiredFields)||!s.requiredFields.length||s.requiredFields.length>30||s.requiredFields.some(k=>!text(k,100))||new Set(s.requiredFields).size!==s.requiredFields.length||!s.fields||typeof s.fields!=='object'||Array.isArray(s.fields)||Object.entries(s.fields).some(([k,v])=>k.length>100||!(v===null||typeof v==='boolean'||typeof v==='number'&&Number.isFinite(v)||typeof v==='string'&&v.length<=1000)))fail();seen.add(s.sampleId);
}
const workpapers=input.samples.map(s=>{
 if(s.sourceProjectId!==input.scope.projectId)return {sampleId:s.sampleId,status:'not-testable',missingFields:[],evidenceRefs:[],unknowns:['EVIDENCE_SCOPE_DENIED']};
 const missing=s.requiredFields.filter(k=>!Object.hasOwn(s.fields,k)||s.fields[k]===null||typeof s.fields[k]==='string'&&!s.fields[k].trim());
 return {sampleId:s.sampleId,status:missing.length?'exception':'fields-present',missingFields:missing,evidenceRefs:[s.sourceRef],unknowns:missing.map(k=>'MISSING_FIELD:'+k)};
});
const result={stableId:'S086',version:'0.1.0',status:'candidate-draft',summary:{total:workpapers.length,exceptions:workpapers.filter(w=>w.status==='exception').length,notTestable:workpapers.filter(w=>w.status==='not-testable').length},workpapers,assumptions:['Caller-supplied synthetic fields only; field presence does not prove control effectiveness.'],proposedActions:['Human reviewer must inspect original authorized evidence and evaluate control design and effectiveness.'],validation:'field-presence-only',riskFlags:['NOT_AUDIT_OPINION','SOURCE_AUTHENTICITY_UNVERIFIED'],humanDecisionRequired:true,professionalOpinion:'not-provided',sideEffects:[]};
fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR,'audit-support.json'),JSON.stringify(result,null,2));
