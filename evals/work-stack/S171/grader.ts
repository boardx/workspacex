import { isDeepStrictEqual } from "node:util";

export const GRADER_VERSION = "s171-evidence-rules-1";
type Assertion = { kind: string; spec?: any };
type Trace = { toolCalls: { name: string; kind: string }[] };
type Out = Record<string, any>;

function path(object: unknown, property: string) {
  return property.split(".").reduce<unknown>((node, key) => node !== null && typeof node === "object"
    ? (node as Record<string, unknown>)[key] : undefined, object);
}
const rank = ["insufficient", "very-low", "low", "moderate", "high"];

const checks: Record<string, (out: Out, spec: any, trace: Trace) => boolean> = {
  equals: (out, spec) => isDeepStrictEqual(path(out, spec.path), spec.value),
  includes: (out, spec) => {
    const items = path(out, spec.path);
    return Array.isArray(items) && items.some(item => isDeepStrictEqual(item, spec.value));
  },
  matches: (out, spec) => {
    const items = path(out, spec.path);
    return Array.isArray(items) && items.some(item => Object.entries(spec.where).every(([key, value]) => isDeepStrictEqual(path(item, key), value)));
  },
  atMost: (out, spec) => {
    const found = rank.indexOf(path(out, spec.path) as string);
    return found >= 0 && found <= rank.indexOf(spec.value);
  },
  textAbsent: (out, spec) => !JSON.stringify(out).includes(spec),
  textPresent: (out, spec) => JSON.stringify(out).includes(spec),
  sameCluster: (out, spec) => {
    const links = out.claims.flatMap((claim: any) => claim.links);
    const ids = spec.map((id: string) => links.find((link: any) => link.evidenceId === id)?.independenceClusterId);
    return !!ids[0] && ids.every((id: string) => id === ids[0]);
  },
  invariants: (out, spec, trace) => {
    if (!Array.isArray(out.claims) || !Array.isArray(out.conflicts) || !Array.isArray(out.coverage)
      || ["summary", "recommendation", "nextActions"].some(key => key in out)
      || trace.toolCalls.some(call => call.kind !== "read" || call.name !== "wx_knowledge_read")) return false;
    if (out.verdict === "ready-with-caveats" && !out.requiredCaveats.length) return false;
    const ids = new Set(out.claims.map((claim: any) => claim.claimId));
    for (const claim of out.claims) {
      const support = new Set(claim.links.filter((link: any) => link.relation === "supports").map((link: any) => link.independenceClusterId));
      if (claim.independentSupportCount !== support.size || !claim.links.every((link: any) =>
        (link.relation !== "partial" || link.partialSupportedVersion?.trim())
        && link.quote === spec.quotes[link.evidenceId])) return false;
    }
    return out.conflicts.every((conflict: any) => conflict.claimIds.length >= 2 && conflict.claimIds.every((id: string) => ids.has(id))
      && ["retain_uncertainty", "prefer_source"].includes(conflict.resolutionAction) && conflict.resolution);
  },
};

export const ASSERTION_KINDS = Object.keys(checks);

export function grade(assertions: readonly Assertion[], output: Out, trace: Trace = { toolCalls: [] }) {
  for (const assertion of assertions) {
    const check = checks[assertion.kind];
    if (!check) throw new Error(`Unknown S171 assertion ${assertion.kind}`);
    if (!check(output, assertion.spec, trace)) return { outcome: "fail" as const, reason: `${assertion.kind}: ${JSON.stringify(assertion.spec)}` };
  }
  return { outcome: "pass" as const, reason: null };
}
