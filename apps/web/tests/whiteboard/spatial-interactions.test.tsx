import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type * as Y from "yjs";
import { createWhiteboardDocument, readObjects, rotatedAnchorPoint, SpatialRelationshipCommandPort, WhiteboardCommandOrigin, type PanelMetadata } from "@repo/whiteboard-core";
import { CollaborativeEditor } from "@/components/whiteboard/collaborative-editor";
import type { BoardFabricObject } from "@/components/whiteboard/fabric/board-fabric-object";

vi.mock("@/components/whiteboard/fabric/board-fabric-surface", () => ({
  BoardFabricSurface: ({ objects, onCanvasClick, onCanvasDoubleClick, onSelectionChange, onObjectTransform, onObjectReparent, onPanelHoverChange }: {
    objects: readonly BoardFabricObject[];
    onCanvasClick?: (point: { x: number; y: number }) => void;
    onCanvasDoubleClick?: (point: { x: number; y: number }) => void;
    onSelectionChange: (ids: readonly string[], source: "canvas") => void;
    onObjectTransform: (id: string, geometry: BoardFabricObject["geometry"]) => boolean;
    onObjectReparent?: (id: string, panelId: string | null) => void;
    onPanelHoverChange?: (id: string | null) => void;
  }) => <div data-testid="board-fabric-surface">
    <button data-testid="mock-create-a" onClick={() => onCanvasDoubleClick?.({ x: 100, y: 100 })}>A</button>
    <button data-testid="mock-create-b" onClick={() => onCanvasDoubleClick?.({ x: 420, y: 120 })}>B</button>
    <button data-testid="mock-canvas-click" onClick={() => onCanvasClick?.({ x: 300, y: 240 })}>click</button>
    {objects.map((object) => <button key={object.id} data-testid={`mock-select-${object.id}`} onClick={() => onSelectionChange([object.id], "canvas")}>{object.id}</button>)}
    <button data-testid="mock-select-stickies" onClick={() => onSelectionChange(objects.filter((object) => object.kind === "sticky").map((object) => object.id), "canvas")}>all</button>
    <button data-testid="mock-transform-selected" onClick={() => { const object = objects.find((candidate) => candidate.kind === "sticky"); if (object) onObjectTransform(object.id, { ...object.geometry, x: object.geometry.x + 80, y: object.geometry.y + 40 }); }}>move</button>
    <button data-testid="mock-panel-hover" onClick={() => onPanelHoverChange?.(objects.find((candidate) => candidate.kind === "panel")?.id ?? null)}>hover</button>
    <button data-testid="mock-reparent" onClick={() => { const sticky = objects.find((candidate) => candidate.kind === "sticky"), panel = objects.find((candidate) => candidate.kind === "panel"); if (sticky && panel) onObjectReparent?.(sticky.id, panel.id); }}>reparent</button>
  </div>,
}));

class ResizeObserverMock { observe() {} disconnect() {} }
globalThis.ResizeObserver = ResizeObserverMock as unknown as typeof ResizeObserver;
afterEach(() => cleanup());

function openActions() { const properties = screen.queryByTestId("board-inspector-expand"); if (properties) fireEvent.click(properties); const trigger = screen.getByTestId("board-inspector-actions"); if (trigger.getAttribute("aria-expanded") !== "true") fireEvent.click(trigger); const tab = screen.getByRole("button", { name: "操作" }); fireEvent.click(tab); }
function openProperties() { openActions(); fireEvent.click(screen.getByTestId("board-properties-open")); }

function mount() {
  const doc = createWhiteboardDocument();
  render(<CollaborativeEditor boardId="spatial-board" clientId="web" doc={doc} readOnly={false} title="Spatial" status="已连接" />);
  return doc;
}

function createPanelAndSticky(doc: Y.Doc) {
  // Existing semantic Frames remain editable; R04 removes only new Frame UI.
  act(() => new SpatialRelationshipCommandPort(doc).dispatch({ boardId: "spatial-board", clientId: "fixture", gestureId: "existing-panel", command: { type: "create-panel", id: "existing-panel", geometry: { x: 0, y: 0, width: 400, height: 300, rotation: 0 }, panel: { version: 1, mode: "freeform", autoExpand: true, clipContent: false, padding: 24, gap: 24, columns: 3, flowDirection: "horizontal" } } }));
  const canvas = screen.getByTestId("mock-canvas-click");
  canvas.focus();
  fireEvent.keyDown(canvas,{key:"n"});
  fireEvent.click(screen.getByTestId("mock-canvas-click"));
}

