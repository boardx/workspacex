import {PrdCandidateDraft} from '@repo/contracts/prd-candidate';
import {z} from 'zod';

type Draft=z.infer<typeof PrdCandidateDraft>;
export type PrdReviewIssue={code:string;ref:string};
const vagueTerms = {
 "zh-CN": /快速|及时|友好|直观|合理|大量|尽量/u,
 "en-US": /\b(?:fast|quick|user-friendly|intuitive|seamless|reasonable|many)\b/iu,
};
function reviewAcceptance(draft:Draft):PrdReviewIssue[]{
 const issues:PrdReviewIssue[]=[];
 const goals=new Set(draft.goals.map(goal=>goal.goalId));
 const criteria=new Set<string>();
 const vague=vagueTerms[draft.locale];
 for(const requirement of draft.requirements){
  if(requirement.acceptance.length&&!requirement.acceptance.some(item=>item.polarity==='positive')){
   issues.push({code:'POSITIVE_CRITERION_REQUIRED',ref:requirement.requirementId});
  }
  for(const criterion of requirement.acceptance){
   const ref=criterion.criterionId;
   if(!ref.startsWith(`${requirement.requirementId}.AC`))issues.push({code:'CRITERION_ID_MISMATCH',ref});
   if(criteria.has(ref))issues.push({code:'DUPLICATE_CRITERION_ID',ref});
   criteria.add(ref);
   if(criterion.verifiableBy==='analytics'&&(!criterion.goalId||!goals.has(criterion.goalId)))issues.push({code:'ANALYTICS_GOAL_MISSING',ref});
   if([criterion.given,criterion.when,criterion.then].some(text=>vague.test(text)))issues.push({code:'VAGUE_CRITERION',ref});
  }
 }
 return issues;
}
// These syntactic signals leave ambiguous architecture wording to the semantic reviewer.
const implementationMarkers = [
  /\b(?:GET|POST|PUT|PATCH|DELETE)\s+\/[^\s,;。]+/u,
  /(?:^|\s)\/api\/[a-zA-Z0-9_/-]+/u,
  /\b(?:React|Next\.js|Vue\.js|Angular|PostgreSQL|Django|FastAPI)\b/u,
  /(?:\btable\b|表)\s*[`"]?[a-z][a-z0-9]*_[a-z0-9_]+/iu,
  /\b\d+(?:\.\d+)?\s*px\b/iu,
  /(?:^|[\s(：:])#(?=[\da-f]*[a-f])(?:[\da-f]{8}|[\da-f]{6}|[\da-f]{4}|[\da-f]{3})(?![\da-f])/iu,
];
function hasImplementationLeak(requirement:Draft["requirements"][number]):boolean{
 return requirement.flags.includes('implementationLeak')||implementationMarkers.some(marker=>marker.test(requirement.text));
}

/** Development review helper, NOT a Skill executor, qualification grader or human approval. */
export function reviewCandidateRevision(previous:Draft,next:Draft):PrdReviewIssue[]{
 const issues:PrdReviewIssue[]=[];
 if(previous.documentId!==next.documentId)issues.push({code:'DOCUMENT_MISMATCH',ref:next.documentId});
 const before=new Set(previous.requirements.map(r=>r.requirementId));
 const oldRetired=new Map(previous.retired.map(r=>[r.requirementId,r]));
 const after=new Set(next.requirements.map(r=>r.requirementId));
 const retired=new Set(next.retired.map(r=>r.requirementId));
 const max=Math.max(0,...[...before,...oldRetired.keys()].map(id=>Number(id.slice(4))));
 if(after.size!==next.requirements.length||retired.size!==next.retired.length)issues.push({code:'DUPLICATE_ID',ref:next.documentId});
 for(const id of oldRetired.keys())if(!retired.has(id))issues.push({code:'RETIREMENT_LOST',ref:id});
 for(const item of next.retired){
  const old=oldRetired.get(item.requirementId);
  if(old&&old.retiredInVersion!==item.retiredInVersion)issues.push({code:'RETIREMENT_COORDINATE_CHANGED',ref:item.requirementId});
  if(!old&&!before.has(item.requirementId))issues.push({code:'RETIREMENT_WITHOUT_PRIOR_REQUIREMENT',ref:item.requirementId});
 }
 for(const id of before)if(!after.has(id)&&!retired.has(id))issues.push({code:'REMOVAL_NOT_RETIRED',ref:id});
 for(const r of next.requirements){
  const id=r.requirementId;
  if(retired.has(id)||oldRetired.has(id))issues.push({code:'RETIRED_ID_REUSED',ref:id});
  if(!before.has(id)&&(Number(id.slice(4))<=max||r.changeKind!=='new'))issues.push({code:'NEW_ID_NOT_MONOTONIC',ref:id});
  const old=previous.requirements.find(item=>item.requirementId===id);
  if(old&&old.text!==r.text&&!['reworded','semantics-changed'].includes(r.changeKind??''))issues.push({code:'CHANGE_NOT_DECLARED',ref:id});
 }
 const added=next.requirements.filter(r=>!before.has(r.requirementId));
 // Conservative subset: no caller-declared scopeChangeAck; no semantic non-goal inference.
 const cut=[...before].some(id=>!after.has(id)&&retired.has(id));
 if(added.length&&!cut&&!next.timelineImpact?.trim())issues.push({code:'SCOPE_GROWTH_UNBALANCED',ref:next.documentId});
 const leaks=next.requirements.filter(hasImplementationLeak).map(r=>({code:'implementation-leak',ref:r.requirementId}));
 return [...issues,...leaks,...reviewAcceptance(next)];
}

export type PrdSnapshot={documentId:string;versionId:string;body:Draft};
export interface PrdReviewReader{
 /** Implementation MUST authorize org + caller + exact immutable version before returning bytes. */
 read(orgId:string,userId:string,ref:{documentId:string;versionId:string}):Promise<PrdSnapshot|null>;
}
/** Read-only structural preflight. No semantic VAGUE classifier, model, persistence or workflow start. */
export async function inspectCandidateReadiness(reader:PrdReviewReader,orgId:string,userId:string,ref:{documentId:string;versionId:string}){
 const snapshot=await reader.read(orgId,userId,ref);
 if(!snapshot)throw new Error('EVIDENCE_UNAVAILABLE'); // no existence disclosure
 if(snapshot.documentId!==ref.documentId||snapshot.versionId!==ref.versionId||snapshot.body.documentId!==ref.documentId)throw new Error('REFERENCE_MISMATCH');
 const blockers=collectPrdStructuralBlockers({questions:snapshot.body.openQuestions.map(q=>({id:q.questionId,blocking:q.blocking})),requirements:snapshot.body.requirements.map(r=>({id:r.requirementId,hasAcceptance:r.acceptance.length>0,implementationLeak:hasImplementationLeak(r)})),goals:snapshot.body.goals.map(g=>({id:g.goalId,metricPending:g.metricPending}))});
 return {qualification:'DEVELOPMENT_STRUCTURAL_PREFLIGHT_NOT_S067_READINESS' as const,reference:ref,blockers:[...blockers,...reviewAcceptance(snapshot.body)],requiresSemanticReview:true as const,writes:false as const};
}

/** Known deterministic facts only. Missing optional sections are UNCHECKED, not evidence of readiness. */
export function collectPrdStructuralBlockers(input:{questions:readonly {id:string;blocking:boolean}[];requirements?:readonly {id:string;hasAcceptance:boolean;implementationLeak:boolean}[];goals?:readonly {id:string;metricPending:boolean}[]}):PrdReviewIssue[]{
 const blockers:PrdReviewIssue[]=[];
 for(const q of input.questions)if(q.blocking)blockers.push({code:'blocking-question',ref:q.id});
 for(const r of input.requirements??[]){if(!r.hasAcceptance)blockers.push({code:'no-criterion',ref:r.id});if(r.implementationLeak)blockers.push({code:'implementation-leak',ref:r.id});}
 for(const g of input.goals??[])if(g.metricPending)blockers.push({code:'metric-pending',ref:g.id});
 return blockers;
}
