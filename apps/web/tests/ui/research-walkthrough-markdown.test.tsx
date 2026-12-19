import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { GuidedResearchMarkdownWorkspace } from "@/components/research-studio/guided-research-markdown-workspace";
import { serializeGuidedResearchMarkdown } from "@/lib/guided-research-markdown";
import { runtimeFixture } from "../guided-runtime-fixture";

function edit(node: "report" | "brief" = "report") {
  const state = runtimeFixture(node);
  const document = serializeGuidedResearchMarkdown(node === "report"
    ? { node, report: state.report! }
    : { node, brief: state.brief });
  const onSave = vi.fn().mockResolvedValue({ ok: true });
  const onDirtyChange = vi.fn();
  render(<GuidedResearchMarkdownWorkspace document={document} onSave={onSave} onDirtyChange={onDirtyChange} />);
  fireEvent.click(screen.getByRole("button", { name: "编辑 Markdown" }));
  const editor = screen.getByRole("textbox");
  const replace = (value: string) => fireEvent.change(editor, { target: { value } });
  return { editor, replace, original: document.markdown, onSave, onDirtyChange };
}

it("rejects a whitespace-only report from both save paths and clears the linked error on repair", () => {
  const { editor, replace, onSave } = edit();
  const save = screen.getByRole("button", { name: "保存 Markdown" });
  replace(" \n\t　");
  expect(save).toBeDisabled();
  expect(editor).toHaveAttribute("aria-invalid", "true");
  expect(editor).toHaveAccessibleDescription("报告内容不能为空。");
  fireEvent.keyDown(editor, { key: "s", ctrlKey: true });
  expect(onSave).not.toHaveBeenCalled();
  replace("产区🍊");
  expect(screen.getByText("3 个字符")).toBeVisible();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(editor).not.toHaveAttribute("aria-describedby");
  expect(save).toBeEnabled();
});

it.each(["ctrlKey", "metaKey"])("saves a report once with %s + S outside composition", async (modifier) => {
  const { editor, replace, original, onSave } = edit();
  expect(editor).toHaveAttribute("aria-keyshortcuts", "Control+S Meta+S");
  const shortcut = { key: "s", [modifier]: true };
  const draft = original + "\n补充研究结论";
  replace(draft);
  fireEvent.keyDown(editor, { ...shortcut, repeat: true });
  fireEvent.keyDown(editor, { ...shortcut, isComposing: true });
  fireEvent.keyDown(editor, { ...shortcut, keyCode: 229 });
  expect(fireEvent.keyDown(editor, { ...shortcut, shiftKey: true })).toBe(true);
  expect(onSave).not.toHaveBeenCalled();
  expect(fireEvent.keyDown(editor, shortcut)).toBe(false);
  expect(await screen.findByRole("status")).toHaveTextContent("Markdown 已保存");
  expect(onSave).toHaveBeenCalledTimes(1);
  expect(onSave).toHaveBeenCalledWith(draft);
  expect(screen.getByRole("button", { name: "编辑 Markdown" })).toHaveFocus();
});

it("keeps a report draft and its navigation guard until discard is explicitly confirmed", async () => {
  const { editor, replace, original, onSave, onDirtyChange } = edit();
  replace("尚未保存的报告");
  fireEvent.click(screen.getByRole("button", { name: "取消" }));
  expect(screen.getByRole("dialog", { name: "放弃报告修改？" })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "继续编辑" }));
  await waitFor(() => expect(editor).toHaveFocus());
  expect(editor).toHaveValue("尚未保存的报告");
  expect(onDirtyChange).toHaveBeenLastCalledWith(true);

  fireEvent.click(screen.getByRole("button", { name: "取消" }));
  fireEvent.click(screen.getByRole("button", { name: "放弃修改" }));
  const editButton = screen.getByRole("button", { name: "编辑 Markdown" });
  await waitFor(() => expect(editButton).toHaveFocus());
  expect(onDirtyChange).toHaveBeenLastCalledWith(false);
  fireEvent.click(editButton);
  expect(screen.getByRole("textbox")).toHaveValue(original);
  expect(onSave).not.toHaveBeenCalled();
});

it("leaves the brief editor's shortcuts and direct cancellation unchanged", () => {
  const { editor, replace, onSave, onDirtyChange } = edit("brief");
  replace("修改研究目标");
  expect(editor).not.toHaveAttribute("aria-keyshortcuts");
  expect(fireEvent.keyDown(editor, { key: "s", metaKey: true })).toBe(true);
  expect(onSave).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "取消" }));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "编辑 Markdown" })).toHaveFocus();
  expect(onDirtyChange).toHaveBeenLastCalledWith(false);
});