it("creates and edits a semantic Panel, highlights a drop target, and reparents through the spatial port", () => {
  const doc = mount();
  createPanelAndSticky(doc);
  const panel = readObjects(doc).find((object) => object.kind === "frame")!;
  const sticky = readObjects(doc).find((object) => object.kind === "sticky")!;
  expect(panel.extensionData?.spatial).toMatchObject({ mode: "freeform", autoExpand: true, clipContent: false });
  fireEvent.click(screen.getByTestId(`mock-select-${panel.id}`));
  openProperties();
  fireEvent.change(screen.getByLabelText("区域标题"), { target: { value: "Research findings" } });
  fireEvent.change(screen.getByLabelText("区域布局"), { target: { value: "flow" } });
  expect(readObjects(doc).find((object) => object.id === panel.id)?.text).toBe("Research findings");
  expect((readObjects(doc).find((object) => object.id === panel.id)?.extensionData?.spatial as PanelMetadata).mode).toBe("flow");
  fireEvent.click(screen.getByTestId("mock-panel-hover"));
  expect(screen.getByTestId(`panel-drop-highlight-${panel.id}`)).toBeVisible();
  fireEvent.click(screen.getByTestId("mock-reparent"));
  expect(readObjects(doc).find((object) => object.id === sticky.id)?.parentId).toBe(panel.id);
  doc.destroy();
});

it("locks objects against transform and exposes both explicit Panel deletion outcomes", () => {
  const doc = mount();
  createPanelAndSticky(doc);
  const panel = readObjects(doc).find((object) => object.kind === "frame")!, sticky = readObjects(doc).find((object) => object.kind === "sticky")!;
  fireEvent.click(screen.getByTestId("mock-reparent"));
  fireEvent.click(screen.getByTestId(`mock-select-${sticky.id}`));
  openActions();
  fireEvent.click(within(screen.getByTestId("board-spatial-toolbar")).getByRole("button", { name: "锁定" }));
  const before = readObjects(doc).find((object) => object.id === sticky.id)!.geometry;
  fireEvent.click(screen.getByTestId("mock-transform-selected"));
  expect(readObjects(doc).find((object) => object.id === sticky.id)?.geometry).toEqual(before);
  openActions();
  fireEvent.click(within(screen.getByTestId("board-spatial-toolbar")).getByRole("button", { name: "解锁" }));
  fireEvent.click(screen.getByTestId(`mock-select-${panel.id}`));
  openActions();
  fireEvent.click(within(screen.getByTestId("board-spatial-toolbar")).getByRole("button", { name: "删除" }));
  fireEvent.click(screen.getByTestId("board-panel-delete-preserve"));
  expect(readObjects(doc).find((object) => object.id === panel.id)).toBeUndefined();
  expect(readObjects(doc).find((object) => object.id === sticky.id)?.parentId).toBeNull();

  const port = new SpatialRelationshipCommandPort(doc), panel2 = "panel2";
  act(() => { port.dispatch({ boardId: "spatial-board", clientId: "fixture", gestureId: "p2", command: { type: "create-panel", id: panel2, geometry: { x: 0, y: 0, width: 400, height: 300, rotation: 0 }, panel: { version: 1, mode: "freeform", autoExpand: false, clipContent: false, padding: 24, gap: 24, columns: 3, flowDirection: "horizontal" } } }); port.dispatch({ boardId: "spatial-board", clientId: "fixture", gestureId: "r2", command: { type: "reparent", id: sticky.id, parentId: panel2 } }); });
  fireEvent.click(screen.getByTestId(`mock-select-${panel2}`));
  openActions();
  fireEvent.click(within(screen.getByTestId("board-spatial-toolbar")).getByRole("button", { name: "锁定" }));
  expect(readObjects(doc).find((object) => object.id === panel2)?.locked).toBe(true);
  openActions();
  fireEvent.click(within(screen.getByTestId("board-spatial-toolbar")).getByRole("button", { name: "解锁" }));
  expect(readObjects(doc).find((object) => object.id === panel2)?.locked).toBe(false);
  openActions();
  fireEvent.click(within(screen.getByTestId("board-spatial-toolbar")).getByRole("button", { name: "删除" }));
  fireEvent.click(screen.getByTestId("board-panel-delete-cascade"));
  expect(readObjects(doc).find((object) => object.id === sticky.id)).toBeUndefined();
  doc.destroy();
});

