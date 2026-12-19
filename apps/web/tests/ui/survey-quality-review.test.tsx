import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import type { SurveyResponse, SurveyWorkflowQuestion } from "@repo/contracts/survey";
import { LiveResponseList } from "@/components/survey/live/response-list";
import { surveyResponseCsv } from "@/lib/survey/response-csv";
import { I18nProvider } from "@/lib/i18n/provider";

const gate: SurveyWorkflowQuestion = {
  id: "decision", title: "是否使用过", chapterId: "c", order: 1, type: "single", required: true,
  options: ["是", "否"], config: { optionIds: ["yes", "no"] },
};
const detail: SurveyWorkflowQuestion = {
  ...gate, id: "detail", title: "改进建议", type: "open", order: 2, options: [],
  config: { visibleWhen: [{ questionId: gate.id, operator: "equals", value: "yes" }] },
};
const fields = [gate, detail];
const timestamp = "2026-12-15T04:00:00Z";
const row = (id: string, choice: string, note?: string): SurveyResponse => ({
  id, role: "internal", companySize: "1-10", quality: "normal", submittedAt: timestamp, durationSeconds: 15,
  answers: [{ questionId: gate.id, value: choice }, ...(note ? [{ questionId: detail.id, value: note }] : [])],
});
const pending = row("incomplete", "yes");
const skipped = row("skip", "no", "禁止显示");
const complete = row("good", "yes", "优化同步");
const duplicate = row("repeat", "no");
duplicate.answers.push({ questionId: gate.id, value: "yes" });
const responses = [skipped, pending, complete, duplicate, row("bad", "obsolete")];
const props = { responses, questions: fields, busy: false, onReview: vi.fn() };
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const set = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const inspect = (index: number) => fireEvent.click(screen.getAllByRole("button", { name: "查看完整答卷" })[index]!);
const details = () => within(screen.getByRole("region", { name: "答卷详情" }));
const selected = () => screen.queryAllByRole("checkbox", { name: /^选择答卷 / }).map(node => node.getAttribute("aria-label")!.slice(5));

it("uses only eligible questions in completion and never counts skipped residue", () => {
  render(<LiveResponseList {...props} />);
  inspect(0);
  expect(details().getByText(/有效作答 1 \/ 1/)).toHaveTextContent("100%");
  expect(details().queryByText("禁止显示")).toBeNull();
  click("下一条答卷");
  expect(details().getByText(/有效作答 1 \/ 2/)).toHaveTextContent("50%");
});

it("finds missing mandatory answers while leaving skipped, invalid and optional items separate", () => {
  render(<LiveResponseList {...props} />);
  click("筛选与排序");
  set("核验条件", "required");
  expect(selected()).toEqual(["incomplete"]);
  inspect(0);
  fireEvent.click(details().getByRole("button", { name: "只看待核验题目" }));
  expect(details().getByText("必答未填")).toBeVisible();
  expect(details().queryByText(/是否使用过/)).toBeNull();
});

it("separates duplicate fields and invalid choices without disclosing duplicate raw values", () => {
  render(<LiveResponseList {...props} />);
  click("筛选与排序");
  set("核验条件", "invalid");
  expect(selected()).toEqual(["repeat", "bad"]);
  inspect(0);
  expect(details().getByText("答案重复")).toBeVisible();
  click("下一条答卷");
  expect(details().getByText("答案格式异常")).toBeVisible();
});

it("sorts by completion and fails closed for invalid percentages before export", () => {
  render(<LiveResponseList {...props} responses={[skipped, pending, complete]} />);
  click("筛选与排序");
  set("答卷排序", "leastComplete");
  expect(selected()).toEqual(["incomplete", "skip", "good"]);
  set("最高完成度（%）", "50");
  expect(selected()).toEqual(["incomplete"]);
  set("最高完成度（%）", "101");
  expect(screen.getByRole("button", { name: "导出 CSV" })).toBeDisabled();
  click("重置筛选与排序");
  expect(selected()).toHaveLength(3);
});

it("finds skipped, missing and answered branches on a specific question, ignoring hidden text", () => {
  render(<LiveResponseList {...props} />);
  click("筛选与排序");
  set("核验题目", "detail");
  set("题目作答状态", "skipped");
  expect(selected()).toContain("skip");
  set("题目作答状态", "missing");
  expect(selected()).toEqual(["incomplete"]);
  set("题目作答状态", "answered");
  expect(selected()).toEqual(["good"]);
});

