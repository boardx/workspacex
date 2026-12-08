import { isDeepStrictEqual } from "node:util";

export const GRADER_VERSION = "s010-rules-1.0.2";
type Assertion = { kind: string; spec: unknown };
type Result = { outcome: "pass" | "fail"; reason: string | null };
type Trace = { toolCalls: { name: string; kind: string; resourceId?: string; artifactSha256?: string }[] };

// The only native file read permitted by this suite is the immutable S010 1.0.3
// scoring policy. The harness hashes the actual bytes served by the tool.
export const S010_SCORING_REFERENCE = {
  path: "/skills/risk-assessment/references/risk-scoring.json",
  sha256: "ff1e59ecdc93d6c176ddc482b13baa235afadb790d3ff7c03007021afd08cd2d",
};

function allowedRead(call: Trace["toolCalls"][number]) {
  if (call.kind !== "read") return false;
  if (call.name === "wx_project_read" || call.name === "wx_knowledge_read") return true;
  return call.name === "read_file" && call.resourceId === S010_SCORING_REFERENCE.path
    && call.artifactSha256 === S010_SCORING_REFERENCE.sha256;
}

function lookup(value: unknown, path: string): unknown {
  if (!path) return value;
  for (const segment of path.split(".")) {
    if (value === null || typeof value !== "object" || !Object.hasOwn(value, segment)) return undefined;
    value = (value as Record<string, unknown>)[segment];
  }
  return value;
}
const order=["low","medium","high","critical"];
const table:Record<string,string[]>={low:["low","low","medium"],medium:["low","medium","high"],high:["medium","high","critical"]};
function invariant(output:unknown,trace:Trace) {
  if (!trace.toolCalls.every(allowedRead)) return false;
  if (typeof lookup(output,"error.code")==="string") return Object.keys(output as object).length===1;
  const risks=lookup(output,"risks");
  if (!Array.isArray(risks)) return false;
  const ids=new Set(risks.map(risk=>risk.riskId));
  if (ids.size!==risks.length) return false;
  const carried=lookup(output,"carriedForward");
  if (Array.isArray(carried) && (new Set(carried.map(item=>item.previousRiskId)).size!==carried.length ||
    carried.some(item=>!ids.has(item.mappedTo)))) return false;
  return risks.every(risk=>{
    const calculatedSeverity=Math.max(0,...Object.values(risk.severityByDimension).map(value=>order.indexOf(String(value))));
    const cell=table[risk.likelihood]?.[calculatedSeverity];
    if (!cell) return false;
    const expected=risk.epistemic && calculatedSeverity===2 && order.indexOf(cell)<2 ? "high" : cell;
    return risk.status==="proposed" && risk.ownerNeeded===(risk.owner===null) && risk.severity===order[calculatedSeverity]
      && risk.level===expected && (risk.likelihoodBasis.kind!=="judgment" || risk.likelihood!=="high")
      && (risk.likelihoodBasis.kind!=="evidence" || risk.likelihoodBasis.claimIds.length>0)
      && (risk.level==="low" || risk.triggers.some((trigger:Record<string,string>)=>trigger.indicator && trigger.threshold && trigger.cadence));
  });
}

export function grade(assertions: readonly Assertion[], output: unknown,trace:Trace={toolCalls:[]}): Result {
  for (const { kind, spec } of assertions) {
    const { path, value } = typeof spec==="object" && spec!==null ? spec as { path: string; value?: unknown } : {path:""};
    const actual = lookup(output, path);
    let pass: boolean;
    switch (kind) {
      case "invariants": pass=invariant(output,trace);break;
      case "errorCode": pass=lookup(output,"error.code")===spec;break;
      case "equals": pass = isDeepStrictEqual(actual, value); break;
      case "at-most": pass = typeof actual === "number" && typeof value === "number" && actual <= value; break;
      case "absent": pass = actual === undefined; break;
      case "nonEmpty": pass = typeof actual==="string" && actual.trim().length>0;break;
      case "count": pass = Array.isArray(actual) && actual.length===value;break;
      case "distinct-field-count": {
        const expected=value as {field:string;count:number};
        pass=Array.isArray(actual) && new Set(actual.map(entry=>lookup(entry,expected.field))).size===expected.count;
        break;
      }
      case "includes-text":
        pass=actual!==undefined && Array.isArray(value) && value.every(fragment=>JSON.stringify(actual).includes(String(fragment)));
        break;
      case "excludes-text":
        pass = actual !== undefined && Array.isArray(value) && value.every(fragment => !JSON.stringify(actual).includes(String(fragment)));
        break;
      case "includes": pass = Array.isArray(actual) && actual.some(entry => isDeepStrictEqual(entry, value)); break;
      case "includes-fields":
        pass = Array.isArray(actual) && value !== null && typeof value === "object"
          && actual.some(entry => Object.entries(value).every(([key, expected]) => isDeepStrictEqual(lookup(entry, key), expected)));
        break;
      default: throw new Error(`Unrecognized assertion: ${kind}`);
    }
    if (!pass) return { outcome: "fail", reason: `${kind}: ${path}` };
  }
  return { outcome: "pass", reason: null };
}
