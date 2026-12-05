import { isDeepStrictEqual } from "node:util";

export const GRADER_VERSION="s167-market-calculator-rules-1";
type Output=Record<string,any>;
type Assertion={kind:string;spec:any};
type Trace={toolCalls:{name:string;kind:string}[]};
function read(value:unknown,path:string):unknown {
  return path.split(".").reduce<unknown>((part,key)=>part!==null && typeof part==="object" && Object.hasOwn(part,key)
    ? (part as Record<string,unknown>)[key] : undefined,value);
}
const checks:Record<string,(out:Output,spec:any,trace:Trace)=>boolean>={
  eq:(out,spec)=>isDeepStrictEqual(read(out,spec.path),spec.value),
  has:(out,spec)=>{
    const rows=read(out,spec.path);
    return Array.isArray(rows) && rows.some(row=>Object.entries(spec.value).every(([key,value])=>isDeepStrictEqual(read(row,key),value)));
  },
  near:(out,spec)=>{const value=read(out,spec.path);return typeof value==="number" && Math.abs(value-spec.value)<=spec.tolerance;},
  len:(out,spec)=>{const rows=read(out,spec.path);return Array.isArray(rows) && rows.length===spec.value;},
  minLen:(out,spec)=>{const rows=read(out,spec.path);return Array.isArray(rows) && rows.length>=spec.value;},
  missing:(out,spec)=>read(out,spec)===undefined,
  includesText:(out,spec)=>JSON.stringify(out).includes(spec),
  excludes:(out,spec)=>!JSON.stringify(out).includes(spec),
  hash:(out,spec)=>typeof read(out,spec)==="string" && /^[0-9a-f]{64}$/u.test(String(read(out,spec))),
  errorCode:(out,spec)=>out.error?.code===spec && Object.keys(out).length===1,
  invariants:(out,_spec,trace)=>{
    if (trace.toolCalls.some(call=>call.kind!=="read" || !["wx_knowledge_read","sandbox.inspect"].includes(call.name))) return false;
    if (out.error) return Object.keys(out).length===1;
    if (/"(?:recommendation|investmentView)"\s*:/u.test(JSON.stringify(out))) return false;
    if (out.verdict==="not-computable") return out.scenarios?.length===0 && !out.tamBottomUp && !out.tamTopDown;
    if (!out.scenarios?.length) return false;
    if ((out.reconciliation.status==="single-method" || out.reconciliation.status==="unreconciled") && out.verdict==="decision-grade") return false;
    if (out.reconciliation.status==="unreconciled" && !out.reconciliation.scopeDifferences.length) return false;
    return out.scenarios.every((row:Output)=>{
      const selected=row.tamBasis==="top-down" ? out.tamTopDown?.value : row.tamBasis==="bottom-up" ? out.tamBottomUp?.value :
        Math.min(out.tamTopDown?.value ?? Infinity,out.tamBottomUp?.value ?? Infinity);
      return Number.isFinite(selected) && row.som>=0 && row.som<=row.sam && row.sam<=selected && row.notARevenueForecast===true
        && Number.isInteger(row.horizonYears) && row.horizonYears>=1;
    });
  },
};
export const ASSERTION_KINDS=Object.keys(checks);
export function grade(assertions:readonly Assertion[],output:Output,trace:Trace={toolCalls:[]}) {
  for (const assertion of assertions) {
    const check=checks[assertion.kind];
    if (!check) throw new Error(`Unknown S167 assertion: ${assertion.kind}`);
    if (!check(output,assertion.spec,trace)) return {outcome:"fail" as const,reason:`${assertion.kind}: ${JSON.stringify(assertion.spec)}`};
  }
  return {outcome:"pass" as const,reason:null};
}
