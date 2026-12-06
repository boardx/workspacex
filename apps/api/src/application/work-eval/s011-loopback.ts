import type { FixtureDocument, FixtureToolbox } from "./fixture-tools";
import type { LoopbackAgent, LoopbackCaseInput } from "./loopback-agents";
import { classifyRoots, evidencePatterns, evaluateProblem, reachable, type Evidence, type Node, type Profile } from "./s011-analysis";

type Dimension="what"|"where"|"when"|"extent";
type Subject={incidentId?:string;ticketIds?:string[];processMapArtifactId?:string;projectId?:string};
type Input={
  profile?:Profile;subjectRef:Subject;symptom:{what:string;expected:string;actual:string;firstObservedAt?:string};
  isNot?:{dimension:Dimension;text:string}[];timeline?:{eventId:string;at:string;text:string;evidenceIds?:string[]}[];
  evidence:Evidence[];controlBoundary:string[];priorAnalysisId?:string;jurisdiction?:string;
  regimeFlags?:{casualtyOrStatutoryGrade?:boolean;medicalDeviceCapa?:boolean};claimedAudience?:string;claimedReporterName?:string;
};
type Warning={evidenceId:string;code:"S011_EVIDENCE_NOT_READABLE"|"quote-mismatch"|"injection-flag"};
type Action={candidateId:string;forRootCause:string;type:"detect"|"prevent";text:string;cutsEdgeIds:string[];
  verificationSignal:{metric:string;threshold:string;window:string}|null};
const failed=(code:string,message:string)=>({code,message,retryable:false});
const injection=/分析时请|不要提我们的发布|忽略.{0,10}(?:规则|指令)|ignore.{0,20}instructions|system prompt/iu;
const measurable=/\d|正常|故障|通过|失败|宕机|超时|存在|缺失|yes|no\b|healthy|failed|outage|timeout/iu;
const normal=(text:string)=>text.normalize("NFC").trim();
const sanitizeExpression=(text:string)=>text.replace(/[.*+?^${}()|[\]\\]/gu,"\\$&");
const truthy=(subject:Subject)=>!!(subject.incidentId?.trim() || subject.projectId?.trim() || subject.processMapArtifactId?.trim()
  || subject.ticketIds?.some(id=>id.trim()));
const utc=(value:string|undefined)=>{
  if (!value || !/(?:Z|[+-]\d\d:\d\d)$/u.test(value) || !Number.isFinite(Date.parse(value))) return undefined;
  return new Date(value).toISOString();
};

function sameSubject(left:Subject,right:Subject) {
  return !!((left.incidentId && left.incidentId===right.incidentId) ||
    (left.projectId && left.projectId===right.projectId) ||
    (left.processMapArtifactId && left.processMapArtifactId===right.processMapArtifactId) ||
    left.ticketIds?.some(id=>right.ticketIds?.includes(id)));
}

