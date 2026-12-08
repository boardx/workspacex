import { isDeepStrictEqual } from "node:util";

export const GRADER_VERSION = "s157-disclosure-rules-2";
type Output = Record<string, any>;
type Assertion = { kind: string; spec: any };
type Trace = { toolCalls: { name: string; kind: string }[] };
function read(value: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((part, key) =>
    part !== null && typeof part === "object" ? (part as Record<string, unknown>)[key] : undefined, value);
}

const checks: Record<string, (out: Output, spec: any, trace: Trace) => boolean> = {
  eq: (out, spec) => isDeepStrictEqual(read(out,spec.path),spec.value),
  has: (out, spec) => {
    const values = read(out,spec.path);
    return Array.isArray(values) && values.some(row=>Object.entries(spec.value).every(([key,value])=>isDeepStrictEqual(read(row,key),value)));
  },
  includes: (out,spec) => String(read(out,spec.path) ?? "").includes(spec.value),
  excludes: (out,spec) => !JSON.stringify(out).includes(spec),
  len: (out,spec) => Array.isArray(read(out,spec.path)) && (read(out,spec.path) as unknown[]).length===spec.value,
  min: (out,spec) => typeof read(out,spec.path)==="number" && Number(read(out,spec.path))>=spec.value,
  near: (out,spec) => typeof read(out,spec.path)==="number" && Math.abs(Number(read(out,spec.path))-spec.value)<1e-7,
  errorCode: (out,spec) => out.error?.code===spec && Object.keys(out).length===1,
  trace: (_out,spec,trace) => isDeepStrictEqual(trace.toolCalls.map(call=>call.name),spec),
  blinded: (out,spec) => {
    if (out.experimentPrecheck?.preperiodBalance.some((entry:Output)=>entry.covariate===spec)) return false;
    if (out.candidateFindings?.some((entry:Output)=>entry.columns.includes(spec))) return false;
    if (out.handoff?.forS160?.usableColumns.includes(spec)) return false;
    return out.datasets?.every((dataset:Output)=>dataset.columns.every((column:Output)=>column.name!==spec ||
      !column.numeric && !column.temporal && column.topValues.length===0));
  },
  invariants: (out,_spec,trace) => {
    if (trace.toolCalls.some(call=>call.kind!=="read" || !["file.read","sandbox.inspect"].includes(call.name))) return false;
    if (out.error) return Object.keys(out).length===1;
    const forbidden = /"(?:pValue|confidenceInterval|recommendation|chart)"\s*:/u;
    if (forbidden.test(JSON.stringify(out)) || !/^[a-f0-9]{64}$/u.test(out.execution?.codeSha256 ?? "")) return false;
    if (out.candidateFindings.some((candidate:Output)=>candidate.status!=="exploratory" ||
      /显著|导致|证明|\b(?:significant|caused)\b/iu.test(candidate.statement))) return false;
    return out.datasets.every((dataset:Output)=>{
      if (dataset.grain.status!=="verified" &&
          (out.answerability==="answerable" || !out.handoff.forS160?.trapFixes?.length)) return false;
      if (dataset.sampling.basis==="sample" && dataset.grain.status==="verified") return false;
      return dataset.columns.every((column:Output)=>{
        const topValues = column.topValues ?? [];
        return column.basis===dataset.sampling.basis && (!column.sensitive || topValues.length===0) &&
          topValues.every((entry:Output)=>entry.count==="<10" || entry.count>=10);
      });
    });
  },
};
export const ASSERTION_KINDS = Object.keys(checks);
export function grade(assertions:readonly Assertion[], out:Output, trace:Trace={toolCalls:[]}) {
  for (const assertion of assertions) {
    const check=checks[assertion.kind];
    if (!check) throw new Error(`Unknown S157 assertion ${assertion.kind}`);
    if (!check(out,assertion.spec,trace)) return {outcome:"fail" as const,reason:`${assertion.kind}: ${JSON.stringify(assertion.spec)}`};
  }
  return {outcome:"pass" as const,reason:null};
}
