import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { DashboardTrialPreview } from "@/components/asset-governance/dashboard-trial-preview";

const renderer = vi.hoisted(() => ({ init: vi.fn(), setOption: vi.fn(), resize: vi.fn(), dispose: vi.fn() }));
vi.mock("echarts/core", () => ({ use: vi.fn(), init: renderer.init }));

const hash = "a".repeat(64);
const request = { compatibility: "S164-project-visualization-v1", versionId: "fixture-v1", sha256: hash };
const input = JSON.stringify(request);
const rows = [
  { series: "A", x: "2026-10-01", y: "18.00" },
  { series: "A", x: "2026-10-02", y: null },
  { series: "A", x: "2026-10-03", y: "0" },
];
function output(dataTable = rows) {
  return JSON.stringify({
    source: { artifactId: "artifact", versionId: request.versionId, sha256: hash },
    draft: {
      intentResolved: "trend", intentInferred: false, inputSha256Recomputed: hash,
      runtime: { engine: "spec-only", fontFamily: "not-rendered", libVersions: {} },
      status: "partial", charts: [{
        chartId: "C1", status: "ok",
        spec: { chartType: "line", title: "Fixture trend", subtitle: "Units",
          x: { field: "x", label: "Date", scale: "time" }, y: { field: "y", label: "Units", unit: "units", scale: "linear", zero: true },
          series: { field: "series", palette: "okabe-ito", order: ["A"] }, missing: "gap",
        },
        reconciliation: { pointsChecked: dataTable.length, mismatches: [], points:
          dataTable.map(row => ({ seriesKey: row.series, xKey: row.x, plotted: row.y, source: row.y })) },
        dataTable, visualCheck: "not-performed", visualIssues: [], annotations: [], altText: "Fixture trend, one missing value",
        rejectedAlternatives: [{ chartType: "dual-axis", reason: "Fixture" }],
      }],
    },
  });
}

it("renders a validated chart with separate missing and zero values and exposes the exact text table", () => {
  renderer.init.mockReturnValue(renderer);
  const instance = render(<DashboardTrialPreview input={input} output={output()} />);
  expect(screen.getByRole("img", { name: "Fixture trend, one missing value" })).toBeInTheDocument();
  expect(renderer.setOption).toHaveBeenCalledWith(expect.objectContaining({
    series: [{ name: "A", type: "line", connectNulls: false, data: [
      ["2026-10-01T00:00:00Z", 18], ["2026-10-02T00:00:00Z", null], ["2026-10-03T00:00:00Z", 0],
    ] }],
  }));
  fireEvent.click(screen.getByText("查看图表数据"));
  expect(screen.getByText("18.00")).toBeVisible();
  expect(screen.getByText("缺失")).toBeVisible();
  expect(screen.getByText("0")).toBeVisible();
  instance.unmount();
  expect(renderer.dispose).toHaveBeenCalled();
});

it("leaves unrecognized or mismatched payloads to the existing JSON fallback", () => {
  const { rerender } = render(<DashboardTrialPreview input="{}" output={output()} />);
  expect(screen.queryByTestId("dashboard-trial-preview")).toBeNull();
  rerender(<DashboardTrialPreview input={JSON.stringify({ ...request, versionId: "different" })} output={output()} />);
  expect(screen.queryByTestId("dashboard-trial-preview")).toBeNull();
  rerender(<DashboardTrialPreview input={input} output="plain result" />);
  expect(screen.queryByTestId("dashboard-trial-preview")).toBeNull();
});

it("keeps exact high-precision data visible without drawing a rounded point", () => {
  const precise = "1234567890123456.12";
  render(<DashboardTrialPreview input={input} output={output([{ ...rows[0]!, y: precise }])} />);
  expect(screen.queryByRole("img")).toBeNull();
  fireEvent.click(screen.getByText("查看图表数据"));
  expect(screen.getByText(precise)).toBeVisible();
});