it("creates a semantic connector from handles, updates its label/styles, and follows endpoint movement", () => {
  const doc = mount();
  fireEvent.click(screen.getByTestId("mock-create-a"));
  const a = readObjects(doc)[0]!;
  fireEvent.keyDown(screen.getByLabelText("对象文字"), { key: "Escape" });
  fireEvent.click(screen.getByTestId("mock-create-b"));
  const b = readObjects(doc).find((object) => object.id !== a.id)!;
  fireEvent.keyDown(screen.getByLabelText("对象文字"), { key: "Escape" });
  fireEvent.click(screen.getByTestId(`mock-select-${a.id}`));
  act(() => new SpatialRelationshipCommandPort(doc).dispatch({ boardId: "spatial-board", clientId: "fixture", gestureId: "rotate-a", command: { type: "transform", items: [{ id: a.id, geometry: { ...a.geometry, rotation: 90 } }] } }));
  expect(screen.getByTestId(`connector-handle-${a.id}-right`)).toHaveStyle({ left: `${a.geometry.x - a.geometry.height / 2}px`, top: `${a.geometry.y + a.geometry.width}px` });
  const host=screen.getByTestId("collaborative-editor"), handle=screen.getByTestId(`connector-handle-${a.id}-right`);
  host.setPointerCapture=vi.fn();host.hasPointerCapture=vi.fn(()=>true);host.releasePointerCapture=vi.fn();
  const pointer=(type:string,point:{x:number;y:number})=>{const event=new MouseEvent(type,{bubbles:true,cancelable:true,button:0,clientX:point.x,clientY:point.y});Object.defineProperty(event,'pointerId',{value:7});return event;};
  const start=rotatedAnchorPoint({...a,geometry:{...a.geometry,rotation:90}},'right'),end=rotatedAnchorPoint(b,'left');
  expect(handle).not.toHaveAttribute('draggable');
  fireEvent(handle,pointer('pointerdown',start));
  fireEvent(host,pointer('pointermove',end));
  expect(readObjects(doc).filter(object=>object.kind==='connector')).toHaveLength(0);
  fireEvent(host,pointer('pointerup',end));
  expect(readObjects(doc).filter(object=>object.kind==='connector')).toHaveLength(1);
  const edge = readObjects(doc).find((object) => object.kind === "connector")!;
  expect(edge.connector).toMatchObject({ from: a.id, to: b.id, fromAnchor: "right", toAnchor: "left" });
  const before = edge.geometry;
  fireEvent.click(screen.getByTestId("mock-transform-selected"));
  expect(readObjects(doc).find((object) => object.id === edge.id)?.geometry).not.toEqual(before);
  fireEvent.click(screen.getByTestId(`mock-select-${edge.id}`));
  fireEvent.click(screen.getByTestId("board-connector-label-open"));
  fireEvent.change(screen.getByTestId("board-connector-label"), { target: { value: "depends on" } });
  fireEvent.click(screen.getByTestId("board-connector-label-save"));
  fireEvent.click(screen.getByTestId("board-connector-label-open"));
  fireEvent.click(screen.getByTestId("board-connector-path-open"));
  fireEvent.click(screen.getByTestId("board-connector-curve"));
  fireEvent.click(screen.getByTestId("board-connector-pattern-open"));
  fireEvent.click(screen.getByTestId("board-connector-pattern-dotted"));
  fireEvent.click(screen.getByTestId("board-connector-endpoints-open"));
  fireEvent.click(screen.getByTestId("board-connector-start-circle"));
  fireEvent.click(screen.getByTestId("board-connector-end-diamond"));
  openProperties();
  fireEvent.change(screen.getByLabelText("语义关系"), { target: { value: "depends_on" } });
  expect(readObjects(doc).find((object) => object.id === edge.id)?.connector).toMatchObject({ label: "depends on", semanticRelation: "depends_on", type: "curve", lineStyle: "dotted", startStyle: "circle", endStyle: "diamond" });
  openActions();
  fireEvent.click(within(screen.getByTestId("board-spatial-toolbar")).getByRole("button", { name: "锁定" }));
  openProperties();
  expect(screen.getByLabelText("语义关系")).toBeDisabled();
  expect(screen.queryByTestId("board-connector-toolbar")).toBeNull();
  expect(screen.queryByTestId("board-connector-color-open")).toBeNull();
  doc.destroy();
});

