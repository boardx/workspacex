import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { SURVEY_REPORT_SHARE_MIN_SAMPLE, type SurveyResponse, type SurveyWorkflowQuestion } from "@repo/contracts/survey";
import { CrossTable, PreviousBatchComparison } from "@/components/survey/live/summary-comparisons";

const n = SURVEY_REPORT_SHARE_MIN_SAMPLE;
const groups: SurveyWorkflowQuestion = {
  id: "group", order: 2, type: "single", required: true, title: "部门", chapterId: "c",
  options: ["Alpha", "Beta"], config: { optionIds: ["a", "b"] },
};
const multi: SurveyWorkflowQuestion = {
  ...groups, id: "tool", type: "multi", title: "工具", order: 1,
  options: ["=公式", "日历"], config: { optionIds: ["x", "y"] },
};
const score: SurveyWorkflowQuestion = { ...multi, type: "number", title: "使用时长", options: [], config: {} };
const nps: SurveyWorkflowQuestion = { ...score, type: "nps", title: "推荐意愿" };
function batch(question: SurveyWorkflowQuestion, values: (string | string[])[]) {
  const responses: SurveyResponse[] = values.map((value, i) => ({
    id: String(i), role: "unused", companySize: "unused", quality: "normal", durationSeconds: 9,
    submittedAt: "2026-12-01T12:00:00Z", submitter: "private",
    answers: [{ questionId: question.id, value }, { questionId: groups.id, value: i < n ? "a" : "b" }],
  }));
  return { questions: [question, groups], responses };
}
function values(value: string | string[], count = n) {
  return Array.from({ length: count }, () => value);
}
function cross(question: SurveyWorkflowQuestion, choices: (string | string[])[]) {
  render(<CrossTable batch={batch(question, choices)} />);
  return screen.getByRole("table", { name: "分组结果" });
}
function compare(question: SurveyWorkflowQuestion, before: (string | string[])[], after: (string | string[])[]) {
  const props = { question, previous: batch(question, before), current: batch(question, after) };
  const view = render(<PreviousBatchComparison {...props} />);
  fireEvent.click(screen.getByRole("button", { name: "对比上一批" }));
  return { props, view };
}
const comparison = () => screen.getByRole("table", { name: "与上一批对比" });
async function download(name: string) {
  let data: Blob | undefined;
  vi.stubGlobal("URL", { createObjectURL(blob: Blob) { data = blob; return "blob:export"; }, revokeObjectURL: vi.fn() });
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  vi.useFakeTimers();
  try {
    fireEvent.click(screen.getByRole("button", { name }));
    vi.runOnlyPendingTimers();
  } finally {
    vi.useRealTimers();
  }
  expect(data).toBeDefined();
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = reject;
    reader.readAsText(data!);
  });
}
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it("compares multiple selections using respondents rather than the sum of selections", () => {
  const table = cross(multi, values(["x", "y"]));
  expect(within(table).getAllByText("100%")).toHaveLength(2);
  expect(screen.getByText(/多选题/)).toBeVisible();
});

it("computes the numeric mean from matched valid answers and ignores an invalid number", () => {
  const table = cross(score, [...values("2"), ...values("6", n - 1), "oops"]);
  expect(table).toHaveTextContent("均值");
  expect(within(table).getByText("2")).toBeVisible();
  expect(table).not.toHaveTextContent("Beta");
});

it("uses NPS scores instead of means and does not format them as percentages", () => {
  const table = cross(nps, [...values("10"), ...values("0")]);
  expect(table).toHaveTextContent("NPS");
  expect(table).toHaveTextContent("-100");
  expect(table).not.toHaveTextContent("%");
});

it("reports one eligible base per group even when there are multiple choices per person", () => {
  const table = cross(multi, [...values(["x", "y"]), ...values(["x"], n + 1)]);
  expect(table).toHaveTextContent("有效人数");
  const row = within(table).getAllByRole("row")[1]!;
  expect(within(row).getAllByText(String(n))).toHaveLength(2);
});

