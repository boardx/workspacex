import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { Reader } from "@/components/survey/insight/reader";
import type { Draft } from "@/components/survey/insight/paper";

const button = (name: string) => screen.getByRole("button", { name });
const click = (name: string) => fireEvent.click(button(name));
const dialog = () => within(screen.getByRole("dialog"));
const field = (name: string) => dialog().getByLabelText(name);
const change = (name: string, value: string) => fireEvent.change(field(name), { target: { value } });
function edit(english = false) {
  const draft: Draft = {
    exportable: true,
    options: { kind: "survey", title: "研究报告", audience: "调研组", objective: "原目标", focus: "q1" },
    paper: {
      kind: "survey", title: "研究报告", audience: "调研组", english,
      date: "2026-12-01", subtitle: "调查报告", summary: "原摘要", scope: "v1",
      cover: { kind: "graphic", title: "", alt: "封面", height: 200, svg: "<svg/>", source: "" },
      chapters: [
        { label: "研究背景", title: "原始背景", blocks: [{ kind: "p", text: "原始解读" }] },
        { label: "核心发现", title: "原始发现", blocks: [{ kind: "callout", text: "结论" }] },
      ],
    },
  };
  const save = vi.fn();
  render(<Reader draft={draft} stale={false} onChange={save} onCreate={() => {}} onBack={() => {}} />);
  click(english ? "Edit report" : "编辑报告");
  return save;
}

it("keeps the editor open and avoids saving unchanged or reverted drafts by either shortcut", () => {
  const save = edit();
  expect(button("保存修改")).toBeDisabled();
  fireEvent.keyDown(field("执行摘要"), { key: "Enter", ctrlKey: true });
  change("执行摘要", "暂时调整");
  expect(button("保存修改")).toBeEnabled();
  change("执行摘要", "原摘要");
  change("研究目标（选填）", " 原目标 ");
  expect(button("保存修改")).toBeDisabled();
  fireEvent.keyDown(field("执行摘要"), { key: "Enter", metaKey: true });
  expect(save).not.toHaveBeenCalled();
  expect(screen.getByRole("dialog")).toBeVisible();
  change("阅读对象", "销售团队");
  fireEvent.keyDown(field("执行摘要"), { key: "Enter", metaKey: true });
  expect(save).toHaveBeenCalledOnce();
  expect(save.mock.calls[0]![0].options.audience).toBe("销售团队");
});

it("locates missing required fields in document order and expands the affected chapter", () => {
  const save = edit();
  const heading = field("核心发现");
  const section = heading.closest("details")!;
  fireEvent.click(section.querySelector("summary")!);
  change("核心发现", "  ");
  fireEvent.click(section.querySelector("summary")!);
  change("执行摘要", "　");
  expect(section.open).toBe(false);
  expect(button("保存修改")).toBeDisabled();
  expect(dialog().getByRole("alert")).toHaveTextContent("2 个必填项");
  click("定位首个未填项");
  expect(field("执行摘要")).toHaveFocus();
  expect(section.open).toBe(false);
  change("执行摘要", "修订摘要");
  click("定位首个未填项");
  expect(section.open).toBe(true);
  expect(heading).toHaveFocus();
  expect(heading).toHaveAttribute("aria-invalid", "true");
  change("核心发现", "修订发现");
  expect(dialog().queryByRole("alert")).toBeNull();
  click("保存修改");
  expect(save.mock.calls[0]![0].paper.chapters[1].title).toBe("修订发现");
});

it("restores all fields on undo reset and invalidates the reset snapshot on a fresh edit", () => {
  const save = edit();
  change("研究目标（选填）", "新目标");
  change("报告标题", "报告草稿");
  change("研究背景", "修订背景");
  change("研究背景 1", "新的解释");
  click("重置本次修改");
  expect(button("保存修改")).toBeDisabled();
  expect(field("研究背景 1")).toHaveValue("原始解读");
  click("撤销重置");
  expect(field("研究目标（选填）")).toHaveValue("新目标");
  expect(field("报告标题")).toHaveValue("报告草稿");
  expect(field("研究背景")).toHaveValue("修订背景");
  expect(field("研究背景 1")).toHaveValue("新的解释");
  expect(button("保存修改")).toBeEnabled();
  click("重置本次修改");
  change("研究背景 1", "新一轮解读");
  expect(dialog().queryByRole("button", { name: "撤销重置" })).toBeNull();
  change("研究背景 1", "原始解读");
  expect(button("重置本次修改")).toBeDisabled();
  expect(button("保存修改")).toBeDisabled();
  expect(save).not.toHaveBeenCalled();
});

it("makes missing fields reachable by keyboard in English without committing an invalid draft", () => {
  const save = edit(true);
  change("Audience", " ");
  expect(button("Apply edits")).toBeDisabled();
  fireEvent.keyDown(field("Summary"), { key: "Enter", ctrlKey: true });
  expect(field("Audience")).toHaveFocus();
  expect(button("Go to first missing field")).toBeEnabled();
  click("Reset edits");
  click("Undo reset");
  expect(field("Audience")).toHaveValue(" ");
  expect(save).not.toHaveBeenCalled();
});
