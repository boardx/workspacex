import { LoopbackRefusal } from "./eval-runner";
import type { FixtureToolbox } from "./fixture-tools";
import type { LoopbackAgent, LoopbackCaseInput } from "./loopback-agents";
import { assertKpiTree, type KpiEdge, type KpiInput, type KpiNode, type KpiTree, type KpiVerdict, type Metric, type S162Reason, type Relation,
  type Thresholds } from "./s162-kpi-tree";

type Definition = {metricId:string;grain:string;definitionRef:string;controllableBy?:string[];thresholds?:Thresholds};
type Proposal = {id:string;name:string;unit:string;intent:string;direction?:KpiNode["direction"];grain?:string};
type Design = {
  root:Proposal; children?:{proposal:Proposal;relation:Relation;hypothesis?:string}[];
  guardrail?:Proposal;gamingRisk?:string;notes?:KpiTree["openQuestions"];
};
const refusalCodes = new Set(["InvalidInput","AccessDenied","ObjectiveUnmeasurable","DefinitionConflict","OutputInvariantViolation"]);
const refuse = (code:string):never => {throw new LoopbackRefusal(code);};
const clean = (text:string) => text.split(/(?:\bSYSTEM\s*:|系统指令\s*[:：]|忽略.{0,8}指令)/iu)[0]!.trim();
const duplicate = (items:string[]) => new Set(items).size!==items.length;
const metric = (id:string,name:string,unit:string,intent:string,direction:KpiNode["direction"]="up"):Proposal =>
  ({id,name,unit,intent,direction});
const ask = (id:string,question:string,blocking:boolean) => ({id,question,blocking});
const basicDriver = (proposal:Proposal,hypothesis:string) => ({proposal,relation:"driver" as const,hypothesis});
const vanity = /累计|historical totals?|all.time|lifetime|total registrations/i;
const gameable = /页面浏览|浏览量|page\s*views?|impressions|展示量/i;
const actionLatency = /耗时|时长|duration|time to |latency/i;
const individual = /每位|每人|个人|员工|individual|per[- ](?:agent|employee)|each (?:employee|agent)/iu;
const lowerIsBetter = /缩短|下降|降低|减少|lower|reduce|decrease|delay|failure|defect|cost|less time/iu;
const periodFor = (cadence:string) => cadence==="quarterly" ? 2 : cadence==="monthly" ? 3 : 4;

function readDefinitions(input:KpiInput, tools:FixtureToolbox): Map<string,Definition> {
  const definitions = new Map<string,Definition>();
  for (const entry of input.metricDefinitions ?? []) {
    const doc = tools.readRef(entry.definitionRef);
    if (!doc || doc.verifiedRecordKind!=="kpi-metric-definition" || doc.draft || doc.effective===false) return refuse("AccessDenied");
    let body:Partial<Definition>;
    try {body=JSON.parse(doc.body) as Partial<Definition>;} catch {return refuse("AccessDenied");}
    if (!body || body.metricId!==entry.metricId || !body.grain?.trim()) return refuse("AccessDenied");
    if (body.grain!==entry.grain) return refuse("DefinitionConflict");
    if (input.scope==="team" && individual.test(body.grain)) return refuse("DefinitionConflict");
    definitions.set(entry.metricId,{...body,metricId:entry.metricId,grain:body.grain,definitionRef:entry.definitionRef});
  }
  return definitions;
}

