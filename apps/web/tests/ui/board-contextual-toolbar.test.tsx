import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { createRef } from "react";
import { createWhiteboardDocument, executeCommands, readObjects, type WhiteboardObject } from "@repo/whiteboard-core";
import { ObjectContextToolbar } from "@/components/whiteboard/object-context-toolbar";
import { CollaborativeThinkingEditor } from "@/components/whiteboard/collaborative-thinking-editor";
import { toBoardFabricObjects } from "@/components/whiteboard/whiteboard-fabric-projection";
import { BOARD_FILL_COLORS } from "@/components/whiteboard/board-color-palette";
import { BoardSelectedObjectPanel } from "@/components/whiteboard/board-selected-object-panel";
import { BoardContentObjectInspector } from "@/components/whiteboard/board-content-object-inspector";
import type { BoardFabricObject } from "@/components/whiteboard/fabric/board-fabric-object";

vi.mock("@/components/whiteboard/fabric/board-fabric-surface", () => ({
  BoardFabricSurface: ({ objects, onSelectionChange }: { objects: readonly BoardFabricObject[]; onSelectionChange: (ids: readonly string[], source: "canvas" | "outline") => void }) => <div>
    <button data-testid="select-one" onClick={() => onSelectionChange(objects.slice(0, 1).map((object) => object.id), "canvas")}>one</button>
    <button data-testid="select-two" onClick={() => onSelectionChange(objects.slice(0, 2).map((object) => object.id), "canvas")}>two</button>
    <button data-testid="outline-first" onClick={() => objects[0] && onSelectionChange([objects[0].id], "outline")}>outline first</button>
    <button data-testid="outline-second" onClick={() => objects[1] && onSelectionChange([objects[1].id], "outline")}>outline second</button>
  </div>,
}));
class ResizeObserverMock { observe() {} disconnect() {} }
vi.stubGlobal("ResizeObserver", ResizeObserverMock);
afterEach(cleanup);

function openProperties() {
  const overflow = screen.queryByTestId("board-inspector-actions");
  if (overflow) fireEvent.click(overflow);
  else {
    fireEvent.click(screen.getByTestId("board-inspector-expand"));
    return;
  }
  fireEvent.click(screen.getByTestId("board-properties-open"));
}

const sticky: WhiteboardObject = { id: "sticky", schemaVersion: 1, kind: "sticky", geometry: { x: 20, y: 80, width: 180, height: 180, rotation: 0 }, text: "Idea", style: {}, parentId: null, orderKey: "a", extensionData: { thinkingInput: { sticky: { variant: "square", color: "#F8D76E", sizing: "auto-height" } } } };

it("shows Sticky-only direct controls and makes every mutating control unavailable in readonly mode", () => {
  const onStickyChange = vi.fn(), onExperienceChange = vi.fn(), onFutureAction = vi.fn();
  const props = { object: sticky, readOnly: false, actorId: "me", onStickyChange, onTextChange: vi.fn(), onExperienceChange, onGeometryChange: vi.fn(), onClose: vi.fn(), onFutureAction };
  const { rerender } = render(<ObjectContextToolbar {...props} />);
  expect(screen.getByRole("button", { name: "评论" })).toBeEnabled();
  expect(screen.queryByLabelText("新标签")).toBeNull();
  expect(screen.queryByTestId("sticky-quick-color-yellow")).toBeNull();
  fireEvent.click(screen.getByTestId("board-sticky-style-open"));
  expect(screen.getByTestId("sticky-quick-color-yellow")).toBeEnabled();
  expect(screen.getByTestId("context-sticky-circle")).toBeEnabled();
  expect(screen.queryByLabelText("字号")).toBeNull();
  fireEvent.click(screen.getByTestId("context-sticky-circle"));
  expect(onStickyChange).toHaveBeenCalledWith({ variant: "circle" });

  rerender(<ObjectContextToolbar {...props} readOnly />);
  expect(screen.getByTestId("context-sticky-circle")).toBeDisabled();
  expect(screen.getByTestId("sticky-quick-color-yellow")).toBeDisabled();
  openProperties();
  fireEvent.click(screen.getByRole("button", { name: "评论" }));
  expect(onFutureAction).toHaveBeenCalledWith("comment");
  fireEvent.click(screen.getByTestId("board-widget-advanced-format").querySelector("summary")!);
  expect(screen.getByLabelText("便利贴自定义颜色")).toBeDisabled();
});

