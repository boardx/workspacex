import { afterEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import type { survey } from "@repo/contracts";
import { LiveResponseList } from "@/components/survey/live/response-list";
import { I18nProvider } from "@/lib/i18n/provider";

const question: survey.SurveyWorkflowQuestion = {
  id: "tools", title: "常用工具", type: "multi", chapterId: "s", order: 1,
  required: false, options: ["云盘", "日历", "白板"], config: { optionIds: ["drive", "calendar", "board"] },
};
function row(id: string, patch: Partial<survey.SurveyResponse> = {}): survey.SurveyResponse {
  return {
    id, submittedAt: "2026-12-01T12:00:00.000Z", quality: "normal", analysis: "included",
    durationSeconds: 10, submitter: "private-identity", role: "private-role", companySize: "private-size",
    answers: [{ questionId: question.id, value: ["drive", "calendar"] }], ...patch,
  };
}
const second = row("second", { answers: [{ questionId: question.id, value: ["drive"] }] });
const props = {
  responses: [row("first"), second], questions: [question], busy: false, onReview: vi.fn(), onAnalysis: vi.fn(),
};
const button = (name: string) => screen.getByRole("button", { name });
function captureCsv(name: string) {
  let file: Blob | undefined;
  vi.stubGlobal("URL", { createObjectURL: (blob: Blob) => { file = blob; return "blob:result"; }, revokeObjectURL: vi.fn() });
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  vi.useFakeTimers();
  try {
    fireEvent.click(button(name));
    vi.runOnlyPendingTimers();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:result");
  } finally {
    vi.useRealTimers();
  }
  expect(file?.type).toContain("text/csv");
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new TextDecoder("utf-8", { ignoreBOM: true }).decode(reader.result as ArrayBuffer));
    reader.onerror = reject;
    reader.readAsArrayBuffer(file!);
  });
}
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it("shows valid per-question denominators, excludes review and skipped answers and uses IDs for multiple choices", () => {
  render(<LiveResponseList {...props} responses={[
    ...props.responses, row("empty", { answers: [] }), row("review", { quality: "review" }),
    row("excluded", { analysis: "excluded", exclusionReason: "test" }),
  ]} />);
  fireEvent.click(button("按题汇总"));
  const summary = screen.getByRole("region", { name: "按题汇总" });
  expect(summary).toHaveTextContent("有效答卷 3");
  expect(summary).toHaveTextContent("本题作答 2");
  expect(summary).toHaveTextContent("云盘");
  expect(summary).toHaveTextContent("100%");
  expect(summary).toHaveTextContent("50%");
  expect(summary).toHaveTextContent("白板");
  expect(summary).toHaveTextContent("多选");
  expect(within(summary).queryByText("private-identity")).not.toBeInTheDocument();
  fireEvent.click(button("答卷明细"));
  expect(button("全部 5")).toBeVisible();
});

it("uses live NPS and shows an empty state for unanswered questions without rendering a zero score", () => {
  const nps = { ...question, id: "score", title: "推荐意愿", type: "nps" as const, options: [], config: {} };
  render(<I18nProvider initialLocale="en"><LiveResponseList {...props} questions={[nps, question]}
    responses={["10", "9", "1", "7"].map(value => row(value, { answers: [{ questionId: "score", value }] }))} /></I18nProvider>);
  fireEvent.click(button("By question"));
  expect(screen.getByText("25")).toBeVisible();
  fireEvent.change(screen.getByRole("combobox", { name: "Choose a question" }), { target: { value: "tools" } });
  expect(screen.getByText("No valid answers to this question yet.")).toBeVisible();
  expect(screen.queryByText("25")).not.toBeInTheDocument();
});

it("keeps hidden selections out of both export actions when search or quality changes", async () => {
  render(<LiveResponseList {...props} responses={[...props.responses, row("review", { quality: "review" })]} />);
  fireEvent.click(screen.getByRole("checkbox", { name: "选择答卷 first" }));
  fireEvent.click(button("待复核 1"));
  expect(button("导出 Markdown")).toBeEnabled();
  fireEvent.click(button("全部 3"));
  fireEvent.click(screen.getByRole("checkbox", { name: "选择答卷 first" }));
  fireEvent.change(screen.getByRole("textbox", { name: "搜索答卷" }), { target: { value: "second" } });
  expect(screen.getByText("已选择 0 项")).toBeVisible();
  const csv = await captureCsv("导出 CSV");
  expect(csv).toContain("second");
  expect(csv).not.toContain("first");
  expect(csv).not.toContain("review");
});

