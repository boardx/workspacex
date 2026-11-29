import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { BoardColorSwatches, BoardCommentIndicator, BoardRadiusPresets, BoardStrokePresets } from "@/components/whiteboard/board-appearance-controls";
import { BoardContentObjectInspector } from "@/components/whiteboard/board-content-object-inspector";
import { BoardInspectorOpacity } from "@/components/whiteboard/board-inspector-opacity";
import type { CanonicalContentObject, WhiteboardObject } from "@repo/whiteboard-core";
import { BOARD_INK_COLORS } from "@/components/whiteboard/board-color-palette";

describe("board visual appearance controls", () => {
  it("offers visible line weights and radius presets that commit their represented value", () => {
    const onWidth = vi.fn(), onRadius = vi.fn();
    render(<><BoardStrokePresets label="边框粗细" value={2} onChange={onWidth} /><BoardRadiusPresets label="圆角" value={8} onChange={onRadius} /></>);
    fireEvent.click(screen.getByRole("button", { name: "边框粗细 8px" }));
    fireEvent.click(screen.getByRole("button", { name: "圆角 20px" }));
    expect(onWidth).toHaveBeenCalledWith(8);
    expect(onRadius).toHaveBeenCalledWith(20);
    expect(screen.getByRole("button", { name: "边框粗细 2px" }).getAttribute("aria-pressed")).toBe("true");
    const noBorder = screen.getByRole("button", { name: "边框粗细 无边框" });
    expect(noBorder).toHaveTextContent("无边框");
    fireEvent.click(noBorder);
    expect(onWidth).toHaveBeenLastCalledWith(0);
  });
  it("uses the shared palette and refuses disabled color changes", () => {
    const change = vi.fn();
    render(<BoardColorSwatches label="笔色" value={BOARD_INK_COLORS[0]} disabled onChange={change} />);
    fireEvent.click(screen.getByRole("button", { name: `笔色 ${BOARD_INK_COLORS[8]}` }));
    expect(change).not.toHaveBeenCalled();
  });
  it("keeps the custom color input keyboard focusable and commits the native selected value", () => {
    const change = vi.fn();
    const { rerender } = render(<BoardColorSwatches label="笔色" value="#123456" onChange={change} />);
    const input = screen.getByLabelText("笔色自定义") as HTMLInputElement;
    expect(input.type).toBe("color");
    input.focus();
    expect(document.activeElement).toBe(input);
    fireEvent.change(input, { target: { value: "#abcdef" } });
    expect(change).toHaveBeenCalledOnce();
    expect(change).toHaveBeenCalledWith("#ABCDEF");
    rerender(<BoardColorSwatches label="笔色" value="#ABCDEF" onChange={change} />);
    expect(input.value).toBe("#abcdef");
    expect(screen.getByText("#ABCDEF")).toBeVisible();
    expect(screen.queryAllByRole("button", { pressed: true })).toHaveLength(0);
  });
  it("draws the selected check against the swatch color instead of the surrounding theme", () => {
    const props = { label: "笔色", onChange: vi.fn() };
    const { rerender } = render(<BoardColorSwatches {...props} value="#18181B" />);
    expect(screen.getByRole("button", { name: "笔色 #18181B", pressed: true }).querySelector("svg")).toHaveStyle({ color: "#fff" });
    rerender(<BoardColorSwatches {...props} value="#F4F4F5" />);
    expect(screen.getByRole("button", { name: "笔色 #F4F4F5", pressed: true }).querySelector("svg")).toHaveStyle({ color: "#000" });
  });
  it("keeps the custom native picker disabled for a read-only color control", () => {
    render(<BoardColorSwatches label="笔色" value="#123456" disabled onChange={vi.fn()} />);
    const input = screen.getByLabelText("笔色自定义") as HTMLInputElement;
    expect(input.disabled).toBe(true);
    input.focus();
    expect(document.activeElement).not.toBe(input);
    expect(input.value).toBe("#123456");
  });
  it("renders accessible comment count and opens its object thread", () => {
    const open = vi.fn();
    render(<BoardCommentIndicator objectId="shape" label="形状" count={3} style={{left:10,top:20}} onClick={open} />);
    const badge = screen.getByRole("button", { name: "形状有 3 条评论" });
    fireEvent.click(badge);
    expect(open).toHaveBeenCalledOnce();
    expect(badge.querySelector("svg")).not.toBeNull();
    expect(badge.textContent).toBe("3");
  });
});

