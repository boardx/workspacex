import { comparableWindow, elapsedDays, historicalValues, movementAgainstBand, periodCount, segmentDecomposition, shiftPeriod, summarize, validDate } from "./s072-compute";
import { reference } from "./s072-sources";
import type { Check, Explanation, Input, Params, Point, Qualified, Range, S072Reason, Verdict, VerdictKind, S072Window } from "./s072-types";

const changedWithin = (at: string, range: Range) => range.start <= at && at < range.end;
const isChange = (movement: Verdict["movement"]) => movement === "up" || movement === "down";
const sign = (a: number | null, b: number | null) => a === null || b === null ? 0 : Math.abs(a - b) < 1e-12 ? 0 : Math.sign(a - b);
const maxConfidence = (high: boolean): Verdict["confidence"] => high ? "high" : "low";
const safeSegment = (dimensions: string[]) => dimensions.some(dimension => /年龄|性别|种族|民族|未成年|age|gender|race|ethnicity|minor/iu.test(dimension));
export const sampleFloor = (qualified: Qualified, params: Params) => qualified.kpi?.thresholds?.minSampleSize ?? params.minDenominator;
export const comparableQuality = (qualified: Qualified, range: Range) =>
  qualified.data?.qualityIssues?.filter(row => changedWithin(row.periodStart, range)) ?? [];

function matchesEventScope(scope: Record<string, string> | undefined, metricId: string, points: Point[], driver?: { dimension: string; key: string }) {
  if (!scope) return !driver;
  if (scope.metricId !== undefined && scope.metricId !== metricId) return false;
  const keys = Object.keys(scope).filter(key => key !== "metricId");
  if (driver && (scope[driver.dimension] === undefined || scope[driver.dimension] !== driver.key)) return false;
  return !keys.length || points.some(row => keys.every(key => row.segment?.[key] === scope[key]));
}
function explain(input: Input, window: S072Window, value: Verdict, params: Params, points: Point[]) {
  if (!isChange(value.movement)) return { explanation: { kind: "not-needed" } as Explanation, unsourced: false };
  const zh = input.locale === "zh-CN";
  const segments = value.decomposition?.segments;
  const strongest = segments?.slice().sort((a, b) => Math.abs(b.rateContribution + b.mixContribution) - Math.abs(a.rateContribution + a.mixContribution))[0];
  const driver = strongest && value.decomposition ? { dimension: value.decomposition.dimension, key: strongest.key } : undefined;
  const eligible = (input.eventLog ?? []).filter(event => reference(event.eventId) && Number.isFinite(Date.parse(event.at))
    && Math.abs(elapsedDays(window.current.start, event.at)) <= params.eventWindowDays
    && matchesEventScope(event.scope, value.metricId, points, driver));
  if (!eligible.length) return { explanation: { kind: "unexplained" } as Explanation, unsourced: false };
  const unsourced = eligible.some(event => !event.sourceRef || !reference(event.sourceRef));
  const sources = eligible.map(({ eventId, sourceRef }) => ({ eventId, sourceRef: sourceRef && reference(sourceRef) ? sourceRef : "unsourced" }));
  const explanation: Explanation = { kind: "temporally-associated", eventIds: [...new Set(eligible.map(event => event.eventId))], sources,
    text: zh ? "登记事件与变化窗口及相关分群重合。" : "Logged events overlap the change window and the relevant cohort." };
  return { explanation, unsourced };
}

