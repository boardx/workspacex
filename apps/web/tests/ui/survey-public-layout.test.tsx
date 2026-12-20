import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { createSurveyQuestion, type SurveyWorkflowQuestion } from "@repo/contracts/survey-question-types";
import { PublicSurveyForm } from "@/components/survey/live/public-survey-form";
import { getBuiltinSurveyTemplate } from "@/lib/survey/builtin-templates";
import { I18nProvider } from "@/lib/i18n/provider";

const request = vi.hoisted(() => vi.fn());
vi.mock("@/lib/survey-guest-runtime", () => ({ guestAwareSurveyRequest: request }));
const team = getBuiltinSurveyTemplate("builtin-survey-team-health", "question")!;
const legacy: SurveyWorkflowQuestion = {
  ...team.questions[0]!, provenance: undefined,
  options: ["不足3个月", "3–12个月", "1–3年", "3年以上"],
};

async function openForm(questions: SurveyWorkflowQuestion[]) {
  request.mockReset().mockResolvedValueOnce({
    title: "test 01", questions, anonymity: "anonymous", expiresAt: "2027-01-19T06:16:00.000Z",
  }).mockResolvedValueOnce({ accepted: true });
  render(<I18nProvider initialLocale="zh-CN"><PublicSurveyForm token="layout" /></I18nProvider>);
  await screen.findByRole("heading", { name: "test 01" });
}

it("promotes a frozen scenario introduction once, without changing its choices, accessible names or submitted IDs", async () => {
  const scale = createSurveyQuestion("scale", "confidence", 2);
  await openForm([legacy, scale]);
  const intro = screen.getByText(team.description!);
  expect(intro.closest("header")).not.toBeNull();
  expect(screen.getByText("发起人可查看你的回答。")).toBeVisible();
  const question = screen.getByRole("group", { name: legacy.title + " *" });
  fireEvent.click(within(question).getByRole("radio", { name: "3–12个月" }));
  const points = within(screen.getByRole("group", { name: scale.title + " *" }));
  fireEvent.click(points.getByRole("radio", { name: "4" }));
  expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "2");
  fireEvent.change(screen.getByTestId("language-switcher"), { target: { value: "en" } });
  expect(screen.getByText("The survey owner can see your answers.")).toBeVisible();
  expect(screen.getByText(team.description!)).toBe(intro);
  expect(points.getByRole("radio", { name: "4" })).toBeChecked();
  fireEvent.submit(question.closest("form")!);
  await screen.findByText("Response submitted");
  expect(request.mock.calls[1]![1].body.answers).toEqual([
    { questionId: legacy.id, value: "o2" }, { questionId: scale.id, value: scale.config!.optionIds![3] },
  ]);
});

it("keeps edited instructions under the question and discloses actual file handling", async () => {
  const help = "请包含试用期。";
  await openForm([{ ...legacy, config: { ...legacy.config, description: help } }, createSurveyQuestion("file", "file", 2)]);
  expect(screen.getByText(help).closest("fieldset")).toHaveAttribute("id", "answer-" + legacy.id);
  expect(screen.getByText("发起人可查看你的回答和上传的文件。")).toBeVisible();
  expect(screen.getByText(/可能透露身份/)).toBeVisible();
  expect(screen.queryByText(team.description!)).toBeNull();
});
