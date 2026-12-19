import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import type { SurveyWorkflowQuestion as Question } from "@repo/contracts/survey-question-types";
import { PublicSurveyForm } from "@/components/survey/live/public-survey-form";
import { I18nProvider } from "@/lib/i18n/provider";
import { surveyRuntimeMessages } from "@/lib/survey/runtime-error-copy";

const request = vi.hoisted(() => vi.fn());
vi.mock("@/lib/survey-guest-runtime", () => ({ guestAwareSurveyRequest: request }));

const entry: Question = { id: "private-question", title: "建议", chapterId: "c", order: 1, type: "short", required: true, options: [] };
const questions: Question[] = [
  { ...entry, id: "intro", type: "description", required: false, title: "说明" },
  entry,
  { ...entry, id: "optional", type: "short", required: false, title: "备注", order: 2 },
  { ...entry, id: "hidden", required: false, title: "追问", order: 3,
    config: { visibleWhen: [{ questionId: entry.id, operator: "equals", value: "展开" }] } },
];

async function show(alreadySubmitted = false, successMessageMarkdown = "**感谢反馈**") {
  request.mockReset().mockResolvedValueOnce({ title: "公开调查", version: 1, questions, alreadySubmitted, successMessageMarkdown });
  await act(async () => {
    render(<I18nProvider initialLocale="zh-CN"><PublicSurveyForm token="private-token" /></I18nProvider>);
  });
}
async function submit() {
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "提交答卷" })); });
}
const answer = (value: string) => fireEvent.change(screen.getByLabelText("建议"), { target: { value } });

it("keeps a confirmation heading alongside custom Markdown and only counts visible questions", async () => {
  await show();
  request.mockResolvedValueOnce({ responseId: "private-response", replayed: false });
  answer("展开");
  fireEvent.change(screen.getByLabelText("追问"), { target: { value: "private-follow-up" } });
  answer("private-answer");
  await submit();
  const status = screen.getByRole("status");
  expect(status).toHaveFocus();
  expect(within(status).getByRole("heading", { name: "答卷已提交" })).toBeVisible();
  expect(status).toHaveTextContent("本次已答 1 题 · 跳过 1 道选答题");
  expect(status.querySelector("strong")).toHaveTextContent("感谢反馈");
  expect(status).not.toHaveTextContent(/重复计入|private-/);
  expect(status).not.toHaveTextContent(request.mock.calls[1]![1].body.submissionId);
});

it("retains the original answers and retry payload when the network drops, then explains replay", async () => {
  await show();
  request.mockRejectedValueOnce(new Error(surveyRuntimeMessages.network))
    .mockResolvedValueOnce({ responseId: "private-response", replayed: true });
  answer("private-answer");
  await submit();
  const alert = screen.getByRole("alert");
  expect(alert).toHaveFocus();
  expect(alert).toHaveTextContent("回答仍保留在本页");
  expect(alert).toHaveTextContent("网络恢复后可再次提交");
  fireEvent.change(screen.getByTestId("language-switcher"), { target: { value: "en" } });
  expect(alert).toHaveTextContent("Submit again when you reconnect.");
  fireEvent.change(screen.getByTestId("language-switcher"), { target: { value: "zh-CN" } });
  expect(screen.getByLabelText("建议")).toHaveValue("private-answer");
  expect(request).toHaveBeenCalledTimes(2);
  await submit();
  expect(request.mock.calls[2]![1].body).toEqual(request.mock.calls[1]![1].body);
  const status = screen.getByRole("status");
  expect(status).toHaveTextContent("已收到原答卷，本次重试未重复计入");
  fireEvent.change(screen.getByTestId("language-switcher"), { target: { value: "en" } });
  expect(status).toHaveTextContent("This retry was not counted twice.");
  expect(status).toHaveTextContent("Answered 1 · Optional questions skipped 1");
  expect(status).not.toHaveTextContent("private-");
  expect(request).toHaveBeenCalledTimes(3);
});

it("does not invent counts or a retry when a browser-limited survey opens after submission", async () => {
  await show(true);
  const status = screen.getByRole("status");
  expect(status).toHaveTextContent("此浏览器已提交过答卷");
  expect(status).not.toHaveTextContent(/本次已答|跳过|重试/);
  expect(screen.queryByRole("button", { name: "提交答卷" })).toBeNull();
  expect(request).toHaveBeenCalledTimes(1);
});

it("retains long Markdown content in the constrained receipt without accepting arbitrary HTML", async () => {
  const long = "a".repeat(320);
  await show(true, [
    `[${long}](https://example.com)`, "~~~\n" + long + "\n~~~",
    "![示例图](https://example.com/image.png)", "<script>bad()</script>",
  ].join("\n\n"));
  const status = screen.getByRole("status");
  expect(within(status).getByRole("link")).toHaveTextContent(long);
  expect(status.querySelector("pre code")).toHaveTextContent(long);
  expect(within(status).getByRole("img", { name: "示例图" })).toBeVisible();
  expect(status.querySelector("script")).toBeNull();
  expect(status.querySelector(".chat-markdown")).toHaveClass("[overflow-wrap:anywhere]", "[&_pre]:whitespace-pre-wrap", "[&_img]:max-w-full");
});