it("provides adjustable inspector size, compact geometry disclosure and grouped quick actions", () => {
  const onGeometryChange = vi.fn();
  render(<BoardSelectedObjectPanel object={sticky} title="Idea" typeLabel="便利贴" readOnly={false} onClose={vi.fn()} onGeometryChange={onGeometryChange} compactActions={<button type="button" data-testid="board-properties-open">精确属性</button>}><button type="button">样式操作</button></BoardSelectedObjectPanel>);
  const panel = screen.getByTestId("board-context-toolbar");
  expect(panel).toHaveAttribute("aria-label", "便利贴快捷工具");
  expect(panel).toHaveAttribute("data-expanded", "false");
  expect(panel).toHaveClass("w-fit", "max-w-[min(27rem,calc(100vw-2rem))]", "px-1");
  expect(panel).not.toHaveClass("p-1");
  openProperties();
  expect(screen.getByTestId("board-inspector-collapse")).toHaveFocus();
  fireEvent.click(screen.getByTestId("board-inspector-collapse"));
  expect(screen.getByTestId("board-inspector-expand")).toHaveFocus();
  openProperties();
  expect(screen.getByTestId("board-inspector-scroll-content")).toBeVisible();
  expect(screen.getByTestId("board-context-toolbar")).toHaveClass("overflow-clip");
  expect(screen.getByTestId("board-inspector-scroll-content")).toHaveClass("overflow-y-auto");
  screen.getByRole("button", { name: "样式操作" }).focus();
  expect(screen.getByRole("button", { name: "样式操作" })).toHaveFocus();
  expect(screen.getByRole("heading", { name: "Idea" })).toBeVisible();
  const width = screen.getByTestId("board-inspector-resize");
  expect(width).toHaveAttribute("aria-valuenow", "320");
  width.setPointerCapture = vi.fn();
  fireEvent.pointerDown(width, { pointerId: 1, clientX: 100, clientY: 100 });
  fireEvent.pointerMove(width, { pointerId: 1, clientX: 140, clientY: 100 });
  fireEvent.pointerUp(width, { pointerId: 1, clientX: 140, clientY: 100 });
  expect(width).toHaveAttribute("aria-valuenow", "288");
  fireEvent.keyDown(width, { key: "ArrowLeft" });
  expect(width).toHaveAttribute("aria-valuenow", "288");
  const height = screen.getByTestId("board-inspector-resize-height");
  expect(height).toHaveAttribute("aria-valuenow", "440");
  height.setPointerCapture = vi.fn();
  fireEvent.pointerDown(height, { pointerId: 2, clientX: 100, clientY: 100 });
  fireEvent.pointerMove(height, { pointerId: 2, clientX: 100, clientY: 160 });
  fireEvent.pointerUp(height, { pointerId: 2, clientX: 100, clientY: 160 });
  expect(height).toHaveAttribute("aria-valuenow", "500");
  fireEvent.keyDown(height, { key: "ArrowDown" });
  expect(height).toHaveAttribute("aria-valuenow", "524");
  const geometry = screen.getByTestId("board-inspector-geometry");
  expect(geometry).not.toHaveAttribute("open");
  fireEvent.click(within(geometry).getByText("位置与尺寸"));
  const x = screen.getByTestId("board-inspector-geometry-x");
  fireEvent.change(x, { target: { value: "88" } });
  fireEvent.blur(x);
  expect(onGeometryChange).toHaveBeenCalledWith(expect.objectContaining({ x: 88, y: 80, width: 180, height: 180, rotation: 0 }));
});