it("finds material questions only when visible and populated", () => {
  const file = { ...detail, type: "file" as const };
  const rows = [row("one", "yes"), row("two", "no"), row("three", "yes")];
  rows.slice(0, 2).forEach(r => r.answers.push({ questionId: detail.id, value: ["file-a"] }));
  render(<LiveResponseList {...props} questions={[gate, file]} responses={rows} />);
  click("筛选与排序");
  set("核验条件", "material");
  expect(selected()).toEqual(["one"]);
});

it("searches earlier exclusion reasons even after reinstatement without matching actor identities", () => {
  const prior: SurveyResponse = { ...complete, analysisHistory: [
    { analysis: "excluded", reason: "抽查样本", actor: "operator", changedAt: timestamp },
    { analysis: "included", actor: "operator", changedAt: timestamp },
  ] };
  render(<LiveResponseList {...props} responses={[skipped, prior]} />);
  click("筛选与排序");
  set("检索排除原因", "抽查");
  expect(selected()).toEqual(["good"]);
  set("检索排除原因", "operator");
  expect(selected()).toHaveLength(0);
});

it("narrows long response details by question title without renumbering or leaking state", () => {
  render(<LiveResponseList {...props} />);
  inspect(2);
  set("在答卷内查找题目", "改进");
  expect(details().getByText("2. 改进建议")).toBeVisible();
  expect(details().queryByText(/是否使用过/)).toBeNull();
  click("上一条答卷");
  expect(details().getByText(/是否使用过/)).toBeVisible();
});

it("advances to pending responses across pages without changing review state or visiting exclusions", () => {
  const list = Array.from({ length: 12 }, (_, i) => row("r-" + i, "no"));
  for (const i of [1, 10, 11]) list[i]!.quality = "review";
  list[1]!.analysis = "excluded";
  render(<LiveResponseList {...props} responses={list} />);
  inspect(0);
  click("下一份待复核");
  expect(details().getByText(/r-10/)).toBeVisible();
  click("下一份待复核");
  expect(details().getByText(/r-11/)).toBeVisible();
  expect(props.onReview).not.toHaveBeenCalled();
});

it("exports optional per-response audit counts without exposing reasons or skipped content", () => {
  const source: SurveyResponse = { ...skipped, analysis: "excluded", exclusionReason: "private-reason" };
  const options = { wide: false, audit: true, questionIds: [] };
  const csv = surveyResponseCsv([source, pending], fields, "anonymous", options);
  expect(csv).toContain('"eligible","answered","missing_required","invalid","skipped","completion_pct"');
  expect(csv).toContain('"1","1","0","0","1","100"');
  expect(csv).toContain('"2","1","1","0","0","50"');
  expect(csv).not.toMatch(/private-reason|禁止显示/);
  expect(surveyResponseCsv([source], fields, "anonymous")).not.toContain("completion_pct");
  render(<I18nProvider initialLocale="en"><LiveResponseList {...props} /></I18nProvider>);
  fireEvent.click(screen.getByRole("button", { name: /CSV settings/i }));
  expect(screen.getByRole("checkbox", { name: "Include quality counts" })).not.toBeChecked();
});

it("searches visible formatted answers by question number without revealing hidden branch values or file IDs", () => {
  const file: SurveyWorkflowQuestion = { ...detail, id: "file", type: "file", title: "附件", order: 3, config: {} };
  const sample = { ...skipped, answers: [...skipped.answers, { questionId: file.id, value: ["private-upload-id"] }] };
  render(<LiveResponseList {...props} questions={[...fields, file]} responses={[sample]} />);
  inspect(0);
  const search = (value: string) => set("在答卷内查找题目", value);
  search("Ｑ０１ 否");
  expect(details().getByText("匹配 1 / 3 题")).toBeVisible();
  for (const term of ["禁止显示", "private-upload-id", "Q2 是否使用过"]) {
    search(term);
    expect(details().getByText("没有符合条件的题目")).toBeVisible();
  }
  click("清除题目搜索");
  expect(details().getByLabelText("在答卷内查找题目")).toHaveFocus();
  expect(details().getByText(/改进建议/)).toBeVisible();
});
