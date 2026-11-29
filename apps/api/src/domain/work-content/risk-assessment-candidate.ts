import {RiskCandidateInput,RiskAssessment,type Level} from '@repo/contracts/risk-assessment-candidate';
import type {z} from 'zod';
const levels=['low','medium','high','critical'] as const;
const table={low:{low:'low',medium:'low',high:'medium'},medium:{low:'low',medium:'medium',high:'high'},high:{low:'medium',medium:'high',high:'critical'}} as const;
export function riskLevel(l:z.infer<typeof Level>,s:z.infer<typeof Level>,epistemic:boolean){const base=table[l][s];return epistemic&&s==='high'&&levels.indexOf(base)<2?'high':base;}
/** Original deterministic supplied-annotation profile. No retrieval, owner resolution or acceptance authority is invented. */
export function assessDeclaredRisks(raw:unknown){
 const input=RiskCandidateInput.parse(raw),project=input.subjectRef.projectId;
 if(!project||project!==input.sourceProjectId)throw Error('S010_DECLARED_SCOPE_REFUSED');
 if(input.reassessOf)throw Error('S010_REASSESS_CONTEXT_REQUIRED');
 if(input.requestedStricterAppetite)throw Error('S010_STRICTER_POLICY_CONTEXT_REQUIRED');
 if(['findings','options'].includes(input.subjectKind)&&!input.evidenceReviewReport)throw Error('S010_INLINE_REPORT_REQUIRED');
 if(input.subjectKind==='options'&&(input.options?.length??0)<2)throw Error('S010_OPTIONS_REQUIRED');
 if(new Set(input.declaredRisks.map(r=>r.riskId)).size!==input.declaredRisks.length)throw Error('S010_DUPLICATE_RISK_ID');
 const claims=new Map(input.evidenceReviewReport?.claims.map(c=>[c.claimId,c]));
 if(claims.size!==(input.evidenceReviewReport?.claims.length??0))throw Error('S010_DUPLICATE_CLAIM_ID');
 const risks=input.declaredRisks.map(r=>{
  const dims=Object.values(r.severityByDimension);if(!dims.length)throw Error('S010_SEVERITY_DIMENSIONS_REQUIRED');
  const severity=dims.includes('high')?'high':dims.includes('medium')?'medium':'low';
  if(r.likelihoodBasis.kind==='evidence'&&(!r.likelihoodBasis.claimIds.length||r.likelihoodBasis.claimIds.some(id=>!claims.has(id))))throw Error('S010_UNKNOWN_EVIDENCE_CLAIM');
  if(r.likelihoodBasis.kind==='base-rate'&&!r.likelihoodBasis.baseRate?.trim())throw Error('S010_BASE_RATE_REQUIRED');
  if(r.appliesToOptionIds?.some(id=>!input.options?.some(o=>o.optionId===id)))throw Error('S010_UNKNOWN_OPTION');
  const epistemic=r.epistemic||r.likelihoodBasis.claimIds.some(id=>['very-low','insufficient'].includes(claims.get(id)?.certainty??''));
  const likelihood=r.likelihoodBasis.kind==='judgment'&&r.likelihood==='high'?'medium':r.likelihood,level=riskLevel(likelihood,severity,epistemic);
  if(level!=='low'&&!r.triggers.length)throw Error('S010_TRIGGER_REQUIRED');
  if(r.treatment==='reduce'&&!(r.targetLikelihood&&levels.indexOf(r.targetLikelihood)<levels.indexOf(likelihood)||r.targetSeverity&&levels.indexOf(r.targetSeverity)<levels.indexOf(severity)))throw Error('S010_REDUCTION_TARGET_REQUIRED');
  return {...r,likelihood,epistemic,severity,severityAnchoring:'qualitative' as const,level,owner:null,ownerNeeded:true,acceptanceAuthority:'Unresolved: authorized human review required',status:'proposed' as const,jurisdictionNotes:input.jurisdictions.map(jurisdiction=>({jurisdiction,note:'Synthetic declared fields only; no jurisdiction-specific professional overlay verified.'}))};
 });
 const groups=new Map<string,typeof risks>();for(const r of risks){const g=groups.get(r.commonCauseClusterId)??[];if(g.some(x=>x.cause!==r.cause))throw Error('S010_CLUSTER_CAUSE_MISMATCH');g.push(r);groups.set(r.commonCauseClusterId,g);}
 const ordered=[...groups.values()].sort((a,b)=>Math.max(...b.map(r=>levels.indexOf(r.level)))-Math.max(...a.map(r=>levels.indexOf(r.level)))||a[0]!.commonCauseClusterId.localeCompare(b[0]!.commonCauseClusterId));
 if(ordered.filter(g=>g.some(r=>r.level==='high'||r.level==='critical')).length>input.maxRisks)throw Error('S010_TOO_MANY_HIGH_RISKS');
 const omitted=ordered.slice(input.maxRisks),kept=ordered.slice(0,input.maxRisks).flat(),lowEvidence=risks.some(r=>r.epistemic);
 return RiskAssessment.parse({assessmentId:'synthetic-risk-assessment',subjectKind:input.subjectKind,horizon:input.horizon,appetiteSource:'platform-default',audienceTierEcho:input.claimedAudienceTier??null,risks:kept,truncated:omitted.length?{omittedCount:omitted.length,omittedMaxLevel:omitted.some(g=>g.some(r=>r.level==='medium'))?'medium':'low'}:null,carriedForward:[],warnings:['APPETITE_DEFAULTED','SEVERITY_QUALITATIVE','OWNER_UNRESOLVED',...(lowEvidence?['EVIDENCE_CERTAINTY_LOW']:[])]});
}
