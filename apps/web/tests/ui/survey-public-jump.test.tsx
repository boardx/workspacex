import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import type { SurveyWorkflowQuestion as Question } from "@repo/contracts/survey-question-types";
import { PublicSurveyForm } from "@/components/survey/live/public-survey-form";
import { I18nProvider } from "@/lib/i18n/provider";

const request = vi.hoisted(() => vi.fn());
vi.mock("@/lib/survey-guest-runtime", () => ({ guestAwareSurveyRequest: request }));

const single: Question = { id: "s", chapterId: "a", order: 1, type: "single", title: "渠道", required: true,
  options: ["门店", "线上"], config: { optionIds: ["store", "web"] } };
const multi: Question = { ...single, type: "multi", id: "m", order: 2, title: "用途", required: false,
  options: ["自用", "礼品"], config: { optionIds: ["self", "gift"] } };
const rating: Question = { ...single, id: "r", order: 3, type: "rating", title: "满意度", options: [], config: {} };
const text: Question = { ...single, id: "t", order: 4, type: "open", title: "建议", required: false, options: [], config: {} };
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const change = (node: HTMLElement, value: string) => fireEvent.change(node, { target: { value } });
const directory = () => screen.getByRole("combobox", { name: "题目目录" });

async function show(questions = [single, multi, rating, text], locale: "zh-CN" | "en" = "zh-CN") {
  request.mockReset().mockResolvedValueOnce({ title: "调研", questions, version: 1 }).mockResolvedValueOnce({});
  await act(async () => {
    render(<I18nProvider initialLocale={locale}><PublicSurveyForm token="jump" /></I18nProvider>);
  });
}

it("jumps to the chosen option or star, including repeat visits from the collapsed directory", async () => {
  await show();
  const online = screen.getByRole("radio", { name: "线上" });
  const star = screen.getByRole("radio", { name: "4 星" });
  fireEvent.click(online);
  fireEvent.click(star);
  for (const [id, node] of [["s", online], ["r", star], ["s", online]] as const) {
    change(directory(), id);
    await waitFor(() => expect(node).toHaveFocus());
    expect(directory()).toHaveValue("");
  }
  expect(request).toHaveBeenCalledTimes(1);
});

it("cycles through visible flags only and excludes skipped follow-ups from the directory", async () => {
  await show([single, multi, rating, { ...text, config: { visibleWhen: [{ questionId: "s", operator: "equals", value: "web" }] } }]);
  fireEvent.click(screen.getByRole("radio", { name: "线上" }));
  click("标记第 2 题");
  click("标记第 4 题");
  click("下一处标记（2）");
  const box = screen.getByRole("checkbox", { name: "自用" });
  await waitFor(() => expect(box).toHaveFocus());
  click("下一处标记（2）");
  await waitFor(() => expect(screen.getByLabelText("建议")).toHaveFocus());
  click("下一处标记（2）");
  await waitFor(() => expect(box).toHaveFocus());
  fireEvent.click(screen.getByRole("radio", { name: "门店" }));
  expect(directory()).not.toHaveTextContent("建议");
  expect(screen.getByRole("button", { name: "下一处标记（1）" })).toBeVisible();
  expect(request).toHaveBeenCalledTimes(1);
});

it("starts single-question mode at the newly flagged question without losing earlier answers", async () => {
  await show();
  fireEvent.click(screen.getByRole("radio", { name: "线上" }));
  click("标记第 4 题");
  click("逐题填写");
  expect(screen.getByLabelText("建议")).toBeVisible();
  expect(screen.getByRole("button", { name: "取消标记第 4 题" })).toHaveAttribute("aria-pressed", "true");
  click("取消标记第 4 题");
  expect(screen.queryByRole("button", { name: /下一处标记/ })).toBeNull();
  click("整页填写");
  expect(screen.getByRole("radio", { name: "线上" })).toBeChecked();
  expect(directory()).not.toHaveTextContent("已标记");
  expect(request).toHaveBeenCalledTimes(1);
});

it("keeps flag and validation state in both directories, dropping only the resolved warning", async () => {
  await show();
  click("标记第 1 题");
  click("提交答卷");
  expect(directory()).toHaveTextContent(/渠道.*已标记.*请检查/);
  click("逐题填写");
  expect(within(directory()).getByRole("option", { name: /Q1/ })).toHaveTextContent(/已标记.*请检查/);
  fireEvent.click(screen.getByRole("radio", { name: "门店" }));
  const option = within(directory()).getByRole("option", { name: /Q1/ });
  expect(option).toHaveTextContent(/✓.*已标记/);
  expect(option).not.toHaveTextContent("请检查");
  expect(request).toHaveBeenCalledTimes(1);
});

it("restores cleared choices locally and submits only the original option identifiers", async () => {
  await show([multi, text]);
  const gift = screen.getByRole("checkbox", { name: "礼品" });
  fireEvent.click(gift);
  click("清除回答");
  expect(gift).not.toBeChecked();
  click("撤销清除");
  await waitFor(() => expect(gift).toHaveFocus());
  expect(gift).toBeChecked();
  expect(request).toHaveBeenCalledTimes(1);
  await act(async () => { click("提交答卷"); });
  expect(request.mock.calls[1]![1].body.answers).toEqual([{ questionId: "m", value: ["gift"] }]);
});

it("replays the identical visible answer sequence after a lost receipt and undo", async () => {
  await show([single, multi, text, {
    ...text, id: "hidden", title: "线上体验", order: 5,
    config: { visibleWhen: [{ questionId: "s", operator: "equals", value: "web" }] },
  }, { ...text, id: "untouched", title: "其他", order: 6 }]);
  request.mockReset().mockRejectedValueOnce(new Error("network")).mockResolvedValueOnce({ replayed: true });
  fireEvent.click(screen.getByRole("radio", { name: "线上" }));
  change(screen.getByLabelText("线上体验"), "不应提交");
  fireEvent.click(screen.getByRole("checkbox", { name: "礼品" }));
  change(screen.getByLabelText("建议"), "保留内容");
  fireEvent.click(screen.getByRole("radio", { name: "门店" }));
  await act(async () => { click("提交答卷"); });
  const first = request.mock.calls[0]![1].body;
  expect(first.answers).toEqual([
    { questionId: "s", value: "store" },
    { questionId: "m", value: ["gift"] },
    { questionId: "t", value: "保留内容" },
  ]);
  fireEvent.click(screen.getAllByRole("button", { name: "清除回答" })[0]!);
  click("撤销清除");
  await waitFor(() => expect(screen.getByRole("checkbox", { name: "礼品" })).toHaveFocus());
  await act(async () => { click("提交答卷"); });
  expect(request.mock.calls[1]![1].body).toEqual(first);
  expect(screen.getByRole("status")).toHaveTextContent("本次重试未重复计入");
});

it("discards undo when replacing an answer or leaving the question", async () => {
  await show([text, rating], "en");
  const input = screen.getByLabelText("建议");
  change(input, "初稿");
  click("Clear answer");
  change(input, "定稿");
  expect(screen.queryByText("Undo clear")).toBeNull();
  click("Clear answer");
  expect(screen.getByText("Undo clear")).toBeVisible();
  change(screen.getByRole("combobox", { name: "Question directory" }), "r");
  expect(screen.queryByText("Undo clear")).toBeNull();
  expect(input).toHaveValue("");
});
