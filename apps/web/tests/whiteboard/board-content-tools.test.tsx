import { CollaborativeEditor } from "@/components/whiteboard/collaborative-editor";
import { createHash } from 'node:crypto';
import { act, cleanup, createEvent, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createWhiteboardDocument, executeCommands, readObjects, WhiteboardCommandOrigin } from "@repo/whiteboard-core";
import type { DrawingStroke } from "@repo/whiteboard-core";
import type { BoardFabricObject } from "@/components/whiteboard/fabric/board-fabric-object";
import { drawingEraserTargets } from "@/components/whiteboard/fabric/drawing-hit-test";
import { BOARD_FILL_COLORS } from "@/components/whiteboard/board-color-palette";
import { drawingToolStyle } from "@/components/whiteboard/drawing-tool-style";

vi.mock("@/components/whiteboard/board-comments",()=>({listBoardCommentThreads:async()=>[],dispatchBoardCommentCommand:vi.fn()}));
vi.mock("@/components/whiteboard/fabric/board-fabric-surface", () => ({
  BoardFabricSurface: ({ objects, onSelectionChange, onDrawingComplete, onCanvasClick, onObjectsTransform }: {
    objects: readonly BoardFabricObject[];
    onSelectionChange: (ids: string[], source: "canvas") => void;
    onDrawingComplete?: (input: { tool: "pen" | "marker" | "highlighter" | "eraser"; points: Array<{ x: number; y: number; pressure: number }>; targetObjectIds?: readonly string[] }) => void;
    onCanvasClick?: (point: { x: number; y: number }) => void;
    onObjectsTransform?: (items: Array<{ id: string; geometry: BoardFabricObject["geometry"] }>) => void;
  }) => <div data-testid="board-fabric-surface"><output data-testid="image-preview">{objects.filter(object=>object.kind==="image").map(object=>object.imageAssetUrl).join(",")}</output>
    <button data-testid="select-first" onClick={() => objects[0] && onSelectionChange([objects[0].id], "canvas")}>select</button>
    <button data-testid="draw-stroke" onClick={() => onDrawingComplete?.({ tool: "pen", points: [{ x: 10, y: 20, pressure: .2 }, { x: 50, y: 60, pressure: .9 }] })}>draw</button>
    <button data-testid="draw-outside" onClick={() => onDrawingComplete?.({ tool: "marker", points: [{ x: -40, y: 5, pressure: .4 }, { x: 140, y: 180, pressure: .6 }] })}>draw outside</button>
    <button data-testid="draw-after-move" onClick={() => onDrawingComplete?.({ tool: "pen", points: [{ x: 120, y: 110, pressure: .4 }, { x: 140, y: 130, pressure: .6 }] })}>draw after move</button>
    <button data-testid="draw-after-resize" onClick={() => onDrawingComplete?.({ tool: "pen", points: [{ x: 30, y: 25, pressure: .4 }, { x: 70, y: 35, pressure: .6 }] })}>draw after resize</button>
    <button data-testid="draw-after-rotate" onClick={() => onDrawingComplete?.({ tool: "pen", points: [{ x: 0, y: 30, pressure: .4 }, { x: -20, y: 50, pressure: .6 }] })}>draw after rotate</button>
    <button data-testid="move-first" onClick={() => objects[0] && onObjectsTransform?.([{ id: objects[0].id, geometry: { ...objects[0].geometry, x: 110, y: 100 } }])}>move</button>
    <button data-testid="resize-first" onClick={() => objects[0] && onObjectsTransform?.([{ id: objects[0].id, geometry: { ...objects[0].geometry, width: 80, height: 20 } }])}>resize</button>
    <button data-testid="rotate-first" onClick={() => objects[0] && onObjectsTransform?.([{ id: objects[0].id, geometry: { ...objects[0].geometry, rotation: 90 } }])}>rotate</button>
    <button data-testid="erase-stroke" onClick={() => { const points = [{ x: 20, y: 30, pressure: .5 }, { x: 40, y: 50, pressure: .7 }]; onDrawingComplete?.({ tool: "eraser", points, targetObjectIds: drawingEraserTargets(objects, points, 24) }); }}>erase</button>
    <button data-testid="erase-no-ids" onClick={()=>onDrawingComplete?.({tool:'eraser',points:[{x:0,y:100,pressure:.5},{x:100,y:0,pressure:.5}]})}>erase precise without hints</button>
    <button data-testid="erase-empty" onClick={()=>onDrawingComplete?.({tool:'eraser',points:[{x:300,y:300,pressure:.5},{x:400,y:400,pressure:.5}]})}>erase empty</button>
    <button data-testid="erase-restricted" onClick={()=>onDrawingComplete?.({tool:'eraser',points:[{x:0,y:100,pressure:.5},{x:100,y:0,pressure:.5}],targetObjectIds:['first']})}>erase first only</button>
    <button data-testid="canvas-click" onClick={() => onCanvasClick?.({ x: 200, y: 220 })}>canvas</button>
  </div>,
}));