it("starts text editing from the outline only for explicitly text-editable objects", () => {
  const doc = createWhiteboardDocument();
  const image: WhiteboardObject = { ...sticky, id: "image", kind: "image", orderKey: "a", text: "Evidence", extensionData: { contentObject: { version: 1, type: "image", status: "ready", assetId: "asset_image_1", sourceUrl: null, mimeType: "image/png", intrinsicWidth: 64, intrinsicHeight: 48, crop: { x: 0, y: 0, width: 1, height: 1 }, opacity: 1, borderColor: "#FFFFFF", borderWidth: 0, cornerRadius: 0, fileName: "evidence.png", replacementOf: null, failureCode: null, byteSize: 3, contentDigest: `sha256:${"a".repeat(64)}`, magicMimeType: "image/png", retryCount: 0 } } };
  executeCommands(doc, [{ type: "create", object: image }, { type: "create", object: { ...sticky, id: "note", orderKey: "b" } }], "seed");
  render(<CollaborativeThinkingEditor boardId="board" clientId="web" doc={doc} readOnly={false} title="Board" status="已连接" />);

  fireEvent.click(screen.getByTestId("outline-first"));
  expect(screen.queryByTestId("board-thinking-editor")).toBeNull();
  fireEvent.click(screen.getByTestId("outline-second"));
  expect(screen.getByTestId("board-thinking-editor")).toBeVisible();
  doc.destroy();
});

it("limits the adjustable inspector to the editor container on a narrow viewport", () => {
  const bounds = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    if (this.dataset.testid === "collaborative-editor") return { x: 0, y: 0, left: 0, top: 0, right: 480, bottom: 600, width: 480, height: 600, toJSON: () => ({}) } as DOMRect;
    return { x: 0, y: 0, left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON: () => ({}) } as DOMRect;
  });
  render(<section data-testid="collaborative-editor"><BoardSelectedObjectPanel object={sticky} title="Idea" typeLabel="便利贴" readOnly={false} onClose={vi.fn()} onGeometryChange={vi.fn()} panelRef={createRef<HTMLElement>()} floatingStyle={{ left: 32, top: 72 }} compactActions={<button type="button" data-testid="board-properties-open">精确属性</button>}><div>properties</div></BoardSelectedObjectPanel></section>);
  expect(screen.getByTestId("board-context-toolbar")).toHaveStyle({ left: "32px", top: "72px" });
  openProperties();
  const panel = screen.getByTestId("board-context-toolbar");
  expect(panel).toHaveStyle({ left: "32px", top: "72px", "--board-inspector-max-width": "448px", "--board-inspector-max-height": "480px" });
  expect(panel).not.toHaveClass("max-sm:!bottom-24", "max-sm:!top-auto");
  expect(screen.getByTestId("board-inspector-resize")).toHaveAttribute("aria-valuemax", "448");
  const height = screen.getByTestId("board-inspector-resize-height");
  expect(height).toHaveAttribute("aria-valuemax", "480");
  height.setPointerCapture = vi.fn();
  fireEvent.pointerDown(height, { pointerId: 3, clientX: 100, clientY: 100 });
  fireEvent.pointerMove(height, { pointerId: 3, clientX: 100, clientY: 140 });
  fireEvent.pointerUp(height, { pointerId: 3, clientX: 100, clientY: 140 });
  expect(height).toHaveAttribute("aria-valuenow", "480");
  fireEvent.keyDown(height, { key: "ArrowDown" });
  expect(height).toHaveAttribute("aria-valuenow", "480");
  fireEvent.keyDown(height, { key: "ArrowUp" });
  expect(height).toHaveAttribute("aria-valuenow", "456");
  bounds.mockRestore();
});

