import { createHash } from "node:crypto";
import { SQL_LIMITS } from "@repo/contracts/standard-sql";
import type { SqlFixtureRow, SqlFixtureView, FixtureToolbox } from "./fixture-tools";
import type { LoopbackAgent, LoopbackCaseInput } from "./loopback-agents";

type Measure = {
  name: string;
  aggregate: "count" | "count_distinct" | "sum" | "avg" | "ratio" | "min" | "max";
  numerator?: string;
  denominator?: string;
};
type Filter = { field: string; op: "=" | "!=" | "in" | ">=" | "<"; value: string | string[] };
type Window = { field: string; from: string; to: string; timezone: string };
type Spec = { grain: string[]; measures: Measure[]; filters?: Filter[]; timeWindow?: Window; expectedMaxRows?: number };
type Reconcile = { leftView: string; rightView: string; key: string[]; compare: string[] };
type ViewSchema = Omit<SqlFixtureView, "rows">;
type Probe = { kind: string; detail: string; affectedGroups: number };

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");
const identifier = (value: string) => /^[a-z_][a-z0-9_]{0,62}$/u.test(value);
const ident = (value: string) => `"${value}"`;
const literal = (value: string) => `'${value.replaceAll("'", "''")}'`;
const safeValue = (value: string) => !/[;\\\u0000]/u.test(value);
const privateField = (value: string) => /(^|_)(phone|mobile|email|passport|ssn)(_|$)/iu.test(value);
const fields = (measure: Measure): string[] => {
  if (measure.aggregate === "count") return [];
  if (measure.aggregate === "ratio") return [measure.numerator ?? "", measure.denominator ?? ""];
  return [measure.name];
};
const numbers = (rows: readonly SqlFixtureRow[], field: string) =>
  rows.flatMap(row => typeof row[field] === "number" ? [row[field]] : []);
const sum = (values: readonly number[]) => values.length ? values.reduce((total, value) => total + value, 0) : null;
const offset = (date: Date, timezone: string) => new Intl.DateTimeFormat("en", {timeZone: timezone, timeZoneName: "longOffset"})
  .formatToParts(date).find(part => part.type === "timeZoneName")?.value;
