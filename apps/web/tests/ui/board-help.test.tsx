import { useRef } from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { expect, it } from "vitest";
import { BoardHelp } from "@/components/whiteboard/board-help";

it("narrows help by translated command or key and resets on reopen", async () => {
  render(<BoardHelp />);
  const trigger = screen.getByTestId("board-help-open");
  fireEvent.click(trigger);
  const dialog = screen.getByRole("dialog", { name: "白板帮助" });
  const input = within(dialog).getByRole("searchbox", { name: "搜索命令或按键" });
  fireEvent.change(input, { target: { value: "连接" } });
  expect(within(dialog).getAllByTestId("board-help-shortcut")).toHaveLength(1);
  expect(within(dialog).getByTestId("board-help-shortcut")).toHaveTextContent("连接线L");
  fireEvent.change(input, { target: { value: "E" } });
  expect(within(dialog).getAllByTestId("board-help-shortcut").some(row => row.textContent === "橡皮擦E")).toBe(true);
  fireEvent.change(input, { target: { value: "不存在" } });
  expect(within(dialog).getByRole("status")).toHaveTextContent("没有匹配的快捷键");
  fireEvent.click(within(dialog).getByRole("button", { name: "清除搜索" }));
  expect(within(dialog).getAllByTestId("board-help-shortcut").length).toBeGreaterThanOrEqual(8);
  expect(input).toHaveFocus();
  fireEvent.change(input, { target: { value: "E" } });
  fireEvent.keyDown(input, { key: "Escape" });
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  fireEvent.click(trigger);
  expect(screen.getByRole("searchbox")).toHaveValue("");
});

it("routes the question mark only from board shortcuts and restores its origin", async () => {
  function Harness() {
    const scope = useRef<HTMLDivElement>(null);
    return <div ref={scope}><button>画布控件</button><textarea aria-label="写作"/><BoardHelp shortcutScope={scope}/></div>;
  }
  render(<Harness />);
  const input = screen.getByRole("textbox", { name: "写作" });
  fireEvent.keyDown(input, { key: "?" });
  expect(screen.queryByRole("dialog")).toBeNull();

  const control = screen.getByRole("button", { name: "画布控件" });
  control.focus();
  fireEvent.keyDown(control, { key: "?", isComposing: true });
  expect(screen.queryByRole("dialog")).toBeNull();
  fireEvent.keyDown(control, { key: "?" });
  const search = screen.getByRole("searchbox");
  expect(search).toHaveFocus();
  fireEvent.keyDown(search, { key: "Escape" });
  await waitFor(() => expect(control).toHaveFocus());
});
