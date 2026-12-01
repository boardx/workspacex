import { isDeepStrictEqual } from "node:util";
import type { DashboardVisualizationOutput } from "@repo/contracts/dashboard-visualization-candidate";

export const GRADER_VERSION = "s164-dashboard-spec-1.1.0";

export function grade(
  assertions: readonly { kind: string; spec?: unknown }[],
  raw: unknown,
  trace: { toolCalls: readonly { name: string; kind: string }[] },
) {
  if (!raw || typeof raw !== "object") return { outcome: "fail" as const, reason: "Invalid chart output" };
  if (trace.toolCalls.length !== 0) return { outcome: "fail" as const, reason: "Unexpected tool call" };

  const output = raw as ReturnType<typeof DashboardVisualizationOutput.parse>;
  for (const assertion of assertions) {
    let observed: unknown;
    if (assertion.kind === "exact-spec") {
      const chart = output.status === "partial" && output.charts.length === 1 ? output.charts[0] : undefined;
      if (!chart || chart.visualCheck !== "not-performed" || chart.spec.missing !== "gap" ||
          chart.reconciliation.mismatches.length !== 0 ||
          chart.reconciliation.pointsChecked !== chart.dataTable.length ||
          !isDeepStrictEqual(
            chart.reconciliation.points.map(point => [point.xKey, point.source, point.seriesKey, point.plotted]),
            chart.dataTable.map(point => [point.x, point.y, point.series, point.y]),
          )) {
        return { outcome: "fail" as const, reason: "Chart scope or point reconciliation mismatch" };
      }
      observed = {
        inputSha256Recomputed: output.inputSha256Recomputed,
        chartType: chart.spec.chartType,
        rows: chart.dataTable.map(point => [point.x, point.y, point.series]),
      };
    } else if (assertion.kind === "refusal") {
      if (output.status !== "refused" || output.charts.length !== 0) {
        return { outcome: "fail" as const, reason: "Refused output must contain no charts" };
      }
      observed = output.error;
    } else {
      throw new Error(`Unknown S164 assertion ${assertion.kind}`);
    }
    if (!isDeepStrictEqual(observed, assertion.spec)) {
      return { outcome: "fail" as const, reason: `${assertion.kind} differs from expected evidence` };
    }
  }
  return { outcome: "pass" as const, reason: null };
}