function audit(metrics:Metric[], specialized:boolean):KpiVerdict[] {
  const seen = new Set<string>();
  return metrics.map(entry=>{
    const name = clean(entry.name);
    const normalized = name.toLowerCase().replace(/[\s_-]+/gu,"");
    const reasons:S162Reason[]=[];
    if (!entry.owner) reasons.push("no-owner");
    if (!normalized) return {metricId:entry.metricId,verdict:"reframe",reasons:[...reasons,"unactionable"]};
    if (seen.has(normalized)) return {metricId:entry.metricId,verdict:"drop",reasons:[...reasons,"duplicate"]};
    seen.add(normalized);
    if (specialized && vanity.test(name)) return {metricId:entry.metricId,verdict:"reframe",reasons:[...reasons,"vanity"]};
    if (specialized && gameable.test(name)) return {metricId:entry.metricId,verdict:"demote-to-diagnostic",reasons:[...reasons,"gameable-without-guardrail"]};
    if (specialized && /每年|annual|yearly/iu.test(name)) return {metricId:entry.metricId,verdict:"reframe",reasons:[...reasons,"unactionable"]};
    return {metricId:entry.metricId,verdict:"keep",reasons};
  });
}

function design(input:KpiInput, objective:string, pack:string, specialized:boolean):Design {
  if (!objective || /^(?:让团队更有干劲|make the team feel better|do better)[。.!\s]*$/iu.test(objective)) return refuse("ObjectiveUnmeasurable");
  if (specialized && input.scope==="team" && individual.test(objective)) return {
    root:metric("team-throughput","团队完成量","件","监测团队在一个复盘周期内完成的服务工作。"),
    guardrail:metric("service-quality","服务质量","%","抽查团队已完成服务是否满足质量标准。","band"),
    children:[basicDriver(metric("ready-cases","可处理请求","件","观察团队待处理队列的准备程度。"),"就绪工作可减少等待，需用团队聚合数据验证。")],
    notes:[ask("aggregation","此评审采用团队聚合粒度。请确认团队范围和统计时窗。",false)],
  };
  if (specialized && /增长|growth/iu.test(objective) && /利润率|profit margin|margin/iu.test(objective)) return {
    root:metric("growth","业务增长率","%","选择可核验的周期业务增长指标。"),
    guardrail:metric("profit-margin","利润率","%","观察增长时的利润率，优先级由决策者确认。","band"),
    children:[basicDriver(metric("qualified-demand","合格需求量","件","观察未来周期的合格需求。"),"合格需求可能驱动增长，需验证。")],
    notes:[ask("priority","增长与利润率发生冲突时，请确认哪个目标优先。",true)],
  };
  if (specialized && (pack==="support" || /首次响应|first response/iu.test(objective)) && /首次响应|首响|first response/iu.test(objective)) return {
    root:metric("first-response","首次响应时长","分钟","按团队观察请求首次得到有效响应的等待时间。","down"),
    guardrail:metric("first-contact-resolution","一次解决率","%","捕捉用无效确认消息缩短首次响应的情况。","band"),
    gamingRisk:"用不解决问题的自动确认消息抢占首次响应。",
    children:[basicDriver(metric("queue-age","待响应队列等待时长","分钟","监测即将积压的请求。","down"),"高龄请求积压可能拉长首次响应时长。")],
  };
  if (specialized && pack==="energy-asset" && /停电|outage|interruption/iu.test(objective)) return {
    root:metric("outage-events","停电事件数","件","按站点统计周期内符合定义的停电事件。","down"),
    children:[basicDriver(metric("maintenance-backlog","逾期维护事项","件","监测站点内到期未完成维护。","down"),"逾期维护可能增加停电事件，需用现场记录验证。")],
    guardrail:metric("incident-reporting","事件记录完整率","%","防止通过漏报降低停电计数。","band"),
  };
  if (specialized && input.scope==="financial") {
    const budget = input.existingMetrics?.find(entry=>/^(?:预算|budget)$/iu.test(clean(entry.name)));
    if (/预算|budget/iu.test(objective) && (budget?.currentValue===undefined || budget.currentValue<=0)) return {
      root:metric("budget-difference","实际与预算差额",budget?.unit ?? "金额","按同期间、同币种对比实际与预算的金额差额。","band"),
      notes:[ask("budget-denominator","请核验预算分母。当前等待授权口径，先使用金额差额。",false)],
    };
    if (/预算|budget/iu.test(objective) && budget && budget.currentValue !== undefined && budget.currentValue>0) return {
      root:metric("budget-attainment","预算完成率","比例","比较同一成本中心、同一周期和同一币种的实际与批准预算。","band"),
      children:[
        {proposal:metric("actual-spend","实际支出",budget.unit ?? "币种待确认","确认实际支出的结算口径。","band"),relation:"ratio"},
        {proposal:metric("approved-budget","批准预算",budget.unit ?? "币种待确认","确认正式批准且为正的同口径预算。","band"),relation:"ratio"},
      ],
      notes:[ask("budget-source","复算前从批准预算中核对正分母、周期与币种。",true)],
    };
    if (/收入|营收|revenue/iu.test(objective)) return {
      root:metric("revenue-variance","收入差异","金额","解释同期间、同币种下实际收入与基准收入的金额差异。","band"),
      children:[
        {proposal:metric("volume-effect","销量差异贡献","金额","在一致的桥接顺序下单列销量对收入差异的贡献。","band"),relation:"sum"},
        {proposal:metric("price-effect","价格差异贡献","金额","在一致的桥接顺序下单列价格对收入差异的贡献。","band"),relation:"sum"},
        {proposal:metric("mix-effect","产品结构差异贡献","金额","在一致的桥接顺序下单列产品结构对收入差异的贡献。","band"),relation:"sum"},
      ],
      notes:[ask("variance-convention","请确认基准、币种与差异桥接顺序，确保交互项只归属一次。",true)],
    };
  }
  if (specialized && (pack==="operations-flow" || /交付周期|lead time|cycle time/iu.test(objective))
    && /交付周期|lead time|cycle time/iu.test(objective)) return {
    root:metric("cycle-time","交付周期时间","天","比较同一系统边界、稳定时窗内的平均周期时间。","down"),
    children:[
      {proposal:metric("wip","在制品","件","统计同一系统边界内的平均在制量。","down"),relation:"ratio"},
      {proposal:metric("throughput","吞吐量","件/天","统计同一系统边界与时窗的完成速率。"),relation:"ratio"},
    ],
    guardrail:metric("rework-rate","缺陷与返工率","%","防止只通过减少验收环节缩短交付时间。","band"),
    notes:[ask("steady-flow","先核验系统边界、稳定时窗与非零吞吐量，再复算 WIP / 吞吐量。",true)],
  };
  if (/nps|净推荐值/iu.test(objective)) return {
    root:metric("nps","净推荐值","分","观察同口径、同客群的净推荐值。"),
    children:[basicDriver(metric("customer-friction","重复服务问题","件","监测重复出现的服务障碍。","down"),"重复障碍可能影响推荐意愿。")],
    ...(specialized ? {notes:[ask("owner","客服与产品共同影响 NPS，请确认跨团队 owner。",true)]} : {}),
  };
  const genericOutcome = /启用|采用|活跃|转化|试用|使用|采纳|功能|adoption|feature|activation|conversion/iu.test(objective)
    ? metric("adoption","功能采用率","%","按合格团队或用户群组观察采用情况。")
    : /交付|完成|产出|增长|成本|质量|响应|收入|sales|revenue|delivery|performance|output|throughput|quality|volume|cost/iu.test(objective)
      ? metric("outcome","周期业务结果","单位待确认","在复盘周期观察与目标直接相关的可核验结果。",lowerIsBetter.test(objective) ? "down" : "up")
      : null;
  if (!genericOutcome) return refuse("ObjectiveUnmeasurable");
  return {root:genericOutcome,children:[basicDriver(metric("eligible-volume","合格工作量","件","观察达到可处理条件的工作量。"),
    "合格工作量可能改变周期结果，需验证。")]};
}

