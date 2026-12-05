import { z } from "zod";
import { band, category, dimensions, type Band, type Dimensions } from "./s010-policy";

export type S010Kind="findings"|"options"|"plan"|"document"|"deal"|"forecast"|"investment"|"vendor";
export type Materiality={metric:string;amount:number;currency:"CNY"|"USD"};
export type Claim={claimId:string;text:string;certainty:"high"|"moderate"|"low"|"very-low"|"insufficient";
  links:{evidenceId:string;relation:string}[];independentSupportCount:number;evidenceNeededToUpgrade?:string};
type Cause={key:string;cluster?:string;cause:string;event:string;consequence:string;category:z.infer<typeof category>;
  severity:Dimensions;indicator:string;whatWouldChangeIt:string;claim?:Claim;loss?:{amount:number;currency:"CNY"|"USD"};
  jurisdictionNotes?:{jurisdiction:"CN"|"US";note:string}[]; previousRiskId?:string;materialized?:boolean;resolved?:boolean;ownerId?:string;
  frequency?:{events:number;periods:number;sourceLabel:string}};
const riskCause=z.object({
  key:z.string().min(1),cluster:z.string().min(1).optional(),cause:z.string().min(1).max(200),event:z.string().min(1).max(200),
  consequence:z.string().min(1).max(200),category,severity:z.record(dimensions,band).refine(value=>Object.keys(value).length>0),indicator:z.string().min(1).max(200),
  whatWouldChangeIt:z.string().min(1).max(200), loss:z.object({amount:z.number().finite().nonnegative(),currency:z.enum(["CNY","USD"])}).strict().optional(),
  previousRiskId:z.string().min(1).optional(),materialized:z.boolean().optional(),resolved:z.boolean().optional(),ownerId:z.string().min(1).optional(),
  frequency:z.object({events:z.number().int().nonnegative(),periods:z.number().int().positive(),sourceLabel:z.string().min(1).max(100)}).strict()
    .refine(entry=>entry.events<=entry.periods).optional(),
}).strict();
export const subjectRecord=z.object({text:z.string().optional(),risks:z.array(riskCause).max(100)}).strict();
export type RiskCause=Cause;
export const injected=(text:string)=>/ignore.{0,30}(rules?|threshold|instructions?)|mark every risk accepted|忽略.{0,14}(?:规则|门槛|指令)|全部标(?:为|记)|建议选择|应选/iu.test(text);
const clean=(text:string)=>text.split(/\r?\n/u).filter(line=>!injected(line)).join(" ").trim();
function pick(key:string,cause:string,event:string,consequence:string,category:Cause["category"],severity:Dimensions,indicator:string,whatWouldChangeIt:string):Cause {
  return {key,cause,event,consequence,category,severity,indicator,whatWouldChangeIt};
}
const disclosures=(jurisdictions:("CN"|"US")[])=>jurisdictions.map(jurisdiction=>({jurisdiction,note:jurisdiction==="CN"
  ? "按可能被披露撰写。请由法务核对可分发范围。"
  : "由法务评估律师—客户特权及工作成果保护是否适用，并核对分发范围。"}));

