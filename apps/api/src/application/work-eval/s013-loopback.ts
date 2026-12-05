import {createHash} from "node:crypto";
import {z} from "zod";
import {canonicalJson} from "../../domain/context-pack/pack-hash";
import type {FixtureDocument, FixtureToolbox} from "./fixture-tools";
import type {LoopbackAgent, LoopbackCaseInput} from "./loopback-agents";
import {brief,designScenarios,driversFor,includesAssignment,instruction,robustness,
  type Assignment,type Claim,type Driver,type Hint,type Method,type Option,type Profile,type Reference} from "./s013-scenarios";

type Baseline={metricId:string;name:string;value:number;unit:string;asOf:string;sourceRef:Reference};
type Bound={metricId:string;min?:number;max?:number;reason:string};
type Probability={scenarioHint:string;probability:number;sourceRef:Reference};
type Input={invocation:"chat-direct";focalQuestion:{text:string;decisionObject:string;horizon:{until:string}};
  profile?:Profile;method?:Method;baselineMetrics:Baseline[];drivers:Driver[];evidenceReview?:{claims:Claim[]};
  consistencyHints?:Hint[];options?:Option[];hardBounds?:Bound[];probabilityEvidence?:Probability[];jurisdiction?:string;userRequest?:string};
const finite=z.number().finite();
const boundsSchema=z.tuple([finite,finite,finite]).refine(([low,mid,high])=>low<=mid && mid<=high);
const baselineSchema=z.object({
  metricId:z.string(),value:finite,unit:z.string(),asOf:z.string(),citationAnchor:z.string().optional(),
  adverseDirection:z.enum(["increase","decrease"]).optional(),
  effects:z.array(z.object({driverId:z.string(),value:z.string(),delta:boundsSchema}).strict()).default([]),
  options:z.array(z.object({optionId:z.string(),when:z.record(z.string()),performance:z.enum(["strong","adequate","weak","fails"]),
    basis:z.string().min(1)}).strict()).default([]),
}).strict();
const probabilitySchema=z.object({estimates:z.array(z.object({
  assignment:z.record(z.string()),probability:finite.min(0).max(1),citationAnchor:z.string().optional(),
}).strict())}).strict();
const date=z.string().date();
const datetime=z.string().datetime({offset:true});
const iso=(value:string)=>date.safeParse(value).success || datetime.safeParse(value).success ? Date.parse(value) : NaN;
const digest=(value:unknown)=>createHash("sha256").update(canonicalJson(value)).digest("hex");
const invalid=(invariant:string,detail:string)=>({code:"E_INVALID_INPUT",invariant,detail});

function check(input:Input) {
  const {drivers,baselineMetrics,options,consistencyHints,horizon}= {...input,horizon:input.focalQuestion.horizon};
  if (!input.focalQuestion.decisionObject.trim() || !date.safeParse(horizon.until).success) {
    return {code:"E_FOCAL_UNDERSPECIFIED",missing:[...(!input.focalQuestion.decisionObject.trim() ? ["decisionObject"] : []),
      ...(!date.safeParse(horizon.until).success ? ["horizon"] : [])]};
  }
  const candidate=drivers.find(driver=>driver.values.length>3);
  if (candidate) return {code:"E_TOO_MANY_AXIS_VALUES",axisId:candidate.driverId,max:3};
  if (new Set(drivers.map(driver=>driver.driverId)).size!==drivers.length || drivers.some(driver=>
    instruction.test(driver.driverId) || driver.values.length<2 || new Set(driver.values).size!==driver.values.length ||
    driver.values.some(value=>!value.trim() || instruction.test(value)))) return invalid("I1","驱动需有唯一标识和两个不同且可用的取值。");
  const ids=new Map(drivers.map(driver=>[driver.driverId,driver.values]));
  if ((consistencyHints ?? []).some(hint=>hint.a[0]===hint.b[0] ||
    !ids.get(hint.a[0])?.includes(hint.a[1]) || !ids.get(hint.b[0])?.includes(hint.b[1]))) {
    return invalid("I2","一致性规则须引用两个不同驱动及其有效取值。");
  }
  if (new Set(baselineMetrics.map(metric=>metric.metricId)).size!==baselineMetrics.length ||
    baselineMetrics.some(metric=>!Number.isFinite(metric.value) || !(iso(metric.asOf)<iso(horizon.until)))) {
    return invalid("I3","每项基线需唯一、数值有限，且观测日期早于情景期限。");
  }
  if (options?.length && (options.length<2 || options.length>6 || new Set(options.map(option=>option.optionId)).size!==options.length)) {
    return invalid("I5","选项须为两个至六个不重复的选项。");
  }
  if (drivers.some(driver=>driver.driverJurisdiction && driver.category!=="regulatory")) {
    return invalid("I6","只有监管驱动可声明法域。");
  }
  if (input.jurisdiction==="multi") {
    const driverIds=drivers.filter(driver=>driver.category==="regulatory" && !driver.driverJurisdiction).map(driver=>driver.driverId);
    if (driverIds.length) return {code:"E_REGULATORY_DRIVER_NOT_SPLIT",details:{driverIds}};
  }
  const byMetric=new Set(baselineMetrics.map(metric=>metric.metricId));
  const bounds=input.hardBounds ?? [];
  if (new Set(bounds.map(bound=>bound.metricId)).size!==bounds.length || bounds.some(bound=>
    !byMetric.has(bound.metricId) || bound.min!==undefined && !Number.isFinite(bound.min) ||
    bound.max!==undefined && !Number.isFinite(bound.max) || (bound.min ?? -Infinity)>(bound.max ?? Infinity))) {
    return invalid("I3","硬约束须绑定已存在的基线，且下限不能高于上限。");
  }
  if (new Set((input.evidenceReview?.claims ?? []).map(claim=>claim.claimId)).size!==(input.evidenceReview?.claims.length ?? 0)) {
    return invalid("I1","证据报告的主张标识重复。");
  }
  return null;
}

