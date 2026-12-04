import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createWhiteboardDocument } from "@repo/whiteboard-core";
import { CollaborativeThinkingEditor } from "@/components/whiteboard/collaborative-thinking-editor";
import { boardToolbarPosition, useBoardToolbarPosition } from "@/components/whiteboard/use-board-toolbar-position";
import { BoardToolPopover } from "@/components/whiteboard/board-tool-popover";
import type { BoardViewport } from "@/components/whiteboard/fabric/board-fabric-object";

let camera: BoardViewport;
vi.mock("@/components/whiteboard/fabric/board-fabric-surface", () => ({ BoardFabricSurface: ({ onViewportChange,onCanvasClick }: { onCanvasClick:(point:{x:number;y:number})=>void;onViewportChange: (viewport: BoardViewport) => void }) => <><button data-testid="test-create" onClick={()=>onCanvasClick({x:400,y:300})}>place</button><button data-testid="test-camera" onClick={() => onViewportChange(camera)}>camera</button></> }));
class ResizeObserverMock { observe() {} disconnect() {} }
beforeEach(() => { vi.stubGlobal("ResizeObserver", ResizeObserverMock); vi.stubGlobal("innerWidth", 1024); vi.stubGlobal("innerHeight", 768); camera = { zoom: 1, panX: 0, panY: 0, fitRequest: 0 }; });
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it("keeps selection compact until properties are opened, then keyboard-resizes the inspector", () => {
  const doc = createWhiteboardDocument();
  render(<CollaborativeThinkingEditor boardId="board" clientId="web" doc={doc} readOnly={false} title="Board" status="已连接" />);
  fireEvent.click(screen.getByTestId("board-add-sticky"));
  fireEvent.click(screen.getByTestId("test-create"));
  const panel = screen.getByTestId("board-context-toolbar");
  expect(panel).toHaveAttribute("data-board-selected-object-panel", "true");
  expect(panel).toHaveAttribute("data-expanded", "false");
  expect(panel).toHaveClass("max-w-[min(27rem,calc(100vw-2rem))]");
  expect(screen.getByTestId("board-inspector-expand")).toBeVisible();
  expect(screen.getByTestId("board-inspector-close")).toBeVisible();
  fireEvent.click(screen.getByTestId("board-inspector-expand"));
  expect(panel.style.left).toMatch(/px$/);
  expect(panel.style.top).toMatch(/px$/);
  const resize = screen.getByTestId("board-inspector-resize");
  fireEvent.keyDown(resize, { key: "ArrowLeft" });
  expect(resize).toHaveAttribute("aria-valuenow", "296");
  fireEvent.click(screen.getByTestId("board-inspector-close"));
  expect(screen.queryByTestId("board-context-toolbar")).toBeNull();
  doc.destroy();
});

it("places the full measured toolbar above an object or below it when the header prevents that", () => {
  const viewport = { zoom: 1, panX: 0, panY: 0, fitRequest: 0 };
  const object = { x: 400, y: 300, width: 180, height: 180 };
  const size = { width: 1024, height: 768 }, toolbar = { width: 370, height: 54 };
  const above = boardToolbarPosition(object, viewport, size, toolbar);
  expect(Number(above.top) + toolbar.height).toBeLessThan(object.y);
  const below = boardToolbarPosition({ ...object, y: 80 }, viewport, size, toolbar);
  expect(Number(below.top)).toBeGreaterThan(80 + object.height);
});

const intersects = (a: { x: number; y: number; width: number; height: number }, b: { x: number; y: number; width: number; height: number }) => a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
const controls = [{ x: 16, y: 64, width: 264, height: 54 }, { x: 16, y: 128, width: 264, height: 54 }];
it.each([{ width: 1440, height: 900 }, { width: 1280, height: 720 }, { width: 1024, height: 768 }])("keeps Fit/Undo and object text clear in $width × $height", (size) => {
  const geometry = { x: 160, y: 200, width: 320, height: 96 }, viewport = { zoom: 1, panX: 0, panY: 0, fitRequest: 0 };
  const style = boardToolbarPosition(geometry, viewport, size, { width: 440, height: 54 }, controls);
  const rect = { x: Number(style.left), y: Number(style.top), width: 440, height: 54 };
  for (const obstacle of [...controls, geometry]) expect(intersects(rect, obstacle)).toBe(false);
});