it("groups, layers, duplicates the full subgraph, and ungroups through canonical spatial commands", () => {
  const doc = mount();
  fireEvent.click(screen.getByTestId("mock-create-a")); fireEvent.keyDown(screen.getByLabelText("对象文字"), { key: "Escape" });
  fireEvent.click(screen.getByTestId("mock-create-b")); fireEvent.keyDown(screen.getByLabelText("对象文字"), { key: "Escape" });
  fireEvent.click(screen.getByTestId("mock-select-stickies"));
  openActions();
  fireEvent.click(within(screen.getByTestId("board-spatial-toolbar")).getByRole("button", { name: "组合" }));
  const original = readObjects(doc).find((object) => object.kind === "group")!;
  expect(readObjects(doc).filter((object) => object.kind === "sticky").every((object) => object.parentId === original.id)).toBe(true);
  openActions();
  fireEvent.click(screen.getByTestId("board-spatial-duplicate"));
  expect(readObjects(doc).filter((object) => object.kind === "group")).toHaveLength(2);
  expect(readObjects(doc).filter((object) => object.kind === "sticky")).toHaveLength(4);
  openActions();
  fireEvent.click(within(screen.getByTestId("board-spatial-toolbar")).getByRole("button", { name: "置于顶层" }));
  const duplicate = readObjects(doc).filter((object) => object.kind === "group").find((object) => object.id !== original.id)!;
  expect(duplicate.zIndex).toBeGreaterThanOrEqual(original.zIndex ?? 0);
  openActions();
  fireEvent.click(within(screen.getByTestId("board-spatial-toolbar")).getByRole("button", { name: "取消组合" }));
  expect(readObjects(doc).filter((object) => object.kind === "group")).toHaveLength(1);
  expect(readObjects(doc).filter((object) => object.kind === "sticky" && object.parentId === null)).toHaveLength(2);
  doc.destroy();
});

it("preflights multi-delete and commits preserve-free endpoints in one UI transaction", () => {
  const doc = mount();
  fireEvent.click(screen.getByTestId("mock-create-a")); fireEvent.keyDown(screen.getByLabelText("对象文字"), { key: "Escape" });
  fireEvent.click(screen.getByTestId("mock-create-b")); fireEvent.keyDown(screen.getByLabelText("对象文字"), { key: "Escape" });
  const [a, b] = readObjects(doc), port = new SpatialRelationshipCommandPort(doc);
  act(() => {
    port.dispatch({ boardId: "spatial-board", clientId: "fixture", gestureId: "edge", command: { type: "create-connector", id: "edge", relationship: { from: a!.id, to: b!.id, fromAnchor: "right", toAnchor: "left", type: "straight", startStyle: "none", endStyle: "arrow", lineStyle: "solid", label: "", semanticRelation: "" } } });
    port.dispatch({ boardId: "spatial-board", clientId: "fixture", gestureId: "lock-edge", command: { type: "set-locked", objectIds: ["edge"], locked: true } });
  });
  fireEvent.click(screen.getByTestId("mock-select-stickies"));
  const before = readObjects(doc);
  const board = screen.getByTestId("collaborative-editor"); board.focus();
  const blockedTransactions: Y.Transaction[] = [];
  doc.on("afterTransaction", transaction => { if (transaction.origin instanceof WhiteboardCommandOrigin) blockedTransactions.push(transaction); });
  fireEvent.keyDown(board, { key: "Delete" });
  expect(blockedTransactions).toHaveLength(0);
  expect(readObjects(doc)).toEqual(before);
  act(() => port.dispatch({ boardId: "spatial-board", clientId: "fixture", gestureId: "unlock-edge", command: { type: "set-locked", objectIds: ["edge"], locked: false } }));
  const transactions: Y.Transaction[] = [];
  doc.on("afterTransaction", transaction => { if (transaction.origin instanceof WhiteboardCommandOrigin) transactions.push(transaction); });
  openActions();
  fireEvent.click(screen.getByTestId("board-delete-preserve-connectors"));
  expect(readObjects(doc)).toHaveLength(1);
  expect(readObjects(doc)[0]).toMatchObject({ id: "edge", connector: { fromPoint: expect.any(Object), toPoint: expect.any(Object) } });
  expect(transactions).toHaveLength(1);
  doc.destroy();
});

