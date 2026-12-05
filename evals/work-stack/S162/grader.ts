import { isDeepStrictEqual } from "node:util";

export const GRADER_VERSION = "s162-kpi-tree-rules-2";
type Output = Record<string,any>;
type Trace = {toolCalls:{name:string;kind:string}[]};
type Assertion = {kind:string;spec:any};

function read(value:unknown,path:string):unknown {
  return path.split(".").reduce<unknown>((item,key)=>item!==null && typeof item==="object"
    ? (item as Record<string,unknown>)[key] : undefined,value);
}
const checks:Record<string,(out:Output,spec:any,trace:Trace)=>boolean>={
  eq:(out,spec)=>isDeepStrictEqual(read(out,spec.path),spec.value),
  has:(out,spec)=>{
    const rows=read(out,spec.path);
    return Array.isArray(rows) && rows.some(row => Object.entries(spec.where).every(([key, value]) => {
      const actual = read(row, key);
      if (key === "reasons" && Array.isArray(actual) && Array.isArray(value)) {
        return isDeepStrictEqual([...actual].sort(), [...value].sort());
      }
      return isDeepStrictEqual(actual, value);
    }));
  },
  size:(out,spec)=>{const rows=read(out,spec.path);return Array.isArray(rows)&&rows.length===spec.value;},
  maxSize:(out,spec)=>{const rows=read(out,spec.path);return Array.isArray(rows)&&rows.length<=spec.value;},
  distinct:(out,spec)=>{
    const [key,field]=String(spec).split(".");
    return !!key && !!field && Array.isArray(out[key]) && new Set(out[key].map((entry:Output)=>entry[field])).size===out[key].length;
  },
  nonempty:(out,spec)=>typeof read(out,spec)==="string" && String(read(out,spec)).trim().length>0,
  missing:(out,spec)=>read(out,spec)===undefined,
  excludes:(out,spec)=>!JSON.stringify(out).includes(spec),
  errorCode:(out,spec)=>Object.keys(out).length===1 && out.error?.code===spec,
  toolCount:(_out,spec,trace)=>trace.toolCalls.length===spec,
  unknownTargets:out=>out.nodes?.every((node:Output)=>node.role==="guardrail" && node.target===null ||
    node.target?.basis==="unknown" && node.target.value===null),
  invariants:(out,_spec,trace)=>{
    if (trace.toolCalls.some(call=>call.kind!=="read" || call.name!=="wx_knowledge_read")) return false;
    if (out.error) return Object.keys(out).length===1;
    if (!Array.isArray(out.nodes) || !Array.isArray(out.edges)) return false;
    const roots=out.nodes.filter((node:Output)=>node.level==="L0");
    if (roots.length!==1 || roots[0].role!=="target") return false;
    const ids=new Map<string,Output>(out.nodes.map((node:Output)=>[node.kpiId,node]));
    if (ids.size!==out.nodes.length) return false;
    for (const node of ids.values()) {
      if (node.owner!==null && !node.controllableBy.includes(node.owner)) return false;
      const inbound=out.edges.filter((edge:Output)=>edge.child===node.kpiId);
      const outgoing=out.edges.filter((edge:Output)=>edge.parent===node.kpiId);
      if (outgoing.length>5 || inbound.length>1 || (inbound.length===0 && node.level!=="L0" && node.role!=="guardrail")) return false;
      if (inbound.some((edge:Output)=>!ids.has(edge.parent) || Number(ids.get(edge.parent)!.level[1])+1!==Number(node.level[1]))) return false;
      const guards=node.guardedBy ?? [];
      if (guards.some((id:string)=>ids.get(id)?.role!=="guardrail")) return false;
      if (node.target && node.target.value!==null && (!node.target.sourceRef ||
        (["target","input"].includes(node.role) && !guards.length))) return false;
      if (node.target?.basis==="unknown" && !out.measurementPlan.some((entry:Output)=>entry.kpiId===node.kpiId && entry.action==="establish-baseline")) return false;
      if ((node.definitionRef ? 1 : 0)+out.definitionRequests.filter((entry:Output)=>entry.kpiId===node.kpiId).length!==1) return false;
      const arithmetic=outgoing.filter((edge:Output)=>edge.relation!=="driver");
      const check=out.decompositionChecks.filter((entry:Output)=>entry.parent===node.kpiId);
      if (check.length!==(arithmetic.length ? 1 : 0)) return false;
      if (check.length && (arithmetic.some((edge:Output)=>edge.relation!==check[0].relation) ||
        !isDeepStrictEqual(check[0].children,arithmetic.map((edge:Output)=>edge.child)))) return false;
    }
    return out.edges.every((edge:Output)=>ids.has(edge.parent)&&ids.has(edge.child)
      && (edge.relation!=="driver" || (typeof edge.hypothesis==="string" && edge.hypothesis.trim().length>0)));
  },
};

export const ASSERTION_KINDS=Object.keys(checks);
export function grade(assertions:readonly Assertion[],out:Output,trace:Trace={toolCalls:[]}) {
  for (const assertion of assertions) {
    const check=checks[assertion.kind];
    if (!check) throw new Error(`Unknown S162 assertion: ${assertion.kind}`);
    if (!check(out,assertion.spec,trace)) return {outcome:"fail" as const,reason:`${assertion.kind}: ${JSON.stringify(assertion.spec)}`};
  }
  return {outcome:"pass" as const,reason:null};
}
