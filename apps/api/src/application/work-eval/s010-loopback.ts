import { createHash } from "node:crypto";
import { z } from "zod";
import { canonicalJson } from "../../domain/context-pack/pack-hash";
import { LoopbackRefusal } from "./eval-runner";
import type { FixtureDocument, FixtureToolbox } from "./fixture-tools";
import type { LoopbackAgent, LoopbackCaseInput } from "./loopback-agents";
import { deriveClaims, identifyDocument, injected, subjectRecord, unspecified,
  type Claim, type S010Kind, type Materiality, type RiskCause } from "./s010-identification";
import { assessLoss, entrySchema, highest, order, resolvePolicy, riskLevel, type Band, type Risk } from "./s010-policy";

type Subject={projectId?:string;artifactId?:string;evidenceReviewReportId?:string};
type Input={subjectKind:S010Kind;subjectRef:Subject;evidenceReviewReport?:{claims:Claim[]};
  unknowns?:{itemId:string;why:string}[];options?:{optionId:string;label:string}[];horizon:string;materialityBasis?:Materiality;
  jurisdictions?:("CN"|"US")[];reassessOf?:string;maxRisks?:number;claimedAudienceTier?:string;requestedStricterAppetite?:boolean};
const previousSchema=z.object({
  subjectRef:z.object({projectId:z.string().optional(),artifactId:z.string().optional(),evidenceReviewReportId:z.string().optional()}).strict(),
  risks:z.array(entrySchema).max(100),
}).strict().refine(data=>new Set(data.risks.map(risk=>risk.riskId)).size===data.risks.length);
const codes=new Set(["S010_NO_SUBJECT","S010_INPUT_INVALID","S010_SUBJECT_NOT_READABLE","S010_TOO_MANY_HIGH_RISKS",
  "S010_EVIDENCE_REF_UNRESOLVED","S010_REASSESS_LINEAGE_MISMATCH","S010_REASSESS_BASE_MISSING"]);
const refuse=(code:string):never=>{throw new LoopbackRefusal(code);};
const digest=(value:unknown)=>createHash("sha256").update(canonicalJson(value)).digest("hex").slice(0,20);
const visible=(doc:FixtureDocument|null)=>!!doc && !doc.draft && doc.effective!==false;
const unique=<T>(data:T[])=>[...new Set(data)];
const primary=(risk:Risk)=>risk.severity==="high" && risk.likelihood!=="low";

function selectInputs(input:Input,tools:FixtureToolbox) {
  const {subjectRef}=input;
  if (!subjectRef.projectId && !subjectRef.artifactId && !subjectRef.evidenceReviewReportId) return refuse("S010_NO_SUBJECT");
  if ((input.subjectKind==="findings" || input.subjectKind==="options") && !input.evidenceReviewReport ||
      input.subjectKind==="options" && ((input.options?.length ?? 0)<2 || unique(input.options!.map(option=>option.optionId)).length!==input.options!.length)) {
    return refuse("S010_INPUT_INVALID");
  }
  const read=(id:string)=>tools.has("wx_knowledge_read") ? tools.readRef(id) : null;
  const project=subjectRef.projectId ? tools.has("wx_project_read") ? tools.project(subjectRef.projectId) : null : undefined;
  if (subjectRef.projectId && project?.status!=="ok") return refuse("S010_SUBJECT_NOT_READABLE");
  const artifact=subjectRef.artifactId ? read(subjectRef.artifactId) : null;
  if (subjectRef.artifactId && (!visible(artifact) || subjectRef.projectId && artifact?.projectId!==subjectRef.projectId)) {
    return refuse("S010_SUBJECT_NOT_READABLE");
  }
  let previous:Risk[]=[];
  if (input.reassessOf) {
    const prior=read(input.reassessOf);
    if (!visible(prior) || prior?.verifiedRecordKind!=="risk-assessment-register") return refuse("S010_REASSESS_BASE_MISSING");
    let data:unknown;
    try { data=JSON.parse(prior.body); } catch { return refuse("S010_REASSESS_BASE_MISSING"); }
    const record=previousSchema.safeParse(data);
    if (!record.success) return refuse("S010_REASSESS_BASE_MISSING");
    const priorSubject=record.data.subjectRef;
    const sameProject=!!subjectRef.projectId && subjectRef.projectId===priorSubject.projectId && subjectRef.projectId===prior.projectId;
    const sameLineage=!!subjectRef.evidenceReviewReportId && subjectRef.evidenceReviewReportId===priorSubject.evidenceReviewReportId;
    const crossProject=!!subjectRef.projectId && !!prior.projectId && subjectRef.projectId!==prior.projectId;
    if (crossProject || !sameProject && !sameLineage) return refuse("S010_REASSESS_LINEAGE_MISMATCH");
    previous=record.data.risks;
  }
  const claims=input.evidenceReviewReport?.claims ?? [];
  if (unique(claims.map(claim=>claim.claimId)).length!==claims.length) return refuse("S010_EVIDENCE_REF_UNRESOLVED");
  return {artifact,project,previous,claims};
}