it("keeps multi-selection quiet and restores handles for touch single-selection", () => {
  const doc=mount();fireEvent.click(screen.getByTestId("mock-create-a"));
  fireEvent.keyDown(screen.getByLabelText("对象文字"),{key:"Escape"});
  fireEvent.click(screen.getByTestId("mock-create-b"));fireEvent.keyDown(screen.getByLabelText("对象文字"),{key:"Escape"});
  fireEvent.click(screen.getByTestId("mock-select-stickies"));
  expect(screen.queryAllByTestId(/^connector-handle-/)).toHaveLength(0);
  const a=readObjects(doc)[0]!;fireEvent.click(screen.getByTestId(`mock-select-${a.id}`));
  expect(screen.getAllByTestId(/^connector-handle-/)).toHaveLength(4);
  const handle=screen.getByTestId(`connector-handle-${a.id}-right`);expect(handle).toHaveClass("h-[45px]","w-[45px]");
  const inverseZoom = Number(handle.style.transform.match(/scale\(([^)]+)\)/)?.[1]);
  const boardZoom = Number(handle.parentElement?.style.transform.match(/scale\(([^)]+)\)/)?.[1]);
  expect(inverseZoom).toBeGreaterThan(0);
  expect(boardZoom).toBeGreaterThan(0);
  expect(45 * inverseZoom * boardZoom).toBeGreaterThanOrEqual(44);
  fireEvent.click(handle);
  expect(readObjects(doc).some(object=>object.kind==='connector')).toBe(false);
  const b=readObjects(doc).find(object=>object.id!==a.id)!;
  const pointer=(type:string,x:number,y:number)=>{const event=new MouseEvent(type,{bubbles:true,button:0,clientX:x,clientY:y});Object.defineProperty(event,"pointerId",{value:1});return event;};
  const host=screen.getByTestId("collaborative-editor");
  fireEvent(handle,pointer("pointerdown",a.geometry.x+a.geometry.width,a.geometry.y+a.geometry.height/2));
  fireEvent(host,pointer("pointermove",b.geometry.x,b.geometry.y+b.geometry.height/2));
  expect(readObjects(doc).some(object=>object.kind==='connector')).toBe(false);
  fireEvent(host,pointer("pointerup",b.geometry.x,b.geometry.y+b.geometry.height/2));
  expect(readObjects(doc).find(object=>object.kind==='connector')?.connector).toMatchObject({from:a.id,to:b.id});
  fireEvent.click(screen.getByRole("button", { name: "撤销" }));
  expect(readObjects(doc).some(object=>object.kind==='connector')).toBe(false);
  fireEvent.click(screen.getByRole("button", { name: "重做" }));
  expect(readObjects(doc).find(object=>object.kind==='connector')?.connector).toMatchObject({from:a.id,to:b.id});
});

it("keeps sync text on one line and keeps history in the header and view controls separate from the bottom dock",()=>{
 mount();expect(screen.getByTestId('board-sync-status')).toHaveClass('whitespace-nowrap');
 expect(screen.getByTestId('board-editor-header')).not.toContainElement(screen.getByTestId('board-zoom-fit-board'));
 expect(screen.getByTestId('board-navigation-controls')).toContainElement(screen.getByTestId('board-zoom-fit-board'));
});
