import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { SurveyWorkflowQuestion } from "@repo/contracts/survey-question-types";
import { SURVEY_COLLECTION_DEFAULT_DAYS } from "@repo/contracts/survey-collection-window";
import { PublicSurveyForm } from "@/components/survey/live/public-survey-form";
import { LiveSurveyWorkspace } from "@/components/survey/live/survey-workspace";
import { guestAwareSurveyRequest } from "@/lib/survey-guest-runtime";
import { GUEST_SURVEYS_STORAGE_KEY } from "@/lib/guest-workspace-store";
import type { SurveyRuntime } from "@repo/contracts/survey-runtime";

const request = vi.hoisted(() => vi.fn());
vi.mock("@/lib/survey/runtime-client", async original => ({
  ...await original<typeof import("@/lib/survey/runtime-client")>(), surveyRequest: request,
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));

const field: SurveyWorkflowQuestion = {
  id: "detail", type: "short", title: "主要建议", required: true, order: 1, chapterId: "c", options: [],
};
const email: SurveyWorkflowQuestion = { ...field, id: "email", type: "email", title: "联系地址", order: 2, required: false };
const model: SurveyRuntime = {
  id: "s1", version: 1, status: "draft", title: "产品调研", anonymity: "anonymous",
  questions: [field, email], template: { id: "tpl", title: "分析报告", sections: [] },
  publication: null, report: null, responses: [], updatedAt: new Date().toISOString(),
  answerRevision: 0, reportBasisVersion: null, reportBasisAnswerRevision: null, reportGeneratedAt: null,
};
const published = { ...model, expiresAt: "2098-10-31T11:00:00.000Z" };
const btn = (name: string) => screen.getByRole("button", { name });
async function fill() {
  request.mockResolvedValueOnce(published);
  render(<PublicSurveyForm token="public" />);
  const input = await screen.findByLabelText(field.title);
  fireEvent.change(input, { target: { value: "交付更快" } });
  return input;
}
beforeEach(() => request.mockReset());
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.removeItem(GUEST_SURVEYS_STORAGE_KEY);
});

it("bases quick deadlines on the scheduled start and restores the default window", async () => {
  request.mockResolvedValueOnce(model);
  render(<LiveSurveyWorkspace surveyId="s1" initialStep="publish" />);
  fireEvent.change(await screen.findByLabelText("开始时间"), { target: { value: "2098-02-01T09:00" } });
  fireEvent.click(btn("7 天"));
  expect(screen.getByLabelText("截止时间")).toHaveValue("2098-02-08T09:00");
  fireEvent.click(btn("恢复默认"));
  expect(screen.getByLabelText("截止时间")).toHaveValue("");
  expect(screen.getByText(/预计截止/)).toHaveTextContent(new Date("2098-03-03T09:00").toLocaleString("zh-CN"));
});

it("guest and server collection windows both run from the planned start, not today", async () => {
  const id = "guest-survey-5rounds";
  localStorage.setItem(GUEST_SURVEYS_STORAGE_KEY, JSON.stringify([{ ...model, id }]));
  const startsAt = "2098-02-01T09:00:00.000Z";
  const value = await guestAwareSurveyRequest<SurveyRuntime>(`/surveys/${id}/publish`, {
    method: "POST", body: { expectedVersion: 1, startsAt },
  });
  expect(Date.parse(value.publication!.expiresAt) - Date.parse(startsAt)).toBe(SURVEY_COLLECTION_DEFAULT_DAYS * 86400000);
  expect(request).not.toHaveBeenCalled();
});

it("flags identifying fields on anonymous surveys for the author and only visible ones for participants", async () => {
  request.mockResolvedValueOnce(model);
  const first = render(<LiveSurveyWorkspace surveyId="s1" initialStep="publish" />);
  expect(await screen.findByText(/可能识别填写人/)).toHaveTextContent(email.title);
  first.unmount();
  await fill();
  expect(screen.getByText(/匿名不代表回答内容会被脱敏/)).toBeVisible();
});

function collection(status: "collecting" | "closed" = "collecting", expiresAt = published.expiresAt) {
  request.mockResolvedValueOnce({ ...model, status, publication: {
    token: "link+token", version: 1, questions: model.questions, status, expiresAt,
  } });
  return render(<LiveSurveyWorkspace surveyId="s1" initialStep="publish" />);
}