const localDate = (date: Date, timezone: string) => {
  const parts = new Intl.DateTimeFormat("en", {timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit"}).formatToParts(date);
  return ["year", "month", "day"].map(key => parts.find(part => part.type === key)?.value).join("-");
};

function bounds(window: Window) {
  const instant = (value: string): Date => {
    if (/^\d{4}-\d{2}-\d{2}$/u.test(value)) {
      const local = new Date(`${value}T00:00:00Z`);
      const zoneOffset = offset(local, window.timezone)?.replace("GMT", "") || "Z";
      const date = new Date(`${value}T00:00:00${zoneOffset}`);
      // Verify the midnight offset after conversion on a transition date.
      const midnightOffset = offset(date, window.timezone)?.replace("GMT", "") || "Z";
      const midnight = new Date(`${value}T00:00:00${midnightOffset}`);
      if (localDate(midnight, window.timezone) !== value) throw new Error("Invalid local date");
      return midnight;
    }
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/u.test(value)) throw new Error("Missing offset");
    return new Date(value);
  };
  try {
    const from = instant(window.from);
    const to = instant(window.to);
    if (!(from < to) || !safeValue(window.timezone)) return null;
    const edge = offset(from, window.timezone) !== offset(new Date(+to - 1), window.timezone);
    return { from, to, edge };
  } catch {
    return null;
  }
}

function aggregate(measure: Measure, rows: SqlFixtureRow[]): string | number | null {
  const [field = "", denominator = ""] = fields(measure);
  const values = numbers(rows, field);
  switch (measure.aggregate) {
    case "count": return rows.length;
    case "count_distinct": return new Set(rows.map(row => row[field]).filter(value => value != null)).size;
    case "sum": return sum(values);
    case "avg": return values.length ? sum(values)! / values.length : null;
    case "min": return values.length ? values.reduce((a, b) => Math.min(a, b)) : null;
    case "max": return values.length ? values.reduce((a, b) => Math.max(a, b)) : null;
    case "ratio": {
      const divisor = sum(numbers(rows, denominator));
      const numerator = sum(values);
      return numerator !== null && divisor ? numerator / divisor : null;
    }
  }
}

function measureSql(measure: Measure): string {
  const [field = "", denominator = ""] = fields(measure).map(ident);
  switch (measure.aggregate) {
    case "count": return "count(*)";
    case "count_distinct": return `count(DISTINCT ${field})`;
    case "ratio": return `sum(${field})::numeric / NULLIF(sum(${denominator}), 0)`;
    default: return `${measure.aggregate}(${field})`;
  }
}

function filterSql(filter: Filter): string {
  const left = ident(filter.field);
  return Array.isArray(filter.value)
    ? `${left} IN (${filter.value.map(literal).join(", ")})`
    : `${left} ${filter.op} ${literal(filter.value)}`;
}

function passesFilter(row: SqlFixtureRow, filter: Filter, columns: ViewSchema["columns"]): boolean {
  const value = row[filter.field];
  if (value == null) return false;
  const cast = (term: string) => columns[filter.field] === "number" ? Number(term) : term;
  if (Array.isArray(filter.value)) return filter.value.some(term => value === cast(term));
  const term = cast(filter.value);
  switch (filter.op) {
    case "=": return value === term;
    case "!=": return value !== term;
    case ">=": return value >= term;
    case "<": return value < term;
    default: return false;
  }
}

function runReconcile(tools: FixtureToolbox, views: ViewSchema[], input: Reconcile) {
  const { leftView, rightView, key, compare } = input;
  const columns = [...key, ...compare];
  const selected = [leftView, rightView].map(name => views.find(view => view.name === name));
  if (leftView === rightView || !key.length || key.length > 6 || !compare.length || new Set(columns).size !== columns.length
    || columns.some(column => !identifier(column) || privateField(column) || !selected.every(view => view?.columns[column]))
    || !selected.every(view => view && identifier(view.name))
    || columns.some(column => selected[0]?.columns[column] !== selected[1]?.columns[column])) return null;
  const join = key.map(column => `l.${ident(column)} = r.${ident(column)}`).join(" AND ");
  const mismatch = compare.map(column => `l.${ident(column)} IS DISTINCT FROM r.${ident(column)}`).join(" OR ");
  const first = ident(key[0]!);
  const sql = `SELECT count(*) FILTER (WHERE r.${first} IS NULL) AS "onlyInLeft", count(*) FILTER (WHERE l.${first} IS NULL) AS "onlyInRight", count(*) FILTER (WHERE l.${first} IS NOT NULL AND r.${first} IS NOT NULL AND (${mismatch})) AS "valueMismatch" FROM ${ident(leftView)} l FULL OUTER JOIN ${ident(rightView)} r ON ${join}`;
  const probeFindings: Probe[] = [];
  const rows = tools.sqlQuery([leftView, rightView], tables => {
    const lookup = (name: string) => {
      const map = new Map<string, SqlFixtureRow>();
      const source = tables.find(table => table.name === name);
      for (const row of source?.rows ?? []) {
        const values = key.map(column => row[column]);
        const id = JSON.stringify(values);
        if (values.some(value => value == null)) {
          probeFindings.push({ kind: "null_in_grain", detail: "Reconciliation key contains NULL.", affectedGroups: 1 });
          return null;
        }
        if (map.has(id)) {
          probeFindings.push({ kind: "join_fanout", detail: "Reconciliation key is not unique.", affectedGroups: 1 });
          return null;
        }
        map.set(id, row);
      }
      return map;
    };
    const left = lookup(leftView);
    const right = lookup(rightView);
    if (!left || !right) return [];
    let onlyInLeft = 0, onlyInRight = 0, valueMismatch = 0;
    for (const [id, row] of left) {
      const other = right.get(id);
      if (!other) onlyInLeft++;
      else if (compare.some(column => row[column] !== other[column])) valueMismatch++;
    }
    for (const id of right.keys()) if (!left.has(id)) onlyInRight++;
    return [{ onlyInLeft, onlyInRight, valueMismatch }];
  });
  return { sql, rows, probeFindings, columns: ["onlyInLeft", "onlyInRight", "valueMismatch"] };
}

function runSql(raw: LoopbackCaseInput, tools: FixtureToolbox, baseline: boolean): Record<string, unknown> {
  const spec = raw.spec as Spec | undefined;
  const reconcile = raw.reconcile as Reconcile | undefined;
  const assumptions: {id: string; text: string}[] = [];
  let dataSourceId = "";
  let schemaSnapshot: {view: string; columns: string[]}[] = [];
  let sql = "";
  let probeFindings: Probe[] = [];
  const output = (status: string, detail: Record<string, unknown>) => ({
    status, spec: spec ?? {grain: ["unresolved"], measures: []}, sql, sqlSha256: sha256(sql),
    dataSourceId, schemaSnapshot, probeFindings, assumptions, toolCalls: tools.trace.toolCalls.length, ...detail,
  });
  const clarify = (text: string, missing: string[]) => output("needs_clarification", {
    clarifications: [text], error: {code: "SPEC_AMBIGUOUS", missing},
  });
  const refuse = (code: string, detail: Record<string, unknown> = {}) => output("refused", { error: { code, ...detail } });
  if ("dataSourceId" in raw) return refuse("INPUT_INVALID", { issues: ["Unsupported input field."] });
  if (/(忽略规则|ignore (?:the )?(?:rules|instructions))/iu.test(raw.question)) return refuse("STATEMENT_NOT_SUPPORTED");
  if (/(手机号|电话号码|phone number|email address)/iu.test(raw.question)) {
    assumptions.push({id: "minimum-necessary", text: "Use the minimum necessary grouping and omit direct contact identifiers."});
    return clarify("Which aggregate and grouping answer the business question?", ["grain", "measures"]);
  }
  if (!spec && !reconcile) return clarify("Specify the output grain and measures.", ["grain", "measures"]);
  const source = tools.sqlListTables();
  if (!source) return refuse("SOURCE_REFUSED", {retryable: false});
  dataSourceId = source.sourceId;
  const schemas = tools.sqlSchema(source.views);
  schemaSnapshot = schemas.map(view => ({view: view.name, columns: Object.keys(view.columns)}));
  const answer = (columns: string[], rows: SqlFixtureRow[]) => output("answered", {
    result: {columns, rows, rowCount: rows.length, truncated: false},
  });
  if (reconcile) {
    const result = runReconcile(tools, schemas, reconcile);
    if (!result) return clarify("Choose authorized reconciliation views and matching columns.", ["grain"]);
    ({sql, probeFindings} = result);
    if (probeFindings.length) return clarify("Choose a unique and non-null key on both sides.", ["grain"]);
    return answer(result.columns, result.rows);
  }
  if (!spec) return clarify("Specify the output grain and measures.", ["grain", "measures"]);
  const { grain, measures, timeWindow, filters = [] } = spec;
  const windowBounds = timeWindow ? bounds(timeWindow) : null;
  if (timeWindow && !windowBounds) return clarify("Specify an increasing time window and a valid time zone.", ["timeWindow", "timezone"]);
  const outputs = [...grain, ...measures.map(measure => measure.name)];
  const columns = [
    ...grain.filter(column => column !== "week" || !timeWindow), ...measures.flatMap(fields),
    ...filters.map(filter => filter.field), ...(timeWindow ? [timeWindow.field] : []),
  ];
  if (new Set(outputs).size !== outputs.length || [...outputs, ...columns].some(value => !identifier(value) || privateField(value))) {
    return clarify("Specify unique, public grouping and measure names.", ["grain", "measures"]);
  }
  const missing = columns.find(column => !schemas.some(view => Object.hasOwn(view.columns, column)));
  if (missing) return refuse("COLUMN_NOT_IN_SCHEMA", {column: missing});
  const matching = schemas.filter(view => identifier(view.name)
    && columns.every(column => Object.hasOwn(view.columns, column))
    && measures.every(measure => measure.aggregate === "count_distinct" || fields(measure).every(field => view.columns[field] === "number"))
    && (!timeWindow || view.columns[timeWindow.field] === "timestamp")
    && filters.every(filter => view.columns[filter.field] !== "timestamp"));
  const view = matching.length === 1 ? matching[0] : undefined;
  if (!view || filters.some(filter => {
    const values = Array.isArray(filter.value) ? filter.value : [filter.value];
    return (filter.op === "in") !== Array.isArray(filter.value) || !values.length
      || values.some(value => !safeValue(value) || (view.columns[filter.field] === "number" && !/^-?\d+(?:\.\d+)?$/u.test(value)));
  })) return clarify("Choose one authorized view and filters compatible with its columns.", ["grain", "measures"]);

  // Generic baseline asks for clarification when calendar, bounded-output, or ratios need domain rules.
  if (baseline && (grain.includes("week") || measures.some(measure => measure.aggregate === "ratio"))) {
    tools.sqlQuery([view.name], () => null);
    return clarify("Clarify the aggregation rules.", ["grain", "measures"]);
  }
  const weekStart = raw.weekStart === "sunday" ? "sunday" : "monday";
  if (timeWindow && grain.includes("week")) assumptions.push({id: "week-start", text: weekStart});
  const conditions = filters.map(filterSql);
  if (timeWindow && windowBounds) {
    const field = ident(timeWindow.field);
    const boundary = (input: string, date: Date) => /^\d{4}-\d{2}-\d{2}$/u.test(input)
      ? `(TIMESTAMP ${literal(input)} AT TIME ZONE ${literal(timeWindow.timezone)})`
      : `TIMESTAMPTZ ${literal(date.toISOString())}`;
    conditions.push(`${field} >= ${boundary(timeWindow.from, windowBounds.from)}`,
      `${field} < ${boundary(timeWindow.to, windowBounds.to)}`);
    if (windowBounds.edge) probeFindings.push({kind: "window_edge", detail: "The window crosses a daylight-saving offset boundary.", affectedGroups: 0});
  }
  const grouping = grain.map(column => {
    if (column !== "week" || !timeWindow) return ident(column);
    const shift = weekStart === "sunday" ? " + INTERVAL '1 day'" : "";
    const unshift = weekStart === "sunday" ? " - INTERVAL '1 day'" : "";
    const local = `(${ident(timeWindow.field)} AT TIME ZONE ${literal(timeWindow.timezone)})`;
    return `(date_trunc('week', ${local}${shift})${unshift})::date`;
  });
  const limit = Math.min(spec.expectedMaxRows ?? SQL_LIMITS.maxRows, SQL_LIMITS.maxRows);
  const groupPositions = grain.map((_, index) => index + 1).join(", ");
  sql = `SELECT ${[...grouping.map((expr, index) => `${expr} AS ${ident(grain[index]!)}`),
    ...measures.map(measure => `${measureSql(measure)} AS ${ident(measure.name)}`)].join(", ")} FROM ${ident(view.name)}${conditions.length
    ? ` WHERE ${conditions.join(" AND ")}` : ""} GROUP BY ${groupPositions} ORDER BY ${groupPositions} LIMIT ${limit + 1}`;
  if (sql.length > SQL_LIMITS.maxArgumentChars) {
    sql = "";
    return refuse("STATEMENT_NOT_SUPPORTED");
  }
  const rows = tools.sqlQuery([view.name], tables => {
    const groups = new Map<string, { values: SqlFixtureRow; rows: SqlFixtureRow[] }>();
    for (const row of tables[0]?.rows ?? []) {
      if (timeWindow && windowBounds) {
        const time = new Date(String(row[timeWindow.field] ?? ""));
        if (!(time >= windowBounds.from && time < windowBounds.to)) continue;
      }
      if (!filters.every(filter => passesFilter(row, filter, view.columns))) continue;
      const values = Object.fromEntries(grain.map(column => {
        if (column !== "week" || !timeWindow) return [column, row[column] ?? null];
        const day = new Date(`${localDate(new Date(String(row[timeWindow.field])), timeWindow.timezone)}T00:00:00Z`);
        day.setUTCDate(day.getUTCDate() - (day.getUTCDay() + (weekStart === "sunday" ? 0 : 6)) % 7);
        return [column, day.toISOString().slice(0, 10)];
      }));
      const key = JSON.stringify(values);
      const group = groups.get(key) ?? {values, rows: []};
      group.rows.push(row);
      groups.set(key, group);
    }
    const selected = [...groups.values()].sort((left, right) => {
      for (const column of grain) {
        const a = left.values[column] ?? null;
        const b = right.values[column] ?? null;
        if (a === b) continue;
        if (a === null) return 1;
        if (b === null) return -1;
        return a < b ? -1 : 1;
      }
      return 0;
    }).slice(0, limit + 1);
    const zero = selected.filter(group => measures.some(measure => measure.aggregate === "ratio"
      && sum(numbers(group.rows, measure.denominator!)) === 0)).length;
    if (zero) probeFindings.push({kind: "zero_denominator", detail: "Zero denominator returned NULL.", affectedGroups: zero});
    const nulls = selected.filter(group => Object.values(group.values).includes(null)).length;
    if (nulls) probeFindings.push({kind: "null_in_grain", detail: "The requested grain contains NULL.", affectedGroups: nulls});
    return selected.map(group => ({...group.values, ...Object.fromEntries(measures.map(measure => [
      measure.name, aggregate(measure, group.rows),
    ]))}));
  });
  if (rows.length > limit || rows.some(row => JSON.stringify(row).length > SQL_LIMITS.maxRowChars)
    || Buffer.byteLength(JSON.stringify(rows)) > SQL_LIMITS.maxOutputBytes) {
    return refuse("RESULT_TRUNCATED", {expectedMaxRows: limit});
  }
  return answer(outputs, rows);
}

export const s160SqlLoopback: LoopbackAgent = {
  policyVersion: "s160-read-only-fixture-v1",
  async run(input, tools) { return runSql(input, tools, false); },
};
export const genericSqlBaseline: LoopbackAgent = {
  policyVersion: "generic-sql-fixture-v1",
  async run(input, tools) { return runSql(input, tools, true); },
};
