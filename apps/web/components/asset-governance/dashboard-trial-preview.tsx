"use client";

import { useEffect, useMemo, useRef } from "react";
import { DashboardVisualizationOutput } from "@repo/contracts/dashboard-visualization-candidate";
import { z } from "zod";
import * as echarts from "echarts/core";
import { BarChart, LineChart } from "echarts/charts";
import { GridComponent, LegendComponent, TooltipComponent } from "echarts/components";
import { SVGRenderer } from "echarts/renderers";

echarts.use([BarChart, LineChart, GridComponent, LegendComponent, TooltipComponent, SVGRenderer]);

const digest = z.string().regex(/^[a-f0-9]{64}$/);
const request = z.object({
  compatibility: z.literal("S164-project-visualization-v1"), versionId: z.string(), sha256: digest,
}).strict();
const result = z.object({
  source: z.object({ artifactId: z.string(), versionId: z.string(), sha256: digest }).strict(),
  draft: DashboardVisualizationOutput,
}).strict();

function readChart(input: string, output: string) {
  try {
    const locator = request.parse(JSON.parse(input));
    const parsed = result.parse(JSON.parse(output));
    if (parsed.source.versionId !== locator.versionId || parsed.source.sha256 !== locator.sha256 ||
        parsed.draft.status !== "partial") return null;
    return parsed.draft.charts[0] ?? null;
  } catch {
    return null;
  }
}

type Chart = NonNullable<ReturnType<typeof readChart>>;
const colors = ["#0072b2", "#e69f00", "#009e73", "#cc79a7", "#d55e00", "#56b4e9", "#6b5900", "#242424"];

function chartOptions(chart: Chart): echarts.EChartsCoreOption | null {
  // Preserve exact decimal text in the table. Avoid plotting values that would lose precision.
  if (chart.dataTable.some(row => row.y !== null &&
      (row.y.replace(/[-.]/g, "").replace(/^0+|0+$/g, "").length > 15 || !Number.isFinite(Number(row.y))))) return null;
  const dates = [...new Set(chart.dataTable.map(row => row.x))].sort();
  const bars = chart.spec.chartType === "bar-vertical";
  const points = new Map(chart.dataTable.map(row => [JSON.stringify([row.series, row.x]), row.y]));
  return {
    animation: false, useUTC: true, color: colors,
    grid: { left: 16, right: 16, top: 45, bottom: 20, containLabel: true },
    legend: { top: 0, type: "scroll" },
    tooltip: { trigger: "axis", renderMode: "richText" },
    xAxis: { name: chart.spec.x.label, type: bars ? "category" : "time", ...(bars ? { data: dates } : {}) },
    yAxis: { name: chart.spec.y.unit, type: "value", scale: false },
    series: chart.spec.series.order.map(name => {
      const values = dates.map(date => {
        const text = points.get(JSON.stringify([name, date]));
        return text == null ? null : Number(text);
      });
      return bars ? { name, type: "bar", data: values } : {
        name, type: "line", connectNulls: false,
        data: dates.map((date, index) => [date + "T00:00:00Z", values[index]]),
      };
    }),
  };
}

export function DashboardTrialPreview({ input, output }: { input: string; output: string }) {
  const chart = useMemo(() => readChart(input, output), [input, output]);
  const options = useMemo(() => chart && chartOptions(chart), [chart]);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ref.current || !options) return;
    let rendered: ReturnType<typeof echarts.init>;
    try {
      rendered = echarts.init(ref.current, undefined, { renderer: "svg" });
      rendered.setOption(options);
    } catch {
      echarts.getInstanceByDom(ref.current)?.dispose();
      return;
    }
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => rendered.resize());
    observer?.observe(ref.current);
    return () => { observer?.disconnect(); rendered.dispose(); };
  }, [options]);

  if (!chart) return null;
  return (
    <figure className="space-y-2 text-11" data-testid="dashboard-trial-preview">
      <figcaption>
        <p className="font-medium">{chart.spec.title}</p>
        <p className="text-muted-foreground">{chart.spec.subtitle}</p>
      </figcaption>
      {options ? <div ref={ref} role="img" aria-label={chart.altText} className="h-60 w-full" /> : null}
      <details>
        <summary className="cursor-pointer">查看图表数据</summary>
        <div className="max-h-52 overflow-auto">
          <table className="w-full text-left">
            <thead><tr><th scope="col">{chart.spec.x.label}</th><th scope="col">序列</th><th scope="col">{chart.spec.y.unit}</th></tr></thead>
            <tbody>{chart.dataTable.map(row => (
              <tr key={JSON.stringify([row.series, row.x])}><td>{row.x}</td><td>{row.series}</td><td>{row.y ?? "缺失"}</td></tr>
            ))}</tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}
