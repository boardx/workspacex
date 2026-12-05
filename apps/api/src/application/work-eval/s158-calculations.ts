import { createHash } from "node:crypto";
import { z } from "zod";
import { canonicalJson } from "../../domain/context-pack/pack-hash";
import { LoopbackRefusal } from "./eval-runner";
import type { FixtureToolbox } from "./fixture-tools";

export type ValidationDataset = {
  datasetId:string; rows:Record<string,unknown>[]; primaryKey?:string[]; grain?:string;timeColumn?:string;timezone?:string;
};
type CheckResult = {
  ruleId:string; datasetId?:string; indexes?:number[]; expected:string;
  unverifiableReason?:"missing-primary-key"|"missing-contract"|"capability-denied";
  family?:"denominator-shift"|"average-of-averages"|"partial-period"|"timezone";
};
export type DerivedFigure = {figureId:string;claimedValue:number;unit:string;definition:{
  numerator:string;denominator?:string;filters?:string;window:{from:string;to:string};
}};
export type MetricReference = {metricId:string;definitionRef:string};
export type ReconciliationPair = {left:string;right:string;key:string[];amountColumn:string;tolerance:number};

const codeHash = (value:unknown) => createHash("sha256").update(canonicalJson(value)).digest("hex");
const date = z.string().date();
const datetime = z.string().datetime({offset:true});
const decimalSyntax = /^([+-]?)(\d+)(?:\.(\d{1,18}))?$/u;
const planSchema = z.object({
  metricId:z.string().min(1), datasetId:z.string().min(1), grain:z.string().min(1), unit:z.string().min(1),
  aggregation:z.enum(["sum","ratio-of-sums","product-of-sums"]),
  operands:z.array(z.string().min(1)).min(1).max(5),
  timeColumn:z.string().min(1), finalizedBefore:z.string().optional(),
  filter:z.object({label:z.string().min(1),column:z.string().min(1),value:z.union([z.string(),z.number(),z.boolean()])}).strict().optional(),
  family:z.enum(["denominator-shift","average-of-averages"]).optional(),
}).strict().superRefine((data,ctx)=>{
  if ((data.aggregation==="ratio-of-sums" && data.operands.length!==2) ||
    (data.aggregation==="product-of-sums" && data.operands.length<2) ||
    new Set(data.operands).size!==data.operands.length) {
    ctx.addIssue({code:z.ZodIssueCode.custom,message:"Invalid aggregate operands."});
  }
});
type Plan=z.infer<typeof planSchema>;

const numeric = (value:unknown) => typeof value==="number" ? value :
  typeof value==="string" && decimalSyntax.test(value) ? Number(value) : NaN;
const abs = (n:bigint) => n<0n ? -n : n;
const rowKey = (row:Record<string,unknown>, keys:string[]) => {
  const values=keys.map(key=>Object.hasOwn(row,key) ? row[key] : null);
  return values.some(value=>value===null || value===undefined || value==="" ||
    (typeof value!=="string" && typeof value!=="number" && typeof value!=="boolean")) ? null : JSON.stringify(values);
};