class ResizeObserverMock { observe() {} disconnect() {} }
globalThis.ResizeObserver = ResizeObserverMock as unknown as typeof ResizeObserver;
const objectUrls = new Map<string, Blob>();
const revokeObjectUrl = vi.fn((url: string) => { objectUrls.delete(url); });
async function readBlobBytes(blob: Blob): Promise<Uint8Array> {
  if (typeof blob.arrayBuffer === "function") return new Uint8Array(await blob.arrayBuffer());
  return new Promise((resolve, reject) => { const reader = new FileReader(); reader.onerror = reject; reader.onload = () => reader.result instanceof ArrayBuffer ? resolve(new Uint8Array(reader.result)) : reject(new Error("read")); reader.readAsArrayBuffer(blob); });
}
beforeEach(() => {
  objectUrls.clear(); revokeObjectUrl.mockClear();
  localStorage.setItem('wsx.sessionToken','test-token');
  const persisted=new Map<string,Uint8Array>();
  vi.stubGlobal('fetch',vi.fn(async(url:RequestInfo|URL,init?:RequestInit)=>{
    if(init?.method==='POST'&&String(url).endsWith('/assets')){
      const file=(init.body as FormData).get('file') as Blob,bytes=await readBlobBytes(file),digest=createHash('sha256').update(bytes).digest('hex'),assetId=`board-image-${digest}`,view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);persisted.set(assetId,bytes);
      return Response.json({assetId,mimeType:file.type,magicMimeType:file.type,byteSize:bytes.length,contentDigest:`sha256:${digest}`,intrinsicWidth:view.getUint32(16),intrinsicHeight:view.getUint32(20),persistence:'durable'});
    }
    const id=String(url).split('/').at(-2),bytes=id?persisted.get(id):undefined;
    return bytes?new Response(new Uint8Array(bytes),{headers:{'content-type':'image/png'}}):new Response(null,{status:404});
  }));
  vi.stubGlobal("URL", class extends globalThis.URL {
    static createObjectURL(blob: Blob) { const url = `blob:verified-${objectUrls.size + 1}`; objectUrls.set(url, blob); return url; }
    static revokeObjectURL(url: string) { revokeObjectUrl(url); }
  });
  vi.stubGlobal("createImageBitmap", vi.fn(async (blob: Blob) => {
    const bytes = await readBlobBytes(blob);
    if (bytes.length <= 24 || bytes[0] !== 0x89 || bytes[1] !== 0x50) throw new Error("decode failed");
    const view = new DataView(bytes.buffer); return { width: view.getUint32(16), height: view.getUint32(20), close: vi.fn() };
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function png(width = 32, height = 24): Uint8Array {
  const bytes = new Uint8Array(32);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const view = new DataView(bytes.buffer); view.setUint32(16, width); view.setUint32(20, height);
  return bytes;
}
function webp(kind: "VP8" | "VP8L" | "VP8X", width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(32);
  bytes.set(new TextEncoder().encode("RIFF")); bytes.set(new TextEncoder().encode("WEBP"), 8);
  if (kind === "VP8X") {
    bytes.set(new TextEncoder().encode("VP8X"), 12);
    const w = width - 1, h = height - 1;
    bytes.set([w & 0xff, (w >> 8) & 0xff, (w >> 16) & 0xff, h & 0xff, (h >> 8) & 0xff, (h >> 16) & 0xff], 24);
  } else if (kind === "VP8L") {
    bytes.set(new TextEncoder().encode("VP8L"), 12); bytes[20] = 0x2f;
    const w = width - 1, h = height - 1;
    bytes[21] = w & 0xff; bytes[22] = ((w >> 8) & 0x3f) | ((h & 0x03) << 6); bytes[23] = (h >> 2) & 0xff; bytes[24] = (h >> 10) & 0x0f;
  } else {
    bytes.set(new TextEncoder().encode("VP8 "), 12); bytes.set([0x9d, 0x01, 0x2a, width & 0xff, (width >> 8) & 0x3f, height & 0xff, (height >> 8) & 0x3f], 23);
  }
  return bytes;
}
const byteBuffer = (bytes: Uint8Array): ArrayBuffer => new Uint8Array(bytes).buffer;

async function setupView() {
  const doc = createWhiteboardDocument();
  const view = render(<CollaborativeEditor boardId="content-board" clientId="content-client" doc={doc} readOnly={false} title="内容板" status="已连接" />);
  return { doc, ...view };
}
function openAppearance() { const trigger = screen.queryByTestId("board-inspector-expand"); if (trigger) fireEvent.click(trigger); }
async function setup() { return (await setupView()).doc; }
function openImagePicker() {
  // The upload input belongs to the actual modal, rather than the permanently mounted dock.
  expect(screen.queryByTestId("board-image-input")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "图片，快捷键 I" }));
  expect(screen.getByTestId("board-image-upload-dialog")).toBeVisible();
  return screen.getByLabelText("上传图片");
}

it("cancels one-shot placement on header commands and preserves explicit canvas placement", async () => {
  const doc = await setup();
  const actions = screen.getByRole("button", { name: "更多白板操作" });
  const canvas = screen.getByTestId("canvas-click");
  for (const kind of ["sticky", "text", "shape"]) {
    fireEvent.click(screen.getByTestId(`board-add-${kind}`));
    fireEvent.keyDown(actions, { key: "Enter" });
    expect(screen.getByTestId("board-tool-select")).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(canvas);
    expect(readObjects(doc)).toHaveLength(0);
  }
  fireEvent.click(screen.getByTestId("board-add-sticky"));
  fireEvent.click(canvas);
  expect(readObjects(doc)).toHaveLength(1);
  doc.destroy();
});

it("opens More from the keyboard without arming a card, then inserts and undoes exactly one chosen item", async () => {
  const doc = await setup();
  const more = screen.getByTestId("board-add-more");
  const canvas = screen.getByTestId("canvas-click");
  more.focus();
  expect(fireEvent.keyDown(more, { key: " ", code: "Space" })).toBe(true);
  expect(screen.getByTestId("board-tool-hand")).toHaveAttribute("aria-pressed", "false");
  fireEvent.click(more, { detail: 0 });
  expect(screen.getByTestId("board-content-tile")).toHaveFocus();
  fireEvent.keyDown(document.activeElement!, { key: "Escape" });
  expect(more).toHaveFocus();
  expect(screen.queryByTestId("board-tool-picker")).toBeNull();

  fireEvent.click(more);
  fireEvent.pointerDown(canvas);
  fireEvent.click(canvas);
  expect(readObjects(doc)).toHaveLength(0);

  fireEvent.click(more);
  fireEvent.click(screen.getByTestId("board-content-icon"));
  expect(screen.queryByTestId("board-tool-picker")).toBeNull();
  expect(more).toHaveFocus();
  fireEvent.click(canvas);
  expect(readObjects(doc)).toHaveLength(1);
  expect(readObjects(doc)[0]?.extensionData?.contentObject).toMatchObject({ type: "icon" });
  fireEvent.click(screen.getByRole("button", { name: "撤销" }));
  expect(readObjects(doc)).toHaveLength(0);
  doc.destroy();
});

it("creates a real shape and structured Tile from the touch-first dock", async () => {
  const doc = await setup();
  fireEvent.click(screen.getByTestId("board-add-shape"));
  fireEvent.click(screen.getByTestId("board-shape-diamond"));
  fireEvent.click(screen.getByTestId("canvas-click"));
  fireEvent.click(screen.getByTestId("board-add-more"));
  fireEvent.click(screen.getByTestId("board-content-tile"));

  const records = readObjects(doc);
  expect(records.some((object) => object.extensionData?.contentObject && (object.extensionData.contentObject as { variant?: string }).variant === "diamond")).toBe(true);
  expect(records.some((object) => object.extensionData?.contentObject && (object.extensionData.contentObject as { type?: string }).type === "tile")).toBe(true);
  expect(screen.getByTestId("board-context-toolbar")).toBeVisible();
  openAppearance();
  fireEvent.click(screen.getByRole("button", { name: "编辑字段" }));
  fireEvent.change(screen.getByTestId("board-structured-title"), { target: { value: "访谈记录" } });
  fireEvent.change(screen.getByTestId("board-structured-details"), { target: { value: JSON.stringify({ description: "直接编辑", fields: [{ key: "owner", label: "负责人", value: "Grace" }], tags: ["research"], status: "active", link: null, actions: ["open"] }) } });
  fireEvent.click(screen.getByTestId("board-structured-save"));
  const tile = readObjects(doc).find((object) => (object.extensionData?.contentObject as { type?: string } | undefined)?.type === "tile")!;
  expect(tile.text).toBe("访谈记录");
  expect(tile.extensionData?.contentObject).toMatchObject({ title: "访谈记录", description: "直接编辑", status: "active", tags: ["research"], fields: [{ key: "owner", value: "Grace" }] });
  doc.destroy();
});

it.each(["locked", "hidden"] as const)("preserves a pending structured edit when a peer changes %s and commits only after release", async state => {
  const doc = await setup();
  fireEvent.click(screen.getByTestId("board-add-more"));
  fireEvent.click(screen.getByTestId("board-content-tile"));
  const before = readObjects(doc)[0]!;
  fireEvent.click(screen.getByRole("button", { name: "编辑" }));
  fireEvent.change(screen.getByLabelText("说明"), { target: { value: "保留的草稿" } });
  const setRemote = (value: boolean) => act(() => executeCommands(doc, [{ type: "state", id: before.id, [state]: value }], "remote-state"));

  setRemote(true);
  fireEvent.click(screen.getByTestId("board-structured-save"));
  expect(screen.getByRole("alert")).toHaveTextContent(state === "locked" ? "对象已锁定" : "对象已隐藏");
  expect(screen.getByLabelText("说明")).toHaveValue("保留的草稿");
  expect(readObjects(doc)[0]!.extensionData).toEqual(before.extensionData);

  setRemote(false);
  fireEvent.click(screen.getByTestId("board-structured-save"));
  expect(screen.queryByTestId("board-structured-save")).toBeNull();
  expect(readObjects(doc)[0]!.extensionData?.contentObject).toMatchObject({ description: "保留的草稿" });
  setRemote(true);
  if (state === "locked") expect(screen.getByRole("button", { name: "编辑" })).toBeDisabled();
  else expect(screen.queryByRole("button", { name: "编辑" })).toBeNull();
  doc.destroy();
});

it("makes all fifteen canonical shape variants reachable from the dock", async () => {
  const doc = await setup();
  fireEvent.click(screen.getByTestId("board-add-shape"));
  for (const [category, variants] of [
    ["基础", ["rectangle", "rounded-rectangle", "circle", "ellipse", "diamond", "triangle", "hexagon"]],
    ["资料", ["cloud", "database", "document"]],
    ["流程", ["process", "decision", "terminator", "data", "predefined-process"]],
  ] as const) {
    fireEvent.click(screen.getByRole("tab", { name: category }));
    expect(screen.getByRole("tab", { name: category })).toHaveAttribute("aria-selected", "true");
    for (const variant of variants) expect(screen.getByTestId(`board-shape-${variant}`)).toBeVisible();
  }
  doc.destroy();
});

it("stores pressure-aware drawing and eraser strokes as vector compositing objects", async () => {
  const doc = await setup();
  fireEvent.click(screen.getByTestId("board-add-draw"));
  fireEvent.click(screen.getByTestId("board-draw-stroke-8"));
  expect(screen.queryByTestId("board-draw-opacity-55")).not.toBeInTheDocument();
  fireEvent.click(screen.getByTestId("board-draw-color-2563eb"));
  fireEvent.click(screen.getByTestId("draw-stroke"));
  const drawing = readObjects(doc)[0]!;
  expect(drawing.kind).toBe("drawing");
  expect(drawing.extensionData?.contentObject).toMatchObject({ type: "drawing", strokes: [{ tool: "pen", width:8, opacity:drawingToolStyle("pen").opacity, color:"#2563EB", points: [{ pressure: .2 }, { pressure: .9 }] }] });
  fireEvent.click(screen.getByTestId("erase-stroke"));
  expect(readObjects(doc)).toHaveLength(1);
  expect(readObjects(doc)[0]?.extensionData?.contentObject).toMatchObject({ type: "drawing", strokes: [{ tool: "pen" }, { tool: "eraser", erases: [expect.any(String)] }] });
  doc.destroy();
});

it('erases precise no-hint geometry once while preserving non-drawing, hidden and locked objects through undo/redo',async()=>{
 const doc=await setup();const stroke:DrawingStroke={id:'vector',tool:'pen',color:'#18181B',width:3,opacity:1,points:[{x:0,y:0,pressure:.5},{x:100,y:100,pressure:.5}]};
 act(()=>executeCommands(doc,['first','second','spoof','hidden','locked'].map(id=>({type:'create' as const,object:{id,schemaVersion:1,kind:id==='spoof'?'sticky' as const:'drawing' as const,geometry:{x:0,y:0,width:100,height:100,rotation:0},style:{},text:'',parentId:null,orderKey:'',hidden:id==='hidden',locked:id==='locked',extensionData:{contentObject:{version:1,type:'drawing',strokes:[stroke]}}}})),'fixture'));
 const baseline=readObjects(doc),transactions:unknown[]=[];doc.on('afterTransaction',transaction=>{if(transaction.origin instanceof WhiteboardCommandOrigin)transactions.push(transaction);});
 fireEvent.click(screen.getByTestId('erase-empty'));expect(readObjects(doc)).toEqual(baseline);expect(transactions).toHaveLength(0);
 fireEvent.click(screen.getByTestId('erase-no-ids'));const erased=readObjects(doc);expect(transactions).toHaveLength(1);
 for(const id of ['first','second'])expect(erased.find(object=>object.id===id)?.extensionData?.contentObject).toMatchObject({strokes:[stroke,{tool:'eraser',erases:['vector']}]});
 for(const id of ['spoof','hidden','locked'])expect(erased.find(object=>object.id===id)).toEqual(baseline.find(object=>object.id===id));
 fireEvent.click(screen.getByRole('button',{name:/^撤销$/}));expect(readObjects(doc)).toEqual(baseline);fireEvent.click(screen.getByRole('button',{name:/^重做$/}));expect(readObjects(doc)).toEqual(erased);
 fireEvent.click(screen.getByRole('button',{name:/^撤销$/}));fireEvent.click(screen.getByTestId('erase-restricted'));expect(readObjects(doc).find(object=>object.id==='second')).toEqual(baseline.find(object=>object.id==='second'));expect(readObjects(doc).find(object=>object.id==='first')).not.toEqual(baseline.find(object=>object.id==='first'));doc.destroy();
});

it('blocked editing rejects geometric erase even when the callback omits target hints',async()=>{
 const {CollaborativeEditor}=await import('@/components/whiteboard/collaborative-editor');const doc=createWhiteboardDocument();executeCommands(doc,[{type:'create',object:{id:'blocked',schemaVersion:1,kind:'drawing',geometry:{x:0,y:0,width:100,height:100,rotation:0},style:{},text:'',parentId:null,orderKey:'',extensionData:{contentObject:{version:1,type:'drawing',strokes:[{id:'vector',tool:'pen',width:3,opacity:1,color:'#18181B',points:[{x:0,y:0,pressure:.5},{x:100,y:100,pressure:.5}]}]}}}}],'fixture');
 render(<CollaborativeEditor boardId="content-board" clientId="content-client" doc={doc} readOnly title="Read only" status="已连接"/>);const baseline=readObjects(doc),transactions:unknown[]=[];doc.on('afterTransaction',transaction=>transactions.push(transaction));fireEvent.click(screen.getByTestId('erase-no-ids'));expect(readObjects(doc)).toEqual(baseline);expect(transactions).toHaveLength(0);doc.destroy();
});

it("hides Frame and legacy shortcuts while exposing the approved Connector entry", async () => {
  const doc=await setup();
  for(const key of ["f","c"])fireEvent.keyDown(window,{key});
  expect(readObjects(doc)).toEqual([]);
  expect(screen.queryByTestId("board-frame-tool-panel")).toBeNull();
  expect(screen.queryByTestId("board-add-panel")).toBeNull();
  expect(screen.queryByTestId("board-add-frame")).toBeNull();
  expect(screen.getByTestId("board-add-connector")).toBeEnabled();
  fireEvent.click(screen.getByTestId("canvas-click"));
  expect(readObjects(doc)).toEqual([]);
  doc.destroy();
});

it("moves selected-object chrome out of the way while Draw is active", async () => {
  const doc=await setup();
  fireEvent.click(screen.getByTestId("board-add-shape"));
  fireEvent.click(screen.getByTestId("board-shape-circle"));
  fireEvent.click(screen.getByTestId("canvas-click"));
  expect(screen.getByTestId("board-context-toolbar")).toBeVisible();
  fireEvent.click(screen.getByTestId("board-add-draw"));
  expect(screen.getByTestId("board-draw-tool-panel")).toBeVisible();
  expect(screen.queryByTestId("board-context-toolbar")).toBeNull();
  fireEvent.click(screen.getByTestId("board-draw-select"));
  expect(screen.getByTestId("board-context-toolbar")).toBeVisible();
  doc.destroy();
});

it("expands an existing drawing around an out-of-bounds stroke without rebasing world points", async () => {
  const { drawingToolStyle } = await import("@/components/whiteboard/drawing-tool-style");
  const doc = await setup();
  fireEvent.click(screen.getByTestId("board-add-draw"));
  fireEvent.click(screen.getByTestId("draw-stroke"));
  fireEvent.click(screen.getByTestId("draw-outside"));

  const drawing = readObjects(doc)[0]!;
  expect(drawing.geometry).toEqual({ x: -40, y: 5, width: 180, height: 175, rotation: 0 });
  expect(drawing.extensionData?.contentObject).toMatchObject({
    type: "drawing",
    strokes: [
      { tool: "pen", points: [{ x: 10, y: 20 }, { x: 50, y: 60 }] },
      { tool: "marker", points: [{ x: -40, y: 5 }, { x: 140, y: 180 }], ...drawingToolStyle("marker") },
    ],
  });
  doc.destroy();
});

it.each([
  { transform: "move-first", draw: "draw-after-move", geometry: { x: 110, y: 100, width: 40, height: 40, rotation: 0 } },
  { transform: "resize-first", draw: "draw-after-resize", geometry: { x: 10, y: 20, width: 80, height: 20, rotation: 0 } },
  { transform: "rotate-first", draw: "draw-after-rotate", geometry: { x: 10, y: 20, width: 40, height: 40, rotation: 90 } },
])("preserves drawing geometry after $transform and a follow-up stroke", async ({ transform, draw, geometry }) => {
  const doc = await setup();
  fireEvent.click(screen.getByTestId("board-add-draw"));
  fireEvent.click(screen.getByTestId("draw-stroke"));
  fireEvent.click(screen.getByTestId(transform));
  fireEvent.click(screen.getByTestId(draw));

  const drawing = readObjects(doc)[0]!;
  expect(drawing.geometry).toEqual(geometry);
  expect((drawing.extensionData?.contentObject as { strokes?: DrawingStroke[] }).strokes?.[1]?.points).toEqual([
    { x: 20, y: 30, pressure: .4 },
    { x: 40, y: 50, pressure: .6 },
  ]);
  doc.destroy();
});

it("keeps an unsupported image file recoverable without creating a broken object", async () => {
  const doc = await setup();
  const input = openImagePicker();
  expect(input).toHaveAccessibleName("上传图片");
  fireEvent.change(input, { target: { files: [new File(["plain"], "notes.txt", { type: "text/plain" })] } });
  expect(screen.getByTestId("board-image-error")).toBeVisible();
  expect(screen.getByTestId("board-image-error")).toHaveTextContent(/请选择 JPG、PNG、WEBP、GIF 或 SVG/);
  expect(readObjects(doc)).toEqual([]);
  doc.destroy();
});

it("creates a verified durable image without writing bytes or blob/data URLs into the shared document", async () => {
  const { doc, unmount } = await setupView();
  const input = openImagePicker();
  fireEvent.change(input, { target: { files: [new File([byteBuffer(png())], "photo.png", { type: "image/png" })] } });
  await waitFor(() => expect(readObjects(doc)).toHaveLength(1));
  const image = readObjects(doc)[0]!;
  expect(image.kind).toBe("image");
  expect(image.extensionData?.contentObject).toMatchObject({ type: "image", status: "ready", assetId: expect.stringMatching(/^board-image-/), sourceUrl: null, fileName: "photo.png", intrinsicWidth: 32, intrinsicHeight: 24, persistence: "durable" });
  expect(JSON.stringify(image)).not.toContain("data:image");
  expect(JSON.stringify(image)).not.toContain("blob:");
  expect(screen.getByText(/图片已持久化/)).toBeVisible();
  openAppearance();
  expect(screen.getByRole("link", { name: "下载" })).toHaveAttribute("href", "blob:verified-1");
  fireEvent.click(screen.getByRole("button", { name: "替换" }));
  await waitFor(() => expect(screen.getByRole("heading", { name: "替换图片" })).toBeVisible());
  fireEvent.change(screen.getByLabelText("上传图片"), { target: { files: [new File([byteBuffer(png(64, 48))], "replacement.png", { type: "image/png" })] } });
  await waitFor(() => expect((readObjects(doc)[0]?.extensionData?.contentObject as { fileName?: string } | undefined)?.fileName).toBe("replacement.png"));
  expect(readObjects(doc)).toHaveLength(1);
  expect(readObjects(doc)[0]).toMatchObject({ id: image.id, extensionData: { contentObject: { replacementOf: image.id, intrinsicWidth: 64, intrinsicHeight: 48 } } });
  expect(revokeObjectUrl).not.toHaveBeenCalled();
  openAppearance();
  expect(screen.getByRole("link", { name: "下载" })).toHaveAttribute("href", "blob:verified-2");
  fireEvent.click(screen.getByRole("button", { name: "撤销" }));
  await waitFor(() => expect((readObjects(doc)[0]?.extensionData?.contentObject as { fileName?: string } | undefined)?.fileName).toBe("photo.png"));
  openAppearance();
  expect(screen.getByRole("link", { name: "下载" })).toHaveAttribute("href", "blob:verified-1");
  fireEvent.click(screen.getByRole("button", { name: "重做" }));
  await waitFor(() => expect((readObjects(doc)[0]?.extensionData?.contentObject as { fileName?: string } | undefined)?.fileName).toBe("replacement.png"));
  openAppearance();
  expect(screen.getByRole("link", { name: "下载" })).toHaveAttribute("href", "blob:verified-2");
  fireEvent.click(screen.getByRole("button", { name: "删除" }));
  expect(revokeObjectUrl).not.toHaveBeenCalled();
  unmount();
  expect(revokeObjectUrl).toHaveBeenCalledWith("blob:verified-1");
  expect(revokeObjectUrl).toHaveBeenCalledWith("blob:verified-2");
  doc.destroy();
});

it("discards a local image decode that completes after editor unmount", async () => {
  let resolveDecode!: (value: { width: number; height: number; close: () => void }) => void;
  const close = vi.fn();
  vi.stubGlobal("createImageBitmap", vi.fn(() => new Promise((resolve) => { resolveDecode = resolve; })));
  const { doc, unmount } = await setupView();
  fireEvent.change(openImagePicker(), { target: { files: [new File([byteBuffer(png())], "late.png", { type: "image/png" })] } });
  await waitFor(() => expect(createImageBitmap).toHaveBeenCalledOnce());
  unmount();
  await act(async () => { resolveDecode({ width: 32, height: 24, close }); await Promise.resolve(); });
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  expect(readObjects(doc)).toEqual([]);
  expect(objectUrls.size).toBe(0);
  doc.destroy();
});

it("retains a shared image asset across duplicate deletion and remote bulk deletion until editor unmount", async () => {
  const { doc, unmount } = await setupView();
  fireEvent.change(openImagePicker(), { target: { files: [new File([byteBuffer(png())], "shared.png", { type: "image/png" })] } });
  await waitFor(() => expect(readObjects(doc)).toHaveLength(1));
  fireEvent.click(screen.getByRole("button", { name: "复制对象" }));
  expect(readObjects(doc)).toHaveLength(2);
  const assetIds = readObjects(doc).map((object) => (object.extensionData?.contentObject as { assetId?: string }).assetId);
  expect(new Set(assetIds).size).toBe(1);
  fireEvent.click(screen.getByRole("button", { name: "删除对象" }));
  expect(readObjects(doc)).toHaveLength(1);
  expect(revokeObjectUrl).not.toHaveBeenCalled();
  act(() => executeCommands(doc, readObjects(doc).map((object) => ({ type: "delete" as const, id: object.id })), "remote-delete"));
  expect(readObjects(doc)).toEqual([]);
  expect(revokeObjectUrl).not.toHaveBeenCalled();
  unmount();
  expect(revokeObjectUrl).toHaveBeenCalledTimes(1);
  doc.destroy();
});

it("uses the verified durable path for clipboard paste", async () => {
  const doc = await setup();
  const pasted = new File([byteBuffer(png(20, 10))], "paste.png", { type: "image/png" });
  fireEvent.paste(screen.getByTestId("collaborative-editor"), { clipboardData: { files: [pasted], getData: () => "" } });
  await waitFor(() => expect(readObjects(doc)).toHaveLength(1));
  expect(readObjects(doc)[0]?.extensionData?.contentObject).toMatchObject({ fileName: "paste.png", status: "ready", intrinsicWidth: 20, intrinsicHeight: 10 });
  doc.destroy();
});

it("uses the verified durable path for file drop", async () => {
  const doc = await setup();
  const dropped = new File([byteBuffer(png(40, 30))], "drop.png", { type: "image/png" });
  const target = screen.getByTestId("collaborative-editor"), drop = createEvent.drop(target);
  Object.defineProperties(drop, { clientX: { value: 300 }, clientY: { value: 240 }, dataTransfer: { value: { files: [dropped], items: [{ kind: "file" }] } } });
  fireEvent(target, drop);
  await waitFor(() => expect(readObjects(doc)).toHaveLength(1));
  expect(readObjects(doc)[0]?.extensionData?.contentObject).toMatchObject({ fileName: "drop.png", status: "ready", intrinsicWidth: 40, intrinsicHeight: 30 });
  doc.destroy();
});

it("decimates a 512-point stroke below the canonical extension budget while preserving endpoints", async () => {
  const { fitDrawingStrokeToExtensionBudget } = await import("@/components/whiteboard/collaborative-thinking-editor");
  const points = Array.from({ length: 512 }, (_, index) => ({ x: index * 1.234567, y: Math.sin(index) * 100.123456, pressure: (index % 10) / 10 }));
  const fitted = fitDrawingStrokeToExtensionBudget([], { id: "max-stroke", tool: "pen", points, color: "#18181B", width: 3, opacity: 1 });
  expect(fitted.points.length).toBeLessThan(512);
  expect(fitted.points[0]).toEqual(points[0]);
  expect(fitted.points.at(-1)).toEqual(points.at(-1));
  expect(new TextEncoder().encode(JSON.stringify({ contentObject: { version: 1, type: "drawing", strokes: [fitted] } })).length).toBeLessThanOrEqual(14_000);
});

it("preserves both endpoints for 513-point and very long deterministic drawing input", async () => {
  const { fitDrawingStrokeToExtensionBudget } = await import("@/components/whiteboard/collaborative-thinking-editor");
  for (const length of [513, 10_000]) {
    const points = Array.from({ length }, (_, index) => ({ x: index, y: index % 17, pressure: .5 }));
    const fitted = fitDrawingStrokeToExtensionBudget([], { id: `stroke-${length}`, tool: "pen", points, color: "#18181B", width: 3, opacity: 1 });
    expect(fitted.points[0]).toEqual(points[0]);
    expect(fitted.points.at(-1)).toEqual(points.at(-1));
    expect(fitted.points.length).toBeLessThanOrEqual(512);
    const maximumGap = Math.max(...fitted.points.slice(1).map((point, index) => point.x - fitted.points[index]!.x));
    expect(maximumGap).toBeLessThanOrEqual(Math.ceil((length - 1) / (fitted.points.length - 1)) + 1);
    expect(new TextEncoder().encode(JSON.stringify({ contentObject: { version: 1, type: "drawing", strokes: [fitted] } })).length).toBeLessThanOrEqual(14_000);
  }
});

it("validates HTTPS image MIME, size, and magic bytes before storing a durable asset reference", async () => {
  const bytes = png(48, 36);
  const assets=fetch;vi.stubGlobal("fetch", vi.fn(async (url:RequestInfo|URL,init?:RequestInit) => String(url).startsWith("https://assets.example.com/")?new Response(byteBuffer(bytes), { status: 206, headers: { "content-type": "image/png", "content-range": `bytes 0-${bytes.length - 1}/${bytes.length}`, "content-length": String(bytes.length) } }):assets(url,init)));
  const doc = await setup();
  fireEvent.click(screen.getByRole("button", { name: "图片，快捷键 I" }));
  fireEvent.change(screen.getByTestId("board-image-url"), { target: { value: "https://assets.example.com/photo.png" } });
  fireEvent.click(screen.getByTestId("board-image-url-apply"));
  await waitFor(() => expect(readObjects(doc)).toHaveLength(1));
  expect(readObjects(doc)[0]?.extensionData?.contentObject).toMatchObject({ type: "image", status: "ready", sourceUrl: null, assetId: expect.stringMatching(/^board-image-/), mimeType: "image/png", byteSize: bytes.length, intrinsicWidth: 48, intrinsicHeight: 36, contentDigest: expect.stringMatching(/^sha256:[a-f0-9]{64}$/), magicMimeType: "image/png", persistence: "durable" });
  openAppearance();
  fireEvent.click(screen.getByRole("button", { name: "编辑裁剪" }));
  fireEvent.change(screen.getByLabelText("宽度 (%)"), { target: { value: "80" } });
  fireEvent.change(screen.getByLabelText("高度 (%)"), { target: { value: "80" } });
  fireEvent.click(screen.getByRole("button", { name: "应用裁剪" }));
  fireEvent.change(screen.getByLabelText("图片透明度"), { target: { value: ".6" } });
  fireEvent.click(screen.getByRole("button", { name: "图片边框粗细 2px" }));
  fireEvent.click(screen.getByRole("button", { name: "图片圆角 20px" }));
  expect(readObjects(doc)[0]?.extensionData?.contentObject).toMatchObject({ crop: { x: 0, y: 0, width: .8, height: .8 }, opacity: .6, borderWidth: 2, cornerRadius: 20 });
  openAppearance();
  expect(screen.getByRole("link", { name: "下载" })).toHaveAttribute("href", "blob:verified-1");
  expect(fetch).toHaveBeenCalledTimes(3);
  expect(fetch).toHaveBeenCalledWith("https://assets.example.com/photo.png", expect.objectContaining({ credentials: "omit", redirect: "error", referrerPolicy: "no-referrer", headers: { Range: "bytes=0-26214399" } }));
  doc.destroy();
});

it("aborts and discards a remote image fetch that completes after editor unmount", async () => {
  const bytes = png(48, 36);
  let resolveFetch!: (value: Response) => void;
  const fetcher = vi.fn((_url: string, init?: RequestInit) => new Promise<Response>((resolve) => {
    resolveFetch = resolve;
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  }));
  vi.stubGlobal("fetch", fetcher);
  const { doc, unmount } = await setupView();
  fireEvent.click(screen.getByRole("button", { name: "图片，快捷键 I" }));
  fireEvent.change(screen.getByTestId("board-image-url"), { target: { value: "https://assets.example.com/late.png" } });
  fireEvent.click(screen.getByTestId("board-image-url-apply"));
  await waitFor(() => expect(fetcher).toHaveBeenCalledOnce());
  const signal = fetcher.mock.calls[0]![1]!.signal!;
  unmount();
  expect(signal.aborted).toBe(true);
  await act(async () => {
    resolveFetch(new Response(byteBuffer(bytes), { status: 206, headers: { "content-type": "image/png", "content-range": `bytes 0-${bytes.length - 1}/${bytes.length}`, "content-length": String(bytes.length) } }));
    await Promise.resolve();
  });
  expect(readObjects(doc)).toEqual([]);
  expect(objectUrls.size).toBe(0);
  doc.destroy();
});

it("verifies JPEG, GIF, WEBP and sanitizes SVG into the exact displayed bytes", async () => {
  const { verifyBoardImageBytes } = await import("@/components/whiteboard/board-content-adapter");
  const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x00, 0x10, 0x00, 0x20]);
  const gif = new Uint8Array(10); gif.set(new TextEncoder().encode("GIF89a")); new DataView(gif.buffer).setUint16(6, 30, true); new DataView(gif.buffer).setUint16(8, 20, true);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="80" height="60"><script>alert(1)</script><image href="https://tracker.example/x"/><rect width="80" height="60"/></svg>`;
  await expect(verifyBoardImageBytes(new Blob([byteBuffer(jpeg)]), "image/jpeg", async () => ({ width: 32, height: 16 }))).resolves.toMatchObject({ intrinsicWidth: 32, intrinsicHeight: 16 });
  await expect(verifyBoardImageBytes(new Blob([byteBuffer(gif)]), "image/gif", async () => ({ width: 30, height: 20 }))).resolves.toMatchObject({ intrinsicWidth: 30, intrinsicHeight: 20 });
  for (const kind of ["VP8", "VP8L", "VP8X"] as const) await expect(verifyBoardImageBytes(new Blob([byteBuffer(webp(kind, 64, 48))]), "image/webp", async () => ({ width: 64, height: 48 }))).resolves.toMatchObject({ intrinsicWidth: 64, intrinsicHeight: 48 });
  const sanitized = await verifyBoardImageBytes(new Blob([svg]), "image/svg+xml");
  expect(sanitized).toMatchObject({ intrinsicWidth: 80, intrinsicHeight: 60 });
  expect(new TextDecoder().decode(sanitized.bytes)).not.toMatch(/script|tracker\.example/);
});

it("rejects header-only raster fakes and closes decoded bitmaps on dimension rejection", async () => {
  const { verifyBoardImageBytes } = await import("@/components/whiteboard/board-content-adapter");
  const fakePng = png().subarray(0, 24);
  const fakeJpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x00, 0x10, 0x00, 0x20]);
  const fakeGif = new Uint8Array(10); fakeGif.set(new TextEncoder().encode("GIF89a")); new DataView(fakeGif.buffer).setUint16(6, 30, true); new DataView(fakeGif.buffer).setUint16(8, 20, true);
  await expect(verifyBoardImageBytes(new Blob([byteBuffer(fakePng)]), "image/png")).rejects.toThrow("IMAGE_DECODE_FAILED");
  await expect(verifyBoardImageBytes(new Blob([byteBuffer(fakeJpeg)]), "image/jpeg")).rejects.toThrow("IMAGE_DECODE_FAILED");
  await expect(verifyBoardImageBytes(new Blob([byteBuffer(fakeGif)]), "image/gif")).rejects.toThrow("IMAGE_DECODE_FAILED");
  const close = vi.fn();
  await expect(verifyBoardImageBytes(new Blob([byteBuffer(png())]), "image/png", async () => ({ width: 100_000, height: 100_000, close }))).rejects.toThrow("IMAGE_DIMENSIONS_INVALID");
  expect(close).toHaveBeenCalledOnce();
  const mismatchClose = vi.fn();
  await expect(verifyBoardImageBytes(new Blob([byteBuffer(png())]), "image/png", async () => ({ width: 31, height: 24, close: mismatchClose }))).rejects.toThrow("IMAGE_DIMENSIONS_MISMATCH");
  expect(mismatchClose).toHaveBeenCalledOnce();
  const oversized = png(32_769, 24), decoder = vi.fn(async () => ({ width: 32_769, height: 24, close: vi.fn() }));
  await expect(verifyBoardImageBytes(new Blob([byteBuffer(oversized)]), "image/png", decoder)).rejects.toThrow("IMAGE_DIMENSIONS_INVALID");
  expect(decoder).not.toHaveBeenCalled();
  const unknownWebp = new Uint8Array(32); unknownWebp.set(new TextEncoder().encode("RIFF")); unknownWebp.set(new TextEncoder().encode("WEBP"), 8); unknownWebp.set(new TextEncoder().encode("JUNK"), 12);
  const webpDecoder = vi.fn(async () => ({ width: 32, height: 24, close: vi.fn() }));
  await expect(verifyBoardImageBytes(new Blob([byteBuffer(unknownWebp)]), "image/webp", webpDecoder)).rejects.toThrow("IMAGE_DIMENSIONS_INVALID");
  expect(webpDecoder).not.toHaveBeenCalled();
  for (const kind of ["VP8", "VP8L", "VP8X"] as const) {
    const oversizedWebpDecoder = vi.fn(async () => ({ width: 32_769, height: 24, close: vi.fn() }));
    const dimensions = kind === "VP8X" ? [32_769, 24] as const : [16_383, 16_383] as const;
    await expect(verifyBoardImageBytes(new Blob([byteBuffer(webp(kind, dimensions[0], dimensions[1]))]), "image/webp", oversizedWebpDecoder)).rejects.toThrow("IMAGE_DIMENSIONS_INVALID");
    expect(oversizedWebpDecoder).not.toHaveBeenCalled();
  }
});

it("aborts and disposes the Image fallback decoder without retaining its temporary URL", async () => {
  const { browserRasterDecoder } = await import("@/components/whiteboard/board-content-adapter");
  vi.stubGlobal("createImageBitmap", undefined);
  let imageInstance: { onload: (() => void) | null; onerror: (() => void) | null; src: string } | undefined;
  vi.stubGlobal("Image", class { naturalWidth = 32; naturalHeight = 24; onload: (() => void) | null = null; onerror: (() => void) | null = null; private value = ""; constructor() { imageInstance = this; } set src(value: string) { this.value = value; } get src() { return this.value; } });
  const controller = new AbortController();
  const pending = browserRasterDecoder(new Blob([byteBuffer(png())], { type: "image/png" }), controller.signal);
  expect(imageInstance?.src).toBe("blob:verified-1");
  controller.abort();
  await expect(pending).rejects.toThrow("IMAGE_DECODE_ABORTED");
  expect(imageInstance?.src).toBe("");
  expect(revokeObjectUrl).toHaveBeenCalledWith("blob:verified-1");
});

it("times out and disposes a stalled Image fallback decode", async () => {
  const { browserRasterDecoder } = await import("@/components/whiteboard/board-content-adapter");
  vi.stubGlobal("createImageBitmap", undefined);
  let imageInstance: { src: string } | undefined;
  vi.stubGlobal("Image", class { naturalWidth = 0; naturalHeight = 0; onload: (() => void) | null = null; onerror: (() => void) | null = null; private value = ""; constructor() { imageInstance = this; } set src(value: string) { this.value = value; } get src() { return this.value; } });
  vi.useFakeTimers();
  try {
    const pending = browserRasterDecoder(new Blob([byteBuffer(png())], { type: "image/png" }));
    const rejection = expect(pending).rejects.toThrow("IMAGE_DECODE_TIMEOUT");
    await vi.advanceTimersByTimeAsync(15_000);
    await rejection;
    expect(imageInstance?.src).toBe("");
    expect(revokeObjectUrl).toHaveBeenCalledWith("blob:verified-1");
  } finally { vi.useRealTimers(); }
});

it("rejects malformed partial responses before creating an image object", async () => {
  const bytes = png();
  vi.stubGlobal("fetch", vi.fn(async () => new Response(byteBuffer(bytes), { status: 206, headers: { "content-type": "image/png", "content-range": `bytes 8-${bytes.length + 7}/${bytes.length + 8}` } })));
  const doc = await setup();
  fireEvent.click(screen.getByRole("button", { name: "图片，快捷键 I" }));
  fireEvent.change(screen.getByTestId("board-image-url"), { target: { value: "https://assets.example.com/photo.png" } });
  fireEvent.click(screen.getByTestId("board-image-url-apply"));
  await waitFor(() => expect(screen.getByTestId("board-image-error")).toHaveTextContent("图片未添加。请检查文件、HTTPS 地址或跨域权限后重试。"));
  expect(screen.getByRole("button", { name: "重试" })).toBeEnabled();
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(fetch).toHaveBeenCalledWith("https://assets.example.com/photo.png", expect.objectContaining({ credentials: "omit", headers: { Range: "bytes=0-26214399" } }));
  expect(createImageBitmap).not.toHaveBeenCalled();
  expect(objectUrls.size).toBe(0);
  // Establish the precise rejection behind the shared UI error: no malformed range reaches decode or upload.
  const { inspectRemoteImageUrl } = await import("@/components/whiteboard/board-content-adapter");
  await expect(inspectRemoteImageUrl("https://assets.example.com/photo.png")).rejects.toThrow("IMAGE_RANGE_INVALID");
  expect(readObjects(doc)).toEqual([]);
  doc.destroy();
});

it("applies contextual color and duplicates with a 24px offset", async () => {
  const doc = await setup();
  fireEvent.click(screen.getByTestId("board-add-shape"));
  expect(readObjects(doc)).toHaveLength(0);
  fireEvent.click(screen.getByTestId("canvas-click"));
  const source = readObjects(doc)[0]!;
  openAppearance();
  fireEvent.click(screen.getByRole("button", { name: `形状填充色 ${BOARD_FILL_COLORS[2]}` }));
  expect(readObjects(doc).find((item) => item.id === source.id)?.extensionData?.contentObject).toMatchObject({ fill: BOARD_FILL_COLORS[2] });
  fireEvent.change(screen.getByLabelText("形状填充色自定义"), { target: { value: "#93C5FD" } });
  expect(readObjects(doc).find((item) => item.id === source.id)?.extensionData?.contentObject).toMatchObject({ fill: "#93C5FD" });
  fireEvent.click(screen.getByRole("button", { name: "形状边框样式 dashed" }));
  fireEvent.change(screen.getByLabelText("形状文字对齐"), { target: { value: "left" } });
  expect(readObjects(doc).find((item) => item.id === source.id)?.extensionData?.contentObject).toMatchObject({ borderStyle: "dashed", horizontalAlign: "left", verticalAlign: "middle" });
  fireEvent.click(screen.getByRole("button", { name: "复制" }));
  const records = readObjects(doc);
  expect(records).toHaveLength(2);
  const duplicate = records.find((record) => record.id !== source.id)!;
  expect(duplicate.geometry.x).toBe(source.geometry.x + 24);
  expect(duplicate.geometry.y).toBe(source.geometry.y + 24);
  doc.destroy();
});

it("instantiates a template as one stable object set", async () => {
  const doc = await setup();
  fireEvent.click(screen.getByTestId("board-add-more"));
  fireEvent.click(screen.getByTestId("board-content-template"));
  const objects = readObjects(doc);
  expect(objects).toHaveLength(3);
  const instance = (objects[0]?.extensionData?.templateInstance as { instanceId: string } | undefined)?.instanceId;
  expect(instance).toBeTruthy();
  expect(objects.map((object) => object.id).sort()).toEqual([`${instance}-tile-1`, `${instance}-tile-2`, `${instance}-tile-3`]);
  doc.destroy();
});

it("rehydrates a persisted image in a fresh editor session",async()=>{
  const {doc,unmount}=await setupView();
  fireEvent.change(openImagePicker(),{target:{files:[new File([byteBuffer(png())],'shared.png',{type:'image/png'})]}});
  await waitFor(()=>expect(screen.getByTestId('image-preview').textContent).toMatch(/^blob:/));
  const first=screen.getByTestId('image-preview').textContent,assetId=(readObjects(doc)[0]!.extensionData!.contentObject as {assetId:string}).assetId;
  unmount();expect(objectUrls.size).toBe(0);
  const {CollaborativeEditor}=await import('@/components/whiteboard/collaborative-editor');
  const peer=render(<CollaborativeEditor boardId="content-board" clientId="peer-client" currentUserId="peer" doc={doc} readOnly title="Peer" status="已连接"/>);
  await waitFor(()=>expect(screen.getByTestId('image-preview').textContent).toMatch(/^blob:/));
  expect(vi.mocked(fetch).mock.calls.filter(([url])=>String(url).includes(`/${assetId}/content`))).toHaveLength(2);
  expect(first).toMatch(/^blob:/);peer.unmount();expect(objectUrls.size).toBe(0);doc.destroy();
});
it("never creates ready canonical content when durable upload fails",async()=>{
  vi.stubGlobal('fetch',vi.fn(async()=>new Response(null,{status:503})));
  const {doc,unmount}=await setupView();fireEvent.change(openImagePicker(),{target:{files:[new File([byteBuffer(png())],'fail.png',{type:'image/png'})]}});
  await waitFor(()=>{ expect(screen.getByTestId("board-image-error")).toBeVisible(); expect(screen.getByTestId("board-image-error")).toHaveTextContent(/图片未保存/); });expect(readObjects(doc)).toEqual([]);expect(objectUrls.size).toBe(0);unmount();doc.destroy();
});
it("exposes the import callback in the editor header",async()=>{
  const {CollaborativeEditor}=await import('@/components/whiteboard/collaborative-editor'),doc=createWhiteboardDocument(),onImport=vi.fn();
  const view=render(<CollaborativeEditor boardId="content-board" clientId="client" doc={doc} readOnly={false} title="Board" status="已连接" onImport={onImport}/>);
  fireEvent.pointerDown(screen.getByTestId('board-title-menu'),{button:0,ctrlKey:false});
  const button=await screen.findByTestId('board-import-open');fireEvent.click(button);expect(onImport).toHaveBeenCalledOnce();view.unmount();doc.destroy();
});

it("retries a failed canvas drop at its original coordinates with the original file", async()=>{
 const doc=await setup();const transport=fetch;let fail=true;
 vi.stubGlobal('fetch',vi.fn((url:RequestInfo|URL,init?:RequestInit)=>init?.method==='POST'&&fail?(fail=false,Promise.resolve(new Response(null,{status:503}))):transport(url,init)));
 const file=new File([byteBuffer(png(40,30))],'retry-drop.png',{type:'image/png'}),drop=createEvent.drop(screen.getByTestId('collaborative-editor'));
 Object.defineProperties(drop,{clientX:{value:300},clientY:{value:240},dataTransfer:{value:{files:[file],items:[{kind:'file'}]}}});
 fireEvent(screen.getByTestId('collaborative-editor'),drop);
 const retry=await screen.findByRole('button',{name:'重试文件'});expect(readObjects(doc)).toHaveLength(0);
 expect(screen.queryByTestId('board-image-upload-dialog')).toBeNull();fireEvent.click(retry);
 await waitFor(()=>expect(readObjects(doc)).toHaveLength(1));
 expect(readObjects(doc)[0]).toMatchObject({geometry:{x:140,y:120},extensionData:{contentObject:{fileName:'retry-drop.png',intrinsicWidth:40,intrinsicHeight:30}}});
 expect(screen.queryByTestId('board-file-upload-status')).toBeNull();doc.destroy();
});

it("does not cancel the first upload when another entrypoint fires while it is busy",async()=>{
 const {doc}=await setupView();let finish!:(value:unknown)=>void;
 const decode=vi.fn(()=>new Promise(resolve=>{finish=resolve;}));vi.stubGlobal('createImageBitmap',decode);
 fireEvent.click(screen.getByTestId('board-add-image'));
 const input=screen.getByTestId('board-image-input');const file=new File([byteBuffer(png())],'first.png',{type:'image/png'});
 fireEvent.change(input,{target:{files:[file]}});
 await waitFor(()=>expect(decode).toHaveBeenCalledTimes(1));
 fireEvent.paste(screen.getByTestId('collaborative-editor'),{clipboardData:{files:[new File([byteBuffer(png())],'second.png',{type:'image/png'})],getData:()=>''}});
 expect(decode).toHaveBeenCalledTimes(1);expect(input).toBeDisabled();
 await act(async()=>finish({width:32,height:24,close:vi.fn()}));
 await waitFor(()=>expect(readObjects(doc)).toHaveLength(1));
 expect(readObjects(doc)[0]?.extensionData?.contentObject).toMatchObject({fileName:'first.png'});doc.destroy();
});

it("does not upload or commit after readonly changes during image decoding",async()=>{
 const {doc,rerender}=await setupView();let finish!:(value:unknown)=>void;
 vi.stubGlobal('createImageBitmap',vi.fn(()=>new Promise(resolve=>{finish=resolve;})));
 fireEvent.click(screen.getByTestId('board-add-image'));
 fireEvent.change(screen.getByTestId('board-image-input'),{target:{files:[new File([byteBuffer(png())],'revoked.png',{type:'image/png'})]}});
 await waitFor(()=>expect(finish).toBeDefined());
 const {CollaborativeEditor}=await import('@/components/whiteboard/collaborative-editor');
 rerender(<CollaborativeEditor boardId="content-board" clientId="content-client" doc={doc} readOnly title="内容板" status="只读"/>);
 await act(async()=>finish({width:32,height:24,close:vi.fn()}));
 expect(readObjects(doc)).toHaveLength(0);
 expect(vi.mocked(fetch).mock.calls.filter(([,init])=>init?.method==='POST')).toHaveLength(0);
 expect(screen.queryByTestId('board-image-input')).toBeNull();expect(screen.queryByRole('dialog',{name:'添加图片'})).toBeNull();doc.destroy();
});

it("accepts a modal file drop through the durable image upload path",async()=>{
 const doc=await setup();fireEvent.click(screen.getByTestId('board-add-image'));
 const dialog=screen.getByRole('dialog');const drop=createEvent.drop(dialog);
 Object.defineProperty(drop,'dataTransfer',{value:{files:[new File([byteBuffer(png())],'dialog-drop.png',{type:'image/png'})],types:['Files']}});
 fireEvent(dialog,drop);await waitFor(()=>expect(readObjects(doc)).toHaveLength(1));
 expect(readObjects(doc)[0]?.extensionData?.contentObject).toMatchObject({fileName:'dialog-drop.png',persistence:'durable'});doc.destroy();
});

it("erases only hit unlocked drawings in one undo/redo gesture without selecting them",async()=>{
 const doc=await setup();
 const content={version:1,type:'drawing',strokes:[{id:'ink',tool:'pen',width:3,color:'#18181B',opacity:1,points:[{x:10,y:20,pressure:.5},{x:50,y:60,pressure:.5}]}]};
 act(()=>executeCommands(doc,[0,1,2].map(index=>({type:'create' as const,object:{id:`drawing-${index}`,schemaVersion:1 as const,kind:'drawing' as const,geometry:{x:10+index*5,y:20+index*5,width:40,height:40,rotation:0},text:'',style:{},parentId:null,orderKey:String(index),locked:index===2,extensionData:{contentObject:content}}})),'seed'));
 fireEvent.click(screen.getByTestId('erase-stroke'));
 const strokes=(index:number)=>(readObjects(doc).find(object=>object.id===`drawing-${index}`)!.extensionData!.contentObject as {strokes:unknown[]}).strokes;
 expect(strokes(0)).toHaveLength(2);expect(strokes(1)).toHaveLength(2);expect(strokes(2)).toHaveLength(1);
 fireEvent.click(screen.getByRole('button',{name:'撤销'}));
 expect(strokes(0)).toHaveLength(1);expect(strokes(1)).toHaveLength(1);expect(strokes(2)).toHaveLength(1);
 fireEvent.click(screen.getByRole('button',{name:'重做'}));
 expect(strokes(0)).toHaveLength(2);expect(strokes(1)).toHaveLength(2);expect(strokes(2)).toHaveLength(1);doc.destroy();
});

it("retains the original replacement target when retrying after the image dialog closes",async()=>{
 const doc=await setup();fireEvent.click(screen.getByTestId('board-add-image'));const input=screen.getByTestId('board-image-input');
 fireEvent.change(input,{target:{files:[new File([byteBuffer(png())],'original.png',{type:'image/png'})]}});
 await waitFor(()=>expect(readObjects(doc)).toHaveLength(1));const original=readObjects(doc)[0]!;
 openAppearance();fireEvent.click(screen.getByRole('button',{name:'替换'}));
 const transport=fetch;let fail=true;vi.stubGlobal('fetch',vi.fn((url:RequestInfo|URL,init?:RequestInit)=>init?.method==='POST'&&fail?(fail=false,Promise.resolve(new Response(null,{status:503}))):transport(url,init)));
 fireEvent.change(screen.getByTestId('board-image-input'),{target:{files:[new File([byteBuffer(png(64,48))],'replacement-retry.png',{type:'image/png'})]}});
 await screen.findByTestId('board-image-retry');fireEvent.click(screen.getByTestId('board-image-close'));
 fireEvent.click(screen.getByTestId('board-image-retry'));
 await waitFor(()=>expect(readObjects(doc)[0]?.extensionData?.contentObject).toMatchObject({fileName:'replacement-retry.png',intrinsicWidth:64}));
 expect(readObjects(doc)).toHaveLength(1);expect(readObjects(doc)[0]!.id).toBe(original.id);expect(readObjects(doc)[0]!.geometry).toEqual(original.geometry);doc.destroy();
});

it("places one Shape per gesture then returns to Select and remembers the variant",async()=>{
 const doc=await setup();
 fireEvent.click(screen.getByTestId("board-add-shape"));
 expect(readObjects(doc)).toHaveLength(0);
 fireEvent.click(screen.getByTestId("board-shape-diamond"));
 fireEvent.click(screen.getByTestId("canvas-click"));
 fireEvent.click(screen.getByTestId("canvas-click"));
 expect(readObjects(doc)).toHaveLength(1);
 expect(screen.getByTestId("board-tool-select")).toHaveAttribute("aria-pressed","true");
 fireEvent.click(screen.getByTestId("board-add-shape"));
 expect(screen.getByTestId("board-shape-diamond")).toHaveAttribute("aria-pressed","true");
 const setData=vi.fn();fireEvent.dragStart(screen.getByTestId("board-add-shape"),{dataTransfer:{setData,effectAllowed:""}});
 expect(setData).toHaveBeenCalledWith("application/x-workspacex-board-tool",JSON.stringify({kind:"shape",variant:"diamond"}));
 doc.destroy();
});

async function setupImageCrop() {
  const doc = await setup();
  fireEvent.change(openImagePicker(), { target: { files: [new File([byteBuffer(png(320, 240))], "crop.png", { type: "image/png" })] } });
  await waitFor(() => expect(screen.queryByTestId("board-image-upload-dialog")).toBeNull());
  const readCrop = () => (readObjects(doc)[0]?.extensionData?.contentObject as { crop: Record<string, number> }).crop;
  const open = () => fireEvent.click(screen.getByRole("button", { name: "裁剪" }));
  const apply = () => fireEvent.click(screen.getByRole("button", { name: "应用裁剪" }));
  const set = (field: string, value: number) => fireEvent.change(screen.getByLabelText(field), { target: { value: String(value) } });
  return { doc, open, apply, set, readCrop };
}

it("opens crop without changing the shared object", async () => {
  const { open, readCrop } = await setupImageCrop();
  open();
  expect(readCrop()).toEqual({ x: 0, y: 0, width: 1, height: 1 });
  expect(screen.getByRole("dialog", { name: "裁剪图片" })).toBeVisible();
});

it("uses the verified original image as the crop preview", async () => {
  const { open } = await setupImageCrop();
  open();
  expect(screen.getByRole("img", { name: "crop.png" })).toHaveAttribute("src", "blob:verified-1");
});

it("allows horizontal crop positioning", async () => {
  const { open, apply, set, readCrop } = await setupImageCrop();
  open();
  set("宽度 (%)", 60);
  set("左侧 (%)", 25);
  apply();
  expect(readCrop()).toMatchObject({ x: .25, width: .6 });
});

it("allows vertical crop positioning", async () => {
  const { open, apply, set, readCrop } = await setupImageCrop();
  open();
  set("高度 (%)", 55);
  set("顶部 (%)", 40);
  apply();
  expect(readCrop()).toMatchObject({ y: .4, height: .55 });
});

it("accepts narrow crop sizes with finer than five percent increments", async () => {
  const { open, apply, set, readCrop } = await setupImageCrop();
  open();
  set("宽度 (%)", 12.5);
  set("高度 (%)", 8.25);
  apply();
  expect(readCrop()).toMatchObject({ width: .125, height: .0825 });
});

it("bounds positioned crops to the bottom and right edges", async () => {
  const { open, apply, set, readCrop } = await setupImageCrop();
  open();
  set("宽度 (%)", 80);
  set("高度 (%)", 75);
  set("左侧 (%)", 99);
  set("顶部 (%)", 99);
  apply();
  expect(readCrop()).toMatchObject({ x: .2, y: .25, width: .8, height: .75 });
});

it("restores the last applied crop in a reopened editor", async () => {
  const { open, apply, set } = await setupImageCrop();
  open();
  set("宽度 (%)", 60);
  apply();
  open();
  expect(screen.getByLabelText("宽度 (%)")).toHaveValue(60);
});

it("keeps crop changes private until apply and supports cancellation", async () => {
  const { open, set, readCrop } = await setupImageCrop();
  open();
  set("宽度 (%)", 66);
  expect(readCrop().width).toBe(1);
  fireEvent.click(screen.getByRole("button", { name: "取消" }));
  expect(readCrop().width).toBe(1);
});

it("resets the crop draft without overwriting the applied crop", async () => {
  const { open, apply, set, readCrop } = await setupImageCrop();
  open();
  set("宽度 (%)", 60);
  apply();
  open();
  fireEvent.click(screen.getByRole("button", { name: "重置裁剪" }));
  expect(screen.getByLabelText("宽度 (%)")).toHaveValue(100);
  expect(readCrop().width).toBe(.6);
});

it("leaves the apply button disabled when the crop is unchanged", async () => {
  const { open } = await setupImageCrop();
  open();
  expect(screen.getByRole("button", { name: "应用裁剪" })).toBeDisabled();
});

it.each([
  { name: "keeps vertical scale during a width-only trim", width: 50, height: 100, x: 0, y: 0, rotation: 0, expected: [0, 0, 160, 240] },
  { name: "keeps horizontal scale during a height-only trim", width: 100, height: 50, x: 0, y: 0, rotation: 0, expected: [0, 0, 320, 120] },
  { name: "anchors remaining pixels after trimming the left edge", width: 75, height: 100, x: 25, y: 0, rotation: 0, expected: [80, 0, 240, 240] },
  { name: "anchors remaining pixels after trimming the top edge", width: 100, height: 75, x: 0, y: 25, rotation: 0, expected: [0, 60, 320, 180] },
  { name: "maps a left trim through a clockwise quarter-turn", width: 75, height: 100, x: 25, y: 0, rotation: 90, expected: [0, 80, 240, 240] },
  { name: "maps a top trim through a counterclockwise quarter-turn", width: 100, height: 75, x: 0, y: 25, rotation: -90, expected: [60, 0, 320, 180] },
  { name: "maps both axes through a half-turn", width: 75, height: 75, x: 25, y: 25, rotation: 180, expected: [-80, -60, 240, 180] },
  { name: "keeps the part of the image selected by a fractional crop", width: 32.5, height: 33.75, x: 12.5, y: 12.5, rotation: 0, expected: [40, 30, 104, 81] },
])("crop $name", async ({ width, height, x, y, rotation, expected }) => {
  const { doc, open, apply, set } = await setupImageCrop();
  const original = readObjects(doc)[0]!;
  act(() => executeCommands(doc, [{ type: "geometry", id: original.id, geometry: { ...original.geometry, x: 0, y: 0, rotation } }], "fixture-position"));
  open();
  set("宽度 (%)", width);
  set("高度 (%)", height);
  set("左侧 (%)", x);
  set("顶部 (%)", y);
  apply();
  const geometry = readObjects(doc)[0]!.geometry;
  expect([geometry.x, geometry.y, geometry.width, geometry.height]).toEqual(expected);
  expect(geometry.rotation).toBe(rotation);
});

it("crop undo and redo restore both the object bounds and the crop in one step", async () => {
  const { doc, open, apply, set, readCrop } = await setupImageCrop();
  const before = readObjects(doc)[0]!.geometry;
  open();
  set("宽度 (%)", 50);
  apply();
  const after = readObjects(doc)[0]!.geometry;
  expect(after.width).toBe(before.width / 2);
  fireEvent.click(screen.getByRole("button", { name: "撤销" }));
  expect(readCrop().width).toBe(1);
  expect(readObjects(doc)[0]!.geometry).toEqual(before);
  fireEvent.click(screen.getByRole("button", { name: "重做" }));
  expect(readCrop().width).toBe(.5);
  expect(readObjects(doc)[0]!.geometry).toEqual(after);
});

it("crop reset restores the full source bounds after multiple crops", async () => {
  const { doc, open, apply, set } = await setupImageCrop();
  const before = readObjects(doc)[0]!.geometry;
  open();
  set("宽度 (%)", 50);
  set("左侧 (%)", 25);
  apply();
  expect(readObjects(doc)[0]!.geometry.width).toBe(before.width / 2);
  open();
  set("高度 (%)", 50);
  set("顶部 (%)", 25);
  apply();
  expect(readObjects(doc)[0]!.geometry.height).toBe(before.height / 2);
  open();
  fireEvent.click(screen.getByRole("button", { name: "重置裁剪" }));
  apply();
  expect(readObjects(doc)[0]!.geometry).toEqual(before);
});

it.each([
  ["a valid image with missing MIME metadata", "unknown.PNG", "", "unknown.PNG"],
  ["an image with a generic MIME metadata value", "generic.png", "application/octet-stream", "generic.png"],
  ["an image with portable PNG aliases", "legacy.png", "image/x-png", "legacy.png"],
  ["a file without a usable name", "   ", "image/png", "图片.png"],
  ["a name rejected by the canonical filename validator", "..", "image/png", "图片.png"],
  ["a long generated name", `${"long".repeat(140)}.png`, "image/png", `${"long".repeat(62)}lon.png`],
])("uploads %s using a canonical image name", async (_label, name, mime, expected) => {
  const doc = await setup();
  fireEvent.change(openImagePicker(), { target: { files: [new File([byteBuffer(png())], name, { type: mime })] } });
  await waitFor(() => expect(readObjects(doc)[0]?.extensionData?.contentObject).toMatchObject({ fileName: expected }));
});

it("routes a pasted image with no MIME through the Board image uploader", async () => {
  const doc = await setup();
  fireEvent.paste(screen.getByTestId("collaborative-editor"), {
    clipboardData: { files: [new File([byteBuffer(png())], "clipboard.PNG")], getData: () => "" },
  });
  await waitFor(() => expect(readObjects(doc)[0]?.kind).toBe("image"));
});

it("routes a dropped image with no MIME through the Board image uploader", async () => {
  const doc = await setup();
  const drop = createEvent.drop(screen.getByTestId("collaborative-editor"), { clientX: 30, clientY: 40 });
  Object.defineProperty(drop, "dataTransfer", { value: { files: [new File([byteBuffer(png())], "dropped.PNG")], types: ["Files"] } });
  Object.defineProperties(drop, { clientX: { value: 30 }, clientY: { value: 40 } });
  fireEvent(screen.getByTestId("collaborative-editor"), drop);
  await waitFor(() => expect(readObjects(doc)[0]?.kind).toBe("image"));
});

it("uses the human-readable basename from an encoded image URL", async () => {
  const originalFetch = fetch;
  vi.stubGlobal("fetch", vi.fn((url: RequestInfo | URL, init?: RequestInit) =>
    String(url).startsWith("https://example.com/") ?
      Promise.resolve(new Response(byteBuffer(png()), { headers: { "content-type": "image/png" } })) :
      originalFetch(url, init)));
  const doc = await setup();
  openImagePicker();
  fireEvent.change(screen.getByTestId("board-image-url"), { target: { value: "https://example.com/my%20photo.png" } });
  fireEvent.click(screen.getByTestId("board-image-url-apply"));
  await waitFor(() => expect(readObjects(doc)[0]?.extensionData?.contentObject).toMatchObject({ fileName: "my photo.png" }));
});

it("keeps URL query values out of the upload queue display", async () => {
  vi.stubGlobal("fetch", vi.fn(() => new Promise(() => {})));
  await setup();
  openImagePicker();
  fireEvent.change(screen.getByTestId("board-image-url"), { target: { value: "https://example.com/photo.png?download=abc123" } });
  fireEvent.click(screen.getByTestId("board-image-url-apply"));
  const queue = screen.getByRole("list", { name: "图片上传进度" });
  expect(queue).toHaveTextContent("photo.png");
  expect(queue).not.toHaveTextContent("abc123");
});

it.each([[1200, 120], [120, 1200]])("inserts a %i×%i image without stretching its natural ratio", async (width, height) => {
  const doc = await setup();
  fireEvent.change(openImagePicker(), { target: { files: [new File([byteBuffer(png(width, height))], "wide-or-tall.png", { type: "image/png" })] } });
  await waitFor(() => expect(readObjects(doc)).toHaveLength(1));
  const geometry = readObjects(doc)[0]!.geometry;
  expect(geometry.width / geometry.height).toBeCloseTo(width / height);
});

function replaceFixtureImage(width: number, height: number) {
  openAppearance();
  fireEvent.click(screen.getByRole("button", { name: "替换" }));
  fireEvent.change(screen.getByLabelText("上传图片"), {
    target: { files: [new File([byteBuffer(png(width, height))], "new-file.png", { type: "image/png" })] },
  });
}

it.each([
  ["opacity", ".6", .6],
  ["borderWidth", "2", 2],
  ["borderColor", "#3355CC", "#3355CC"],
  ["cornerRadius", "20", 20],
] as const)("preserves image %s during replacement", async (field, _label, value) => {
  const { doc } = await setupImageCrop();
  const original = readObjects(doc)[0]!;
  act(() => executeCommands(doc, [{
    type: "extension", id: original.id, key: "contentObject",
    value: { ...(original.extensionData!.contentObject as object), [field]: value },
  }], "fixture-style"));
  replaceFixtureImage(160, 120);
  await waitFor(() => expect(readObjects(doc)[0]?.extensionData?.contentObject).toMatchObject({ fileName: "new-file.png", [field]: value }));
});

it.each([[120, 480, 0], [480, 120, 90]])("centers a %i×%i replacement inside its previous rotated footprint", async (width, height, rotation) => {
  const { doc } = await setupImageCrop();
  const original = readObjects(doc)[0]!;
  act(() => executeCommands(doc, [{ type: "geometry", id: original.id, geometry: { width: 320, height: 240, x: 100, y: 200, rotation } }], "fixture-orientation"));
  replaceFixtureImage(width, height);
  await waitFor(() => expect(readObjects(doc)[0]?.extensionData?.contentObject).toMatchObject({ fileName: "new-file.png" }));
  const geometry = readObjects(doc)[0]!.geometry;
  expect(geometry.width / geometry.height).toBeCloseTo(width / height);
  expect(geometry.rotation).toBe(rotation);
  const center = rotation ? [geometry.x - geometry.height / 2, geometry.y + geometry.width / 2] :
    [geometry.x + geometry.width / 2, geometry.y + geometry.height / 2];
  expect(center).toEqual(rotation ? [-20, 360] : [260, 320]);
});

it("keeps a crop when replacing with identical pixels under a different name", async () => {
  const { doc, open, apply, set, readCrop } = await setupImageCrop();
  open();
  set("宽度 (%)", 60);
  apply();
  replaceFixtureImage(320, 240);
  await waitFor(() => expect(readObjects(doc)[0]?.extensionData?.contentObject).toMatchObject({ fileName: "new-file.png" }));
  expect(readCrop().width).toBe(.6);
});

it("updates the default object title when the source filename changes", async () => {
  const { doc } = await setupImageCrop();
  expect(readObjects(doc)[0]?.text).toBe("crop.png");
  replaceFixtureImage(160, 120);
  await waitFor(() => expect(readObjects(doc)[0]?.text).toBe("new-file.png"));
});

function seedBoardImage(doc: ReturnType<typeof createWhiteboardDocument>, id: string, size: number, hidden = false) {
  const bytes = png(size, 120);
  const hash = createHash("sha256").update(bytes).digest("hex");
  const assetId = "board-image-" + hash;
  act(() => executeCommands(doc, [{ type: "create", object: {
    id, schemaVersion: 1, kind: "image", text: id, hidden, style: {}, parentId: null, orderKey: id,
    geometry: { x: 100, y: 50, width: 200, height: 150, rotation: 0 },
    extensionData: { contentObject: {
      version: 1, type: "image", status: "ready", assetId, sourceUrl: null, fileName: id + ".png",
      intrinsicWidth: size, intrinsicHeight: 120, mimeType: "image/png", magicMimeType: "image/png",
      byteSize: bytes.length, contentDigest: "sha256:" + hash, persistence: "durable",
      crop: { x: 0, y: 0, width: 1, height: 1 }, opacity: 1, borderColor: "#FFFFFF", borderWidth: 0,
      cornerRadius: 0, replacementOf: null, failureCode: null,
    } },
  } }], "fixture-image-" + id));
  return { assetId, response: () => new Response(byteBuffer(bytes), { headers: { "content-type": "image/png" } }) };
}

const holdImageRequests = () => {
  const fetcher = vi.fn<typeof fetch>(() => new Promise(() => {}));
  vi.stubGlobal("fetch", fetcher);
  return fetcher;
};

it("does not load hidden Board images until they become visible", async () => {
  const fetcher = holdImageRequests();
  const doc = await setup();
  const { assetId } = seedBoardImage(doc, "hidden", 160, true);
  expect(fetcher.mock.calls.some(([url]) => String(url).includes(assetId))).toBe(false);
  act(() => executeCommands(doc, [{ type: "state", id: "hidden", hidden: false }], "unhide"));
  expect(fetcher.mock.calls.some(([url]) => String(url).includes(assetId))).toBe(true);
});

it("does not let duplicate references occupy all image download slots", async () => {
  const fetcher = holdImageRequests();
  const doc = await setup();
  let last!: ReturnType<typeof seedBoardImage>;
  act(() => {
    for (let index = 0; index < 8; index++) seedBoardImage(doc, "dupe-" + index, 160);
    last = seedBoardImage(doc, "independent", 170);
  });
  expect(fetcher.mock.calls.some(([url]) => String(url).includes(last.assetId))).toBe(true);
});

it("aborts the image request when the final referencing object is deleted", async () => {
  const fetcher = holdImageRequests();
  const doc = await setup();
  const { assetId } = seedBoardImage(doc, "removed", 160);
  const call = fetcher.mock.calls.find(([url]) => String(url).includes(assetId));
  expect(call).toBeDefined();
  act(() => executeCommands(doc, [{ type: "delete", id: "removed" }], "delete"));
  expect(call?.[1]?.signal?.aborted).toBe(true);
});

it("aborts an obsolete image request when the last reference is hidden", async () => {
  const fetcher = holdImageRequests();
  const doc = await setup();
  const { assetId } = seedBoardImage(doc, "hidden-during-download", 160);
  const call = fetcher.mock.calls.find(([url]) => String(url).includes(assetId));
  expect(call).toBeDefined();
  act(() => executeCommands(doc, [{ type: "state", id: "hidden-during-download", hidden: true }], "hide"));
  expect(call?.[1]?.signal?.aborted).toBe(true);
});

it("keeps the image load indicator attached to the selected object", async () => {
  holdImageRequests();
  const doc = await setup();
  seedBoardImage(doc, "pending", 160);
  fireEvent.click(screen.getByTestId("select-first"));
  openAppearance();
  expect(screen.getByRole("status", { name: "图片加载状态" })).toHaveTextContent("正在加载");
});

async function setupFailedImage() {
  let calls = 0;
  let success = false;
  let image!: ReturnType<typeof seedBoardImage>;
  const fetcher = vi.fn<typeof fetch>(async input => {
    if (!String(input).includes("/assets/")) return new Response(null, { status: 404 });
    calls++;
    return success ? image.response() : new Response(null, { status: 503 });
  });
  vi.stubGlobal("fetch", fetcher);
  const doc = await setup();
  image = seedBoardImage(doc, "recoverable", 160);
  await waitFor(() => expect(calls).toBe(1));
  await act(async () => {});
  fireEvent.click(screen.getByTestId("select-first"));
  openAppearance();
  return { doc, getCalls: () => calls, enableRecovery: () => { success = true; } };
}

it("does not retry a failed asset on unrelated whiteboard edits", async () => {
  const { doc, getCalls } = await setupFailedImage();
  const object = readObjects(doc)[0]!;
  act(() => executeCommands(doc, [{ type: "geometry", id: object.id, geometry: { ...object.geometry, x: 245 } }], "move"));
  await act(async () => {});
  expect(getCalls()).toBe(1);
});

it("shows the specific failed image's loading state in its inspector", async () => {
  await setupFailedImage();
  expect(screen.getByRole("status", { name: "图片加载状态" })).toHaveTextContent("加载失败");
});

it("offers retry for a failed download without asking the user to upload again", async () => {
  await setupFailedImage();
  expect(screen.getByRole("button", { name: "重新加载图片" })).toBeEnabled();
});

it("restores the verified image preview when a download retry succeeds", async () => {
  const { enableRecovery } = await setupFailedImage();
  enableRecovery();
  fireEvent.click(screen.getByRole("button", { name: "重新加载图片" }));
  await waitFor(() => expect(screen.getByTestId("image-preview")).toHaveTextContent(/^blob:/));
});

it("keeps canonical data unchanged on a download retry", async () => {
  const { doc, enableRecovery } = await setupFailedImage();
  const before = readObjects(doc);
  enableRecovery();
  fireEvent.click(screen.getByRole("button", { name: "重新加载图片" }));
  await waitFor(() => expect(screen.getByTestId("image-preview")).toHaveTextContent(/^blob:/));
  expect(readObjects(doc)).toEqual(before);
});
