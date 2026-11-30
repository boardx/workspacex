import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { expect, it } from "vitest";
import { SqlQueryPlanCandidateInput, SqlQueryPlanCandidateOutput } from "../src/sql-query-plan-candidate";

const require = createRequire(import.meta.url);
const script = "../../../skills/work-sql-query-plan-candidate/sql-query/scripts/plan.cjs";
const { planQuery } = require(script) as { planQuery: (input: unknown) => unknown };
const fixtureView = {
  name: "fixture_visits", snapshotSha256: "4".repeat(64),
  columns: [
    { name: "channel", kind: "group-label" }, { name: "observed_at", kind: "timestamp-with-zone" },
    { name: "eligible", kind: "numeric-measure" }, { name: "selected", kind: "numeric-measure" },
    { name: "private_id", kind: "restricted" },
  ],
};
const timeWindow = { field: "observed_at", from: "2026-09-01T00:00:00.000Z", to: "2026-10-01T00:00:00.000Z", timezone: "UTC" };
const spec = {
  grain: ["channel"], measure: { kind: "ratio", numerator: "selected", denominator: "eligible" },
  filters: [{ field: "channel", equals: "Retail's online group" }], timeWindow, expectedMaxRows: 50,
};
const fixture = { syntheticOnly: true, question: "Share of eligible visits that made a selection by channel", fixtureView, spec };
const run = (changes = {}) => SqlQueryPlanCandidateOutput.parse(planQuery(SqlQueryPlanCandidateInput.parse({ ...fixture, ...changes })));

it("packs the exact tested implementation", () => {
  const pack = JSON.parse(readFileSync(new URL("../../../skills/starter-packs/work-sql-query-plan/0.1.0.json", import.meta.url), "utf8"));
  const method = pack.skills[0].files.find(({ path }: { path: string }) => path === "scripts/plan.cjs");
  expect(pack.skills[0].semanticVersion).toBe("1.0.1");
  expect(Buffer.from(method.contentBase64, "base64")).toEqual(readFileSync(require.resolve(script)));
});

it("prepares a bounded, parameterized half-open ratio with a separate zero-denominator column", () => {
  const output = run();
  expect(output.status).toBe("prepared-not-executed");
  if (output.status !== "prepared-not-executed") throw new Error("Expected a prepared template");
  expect(output.sql).toBe([
    'SELECT "v"."channel", SUM("v"."selected")::numeric / NULLIF(SUM("v"."eligible")::numeric, 0) AS "measure_value", SUM("v"."eligible") = 0 AS "zero_denominator"',
    'FROM "fixture_visits" AS "v"',
    'WHERE "v"."observed_at" >= $1::timestamptz AND "v"."observed_at" < $2::timestamptz AND "v"."channel" = $3',
    'GROUP BY "v"."channel"', 'ORDER BY "v"."channel"', "LIMIT 101",
  ].join("\n"));
  expect(output.parameters).toEqual([timeWindow.from, timeWindow.to, spec.filters[0]?.equals]);
  expect(output.sqlSha256).toBe(createHash("sha256").update(output.sql).digest("hex"));
  expect(output.schemaSnapshot.usedColumns).toEqual(["channel", "observed_at", "selected", "eligible"]);
  expect(output).toMatchObject({ probeColumns: ["zero_denominator"], resultRowCap: 100, toolCalls: 0, sourceAuthorityVerified: false });
});

it.each([[{ kind: "count" }, "COUNT(*)"], [{ kind: "sum", field: "eligible" }, 'SUM("v"."eligible")']])(
  "prepares a bounded non-ratio aggregate (%j)", (measure, sqlFragment) => {
    const output = run({ spec: { ...spec, measure, filters: [] } });
    if (output.status !== "prepared-not-executed") throw new Error("Expected a prepared template");
    expect(output.sql).toContain(sqlFragment);
    expect(output.parameters).toEqual([timeWindow.from, timeWindow.to]);
    expect(output.probeColumns).toEqual([]);
  },
);

it("requests a coarser grain instead of emitting a query over the expected row budget", () => {
  expect(run({ spec: { ...spec, expectedMaxRows: 101 } })).toEqual({
    status: "needs-clarification", code: "RESULT_ROW_BUDGET_EXCEEDED", proposedAction: "choose-coarser-grain",
    toolCalls: 0, sourceAuthorityVerified: false,
  });
});

it.each([
  [{ spec: { ...spec, grain: ["missing"] } }, "S160_COLUMN_MISSING_OR_INCOMPATIBLE"],
  [{ spec: { ...spec, grain: ["private_id"] } }, "S160_COLUMN_MISSING_OR_INCOMPATIBLE"],
  [{ spec: { ...spec, grain: ["channel", "channel"] } }, "S160_DUPLICATE_GRAIN"],
  [{ spec: { ...spec, grain: ["measure_value"] } }, "S160_RESERVED_OUTPUT_ALIAS"],
  [{ spec: { ...spec, timeWindow: { ...timeWindow, from: timeWindow.to } } }, "S160_INVALID_UTC_WINDOW"],
  [{ fixtureView: { ...fixtureView, columns: [...fixtureView.columns, fixtureView.columns[0]] } }, "S160_DUPLICATE_SCHEMA_COLUMN"],
  [{ spec: { ...spec, measure: { kind: "ratio", numerator: "eligible", denominator: "eligible" } } }, "S160_IDENTICAL_RATIO_FIELDS"],
])("rejects incompatible or ambiguous fixture data (%j)", (changes, code) => {
  expect(() => run(changes)).toThrow(code);
});

it("rejects user SQL, data-source routing, joined views and untrusted identifier syntax", () => {
  for (const changes of [{ sql: "select 1" }, { dataSourceId: "unknown" }, { joinedViews: [] },
    { fixtureView: { ...fixtureView, name: "outside.fixture_visits" } }, { syntheticOnly: false }]) {
    expect(() => run(changes)).toThrow();
  }
});
