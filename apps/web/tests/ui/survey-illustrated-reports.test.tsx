import { FocusCoverage } from "@/components/survey/insight/focus-coverage";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { createSurveyQuestion, type SurveyWorkflowQuestion } from "@repo/contracts/survey-question-types";
import { type SurveyResponse } from "@repo/contracts/survey";
import { SURVEY_REPORT_SHARE_MIN_SAMPLE as threshold } from "@repo/contracts/survey-report";
import { analyze, localDate } from "@/components/survey/insight/analysis";
import { buildPaper, type ReportOptions } from "@/components/survey/insight/paper";
import { InsightStudio } from "@/components/survey/insight/studio";
import { I18nProvider } from "@/lib/i18n/provider";

afterEach(cleanup);
const questions: SurveyWorkflowQuestion[] = [
  {
    ...createSurveyQuestion("multi", "q", 1),
    title: "购买渠道",
    options: ["线上", "线下"],
    config: { optionIds: ["online", "shop"] },
  },
  { ...createSurveyQuestion("open", "notes", 2), title: "意见" },
  { ...createSurveyQuestion("rating", "score", 3), title: "评价" },
];
const date = new Date(2026, 11, 17, 12, 0);
const submission = (i: number): SurveyResponse => ({
  id: "r" + i,
  quality: "normal",
  submittedAt: date.toISOString(),
  durationSeconds: 60 + i,
  role: "customer",
  companySize: "internal",
  analysis: "included",
  answers: [
    { questionId: "q", value: i < threshold ? ["online", "shop"] : ["online"] },
    { questionId: "notes", value: "NEVER_DISCLOSE" },
    { questionId: "score", value: "4" },
  ],
});
const responses = Array.from({ length: threshold * 2 }, (_, i) => submission(i));
const options: ReportOptions = { kind: "survey", title: "调研结果", focus: "q", audience: "研究团队" };
const stats = analyze({ questions, responses }, false);
it("keeps accepted answers, joint counts and item denominators independent of review exclusions", () => {
  const pending = { ...submission(92), quality: "review" as const };
  const excluded = { ...submission(93), analysis: "excluded" as const, exclusionReason: "manual" };
  const duplicate = submission(94);
  duplicate.answers.push(duplicate.answers[0]!);
  const data = analyze({ questions, responses: [...responses, pending, excluded, duplicate] }, false);
  expect(data).toMatchObject({
    pending: 1,
    excluded: 1,
    valid: responses.length + 1,
    submitted: responses.length + 3,
  });
  expect(data.measures[0]).toMatchObject({
    base: responses.length,
    visible: responses.length + 1,
    options: [
      { label: "线上", num: responses.length },
      { label: "线下", num: threshold },
    ],
    matrix: [
      [responses.length, threshold],
      [threshold, threshold],
    ],
  });
  expect(data.measures[2]?.score).toBe("均值 4.00");
  expect(JSON.stringify(data)).not.toContain("NEVER_DISCLOSE");
});
it("uses inclusive local date bounds and drops groups below the common threshold", () => {
  const day = localDate(date);
  expect(analyze({ questions, responses }, false, day, day).valid).toBe(responses.length);
  expect(analyze({ questions, responses }, false, "2026-12-18").submitted).toBe(0);
  const small = analyze({ questions, responses: responses.slice(0, threshold - 1) }, false);
  expect(small.measures[0]?.options).toHaveLength(0);
  expect(() => buildPaper(small, options, day, false)).toThrow(RangeError);
});
it("renders sample-based charts without open-answer content and blocks low-count cells", () => {
  const draft = buildPaper(stats, options, "v1", false);
  expect(draft.exportable).toBe(true);
  expect(JSON.stringify(draft)).not.toContain("NEVER_DISCLOSE");
  expect(draft.paper.chapters.some((c) => c.label === "交叉分析")).toBe(true);
  const low = analyze({ questions, responses: responses.slice(1) }, false);
  expect(buildPaper(low, options, "v1", false).exportable).toBe(false);
  const moved = { ...responses[0]!, submittedAt: new Date(2026, 11, 15, 12).toISOString() };
  expect(
    buildPaper(analyze({ questions, responses: [...responses, moved] }, false), options, "v1", false)
      .exportable,
  ).toBe(false);
});
it("escapes authored option labels in SVG and keeps business assumptions out of survey results", () => {
  const custom = [{ ...questions[0]!, options: ['<image onload="bad"/>', "门店"] }];
  const data = analyze({ questions: custom, responses }, true);
  const { paper } = buildPaper(
    data,
    { ...options, kind: "consulting", margin: 60, cost: 10000 },
    "v1",
    true,
  );
  const svg = paper.chapters
    .flatMap((c) => c.blocks)
    .map((b) => (b.kind === "graphic" ? b.svg : ""))
    .join("");
  expect(svg).not.toContain("<image onload");
  expect(svg).toContain("&lt;image");
  expect(svg).toContain("167");
  expect(JSON.stringify(buildPaper(stats, options, "v1", false))).not.toContain("新增转化");
});
it("creates independent reports, retains edits on tab changes and resets drafts after date changes", async () => {
  render(
    <I18nProvider initialLocale="zh-CN">
      <InsightStudio
        batchVersion={2}
        title="消费研究"
        questions={questions}
        responses={responses}
        batchPicker={null}
      >
        <p>模板入口</p>
      </InsightStudio>
    </I18nProvider>,
  );
  const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
  click("生成图文报告");
  click("生成调查报告");
  expect(screen.getByTestId("survey-insight-paper")).toHaveTextContent("消费研究");
  click("编辑报告");
  fireEvent.change(within(screen.getByRole("dialog")).getByLabelText("执行摘要"), {
    target: { value: "研究员复核结果" },
  });
  click("保存修改");
  click("咨询报告");
  fireEvent.change(screen.getByLabelText(/新增固定成本/), { target: { value: "10000" } });
  expect(screen.getByRole("button", { name: "生成咨询报告" })).toBeDisabled();
  fireEvent.change(screen.getByLabelText(/单次净贡献/), { target: { value: "60" } });
  click("生成咨询报告");
  expect(screen.getByTestId("survey-insight-paper")).toHaveTextContent("167 次新增转化");
  click("调查报告");
  expect(screen.getByTestId("survey-insight-paper")).toHaveTextContent("研究员复核结果");
  click("返回看板");
  fireEvent.change(screen.getByLabelText("起始日期"), { target: { value: "2026-12-18" } });
  expect(screen.getByRole("button", { name: "生成图文报告" })).toBeDisabled();
  expect(screen.getByText("模板入口")).toBeVisible();
  expect(screen.getByText(/以下模板报告覆盖整个批次/)).toBeVisible();
  click("调查报告");
  expect(screen.getByRole("button", { name: "生成调查报告" })).toBeDisabled();
}, 15000);