it("groups the selected widget's frequent actions separately from detailed properties", () => {
  const onTextChange=vi.fn();
  render(<ObjectContextToolbar object={sticky} readOnly={false} actorId="me" onStickyChange={vi.fn()} onTextChange={onTextChange} onExperienceChange={vi.fn()} onGeometryChange={vi.fn()} onClose={vi.fn()} onFutureAction={vi.fn()} onDuplicate={vi.fn()} onDelete={vi.fn()} />);
  expect(screen.getByTestId("board-object-quick-actions")).toHaveAccessibleName("对象快捷操作");
  expect(screen.getByTestId("board-widget-quick-format")).toBeVisible();
  expect(screen.getByTestId("board-sticky-style-open")).toHaveClass("h-11","w-11");
  expect(screen.getByTestId("board-sticky-text-open")).toHaveClass("h-11","w-11");
  for (const id of ["board-sticky-style-open", "board-sticky-text-open", "board-inspector-actions"]) {
    expect(screen.getByTestId(id).querySelector(".submenu")).toHaveClass("lucide-chevron-up");
  }
  expect(screen.getByTestId("board-inspector-actions")).toHaveClass("min-h-11","min-w-11");
  expect(screen.getByTestId("board-inspector-expand")).toBeVisible();
  expect(screen.getByTestId("board-inspector-close")).toBeVisible();
  expect(screen.queryByTestId("sticky-quick-color-yellow")).toBeNull();
  fireEvent.click(screen.getByTestId("board-sticky-style-open"));
  expect(screen.getByTestId("board-sticky-inspector-style")).toBeVisible();
  expect(screen.getByTestId("sticky-quick-color-yellow")).toBeVisible();
  expect(screen.getByTestId("sticky-quick-color-yellow")).toHaveClass("h-11","w-11");
  fireEvent.click(screen.getByTestId("board-sticky-style-open"));
  fireEvent.click(screen.getByTestId("board-sticky-text-open"));
  fireEvent.click(screen.getByRole("button",{name:"切换粗体"}));
  expect(onTextChange).toHaveBeenCalledWith({preset:"body",bold:true});
  fireEvent.click(screen.getByTestId("board-sticky-text-open"));
  openProperties();
  expect(screen.getByTestId("board-widget-advanced-format")).not.toHaveAttribute("open");
  expect(screen.getByTestId("board-inspector-geometry")).not.toHaveAttribute("open");
  fireEvent.click(screen.getByTestId("board-widget-advanced-format").querySelector("summary")!);
  expect(screen.getByLabelText("便利贴尺寸模式")).toBeVisible();
});

it("offers direct S/M/L sticky sizing through the object's geometry operation", () => {
  const onGeometryChange = vi.fn();
  render(<ObjectContextToolbar object={sticky} readOnly={false} actorId="me" onStickyChange={vi.fn()} onTextChange={vi.fn()} onExperienceChange={vi.fn()} onGeometryChange={onGeometryChange} onClose={vi.fn()} onFutureAction={vi.fn()} />);
  openProperties();
  expect(screen.getByTestId("board-sticky-size-presets")).toBeVisible();
  fireEvent.click(screen.getByTestId("sticky-size-l"));
  expect(onGeometryChange).toHaveBeenCalledWith({ ...sticky.geometry, width: 240, height: 200 });
});

it("exposes type-specific shape appearance controls and updates canonical shape content", () => {
  const shape: WhiteboardObject = { ...sticky, id: "content-shape", kind: "rectangle" };
  const content = { version: 1, type: "shape", variant: "rounded-rectangle", fill: "#FFFFFF", borderColor: "#111111", borderWidth: 2, borderStyle: "solid", opacity: 1, radius: 16, textColor: "#111111", horizontalAlign: "center", verticalAlign: "middle" } as const;
  const onChange = vi.fn();
  render(<BoardContentObjectInspector object={shape} content={content} readOnly={false} onChange={onChange} onReplaceImage={vi.fn()} onEditText={vi.fn()} onEditStructured={vi.fn()} onDuplicate={vi.fn()} onDelete={vi.fn()} />);
  expect(screen.getByTestId("board-shape-properties")).toBeVisible();
  fireEvent.change(screen.getByRole("slider", { name: "形状透明度" }), { target: { value: "0.6" } });
  expect(onChange).toHaveBeenCalledWith({ ...content, opacity: 0.6 });
});

