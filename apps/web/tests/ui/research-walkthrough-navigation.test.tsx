import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { GuidedResearchSixStepShell } from "@/components/research-studio/guided-research-six-step-shell";

function renderIntake(unsaved = false) {
  const onNavigate = vi.fn();
  render(<GuidedResearchSixStepShell
    sessionId="grs-live"
    current="import"
    available={["import", "plan"]}
    hasUnsavedChanges={unsaved}
    onNavigate={onNavigate}
    main={<input aria-label="研究需求" defaultValue="保留我的需求" />}
  />);
  const trigger = screen.getByTitle("研究步骤");
  trigger.focus();
  return { trigger, onNavigate, steps: screen.getByTestId("research-flow-progress") };
}

it("opens with ArrowDown, wraps between unlocked steps and restores focus on Escape", () => {
  const { trigger, steps, onNavigate } = renderIntake();
  expect(steps).not.toBeVisible();
  fireEvent.keyDown(trigger, { key: "ArrowDown" });
  expect(steps).toBeVisible();
  const first = screen.getByRole("button", { name: /确认研究内容/ });
  const last = screen.getByRole("button", { name: /研究计划/ });
  expect(first).toHaveFocus();
  expect(screen.getByTitle("完成前面的步骤后即可进入")).toHaveAttribute("aria-disabled", "true");
  fireEvent.keyDown(first, { key: "ArrowUp" });
  expect(last).toHaveFocus();
  fireEvent.keyDown(last, { key: "ArrowDown" });
  expect(first).toHaveFocus();
  fireEvent.keyDown(first, { key: "End" });
  expect(last).toHaveFocus();
  fireEvent.keyDown(last, { key: "Home" });
  expect(first).toHaveFocus();
  fireEvent.keyDown(first, { key: "Escape" });
  expect(steps).not.toBeVisible();
  expect(trigger).toHaveFocus();
  expect(onNavigate).not.toHaveBeenCalled();
});

it("ignores modified navigation and closes on current-step activation without prompting", () => {
  const { trigger, steps, onNavigate } = renderIntake(true);
  fireEvent.keyDown(trigger, { key: "ArrowUp", altKey: true });
  expect(steps).not.toBeVisible();
  fireEvent.keyDown(trigger, { key: "ArrowDown" });
  const current = screen.getByRole("button", { name: /确认研究内容/ });
  expect(current).toHaveFocus();
  expect(current).toHaveAttribute("aria-current", "step");
  fireEvent.keyDown(current, { key: " " });
  expect(steps).not.toBeVisible();
  expect(trigger).toHaveFocus();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(onNavigate).not.toHaveBeenCalled();
});

it("returns to the visible trigger when continuing to edit after a guarded step change", async () => {
  const { trigger, steps, onNavigate } = renderIntake(true);
  fireEvent.keyDown(trigger, { key: "ArrowUp" });
  const plan = screen.getByRole("button", { name: /研究计划/ });
  expect(plan).toHaveFocus();
  fireEvent.keyDown(plan, { key: " " });
  expect(screen.getByRole("dialog", { name: "研究内容尚未保存" })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "继续编辑" }));
  await waitFor(() => expect(trigger).toHaveFocus());
  expect(steps).not.toBeVisible();
  expect(screen.getByLabelText("研究需求")).toHaveValue("保留我的需求");
  expect(onNavigate).not.toHaveBeenCalled();

  fireEvent.keyDown(trigger, { key: "ArrowUp" });
  expect(plan).toHaveFocus();
  fireEvent.click(plan);
  fireEvent.click(screen.getByRole("button", { name: "放弃修改并离开" }));
  expect(onNavigate).toHaveBeenCalledTimes(1);
  expect(onNavigate).toHaveBeenCalledWith("plan");
});

it("guards direct report navigation and restores focus to the return button when editing continues", async () => {
  const onNavigate = vi.fn();
  render(<GuidedResearchSixStepShell
    sessionId="grs-live"
    current="plan"
    available={["import", "plan", "report"]}
    hasUnsavedChanges
    onNavigate={onNavigate}
    main={<input aria-label="计划草稿" />}
  />);
  expect(screen.queryByTitle("研究步骤")).not.toBeInTheDocument();
  const draft = screen.getByLabelText("计划草稿");
  fireEvent.change(draft, { target: { value: "保留我的章节" } });
  const back = screen.getByRole("button", { name: "返回报告" });
  back.focus();
  fireEvent.click(back);
  expect(screen.getByRole("dialog", { name: "研究内容尚未保存" })).toBeVisible();
  expect(onNavigate).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "继续编辑" }));
  await waitFor(() => expect(back).toHaveFocus());
  expect(draft).toHaveValue("保留我的章节");
  expect(onNavigate).not.toHaveBeenCalled();
  fireEvent.click(back);
  fireEvent.click(screen.getByRole("button", { name: "放弃修改并离开" }));
  expect(onNavigate).toHaveBeenCalledTimes(1);
  expect(onNavigate).toHaveBeenCalledWith("report");
});
