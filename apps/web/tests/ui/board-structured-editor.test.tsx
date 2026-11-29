import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { BoardStructuredEditor, mergeStructuredEdits, type StructuredContent } from "@/components/whiteboard/board-structured-editor";

const icon = { version: 1, type: "icon", name: "灯", set: "lucide", color: "#22334480" } satisfies StructuredContent;

it("keeps existing alpha when the user picks an RGB color and retains the draft on a rejected save", () => {
  const onSave = vi.fn().mockReturnValue("对象更新失败");
  render(<BoardStructuredEditor initial={icon} disabled={false} onClose={() => {}} onSave={onSave}/>);
  fireEvent.change(screen.getByLabelText("图标颜色"), { target: { value: "#abcdef" } });
  fireEvent.click(screen.getByRole("button", { name: "保存字段" }));
  expect(onSave).toHaveBeenCalledWith({ ...icon, color: "#ABCDEF80" });
  expect(screen.getByRole("alert")).toHaveTextContent("对象更新失败");
  expect(screen.getByLabelText("图标颜色")).toHaveValue("#abcdef");
});

it("combines edits to distinct fields and rejects a conflict in the same field", () => {
  const updated = { ...icon, name: "灯泡" };
  const latest = { ...icon, color: "#FF0000" };
  expect(mergeStructuredEdits(icon, updated, latest)).toEqual({ ...latest, name: "灯泡" });
  expect(mergeStructuredEdits(icon, updated, { ...latest, name: "红灯" })).toBeNull();
  expect(mergeStructuredEdits(icon, updated, null)).toBeNull();
});

it("keeps an invalid advanced draft available for correction without committing", () => {
  const onSave = vi.fn();
  render(<BoardStructuredEditor initial={icon} disabled={false} onClose={() => {}} onSave={onSave}/>);
  fireEvent.click(screen.getByRole("button", { name: "高级 JSON 字段" }));
  fireEvent.change(screen.getByLabelText("结构字段 JSON"), { target: { value: "{" } });
  fireEvent.click(screen.getByRole("button", { name: "返回常用字段" }));
  expect(screen.getByLabelText("结构字段 JSON")).toHaveValue("{");
  fireEvent.click(screen.getByRole("button", { name: "保存字段" }));
  expect(screen.getByRole("alert")).toHaveTextContent("JSON 格式");
  expect(onSave).not.toHaveBeenCalled();
});