it("exports selected rows across pages, keeps named identity and supports read-only historical batches", async () => {
  render(<LiveResponseList {...props} anonymity="identified" readOnly
    responses={Array.from({ length: 11 }, (_, i) => row("record-" + i))} />);
  fireEvent.click(screen.getByRole("checkbox", { name: "选择答卷 record-0" }));
  fireEvent.click(button("下一页"));
  fireEvent.click(screen.getByRole("checkbox", { name: "选择答卷 record-10" }));
  fireEvent.click(button("查看完整答卷"));
  expect(screen.queryByRole("button", { name: "标记待复核" })).not.toBeInTheDocument();
  expect(screen.queryByRole("textbox", { name: "排除分析原因" })).not.toBeInTheDocument();
  const csv = await captureCsv("导出所选 CSV");
  expect(csv).toContain("record-0");
  expect(csv).toContain("record-10");
  expect(csv).not.toContain("record-2");
  expect(csv).toContain("private-identity");
});

it("escapes spreadsheet formulas, quotes and line breaks, masks attachment IDs and removes anonymous identity fields", async () => {
  const fields = (["open", "file", "signature", "email", "address", "phone", "page_break"] as const)
    .map((type, i) => ({ ...question, id: type, type, title: i ? type : "=danger", options: [], config: {} }));
  render(<LiveResponseList {...props} anonymity="anonymous" questions={[...fields, question]}
    responses={[row("=cmd", { answers: [
      { questionId: "open", value: ' \t+1,"A"\nB' }, { questionId: "file", value: ["private-id"] },
      { questionId: "signature", value: ["private-signature"] }, { questionId: "email", value: "private-mail" },
      { questionId: "address", value: { city: "private-city" } }, { questionId: "phone", value: "private-phone" },
      { questionId: "tools", value: ["board"] },
    ] })]} />);
  const csv = await captureCsv("导出 CSV");
  expect(csv.startsWith("\uFEFF")).toBe(true);
  expect(csv).toContain("'=cmd");
  expect(csv).toContain('\' \t+1,""A""\nB');
  expect(csv).toContain("白板");
  expect(csv).toContain("\r\n");
  expect(csv).not.toContain("private-");
  expect(csv).not.toContain("page_break");
  expect(csv).not.toContain('"=danger"');
});

it("uses a separate denominator for each matrix row and does not double-count multiple choices", () => {
  const matrix: survey.SurveyWorkflowQuestion = {
    ...question, type: "matrix_multi", title: "团队协作工具",
    config: { ...question.config, rows: [{ id: "east", label: "华东" }, { id: "west", label: "华西" }] },
  };
  render(<LiveResponseList {...props} questions={[matrix]} responses={[
    row("1", { answers: [{ questionId: matrix.id, value: { east: ["drive", "calendar"], west: ["calendar"] } }] }),
    row("2", { answers: [{ questionId: matrix.id, value: { east: ["drive"] } }] }),
  ]} />);
  fireEvent.click(button("按题汇总"));
  const summary = screen.getByRole("region", { name: "按题汇总" });
  expect(summary).toHaveTextContent(/华东 · 日历\s*1\s*50%/);
  expect(summary).toHaveTextContent(/华西 · 日历\s*1\s*100%/);
});

it("respects skip logic for open answers, long titles and anonymous export warnings", () => {
  const open: survey.SurveyWorkflowQuestion = {
    ...question, type: "open", id: "followup", order: 2, title: "协作建议".repeat(500), options: [],
    config: { visibleWhen: [{ questionId: question.id, operator: "includes", value: "calendar" }] },
  };
  render(<LiveResponseList {...props} questions={[question, open]} responses={[
    row("1", { answers: [...row("1").answers, { questionId: open.id, value: "希望改进日历" }] }),
    row("2", { answers: [...second.answers, { questionId: open.id, value: "已被跳过的回答" }] }),
  ]} />);
  expect(screen.getByText(/Markdown 保留原始回答和附件名/)).toBeVisible();
  fireEvent.click(button("按题汇总"));
  fireEvent.click(button("下一题"));
  const summary = screen.getByRole("region", { name: "按题汇总" });
  expect(summary).toHaveTextContent("本题作答 1");
  expect(summary).toHaveTextContent("希望改进日历");
  expect(summary).not.toHaveTextContent("已被跳过的回答");
});
