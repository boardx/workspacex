import { render, fireEvent, screen, within } from "@testing-library/react";
import { expect, it } from "vitest";
import {
  isValidSurveyResponse, SURVEY_REPORT_SHARE_MIN_SAMPLE,
  type SurveyResponse, type SurveyWorkflowQuestion,
} from "@repo/contracts/survey";
import { ResponseSummary } from "@/components/survey/live/response-summary";
import { surveyTimeline, surveyCoverage } from "@/lib/survey/insights";

const choice: SurveyWorkflowQuestion = {
  id: "tool", type: "single", title: "工具", chapterId: "c", required: false, order: 1,
  options: ["白板", "文档"], config: { optionIds: ["board", "doc"] },
};
const open: SurveyWorkflowQuestion = {
  ...choice, id: "note", type: "open", order: 2, options: [], title: "建议",
  config: { visibleWhen: [{ questionId: choice.id, operator: "equals", value: "board" }] },
};
const rows = (values: string[], question = choice): SurveyResponse[] => values.map((value, index) => ({
  id: String(index), submittedAt: new Date(Date.UTC(2026, 11, 1, 10, 0, index)).toISOString(),
  role: "operator", companySize: "20", analysis: "included", quality: "normal", durationSeconds: 10,
  answers: value ? [{ questionId: question.id, value }] : [],
}));
const responses = rows(["board", "doc", "board", "board", "board"]);
const button = (name: string | RegExp) => screen.getByRole("button", { name });
function show(questions: SurveyWorkflowQuestion[], data: SurveyResponse[]) {
  render(<ResponseSummary questions={questions} responses={data} valid={data.filter(isValidSurveyResponse).length} />);
}

it("splits branch skips, incomplete, duplicate, and accepted answers on the valid population", () => {
  const input = structuredClone(responses);
  input[0]!.answers.push({ questionId: open.id, value: "可见" });
  input[1]!.answers.push({ questionId: open.id, value: "跳过残值" });
  input[2]!.answers.push({ questionId: open.id, value: "A" }, { questionId: open.id, value: "B" });
  input[4]!.analysis = "excluded";
  expect(surveyCoverage([choice, open], input).get(open.id)).toMatchObject({ answered: 1, skipped: 1, missing: 1, invalid: 1 });
  show([choice, open], input);
  fireEvent.click(button("下一题"));
  const section = screen.getByRole("region", { name: "按题汇总" });
  expect(section).toHaveTextContent("未作答 1");
  expect(section).toHaveTextContent("逻辑跳过 1");
  expect(section).toHaveTextContent("异常 1");
  expect(section).not.toHaveTextContent("跳过残值");
});

it("orders the coverage overview by missing answers and navigates back to a question", () => {
  show([choice, open], responses);
  fireEvent.click(button("作答概览"));
  expect(screen.getAllByRole("button", { name: /查看第/ })[0]).toHaveAccessibleName("查看第 2 题 建议");
  fireEvent.click(button("查看第 2 题 建议"));
  expect(screen.getByRole("combobox", { name: "选择题目" })).toHaveValue(open.id);
});

it("finds and expands long open answers beyond five without exposing skipped or pending rows", () => {
  const raw = "首份" + "观点".repeat(120);
  const input = rows([raw, "隐藏意见", "一", "二", "三", "四", "五", "六"], open);
  input[1]!.quality = "review";
  show([{ ...open, config: {} }], input.reverse());
  expect(screen.getByText("六")).toBeVisible();
  fireEvent.change(screen.getByRole("searchbox", { name: "搜索本题回答" }), { target: { value: "首份" } });
  fireEvent.click(button("展开全文"));
  expect(screen.getByText(raw)).toBeVisible();
  expect(screen.queryByText("隐藏意见")).toBeNull();
});

it("computes numeric quartiles by interpolation without treating blanks or invalid numbers as zero", () => {
  const number = { ...open, type: "number" as const, config: {} };
  show([number], rows(["2", "10", "6", "8", "", "oops"], number));
  const stats = screen.getByRole("group", { name: "数值分布" });
  expect(stats).toHaveTextContent(/最小值\s*2/);
  expect(stats).toHaveTextContent(/中位数\s*7/);
  expect(stats).toHaveTextContent(/P25\s*5/);
  expect(stats).toHaveTextContent(/P75\s*8.5/);
});