it("exposes the selected Text's common formatting and object actions before detailed controls", () => {
  const text: WhiteboardObject = { ...sticky, id: "text", kind: "text", text: "Heading" };
  const onTextChange = vi.fn();
  render(<ObjectContextToolbar object={text} readOnly={false} actorId="me" onStickyChange={vi.fn()} onTextChange={onTextChange} onExperienceChange={vi.fn()} onGeometryChange={vi.fn()} onClose={vi.fn()} onFutureAction={vi.fn()} onDuplicate={vi.fn()} onDelete={vi.fn()} />);
  expect(screen.getByTestId("board-widget-quick-format")).toBeVisible();
  fireEvent.click(screen.getByTestId("board-inspector-text"));
  expect(screen.getByTestId("board-text-format-controls")).toBeVisible();
  expect(screen.getByTestId("board-format-font-size")).toBeVisible();
  expect(screen.getByTestId("board-format-font-family")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "切换粗体" }));
  expect(onTextChange).toHaveBeenCalledWith({ preset: "body", bold: true });
  openProperties();
  expect(screen.getByTestId("board-widget-advanced-format")).not.toHaveAttribute("open");
  fireEvent.click(screen.getByTestId("board-widget-advanced-format").querySelector("summary")!);
  expect(screen.getByTestId("board-inspector-text")).toBeVisible();
  fireEvent.click(screen.getByTestId("board-text-quick-bold"));
  expect(onTextChange).toHaveBeenCalledWith({ preset: "body", bold: true });
});

it("keeps duplicate and delete available across a transient mutation block while preserving readonly and locked boundaries", () => {
  const text: WhiteboardObject = { ...sticky, id: "text-actions", kind: "text", text: "Heading" };
  const onDuplicate = vi.fn(), onDelete = vi.fn();
  const props = { object: text, readOnly: true, objectActionsDisabled: false, actorId: "me", onStickyChange: vi.fn(), onTextChange: vi.fn(), onExperienceChange: vi.fn(), onGeometryChange: vi.fn(), onClose: vi.fn(), onFutureAction: vi.fn(), onDuplicate, onDelete };
  const { rerender } = render(<ObjectContextToolbar {...props} />);

  fireEvent.click(screen.getByTestId("board-inspector-text"));
  expect(screen.getByRole("button", { name: "切换粗体" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "复制对象" })).toBeEnabled();
  expect(screen.getByRole("button", { name: "删除对象" })).toBeEnabled();
  fireEvent.click(screen.getByRole("button", { name: "复制对象" }));
  fireEvent.click(screen.getByRole("button", { name: "删除对象" }));
  expect(onDuplicate).toHaveBeenCalledOnce();
  expect(onDelete).toHaveBeenCalledOnce();

  rerender(<ObjectContextToolbar {...props} objectActionsDisabled />);
  expect(screen.getByRole("button", { name: "复制对象" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "删除对象" })).toBeDisabled();

  rerender(<ObjectContextToolbar {...props} readOnly={false} objectActionsDisabled={false} object={{ ...text, locked: true }} />);
  expect(screen.getByRole("button", { name: "复制对象" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "删除对象" })).toBeDisabled();
});

it("shows shape-specific fill controls and common duplicate/delete actions for selected widgets", () => {
  const shape: WhiteboardObject = { ...sticky, id: "shape", kind: "rectangle", text: "Plan", style: { fill: "#FFFFFF", stroke: "#111111" } };
  const onStyleChange = vi.fn();
  render(<ObjectContextToolbar object={shape} readOnly={false} actorId="me" onStickyChange={vi.fn()} onTextChange={vi.fn()} onStyleChange={onStyleChange} onExperienceChange={vi.fn()} onGeometryChange={vi.fn()} onClose={vi.fn()} onFutureAction={vi.fn()} onDuplicate={vi.fn()} onDelete={vi.fn()} />);
  openProperties();
  expect(screen.getByRole("heading", { name: "Plan" })).toBeVisible();
  expect(screen.getByTestId("board-generic-quick-format")).toBeVisible();
  fireEvent.change(screen.getByTestId("board-object-fill-color"), { target: { value: "#FF0000" } });
  expect(onStyleChange).toHaveBeenCalledWith({ fill: "#FF0000", stroke: "#111111" });
  fireEvent.change(screen.getByTestId("board-object-stroke-color"), { target: { value: "#0000FF" } });
  expect(onStyleChange).toHaveBeenCalledWith({ fill: "#FFFFFF", stroke: "#0000FF" });
  expect(screen.getByRole("button", { name: "复制对象" })).toBeEnabled();
  expect(screen.getByRole("button", { name: "删除对象" })).toBeEnabled();
  expect(screen.queryByTestId("board-inspector-text")).toBeNull();
});

