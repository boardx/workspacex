import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CreateSurveyDialog } from "@/components/survey/live/create-survey-dialog";
import { SurveyTemplateDialog } from "@/components/survey/live/survey-template-picker";
import { I18nProvider } from "@/lib/i18n/provider";

const request = vi.hoisted(() => vi.fn());
vi.mock("@/lib/survey/runtime-client", async original => ({
  ...await original<typeof import("@/lib/survey/runtime-client")>(), surveyRequest: request,
}));

const payment = {
  id: "pay", chapterId: "购买", order: 1, type: "single", required: true,
  title: "本次如何结账？", options: ["现金", "扫码"], config: { preset: "payment" },
};
const followUp = {
  ...payment, id: "follow", order: 2, title: "收银台等待多久？", type: "open", options: [],
  config: { visibleWhen: [{ questionId: "pay", operator: "equals", value: "现金" }] },
};
const sample = {
  id: "retail", kind: "question", title: "北区结账体验", description: "购买流程", version: 1,
  updatedAt: "2026-12-01T00:00:00Z", questions: [payment, followUp],
  template: { id: "report", title: "零售周报", sections: [{ id: "sales", title: "交易结构", blocks: [] }] },
};
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const search = () => screen.getByRole("searchbox");
const type = (value: string) => fireEvent.change(search(), { target: { value } });

beforeEach(() => {
  request.mockReset().mockResolvedValue([sample, { ...sample, id: "south", title: "南区结账体验", questions: [payment] }]);
});
afterEach(cleanup);

it("clears a nonempty template search before dismissing the creation dialog and ignores IME keys", async () => {
  const close = vi.fn();
  render(<CreateSurveyDialog open onCreated={vi.fn()} onOpenChange={close}/>);
  fireEvent.change(screen.getByLabelText("问卷名称"), { target: { value: "已输入标题" } });
  fireEvent.click(screen.getByRole("radio", { name: /从模板创建/ }));
  await screen.findByRole("option", { name: sample.title });
  type("北区");
  search().focus();
  fireEvent.keyDown(search(), { key: "Escape", isComposing: true });
  expect(search()).toHaveValue("北区");
  fireEvent.keyDown(search(), { key: "Escape" });
  expect(search()).toHaveValue("");
  expect(close).not.toHaveBeenCalled();
  expect(screen.getByLabelText("问卷名称")).toHaveValue("已输入标题");
  fireEvent.keyDown(search(), { key: "Escape" });
  expect(close).toHaveBeenCalledWith(false);
});

it("finds an attached report and section across fields, resets scroll and opens the first result from search", async () => {
  render(<SurveyTemplateDialog open onApply={vi.fn()} onOpenChange={vi.fn()}/>);
  await screen.findByRole("option", { name: sample.title });
  const list = button(/北区结账体验/).parentElement!;
  list.scrollTop = 90;
  type("零售周报 交易结构 支付方式");
  expect(list.scrollTop).toBe(0);
  expect(screen.getByRole("status")).toHaveTextContent("共 2 个模板");
  expect(search()).toHaveAccessibleDescription(/单个结果按回车选择/);
  fireEvent.keyDown(search(), { key: "ArrowDown" });
  expect(button(/北区结账体验/)).toHaveFocus();
  fireEvent.click(button(/北区结账体验/));
  const preview = screen.getByRole("region", { name: "模板预览" });
  expect(within(preview).getByText("支付方式")).toBeVisible();
});

it("navigates the filtered template cards and returns to search without changing the selection", async () => {
  render(<SurveyTemplateDialog open onApply={vi.fn()} onOpenChange={vi.fn()}/>);
  await screen.findByRole("option", { name: sample.title });
  type("区结账体验");
  const first = button(/北区结账体验/);
  const last = button(/南区结账体验/);
  search().focus();
  fireEvent.keyDown(search(), { key: "ArrowDown" });
  expect(first).toHaveFocus();
  fireEvent.keyDown(first, { key: "End" });
  expect(last).toHaveFocus();
  fireEvent.keyDown(last, { key: "Home" });
  expect(first).toHaveFocus();
  fireEvent.keyDown(first, { key: "ArrowDown" });
  expect(last).toHaveFocus();
  fireEvent.keyDown(last, { key: "ArrowUp" });
  expect(first).toHaveFocus();
  fireEvent.keyDown(first, { key: "ArrowUp" });
  expect(search()).toHaveFocus();
  expect(search()).toHaveValue("区结账体验");
  expect(screen.getByRole("combobox")).toHaveValue("");
});

it("filters conditional templates, drops hidden selections, and clears the logic filter via empty results", async () => {
  render(<I18nProvider initialLocale="en"><SurveyTemplateDialog open onApply={vi.fn()} onOpenChange={vi.fn()}/></I18nProvider>);
  await screen.findByRole("option", { name: sample.title });
  fireEvent.click(button(/My templates/));
  fireEvent.click(button(/南区结账体验/));
  const filter = screen.getByRole("checkbox", { name: "With logic" });
  fireEvent.click(filter);
  expect(screen.getByRole("status")).toHaveTextContent("1 template");
  expect(screen.getByRole("combobox")).toHaveValue("");
  expect(button("Use template")).toBeDisabled();
  type("南区");
  fireEvent.click(button("Clear search"));
  expect(filter).not.toBeChecked();
  expect(search()).toHaveFocus();
  expect(button(/南区结账体验/)).toBeVisible();
  expect(request).toHaveBeenCalledTimes(1);
});