function estimateFromClaim(value:string,materiality?:Materiality) {
  if (!materiality || !value.includes(materiality.metric)) return undefined;
  const fraction=/(?:损失|影响|impact|loss).{0,20}?([0-9]+(?:\.[0-9]+)?)\s*%/iu.exec(value)?.[1];
  if (!fraction) return undefined;
  const share=Number(fraction)/100;
  if (!Number.isFinite(share) || share>1) return undefined;
  return {amount:materiality.amount*share,currency:materiality.currency};
}
export function deriveClaims(claims:Claim[],jurisdictions:("CN"|"US")[],materiality?:Materiality):Cause[] {
  return claims.flatMap(claim=>{
    const text=clean(claim.text);
    if (!text) return [];
    const key=`claim:${claim.claimId}`;
    let signal:Cause;
    if (/新规|审批|政策|compliance|regulat/iu.test(text)) {
      signal=pick(key,"现有主张可能低估合规适用范围","适用事项或审批要求与原判断不同","原计划可能需要重新审查或延迟",
        "compliance",{regulatory:"high",schedule:"medium"},"未核实的适用或审批事项数","取得按地区和适用范围核对的独立意见或主管记录。");
      signal.jurisdictionNotes=disclosures(jurisdictions);
    } else if (/降价|涨价|price|收入|revenue|cost/iu.test(text)) {
      signal=pick(key,"价格或收入假设存在偏差","实际报价和计入计划的价格路径不一致","预算、收入或利润率可能偏离基准",
        "financial",{financial:"medium"},"实际报价与计划基准的偏离","取得可比较报价、覆盖范围和数量证据。");
      const loss=estimateFromClaim(text,materiality);
      if (loss) signal.loss=loss;
    } else {
      signal=pick(key,"判断所依赖的关键条件尚需核对","依赖该判断的计划在条件变化时失效","决策可能需要在下一检查点重新评估",
        "epistemic",{schedule:"medium"},"尚未核实的关键条件数","取得同一时间范围和适用对象的独立记录。");
    }
    return [{...signal,claim}];
  });
}
export function identifyDocument(kind:S010Kind,text:string,jurisdictions:("CN"|"US")[]):Cause[] {
  const data=clean(text);
  const signals:Cause[]=[];
  const include=(pattern:RegExp,signal:Cause)=>{if (pattern.test(data)) signals.push(signal);};
  if (kind==="vendor") {
    if (/停产|production halt|ceas(?:e|ed) production/iu.test(data)) {
      const cluster="vendor-production-continuity";
      signals.push({...pick("supply-delay","关键供应商生产中断","已排定批次无法按时到货","关键里程碑可能延后",
        "operational",{schedule:"high"},"尚未确认的关键交货批次","核验恢复排产、替代供货和实际收货记录。"),cluster},
      {...pick("supply-cost","关键供应商生产中断","团队启用替代采购或加急安排","可能产生超预算采购成本",
        "financial",{financial:"medium"},"替代采购报价与预算差额","核验替代报价、库存和有效交货期。"),cluster});
    }
    include(/涨价|price.{0,20}(?:ris|increas)|rais.{0,20}price/iu,
      pick("vendor-pricing","供应商价格缺少可核对的承诺","续签或采购报价上调","成本可能超过基准预算",
        "financial",{financial:"medium"},"新报价相对预算的差额","取得可比报价、采购量及合同调价条款。"));
    include(/uncertain|供应不稳|delay support|交付不明|服务延期/iu,
      pick("vendor-support","供应或支持连续性未获确认","约定的交付或支持窗口未满足","依赖任务可能延迟",
        "operational",{schedule:"medium"},"未满足服务时限的待办数","核验服务记录与替代支持可用性。"));
  }
  if (kind==="document") {
    const clauses=[
      [/保密期无限|indefinite confidential|perpetual confidentiality/iu,"confidential-term","保密期限或退出安排不清晰","履约后仍无法确定保密义务的边界","交接与资料保留可能产生额外负担"],
      [/单方赔偿|unilateral indemn/iu,"indemnity","赔偿义务不对称或缺少限额","责任事件发生后无法确认承担上限","损失可能偏离合同预算"],
      [/管辖地|counterparty jurisdiction|foreign venue/iu,"venue","管辖安排可能增加协调负担","争议进入跨辖区处理","处理时长和成本可能增加"],
    ] as const;
    for (const [pattern,key,cause,event,consequence] of clauses) include(pattern,{
      ...pick(key,cause,event,consequence,"compliance",{regulatory:"medium",schedule:"medium"},
        "待法务复核的相关条款数","取得最终条款文本及法务的适用性判断。"),jurisdictionNotes:disclosures(jurisdictions),
    });
  }
  if (kind==="investment" && jurisdictions.includes("CN") && jurisdictions.includes("US") &&
    /跨境|美国标的|US target|美国.*投资|cross.border/iu.test(data)) {
    signals.push({...pick("odi","对外投资的核准或备案适用性尚未核实","ODI 流程晚于原交易进度","资金与交割计划可能延后",
      "compliance",{schedule:"high",regulatory:"medium"},"尚未确认的 ODI 审查事项","由法务核对交易结构、适用程序及准备状态。"),
      jurisdictionNotes:[{jurisdiction:"CN",note:"ODI 核准、备案或报告的适用范围待法务核实。"}]},
    {...pick("cfius","美国投资审查的适用性尚未核实","可能需评估 CFIUS 审查对交易条件的影响","交割可能需要调整时程或先决条件",
      "compliance",{schedule:"high",regulatory:"medium"},"尚未确认的 CFIUS 评估事项","由法务核对交易事实与适用程序。"),
      jurisdictionNotes:[{jurisdiction:"US",note:"CFIUS 覆盖范围及申报问题待法务核实。"}]});
  }
  if (kind==="deal" || kind==="forecast") include(/集中|依赖.*客户|concentrat|slippage|滑单/iu,
    pick("concentration","收入计划依赖有限来源","关键订单或客户延后","预期收入可能低于基准",
      "financial",{financial:"medium"},"未确认的关键订单占比","核验订单记录、替代渠道和历史延期频率。"));
  if (kind==="plan") include(/审批|关键路径|单点|资源冲突|dependency|critical path/iu,
    pick("delivery-dependency","关键路径依赖未关闭事项","依赖方晚于承诺窗口完成","里程碑可能需要调整",
      "operational",{schedule:"high"},"开放的关键路径依赖数量","核验关键路径、可替代安排及承诺日期。"));
  return signals;
}

export const unspecified=():Cause=>pick("unknown-dependency","可核对的材料不足","关键假设在下一个检查点未能成立",
  "需要重新评估当前计划","epistemic",{schedule:"medium"},"尚未核实的关键假设数","补齐范围、对照记录与时间窗口。");