it("opens the matching object menu when a shape is selected on the Fabric board", () => {
  const doc = createWhiteboardDocument();
  executeCommands(doc, [{ type: "create", object: { ...sticky, id: "shape", kind: "rectangle", text: "Plan", style: { fill: "#FFFFFF" } } }], "seed");
  render(<CollaborativeThinkingEditor boardId="board" clientId="web" doc={doc} readOnly={false} title="Board" status="已连接" />);
  fireEvent.click(screen.getByTestId("select-one"));
  const panel = screen.getByTestId("board-context-toolbar");
  expect(panel).toHaveAttribute("aria-label", "形状快捷工具");
  expect(panel.style.left).toMatch(/px$/);
  expect(panel.style.top).toMatch(/px$/);
  fireEvent.click(screen.getByRole("button", { name: "对象填充颜色" }));
  expect(screen.getByRole("group", { name: "对象填充颜色" })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: `对象填充颜色 ${BOARD_FILL_COLORS[2]}` }));
  expect(readObjects(doc)).toHaveLength(1);
  expect(readObjects(doc)[0]!.style.fill).toBe(BOARD_FILL_COLORS[2]);
  fireEvent.change(screen.getByLabelText("对象填充颜色自定义"), { target: { value: "#123abc" } });
  expect(readObjects(doc)[0]!.style.fill).toBe("#123ABC");
  expect(screen.getByRole("button", { name: "复制对象" })).toBeEnabled();
  expect(screen.getByRole("button", { name: "删除对象" })).toBeEnabled();
  doc.destroy();
});

it("keeps the image edit menu as the single floating inspector for selected image widgets", () => {
  const doc = createWhiteboardDocument();
  const image: WhiteboardObject = { ...sticky, id: "image", kind: "image", text: "Landscape", extensionData: { contentObject: { version: 1, type: "image", status: "ready", assetId: "asset_image_1", sourceUrl: null, mimeType: "image/png", intrinsicWidth: 800, intrinsicHeight: 600, crop: { x: 0, y: 0, width: 1, height: 1 }, opacity: 1, borderColor: "#FFFFFF", borderWidth: 0, cornerRadius: 0, fileName: "landscape.png", replacementOf: null, failureCode: null, byteSize: 3, contentDigest: `sha256:${"a".repeat(64)}`, magicMimeType: "image/png", retryCount: 0 } } };
  executeCommands(doc, [{ type: "create", object: image }], "seed");
  render(<CollaborativeThinkingEditor boardId="board" clientId="web" doc={doc} readOnly={false} title="Board" status="已连接" />);
  fireEvent.click(screen.getByTestId("select-one"));
  expect(screen.getAllByTestId("board-context-toolbar")).toHaveLength(1);
  const panel = screen.getByTestId("board-context-toolbar");
  expect(panel).toHaveAttribute("aria-label", "图片快捷工具");
  expect(panel.style.left).toMatch(/px$/);
  openProperties();
  expect(screen.getByTestId("board-image-properties")).toBeVisible();
  expect(screen.getByRole("slider", { name: "图片裁剪宽度" })).toBeVisible();
  doc.destroy();
});

