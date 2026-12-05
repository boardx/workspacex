import { readFileSync } from "node:fs";
import { z } from "zod";

export const band=z.enum(["low","medium","high"]);
export type Band=z.infer<typeof band>;
const level=z.enum(["low","medium","high","critical"]);
export type Level=z.infer<typeof level>;
export const dimensions=z.enum(["financial","schedule","regulatory","reputational","safety","data"]);
export const category=z.enum(["operational","financial","compliance","strategic","reputational","security","safety","epistemic"]);
export type Dimensions=Partial<Record<z.infer<typeof dimensions>,Band>>;
export const order:Record<Level,number>={low:0,medium:1,high:2,critical:3};
export const highest=(values:Band[]):Band=>values.reduce((current,item)=>order[item]>order[current] ? item : current,"low");
export const riskLevel=(likelihood:Band,severity:Band,epistemic:boolean):Level=>{
  const cell=scoring.riskLevelByLikelihoodAndSeverity[likelihood][severity];
  return epistemic && severity==="high" && order[cell]<order.high ? "high" : cell;
};
const scoring = JSON.parse(readFileSync(new URL(
  "../../../../../skills/work-research/risk-assessment/references/risk-scoring.json", import.meta.url,
), "utf8")) as {
  financialImpactAsShareOfMateriality: { lowBelow: number; highAbove: number };
  likelihoodByS171Certainty: Record<"insufficient" | "very-low" | "low" | "moderate" | "high", Band>;
  minimumIndependentSourcesForHighLikelihood: number;
  epistemicS171Certainties: string[];
  riskLevelByLikelihoodAndSeverity: Record<Band, Record<Band, Level>>;
};

export function s171EvidenceBand(certainty: keyof typeof scoring.likelihoodByS171Certainty, independentSources: number) {
  const band = scoring.likelihoodByS171Certainty[certainty];
  const likelihood: Band = band === "high" && independentSources < scoring.minimumIndependentSourcesForHighLikelihood ? "medium" : band;
  return { likelihood, epistemic: scoring.epistemicS171Certainties.includes(certainty) };
}

const platform={
  ...scoring.financialImpactAsShareOfMateriality,
  authority:{low:"项目负责人",medium:"部门负责人",high:"组织管理层",critical:"组织风险委员会"},
};
const policySchema=z.object({
  lowBelow:z.number().finite().min(0).max(1),highAbove:z.number().finite().min(0).max(1),
  authority:z.object({low:z.string().min(1),medium:z.string().min(1),high:z.string().min(1),critical:z.string().min(1)}).strict(),
}).strict().refine(policy=>policy.lowBelow<policy.highAbove);
export function resolvePolicy(candidate:unknown,tighten:boolean) {
  const parsed=policySchema.safeParse(candidate);
  const policy=parsed.success ? parsed.data : platform;
  const factor=tighten ? .75 : 1;
  return {lowBelow:policy.lowBelow*factor,highAbove:policy.highAbove*factor,authority:policy.authority,
    source:parsed.success ? "org-policy" : "platform-default"};
}
export const assessLoss=(ratio:number,policy:ReturnType<typeof resolvePolicy>):Band=>
  ratio<policy.lowBelow ? "low" : ratio>policy.highAbove ? "high" : "medium";

const likelihoodBasis=z.object({kind:z.enum(["evidence","base-rate","judgment"]),
  claimIds:z.array(z.string()),baseRate:z.string().max(200).optional()}).strict();
export const entrySchema=z.object({
  riskId:z.string().min(1),commonCauseClusterId:z.string().min(1),cause:z.string().min(1).max(200),
  event:z.string().min(1).max(200),consequence:z.string().min(1).max(200),category,
  appliesToOptionIds:z.array(z.string()).optional(),likelihood:band,likelihoodBasis,epistemic:z.boolean(),severity:band,
  severityByDimension:z.record(dimensions,band).refine(value=>Object.keys(value).length>0),severityAnchoring:z.enum(["materiality-basis","qualitative"]),level,
  treatment:z.enum(["avoid","reduce","transfer","accept-proposed"]),treatmentDetail:z.string().min(1).max(300),
  targetLikelihood:band.optional(),targetSeverity:band.optional(),
  triggers:z.array(z.object({indicator:z.string().min(1),threshold:z.string().min(1),cadence:z.enum(["daily","weekly","monthly","milestone"])}).strict()),
  owner:z.string().nullable(),ownerNeeded:z.boolean(),acceptanceAuthority:z.string(),status:z.literal("proposed"),
  whatWouldChangeIt:z.string().max(200),derivedFromSourceIds:z.array(z.string()),
  jurisdictionNotes:z.array(z.object({jurisdiction:z.enum(["CN","US"]),note:z.string().max(240)}).strict()).optional(),
  reassessment:z.enum(["new","unchanged","raised","lowered","retired-proposed","materialized"]).optional(),
  reassessmentReason:z.string().max(200).optional(),
}).strict().superRefine((risk,context)=>{
  const valid=risk.severity===highest(Object.values(risk.severityByDimension)) &&
    risk.level===riskLevel(risk.likelihood,risk.severity,risk.epistemic) &&
    (risk.likelihoodBasis.kind!=="judgment" || risk.likelihood!=="high") &&
    (risk.likelihoodBasis.kind!=="evidence" || risk.likelihoodBasis.claimIds.length>0) &&
    (risk.level==="low" || risk.triggers.length>0) &&
    risk.ownerNeeded===(risk.owner===null);
  if (!valid) context.addIssue({code:z.ZodIssueCode.custom,message:"Risk entry violates severity, provenance, trigger or ownership invariants."});
});
export type Risk=z.infer<typeof entrySchema>;
