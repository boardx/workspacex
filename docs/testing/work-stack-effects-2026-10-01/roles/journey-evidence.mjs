import {createHash} from 'node:crypto';

/** Evidence assessment only. Never approves a role, Skill, permission or release.
 * Facts must originate from a real entry-point run and its persisted readback. */
export function assessBusinessJourney(identity, facts) {
  if (!facts) return {technicalStatus:'NOT_RUN',readiness:'BLOCKED',reasons:['NO_BUSINESS_JOURNEY_EVIDENCE']};
  const reasons=[];
  if(facts.caseStatus!=='passed')reasons.push('CASE_NOT_PASSED');
  if(facts.roleRef!==identity.engineeringId||facts.originalId!==identity.originalId)reasons.push('ROLE_IDENTITY_MISMATCH');
  if(!facts.agentId||!facts.agentVersionId)reasons.push('UNPINNED_AGENT');
  if(!facts.businessInput?.trim()||!facts.workflow?.key||!Number.isInteger(facts.workflow?.version))reasons.push('BUSINESS_INPUT_OR_WORKFLOW_MISSING');
  if(!facts.artifact?.artifactId||!facts.artifact?.versionId||!facts.artifact?.contentHash||!facts.artifact?.markdown?.trim())reasons.push('BUSINESS_ARTIFACT_MISSING');
  if(!facts.refresh?.verified||facts.refresh?.artifactId!==facts.artifact?.artifactId||facts.refresh?.versionId!==facts.artifact?.versionId||facts.refresh?.contentHash!==facts.artifact?.contentHash)reasons.push('READBACK_MISMATCH');
  if(!facts.sourceEvidence||!facts.upstream)reasons.push('EVIDENCE_OR_UPSTREAM_UNDECLARED');
  const technicalStatus=reasons.length?'INCOMPLETE':facts.upstream==='controlled'?'CONTROLLED_TECHNICAL_PASS':'TECHNICAL_PASS';
  const blockers=[...reasons];
  if(!facts.ordinaryMemberBusinessEntryVerified)blockers.push('ORDINARY_MEMBER_BUSINESS_ENTRY_NOT_VERIFIED');
  if(!facts.isolationDenialEvidence)blockers.push('BUSINESS_RESOURCE_ISOLATION_NOT_VERIFIED');
  const pins=facts.dependencyVersions??[];
  if(!pins.length||pins.some(p=>!p.stableId||!p.versionId||!p.semanticVersion||!p.digestKind||!/^[a-f0-9]{64}$/.test(p.digest??'')))blockers.push('EXACT_DEPENDENCY_PINS_NOT_CAPTURED');
  const qualification=facts.exactVersionQualificationEvidence;
  if(!qualification?.allPassed||pins.some(p=>!qualification.bindings?.some(q=>q.stableId===p.stableId&&q.versionId===p.versionId&&q.semanticVersion===p.semanticVersion&&q.digest===p.digest&&q.digestKind===p.digestKind)))blockers.push('EXACT_VERSION_QUALIFICATION_NOT_VERIFIED');
  if(!facts.professionalQualityEvidence?.passed||!facts.professionalQualityEvidence?.reportRef)blockers.push('PROFESSIONAL_QUALITY_NOT_VERIFIED');
  if(facts.upstream==='controlled')blockers.push('CONTROLLED_UPSTREAM_ONLY');
  return {technicalStatus,readiness:blockers.length?'BLOCKED':'REVIEWABLE',reasons:blockers};
}

/** Detect shared generic output even when storage ids/hashes differ per run. */
export function duplicateBusinessOutputs(journeys) {
  const groups=new Map();
  for(const j of journeys){
    if(!j.artifact?.markdown?.trim())continue;
    const body=j.artifact.markdown.replace(/\r\n/g,'\n').trim();
    const digest=createHash('sha256').update(body).digest('hex');
    const roles=groups.get(digest)??new Set();roles.add(j.roleRef);groups.set(digest,roles);
  }
  return [...groups].filter(([,roles])=>roles.size>1).map(([digest,roles])=>({digest,roles:[...roles].sort(),reason:'SHARED_BUSINESS_OUTPUT_REQUIRES_INDEPENDENT_REVIEW'}));
}