it("offers Frame size presets while keeping title and layout controls in the same inspector", () => {
  const doc = createWhiteboardDocument();
  const frame: WhiteboardObject = { ...sticky, id: "frame", kind: "frame", text: "Workshop", extensionData: { spatial: { version: 1, mode: "freeform", autoExpand: true, clipContent: false, padding: 24, gap: 24, columns: 3, flowDirection: "horizontal" } } };
  executeCommands(doc, [{ type: "create", object: frame }], "seed");
  render(<CollaborativeThinkingEditor boardId="board" clientId="web" doc={doc} readOnly={false} title="Board" status="已连接" />);
  fireEvent.click(screen.getByTestId("select-one"));
  openProperties();
  expect(screen.getByTestId("board-frame-size-presets")).toBeVisible();
  expect(screen.getByLabelText("区域标题")).toHaveValue("Workshop");
  fireEvent.click(screen.getByTestId("frame-size-l"));
  expect(readObjects(doc).find((object) => object.id === "frame")?.geometry).toMatchObject({ width: 1280, height: 800 });
  doc.destroy();
});

it("derives command availability from selection count and hides single-object controls for a mixed selection", () => {
  const doc = createWhiteboardDocument();
  executeCommands(doc, [{ type: "create", object: sticky }, { type: "create", object: { ...sticky, id: "sticky-2", orderKey: "b", geometry: { ...sticky.geometry, x: 240 } } }], "seed");
  render(<CollaborativeThinkingEditor boardId="board" clientId="web" doc={doc} readOnly={false} title="Board" status="已连接" />);
  fireEvent.click(screen.getByTestId("select-one"));
  expect(screen.queryByTestId("board-shared-properties")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "更多操作" }));
  expect(screen.getByTestId("board-context-toolbar")).toBeVisible();
  expect(within(screen.getByTestId("board-spatial-toolbar")).getByRole("button", { name: "组合" })).toBeDisabled();
  expect(within(screen.getByTestId("board-spatial-toolbar")).getByRole("button", { name: "组合" })).toHaveAttribute("title", "至少选择 2 个对象");
  expect(screen.getByText("组合不可用：至少选择 2 个对象。")).toHaveClass("sr-only");
  fireEvent.click(screen.getByTestId("select-two"));
  fireEvent.click(screen.getByRole("button", { name: "更多操作" }));
  expect(screen.queryByTestId("board-context-toolbar")).toBeNull();
  expect(within(screen.getByTestId("board-spatial-toolbar")).getByRole("button", { name: "组合" })).toBeEnabled();
  doc.destroy();
});

it("explains readonly command unavailability through the toolbar description", () => {
  const doc = createWhiteboardDocument();
  executeCommands(doc, [{ type: "create", object: sticky }], "seed");
  render(<CollaborativeThinkingEditor boardId="board" clientId="viewer" doc={doc} readOnly title="Board" status="已连接" />);
  fireEvent.click(screen.getByTestId("select-one"));
  expect(screen.queryByTestId("board-shared-properties")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "更多操作" }));
  expect(screen.getByTestId("board-spatial-duplicate")).toBeDisabled();
  expect(screen.getByTestId("board-spatial-duplicate")).toHaveAttribute("title", "当前白板为只读");
  expect(screen.getByTestId("board-command-availability")).toHaveTextContent("修改命令不可用：当前白板为只读。");
  doc.destroy();
});

it("hides mutating single-object controls when the selected object is locked", () => {
  const doc = createWhiteboardDocument();
  executeCommands(doc, [{ type: "create", object: { ...sticky, locked: true } }], "seed");
  render(<CollaborativeThinkingEditor boardId="board" clientId="editor" doc={doc} readOnly={false} title="Board" status="已连接" />);
  fireEvent.click(screen.getByTestId("select-one"));
  expect(screen.queryByTestId("board-shared-properties")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "更多操作" }));
  const toolbar = screen.getByTestId("board-context-toolbar");
  expect(within(toolbar).getByTestId("board-sticky-style-open")).toBeEnabled();
  fireEvent.click(within(toolbar).getByTestId("board-sticky-style-open"));
  expect(screen.getByTestId("context-sticky-circle")).toBeDisabled();
  expect(screen.getByTestId("sticky-quick-color-yellow")).toBeDisabled();
  const before = readObjects(doc);
  fireEvent.click(screen.getByTestId("context-sticky-circle"));
  fireEvent.click(screen.getByTestId("sticky-quick-color-yellow"));
  expect(readObjects(doc)).toEqual(before);
  fireEvent.click(screen.getByRole("button", { name: "更多操作" }));
  expect(screen.getByTestId("board-spatial-duplicate")).toBeDisabled();
  expect(screen.getByTestId("board-spatial-duplicate")).toHaveAttribute("title", "选择中包含锁定对象");
  doc.destroy();
});

