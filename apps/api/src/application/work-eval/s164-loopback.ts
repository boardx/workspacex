import { createHash } from "node:crypto";
import type { LoopbackAgent } from "./loopback-agents";

type Row = Record<string, string | number | null>;
type Dataset = {
  sha256: string;
  columns: { name: string; role: string; kind: string; unit?: string }[];
  rows: Row[];
};
type Gate = { gate: string; requiredCaveats: { ruleId: string; text: string }[] };

/** Read-only coverage of the chart specification path. Native static rendering
 * and inspection run in the real Skill rather than the specification loopback.
 */
export const s164ChartSpecLoopback: LoopbackAgent = {
  policyVersion: "s164-trend-spec-lb-2",
  async run(input, tools) {
    const dataset = input.dataset as Dataset;
    const gate = input.validationGate as Gate | undefined;
    const intent = typeof input.intent === "string" ? input.intent : undefined;
    const inputSha256Recomputed = createHash("sha256").update(JSON.stringify(dataset.rows)).digest("hex");
    const runtime = { engine: "spec-only", fontFamily: "", libVersions: {} };
    const identity = { intentResolved: intent ?? "trend", intentInferred: intent === undefined, inputSha256Recomputed, runtime };
    const refuse = (error: Record<string, unknown>) => ({ ...identity, status: "refused", charts: [], error });
    if (gate?.gate === "block") {
      return refuse({ code: "UPSTREAM_GATE_BLOCKED", blockingRuleIds: gate.requiredCaveats.map(c => c.ruleId) });
    }
    if (inputSha256Recomputed !== dataset.sha256) {
      return refuse({ code: "INPUT_HASH_MISMATCH", expected: dataset.sha256, actual: inputSha256Recomputed });
    }
    if (input.mode !== "spec") {
      const sandbox = tools.chartRuntime();
      if (!sandbox?.permitted) return refuse({ code: "RENDER_RUNTIME_UNAVAILABLE", retryable: true });
      if (input.locale === "zh-CN" && !sandbox.fontFamilies.includes("AnalysisSans")) return refuse({ code: "FONT_UNAVAILABLE" });
      throw new Error("S164 static image generation requires a native renderer");
    }
    if (intent !== "trend") throw new Error("S164 chart-spec loopback only supports explicit trend intent");

    const x = dataset.columns.find(col => col.role === "x");
    const ys = dataset.columns.filter(col => col.role === "y");
    if (!x || ys.length !== 1) throw new Error("S164 chart-spec loopback requires one x and one y");
    const y = ys[0]!;
    if (!y.unit) return refuse({ code: "UNIT_MISSING", columns: [y.name] });
    const values = dataset.rows.map(row => row[y.name]);
    if (values.some(value => value === undefined)) throw new Error("S164 expects missing values to be explicitly null");
    const distinctX = new Set(dataset.rows.map(row => row[x.name])).size;
    const chartType = distinctX >= 3 ? "line" : "bar-vertical";
    const zh = input.locale === "zh-CN";
    const annotations = (gate?.requiredCaveats ?? []).map(c => ({ ...c, source: "caveat" }));
    const numberOfGaps = values.filter(value => value === null).length;
    const zeroes = values.filter(value => value === 0 || value === "0").length;
    const subtitle = zh ? `单位：${y.unit}` : `Unit: ${y.unit}`;
    return {
      ...identity,
      status: "rendered",
      charts: [{
        chartId: "C1",
        status: "ok",
        spec: {
          chartType,
          x: { field: x.name, scale: x.kind === "date" ? "time" : "band", label: x.name },
          y: { field: y.name, scale: "linear", zero: true, label: y.name, unit: y.unit },
          missing: "gap", title: `${y.name} / ${x.name}`, subtitle,
        },
        reconciliation: { pointsChecked: 0, mismatches: [] },
        visualCheck: "not-performed", visualIssues: [], annotations,
        altText: zh ? `${dataset.rows.length} 行，${numberOfGaps} 处缺失，${zeroes} 个零值。`
          : `${dataset.rows.length} rows, ${numberOfGaps} gaps and ${zeroes} zero values.`,
        rejectedAlternatives: [{ chartType: "pie", reason: zh ? "饼图不表示时序。" : "A pie chart does not show time order." }],
      }],
    };
  },
};