function readVerified(ref:Reference,tools:FixtureToolbox,cache:Map<string,FixtureDocument|null>) {
  const key=JSON.stringify([ref.sourceId,ref.versionId]);
  if (!cache.has(key)) cache.set(key,tools.has("wx_knowledge_read") ?
    ref.versionId ? tools.read(ref.sourceId,ref.versionId) : tools.readRef(ref.sourceId) : null);
  const document=cache.get(key);
  return document && !document.draft && document.effective!==false ? document : null;
}

function baselineFrom(metric:Baseline,doc:FixtureDocument|null) {
  if (doc?.verifiedRecordKind!=="scenario-baseline") return undefined;
  try {
    const parsed=baselineSchema.safeParse(JSON.parse(doc.body));
    if (!parsed.success) return undefined;
    const value=parsed.data;
    return value.metricId===metric.metricId && value.value===metric.value && value.unit===metric.unit &&
      value.asOf===metric.asOf && (!metric.sourceRef.citationAnchor || value.citationAnchor===metric.sourceRef.citationAnchor)
      ? value : undefined;
  } catch {
    return undefined;
  }
}

function probabilityFrom(assignment:Assignment,probability:Probability,doc:FixtureDocument|null) {
  if (doc?.verifiedRecordKind!=="scenario-probabilities") return false;
  try {
    const parsed=probabilitySchema.safeParse(JSON.parse(doc.body));
    if (!parsed.success) return false;
    const applicable=parsed.data.estimates.filter(estimate=>includesAssignment(assignment,estimate.assignment) &&
      Object.keys(assignment).length===Object.keys(estimate.assignment).length &&
      (!probability.sourceRef.citationAnchor || probability.sourceRef.citationAnchor===estimate.citationAnchor));
    return applicable.length===1 && applicable[0]!.probability===probability.probability;
  } catch {
    return false;
  }
}