it("applies exact inspector opacity without rounding to a slider preset", () => {
  const onChange = vi.fn();
  render(<BoardInspectorOpacity label="透明度" accessibleLabel="形状透明度" opacity={1} onChange={onChange} />);
  const percent = screen.getByRole("spinbutton", { name: "形状透明度百分比" });
  percent.focus();
  fireEvent.change(percent, { target: { value: "67" } });
  fireEvent.keyDown(percent, { key: "Enter" });
  expect(onChange).toHaveBeenCalledOnce();
  expect(onChange).toHaveBeenCalledWith(.67);
  expect(percent).toHaveFocus();
  fireEvent.change(percent, { target: { value: "110" } });
  fireEvent.blur(percent);
  expect(onChange).toHaveBeenCalledTimes(1);
});

it("describes mixed opacity before making a uniform update", () => {
  const onChange = vi.fn();
  render(<BoardInspectorOpacity label="笔迹透明度" accessibleLabel="笔迹透明度" opacity={.25} mixed onChange={onChange} />);
  expect(screen.getByRole("slider", { name: "笔迹透明度" })).toHaveAttribute("aria-valuetext", "混合");
  expect(screen.getByText("混合 · 调整后统一")).toBeVisible();
  const percent = screen.getByRole("spinbutton", { name: "笔迹透明度百分比" });
  fireEvent.change(percent, { target: { value: "65" } });
  fireEvent.keyDown(percent, { key: "Enter" });
  expect(onChange).toHaveBeenCalledOnce();
  expect(onChange).toHaveBeenCalledWith(.65);
});

it("reports failed image dimensions as unknown and keeps replacement reachable", () => {
  const object = { id: "image", locked: false } as WhiteboardObject;
  const content: CanonicalContentObject = {
    version: 1, type: "image", status: "failed", assetId: null, sourceUrl: null, mimeType: "image/png", intrinsicWidth: 0, intrinsicHeight: 0,
    crop: { x: 0, y: 0, width: 1, height: 1 }, opacity: 1, borderColor: "#18181B", borderWidth: 0, cornerRadius: 0,
    fileName: "workshop.png", replacementOf: null, failureCode: "TEST_FAILED",
  };
  const replace = vi.fn();
  render(<BoardContentObjectInspector object={object} content={content} readOnly={false} onChange={vi.fn()} onReplaceImage={replace} onEditText={vi.fn()} onEditStructured={vi.fn()} onDuplicate={vi.fn()} onDelete={vi.fn()} />);
  expect(screen.getByTestId("board-image-transfer-status")).toHaveAttribute("role", "status");
  expect(screen.getByTestId("board-image-transfer-status")).toHaveTextContent("上传失败");
  expect(screen.getByText("尺寸未知")).toBeVisible();
  expect(screen.queryByText("0 × 0")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "替换" }));
  expect(replace).toHaveBeenCalledOnce();
});

it("sets opacity slider accent from the neutral primary token", () => {
  const object = { id: "shape", locked: false } as WhiteboardObject;
  const content = { type: "shape", fill: "#FFFFFF", borderColor: "#18181B", borderWidth: 2, borderStyle: "solid", radius: 8, opacity: 1, textColor: "#18181B", horizontalAlign: "center" } as CanonicalContentObject;
  render(<BoardContentObjectInspector object={object} content={content} readOnly={false} onChange={vi.fn()} onReplaceImage={vi.fn()} onEditText={vi.fn()} onEditStructured={vi.fn()} onDuplicate={vi.fn()} onDelete={vi.fn()} />);
  expect((screen.getByRole("slider", { name: "形状透明度" }) as HTMLInputElement).style.accentColor).toBe("hsl(var(--primary))");
});