export function evaluateMetric(qualified: Qualified, input: Input, window: S072Window, params: Params, specialized: boolean) {
  const { metric, definition, kpi, points, dataSource, accessError } = qualified;
  const zh = input.locale === "zh-CN";
  const trust: Verdict = { metricId: metric.metricId, ...(kpi ? { level: kpi.level } : {}),
    definition: definition ? { ref: definition.definitionId, version: definition.version, source: definition.skill }
      : { ref: null, version: null, source: dataSource === "caller-declared" ? "caller-declared" : "none" },
    verdict: "untrusted", reasons: [], current: null, comparisonWoW: null, comparisonYoY: null, target: kpi?.target?.value ?? null,
    movement: "not-evaluated", explanation: { kind: "not-needed" }, confidence: "low", dataSource };
  const checks: Check[] = [];
  const recommend = (action: Check["action"], detail: string) => checks.push({ metricId: metric.metricId, action, detail });
  if (!definition) {
    trust.reasons.push("no-definition");
    if (accessError) trust.notes = [accessError];
    recommend("request-definition-fix", zh ? "核对授权指标口径版本或数据引用。" : "Verify the authorized metric definition and data source.");
    return { value: trust, checks, historic: [] };
  }
  const changes = (definition.definitionChanges ?? []).filter(at => validDate(at.slice(0, 10)));
  const breaks = changes.filter(at => changedWithin(at.slice(0, 10), window.current) || changedWithin(at.slice(0, 10), window.comparison));
  if (specialized && (breaks.length || definition.taxBasis && definition.precedingTaxBasis && definition.taxBasis !== definition.precedingTaxBasis)) {
    trust.verdict = "incomparable";
    trust.reasons.push("definition-changed");
    trust.definitionChangedAt = breaks;
    recommend("request-definition-fix", zh ? "核对口径版本并申请同口径回算。" : "Check definition versions and request a consistent recalculation.");
    return { value: trust, checks, historic: [] };
  }
  const minimum = sampleFloor(qualified, params);
  const old = summarize(points, window.comparison, window.grain, metric.aggregation);
  const now = summarize(points, window.current, window.grain, metric.aggregation);
  const flags = comparableQuality(qualified, window.current);
  const latestBoundary = now.newest ? shiftPeriod(now.newest, window.grain, 1) : window.current.start;
  const stale = !now.newest || elapsedDays(latestBoundary, window.current.end) * 24 > params.freshnessSlaHours || flags.some(row => row.kind === "stale");
  const incomplete = !now.expected || now.missing.length / Math.max(1, now.expected) > params.maxMissingRatio
    || flags.some(row => row.kind === "incomplete") || now.value === null;
  const excludedHistory = new Set(qualified.data?.qualityIssues?.map(row => row.periodStart));
  const historical = historicalValues(points.filter(row => !excludedHistory.has(row.periodStart)),
    window.current, window.grain, metric.aggregation, params, minimum, changes);
  if (specialized && (stale || incomplete)) {
    if (stale) trust.reasons.push("stale");
    if (incomplete) trust.reasons.push("incomplete");
    trust.missingDates = [...new Set([...now.missing, ...flags.filter(row => row.kind === "incomplete").map(row => row.periodStart)])].sort();
    recommend("verify-instrumentation", zh ? "核对数据更新时间和缺失日期。" : "Verify data freshness and missing periods.");
    return { value: trust, checks, historic: historical };
  }
  const flaggedHoliday = (input.eventLog ?? []).some(row => row.kind === "holiday" && changedWithin(row.at.slice(0, 10), window.current));
  const explicitCalendars = qualified.data?.comparisonCalendars?.filter(row => row.currentStart === window.current.start
    && validDate(row.range.start) && validDate(row.range.end) && row.range.end <= window.current.start
    && periodCount(row.range, window.grain) === periodCount(window.current, window.grain)) ?? [];
  const lunar = explicitCalendars.find(row => row.alignment === "lunar");
  const calendar = explicitCalendars.find(row => row.alignment === "calendar");
  const cn = input.market === "CN" || input.market === "global";
  const chosen = specialized && cn ? lunar ?? calendar : calendar;
  const comparable = chosen?.range ?? comparableWindow(window.current, window.grain);
  const calendarMissing = specialized && cn && flaggedHoliday && !lunar;
  const year = summarize(points, comparable, window.grain, metric.aggregation);
  const yearOutdated = changes.some(at => changedWithin(at.slice(0, 10), { start: comparable.start, end: window.current.end }));
  const yearValue = calendarMissing || year.missing.length || yearOutdated || comparableQuality(qualified, comparable).length ? null : year.value;
  const oldValue = old.missing.length || comparableQuality(qualified, window.comparison).length ? null : old.value;
  const sampleOK = metric.aggregation !== "ratio" || now.denominator !== undefined && now.denominator >= minimum;
  const movement = movementAgainstBand(now.value, historical.map(row => row.value), params.k, sampleOK);
  const dimensions = input.segmentDimensions ?? [];
  const sensitive = safeSegment(dimensions);
  const groupMinimum = minimum * (sensitive ? 5 : 1);
  const decomposition = metric.aggregation === "ratio" && isChange(movement.movement) && now.value !== null && oldValue !== null
    ? dimensions.flatMap(dimension => segmentDecomposition(points, dimension, window, groupMinimum, now.value!, oldValue!) ?? []) : [];
  const notes: string[] = [];
  const reasons: S072Reason[] = [];
  let verdict: VerdictKind = movement.movement === "flat" ? "healthy" : "watch";
  const value = now.value;
  const { target, thresholds, direction } = kpi ?? {};
  const signed = movement.movement === "up" ? 1 : movement.movement === "down" ? -1 : 0;
  if (signed && direction && direction !== "band") {
    const favorable = (direction === "up" ? 1 : -1) === signed;
    verdict = favorable ? "healthy" : "concern";
    reasons.push(favorable ? "out-of-band-good" : "out-of-band-bad");
  }
  if (sampleOK && value !== null && direction && (direction === "up" && thresholds?.warning !== undefined && value < thresholds.warning
    || direction === "down" && thresholds?.warning !== undefined && value > thresholds.warning
    || direction === "band" && (thresholds?.lower !== undefined && value < thresholds.lower || thresholds?.upper !== undefined && value > thresholds.upper))) {
    verdict = "concern";
    reasons.push("below-threshold");
  }
  const wow = sign(value, oldValue);
  const yoy = sign(value, yearValue);
  if (calendarMissing || wow && yoy && wow !== yoy) {
    reasons.push("wow-yoy-conflict");
    if (verdict === "healthy") verdict = "watch";
    notes.push(calendarMissing ? zh ? "节假日相邻窗口缺少授权农历同比期。" : "An authorized lunar-aligned comparable period is missing."
      : zh ? "环比与可比期的方向相反。" : "The prior and comparable periods show opposing directions.");
  }
  if (decomposition.some(row => row.simpsonFlag)) {
    reasons.push("simpson");
    verdict = "watch";
    recommend("investigate-segment", zh ? "总量与主要分群方向相反，按各分群结果核对。" : "Review cohorts separately; their direction opposes the aggregate.");
  }
  if (["app-open", "page-view", "login", "mini-program-open"].includes(definition.action ?? "")) reasons.push("vanity-risk");
  if (sensitive) notes.push(zh ? "涉及细分属性，分群样本门槛已提高，需核对数据最小必要范围。" : "A higher cohort sample threshold applies; review whether the requested segmentation is necessary.");
  if (dimensions.length && metric.aggregation === "ratio" && isChange(movement.movement) && !decomposition.length) {
    recommend("investigate-segment", zh ? "补齐小样本或分群与总量的核对。" : "Check sparse cohorts and reconcile segment totals before attribution.");
  }
  const high = dataSource === "server-data" && sampleOK && historical.length >= 6 && oldValue !== null;
  const row: Verdict = { ...trust, verdict, reasons, current: value, comparisonWoW: oldValue, comparisonYoY: yearValue, target: target?.value ?? null,
    confidence: maxConfidence(high), ...movement,
    ...(decomposition[0] ? { decomposition: decomposition[0] } : {}),
    ...(decomposition.length > 1 ? { additionalDecompositions: decomposition.slice(1) } : {}),
    ...(notes.length ? { notes } : {}),
    ...(now.missing.length ? { missingDates: now.missing } : {}),
    comparisonAlignment: calendarMissing || yearValue === null ? "not-available" : chosen?.alignment ?? "calendar",
  };
  const explanation = explain(input, window, row, params, points);
  row.explanation = explanation.explanation;
  if (explanation.unsourced && row.confidence === "high") row.confidence = "medium";
  return { value: row, checks, historic: historical };
}