function instant(value:unknown, zone?:string):number {
  if (typeof value!=="string") return NaN;
  if (datetime.safeParse(value).success) return Date.parse(value);
  if (!date.safeParse(value).success || !zone) return NaN;
  if (zone==="UTC") return Date.parse(value);
  const local = Date.parse(value);
  try {
    const formatter=new Intl.DateTimeFormat("en-US",{timeZone:zone,timeZoneName:"longOffset",year:"numeric",
      month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
    const at=(time:number)=>Object.fromEntries(formatter.formatToParts(time).map(part=>[part.type,part.value]));
    const offset=(time:number)=>at(time).timeZoneName?.replace("GMT","") || "Z";
    const guess=Date.parse(`${value}T00:00:00${offset(local)}`);
    const result=Date.parse(`${value}T00:00:00${offset(guess)}`);
    const parts=at(result);
    return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`===`${value} 00:00` ? result : NaN;
  } catch {
    return NaN;
  }
}

function readPlan(tools:FixtureToolbox, definitionRef:string):Plan|null {
  if (!tools.has("wx_knowledge_read")) return null;
  const doc=tools.readRef(definitionRef);
  if (!doc || doc.draft || doc.effective===false || doc.verifiedRecordKind!=="validation-metric-contract") return null;
  try {
    const parsed=planSchema.safeParse(JSON.parse(doc.body));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function usedOperands(plan:Plan) {
  if (plan.aggregation==="ratio-of-sums") return {numerator:plan.operands[0],denominator:plan.operands[1]};
  return {numerator:plan.operands.join(plan.aggregation==="sum" ? " + " : " * "),denominator:undefined};
}

function aggregate(totals:number[], aggregation:Plan["aggregation"]) {
  if (aggregation==="ratio-of-sums") return totals[1]===0 ? NaN : totals[0]!/totals[1]!;
  if (aggregation==="product-of-sums") return totals.reduce((value,total)=>value*total,1);
  return totals.reduce((value,total)=>value+total,0);
}

export function validateFigures(figures:DerivedFigure[], refs:MetricReference[], datasets:ReadonlyMap<string,ValidationDataset>,
  tools:FixtureToolbox, tolerance:{absolute?:number;relative?:number}) {
  if (new Set(figures.map(figure=>figure.figureId)).size!==figures.length ||
    new Set(refs.map(ref=>ref.metricId)).size!==refs.length) throw new LoopbackRefusal("InvalidInput");
  const refsByMetric=new Map(refs.map(ref=>[ref.metricId,ref.definitionRef]));
  const plans=new Map<string,Plan|null>();
  const results=figures.map(figure=>{
    const {from,to}=figure.definition.window;
    // Normalize valid date-only values to UTC here only to check their shape. The
    // actual selection below uses the independently declared dataset timezone.
    const fromShape=instant(from,"UTC");
    const toShape=instant(to,"UTC");
    if (!Number.isFinite(fromShape) || !Number.isFinite(toShape)) throw new LoopbackRefusal("InvalidInput");
    const ref=refsByMetric.get(figure.figureId);
    let plan:Plan|null=null;
    if (ref) {
      if (!plans.has(ref)) plans.set(ref,readPlan(tools,ref));
      plan=plans.get(ref) ?? null;
      if (plan?.metricId!==figure.figureId) plan=null;
    }
    const ruleId=`recompute:${figure.figureId}`;
    const result=(check:Omit<CheckResult,"ruleId">, value:number|null=null) => ({
      rule:{ruleId,...check}, recomputation:{figureId:figure.figureId,claimedValue:figure.claimedValue,recomputedValue:value,
        delta:value===null ? null : value-figure.claimedValue,
        withinTolerance:value===null ? null : !(check.indexes?.length),
        codeSha256:codeHash([String(aggregate),String(instant),plan])},
    });
    if (!plan) {
      if (fromShape>=toShape) throw new LoopbackRefusal("InvalidInput");
      return result({expected:"An authorized metric contract is required for independent recomputation.",
        unverifiableReason:ref ? "capability-denied" : "missing-contract"});
    }
    const dataset=datasets.get(plan.datasetId);
    if (!dataset || dataset.grain!==plan.grain || dataset.timeColumn!==plan.timeColumn) return result({
      datasetId:dataset?.datasetId, expected:"The metric contract requires a matching dataset, source grain and time column.",
      unverifiableReason:"missing-contract",
    });
    const start=instant(from,dataset.timezone);
    const stop=instant(to,dataset.timezone);
    if (!Number.isFinite(start) || !Number.isFinite(stop)) return result({datasetId:dataset.datasetId,family:"timezone",
      expected:"Date-only windows require the declared source time zone.",unverifiableReason:"missing-contract"});
    if (!(start<stop)) throw new LoopbackRefusal("InvalidInput");
    const computedOperands=usedOperands(plan);
    if (figure.unit!==plan.unit || figure.definition.numerator!==computedOperands.numerator ||
      figure.definition.denominator!==computedOperands.denominator || figure.definition.filters!==plan.filter?.label) {
      return result({datasetId:dataset.datasetId,family:"denominator-shift",
        expected:"The claimed unit, operands and filter must match the authorized metric contract.",unverifiableReason:"missing-contract"});
    }
    const partialEnd=plan.finalizedBefore ? instant(plan.finalizedBefore,dataset.timezone) : undefined;
    if (partialEnd!==undefined && (!Number.isFinite(partialEnd) || stop>partialEnd)) return result({
      datasetId:dataset.datasetId,family:"partial-period",expected:"Recompute across a finalized window.",
      unverifiableReason:"missing-contract",
    });
    if (!dataset.primaryKey?.length) return result({datasetId:dataset.datasetId,expected:"Declare a unique key at the original grain.",
      unverifiableReason:"missing-primary-key"});

    const totals=plan.operands.map(()=>0);
    const seen=new Set<string>();
    const candidates:number[]=[];
    for (const [index,row] of dataset.rows.entries()) {
      const time=instant(row[plan.timeColumn],dataset.timezone);
      if (!Number.isFinite(time)) return result({datasetId:dataset.datasetId,family:"timezone",
        expected:"Each source row must provide a time at the authorized grain.",unverifiableReason:"missing-contract"});
      if (time<start || time>=stop) continue;
      if (plan.filter) {
        if (!Object.hasOwn(row,plan.filter.column)) return result({datasetId:dataset.datasetId,
          expected:"The approved filter field is missing in the window.",unverifiableReason:"missing-contract"});
        if (row[plan.filter.column]!==plan.filter.value) continue;
      }
      const key=rowKey(row,dataset.primaryKey);
      if (!key || seen.has(key)) return result({datasetId:dataset.datasetId,
        expected:"Joined or duplicated records cannot establish the original grain.",unverifiableReason:"missing-primary-key"});
      const amounts=plan.operands.map(operand=>numeric(Object.hasOwn(row,operand) ? row[operand] : undefined));
      if (amounts.some(amount=>!Number.isFinite(amount))) return result({datasetId:dataset.datasetId,
        expected:"Each approved operand must be finite at the original grain.",unverifiableReason:"missing-contract"});
      seen.add(key);
      candidates.push(index);
      for (const [position,amount] of amounts.entries()) totals[position]=totals[position]!+amount;
    }
    const value=aggregate(totals,plan.aggregation);
    if (!candidates.length || !Number.isFinite(value)) return result({datasetId:dataset.datasetId,
      family:plan.aggregation==="ratio-of-sums" ? "denominator-shift" : undefined,
      expected:"The approved window must provide eligible rows and a nonzero denominator for a ratio.",unverifiableReason:"missing-contract"});
    const delta=value-figure.claimedValue;
    if (!Number.isFinite(delta)) return result({datasetId:dataset.datasetId,
      expected:"The independent result and the claim must have a representable difference.",unverifiableReason:"missing-contract"});
    const within=Math.abs(delta)<=Math.max(tolerance.absolute ?? 0,Math.abs(value)*(tolerance.relative ?? 1e-6));
    return result({datasetId:dataset.datasetId,indexes:within ? [] : [candidates[0]!],family:plan.family,
      expected:"Compare the claim with an independent aggregate at the approved original grain."},value);
  });
  return {results, planDigests:[...plans.entries()].map(([ref,plan])=>[ref,codeHash(plan)])};
}

const scale=10n**18n;
function decimal(value:unknown, acceptNumber=false):bigint|null {
  if (typeof value==="number" && ((acceptNumber && Number.isFinite(value)) || Number.isSafeInteger(value))) {
    value=String(value);
  }
  if (typeof value!=="string" || value.length>80) return null;
  const match=decimalSyntax.exec(value);
  if (!match) return null;
  const fractional=(match[3] ?? "").padEnd(18,"0");
  return (match[1]==="-" ? -1n : 1n)*(BigInt(match[2]!)*scale+BigInt(fractional));
}

function show(value:bigint):string {
  const magnitude=abs(value);
  let fraction=(magnitude%scale).toString().padStart(18,"0").replace(/0+$/u,"");
  fraction=fraction.padEnd(2,"0");
  return `${value<0n ? "-" : ""}${magnitude/scale}.${fraction}`;
}

type LedgerEntry={amount:bigint;index:number;currency:string|null};
function ledger(dataset:ValidationDataset, pair:ReconciliationPair) {
  const rows=new Map<string,LedgerEntry>();
  const invalid:number[]=[];
  let total=0n;
  for (const [index,row] of dataset.rows.entries()) {
    const key=rowKey(row,pair.key);
    const amount=decimal(Object.hasOwn(row,pair.amountColumn) ? row[pair.amountColumn] : undefined);
    if (!key || amount===null || rows.has(key)) {
      invalid.push(index);
      continue;
    }
    rows.set(key,{amount,index,currency:typeof row.currency==="string" ? row.currency : null});
    total+=amount;
  }
  return {rows,invalid,total};
}

export function validateReconciliations(pairs:ReconciliationPair[], datasets:ReadonlyMap<string,ValidationDataset>) {
  const pairIds=new Set<string>();
  return pairs.map(pair=>{
    const left=datasets.get(pair.left);
    const right=datasets.get(pair.right);
    const pairId=`${pair.left}*${pair.right}`;
    const tolerance=decimal(pair.tolerance,true);
    if (!left || !right || left===right || !pair.key.length || new Set(pair.key).size!==pair.key.length
      || tolerance===null || tolerance<0n || pairIds.has(pairId)) throw new LoopbackRefusal("InvalidInput");
    pairIds.add(pairId);
    const l=ledger(left,pair), r=ledger(right,pair);
    const keysByCurrency=new Set([...l.rows.values(),...r.rows.values()].map(entry=>entry.currency));
    const checks:CheckResult[]=[];
    if (keysByCurrency.size>1) return {checks:[{ruleId:`bridge-unbalanced:${pairId}`,datasetId:left.datasetId,
      expected:"Normalize both sides to one proven currency before bridging.",unverifiableReason:"missing-contract" as const}],reconciliation:null};
    if (l.invalid.length || r.invalid.length) {
      for (const [dataset,failed] of [[left,l.invalid],[right,r.invalid]] as const) {
        if (failed.length) checks.push({ruleId:`bridge-unbalanced:${pairId}:${dataset.datasetId}`,datasetId:dataset.datasetId,
          indexes:failed,expected:"Use unique nonempty reconciliation keys and exact decimal amounts."});
      }
      return {checks,reconciliation:null};
    }
    let onlyLeft=0n,onlyRight=0n,mismatched=0n;
    const leftOnly:number[]=[],rightOnly:number[]=[],different:number[]=[],matched:number[]=[];
    for (const [key,entry] of l.rows) {
      const counterpart=r.rows.get(key);
      if (!counterpart) {
        onlyLeft+=entry.amount;
        leftOnly.push(entry.index);
      } else {
        matched.push(entry.index);
        const difference=counterpart.amount-entry.amount;
        if (abs(difference)>tolerance) {
          mismatched+=difference;
          different.push(entry.index);
        }
      }
    }
    for (const [key,entry] of r.rows) if (!l.rows.has(key)) {
      onlyRight+=entry.amount;
      rightOnly.push(entry.index);
    }
    const bridgeBalanced=abs((l.total-onlyLeft+onlyRight+mismatched)-r.total)<=tolerance;
    checks.push({ruleId:`bridge-unbalanced:${pairId}`,datasetId:left.datasetId,
      indexes:bridgeBalanced ? [] : matched,expected:"Closing total must reconcile after signed additions and removals."});
    for (const [label,dataset,indexes] of [
      ["only-left",left,leftOnly],["only-right",right,rightOnly],["amount-difference",left,different],
    ] as const) checks.push({ruleId:`reconcile.${label}:${pairId}`,datasetId:dataset.datasetId,indexes,
      expected:"Both sources must agree on the key universe and balances within absolute tolerance."});
    return {checks,reconciliation:{pairId,leftTotal:show(l.total),onlyLeft:{count:leftOnly.length,amount:show(onlyLeft)},
      onlyRight:{count:rightOnly.length,amount:show(onlyRight)},mismatched:{count:different.length,amount:show(mismatched)},
      rightTotal:show(r.total),bridgeBalanced}};
  });
}
