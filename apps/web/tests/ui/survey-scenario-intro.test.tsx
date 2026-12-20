import { render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { SurveyTrial } from "@/components/survey/live/survey-trial";
import { copySurveyTemplate } from "@/components/survey/live/use-survey-templates";
import { getBuiltinSurveyTemplate, getBuiltinSurveyTemplates } from "@/lib/survey/builtin-templates";
import { scenarioIntroduction } from "@/lib/survey/scenario-intro";

const team = getBuiltinSurveyTemplate("builtin-survey-team-health", "question")!;
const first = copySurveyTemplate(team).questions[0]!;

it("keeps each scenario introduction attached to its own built-in first question", () => {
  for (const template of getBuiltinSurveyTemplates("question")) {
    const { questions } = copySurveyTemplate(template);
    const expected = template.id.startsWith("builtin-survey-") ? template.description : undefined;
    expect(scenarioIntroduction(questions[0])).toBe(expected);
    expect(scenarioIntroduction(questions[1])).toBeUndefined();
  }
});

it("accepts a legacy publication without provenance but never promotes other authors' help", () => {
  expect(scenarioIntroduction(undefined)).toBeUndefined();
  expect(scenarioIntroduction({ ...first, provenance: undefined })).toBe(team.description);
  expect(scenarioIntroduction({ ...first, provenance: { source: "manual" } })).toBeUndefined();
  expect(scenarioIntroduction({ ...first, provenance: { source: "template", sourceId: "custom" } })).toBeUndefined();
  expect(scenarioIntroduction({ ...first, id: "copied" })).toBeUndefined();
  expect(scenarioIntroduction({ ...first, config: { description: team.description + "另有补充。" } })).toBeUndefined();
});

it("makes the first and third anniversaries unambiguous without renumbering options", () => {
  expect(team.questions).toHaveLength(20);
  expect(first.options).toEqual(["不足 3 个月", "3 个月至不满 1 年", "1 年至不满 3 年", "3 年及以上"]);
  expect(first.config?.optionIds).toEqual(["o1", "o2", "o3", "o4"]);
});

it.each([true, false])("presents the introduction exactly once under the trial title (single step %s)", singleStep => {
  render(<SurveyTrial device="mobile" onDevice={vi.fn()} onExit={vi.fn()} singleStep={singleStep}
    surveyTitle="test 01" questions={[first]} />);
  const title = screen.getByRole("heading", { name: "test 01" });
  expect(title.nextElementSibling).toBe(screen.getByText(team.description!));
});

it("keeps a custom first-question description in the answer field", () => {
  const question = { ...first, config: { ...first.config, description: "从加入当前团队之日起计算。" } };
  render(<SurveyTrial device="mobile" onDevice={vi.fn()} onExit={vi.fn()} questions={[question]} />);
  expect(within(screen.getByRole("group", { name: /您加入当前团队多久了/ })).getByText(question.config.description)).toBeVisible();
  expect(screen.queryByText(team.description!)).toBeNull();
});
