import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { SURVEY_REPORT_SHARE_MIN_SAMPLE as minimum } from "@repo/contracts/survey-report";
import { Dashboard } from "@/components/survey/insight/dashboard";
import type { Insights, Measure } from "@/components/survey/insight/analysis";

const channels: Measure = {
  id: "channels", name: "Q1 购买渠道", multiple: true, base: 20, visible: 22,
  options: [{ label: "线上", num: 16 }, { label: "超市", num: 12 }],
  matrix: [[16, 8], [8, 12]],
};
const data: Insights = {
  valid: 25, submitted: 30, pending: 4, excluded: 1, from: "", until: "",
  duration: "01:10", durationBand: [45, 135], measures: [channels],
  timeline: [
    { date: "2026-12-01", total: 10, valid: 8 },
    { date: "2026-12-02", total: 10, valid: 7 },
    { date: "2026-12-03", total: 10, valid: 10 },
  ],
};
function show(patch: Partial<Insights> = {}, en = false) {
  render(<Dashboard data={{ ...data, ...patch }} en={en} onScope={vi.fn()} />);
}

it("shows the supplied quartile band in the same units as the median", () => {
  show();
  expect(screen.getByText("01:10").parentElement).toHaveTextContent("P25–P75 00:45–02:15");
});

it("bounds tied dates and recomputes the daily peak when toggling to valid responses", () => {
  show();
  const peak = screen.getByText(/单日峰值/);
  expect(peak).toHaveTextContent("单日峰值 10 份 · 2026-12-01、2026-12-02… · 共 3 天并列");
  expect(peak).not.toHaveTextContent("2026-12-03");
  fireEvent.click(screen.getByRole("button", { name: "有效答卷" }));
  expect(peak).toHaveTextContent("单日峰值 10 份 · 2026-12-03");
  expect(peak).not.toHaveTextContent("并列");
});

it("separates shown but unanswered or invalid from skipped, and compares multi-select percentages against the valid base", () => {
  show();
  const panel = screen.getByRole("heading", { name: "Q1 购买渠道" }).parentElement;
  expect(panel).toHaveTextContent("展示但无有效作答 2");
  expect(panel).toHaveTextContent("逻辑跳过 3");
  expect(panel).toHaveTextContent("前两项选择率相差 20.0 个百分点");
  expect(panel).toHaveTextContent("合计可能超过 100%");
});

it("reports joint leaders in English without implying a lead", () => {
  show({ measures: [{ ...channels, options: channels.options.map(o => ({ ...o, num: 14 })), matrix: [[14, 8], [8, 14]] }] }, true);
  expect(screen.getByText("2 options tied for first at 70.0% each")).toBeVisible();
  expect(screen.queryByText(/percentage points/)).toBeNull();
});

it("renders the co-selection graphic on demand with the original counts and a text equivalent", async () => {
  show();
  expect(screen.queryByText("图表文字版")).toBeNull();
  fireEvent.click(screen.getByText("共选热图"));
  const text = await screen.findByText("图表文字版");
  expect(screen.getByRole("button", { name: "放大图表 Q1 购买渠道" })).toBeVisible();
  fireEvent.click(text);
  expect(screen.getByText("线上 × 线上 16, 超市 8 / 超市 × 线上 8, 超市 12")).toBeVisible();
});

it("suppresses the duration band and co-selection chart below the minimum sample", () => {
  const count = minimum - 1;
  show({
    submitted: count, valid: count, pending: 0, excluded: 0, durationBand: undefined,
    timeline: [{ date: "2026-12-01", total: count, valid: count }],
    measures: [{ ...channels, base: count, visible: count, options: [], matrix: undefined }],
  });
  expect(screen.queryByText(/P25/)).toBeNull();
  expect(screen.queryByText("共选热图")).toBeNull();
});

it("avoids claiming a zero-day peak when no responses are valid", () => {
  show({
    valid: 0, pending: 29, duration: "—", durationBand: undefined,
    timeline: data.timeline.map(day => ({ ...day, valid: 0 })),
    measures: [],
  });
  fireEvent.click(screen.getByRole("button", { name: "有效答卷" }));
  expect(screen.getByText("所选时段暂无有效答卷。")).toBeVisible();
  expect(screen.queryByText(/单日峰值/)).toBeNull();
});
