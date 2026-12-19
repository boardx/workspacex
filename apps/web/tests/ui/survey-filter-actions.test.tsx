import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { createSurveyQuestion, surveyChoices } from "@repo/contracts/survey";
import { CsvSettings, FilterTags, ResponseFilters, ResponsePagination } from "@/components/survey/live/response-tools";
import { I18nProvider } from "@/lib/i18n/provider";
import { emptyResponseFilter } from "@/lib/survey/response-review";
import type { SurveyCsvOptions } from "@/lib/survey/response-csv";

const channel = { ...createSurveyQuestion("single", "channel", 1), title: "购买渠道" };
const questions = [
  channel,
  { ...createSurveyQuestion("email", "mail", 2), title: "联系地区邮箱" },
  { ...createSurveyQuestion("short", "region", 3), title: "所在地区" },
];
const button = (name: string) => screen.getByRole("button", { name });
const click = (name: string) => fireEvent.click(button(name));
const field = (label: string) => screen.getByLabelText(label);
const change = (label: string, value: string) => fireEvent.change(field(label), { target: { value } });

function Filters() {
  const [value, onChange] = useState(emptyResponseFilter);
  return <>
    <ResponseFilters value={value} questions={questions} onChange={onChange} latest={+new Date(2026, 0, 1, 12)} />
    <FilterTags value={value} questions={questions} onChange={onChange} />
  </>;
}

it("anchors presets to the last local day and follows manual changes across a year boundary", () => {
  render(<Filters />);
  click("近 7 天");
  expect(button("近 7 天")).toHaveAttribute("aria-pressed", "true");
  expect(button("移除日期")).toHaveTextContent("2025-12-26 – 2026-01-01");
  change("提交起始日", "2025-12-25");
  expect(screen.queryByRole("button", { pressed: true })).toBeNull();
  change("提交起始日", "2025-12-03");
  expect(button("近 30 天")).toHaveAttribute("aria-pressed", "true");
  click("最后提交日");
  expect(field("提交起始日")).toHaveValue("2026-01-01");
  expect(field("提交截止日")).toHaveValue("2026-01-01");
  expect(button("最后提交日")).toHaveAttribute("aria-pressed", "true");
  click("移除日期");
  expect(screen.queryByRole("button", { pressed: true })).toBeNull();
});

it("repairs reversed bounds separately and restores focus without changing the sort", () => {
  render(<Filters />);
  change("答卷排序", "newest");
  change("提交起始日", "2026-01-02");
  change("提交截止日", "2026-01-01");
  change("最短用时（秒）", "12");
  change("最长用时（秒）", "0");
  expect(field("提交截止日")).toHaveAttribute("aria-invalid", "true");
  click("互换起止日期");
  expect(field("提交截止日")).toHaveFocus();
  expect(button("移除日期")).toHaveTextContent("2026-01-01 – 2026-01-02");
  expect(field("最长用时（秒）")).toHaveAttribute("aria-invalid", "true");
  click("互换用时上下限");
  expect(field("最长用时（秒）")).toHaveFocus();
  expect(button("移除用时")).toHaveTextContent("0 – 12 秒");
  expect(button("移除答卷排序")).toHaveTextContent("最新提交优先");
  change("最长用时（秒）", "-1");
  expect(screen.queryByRole("button", { name: "互换用时上下限" })).toBeNull();
});

it("gives removable filters readable question, option and review values, never raw ids", () => {
  const onChange = vi.fn();
  const choice = surveyChoices(channel)[0]!;
  const value = {
    ...emptyResponseFilter, questionId: channel.id, optionId: choice.id, auditQuestion: "region",
    auditState: "missing", check: "material", maxCompletion: "75", reason: "时长异常",
  };
  render(<FilterTags value={value} questions={questions} onChange={onChange} />);
  expect(button("移除按题筛选")).toHaveTextContent(choice.label);
  expect(button("移除按题筛选")).toHaveTextContent("Q1 购买渠道");
  expect(button("移除核验题目")).toHaveTextContent("未作答 · Q3 所在地区");
  expect(button("移除核验条件")).toHaveTextContent("含附件或签名");
  expect(button("移除最高完成度（%）")).toHaveTextContent("75%");
  expect(button("移除检索排除原因")).toHaveTextContent("时长异常");
  click("移除按题筛选");
  expect(onChange).toHaveBeenCalledWith({ ...value, questionId: "", optionId: "" });
});

it("adds only new CSV matches while retaining hidden selections and respecting anonymity", () => {
  function Csv() {
    const [value, onChange] = useState<SurveyCsvOptions>({ wide: false });
    return <CsvSettings questions={questions} anonymity="anonymous" value={value} onChange={onChange} />;
  }
  render(<Csv />);
  click("仅基础字段");
  expect(screen.getByText(/仅导出元数据/)).toBeVisible();
  change("查找导出题目", "渠道");
  click("仅选匹配项 (1)");
  change("查找导出题目", "地区");
  click("追加匹配项 (1)");
  expect(button("追加匹配项 (0)")).toBeDisabled();
  expect(screen.getByText("导出 2 / 2 题")).toBeVisible();
  change("查找导出题目", "邮箱");
  expect(screen.getByText(/已保留原选择/)).toBeVisible();
  expect(button("仅选匹配项 (0)")).toBeDisabled();
  change("查找导出题目", "");
  expect(field("Q1 购买渠道")).toBeChecked();
  expect(field("Q3 所在地区")).toBeChecked();
  expect(screen.queryByLabelText(/邮箱/)).toBeNull();
});

it("goes directly to either edge of a 48-response result and disables the current edge", () => {
  function Pages() {
    const [page, onPage] = useState(0);
    return <ResponsePagination page={page} pages={5} size={10} total={48} onPage={onPage} onSize={() => {}} />;
  }
  render(<I18nProvider initialLocale="en"><Pages /></I18nProvider>);
  expect(button("First page")).toBeDisabled();
  click("Last page");
  expect(button("Last page")).toBeDisabled();
  expect(screen.getByText("5 / 5")).toBeVisible();
  click("First page");
  expect(screen.getByText("1 / 5")).toBeVisible();
});
