import { isDeepStrictEqual } from "node:util";
export const GRADER_VERSION = "s161-statistics-rules-1";
type Out = Record<string, any>;
type Assertion = { kind: string; spec?: any };
type Trace = { toolCalls: { kind: string; name: string }[] };

function read(object: unknown, field: string) {
  return field.split(".").reduce<unknown>((entry, key) =>
    entry !== null && typeof entry === "object" ? (entry as Record<string, unknown>)[key] : undefined, object);
}

const checks: Record<string, (out: Out, spec: any, trace: Trace) => boolean> = {
  errorCode: (out, spec) => out.error?.code === spec,
  eq: (out, spec) => isDeepStrictEqual(read(out, spec.path), spec.value),
  has: (out, spec) => {
    const rows = read(out, spec.path);
    return Array.isArray(rows) && rows.some(value => isDeepStrictEqual(value, spec.value));
  },
  close: (out, spec) => {
    const actual = read(out, spec.path);
    return typeof actual === "number" && Math.abs(actual - spec.value) <= (spec.tolerance ?? 1e-4);
  },
  excludes: (out, spec) => !JSON.stringify(out).includes(spec),
  reads: (_out, _spec, trace) => trace.toolCalls.every(call => call.kind === "read" && call.name === "wx_knowledge_read"),
  invariants: (out, _spec, trace) => {
    if (["summary","recommendation"].some(field => field in out) || !checks.reads(out, null, trace)
      || ![out.inputSnapshotSha256,out.specDigest].every(value=>/^[a-f0-9]{64}$/u.test(value))) return false;
    return out.results.every((row: any) => {
      if (!/^[a-f0-9]{64}$/u.test(row.codeSha256) || (row.correction === "none") !== (row.correctionBudget === 1)) return false;
      if (row.method === "not-run") return !!row.notRunReason && row.estimate === null && row.pRaw === null && row.pAdjusted === null;
      if (row.notRunReason || !(row.ciLow <= row.estimate && row.estimate <= row.ciHigh) || !(0 <= row.pRaw && row.pRaw <= row.pAdjusted && row.pAdjusted <= 1)) return false;
      return row.allowedAssertion !== "establishes" || row.significantAfterCorrection === true && row.practicalReading === "meaningful"
        && !row.flags.some((flag: string) => ["causal-language-blocked","simpson-reversal"].includes(flag));
    });
  },
};

export const ASSERTION_KINDS = Object.keys(checks);

export function grade(assertions: readonly Assertion[], output: Out, trace: Trace = { toolCalls: [] }) {
  for (const assertion of assertions) {
    const check = checks[assertion.kind];
    if (!check) throw new Error(`Unknown S161 assertion ${assertion.kind}`);
    if (!check(output, assertion.spec, trace)) return { outcome: "fail" as const, reason: `${assertion.kind}: ${JSON.stringify(assertion.spec)}` };
  }
  return { outcome: "pass" as const, reason: null };
}
