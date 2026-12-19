import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it } from "vitest";
import { createSurveyQuestion, type SurveyResponse } from "@repo/contracts/survey";
import { InsightStudio } from "@/components/survey/insight/studio";
import { I18nProvider } from "@/lib/i18n/provider";

const questions = [{ ...createSurveyQuestion("rating", "r", 1), title: "体验评分" }];
const rows = Array.from({ length: 32 }, (_, i): SurveyResponse => ({
  id: "row-" + i, role: "customer", companySize: "team", quality: "normal", analysis: "included",
  submittedAt: new Date(2026, 11, i < 16 ? 1 : 2, 12).toISOString(), durationSeconds: 60,
  answers: [{ questionId: "r", value: "3" }],
}));
const view = (version = 1, responses = rows, en = false) => (
  <I18nProvider initialLocale={en ? "en" : "zh-CN"}>
    <InsightStudio title="体验研究" questions={questions} responses={responses} batchVersion={version} batchPicker={null}>
      {null}
    </InsightStudio>
  </I18nProvider>
);
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const field = (name: string) => screen.getByRole("textbox", { name });
const change = (name: string, value: string) => fireEvent.change(field(name), { target: { value } });
const close = () => fireEvent.click(screen.getByTestId("dialog-close"));
const dialogButton = (name: string) => within(screen.getByRole("dialog")).getByRole("button", { name });
const switchTo = (name: string) => fireEvent.click(dialogButton(name));
const objective = "研究目标（选填）";

it("restores only the unfinished fields after editing an existing report", () => {
  render(view());
  click("生成图文报告");
  click("生成调查报告");
  click("新建报告");
  change(objective, "核对下一批覆盖率");
  close();
  click("编辑报告");
  change("报告标题", "编辑后标题");
  change("阅读对象", "产品组");
  click("保存修改");
  click("新建报告");
  expect(field("报告标题")).toHaveValue("编辑后标题");
  expect(field("阅读对象")).toHaveValue("产品组");
  expect(field(objective)).toHaveValue("核对下一批覆盖率");
});

it("restores both unfinished briefs on reopen and resets only the active type", () => {
  render(view());
  click("生成图文报告");
  change("报告标题", "研究组初稿");
  change(objective, "人群和渠道");
  switchTo("咨询报告");
  change("阅读对象", "运营管理组");
  change(objective, "渠道预算");
  close();
  click("调查报告");
  expect(field("报告标题")).toHaveValue("研究组初稿");
  expect(field(objective)).toHaveValue("人群和渠道");
  switchTo("咨询报告");
  expect(field("阅读对象")).toHaveValue("运营管理组");
  expect(field(objective)).toHaveValue("渠道预算");
  switchTo("恢复当前类型初始设置");
  expect(field("阅读对象")).toHaveValue("管理层与业务负责人");
  expect(field(objective)).toHaveValue("");
  expect(dialogButton("恢复当前类型初始设置")).toBeDisabled();
  close();
  click("生成图文报告");
  expect(field("报告标题")).toHaveValue("研究组初稿");
  switchTo("咨询报告");
  expect(field(objective)).toHaveValue("");
});

it("keeps the other brief through generation and resets a new draft to its generated values", () => {
  render(view());
  click("咨询报告");
  change(objective, "未生成的咨询目标");
  switchTo("调查报告");
  change("阅读对象", "原受众");
  switchTo("生成调查报告");
  click("新建报告");
  change("阅读对象", "临时受众");
  switchTo("恢复当前类型初始设置");
  expect(field("阅读对象")).toHaveValue("原受众");
  switchTo("咨询报告");
  expect(field(objective)).toHaveValue("未生成的咨询目标");
});

it("scopes unfinished work to the batch, date selection and statistical basis", () => {
  const ui = render(view());
  click("生成图文报告");
  change(objective, "所有日期的研究");
  close();
  const from = (value: string) => fireEvent.change(screen.getByLabelText("起始日期"), { target: { value } });
  from("2026-12-02");
  click("调查报告");
  expect(field(objective)).toHaveValue("");
  change(objective, "仅第二天");
  close();
  from("");
  click("调查报告");
  expect(field(objective)).toHaveValue("所有日期的研究");
  close();
  ui.rerender(view(2));
  click("调查报告");
  expect(field(objective)).toHaveValue("");
  close();
  ui.rerender(view(1, rows.slice(1)));
  click("调查报告");
  expect(field(objective)).toHaveValue("");
  close();
  ui.rerender(view(1, [...rows]));
  click("调查报告");
  expect(field(objective)).toHaveValue("所有日期的研究");
});

it("links whitespace errors to their own input without changing field names", () => {
  render(view());
  click("调查报告");
  change("报告标题", "   ");
  change("阅读对象", "　");
  expect(field("报告标题")).toHaveAccessibleDescription("请填写报告标题。");
  expect(field("阅读对象")).toHaveAccessibleDescription("请填写阅读对象。");
  expect(field("阅读对象")).toHaveAttribute("aria-invalid", "true");
  expect(dialogButton("生成调查报告")).toBeDisabled();
  change("报告标题", "修订版");
  expect(field("报告标题")).not.toHaveAttribute("aria-describedby");
  expect(dialogButton("生成调查报告")).toBeDisabled();
  change("阅读对象", "经理");
  expect(field("阅读对象")).not.toHaveAttribute("aria-invalid");
  expect(dialogButton("生成调查报告")).toBeEnabled();
});

it("exposes remaining capacity only near each field's own limit in English", () => {
  render(view(1, rows, true));
  click("Survey report");
  for (const [name, limit] of [["Report title", 240], ["Audience", 80], ["Research objective (optional)", 240]] as const) {
    change(name, "x".repeat(limit - 21));
    expect(field(name)).not.toHaveAttribute("aria-describedby");
    change(name, "x".repeat(limit - 1));
    expect(field(name)).toHaveAccessibleDescription("1 character left");
    change(name, "x".repeat(limit));
    expect(field(name)).toHaveAccessibleDescription("0 characters left");
  }
  change("Audience", " ");
  expect(field("Audience")).toHaveAccessibleDescription("Enter an audience.");
});
