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
