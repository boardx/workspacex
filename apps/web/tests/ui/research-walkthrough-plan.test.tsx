import * as React from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { GuidedResearchPlanEditor } from "@/components/research-studio/guided-research-plan-editor";
import type { GuidedResearchRuntime } from "@/lib/guided-research-api";

const origin = {
  id: "origin", title: "重点产区", order: 0, enabled: true,
  questions: ["主要产区有哪些？", "如何衡量品质？"],
  subsections: [{ id: "climate", title: "产区气候", questions: ["气温如何影响甜度？"] }],
};
const logistics = {
  id: "logistics", title: "冷链运输", order: 1, enabled: true,
  questions: ["冷链成本是多少？"],
};
const hidden = {
  id: "price", title: "销售价格", order: 1, enabled: false,
  questions: ["批发价格是多少？"],
};

function openPlan(value: GuidedResearchRuntime["outline"] = [origin, logistics]) {
  const save = vi.fn().mockResolvedValue(true);
  render(<GuidedResearchPlanEditor value={value} disabled={false} onSave={save} />);
  return save;
}

function button(name: string) {
  return screen.getByRole("button", { name });
}

function preview() {
  fireEvent.click(button("保存计划"));
  return within(screen.getByRole("dialog", { name: "确认修改研究计划" }));
}

it("moves visible entries across disabled items and previews the exact display order before saving", async () => {
  const save = openPlan([{ ...logistics, order: 20 }, { ...origin, order: 5 }, { ...hidden, order: 10 }]);
  expect(screen.getByRole("status")).toHaveTextContent("共 2 项");
  expect(button("上移计划 1")).toBeDisabled();
  expect(button("下移计划 2")).toBeDisabled();
  fireEvent.click(button("下移计划 1"));
  expect(button("编辑计划 2：重点产区")).toHaveFocus();
  const row = within(button("编辑计划 2：重点产区").closest("li")!);
  expect(row.getAllByRole("listitem").map(item => item.textContent)).toEqual(["主要产区有哪些？", "如何衡量品质？"]);
  fireEvent.click(button("切换第 2 项研究问题"));
  expect(row.queryByRole("list")).not.toBeInTheDocument();
  expect(screen.getByText("冷链成本是多少？")).toBeVisible();
  expect(screen.getByRole("status")).toHaveTextContent("尚未保存");
  const dialog = preview();
  expect(dialog.getAllByRole("listitem").map(item => item.textContent)).toEqual(["冷链运输", "重点产区"]);
  expect(dialog.getByText(/已有历史报告会保留/)).toBeVisible();
  fireEvent.click(dialog.getByRole("button", { name: "继续编辑" }));
  await waitFor(() => expect(button("保存计划")).toHaveFocus());
  expect(save).not.toHaveBeenCalled();
  fireEvent.click(preview().getByRole("button", { name: "确认保存" }));
  await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
  expect(save).toHaveBeenCalledWith([
    { ...logistics, order: 5 }, { ...hidden, order: 10 }, { ...origin, order: 20 },
  ]);
});

it("undoes deletion in place without losing another edit or changing saved IDs and questions", async () => {
  const save = openPlan([origin, hidden, { ...logistics, order: 2 }]);
  fireEvent.click(button("删除计划 1"));
  expect(button("编辑计划 1：冷链运输")).toHaveFocus();
  expect(button("删除计划 1")).toBeDisabled();
  expect(screen.getByText("至少保留一项研究计划。")).toBeVisible();
  fireEvent.click(button("编辑计划 1：冷链运输"));
  const title = screen.getByRole("textbox", { name: "计划 1" });
  fireEvent.change(title, { target: { value: "运输损耗" } });
  fireEvent.keyDown(title, { key: "Enter" });
  fireEvent.click(button("撤销删除"));
  expect(button("编辑计划 1：重点产区")).toHaveFocus();
  expect(button("编辑计划 2：运输损耗")).toBeVisible();
  expect(screen.queryByRole("button", { name: "撤销删除" })).not.toBeInTheDocument();
  fireEvent.click(preview().getByRole("button", { name: "确认保存" }));
  await waitFor(() => expect(save).toHaveBeenCalledWith([
    origin, hidden, { ...logistics, order: 2, title: "运输损耗" },
  ]));
});

it("clears the unsaved indicator after undoing the only deletion or reversing a move", () => {
  const save = openPlan();
  fireEvent.click(button("删除计划 2"));
  fireEvent.click(button("撤销删除"));
  expect(button("编辑计划 2：冷链运输")).toHaveFocus();
  expect(screen.getByRole("status")).not.toHaveTextContent("尚未保存");
  fireEvent.click(button("上移计划 2"));
  expect(button("编辑计划 1：冷链运输")).toHaveFocus();
  fireEvent.click(button("下移计划 1"));
  expect(screen.queryByRole("button", { name: "保存计划" })).not.toBeInTheDocument();
  expect(save).not.toHaveBeenCalled();
});

it("warns on equivalent titles and allows two entries with the same title to be confirmed separately", async () => {
  const save = openPlan([{ ...origin, title: "EU 市场" }, logistics]);
  fireEvent.click(button("编辑计划 2：冷链运输"));
  const title = screen.getByRole("textbox", { name: "计划 2" });
  fireEvent.change(title, { target: { value: "2. ｅｕ 市场" } });
  expect(screen.getByText(/计划中有同名条目/)).toBeVisible();
  fireEvent.change(title, { target: { value: "EU 市场" } });
  expect(button("保存计划")).toBeEnabled();
  const dialog = preview();
  expect(dialog.getAllByText("EU 市场")).toHaveLength(2);
  expect(save).not.toHaveBeenCalled();
  fireEvent.click(dialog.getByRole("button", { name: "确认保存" }));
  await waitFor(() => expect(save).toHaveBeenCalledWith([
    { ...origin, title: "EU 市场" }, { ...logistics, title: "EU 市场" },
  ]));
});

it("keeps the deletion reversible after a failed save and restores the original question", async () => {
  const save = openPlan();
  save.mockResolvedValueOnce(false);
  fireEvent.click(button("删除计划 2"));
  fireEvent.click(preview().getByRole("button", { name: "确认保存" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("计划未保存，请重试。");
  fireEvent.click(button("撤销删除"));
  expect(button("编辑计划 2：冷链运输").closest("li")).toHaveTextContent("冷链成本是多少？");
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(save).toHaveBeenCalledTimes(1);
});
