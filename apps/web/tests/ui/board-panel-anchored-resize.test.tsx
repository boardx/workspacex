import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { BoardSelectedObjectPanel } from "@/components/whiteboard/board-selected-object-panel";
import type { WhiteboardObject } from "@repo/whiteboard-core";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const note: WhiteboardObject = { id: "note", schemaVersion: 1, kind: "sticky", text: "", geometry: { x: 100, y: 300, width: 100, height: 100, rotation: 0 }, style: {}, parentId: null, orderKey: "a" };

it.each([390, 1440])("top-anchored inspector grows downward at viewport width %s", width => {
  vi.stubGlobal("innerWidth", width); vi.stubGlobal("innerHeight", 900);
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  render(<BoardSelectedObjectPanel object={note} title="Note" typeLabel="Sticky" readOnly={false} onClose={vi.fn()} onGeometryChange={vi.fn()} floatingStyle={{ left: 16, top: 100 }}><span>Details</span></BoardSelectedObjectPanel>);
  fireEvent.click(screen.getByTestId("board-inspector-expand"));
  const resize = screen.getByTestId("board-inspector-resize-height");
  expect(resize).toHaveAttribute("aria-valuenow", "440");
  fireEvent.keyDown(resize, { key: "ArrowDown" }); expect(resize).toHaveAttribute("aria-valuenow", "464");
  fireEvent.keyDown(resize, { key: "ArrowUp" }); expect(resize).toHaveAttribute("aria-valuenow", "440");
  for (const handle of [screen.getByTestId("board-inspector-resize"), resize]) {
    fireEvent.keyDown(handle, { key: "End" });
    expect(handle).toHaveAttribute("aria-valuenow", handle.getAttribute("aria-valuemax"));
    fireEvent.keyDown(handle, { key: "Home" });
    expect(handle).toHaveAttribute("aria-valuenow", handle.getAttribute("aria-valuemin"));
    expect(handle).toHaveAttribute("aria-valuetext", handle.getAttribute("aria-valuemin") + " 像素");
  }
});

it("edits precise geometry as a draft, keeping blank and escaped values out of the document", () => {
  const change = vi.fn();
  function Inspector() {
    const [geometry, setGeometry] = useState(note.geometry);
    return <BoardSelectedObjectPanel object={{ ...note, geometry }} title="Note" typeLabel="Sticky" readOnly={false} onClose={vi.fn()} onGeometryChange={value => { change(value); setGeometry(value); }}><span>Details</span></BoardSelectedObjectPanel>;
  }
  render(<Inspector />);
  fireEvent.click(screen.getByTestId("board-inspector-expand"));
  fireEvent.click(screen.getByText("位置与尺寸"));
  const width = screen.getByTestId("board-inspector-geometry-width");
  fireEvent.change(width, { target: { value: "" } });
  fireEvent.blur(width);
  expect(width).toHaveValue(100);
  expect(change).not.toHaveBeenCalled();

  const rotation = screen.getByTestId("board-inspector-geometry-rotation");
  rotation.focus();
  fireEvent.change(rotation, { target: { value: "-32.5" } });
  fireEvent.keyDown(rotation, { key: "Enter" });
  expect(rotation).toHaveFocus();
  expect(change).toHaveBeenCalledOnce();
  expect(change).toHaveBeenLastCalledWith({ ...note.geometry, rotation: -32.5 });
  fireEvent.change(rotation, { target: { value: "60" } });
  fireEvent.keyDown(rotation, { key: "Escape" });
  fireEvent.blur(rotation);
  expect(rotation).toHaveValue(-32.5);
  expect(change).toHaveBeenCalledOnce();
});

it("returns to the same geometry section and scroll position after a temporary collapse", () => {
  render(<BoardSelectedObjectPanel object={note} title="Note" typeLabel="Sticky" readOnly={false} onClose={vi.fn()} onGeometryChange={vi.fn()}><span>Details</span></BoardSelectedObjectPanel>);
  fireEvent.click(screen.getByTestId("board-inspector-expand"));
  fireEvent.click(screen.getByText("位置与尺寸"));
  screen.getByTestId("board-inspector-scroll-content").scrollTop = 120;
  fireEvent.click(screen.getByTestId("board-inspector-collapse"));
  expect(screen.queryByTestId("board-inspector-scroll-content")).not.toBeInTheDocument();
  fireEvent.click(screen.getByTestId("board-inspector-expand"));
  expect(screen.getByTestId("board-inspector-geometry")).toHaveAttribute("open");
  expect(screen.getByTestId("board-inspector-scroll-content").scrollTop).toBe(120);
});
