import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { GuidedResearchSixStepShell } from "@/components/research-studio/guided-research-six-step-shell";
import { ResearchPlanLoading } from "@/components/research-studio/guided-research-plan-panel";
import { DEFAULT_RESEARCH_NAME } from "@/lib/guided-research-heading";
import { ResearchWorkspaceStepIndicator } from "@/components/research-studio/research-workspace-style";

it("shows one plan status and the submitted goal without a step menu or placeholder name", () => {
  const viewBrief = vi.fn();
  const { container, rerender } = render(<GuidedResearchSixStepShell
    current="plan" running="plan" available={["import", "plan"]} completedStages={["import"]}
    onNavigate={vi.fn()} main={<ResearchPlanLoading topic={DEFAULT_RESEARCH_NAME} goal="研究赣州楼市" onViewBrief={viewBrief} confirmed />}
  />);
  expect(screen.queryByTitle("研究步骤")).not.toBeInTheDocument();
  expect(screen.queryByTestId("research-flow-progress")).not.toBeInTheDocument();
  expect(screen.getByTestId("research-step-loading")).not.toHaveTextContent(DEFAULT_RESEARCH_NAME);
  expect(screen.getByTestId("research-step-loading")).toHaveAttribute("aria-busy", "true");
  expect(screen.getByRole("status")).toHaveTextContent("研究内容已确认");
  expect(screen.getByRole("button", { name: "查看研究内容" })).toHaveTextContent("研究赣州楼市");
  fireEvent.click(screen.getByText("研究赣州楼市"));
  expect(viewBrief).toHaveBeenCalledOnce();
  expect(screen.getAllByRole("status")).toHaveLength(1);
  expect(screen.getByRole("status")).toHaveTextContent("正在生成研究计划");
  expect(container.querySelectorAll(".animate-spin")).toHaveLength(1);
  expect(container.querySelector(".animate-spin")).toHaveClass("motion-reduce:animate-none");
  expect(screen.queryByTestId("loading")).not.toBeInTheDocument();
  rerender(<GuidedResearchSixStepShell current="plan" available={["import", "plan"]}
    onNavigate={vi.fn()} main={<p>已生成的研究计划</p>} />);
  expect(screen.queryByTitle("研究步骤")).not.toBeInTheDocument();
  expect(screen.queryByRole("status")).not.toBeInTheDocument();
  expect(container.querySelectorAll(".animate-spin")).toHaveLength(0);
  expect(screen.getByText("已生成的研究计划")).toBeVisible();
});

it("preserves the default running indicator in other workflows sharing the step marker", () => {
  const { container } = render(<ResearchWorkspaceStepIndicator number={2} active completed={false} running />);
  expect(container.querySelectorAll(".animate-spin")).toHaveLength(1);
});
