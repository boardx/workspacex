import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { createSurveyQuestion, type SurveyWorkflowQuestion } from "@repo/contracts/survey-question-types";
import { PublicSurveyForm } from "@/components/survey/live/public-survey-form";
import { SurveyTrial } from "@/components/survey/live/survey-trial";
import { mergePageErrors } from "@/lib/survey/question-pages";

const request = vi.hoisted(() => vi.fn());
vi.mock("@/lib/survey-guest-runtime", () => ({ guestAwareSurveyRequest: request }));
beforeEach(() => { request.mockReset(); });

const first = { ...createSurveyQuestion("short", "q1", 1), required: true, title: "公司名称" };
const second = { ...createSurveyQuestion("short", "q2", 2), required: false, title: "补充意见" };
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const fill = (name: string, value: string) => fireEvent.change(screen.getByLabelText(name), { target: { value } });

function trial(questions: SurveyWorkflowQuestion[]) {
  render(<SurveyTrial device="mobile" questions={questions} onDevice={vi.fn()} onExit={vi.fn()} />);
}

async function respondent(questions = [first, second]) {
  request.mockResolvedValueOnce({ id: "survey", version: 1, title: "企业调研", questions });
  await act(async () => { render(<PublicSurveyForm token="token" />); });
}

it("keeps the last edited item when switching layout and supports required jumps in both directions", async () => {
  await respondent();
  fill(second.title, "保留内容");
  click("逐题填写");
  expect(screen.getByText("第 2 题 / 共 2 题")).toBeVisible();
  expect(screen.getByLabelText("题目目录")).toHaveValue("1");
  expect(screen.getByRole("option", { name: /Q2.*补充意见.*✓/ })).toBeInTheDocument();
  click("还剩 1 道必答题");
  await waitFor(() => expect(screen.getByLabelText(first.title)).toHaveFocus());
  fill(first.title, "示例");
  click("返回第 2 题");
  expect(screen.getByLabelText(second.title)).toHaveValue("保留内容");
  click("整页填写");
  click("清除回答");
  expect(screen.getByLabelText(second.title)).toHaveValue("");
  expect(screen.getByLabelText(first.title)).toHaveValue("示例");
  expect(request).toHaveBeenCalledTimes(1);
});

it("preserves unresolved page errors but drops skipped questions and corrected entries", () => {
  const errors = { q1: ["missing"], q2: ["invalid"], hidden: ["old"] };
  expect(mergePageErrors([first, second], [second], errors, {})).toEqual({ q1: ["missing"] });
  expect(mergePageErrors([second], [second], errors, { q2: ["new"] })).toEqual({ q2: ["new"] });
});

it("focuses server failures and safely retries without erasing the form", async () => {
  await respondent();
  request.mockRejectedValueOnce(new Error("暂时无法提交")).mockResolvedValueOnce({ accepted: true });
  fill(first.title, "保留");
  click("提交答卷");
  await waitFor(() => expect(screen.getByRole("alert")).toHaveFocus());
  expect(screen.getByLabelText(first.title)).toHaveValue("保留");
  click("提交答卷");
  await waitFor(() => expect(screen.getByRole("status")).toHaveFocus());
  expect(request.mock.calls[1]![1].body).toEqual(request.mock.calls[2]![1].body);
});

it("excludes instructions and material placeholders from trial progress and returns to the edited question", () => {
  const email = { ...createSurveyQuestion("email", "email", 2), title: "电子信箱" };
  trial([createSurveyQuestion("description", "intro", 1), email, second, createSurveyQuestion("file", "file", 4)]);
  const progress = screen.getByRole("progressbar", { name: "填写进度" });
  expect(progress).toHaveAttribute("aria-valuemax", "2");
  fill(email.title, "invalid");
  expect(progress).toHaveAttribute("aria-valuenow", "0");
  fill(email.title, "team@example.com");
  expect(progress).toHaveAttribute("aria-valuenow", "1");
  fireEvent.click(screen.getByText("试填路径"));
  click("定位第 2 题，补充意见");
  expect(document.getElementById("answer-q2")).toHaveFocus();
  fill(second.title, "待修改");
  click("逐题填写");
  expect(screen.getByLabelText(second.title)).toHaveValue("待修改");
  expect(request).not.toHaveBeenCalled();
});

it("jumps to an unanswered required item in a trial and only exits through the edit action", () => {
  const exit = vi.fn();
  render(<SurveyTrial device="mobile" singleStep questions={[first, second]} onDevice={vi.fn()} onExit={exit} />);
  click("定位第 2 题，补充意见");
  fill(second.title, "保留补充意见");
  click("还剩 1 道必答题");
  expect(screen.getByRole("group", { name: first.title }).contains(document.activeElement)).toBe(true);
  const jump = screen.getByRole("button", { name: "定位第 1 题，公司名称" });
  expect(jump).toHaveAccessibleDescription("必答");
  fill(first.title, "已补填");
  expect(jump).toHaveAccessibleDescription("必答 · 已答");
  expect(screen.queryByRole("button", { name: /还剩.*必答题/ })).toBeNull();
  click("定位第 2 题，补充意见");
  expect(screen.getByLabelText(second.title)).toHaveValue("保留补充意见");
  expect(exit).not.toHaveBeenCalled();
  click("返回设计并编辑公司名称");
  expect(exit).toHaveBeenCalledWith(first.id);
  expect(request).not.toHaveBeenCalled();
});

it("can edit an omitted trial answer from the receipt without clearing prior answers or posting", () => {
  trial([first, second]);
  fill(first.title, "保留");
  click("完成试填");
  expect(screen.getByText("未填写")).toBeVisible();
  click("修改回答，补充意见");
  expect(document.getElementById("answer-q2")).toHaveFocus();
  fill(second.title, "补填");
  click("完成试填");
  expect(screen.getByText("保留")).toBeVisible();
  expect(screen.getByText("补填")).toBeVisible();
  expect(request).not.toHaveBeenCalled();
});

it("respects cancellation before restarting a grouped trial and can clear individual answers", () => {
  trial([first, second]);
  const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
  try {
    fill(first.title, "内容");
    click("重新试填");
    expect(screen.getByLabelText(first.title)).toHaveValue("内容");
    click("清除回答");
    expect(screen.getByLabelText(first.title)).toHaveValue("");
    fill(first.title, "新的内容");
    click("重新试填");
    expect(screen.getByLabelText(first.title)).toHaveValue("");
  } finally {
    confirm.mockRestore();
  }
});

it("focuses the exact invalid field during a trial", () => {
  const q = { ...createSurveyQuestion("multiple_text", "contact", 1), required: true };
  trial([q]);
  click("完成试填");
  expect(document.getElementById(`answer-contact-${q.config!.fields![0]!.id}`)).toHaveFocus();
});