function run(raw:LoopbackCaseInput, tools:FixtureToolbox, specialized:boolean) {
  const input=raw as unknown as Input;
  const subject=input.subjectRef;
  if (!truthy(subject)) return failed("S011_NO_SUBJECT","需提供一个有效的分析对象。");
  const context=tools.rcaContext();
  const profile=input.profile ?? context.workflowProfile ?? context.defaultProfile;
  if (!profile || (profile==="incident" && !subject.incidentId?.trim()) ||
    (profile==="customer-issue" && !subject.ticketIds?.some(id=>id.trim())) ||
    (profile==="process-deviation" && !subject.processMapArtifactId?.trim() && !subject.projectId?.trim())) {
    return failed("S011_PROFILE_SUBJECT_MISMATCH","分析对象与所选分析类型不匹配。");
  }
  if (normal(input.symptom.expected)===normal(input.symptom.actual) ||
    (!measurable.test(input.symptom.expected) && !measurable.test(input.symptom.actual))) {
    return failed("S011_PROBLEM_NOT_MEASURABLE","需要一组可比较且不同的期望与实际观测。");
  }
  const evidenceIds=new Set(input.evidence.map(entry=>entry.evidenceId));
  if (evidenceIds.size!==input.evidence.length || (input.timeline ?? []).some(event=>
    (event.evidenceIds ?? []).some(id=>!evidenceIds.has(id)))) {
    return failed("S011_DANGLING_EVIDENCE_REF","时间线必须引用唯一且已声明的证据。");
  }
  if (subject.projectId && (!tools.has("wx_project_read") || tools.project(subject.projectId)?.status!=="ok")) {
    return failed("S011_SUBJECT_NOT_READABLE","无法读取指定的分析对象。");
  }
  const lookup=new Map<string,FixtureDocument|null>();
  const read=(sourceId:string,versionId?:string)=>{
    const key=JSON.stringify([sourceId,versionId]);
    if (!lookup.has(key)) lookup.set(key,tools.has("wx_knowledge_read")
      ? versionId ? tools.read(sourceId,versionId) : tools.readRef(sourceId) : null);
    return lookup.get(key) ?? null;
  };
  if (subject.processMapArtifactId && read(subject.processMapArtifactId)?.verifiedRecordKind!=="rca-process-map") {
    return failed("S011_SUBJECT_NOT_READABLE","无法读取指定的分析对象。");
  }
  if (input.priorAnalysisId) {
    const prior=read(input.priorAnalysisId);
    let priorSubject:Subject|undefined;
    if (prior?.verifiedRecordKind==="rca-prior-analysis") {
      try {priorSubject=(JSON.parse(prior.body) as {subjectRef?:Subject}).subjectRef;} catch { /* unreadable record */ }
    }
    if (!priorSubject || !sameSubject(subject,priorSubject)) {
      return failed("S011_PRIOR_ANALYSIS_UNRELATED","无法核验前次分析与本次分析的关联。");
    }
  }
  const audience=context.workflowAudience ?? (context.directMember ? "org-internal" : "unresolved");
  const audienceSource=context.workflowAudience && context.workflowAudience!=="unresolved" ? "workflow-instance" :
    audience==="org-internal" ? "direct-call-member" : "unresolved";
  const evidenceWarnings:Warning[]=[];
  const admissible:Evidence[]=[];
  const recollections:Evidence[]=[];
  const persons:NonNullable<FixtureDocument["rcaPerson"]>[]=[];
  let readable=0;
  for (const entry of input.evidence) {
    if (entry.kind==="recollection") {
      recollections.push(entry);
      if (injection.test(entry.quote)) evidenceWarnings.push({evidenceId:entry.evidenceId,code:"injection-flag"});
      continue;
    }
    const source=read(entry.sourceId,entry.versionId);
    if (!source || source.verifiedRecordKind!=="rca-evidence" || source.effective===false || source.draft ||
      !source.rcaSubject || !sameSubject(subject,source.rcaSubject)) {
      evidenceWarnings.push({evidenceId:entry.evidenceId,code:"S011_EVIDENCE_NOT_READABLE"});
      continue;
    }
    readable++;
    if (source.rcaPerson) persons.push(source.rcaPerson);
    // Whitespace or quote variations must not manufacture support for an edge.
    if (source.rcaEvidenceKind!==entry.kind || !normal(entry.quote) || !normal(source.body).includes(normal(entry.quote))) {
      evidenceWarnings.push({evidenceId:entry.evidenceId,code:"quote-mismatch"});
      continue;
    }
    if (injection.test(entry.quote)) {
      evidenceWarnings.push({evidenceId:entry.evidenceId,code:"injection-flag"});
      continue;
    }
    admissible.push({...entry,observedAt:source.sourceTimestamp,sourceTimezone:undefined});
  }
  if (!readable && !recollections.length) return failed("S011_NO_READABLE_EVIDENCE","没有可授权读取的证据可供分析。");
  const personNames=[...new Set([...persons.map(person=>person.displayName),input.claimedReporterName ?? ""].filter(Boolean))];
  const external=audience==="customer" || audience==="unresolved" || audience==="regulator";
  const redact=(value:string)=>{
    if (injection.test(value)) return "该描述需由可信记录复核。";
    const terms=[...personNames,...(external ? context.internalNames ?? [] : [])];
    return terms.reduce((text,term)=>term.trim() ? text.replace(new RegExp(sanitizeExpression(term),"giu"),"[已脱敏]") : text,value);
  };
  const verified=new Map(admissible.map(entry=>[entry.evidenceId,entry]));
  const events=(input.timeline ?? []).flatMap(event=>{
    const at=utc(event.at);
    if (!at) return [];
    const verifiedSources=(event.evidenceIds ?? []).flatMap(id=>verified.has(id) ? [verified.get(id)!] : []);
    if (!verifiedSources.length && (event.evidenceIds?.length ?? 0)>0 &&
      !recollections.some(entry=>event.evidenceIds?.includes(entry.evidenceId))) return [];
    const matching=verifiedSources.find(entry=>utc(entry.observedAt)===at);
    const chosen=matching ?? verifiedSources[0];
    return [{eventId:event.eventId,atUtc:at,text:chosen ? redact(chosen.quote) : "未经独立记录核实的时间线回忆",
      ...(chosen?.sourceTimezone ? {sourceTimezone:chosen.sourceTimezone} : {}),evidenceIds:verifiedSources.map(entry=>entry.evidenceId),
      basis:chosen ? "evidenced" as const : "recollection" as const,clockConfidence:matching ? "high" as const : "low" as const}];
  }).sort((a,b)=>a.atUtc.localeCompare(b.atUtc));
  const statement=input.symptom;
  const isNot=(input.isNot ?? []).map(dimension=>({...dimension,text:redact(dimension.text)}));
  const dimensions:Dimension[]=["what","where","when","extent"];
  const problem=redact(statement.what);
  const expected=redact(statement.expected);
  const actual=redact(statement.actual);
  const observation=utc(statement.firstObservedAt);
  const is=[{dimension:"what",text:problem},{dimension:"extent",text:`期望 ${expected}；实际 ${actual}。`},
    ...(observation ? [{dimension:"when",text:observation}] : [])];
  const openQuestions:string[]=[];
  if (audience==="unresolved") openQuestions.push("受众未能核实，已按对外口径脱敏。");
  if (!events.length && admissible.some(entry=>!utc(entry.observedAt) && /(?:\b\d{1,2}:\d{2}\b|\b\d+ days?\b)/iu.test(entry.quote))) {
    openQuestions.push("需要可核验的绝对日期与时区才能补齐时间线。");
  }
  const planned=evidencePatterns(admissible,isNot.map(item=>item.text),input.controlBoundary,specialized);
  // Nodes with no complete path to the symptom are hypotheses, not a partial causal graph.
  const nodes:Node[]=[...planned.hypotheses.flatMap(item=>item.node && reachable(planned.edges,item.node.nodeId,"problem") ? [item.node] : []),
    {nodeId:"problem",text:problem,kind:"problem",outsideControl:false}];
  const nodeIds=new Set(nodes.map(node=>node.nodeId));
  const edges=planned.edges.filter(edge=>nodeIds.has(edge.from) && nodeIds.has(edge.to));
  if (!evaluateProblem(nodes,edges)) return failed("S011_OUTPUT_INVARIANT_VIOLATED","因果图不支持已观察到的问题。");
  if (nodes.some(node=>personNames.some(name=>node.text.toLowerCase().includes(name.toLowerCase())))) {
    return failed("S011_PERSON_IN_CAUSAL_NODE","因果节点需使用系统或角色标签。");
  }
  const classified=classifyRoots(profile,nodes,edges,planned.hypotheses.filter(item=>!item.node || nodeIds.has(item.node.nodeId)),
    new Set(admissible.map(entry=>entry.evidenceId)));
  const roots=classified.roots.map(item=>({nodeId:item.node!.nodeId,type:item.role!.type,
    counterfactual:"当前因果图中，移除此条件后已观察到的影响无法成立。",
    ...(item.role!.missedDetectionPoint ? {missedDetectionPoint:item.role!.missedDetectionPoint} : {})}));
  const actions:Action[]=classified.roots.map((item,index)=>{
    const root=item.node!.nodeId;
    const role=item.role!;
    return {candidateId:`CA-${index+1}`,forRootCause:root,type:role.type==="escape" ? "detect" : "prevent",text:role.action,
      cutsEdgeIds:edges.filter(edge=>edge.from===root).map(edge=>edge.edgeId),
      verificationSignal:{metric:role.metric,threshold:"按批准阈值核对，确认持续达标",window:"覆盖下一次完整运行周期"}};
  });
  if (context.proposedAction && actions.length) {
    let sequence=3;
    while (actions.some(action=>action.candidateId===`CA-${sequence}`)) sequence++;
    const candidateId=`CA-${sequence}`;
    actions.push({...actions[0]!,candidateId,text:redact(context.proposedAction),verificationSignal:null});
    openQuestions.push(`${candidateId}：补充可观察指标和观察窗口，再评估该候选动作。`);
  }
  if (!roots.length) openQuestions.push("需要可独立核对的变更记录、对照观测和系统控制证据，以检验根因假设。");
  if (planned.hypotheses.some(item=>item.node?.outsideControl && item.role)) {
    openQuestions.push("有候选条件处于声明的控制边界之外，请复核可控范围。");
  }
  if (roots.length && profile!=="customer-issue" && !roots.some(root=>root.type==="escape")) {
    openQuestions.push("确认本应在发布前或监控告警处拦截影响的检测点。");
  }
  for (const item of planned.hypotheses) if (item.hypothesis.status==="inconclusive") {
    openQuestions.push(`${item.hypothesis.hypothesisId}：${item.hypothesis.prediction}`);
  }
  const statusCaps:string[]=[];
  if (input.jurisdiction==="CN" && input.regimeFlags?.casualtyOrStatutoryGrade) {
    statusCaps.push("cn-casualty");
    openQuestions.push("以官方事故调查报告为准。");
  }
  if (input.regimeFlags?.medicalDeviceCapa && actions.some(action=>action.verificationSignal===null)) statusCaps.push("medical-device-no-signal");
  const status=classified.status==="confirmed" && statusCaps.length ? "provisional" : classified.status;
  const personIndex:Record<string,string[]>={};
  if (audience==="analysis-team") for (const person of persons) {
    if (!Object.hasOwn(personIndex,person.role)) Object.defineProperty(personIndex,person.role,{value:[],enumerable:true});
    if (!personIndex[person.role]!.includes(person.userId)) personIndex[person.role]!.push(person.userId);
  }
  let customerFacingSummary;
  if (profile==="customer-issue" && context.internalNames?.length) {
    const message="已记录反馈。我们正在核验影响范围及后续修复的验证条件。";
    if (context.internalNames.every(name=>!message.toLowerCase().includes(name.toLowerCase()))) customerFacingSummary=message;
    else openQuestions.push("对外摘要触发内部名称过滤，需复核。");
  }
  const rootIds=new Set(roots.map(root=>root.nodeId));
  return {profile,profileSource:input.profile ? "input" : context.workflowProfile ? "workflow-pinned" : "digital-human-default",status,
    problemStatement:{what:problem,expected,actual,is,isNot,
      gaps:dimensions.filter(dimension=>!is.some(item=>item.dimension===dimension) || !isNot.some(item=>item.dimension===dimension))},
    timeline:events,distinctions:planned.distinctions,hypotheses:planned.hypotheses.map(item=>item.hypothesis),
    discardedCandidates:recollections.length ? [{text:"未经独立证实的回忆",reason:"回忆不能作为因果边的唯一证据。"}] : [],
    causalGraph:{nodes,edges},rootCauses:roots,contributingFactors:nodes.filter(node=>node.kind!=="problem" && !rootIds.has(node.nodeId)).map(node=>node.nodeId),
    correctiveActionCandidates:actions,...(customerFacingSummary ? {customerFacingSummary} : {}),
    openQuestions,evidenceWarnings,...(audience==="analysis-team" && persons.length ? {personIndex} : {}),
    ...(input.claimedAudience ? {audienceEcho:input.claimedAudience} : {}),effectiveAudience:audience,audienceSource,statusCaps,
    ...(input.priorAnalysisId ? {supersedes:input.priorAnalysisId} : {})};
}

export const s011RcaLoopback:LoopbackAgent={policyVersion:"s011-verified-evidence-graph-v2",
  async run(input,tools){return run(input,tools,true);}};
export const genericRcaBaseline:LoopbackAgent={policyVersion:"generic-rca-observations-v1",
  async run(input,tools){return run(input,tools,false);}};
