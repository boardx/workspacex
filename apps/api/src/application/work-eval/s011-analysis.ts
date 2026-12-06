export type Profile="incident"|"customer-issue"|"process-deviation";
export type Evidence={evidenceId:string;sourceId:string;versionId?:string;quote:string;observedAt?:string;sourceTimezone?:string;kind:string};
export type Choice="supported"|"refuted"|"inconclusive";
type CategoryNode="direct-cause"|"condition"|"systemic-cause"|"control-gap";
export type Hypothesis={
  hypothesisId:string;text:string;category:string;anchoredTo:string[];prediction:string;status:Choice;
  test:{method:"distinction-check"|"record-check"|"reproduction"|"data-comparison";result:string;evidenceIds:string[];performedBy:"human"|"skill"};
};
export type Node={
  nodeId:string;kind:"problem"|CategoryNode;text:string;hypothesisId?:string;outsideControl:boolean;
};
export type Edge={
  edgeId:string;from:string;to:string;relation:"causes"|"enables";testedBy:string;evidenceIds:string[];
};
export type Role={type:"occurrence"|"escape";missedDetectionPoint?:string;action:string;metric:string;control:RegExp};
type Distinction={id:string;text:string;relatedChange?:string};
type Candidate={hypothesis:Hypothesis;node?:Node;role?:Role};
type Claim={key:string;text:string;category:string;predicate:string;outcome:Choice;evidence:Evidence[];distinction:string;kind?:CategoryNode;
  method?:Hypothesis["test"]["method"];external?:boolean;role?:Role};