it('persists Sticky compact text formatting and projects it after rerender',()=>{
 const doc=createWhiteboardDocument();executeCommands(doc,[{type:'create',object:{...sticky,id:'note',text:'Sticky text'}}],'seed');
 render(<CollaborativeThinkingEditor boardId="board" clientId="web" doc={doc} readOnly={false} title="Board" status="已连接" />);
 fireEvent.click(screen.getByTestId('select-one'));
 fireEvent.click(screen.getByTestId('board-sticky-text-open'));
 fireEvent.click(screen.getByRole('button',{name:'切换粗体'}));
 expect(readObjects(doc)[0]?.extensionData).toMatchObject({thinkingInput:{text:{bold:true,preset:'body'}}});
 expect(screen.getByRole('button',{name:'切换粗体'})).toHaveAttribute('aria-pressed','true');
 fireEvent.click(screen.getByRole('button',{name:'切换斜体'}));
 expect(readObjects(doc)[0]?.extensionData).toMatchObject({thinkingInput:{text:{bold:true,italic:true}}});
 fireEvent.click(screen.getByRole('button',{name:'水平居中'}));
 expect(readObjects(doc)[0]?.extensionData).toMatchObject({thinkingInput:{text:{alignment:'center'}}});
 doc.destroy();
});

it.each(["sticky", "text"] as const)("shows the rendered legacy %s font size without writing attributes or visible submenu titles", kind => {
  const object: WhiteboardObject = { ...sticky, kind, style: { ...sticky.style, fontSize: 28 }, extensionData: {} };
  const before = structuredClone(object);
  const onTextChange = vi.fn();
  render(<ObjectContextToolbar object={object} readOnly={false} actorId="me" onStickyChange={vi.fn()} onTextChange={onTextChange} onExperienceChange={vi.fn()} onGeometryChange={vi.fn()} onClose={vi.fn()} onFutureAction={vi.fn()} />);
  fireEvent.click(screen.getByTestId(kind === "sticky" ? "board-sticky-text-open" : "board-inspector-text"));
  expect(screen.getByTestId("board-format-font-size")).toHaveValue(toBoardFabricObjects([object])[0]!.style.fontSize);
  const dialog = screen.getByRole("dialog", { name: kind === "sticky" ? "便利贴文字" : "文字样式" });
  expect(within(dialog).getByText(kind === "sticky" ? "便利贴文字" : "文字样式")).toHaveClass("sr-only");
  expect(within(dialog).getByRole("button", { name: kind === "sticky" ? "关闭便利贴文字" : "关闭文字样式" })).toBeVisible();
  expect(onTextChange).not.toHaveBeenCalled();
  expect(object).toEqual(before);
});


it("keeps board operations available without a presentation viewport action", () => {
  const doc = createWhiteboardDocument();
  render(<CollaborativeThinkingEditor boardId="board" clientId="web" doc={doc} readOnly={false} title="Board" status="已连接" presentationControls={<button>结束演示</button>} />);
  expect(screen.queryByRole("button", { name: /开始演示|结束演示|演示视图|停止演示/ })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "更多白板操作" }));
  expect(screen.queryByTestId("board-present-viewport")).toBeNull();
  expect(screen.queryByRole("button", { name: /开始演示|结束演示|演示视图|停止演示/ })).toBeNull();
  doc.destroy();
});
