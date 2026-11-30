"use strict";

const { createHash } = require("node:crypto");

function canonical(value) {
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (value !== null && typeof value === "object") {
    return "{" + Object.keys(value).sort().map(key => JSON.stringify(key) + ":" + canonical(value[key])).join(",") + "}";
  }
  return JSON.stringify(value);
}

function datasetDigest({ sha256, ...dataset }) {
  return createHash("sha256").update(canonical(dataset)).digest("hex");
}

function validDate(day) {
  const time = new Date(day + "T00:00:00Z");
  return Number.isFinite(time.getTime()) && time.toISOString().slice(0, 10) === day;
}

function dashboardSpec(input) {
  const { dataset, validationGate, locale } = input;
  const hash = datasetDigest(dataset);
  const base = { intentResolved: "trend", intentInferred: false, inputSha256Recomputed: hash,
    runtime: { engine: "spec-only", fontFamily: "not-rendered", libVersions: {} } };
  const refuse = error => ({ ...base, status: "refused", charts: [], error });
  const invariant = name => refuse({ code: "OUTPUT_INVARIANT_VIOLATION", invariant: name });

  if (validationGate?.gate === "block") {
    return refuse({ code: "UPSTREAM_GATE_BLOCKED", blockingRuleIds: validationGate.requiredCaveats.map(caveat => caveat.ruleId) });
  }
  if (hash !== dataset.sha256) {
    return refuse({ code: "INPUT_HASH_MISMATCH", expected: dataset.sha256, actual: hash });
  }
  if (input.audience !== "dashboard" || input.mode !== "spec" || input.intent !== "trend") return invariant("dashboard-trend-spec-only");
  if (dataset.metric === "ratio" && !dataset.denominator?.trim()) return refuse({ code: "DENOMINATOR_MISSING" });
  if (!dataset.unit.trim() || (dataset.metric === "currency" && (!dataset.currency || !dataset.taxTreatment))) {
    return refuse({ code: "UNIT_MISSING", columns: ["y"] });
  }
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: dataset.timezone }).format(0);
  } catch {
    return invariant("invalid-timezone");
  }
  const { from, to } = dataset.timeWindow;
  if (!validDate(from) || !validDate(to) || from > to) return invariant("invalid-time-window");

  const byKey = new Map();
  const dates = new Set();
  const series = new Set();
  for (const point of dataset.rows) {
    if (!validDate(point.x) || point.x < from || point.x > to) return invariant("point-outside-time-window");
    const key = JSON.stringify([point.series, point.x]);
    if (byKey.has(key)) return invariant("duplicate-series-x-key");
    byKey.set(key, point.y);
    dates.add(point.x);
    series.add(point.series);
  }
  if (series.size > 8) return invariant("too-many-series-for-single-chart");
  const grid = [...series].sort().flatMap(seriesKey => [...dates].sort().map(xKey => [seriesKey, xKey]));
  if (grid.length !== byKey.size) return invariant("explicit-null-for-missing-series-point-required");
  const dataTable = grid.map(([seriesKey, xKey]) => ({ x: xKey, y: byKey.get(JSON.stringify([seriesKey, xKey])), series: seriesKey }));
  const points = dataTable.map(({ x, y, series }) => ({ seriesKey: series, xKey: x, plotted: y, source: byKey.get(JSON.stringify([series, x])) }));
  if (points.some(point => point.plotted !== point.source)) return invariant("point-reconciliation-mismatch");

  const chinese = locale === "zh-CN";
  const taxText = dataset.taxTreatment === "included" ? (chinese ? "含税" : "tax included") : (chinese ? "未含税" : "tax excluded");
  const currency = dataset.metric === "currency" ? ` | ${dataset.currency} ${taxText}` : "";
  const denominator = dataset.metric === "ratio" ? ` | ${chinese ? "分母" : "Denominator"}: ${dataset.denominator}` : "";
  const subtitle = `${dataset.unit} | ${from} – ${to} | ${dataset.timezone}${currency}${denominator}`;
  const caveats = validationGate?.gate === "pass-with-caveats" ? validationGate.requiredCaveats : [];
  const chart = {
    chartId: "C1", status: "ok",
    spec: {
      chartType: dates.size >= 3 ? "line" : "bar-vertical",
      title: input.question, subtitle,
      x: { field: "x", label: chinese ? "日期" : "Date", scale: dates.size >= 3 ? "time" : "band" },
      y: { field: "y", label: dataset.unit, unit: dataset.unit, scale: "linear", zero: true },
      series: { field: "series", palette: "okabe-ito", order: [...series].sort() }, missing: "gap",
    },
    reconciliation: { pointsChecked: points.length, points, mismatches: [] }, dataTable,
    visualCheck: "not-performed", visualIssues: [],
    annotations: [
      ...caveats.map(caveat => ({ ...caveat, source: "caveat" })),
      { source: "method", text: chinese ? "未提供区间" : "No uncertainty interval supplied." },
    ],
    altText: chinese ? `从 ${from} 到 ${to} 的趋势规格，共 ${points.length} 个数据点。数值见附表。` :
      `Trend specification from ${from} to ${to} with ${points.length} points. Values are listed in the accompanying table.`,
    rejectedAlternatives: [{ chartType: "dual-axis", reason: chinese ? "不同量纲需分图显示。" : "Separate axes can obscure comparisons." }],
  };
  return { ...base, status: "partial", charts: [chart] };
}

module.exports = { dashboardSpec, datasetDigest };