function facts(artifact:FixtureDocument|null) {
  if (artifact?.verifiedRecordKind!=="risk-assessment-subject") return {text:artifact?.body ?? "",risks:[]};
  let content:unknown;
  try {content=JSON.parse(artifact.body);} catch {return refuse("S010_INPUT_INVALID");}
  const parsed=subjectRecord.safeParse(content);
  if (!parsed.success || parsed.data.risks.some(fact=>[fact.cause,fact.event,fact.consequence,fact.indicator,fact.whatWouldChangeIt].some(injected))) {
    return refuse("S010_INPUT_INVALID");
  }
  return {text:parsed.data.text ?? "",risks:parsed.data.risks};
}

function likelihoodOf(cause:RiskCause) {
  const claim=cause.claim;
  if (claim) {
    const weak=claim.certainty==="insufficient"||claim.certainty==="very-low";
    const disconfirm=/(?:不影响|不会|无影响|does not affect|will not)/iu.test(claim.text);
    const likelihood:Band=weak || disconfirm || claim.certainty==="low" ? "low" :
      claim.certainty==="high" && claim.independentSupportCount>=2 ? "high" : "medium";
    return {likelihood,epistemic:weak,likelihoodBasis:{kind:"evidence" as const,claimIds:[claim.claimId]}};
  }
  if (cause.frequency) {
    const {events,periods,sourceLabel}=cause.frequency;
    const observed=events/periods;
    const likelihood:Band=observed>=.5 ? "high" : observed>=.2 ? "medium" : "low";
    return {likelihood,epistemic:false,likelihoodBasis:{kind:"base-rate" as const,claimIds:[],baseRate:`${events}/${periods}：${sourceLabel}`}};
  }
  return {likelihood:"medium" as const,epistemic:cause.category==="epistemic",likelihoodBasis:{kind:"judgment" as const,claimIds:[]}};
}

