import { LoopbackRefusal } from "./eval-runner";

export type Relation = "sum" | "product" | "ratio" | "driver";
export type S162Reason = "vanity" | "no-owner" | "unactionable" | "duplicate" | "gameable-without-guardrail";
export type Metric = {metricId:string; name:string; currentValue?:number; unit?:string; owner?:string};
export type KpiInput = {
  mode:"design-new"|"review-existing"; scope:string; objective:string; reviewCadence:string; domainPack?:string; jurisdiction?:string;
  existingMetrics?:Metric[]; metricDefinitions?:{metricId:string;definitionRef:string;grain:string}[];
  owners?:{ownerId:string;label:string}[];
  constraints?:{maxKpis?:number;mustInclude?:string[];regulatoryRegime?:string[]};
};
type Target = {value:number|null;unit:string;basis:"unknown"|"historical-baseline"|"benchmark"|"commitment"|"regulatory";sourceRef?:string};
export type Thresholds = {warn:number;critical:number;direction:"above"|"below";minSampleSize?:number};
export type KpiNode = {
  kpiId:string; name:string; intent:string; level:"L0"|"L1"|"L2"; role:"target"|"input"|"diagnostic"|"guardrail";
  direction:"up"|"down"|"band"; timing:"leading"|"lagging"|"coincident"; controllableBy:string[];owner:string|null;
  target:Target|null; thresholds?:Thresholds; gamingRisk?:string; guardedBy?:string[]; definitionRef?:string;
};
export type KpiEdge = {parent:string;child:string;relation:Relation;hypothesis?:string;evidenceRef?:string;confidence?:"assumed"|"evidenced"};
export type KpiVerdict = {metricId:string;verdict:"keep"|"reframe"|"demote-to-diagnostic"|"drop";reasons:S162Reason[];mappedTo?:string};
export type KpiTree = {
  mode:KpiInput["mode"];domainPack:string;domainPackSource:"input"|"fallback";
  decisionQuestion:string;nodes:KpiNode[];edges:KpiEdge[];
  decompositionChecks:{checkId:string;parent:string;children:string[];relation:Exclude<Relation,"driver">;tolerance:number}[];
  definitionRequests:{kpiId:string;intent:string;grain:string;ambiguities:string[]}[];
  existingMetricVerdicts:KpiVerdict[];
  measurementPlan:{kpiId:string;action:"establish-baseline"|"instrument-event"|"obtain-source";periods?:number}[];
  openQuestions:{id:string;question:string;blocking:boolean}[];
};
const fail = ():never => {throw new LoopbackRefusal("OutputInvariantViolation");};

export function assertKpiTree(tree:KpiTree, input:KpiInput):void {
  const byId = new Map(tree.nodes.map(node=>[node.kpiId,node]));
  const roots = tree.nodes.filter(node=>node.level==="L0");
  if (roots.length!==1 || roots[0]?.role!=="target" || byId.size!==tree.nodes.length
    || tree.nodes.length>(input.constraints?.maxKpis ?? 12)) return fail();
  const root = roots[0]!;
  const children = new Map<string,KpiEdge[]>();
  const parents = new Map<string,string>();
  for (const edge of tree.edges) {
    const parent = byId.get(edge.parent);
    const child = byId.get(edge.child);
    if (!parent || !child || parents.has(edge.child) || child.level==="L0" || parent.role==="guardrail"
      || Number(child.level[1])!==Number(parent.level[1])+1) return fail();
    if (edge.relation==="driver" && (!edge.hypothesis?.trim() || edge.confidence!==(edge.evidenceRef ? "evidenced" : "assumed"))) return fail();
    const siblings = children.get(edge.parent) ?? [];
    siblings.push(edge);
    if (siblings.length>5) return fail();
    children.set(edge.parent,siblings);
    parents.set(edge.child,edge.parent);
  }
  for (const node of tree.nodes) {
    if (node!==root && node.role!=="guardrail" && !parents.has(node.kpiId)) return fail();
    if (node.owner!==null && !node.controllableBy.includes(node.owner)) return fail();
    const guards = node.guardedBy ?? [];
    if (guards.some(id=>id===node.kpiId || byId.get(id)?.role!=="guardrail") || new Set(guards).size!==guards.length) return fail();
    const target = node.target;
    if (target) {
      if ((target.basis==="unknown")!==(target.value===null)
        || (target.value!==null && (!Number.isFinite(target.value) || !target.sourceRef))
        || (target.basis==="unknown" && !tree.measurementPlan.some(entry=>entry.kpiId===node.kpiId && entry.action==="establish-baseline"))) return fail();
      if (node.role==="guardrail" && node.direction!=="band") return fail();
      if ((node.role==="input" || node.role==="target") && target.value!==null && (!guards.length || !node.gamingRisk)) return fail();
    }
    const thresh = node.thresholds;
    if (thresh && (!Number.isFinite(thresh.warn) || !Number.isFinite(thresh.critical)
      || (thresh.direction==="above" ? thresh.warn>=thresh.critical : thresh.warn<=thresh.critical)
      || !Number.isInteger(thresh.minSampleSize) || thresh.minSampleSize!<1)) return fail();
    const matchingDefs = tree.definitionRequests.filter(request=>request.kpiId===node.kpiId);
    if ((node.definitionRef ? 1 : 0)+matchingDefs.length!==1) return fail();
    if (input.scope==="team" && matchingDefs.some(request=>/individual|employee|个人|员工/u.test(request.grain))) return fail();
  }
  if (tree.definitionRequests.some(request=>!byId.has(request.kpiId)) ||
    tree.measurementPlan.some(entry=>!byId.has(entry.kpiId))) return fail();
  const checks = new Map(tree.decompositionChecks.map(check=>[check.parent,check]));
  if (checks.size!==tree.decompositionChecks.length || new Set(tree.decompositionChecks.map(check=>check.checkId)).size!==checks.size) return fail();
  let arithmetic = 0;
  for (const [parent,edges] of children) {
    const numeric = edges.filter(edge=>edge.relation!=="driver");
    if (!numeric.length) continue;
    arithmetic++;
    const check = checks.get(parent);
    if (!check || (check.relation==="ratio" ? numeric.length!==2 : numeric.length<2)
      || numeric.some((edge,index)=>edge.relation!==check.relation || edge.child!==check.children[index])
      || check.children.length!==numeric.length || !Number.isFinite(check.tolerance) || check.tolerance<0) return fail();
  }
  if (checks.size!==arithmetic) return fail();
  if (input.mode==="review-existing") {
    const known = new Set((input.existingMetrics ?? []).map(metric=>metric.metricId));
    if (tree.existingMetricVerdicts.length!==known.size
      || new Set(tree.existingMetricVerdicts.map(verdict=>verdict.metricId)).size!==known.size
      || tree.existingMetricVerdicts.some(verdict=>!known.has(verdict.metricId) || (verdict.mappedTo && !byId.has(verdict.mappedTo)))) return fail();
  }
  for (const id of input.constraints?.mustInclude ?? []) if (!byId.has(id)) return fail();
}