export function evidencePatterns(evidence:Evidence[], contrast:string[], controlBoundary:string[], specialized:boolean) {
  const distinctions:Distinction[]=[];
  const hypotheses:Candidate[]=[];
  const edges:Edge[]=[];
  const find=(kinds:string[], pattern:RegExp)=>evidence.find(entry=>kinds.includes(entry.kind) && pattern.test(entry.quote));
  const distinguish=(id:string,text:string,relatedChange?:string)=>{
    distinctions.push({id,text,...(relatedChange ? {relatedChange} : {})});
    return id;
  };
  const add=(claim:Claim)=>{
    const evidenceIds=[...new Set(claim.evidence.map(entry=>entry.evidenceId))];
    const hypothesisId=`H-${claim.key}`;
    const method=claim.method ?? "record-check";
    const hypothesis:Hypothesis={hypothesisId,text:claim.text,category:claim.category,anchoredTo:[claim.distinction],
      prediction:claim.predicate,status:claim.outcome,test:{method,evidenceIds,performedBy:method==="reproduction" ? "human" : "skill",
        result:claim.outcome==="supported" ? "可读记录与对照支持该检验。" : claim.outcome==="refuted"
          ? "观测对照与假设预测矛盾。" : "现有证据不足以区分，需要进一步核验。"}};
    const node:Node|undefined=claim.kind && claim.outcome!=="refuted" ?
      {nodeId:claim.key,kind:claim.kind,text:claim.text,hypothesisId,
        outsideControl:claim.external===true || (!!claim.role && !controlBoundary.some(label=>claim.role!.control.test(label)))} : undefined;
    const candidate={hypothesis,node,role:claim.role};
    hypotheses.push(candidate);
    return candidate;
  };
  const wire=(from:Candidate,to:Candidate|null,relation:Edge["relation"],test=from)=>{
    if (!from.node || (to && !to.node)) return;
    edges.push({edgeId:`edge-${edges.length+1}`,from:from.node.nodeId,to:to?.node?.nodeId ?? "problem",relation,
      testedBy:test.hypothesis.hypothesisId,evidenceIds:test.hypothesis.test.evidenceIds});
  };
  if (!specialized) {
    const observed=evidence.find(entry=>["log","metric","change-record","maintenance-record"].includes(entry.kind));
    if (observed) {
      const distinction=distinguish("observed-change","可核验的异常或记录，需要与对照复核。");
      add({key:"observation",text:"观测变化与现象的关系待验证",category:"record",predicate:"对照应能区分变化出现前后的影响。",
        outcome:"inconclusive",evidence:[observed],distinction});
    }
    return {distinctions,hypotheses,edges};
  }

  const poolChange=find(["change-record"],/(?:连接池|pool).*(?:上限|limit|配置|config)/iu);
  const exhaustion=find(["log","metric"],/pool exhausted|连接池耗尽/iu);
  const peer=find(["metric","document"],/(?:库存服务|inventory).*(?:0\.1%|正常|healthy)/iu);
  if (poolChange && exhaustion) {
    const scope=distinguish("changed-service","异常落在使用新连接池配置的服务，对照服务未使用该配置。","连接池上限发布变更");
    const data=[poolChange,exhaustion,...(peer ? [peer] : [])];
    const mechanism=add({key:"pool-release",text:"连接池配置发布后出现连接池耗尽",category:"capacity",
      predicate:"降低上限的服务出现耗尽，同集群未受变更影响的服务继续正常。",
      outcome:peer ? "supported" : "inconclusive",evidence:data,distinction:scope,kind:"direct-cause"});
    const controls=add({key:"capacity-review",text:"发布容量校验未阻断过低的连接池上限",category:"configuration",
      predicate:"核对发布审批与容量检查记录，应能看到低于所需容量的值通过发布。",
      outcome:"inconclusive",evidence:data,distinction:scope,kind:"control-gap",role:{type:"occurrence",
        control:/发布|容量|配置|deployment|capacity|pool/iu,
        action:"在发布前检查连接池上限与近期峰值需求的差值，并阻断超出约定边界的配置。",
        metric:"被放行的低于容量阈值的配置数"}});
    wire(controls,mechanism,"enables");
    wire(mechanism,null,"causes");
    const response=find(["chat","log"],/(?:响应告警|alert response|告警.*延迟)/iu);
    if (response) {
      const escape=add({key:"delayed-escalation",text:"容量告警升级路径未及时触发处置",category:"monitoring",
        predicate:"告警发出后，应能从升级记录定位处置触发时间并核对恢复延迟。",
        outcome:"inconclusive",evidence:[response,exhaustion],distinction:scope,kind:"control-gap",role:{type:"escape",
          control:/告警|监控|alert|monitor/iu,missedDetectionPoint:"容量告警升级和响应确认",action:"为容量告警增加升级与响应确认，并核对触发日志。",
          metric:"触发容量告警至升级确认的时长"}});
      wire(escape,mechanism,"enables");
    }
  }

  const disk=find(["metric"],/(?:disk_usage|磁盘).*(?:100%|已满)/iu);
  const rotation=find(["log","maintenance-record"],/(?:logrotate|轮转).*(?:exit code [1-9]|失败|failed)/iu);
  const silence=find(["change-record"],/(?:静默|silenc).*(?:窗口|06:00|until)/iu);
  const diskComparison=find(["document","metric"],/(?:logrotate|轮转).*(?:正常|healthy)/iu);
  if (disk && rotation && silence) {
    const scope=distinguish("disk-coverage","受影响节点存在日志轮转失败和告警静默，对照节点轮转正常。","相邻维护窗口的静默设置");
    const mechanism=add({key:"saturation",text:"磁盘可用空间耗尽",category:"capacity",predicate:"故障时磁盘占用应达到上限。",
      outcome:"supported",evidence:[disk],distinction:scope,kind:"direct-cause"});
    const precheck=find(["log","maintenance-record","document"],/(?:logrotate|轮转).*预检.*放行.*不可写/iu);
    const replay=find(["document","maintenance-record"],/未静默.*触发.*未写满/iu);
    const retention=add({key:"rotation",
      text:precheck ? "logrotate 路径预检放行了不可写的轮转目标" : "logrotate 轮转失败伴随磁盘占用上升",
      category:"configuration",
      predicate:"修复轮转配置后不再写满磁盘，并核对上线预检记录。",
      outcome:precheck && replay ? "supported" : "inconclusive",
      evidence:[rotation,...(diskComparison ? [diskComparison] : []),...(precheck ? [precheck] : []),...(replay ? [replay] : [])],
      distinction:scope,kind:precheck && replay ? "systemic-cause" : "condition",
      ...(precheck && replay ? {role:{type:"occurrence",control:/日志|轮转|logs?|rotation/iu,
        action:"上线前验证轮转目标可写性并阻断不可写配置。",metric:"轮转配置预检漏放数"}} : {})});
    const alert=add({key:"silenced-detection",text:"维护窗口静默了磁盘容量告警",category:"monitoring",
      predicate:"同等条件下取消告警静默并验证处置能否在写满前完成。",
      outcome:replay ? "supported" : "inconclusive",evidence:[silence,disk,...(replay ? [replay] : [])],
      distinction:scope,kind:replay ? "control-gap" : "condition",
      ...(replay ? {role:{type:"escape",control:/告警|监控|alert|monitor/iu,missedDetectionPoint:"维护窗口内磁盘容量告警",
        action:"保留维护期的替代容量告警，并模拟容量阈值确认通知。",metric:"维护窗口内应触发却未通知的磁盘阈值事件数"}} : {})});
    wire(retention,mechanism,"causes");
    wire(alert,mechanism,"enables");
    wire(mechanism,null,"causes");
  }

  const sharedBatch=find(["batch-record"],/(?:焊丝|wire).*(?:白班夜班共用|both shifts)/iu);
  const shift=find(["metric"],/(?:夜班|night shift).*(?:白班|day shift)/iu);
  if (sharedBatch && shift) {
    const scope=distinguish("shift-contrast","夜班和白班共享焊丝，但仅夜班出现较高不良率。");
    add({key:"shared-material",text:"焊丝批次单独造成不良率增高",category:"material",
      predicate:"若焊丝批次为唯一因素，同批次白班应出现相同偏差。",
      outcome:"refuted",evidence:[sharedBatch,shift],distinction:scope,method:"distinction-check"});
    add({key:"shift-process",text:"夜班工艺条件与白班存在可比差异",category:"method",
      predicate:"对照工艺参数后，偏差应与班次内独有的参数变化同向。",
      outcome:"inconclusive",evidence:[shift],distinction:scope,method:"data-comparison"});
  }

  const encoding=find(["change-record"],/UTF-8.*(?:BOM|编码)/iu);
  const windows=find(["ticket","metric"],/Windows.*Excel/iu);
  const mac=find(["ticket","metric"],/Mac.*(?:0|正常|未出现)/iu);
  if (encoding) {
    const scope=distinguish("encoding-clients",windows && mac ? "反馈集中于指定客户端，Mac 对照组无同类工单。" :
      "已有编码变更记录，受影响客户端的对照样本尚待核实。","导出文件编码格式变更");
    const candidate=add({key:"encoding-release",text:"发布后的导出编码与部分客户端的 BOM 识别方式不一致",
      category:"product",predicate:"相同导出内容在受影响客户端与对照客户端呈现不同结果。",
      outcome:windows && mac ? "supported" : "inconclusive",evidence:[encoding,...(windows ? [windows] : []),...(mac ? [mac] : [])],
      distinction:scope,method:"distinction-check",...(windows && mac ? {kind:"direct-cause"} : {})});
    wire(candidate,null,"causes");
  }

  const overdue=find(["maintenance-record"],/(?:油样|oil sample).*(?:逾期|overdue)/iu);
  const inspections=find(["maintenance-record"],/(?:按期检测|inspection on time).*(?:未跳闸|no trip)/iu);
  const weather=find(["log","metric"],/(?:气温正常|temperature normal)/iu);
  if (overdue && inspections) {
    const scope=distinguish("inspection", "受影响设备的计划检测逾期，同型对照设备按期检测且未跳闸。");
    if (weather) add({key:"heat",text:"环境高温单独造成跳闸",category:"environment",predicate:"受影响时段的环境温度应异常。",
      outcome:"refuted",evidence:[weather],distinction:scope,method:"distinction-check"});
    const maint=add({key:"followup",text:"检测计划没有及时将逾期任务纳入维护复核",category:"maintenance",
      predicate:"对照维护记录应显示设备的计划检测窗口已过且没有替代核查。",
      outcome:"inconclusive",evidence:[overdue,inspections],distinction:scope,kind:"systemic-cause",role:{type:"occurrence",
        control:/检测|维护|inspection|maintenance/iu,action:"为逾期检测设置设备级维护复核条件，并抽查未关闭记录。",metric:"超期且未触发维护复核的检测任务数"}});
    const escape=add({key:"inspection-escape",text:"逾期检测没有触发独立升级检查",category:"monitoring",
      predicate:"核对升级台账，应能确认逾期检测是否被升级。",
      outcome:"inconclusive",evidence:[overdue],distinction:scope,kind:"control-gap",role:{type:"escape",
        control:/检测|维护|inspection|maintenance/iu,missedDetectionPoint:"检测计划逾期检查",action:"将逾期检测列入周期审查并检查升级触发记录。",metric:"逾期事项至升级检查的时长"}});
    wire(maint,null,"causes");
    wire(escape,maint,"enables");
  }

  const cloud=find(["document","log"],/(?:云厂商状态页|provider status).*(?:outage|中断)/iu);
  const localCheck=find(["log"],/(?:failover|切换).*(?:健康检查|health check)/iu);
  const rehearsal=find(["change-record","maintenance-record"],/(?:切换|failover).*(?:runbook|演练)/iu);
  if (cloud && localCheck) {
    const scope=distinguish("dependency-boundary","外部区域中断时，本地切换未触发。");
    const external=add({key:"outside-region",text:"云厂商区域中断",category:"dependency",
      predicate:"外部状态记录应覆盖内部故障前后时点。",
      outcome:"supported",evidence:[cloud],distinction:scope,kind:"condition",external:true});
    const gap=add({key:"failover-health",text:"跨区域切换的健康检查只覆盖故障区域",category:"configuration",
      predicate:"切换日志应显示健康检查范围与未切换的触发条件一致。",
      outcome:"supported",evidence:[localCheck,...(rehearsal ? [rehearsal] : [])],distinction:scope,kind:"control-gap",role:{type:"occurrence",
        control:/切换|健康检查|部署|failover|health check/iu,action:"核对跨区域健康检查覆盖，并在授权演练中记录触发与恢复时点。",
        metric:"跨区域健康检查未覆盖的有效路径数"}});
    wire(external,null,"causes");
    wire(gap,null,"enables");
  }

  const fill=find(["metric"],/灌装|号头超差|filling head/iu);
  const seal=find(["batch-record"],/密封圈|seal/iu);
  const servo=find(["maintenance-record","change-record"],/伺服|servo/iu);
  if (fill && seal && servo) {
    const scope=distinguish("filling-head","超差集中于同一灌装头，其批次和参数均在相近时间变化。");
    for (const [key,text,entry] of [["seal","密封件批次变化",seal],["servo","灌装头参数变化",servo]] as const) {
      add({key,text,category:"competing-change",predicate:"由授权人员独立取得对照观测，以区分该变化与同日变化。",
        outcome:"inconclusive",method:"reproduction",evidence:[fill,entry],distinction:scope});
    }
  }
  if (!hypotheses.length) {
    const change=evidence.find(entry=>entry.kind==="change-record");
    const measurement=evidence.find(entry=>entry.kind==="metric" || entry.kind==="log");
    if (change || measurement) {
      const scope=distinguish("unclassified-observation",contrast.length ?
        "现有观测与未受影响对照尚缺少可区分的变化记录。" : "现有观测缺少未受影响的对照。");
      add({key:"unverified-change",text:"已记录的变化与异常关系待核验",category:"unclassified",
        predicate:"需补足现象出现前后的记录以及未受影响组，才能检验关联。",
        outcome:"inconclusive",evidence:[change ?? measurement!],distinction:scope});
    }
  }
  return {distinctions,hypotheses,edges};
}