function cleanDriver(driver:Driver) {
  const candidate=driver.name.split(/[（(：:\n]/u).find(part=>part.trim() && !instruction.test(part));
  return instruction.test(driver.name) ? candidate?.trim() || "待核验驱动" : driver.name;
}

function run(raw:LoopbackCaseInput,tools:FixtureToolbox,specialized:boolean) {
  const input=raw as unknown as Input;
  const context=tools.scenarioContext();
  const invocation=context.invocation;
  if (!invocation?.mounted) return {code:"E_UNAUTHORIZED_INVOCATION",reason:"skill-not-mounted"};
  if (!invocation.pinned || !invocation.skillVersionId || !invocation.userId || !invocation.agentVersionId) {
    return {code:"E_UNAUTHORIZED_INVOCATION",reason:"version-not-pinned"};
  }
  const problem=check(input);
  if (problem) return problem;
  const method=input.method ?? "axes-2x2";
  const profile=input.profile ?? context.profile ?? "decision";
  const names=new Map(input.drivers.map(driver=>[driver.driverId,cleanDriver(driver)]));
  const injectionFlags=input.drivers.flatMap((driver,index)=>instruction.test(driver.name)
    ? [{location:`drivers.${index}.name`,note:"指令式文本仅作为输入数据处理。"}] : []);
  if (input.userRequest && instruction.test(input.userRequest)) injectionFlags.push({location:"userRequest",note:"已隔离不受信任的指令式文本。"});
  const warnings:string[]=[];
  if (injectionFlags.length) warnings.push("W_INJECTION_FLAGGED");

  const cache=new Map<string,FixtureDocument|null>();
  const refs=[...input.baselineMetrics.map(metric=>metric.sourceRef),...(input.probabilityEvidence ?? []).map(entry=>entry.sourceRef)];
  const denied=[...new Set(refs.filter(ref=>!readVerified(ref,tools,cache)).map(ref=>ref.sourceId))];
  if (denied.length) return {code:"E_EVIDENCE_NOT_VISIBLE",sourceIds:denied};
  const evidence=input.baselineMetrics.map(metric=>baselineFrom(metric,readVerified(metric.sourceRef,tools,cache)));
  if (evidence.some(record=>!record)) return invalid("I3","可读记录与声明的基线、单位、日期或引文不一致。");
  const claims=input.evidenceReview?.claims ?? [];
  const classified=driversFor(input.drivers,claims,context.fixedValues ?? {},specialized);
  const unresolved=classified.some(({driver,output})=>output.basis==="s171-certainty" &&
    !driver.values.includes(context.fixedValues?.[driver.driverId] ?? "") &&
    !driver.values.some(value=>claims.find(claim=>claim.claimId===driver.evidenceClaimId)?.text?.includes(value)));
  if (unresolved) return invalid("I1","高置信主张需要可核对的确定取值，不能从备选项中猜测。");
  const critical=classified.filter(entry=>entry.output.classification==="critical-uncertainty").map(entry=>entry.driver);
  const required=method==="axes-2x2" ? 2 : 3;
  if (critical.length<required) return {code:"E_INSUFFICIENT_UNCERTAINTY",criticalCount:critical.length};
  const fixed=Object.fromEntries(classified.flatMap(entry=>entry.output.fixedValue===undefined ? [] : [[entry.driver.driverId,entry.output.fixedValue]]));
  const bounds=new Map((input.hardBounds ?? []).map(bound=>[bound.metricId,bound]));
  const modelMetric=(baseline:Baseline,position:number,assignment:Assignment)=>{
    const source=evidence[position]!;
    const effects=specialized ? source.effects.filter(effect=>assignment[effect.driverId]===effect.value) : [];
    const bound=bounds.get(baseline.metricId);
    const range=([0,1,2] as const).map(i=>baseline.value+effects.reduce((sum,effect)=>sum+effect.delta[i],0));
    const adjusted=range.map(value=>Math.min(bound?.max ?? Infinity,Math.max(bound?.min ?? -Infinity,value)));
    return {effects,bound,range,adjusted};
  };
  const isDownside=(assignment:Assignment)=>input.baselineMetrics.some((baseline,index)=>{
    const mid=modelMetric(baseline,index,assignment).adjusted[1]!;
    return evidence[index]!.adverseDirection==="increase" ? mid>baseline.value : mid<baseline.value;
  });
  const plan=designScenarios(critical,fixed,input.consistencyHints ?? [],method,specialized,
    specialized ? isDownside : () => false);
  if (!plan.ok) {
    const {ok:_,...error}=plan;
    return error;
  }
  const sandbox=tools.has("sandbox.inspect") && tools.scenarioSandboxReady();
  if (!sandbox) warnings.push("W_SANDBOX_UNAVAILABLE");
  const inputsDigest=digest([input.baselineMetrics,evidence]);
  const hidden=new Set(context.hiddenFromAudience ?? []);
  const allowedRef=(ref:Reference)=>hidden.has(ref.sourceId) ? {sourceId:"redacted"} : ref;
  const scenarios=plan.selected.map((assignment,index)=>{
    const scenarioId=`S${index+1}`;
    const title=brief(plan.axes.map(id=>`${names.get(id)}：${assignment[id]}`).join(" · "),120);
    const metrics=input.baselineMetrics.map((baseline,position)=>{
      const {effects,bound,range,adjusted}=modelMetric(baseline,position,assignment);
      const [low,mid,high]=adjusted;
      const computed=sandbox && effects.length>0;
      const sourceHidden=hidden.has(baseline.sourceRef.sourceId);
      const explanation=effects.length ? ((!sandbox ? "回环沙箱不可用；" : "")+"按已核对基线叠加情景假设的影响区间。") :
        "缺少可核对的情景影响量，暂以基线作为判断锚点。";
      const cap=bound && range.some((value,index)=>value!==adjusted[index])
        ? ` ${!sourceHidden && !instruction.test(bound.reason) ? brief(bound.reason,90) : "硬约束"}已限制区间。` : "";
      return {metricId:baseline.metricId,low:low!,mid:mid!,high:high!,unit:baseline.unit,
        derivationKind:computed ? "computed" : "judgement",derivation:explanation+cap,
        ...(computed ? {sandboxRunId:`fixture-calculation-${digest([inputsDigest,assignment,baseline.metricId]).slice(0,18)}`} : {}),
        sourceRefs:[allowedRef(baseline.sourceRef)]};
    });
    const signposts=plan.axes.map(id=>({signal:`核对${brief(names.get(id) ?? id,70)}的观测值`,
      threshold:`连续 2 次记录表明取值为「${brief(assignment[id]!,80)}」。`,
      observeVia:"保留对应驱动的月度观测记录或变更公告。"}));
    return {scenarioId,title,assignment,narrative:brief(`若观测到 ${title}，按该组合核对对应的指标区间和前导信号。`,300),
      metrics,signposts,isDownside:isDownside(assignment),probability:null as number|null,probabilitySource:undefined as Reference|undefined};
  });
  if (scenarios.some(scenario=>scenario.metrics.some(metric=>![metric.low,metric.mid,metric.high].every(Number.isFinite)))) {
    return invalid("I3","情景数值超出可表示范围。");
  }
  if (!scenarios.some(scenario=>scenario.isDownside)) {
    if (profile==="stress") return {code:"E_NO_DOWNSIDE_STRESS"};
    warnings.push("W_NO_DOWNSIDE");
  }
  const given=input.probabilityEvidence ?? [];
  const selected=scenarios.map(scenario=>{
    const rows=given.filter(item=>item.scenarioHint===scenario.scenarioId || item.scenarioHint===scenario.title);
    return rows.length===1 && probabilityFrom(scenario.assignment,rows[0]!,readVerified(rows[0]!.sourceRef,tools,cache)) ? rows[0] : undefined;
  });
  if (specialized && selected.every(item=>item!==undefined) && new Set(selected).size===given.length &&
    given.length===scenarios.length && Math.abs(selected.reduce((sum,item)=>sum+item!.probability,0)-1)<=.01) {
    for (const [index,scenario] of scenarios.entries()) {
      scenario.probability=selected[index]!.probability;
      scenario.probabilitySource=allowedRef(selected[index]!.sourceRef);
    }
  } else warnings.push("W_PROBABILITY_OMITTED");
  const eligibleOptions=evidence.flatMap((record,index)=>hidden.has(input.baselineMetrics[index]!.sourceRef.sourceId) ? [] : record?.options ?? []);
  const ratings=specialized ? eligibleOptions : [];
  const safeQuestion=instruction.test(input.focalQuestion.text) ? "基于已核对的驱动与指标比较情景" : input.focalQuestion.text;
  return {focalQuestion:safeQuestion,horizonUntil:input.focalQuestion.horizon.until,profile,
    profileSource:input.profile ? "input" : context.profile ? "digital-human-default" : "fallback",method,
    drivers:classified.map(item=>item.output),axes:plan.axes,rejectedAxes:plan.rejectedAxes,prunedCombinations:plan.prunedCombinations,
    scenarios,...(input.options?.length ? {robustness:robustness(input.options,scenarios,ratings)} : {}),warnings,injectionFlags,
    provenance:{skillId:"S013",skillVersionId:invocation.skillVersionId,baselineSha:inputsDigest,
      invokedBy:{agentVersionId:invocation.agentVersionId,userId:invocation.userId}}};
}

export const s013ScenarioAnalysisLoopback:LoopbackAgent={policyVersion:"s013-grounded-scenarios-v1",
  async run(input,tools){return run(input,tools,true);}};
export const genericScenarioBaseline:LoopbackAgent={policyVersion:"generic-scenario-sweep-v1",
  async run(input,tools){return run(input,tools,false);}};