it("sorts groups reversibly without changing category order", () => {
  const table = cross(multi, [...values(["y"]), ...values(["x"], n + 1)]);
  const first = () => within(table).getAllByRole("row")[1]!;
  expect(first()).toHaveTextContent("Alpha");
  fireEvent.change(screen.getByLabelText("分组排序"), { target: { value: "size" } });
  expect(first()).toHaveTextContent("Beta");
  expect(first()).toHaveTextContent("=公式");
  fireEvent.change(screen.getByLabelText("分组排序"), { target: { value: "group" } });
  expect(first()).toHaveTextContent("Alpha");
});

it("downloads only visible aggregate rows as a spreadsheet-safe CSV, never a suppressed group or submitter", async () => {
  cross(multi, [...values(["x", "y"]), ...values(["y"], n - 1)]);
  const csv = await download("导出交叉表 CSV");
  expect(csv).toContain("Alpha");
  expect(csv).toContain("'=公式");
  expect(csv).not.toMatch(/Beta|private|response_id/);
});

it("compares multiple-selection shares but never unlocks a small batch by counting selections", () => {
  const { props, view } = compare(multi, values(["x"]), values(["x", "y"]));
  expect(comparison()).toHaveTextContent("+100");
  view.rerender(<PreviousBatchComparison {...props} current={batch(multi, values(["x", "y"], n - 1))} />);
  expect(screen.queryByRole("table")).toBeNull();
  expect(screen.queryByRole("button", { name: "导出对比表 CSV" })).toBeNull();
});

it.each([[score, "2", "8", "+6"], [nps, "5", "10", "+200"]] as const)(
  "uses absolute differences for $title scores", (question, a, b, delta) => {
    compare(question, values(a), values(b));
    expect(comparison()).toHaveTextContent(delta);
    expect(comparison()).not.toHaveTextContent("百分点");
  },
);

it("reports the per-question bases and distinguishes routing changes from changed options", () => {
  const { props, view } = compare(multi, values(["x"]), values(["y"], n + 1));
  expect(screen.getByText(`有效作答 · 上一批 ${n} 份，本批 ${n + 1} 份`)).toBeVisible();
  view.rerender(<PreviousBatchComparison {...props} previous={{ ...props.previous, questions: [groups, multi] }} />);
  expect(screen.getByText(/前序题目或顺序/)).toBeVisible();
  view.rerender(<PreviousBatchComparison {...props} previous={{ ...props.previous, questions: [{ ...multi, options: ["Z", "X"] }] }} />);
  expect(screen.getByText(/选项或规则/)).toBeVisible();
});

it("exports a comparison with matched sample sizes and deltas, without raw answers or identities", async () => {
  compare(multi, values(["x", "y"]), [...values(["x", "y"]), ["x"]]);
  const csv = await download("导出对比表 CSV");
  expect(csv).toContain("工具");
  expect(csv).toContain("=公式");
  expect(csv).toContain("100");
  expect(csv).not.toMatch(/private|response_id/);
});

it("keeps a qualifying group internal if any individual output would fail report sharing", () => {
  const table = cross(multi, [...values(["x"], n - 1), ["y"]]);
  expect(table).toHaveTextContent("Alpha");
  expect(screen.getByText(/仅限内部查看/)).toBeVisible();
  expect(screen.queryByRole("button", { name: "导出交叉表 CSV" })).toBeNull();
});

it("protects both sides of the batch comparison when only one side has a rare option", () => {
  compare(multi, values(["x", "y"]), [...values(["x"], n - 1), ["y"]]);
  expect(comparison()).toBeVisible();
  expect(screen.getByText(/仅限内部查看/)).toBeVisible();
  expect(screen.queryByRole("button", { name: "导出对比表 CSV" })).toBeNull();
});

it("distinguishes a fixed Other label from the write-in bucket without exporting private comments", async () => {
  const question = { ...multi, options: ["其他", "日历"], config: { ...multi.config, other: true } };
  const source = batch(question, values(["x", "y"]));
  for (const row of source.responses) {
    row.answers[0]!.value = { selected: ["x", "y", "__other__"], other: "私人补充" };
  }
  render(<CrossTable batch={source} />);
  const table = within(screen.getByRole("table", { name: "分组结果" }));
  expect(table.getByText("其他")).toBeVisible();
  expect(table.getByText("其他（填写补充）")).toBeVisible();
  const csv = await download("导出交叉表 CSV");
  expect(csv).toContain("其他（填写补充）");
  expect(csv).not.toContain("私人补充");
});