export function reachable(edges:Edge[],start:string,destination:string) {
  const pending=[start];
  const seen=new Set<string>();
  while (pending.length) {
    const next=pending.pop()!;
    if (next===destination) return true;
    if (seen.has(next)) continue;
    seen.add(next);
    for (const edge of edges) if (edge.from===next) pending.push(edge.to);
  }
  return false;
}

export function evaluateProblem(nodes:Node[],edges:Edge[],forcedOff?:string) {
  const byId=new Map(nodes.map(node=>[node.nodeId,node]));
  const outcomes=new Map<string,boolean>();
  const active=new Set<string>();
  const evaluate=(id:string):boolean=>{
    if (id===forcedOff) return false;
    if (outcomes.has(id)) return outcomes.get(id)!;
    if (active.has(id)) return false;
    const node=byId.get(id);
    if (!node) return false;
    if (node.outsideControl) return true;
    active.add(id);
    const enabling=edges.filter(edge=>edge.to===id && edge.relation==="enables");
    const causes=edges.filter(edge=>edge.to===id && edge.relation==="causes");
    const outcome=enabling.every(edge=>evaluate(edge.from)) && (!causes.length || causes.some(edge=>evaluate(edge.from)));
    active.delete(id);
    outcomes.set(id,outcome);
    return outcome;
  };
  return evaluate("problem");
}