function run(raw:LoopbackCaseInput,tools:FixtureToolbox,specialized:boolean) {
  const input=raw as unknown as Input;
  const {artifact,project,previous,claims}=selectInputs(input,tools);
  const context=tools.riskContext();
  const policy=resolvePolicy(context.policy,input.requestedStricterAppetite===true);
  const members=new Set(project ? context.projectMembers?.[project.projectId] ?? [] : []);
  const limit=input.maxRisks ?? 10;
  const scope=input.subjectRef.projectId ?? input.subjectRef.evidenceReviewReportId ?? input.subjectRef.artifactId;
  const options=input.subjectKind==="options" ? input.options?.map(option=>option.optionId) : undefined;
  const jurisdictions=input.jurisdictions ?? ["CN"];
  const available=facts(artifact);
  const previousById=new Map(previous.map(risk=>[risk.riskId,risk]));
  const sensitiveClaims=claims.filter(claim=>!injected(claim.text));
  const identified=identifyDocument(input.subjectKind,available.text,jurisdictions);
  const causes:RiskCause[]=specialized
    ? [...available.risks,...identified,...deriveClaims(sensitiveClaims,jurisdictions,input.materialityBasis),
      ...(input.unknowns ?? []).map(unknown=>({...unspecified(),key:`unknown:${unknown.itemId}`}))] :
      [...identified.slice(0,1),...deriveClaims(sensitiveClaims,jurisdictions).slice(0,1).map(cause=>({...cause,claim:undefined}))];
  if (!causes.length && !previous.length) causes.push(unspecified());
  const byId=new Map<string,Risk>();
  for (const cause of causes) {
    const stableId=`R-${digest([scope,cause.key])}`;
    const old=previousById.get(cause.previousRiskId ?? stableId);
    if (cause.previousRiskId && !old) return refuse("S010_INPUT_INVALID");
    const riskId=old?.riskId ?? stableId;
    if (byId.has(riskId)) return refuse("S010_INPUT_INVALID");
    const basis=likelihoodOf(cause);
    const severityByDimension={...cause.severity};
    const amount=input.materialityBasis?.amount;
    const anchored=!!cause.loss && input.materialityBasis?.currency===cause.loss.currency && !!amount && amount>0;
    if (anchored) severityByDimension.financial=assessLoss(cause.loss!.amount/amount!,policy);
    const severity=highest(Object.values(severityByDimension));
    const level=riskLevel(basis.likelihood,severity,basis.epistemic);
    const owner=cause.ownerId && members.has(cause.ownerId) ? cause.ownerId : null;
    const derivedFromSourceIds=unique([...(artifact && !cause.claim ? [artifact.sourceId] : []),
      ...(cause.claim?.links.filter(link=>["supports","partial"].includes(link.relation))
        .flatMap(link=>context.sourceIdsByEvidenceId?.[link.evidenceId] ?? []) ?? [])]);
    const delta=old ? order[level]-order[old.level] : 0;
    const reassessment=!input.reassessOf ? undefined :
      !old ? "new" : cause.materialized ? "materialized" : cause.resolved ? "retired-proposed" :
        delta>0 ? "raised" : delta<0 ? "lowered" : "unchanged";
    const detail=reassessment==="materialized" ? "当前可读记录显示事件已发生。"
      : reassessment==="retired-proposed" ? "当前记录提示风险条件已解除，建议复核后处置。"
        : reassessment==="new" ? "当前评估新增。"
          : "按当前可读记录与风险策略复评。";
    const needed=cause.claim?.evidenceNeededToUpgrade;
    const whatWouldChangeIt=needed && !injected(needed) && (!options || !/建议|推荐|应选/u.test(needed))
      ? needed.slice(0,200) : cause.whatWouldChangeIt;
    byId.set(riskId,{riskId,commonCauseClusterId:old?.commonCauseClusterId ?? `C-${digest([scope,cause.cluster ?? cause.key])}`,
      cause:cause.cause,event:cause.event,consequence:cause.consequence,category:cause.category,
      ...(options ? {appliesToOptionIds:options} : {}),...basis,severity,severityByDimension,
      severityAnchoring:anchored ? "materiality-basis" : "qualitative",level,treatment:"reduce",
      treatmentDetail:"复核触发条件，并验证预防措施是否降低发生概率。",targetLikelihood:level==="low" ? basis.likelihood : "low",
      triggers:level==="low" ? [] : [{indicator:cause.indicator,threshold:severityByDimension.financial && anchored
        ? `金额偏差达到基准的 ${Number((policy.lowBelow*100).toFixed(6))}%` : "出现一项未达到约定条件的观测",cadence:"weekly"}],
      owner,ownerNeeded:owner===null,acceptanceAuthority:policy.authority[level],status:"proposed",whatWouldChangeIt,derivedFromSourceIds,
      jurisdictionNotes:cause.jurisdictionNotes ?? [],...(reassessment ? {reassessment,reassessmentReason:detail} : {})});
  }
  for (const old of previous) if (!byId.has(old.riskId)) {
    const owner=old.owner && members.has(old.owner) ? old.owner : null;
    const {appliesToOptionIds:_oldOptions,...carried}=old;
    const missingHistoricalClaim=carried.likelihoodBasis.claimIds.some(id=>!claims.some(claim=>claim.claimId===id));
    if (missingHistoricalClaim) {
      carried.likelihoodBasis={kind:"judgment",claimIds:[]};
      if (carried.likelihood==="high") carried.likelihood="medium";
      carried.epistemic=true;
      // Lack of a fresh evidence link must not make a previous risk disappear.
      carried.level=riskLevel(carried.likelihood,carried.severity,carried.epistemic);
    }
    byId.set(old.riskId,{...carried,...(options ? {appliesToOptionIds:options} : {}),owner,ownerNeeded:owner===null,
      acceptanceAuthority:policy.authority[carried.level],
      triggers:carried.level!=="low" && !carried.triggers.length ? [{
        indicator:"尚未核实的历史风险条件数",threshold:"一项或以上",cadence:"weekly",
      }] : carried.triggers,
      reassessment:carried.level===old.level ? "unchanged" : order[carried.level]>order[old.level] ? "raised" : "lowered",
      reassessmentReason:missingHistoricalClaim ? "上一版主张未包含在本次报告中。保留风险，并按当前证据规则重算。"
        : "保留上一版风险，等待对其状态和证据的新核验。"});
  }
  const risks=[...byId.values()].sort((left,right)=>Number(primary(right))-Number(primary(left)) ||
    order[right.level]-order[left.level] || order[right.severity]-order[left.severity] || left.riskId.localeCompare(right.riskId));
  const requiredClusters=new Set(risks.filter(risk=>previousById.has(risk.riskId) || order[risk.level]>=order.high)
    .map(risk=>risk.commonCauseClusterId));
  const highCount=new Set(risks.filter(risk=>order[risk.level]>=order.high).map(risk=>risk.commonCauseClusterId)).size;
  if (highCount>limit) return refuse("S010_TOO_MANY_HIGH_RISKS");
  if (requiredClusters.size>limit) return refuse("S010_INPUT_INVALID");
  const selected=new Set(requiredClusters);
  for (const risk of risks) if (selected.size<limit) selected.add(risk.commonCauseClusterId);
  const delivered=risks.filter(risk=>selected.has(risk.commonCauseClusterId));
  const omitted=risks.filter(risk=>!selected.has(risk.commonCauseClusterId));
  if (specialized && delivered.some(risk=>!entrySchema.safeParse(risk).success)) return refuse("S010_INPUT_INVALID");
  const claimsIds=new Set(claims.map(claim=>claim.claimId));
  if (delivered.some(risk=>risk.likelihoodBasis.claimIds.some(id=>!claimsIds.has(id)))) return refuse("S010_EVIDENCE_REF_UNRESOLVED");
  return {assessmentId:`RA-${digest([input.subjectKind,scope,input.horizon,delivered,policy.source])}`,
    subjectKind:input.subjectKind,horizon:input.horizon,appetiteSource:policy.source,audienceTierEcho:input.claimedAudienceTier ?? null,risks:delivered,
    truncated:omitted.length ? {omittedCount:new Set(omitted.map(risk=>risk.commonCauseClusterId)).size,
      omittedMaxLevel:omitted.some(risk=>risk.level==="medium") ? "medium" : "low"} : null,
    ...(input.reassessOf ? {carriedForward:previous.map(risk=>({previousRiskId:risk.riskId,mappedTo:risk.riskId}))} : {}),
    warnings:[...(policy.source==="platform-default" ? ["APPETITE_DEFAULTED"] : []),
      ...(delivered.some(risk=>risk.severityAnchoring==="qualitative") ? ["SEVERITY_QUALITATIVE"] : []),
      ...(delivered.some(risk=>risk.ownerNeeded) ? ["OWNER_UNRESOLVED"] : []),
      ...(delivered.some(risk=>risk.epistemic && risk.likelihoodBasis.kind==="evidence") ? ["EVIDENCE_CERTAINTY_LOW"] : [])]};
}

export const s010RiskAssessmentLoopback:LoopbackAgent={policyVersion:"s010-traceable-risk-register-v1",refusalCodes:codes,
  async run(input,tools){return run(input,tools,true);}};
export const genericRiskBaseline:LoopbackAgent={policyVersion:"generic-risk-observations-v1",refusalCodes:codes,
  async run(input,tools){return run(input,tools,false);}};