it("preserves in-progress edits on refresh and blocks stale exports until regeneration", () => {
  const page = (rows: SurveyResponse[]) => (
    <I18nProvider initialLocale="zh-CN">
      <InsightStudio title="消费研究" questions={questions} responses={rows} batchPicker={null}>
        {null}
      </InsightStudio>
    </I18nProvider>
  );
  const { rerender } = render(page(responses));
  const button = (name: string | RegExp) => screen.getByRole("button", { name });
  fireEvent.change(screen.getByLabelText("截止日期"), { target: { value: localDate(date) } });
  fireEvent.click(button("生成图文报告"));
  fireEvent.click(button("生成调查报告"));
  const later = { ...submission(98), submittedAt: new Date(2026, 11, 18, 12).toISOString() };
  rerender(page([...responses, later]));
  expect(button("导出 Word")).toBeEnabled();
  fireEvent.click(button("编辑报告"));
  fireEvent.change(screen.getByLabelText("执行摘要"), { target: { value: "保留这段解读" } });
  rerender(page([...responses, later, submission(99)]));
  expect(screen.getByLabelText("执行摘要")).toHaveValue("保留这段解读");
  fireEvent.click(button("保存修改"));
  expect(screen.getByText(/统计结果已更新/)).toBeVisible();
  expect(screen.getByText("报告草稿仅保留在当前页面。")).toBeVisible();
  expect(screen.queryByText(/切换范围前请导出/)).toBeNull();
  expect(screen.getByTestId("survey-insight-paper")).toHaveTextContent("保留这段解读");
  expect(button("导出 Word")).toBeDisabled();
  expect(button(/打印/)).toBeDisabled();
  fireEvent.click(button("新建报告"));
  fireEvent.click(button("生成调查报告"));
  expect(button("导出 Word")).toBeEnabled();
}, 15000);

it("uses valid responses as the focus coverage denominator and never interprets raw text", () => {
  const item = { id: "q", name: "Q1", multiple: false, base: threshold, visible: threshold + 1, options: [] };
  const { rerender, container } = render(<FocusCoverage item={item} valid={threshold * 2} en={false} />);
  expect(container).toHaveTextContent("有效作答覆盖率 50.0%");
  expect(container).toHaveTextContent(`逻辑跳过 ${threshold - 1} · 展示未有效作答 1`);
  expect(container).toHaveTextContent("不解读回答原文");
  rerender(<FocusCoverage item={{ ...item, score: "Mean 4.25" }} valid={threshold * 2} en />);
  expect(container).toHaveTextContent("Quantitative summary · Mean 4.25");
  rerender(<FocusCoverage item={{ ...item, base: threshold - 1 }} valid={threshold * 2} en />);
  expect(container).toBeEmptyDOMElement();
});