/** Candidate product runs are counted separately from installed Agent/Skill journeys. */
export function assessCandidateProductJourney(identity, observed, currentCoordinates, declaredExecutor){
 const staleDefinition=currentCoordinates&&Object.keys(currentCoordinates).some(key=>currentCoordinates[key]!==declaredExecutor?.[key]);
 if(staleDefinition)return {technicalStatus:'STALE',readiness:'BLOCKED',reasons:['CANDIDATE_EXECUTOR_SOURCE_COORDINATE_MISMATCH']};
 if(!observed)return {technicalStatus:'NOT_RUN',readiness:'BLOCKED',reasons:['NO_CANDIDATE_PRODUCT_EVIDENCE']};
 const d=observed.data??{},reasons=[];
 if(observed.caseStatus!=='passed')reasons.push('CASE_NOT_PASSED');
 if(d.roleRef!==identity.engineeringId||d.originalId!==identity.originalId)reasons.push('ROLE_IDENTITY_MISMATCH');
 if(d.candidateOnly!==true||d.officialAgentInstalled!==false||d.qualifiedSkill!==false||d.nativeAgentSession!==false)reasons.push('CANDIDATE_SCOPE_NOT_PRESERVED');
 const a=d.first,b=d.corrected;
 for(const r of [a,b]){
  if(!r?.artifactId||!r.versionId||!r.contentHash||!r.run?.markdown?.trim()||r.run?.markdownDigest!==createHash('sha256').update(r.run?.markdown??'').digest('hex'))reasons.push('CANDIDATE_ARTIFACT_INVALID');
  if(!r?.run?.executor?.version||![r.run.executor.sourceDigest,r.run.executor.adapterDigest,r.run.executor.dependencyLockDigest].every(d=>/^[a-f0-9]{64}$/.test(d??'')))reasons.push('CANDIDATE_DEPENDENCY_NOT_PINNED');
  if(currentCoordinates&&['version',...Object.keys(currentCoordinates)].some(key=>r?.run?.executor?.[key]!==declaredExecutor?.[key]))reasons.push('CANDIDATE_EVIDENCE_COORDINATE_STALE');
  if(r?.run?.roleRef!==identity.engineeringId||r?.run?.originalId!==identity.originalId)reasons.push('ROLE_IDENTITY_MISMATCH');
 }
 if(a?.versionId===b?.versionId||a?.run?.markdownDigest===b?.run?.markdownDigest)reasons.push('DISTINCT_BUSINESS_OUTPUT_NOT_VERIFIED');
 if(d.refreshSameVersion!==true)reasons.push('READBACK_NOT_VERIFIED');
 if(d.refused?.status!==403||!Array.isArray(d.audits)||![a,b].every(r=>d.audits.some(e=>e.version_id===r?.versionId&&e.creator_kind==='user'&&e.agent_run_id===null)))reasons.push('NATIVE_ARTIFACT_OR_DENIAL_AUDIT_MISSING');
 return {technicalStatus:reasons.length?'INCOMPLETE':'CONTROLLED_CANDIDATE_PRODUCT_PASS',readiness:'BLOCKED',reasons:[...new Set([...reasons,'OFFICIAL_ROLE_INSTALLATION_AND_SKILL_QUALIFICATION_NOT_ESTABLISHED'])]};
}

/** Completion guard only. Consumes existing classifiers; never grants role/Skill qualification. */
export function assessGoal64(roles,formalAcceptanceCount){
 const ids=roles.map(r=>r.engineeringId),expected=Array.from({length:64},(_,i)=>'D'+String(i+1).padStart(3,'0'));
 if(roles.length!==64||new Set(ids).size!==64||expected.some(id=>!ids.includes(id)))throw Error('GOAL64_IDENTITY_DENOMINATOR_INVALID');
 if(!Number.isInteger(formalAcceptanceCount)||formalAcceptanceCount<0||formalAcceptanceCount>64)throw Error('GOAL64_FORMAL_COUNT_INVALID');
 const candidate=r=>r.candidateProductAssessment?.technicalStatus==='CONTROLLED_CANDIDATE_PRODUCT_PASS';
 const business=r=>candidate(r)||r.businessAssessment?.technicalStatus==='CONTROLLED_TECHNICAL_PASS';
 const coverage=roles.filter(r=>r.runtimeDefinition||candidate(r)).length,positive=roles.filter(business).length,declaredComplete=roles.filter(r=>r.fullRoleAcceptance==='COMPLETE').length;
 const consistent=declaredComplete===formalAcceptanceCount;
 return {id:'GOAL-64',isComplete:consistent&&coverage===64&&positive===64&&formalAcceptanceCount===64,developmentMilestoneComplete:coverage===64,formalEvidenceConsistent:consistent,controlledPositiveBusinessJourneys:{numerator:positive,denominator:64,percent:positive/64*100,rule:'Distinct controlled candidate/business journeys only; source definitions, ordinary chat and refusal-only evidence excluded.'},remainingPositiveBusinessJourneyRoleIds:roles.filter(r=>!business(r)).map(r=>r.engineeringId),remainingFormalRoles:64-formalAcceptanceCount,releaseAuthorized:false,continuationRule:'Continue missing positive role journeys and legitimate formal gates; preserve external prerequisites and human approval boundaries. Development100 is not goal completion.'};
}
