import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import {
  createSurveyQuestion,
  surveyChoices,
  validateSurveyAnswer,
  validateSurveyQuestion,
  type SurveyQuestionPreset,
} from "@repo/contracts/survey-question-types";
import { parseSurveyDesignMarkdown, serializeSurveyDesignMarkdown } from "@repo/contracts/survey-source";
import { SurveyDraftInputSchema } from "@repo/contracts/survey-runtime";
import { SurveyTrial } from "@/components/survey/live/survey-trial";
import { PublicSurveyForm } from "@/components/survey/live/public-survey-form";
import { SurveyQuestionRenderer } from "@/components/survey/live/question-renderer";
import { translate } from "@/lib/i18n/messages";
import { displaySurveyAnswerMessage } from "@/lib/survey/display-answer-message";
import { createDisplaySurveyQuestion, surveyQuestionTypeLabel } from "@/lib/survey/question-display";
import { surveyQuestionPages } from "@/lib/survey/question-pages";

const request = vi.hoisted(() => vi.fn());
vi.mock("@/lib/survey-guest-runtime", () => ({ guestAwareSurveyRequest: request }));
beforeEach(() => { request.mockReset(); });

function preset(type: SurveyQuestionPreset, order = 1, locale: "zh-CN" | "en" = "zh-CN") {
  return createDisplaySurveyQuestion(type, type, order, locale, (key, params) => translate(locale, key, params));
}
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const fill = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

it("retains preset semantics, stable option IDs and layout through the draft and Markdown contracts", () => {
  const payment = preset("payment", 4);
  payment.config!.optionColumns = 2;
  const questions = [preset("amount"), preset("percentage", 2), preset("url", 3), payment];
  const draft = SurveyDraftInputSchema.parse({
    title: "消费调研", questions, template: { id: "report", title: "报告", sections: [] },
  });
  const parsed = parseSurveyDesignMarkdown(serializeSurveyDesignMarkdown(draft));
  expect(parsed.ok && parsed.draft.questions).toEqual(questions);
  expect(questions.map(q => q.type)).toEqual(["number", "number", "short", "single"]);
  expect(questions.flatMap(validateSurveyQuestion)).toEqual([]);
  expect(validateSurveyQuestion({ ...payment, type: "number" })).toContain("题目配置格式不正确");
  expect(validateSurveyQuestion({ ...questions[1]!, config: { preset: "percentage", max: 101 } })).toHaveLength(1);
  expect(validateSurveyQuestion({ ...questions[0]!, config: { preset: "amount", min: -1 } })).toHaveLength(1);
  expect(surveyQuestionTypeLabel("payment", key => translate("en", key))).toBe("Payment method");
  expect(preset("payment", 1, "en").options).toEqual(["WeChat Pay", "Alipay", "Bank card", "Cash", "Other"]);
  expect(validateSurveyAnswer(payment, "payment-option-1")).toEqual([]);
  expect(validateSurveyAnswer(payment, "not-a-method")).toHaveLength(1);
});

it.each([
  ["amount", ["0", "12.50", "150"], ["0.123", "-1", "1e2", "元"], "Enter a non-negative amount with up to two decimal places."],
  ["percentage", ["0", "0.005", "100"], ["100.01", "-0.1", "abc"], "Enter a percentage between 0 and 100."],
  ["url", ["https://example.com/商品", "http://example.org/?x=1"], ["https://", "https://a b", "example.com", "javascript:void(0)"], "Enter a valid URL beginning with http:// or https://."],
] as const)("shares %s validation across trial and submission, including after limits are cleared", (type, valid, invalid, en) => {
  const q = preset(type);
  q.config = { preset: type };
  valid.forEach(value => expect(validateSurveyAnswer(q, value)).toEqual([]));
  invalid.forEach(value => {
    const errors = validateSurveyAnswer(q, value);
    expect(errors).toHaveLength(1);
    expect(displaySurveyAnswerMessage(q, errors[0]!, (key, params) => translate("en", key, params))).toBe(en);
  });
  expect(validateSurveyAnswer(q, undefined)).toEqual(["请完成必答题"]);
  expect(validateSurveyAnswer({ ...q, required: false }, undefined)).toEqual([]);
});

it("keeps description text with its question and respects authored page breaks in focused mode", () => {
  const intro = createSurveyQuestion("description", "intro", 1);
  const price = preset("amount", 2);
  const tail = createSurveyQuestion("description", "tail", 3);
  const split = createSurveyQuestion("page_break", "split", 4);
  const pay = preset("payment", 5);
  const url = preset("url", 6);
  expect(surveyQuestionPages([intro, price, tail, split, pay, url], true)).toEqual([[intro, price, tail], [pay], [url]]);
});