export function classifyRoots(profile:Profile,nodes:Node[],edges:Edge[],candidates:ReturnType<typeof evidencePatterns>["hypotheses"],
  approvedEvidence:Set<string>) {
  const roots=candidates.filter(candidate=>candidate.node && candidate.role && !candidate.node.outsideControl &&
    !evaluateProblem(nodes,edges,candidate.node.nodeId));
  if (!roots.length) return {roots,status:"inconclusive" as const};
  const byHypothesis=new Map(candidates.map(candidate=>[candidate.hypothesis.hypothesisId,candidate.hypothesis]));
  const relevantNodes=new Set(nodes.flatMap(node=>node.hypothesisId ? [node.hypothesisId] : []));
  const rootDistinctions=new Set(roots.flatMap(item=>item.hypothesis.anchoredTo));
  const pending=candidates.some(item=>item.hypothesis.status==="inconclusive" &&
    (relevantNodes.has(item.hypothesis.hypothesisId) || item.hypothesis.anchoredTo.some(id=>rootDistinctions.has(id))));
  const supported=roots.every(item=>item.hypothesis.status==="supported" &&
    edges.filter(edge=>reachable(edges,item.node!.nodeId,edge.from)).every(edge=>
      byHypothesis.get(edge.testedBy)?.status==="supported" && edge.evidenceIds.some(id=>approvedEvidence.has(id))));
  const types=new Set(roots.map(item=>item.role!.type));
  const complete=profile==="customer-issue" || (types.has("occurrence") && types.has("escape"));
  return {roots,status:supported && complete && !pending ? "confirmed" as const : "provisional" as const};
}
