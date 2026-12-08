// @vitest-environment jsdom
import { fireEvent, render } from "@testing-library/react";
import { expect, it } from "vitest";
import { AIDT_GUIDE_FIELDS, type AidtGuideStage } from "@repo/contracts/aidt-workshop/guide";
import { AidtMaterialProgress } from "../../features/aidt/components/aidt-material-progress";

it.each([2, 3, 4, 5, 6, 7] as const)("reviews saved material and the current prompt in step %s", (stageId: AidtGuideStage) => {
  const fields = AIDT_GUIDE_FIELDS[stageId];
  const [first, second] = fields;
  const view = render(<AidtMaterialProgress fields={fields} state={{
    stageId, revision: 2, artifactRevision: 1, phase: "collecting", proposal: null,
    waitingFor: null, confirmed: { [first.id]: "小组已保存的内容" }, currentField: second,
  }} />);
  fireEvent.click(view.getByRole("button", { name: "✓ " + first.label }));
  expect(view.getByText("小组已保存的内容")).toBeVisible();
  fireEvent.click(view.getByRole("button", { name: "○ " + second.label }));
  expect(view.getByText(second.prompt)).toBeVisible();
  expect(view.queryByText("小组已保存的内容")).toBeNull();
  view.unmount();
});