it("fits an expanded inspector above a bottom-edge note without burying it", () => {
  const selection = { x: 190, y: 514, width: 180, height: 140 };
  const style = boardToolbarPosition(selection, { zoom: 1, panX: 0, panY: 0, fitRequest: 0 },
    { width: 390, height: 844 }, { width: 320, height: 440, expandedHeight: 440 },
    [{ x: 16, y: 80, width: 358, height: 54 }]);
  expect(Number(style.maxHeight)).toBeLessThan(440);
  expect(Number(style.maxHeight)).toBeGreaterThan(160);
  expect(Number(style.top)).toBeGreaterThanOrEqual(134);
  expect(Number(style.top) + Number(style.maxHeight)).toBeLessThan(selection.y);
});

it("keeps the selection toolbar still when opening or switching submenus", () => {
  function Toolbar() {
    const position = useBoardToolbarPosition({ x: 100, y: 0, width: 80, height: 20 },
      { zoom: 1, panX: 0, panY: 0, fitRequest: 0 });
    return <section ref={position.ref} style={position.style} data-testid="selection-toolbar">
      {["first", "second"].map(label => <BoardToolPopover key={label} label={label} placement="above"
        trigger={<button data-testid={label}>{label}</button>}><button>Action {label}</button></BoardToolPopover>)}
    </section>;
  }
  render(<Toolbar />);
  const toolbar = screen.getByTestId("selection-toolbar");
  const originalTop = toolbar.style.top;
  for (const label of ["first", "second"]) {
    fireEvent.click(screen.getByTestId(label));
    expect(screen.getByRole("dialog", { name: label })).toBeVisible();
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(toolbar.style.top).toBe(originalTop);
  }
  fireEvent.click(screen.getByRole("button", { name: "关闭second" }));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(toolbar.style.top).toBe(originalTop);
});

it("clamps a resize before parent reflow and observes subsequent parent-only resizing", () => {
  let frameWidth = 1440;
  const observers: Array<{callback: () => void; nodes: Element[]}> = [];
  vi.stubGlobal("ResizeObserver", class {
    nodes: Element[] = [];
    constructor(readonly callback: () => void) { observers.push(this); }
    observe(node: Element) { this.nodes.push(node); }
    disconnect() {}
  });
  vi.stubGlobal("innerWidth", 1440);vi.stubGlobal("innerHeight", 900);
  vi.spyOn(HTMLElement.prototype,"getBoundingClientRect").mockImplementation(function(this:HTMLElement) {
    const width = this.dataset.testid === "collaborative-editor" ? frameWidth : 432;
    const height = this.dataset.testid === "collaborative-editor" ? 900 : 54;
    return {x:0,y:0,left:0,top:0,right:width,bottom:height,width,height,toJSON:()=>({})};
  });
  function ResizeFixture() {
    const positioned = useBoardToolbarPosition({x:1300,y:300,width:100,height:100},{zoom:1,panX:0,panY:0,fitRequest:0});
    return <section data-testid="collaborative-editor"><aside data-testid="resize-toolbar" ref={positioned.ref} style={positioned.style}/></section>;
  }
  render(<ResizeFixture/>);
  const toolbar=screen.getByTestId("resize-toolbar"),frame=screen.getByTestId("collaborative-editor");
  expect(observers.some(observer=>observer.nodes.includes(frame))).toBe(true);
  vi.stubGlobal("innerWidth",1280);
  fireEvent(window,new Event("resize"));
  expect(Number.parseFloat(toolbar.style.left)+432).toBeLessThanOrEqual(1280);
  frameWidth=900;
  act(()=>observers.at(-1)!.callback());
  expect(Number.parseFloat(toolbar.style.left)+432).toBeLessThanOrEqual(900);
});

it("remeasures a newly keyed toolbar while selection geometry remains present", () => {
  vi.spyOn(HTMLElement.prototype,"getBoundingClientRect").mockImplementation(function(this:HTMLElement) {
    const width=this.dataset.testid==="collaborative-editor"?1024:Number(this.dataset.measureWidth??400);
    return {x:0,y:0,left:0,top:0,right:width,bottom:768,width,height:this.dataset.testid==="collaborative-editor"?768:54,toJSON:()=>({})};
  });
  function RetargetFixture({identity,width}:{identity:string;width:number}) {
    const positioned=useBoardToolbarPosition({x:950,y:300,width:100,height:100},{zoom:1,panX:0,panY:0,fitRequest:0});
    return <section data-testid="collaborative-editor"><aside key={identity} data-testid="retarget-toolbar" data-measure-width={width} ref={positioned.ref} style={positioned.style}/></section>;
  }
  const view=render(<RetargetFixture identity="sticky" width={400}/>);
  view.rerender(<RetargetFixture identity="text" width={432}/>);
  expect(Number.parseFloat(screen.getByTestId("retarget-toolbar").style.left)+432).toBeLessThanOrEqual(1024);
});