it("copies a scoped invitation with the real title, deadline and encoded URL, falling back to manual copy", async () => {
  const writeText = vi.fn().mockRejectedValueOnce(new Error("clipboard denied")).mockResolvedValueOnce(undefined);
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
  try {
    collection();
    fireEvent.click(await screen.findByRole("button", { name: "复制邀请文案" }));
    const text = await screen.findByLabelText("邀请文案");
    expect(text).toHaveFocus();
    const invitation = writeText.mock.calls[0]![0] as string;
    expect(invitation).toContain("产品调研");
    expect(invitation).toContain("/surveys/link%2Btoken");
    expect(invitation).toContain("2098");
    expect(invitation).toContain("匿名");
    expect(text).toHaveValue(invitation);
    fireEvent.click(btn("复制邀请文案"));
    expect(await screen.findByText("邀请文案已复制")).toBeVisible();
  } finally { Reflect.deleteProperty(navigator, "clipboard"); }
});

it.each(["closed", "expired"])("retains the auditable URL without offering invitations after %s", async reason => {
  if (reason === "closed") collection("closed");
  else collection("collecting", "2020-01-01T00:00:00.000Z");
  expect(await screen.findByLabelText("答题链接")).toHaveAttribute("readonly");
  expect(screen.queryByRole("button", { name: "生成二维码" })).toBeNull();
  expect(screen.queryByRole("button", { name: "复制答题链接" })).toBeNull();
  expect(screen.getByText(/仅供核对/)).toBeVisible();
});

it("reviews visible answers locally and returns to the original field without submitting", async () => {
  const input = await fill();
  fireEvent.click(btn("核对答案"));
  const dialog = screen.getByRole("dialog");
  expect(dialog).toHaveTextContent("交付更快");
  expect(dialog).toHaveTextContent("未填写");
  fireEvent.click(within(dialog).getByRole("button", { name: /第 1 题/ }));
  await waitFor(() => expect(input).toHaveFocus());
  expect(request).toHaveBeenCalledTimes(1);
});

it("keeps the participant's private flags across pages and out of the submission", async () => {
  request.mockResolvedValueOnce({ ...published, questions: [field, { ...field, type: "page_break", id: "page" }, email] }).mockResolvedValueOnce({});
  render(<PublicSurveyForm token="public" />);
  fireEvent.change(await screen.findByLabelText(field.title), { target: { value: "观察" } });
  fireEvent.click(btn("标记第 1 题"));
  fireEvent.click(btn("下一页"));
  fireEvent.click(btn("核对答案（1 个标记）"));
  const dialog = screen.getByRole("dialog");
  expect(dialog).toHaveTextContent("已标记");
  fireEvent.click(within(dialog).getByRole("button", { name: /第 1 题/ }));
  await screen.findByLabelText(field.title);
  expect(btn("取消标记第 1 题")).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(btn("下一页"));
  fireEvent.click(btn("提交答卷"));
  await screen.findByText(/提交成功/);
  expect(request.mock.calls[1]![1].body).toEqual({ submissionId: expect.any(String), durationSeconds: expect.any(Number), answers: [{ questionId: "detail", value: "观察" }] });
});

it("holds answers offline and requires explicit submission when reconnected", async () => {
  const input = await fill();
  act(() => { window.dispatchEvent(new Event("offline")); });
  expect(btn("提交答卷")).toBeDisabled();
  fireEvent.submit(input.closest("form")!);
  expect(screen.getByText(/网络已断开/)).toBeVisible();
  act(() => { window.dispatchEvent(new Event("online")); });
  expect(input).toHaveValue("交付更快");
  expect(btn("提交答卷")).toBeEnabled();
  expect(request).toHaveBeenCalledTimes(1);
});

it("warns before abandoning answers and releases the guard only on success", async () => {
  await fill();
  const canLeave = () => window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
  expect(canLeave()).toBe(false);
  request.mockResolvedValueOnce({});
  fireEvent.click(btn("提交答卷"));
  await screen.findByText(/提交成功/);
  expect(canLeave()).toBe(true);
});

it("prevents implicit Enter from a text field without hijacking IME composition", async () => {
  const input = await fill();
  expect(fireEvent.keyDown(input, { key: "Enter" })).toBe(false);
  expect(fireEvent.keyDown(input, { key: "Enter", isComposing: true })).toBe(true);
  expect(request).toHaveBeenCalledTimes(1);
});
