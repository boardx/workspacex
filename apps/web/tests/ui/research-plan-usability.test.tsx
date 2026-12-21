import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { GuidedResearchPlanEditor } from "@/components/research-studio/guided-research-plan-editor";
import { ResearchMethod } from "@/components/research-studio/guided-research-review";

const button = (name: string) => screen.getByRole("button", { name });
const method = () => screen.getByText("选择研究框架（可选）");
const sample = () => screen.getByText("报告节选 · 模拟数据");

it("explains why a framework cannot be added without a goal or enough space", () => {
  const change = vi.fn();
  const view = render(<ResearchMethod goal="  " limit={10} disabled={false} change={change} />);
  fireEvent.click(method());
  expect(button("加入研究要求")).toBeDisabled();
  expect(button("加入研究要求")).toHaveAccessibleDescription(/先填写研究需求/);
  view.rerender(<ResearchMethod goal="估计市场规模" limit={10} disabled={false} change={change} />);
  expect(button("加入研究要求")).toBeDisabled();
  expect(button("加入研究要求")).toHaveAccessibleDescription(/超出字数限制/);
  expect(change).not.toHaveBeenCalled();
});

it("preserves the original formatting and adds the shared instructions only once", () => {
  const original = "  本季度研究\n  - 库存\n";
  function Brief() {
    const [goal, change] = useState(original);
    return <>
      <textarea aria-label="原文" readOnly value={goal} />
      <ResearchMethod goal={goal} limit={40000} disabled={false} change={change} />
    </>;
  }
  render(<Brief />);
  fireEvent.click(method());
  fireEvent.click(button("加入研究要求"));
  expect(method()).toHaveFocus();
  fireEvent.click(method());
  expect(button("加入研究要求")).toBeDisabled();
  expect(button("加入研究要求")).toHaveAccessibleDescription(/该框架已加入/);
  fireEvent.click(button("企业 AI 转型咨询"));
  fireEvent.click(button("加入研究要求"));
  const result = screen.getByRole<HTMLTextAreaElement>("textbox", { name: "原文" }).value;
  expect(result.startsWith(original)).toBe(true);
  expect(result).toContain("人工复核");
  expect(result.match(/先给出决策摘要/g)).toHaveLength(1);
});

it("resets the example on method change and closes nested disclosures one at a time", () => {
  render(<ResearchMethod goal="研究供需" limit={40000} disabled={false} change={vi.fn()} />);
  fireEvent.click(method());
  fireEvent.click(sample());
  expect(sample().closest("details")).toHaveAttribute("open");
  fireEvent.click(button("企业 AI 转型咨询"));
  expect(sample().closest("details")).not.toHaveAttribute("open");
  fireEvent.click(sample());
  fireEvent.keyDown(sample(), { key: "Escape" });
  expect(sample()).toHaveFocus();
  expect(sample().closest("details")).not.toHaveAttribute("open");
  expect(method().closest("details")).toHaveAttribute("open");
  fireEvent.keyDown(sample(), { key: "Escape" });
  expect(method().closest("details")).not.toHaveAttribute("open");
  expect(method()).toHaveFocus();
});

function plan() {
  const value = [
    { id: "ai", title: "AI 成本", questions: ["如何衡量成本？"], order: 0, enabled: true },
    { id: "hidden", title: "AI 成本", questions: ["隐藏的问题"], order: 1, enabled: false },
    { id: "budget", title: "预算", questions: ["预算是多少？"], order: 2, enabled: true },
    { id: "risk", title: "风险", questions: ["如何控制风险？"], order: 3, enabled: true },
  ];
  const save = vi.fn().mockResolvedValue(true);
  render(<GuidedResearchPlanEditor value={value} disabled={false} onSave={save} />);
  return save;
}

function edit(number: number, title: string) {
  fireEvent.click(screen.getByRole("button", { name: new RegExp("^编辑计划 " + number + "：") }));
  const field = screen.getByRole("textbox", { name: "计划 " + number });
  fireEvent.change(field, { target: { value: title } });
  return field;
}

it("collapses questions without changing the plan and suppresses stale questions after a rename", () => {
  plan();
  expect(button("收起研究问题")).toHaveAttribute("aria-expanded", "true");
  fireEvent.click(button("收起研究问题"));
  expect(button("展开研究问题")).toHaveAttribute("aria-expanded", "false");
  expect(screen.queryByText("预算是多少？")).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "保存计划" })).not.toBeInTheDocument();
  edit(2, "采购流程");
  fireEvent.click(button("完成编辑"));
  expect(button("编辑计划 2：采购流程")).toHaveFocus();
  fireEvent.click(button("展开研究问题"));
  expect(screen.queryByText("预算是多少？")).not.toBeInTheDocument();
  expect(screen.getByText("如何控制风险？")).toBeVisible();
  fireEvent.click(button("保存计划"));
  expect(screen.getByRole("dialog")).toHaveTextContent("新增或改名的条目将更新研究问题（2）");
});

it("warns about matching visible row numbers after normalization and reordering without blocking save", () => {
  plan();
  expect(screen.queryByText(/同名条目/)).not.toBeInTheDocument();
  edit(3, "ａｉ 成本");
  fireEvent.click(button("完成编辑"));
  expect(screen.getByText(/同名条目/)).toHaveTextContent("(1, 3)");
  expect(button("保存计划")).toBeEnabled();
  fireEvent.click(button("上移计划 3"));
  expect(screen.getByText(/同名条目/)).toHaveTextContent("(1, 2)");
});

it("associates the inline error with its input and restores only the current row", () => {
  const save = plan();
  edit(1, "订阅成本");
  fireEvent.click(button("完成编辑"));
  const input = edit(2, " ");
  expect(input).toBeInvalid();
  expect(input).toHaveAccessibleDescription(/请填写计划标题/);
  expect(button("完成编辑")).toBeDisabled();
  expect(button("保存计划")).toBeDisabled();
  fireEvent.click(button("还原标题"));
  expect(button("编辑计划 2：预算")).toHaveFocus();
  expect(button("编辑计划 1：订阅成本")).toBeVisible();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(button("保存计划")).toBeEnabled();
  expect(save).not.toHaveBeenCalled();
});

it("rejects an oversized title paste and clears its error when editing another row", () => {
  plan();
  const input = edit(2, "预算调整");
  expect(fireEvent.paste(input, { clipboardData: { getData: () => "超".repeat(201) } })).toBe(false);
  expect(input).toHaveValue("预算调整");
  expect(input).toHaveAccessibleDescription(/标题限 200 字/);
  fireEvent.click(button("完成编辑"));
  fireEvent.click(button("编辑计划 3：风险"));
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(screen.getByRole("textbox", { name: "计划 3" })).toHaveAccessibleDescription(/2 \/ 200/);
});
