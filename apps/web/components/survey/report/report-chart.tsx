"use client";

import { useEffect, useRef } from "react";
import { useI18n } from "@/lib/i18n/provider";
import type { Locale } from "@/lib/i18n/locale";
import { translate } from "@/lib/i18n/messages";
import * as echarts from "echarts/core";
import { BarChart, LineChart, RadarChart } from "echarts/charts";
import { GridComponent, LegendComponent, TooltipComponent, AriaComponent } from "echarts/components";
import { SVGRenderer } from "echarts/renderers";
import { reportNumber, REPORT_COLORS, SURVEY_CHART_DEFAULT_SERIES } from "./report-format";
import type { survey } from "@repo/contracts";

echarts.use([BarChart, LineChart, RadarChart, GridComponent, LegendComponent, TooltipComponent, AriaComponent, SVGRenderer]);

const wrap = (text: string) => text.match(/.{1,16}/gu)?.join("\n") ?? text;
export function reportChartLabels(block: survey.CompiledSurveyBlock) {
  const singleQuestion = new Set(block.rows.map(row => row.label)).size === 1;
  const prefix = block.rows[0]?.label.split(" · ").slice(0, -1).join(" · ");
  const sharedPrefix = prefix && block.rows.every(row => row.label.startsWith(`${prefix} · `));
  return block.rows.map(row => {
    if (singleQuestion && row.group) return row.group;
    const label = sharedPrefix && ["distribution", "percentage"].includes(block.statistic) ? row.label.slice(prefix.length + 3) : row.label;
    return [label, row.group].filter(Boolean).join(" · ");
  });
}
const legendFormatter = (block: survey.CompiledSurveyBlock, locale: Locale) => (name: string) =>
  name === SURVEY_CHART_DEFAULT_SERIES && !block.rows.some(row => row.group === SURVEY_CHART_DEFAULT_SERIES)
    ? translate(locale, "survey.results.chartData") : name;
export function reportChartOptions(block: survey.CompiledSurveyBlock, locale: Locale = "zh-CN"): echarts.EChartsCoreOption {
  const labels = reportChartLabels(block);
  const formatValue = (value: number) => `${reportNumber(value, locale)}${block.statistic === "percentage" ? "%" : ""}`;
  const base = {
    animation: false,
    color: REPORT_COLORS,
    textStyle: { fontFamily: "sans-serif", fontSize: 12 },
    aria: { enabled: true },
    tooltip: { trigger: "item", renderMode: "richText", valueFormatter: (value: unknown) => typeof value === "number" ? formatValue(value) : Array.isArray(value) ? value.map(item => typeof item === "number" ? formatValue(item) : "—").join(locale === "en" ? ", " : "、") : "—" },
  };
  if (block.type === "bar") return {
    ...base,
    grid: { left: 12, right: 55, top: 12, bottom: 24, containLabel: true },
    xAxis: { type: "value", minInterval: ["distribution", "count"].includes(block.statistic) ? 1 : undefined, splitLine: { lineStyle: { color: "#e8eeec" } } },
    yAxis: { type: "category", inverse: true, data: labels, axisTick: { show: false }, axisLine: { show: false }, axisLabel: { formatter: wrap, color: "currentColor", lineHeight: 18 } },
    series: [{ type: "bar", colorBy: ["distribution", "percentage"].includes(block.statistic) ? "data" : "series", data: block.rows.map(row => row.value), barMaxWidth: 22, itemStyle: { borderRadius: 3 }, label: { show: true, position: "right", formatter: (params: { value: unknown }) => typeof params.value === "number" ? formatValue(params.value) : "" } }],
  };
  const categories = [...new Set(block.rows.map(row => row.label))];
  const groups = [...new Set(block.rows.map(row => row.group ?? SURVEY_CHART_DEFAULT_SERIES))];
  const series = groups.map(name => ({ name, values: categories.map(label => block.rows.find(row => row.label === label && (row.group ?? SURVEY_CHART_DEFAULT_SERIES) === name)?.value ?? null) }));
  if (block.type === "radar") return {
    ...base,
    legend: { bottom: 0, type: "scroll", ...(locale === "en" ? { formatter: legendFormatter(block, locale) } : {}) },
    radar: { radius: "58%", indicator: categories.map(name => ({ name: wrap(name), min: Math.min(0, ...block.rows.map(row => row.value)), max: Math.max(1, ...block.rows.map(row => row.value)) })), axisName: { color: "currentColor" } },
    series: [{ type: "radar", data: series.map(item => ({ name: item.name, value: item.values })), areaStyle: { opacity: 0.08 } }],
  };
  return {
    ...base,
    legend: { bottom: 0, type: "scroll", ...(locale === "en" ? { formatter: legendFormatter(block, locale) } : {}) },
    grid: { left: 15, right: 30, top: 20, bottom: 65, containLabel: true },
    xAxis: { type: "category", data: categories, axisLabel: { formatter: wrap } },
    yAxis: { type: "value" },
    series: series.map(item => ({ name: item.name, type: "line", data: item.values, connectNulls: false, symbolSize: 7 })),
  };
}
export const reportChartHeight = (block: survey.CompiledSurveyBlock) => block.type === "bar"
  ? Math.max(180, reportChartLabels(block).reduce((height, label) => height + Math.max(44, wrap(label).split("\n").length * 18 + 12), 50)) : 400;

/** The same options power browser interaction and static export. */
export function reportChartSvg(block: survey.CompiledSurveyBlock) {
  const chart = echarts.init(null, undefined, { renderer: "svg", ssr: true, width: 760, height: reportChartHeight(block) });
  try { chart.setOption(reportChartOptions(block)); return chart.renderToSVGString(); }
  finally { chart.dispose(); }
}

export function SurveyReportChart({ block }: { block: survey.CompiledSurveyBlock }) {
  const { locale } = useI18n();
  const ref = useRef<HTMLDivElement>(null);
  const chartRef = useRef<ReturnType<typeof echarts.init> | null>(null);
  useEffect(() => {
    if (!ref.current || !block.rows.length) return;
    const chart = echarts.init(ref.current, undefined, { renderer: "svg" });
    chartRef.current = chart;
    const observer = new ResizeObserver(() => chart.resize());
    observer.observe(ref.current);
    return () => { observer.disconnect(); chart.dispose(); if (chartRef.current === chart) chartRef.current = null; };
  }, [block]);
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const options = reportChartOptions(block, locale);
    const legend = options.legend as Record<string, unknown> | undefined;
    // Stable canonical series names retain legend selection; explicitly replace
    // the display formatter when returning from English to Chinese.
    chart.setOption(legend ? { ...options, legend: { ...legend, formatter: legendFormatter(block, locale) } } : options);
  }, [block, locale]);
  if (!block.rows.length) return null;
  return <div ref={ref} data-chart={block.type} role="img" aria-label={block.title} style={{ width: "100%", height: reportChartHeight(block) }} />;
}
