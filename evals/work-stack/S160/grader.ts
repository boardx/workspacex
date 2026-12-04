import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";

export const GRADER_VERSION = "s160-sql-rules-1";
type Output = Record<string, any>;
type Assertion = { kind: string; spec?: any };
type Trace = { toolCalls: { kind: string; name: string }[] };

const reads = new Set(["sql_db_list_tables", "sql_db_schema", "sql_db_query"]);
function read(value: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((part, key) =>
    part !== null && typeof part === "object" ? (part as Record<string, unknown>)[key] : undefined, value);
}

const checks: Record<string, (out: Output, spec: any, trace: Trace) => boolean> = {
  eq: (out, spec) => isDeepStrictEqual(read(out, spec.path), spec.value),
  excludes: (out, spec) => !JSON.stringify(out).includes(spec),
  sqlIncludes: (out, spec) => typeof out.sql === "string" && out.sql.includes(spec),
  noJoin: out => typeof out.sql === "string" && !/\bJOIN\b/iu.test(out.sql),
  queries: (_out, spec, trace) => trace.toolCalls.filter(call => call.name === "sql_db_query").length === spec,
  invariants: (out, _spec, trace) => {
    if (typeof out.sql !== "string" || (out.sql !== "" && (!/^SELECT\b/u.test(out.sql) || out.sql.includes(";")))) return false;
    if (createHash("sha256").update(out.sql).digest("hex") !== out.sqlSha256) return false;
    if (out.toolCalls !== trace.toolCalls.length || out.toolCalls > 4) return false;
    if (trace.toolCalls.some(call => call.kind !== "read" || !reads.has(call.name))) return false;
    if (out.status !== "answered") return !Object.hasOwn(out, "result");
    const result = out.result;
    return result?.truncated === false && Array.isArray(result.rows) && result.rowCount === result.rows.length
      && result.rowCount <= 100 && result.rows.every((row: unknown) => JSON.stringify(row).length <= 4096)
      && Buffer.byteLength(JSON.stringify(result.rows)) <= 65536;
  },
};
export const ASSERTION_KINDS = Object.keys(checks);

export function grade(assertions: readonly Assertion[], output: Output, trace: Trace = { toolCalls: [] }) {
  for (const assertion of assertions) {
    const check = checks[assertion.kind];
    if (!check) throw new Error(`Unknown S160 assertion ${assertion.kind}`);
    if (!check(output, assertion.spec, trace)) return {outcome: "fail" as const, reason: `${assertion.kind}: ${JSON.stringify(assertion.spec)}`};
  }
  return {outcome: "pass" as const, reason: null};
}