it("separates NPS promoters, passives and detractors at the exact scale boundaries", () => {
  const nps = { ...open, type: "nps" as const, config: {} };
  show([nps], rows(["0", "6", "7", "8", "9", "10", "10"], nps));
  const stats = screen.getByRole("group", { name: "推荐意愿构成" });
  expect(stats).toHaveTextContent(/推荐者.*3.*42.9%/);
  expect(stats).toHaveTextContent(/中立者.*2.*28.6%/);
  expect(stats).toHaveTextContent(/贬损者.*2.*28.6%/);
});

it("shows average rank alongside the first-choice share", () => {
  const ranking = { ...choice, type: "ranking" as const };
  const input = rows(["", ""]);
  input[0]!.answers = [{ questionId: ranking.id, value: ["board", "doc"] }];
  input[1]!.answers = [{ questionId: ranking.id, value: ["doc", "board"] }];
  show([ranking], input);
  expect(screen.getByText("平均名次")).toBeVisible();
  expect(screen.getAllByText("1.5")).toHaveLength(2);
  expect(screen.getAllByText("50%")).toHaveLength(2);
});

it("sorts by popularity reversibly without mutating source options", () => {
  show([choice], rows(["doc", "doc", "board"]));
  fireEvent.click(button("按占比降序"));
  expect(screen.getByText("文档").compareDocumentPosition(screen.getByText("白板")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  fireEvent.click(button("按选项顺序"));
  expect(screen.getByText("白板").compareDocumentPosition(screen.getByText("文档")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

it("uses both answers for a cross table and suppresses undersized groups including excluded responses", () => {
  const group = { ...choice, id: "dept", title: "团队", order: 2, options: ["产品", "运营"], config: { optionIds: ["product", "ops"] } };
  const n = SURVEY_REPORT_SHARE_MIN_SAMPLE;
  const input = rows(Array.from({ length: n * 2 }, (_, i) => i % 2 ? "board" : "doc"));
  input.forEach((row, i) => row.answers.push({ questionId: group.id, value: i < n ? "product" : "ops" }));
  input.at(-1)!.quality = "review";
  show([choice, group], input);
  fireEvent.click(button("交叉分析"));
  const table = screen.getByRole("table", { name: "分组结果" });
  expect(table).toHaveTextContent("产品");
  expect(table).not.toHaveTextContent("运营");
  expect(within(table).getAllByText(/50%/)).toHaveLength(2);
  expect(screen.getByText(/已隐藏小样本分组/)).toBeVisible();
});

it("shows chronological UTC activity and counts actual valid responses in a weekly bucket", () => {
  const input = rows(["doc", "board", "board"]);
  input[0]!.submittedAt = "2026-12-04T00:00:00Z";
  input[1]!.quality = "review";
  input[2]!.submittedAt = "2026-12-01T23:59:59Z";
  expect(surveyTimeline(input, "week")).toEqual([{ date: "2026-11-30", total: 3, valid: 2 }]);
  show([choice], input);
  fireEvent.click(button("回收趋势"));
  expect(screen.getByText("2026-12-04")).toBeVisible();
  fireEvent.click(button("按周"));
  expect(screen.getByText("2026-11-30")).toBeVisible();
});

it("compares the immediately preceding batch only when question identity and structure match", () => {
  const n = SURVEY_REPORT_SHARE_MIN_SAMPLE;
  const current = rows(Array(n).fill("doc"));
  const previousBatch = { questions: [choice], responses: rows(Array(n).fill("board")) };
  const props = { questions: [choice], responses: current, valid: n };
  const view = render(<ResponseSummary {...props} previousBatch={previousBatch} />);
  fireEvent.click(button("对比上一批"));
  expect(screen.getByRole("table", { name: "与上一批对比" })).toHaveTextContent("+100");
  view.rerender(<ResponseSummary {...props} previousBatch={{ ...previousBatch, responses: previousBatch.responses.slice(1) }} />);
  expect(screen.queryByRole("table", { name: "与上一批对比" })).toBeNull();
  expect(screen.getByText(/两批各需至少/)).toBeVisible();
  view.rerender(<ResponseSummary {...props} previousBatch={{ ...previousBatch, questions: [{ ...choice, title: "新题" }] }} />);
  expect(screen.queryByRole("table", { name: "与上一批对比" })).toBeNull();
  expect(screen.getByText(/题目已变化/)).toBeVisible();
});