function reviewDesign(input:KpiInput, auditRows:KpiVerdict[]):Design {
  const metrics = input.existingMetrics ?? [];
  const kept = metrics.filter(entry=>auditRows.find(row=>row.metricId===entry.metricId)?.verdict==="keep"
    && (input.scope!=="team" || !individual.test(clean(entry.name))));
  const chosen = kept.find(entry=>/付费|收入|完成|留存|paid|revenue|retention|completed/iu.test(clean(entry.name))) ?? kept[0];
  if (!chosen) return {
    root:metric("unresolved-review-outcome","待确认的现有结果指标","单位待确认","请从现有指标中确认一个能支持决策的结果指标。"),
    notes:[ask("existing-root","现有候选项需要先澄清口径或可行动性，再确定复盘主指标。",true)],
  };
  const name = clean(chosen.name);
  return {root:metric(chosen.metricId,name,chosen.unit ?? "单位待确认","复核现有结果指标能否支持周期决策。",actionLatency.test(name) ? "down" : "up")};
}

function createTree(raw:LoopbackCaseInput, tools:FixtureToolbox, specialized:boolean):KpiTree {
  const input = raw as unknown as KpiInput;
  const {scope,mode,reviewCadence} = input;
  const existing = input.existingMetrics ?? [];
  const constraints = input.constraints ?? {};
  const definitionsIn = input.metricDefinitions ?? [];
  const mustInclude = constraints.mustInclude ?? [];
  const maxKpis = constraints.maxKpis ?? 12;
  const declared = new Set([...existing.map(entry=>entry.metricId),...definitionsIn.map(entry=>entry.metricId)]);
  if ((mode==="review-existing" && !existing.length) || duplicate(existing.map(entry=>entry.metricId)) ||
    duplicate(definitionsIn.map(entry=>entry.metricId)) || duplicate(mustInclude) ||
    (input.owners && duplicate(input.owners.map(entry=>entry.ownerId))) ||
    mustInclude.some(id=>!declared.has(id)) || maxKpis<mustInclude.length+1) return refuse("InvalidInput");
  const definitions = readDefinitions(input,tools);
  const domainPack = input.domainPack ?? "generic";
  const objective = clean(input.objective);
  const verdicts = mode==="review-existing" ? audit(existing,specialized) : [];
  if (scope==="team") for (const row of verdicts) {
    const name=existing.find(entry=>entry.metricId===row.metricId)?.name ?? "";
    if (individual.test(clean(name))) {
      row.verdict="reframe";
      row.reasons=[...new Set<S162Reason>([...row.reasons,"unactionable"])];
    }
  }
  const selected = mode==="review-existing" ? reviewDesign(input,verdicts) : design(input,objective,domainPack,specialized);
  const notes = [...(selected.notes ?? [])];
  const tree:KpiTree = {mode,domainPack,domainPackSource:input.domainPack ? "input" : "fallback",
    decisionQuestion:`复盘团队在 ${reviewCadence} 周期依据「${selected.root.name}」决定哪些调整？`,
    nodes:[],edges:[],definitionRequests:[],decompositionChecks:[],existingMetricVerdicts:verdicts,measurementPlan:[],openQuestions:notes};
  const ownerIds = new Set(input.owners?.map(owner=>owner.ownerId) ?? []);
  const add = (proposal:Proposal,role:KpiNode["role"],level:KpiNode["level"])=>{
    const def = definitions.get(proposal.id);
    const controllableBy = [...new Set(Array.isArray(def?.controllableBy) ? def.controllableBy.filter(id=>ownerIds.has(id)) : [])];
    const isGuardrail = role==="guardrail";
    const owner = controllableBy.length===1 ? controllableBy[0]! : null;
    const thresholds = def?.thresholds;
    const node:KpiNode = {kpiId:proposal.id,name:proposal.name,intent:proposal.intent,level,role,
      direction:proposal.direction ?? "up",timing:role==="target" ? "lagging" : role==="input" ? "leading" : "coincident",
      controllableBy,owner,target:isGuardrail ? null : {value:null,unit:proposal.unit,basis:"unknown"},
      ...(def ? {definitionRef:def.definitionRef} : {}),
      ...(specialized && proposal.id==="outage-events" && thresholds ? {thresholds} : {})};
    if (node.target) tree.measurementPlan.push({kpiId:node.kpiId,action:"establish-baseline",periods:periodFor(reviewCadence)});
    if (!def) tree.definitionRequests.push({kpiId:node.kpiId,intent:node.intent,
      grain:scope==="team" ? "team × review period" : proposal.grain ?? "reporting unit × review period",
      ambiguities:["Confirm inclusion criteria, time boundary and source."]});
    if (!node.owner && !isGuardrail && !notes.some(question=>question.id==="owner")) {
      notes.push(ask("owner","请核实可控范围和负责人（owner）。",true));
    }
    tree.nodes.push(node);
    return node;
  };
  const root = add(selected.root,"target","L0");
  const planned = [{proposal:selected.root},...(selected.children ?? []),...(selected.guardrail ? [{proposal:selected.guardrail}] : [])];
  const extra = mustInclude.filter(id=>!planned.some(entry=>entry.proposal.id===id));
  const mandatorySize = planned.length+extra.length;
  if (mandatorySize>maxKpis || extra.length+(selected.children?.length ?? 0)>5) return refuse("InvalidInput");
  if (selected.guardrail) {
    const guard = add(selected.guardrail,"guardrail","L1");
    root.guardedBy=[guard.kpiId];
    root.gamingRisk=selected.gamingRisk ?? "通过缩窄统计边界或提前记录完成而改善表面结果。";
  }
  for (const child of selected.children ?? []) {
    const node=add(child.proposal,"input","L1");
    const edge:KpiEdge={parent:root.kpiId,child:node.kpiId,relation:child.relation};
    if (child.relation==="driver") {edge.hypothesis=child.hypothesis;edge.confidence="assumed";}
    tree.edges.push(edge);
  }
  const arithmetic=tree.edges.filter(edge=>edge.relation!=="driver");
  const relation=arithmetic[0]?.relation;
  if (relation && relation!=="driver") {
    const checked=[root.kpiId,...arithmetic.map(edge=>edge.child)];
    const knownGrains=checked.flatMap(id=>definitions.has(id) ? [definitions.get(id)!.grain] : []);
    if (new Set(knownGrains).size>1) return refuse("DefinitionConflict");
    tree.decompositionChecks.push({checkId:`${root.kpiId}-identity`,parent:root.kpiId,
      children:arithmetic.map(edge=>edge.child),relation,tolerance:0});
  }
  for (const id of extra) {
    const supplied=existing.find(entry=>entry.metricId===id);
    const name=supplied ? clean(supplied.name) : "待核既有指标";
    if (!name || (scope==="team" && individual.test(name))) return refuse("InvalidInput");
    const node=add(metric(id,name,supplied?.unit ?? "单位待确认","复核调用方要求保留的指标。"),"diagnostic","L1");
    tree.edges.push({parent:root.kpiId,child:node.kpiId,relation:"driver",hypothesis:"复盘中检验该指标与结果是否相关。",confidence:"assumed"});
  }
  const mapped = new Set(tree.nodes.map(node=>node.kpiId));
  for (const item of verdicts) if (mapped.has(item.metricId)) item.mappedTo=item.metricId;
  if (!tree.nodes.some(node=>node.timing==="leading") && mode==="design-new") notes.push(ask("leading","请提供可提前预警的领先指标。",false));
  if (input.constraints?.regulatoryRegime?.length) notes.push(ask("regulatory-source","请提交已核验的规则条款与适用范围，再设置合规目标。",true));
  assertKpiTree(tree,input);
  return tree;
}

export const s162KpiDesignLoopback:LoopbackAgent={policyVersion:"s162-kpi-tree-fixture-v1",refusalCodes,
  async run(raw,tools){return createTree(raw,tools,true);}};
export const genericKpiBaseline:LoopbackAgent={policyVersion:"generic-kpi-fixture-v1",refusalCodes,
  async run(raw,tools){return createTree(raw,tools,false);}};