it("uses the visible route for trial navigation, restoring earlier answers and excluding skipped answers on completion", () => {
  const pay = preset("payment");
  const amount = preset("amount", 2);
  const url = preset("url", 3);
  pay.config!.jumpTo = [{ optionId: surveyChoices(pay)[0]!.id, targetId: url.id }];
  render(<SurveyTrial singleStep device="mobile" surveyTitle="消费调研" questions={[pay, amount, url]} onDevice={vi.fn()} onExit={vi.fn()} />);
  click("同意并开始填写");
  click("下一题");
  expect(screen.getByText("请完成必答题")).toBeVisible();
  fireEvent.click(screen.getByLabelText("现金"));
  click("下一题");
  fill(amount.title, "12.345");
  click("下一题");
  expect(screen.getByText(/最多保留两位/)).toBeVisible();
  fill(amount.title, "12.34");
  click("上一题");
  expect(screen.getByLabelText("现金")).toBeChecked();
  fireEvent.click(screen.getByLabelText("微信支付"));
  click("下一题");
  expect(screen.getByText("第 3 题 / 共 3 题")).toHaveFocus();
  expect(screen.getByRole("list", { name: "试填路径" })).toHaveTextContent("被第 1 题跳过");
  fill(url.title, "https://example.com");
  click("清除回答");
  expect(screen.getByLabelText(url.title)).toHaveValue("");
  fill(url.title, "https://example.org");
  click("完成试填");
  const receipt = screen.getByRole("region", { name: "试填结果" });
  expect(receipt).toHaveTextContent("微信支付");
  expect(receipt).toHaveTextContent("https://example.org");
  expect(receipt).not.toHaveTextContent("12.34");
  click("重新试填");
  click("同意并开始填写");
  expect(screen.getByLabelText("微信支付")).not.toBeChecked();
  expect(request).not.toHaveBeenCalled();
});

it("blocks invalid public answers and posts only the survey response, with no payment request", async () => {
  const pay = preset("payment");
  const amount = preset("amount", 2);
  const percentage = preset("percentage", 3);
  const url = preset("url", 4);
  request.mockResolvedValueOnce({ id: "s", title: "消费调研", version: 1, questions: [pay, amount, percentage, url] }).mockResolvedValueOnce({});
  await act(async () => { render(<PublicSurveyForm token="guest" />); });
  click("逐题填写");
  expect(screen.getByText(/不会发起支付/)).toBeVisible();
  fireEvent.click(screen.getByLabelText("银行卡"));
  click("下一题");
  expect(screen.getByLabelText(amount.title)).toHaveAttribute("inputmode", "decimal");
  fill(amount.title, "-12");
  click("下一题");
  expect(screen.getByText(/最多保留两位/)).toBeVisible();
  fill(amount.title, "18.80");
  click("整页填写");
  expect(screen.getByLabelText(amount.title)).toHaveValue("18.80");
  fill(percentage.title, "120");
  fill(url.title, "bad");
  click("提交答卷");
  expect(screen.getByText(/之间的百分比/)).toBeVisible();
  expect(screen.getByText(/开头的有效网址/)).toBeVisible();
  expect(request).toHaveBeenCalledTimes(1);
  fill(percentage.title, "50.05");
  fill(url.title, "https://example.com");
  click("提交答卷");
  await waitFor(() => expect(request).toHaveBeenCalledTimes(2));
  expect(request.mock.calls[1]).toMatchObject(["/public/surveys/guest/responses", {
    method: "POST", body: { answers: [
      { questionId: "payment", value: "payment-option-3" },
      { questionId: "amount", value: "18.80" },
      { questionId: "percentage", value: "50.05" },
      { questionId: "url", value: "https://example.com" },
    ] },
  }]);
});

it("keeps matrix stars accessible as separately labelled radio groups", () => {
  const matrix = createSurveyQuestion("matrix_scale", "matrix", 1);
  const onChange = vi.fn();
  render(<SurveyQuestionRenderer question={matrix} onChange={onChange} participant />);
  const row = within(screen.getByRole("group", { name: "项目一 *" }));
  fireEvent.click(row.getByRole("radio", { name: "4" }));
  expect(onChange).toHaveBeenCalledWith({ "matrix-row-1": "matrix-option-4" });
});
