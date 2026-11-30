import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import { Canvas, FabricObject, Group, Rect } from "fabric";
import { drawingPointBounds } from "../../components/whiteboard/drawing-coordinate-space";
import { BoardFabricSurface, type BoardFabricSurfaceProps } from "../../components/whiteboard/fabric/board-fabric-surface";
import { drawingEraserTargets } from "../../components/whiteboard/fabric/drawing-hit-test";
import { preserveDrawingInkCache } from "../../components/whiteboard/fabric/drawing-cache-bounds";
import type { BoardFabricObject, BoardViewport } from "../../components/whiteboard/fabric/board-fabric-object";
import "../../app/globals.css";

const round = Number(new URLSearchParams(location.search).get("round"));
const state = { previewAdds: 0, controlSets: 0, cacheCenters: 0, lastCanvas: null as Canvas | null, commit: null as Parameters<NonNullable<BoardFabricSurfaceProps["onDrawingComplete"]>>[0] | null };
const add = Canvas.prototype.add;
Canvas.prototype.add = function (...objects) {
  state.lastCanvas = this;
  state.previewAdds += objects.filter((object: FabricObject & {data?: {drawingPreview?: boolean}}) => object.data?.drawingPreview).length;
  return add.apply(this, objects);
};
const set = FabricObject.prototype.set;
FabricObject.prototype.set = function (key, value) {
  if (key === "hasControls" || (typeof key === "object" && Object.hasOwn(key, "hasControls"))) state.controlSets++;
  return set.call(this, key, value);
};

const shape = (index: number): BoardFabricObject => ({
  id: "shape-" + index, orderKey: String(index).padStart(4, "0"), kind: "rectangle", revision: 1,
  geometry: { x: index === 0 ? 400 : 40 + index % 25 * 52, y: index === 0 ? 440 : 30 + Math.floor(index / 25) * 52, width: index === 0 ? 120 : 42, height: index === 0 ? 80 : 40, rotation: 0 },
  style: { fill: "#d8e9fa", stroke: "#567189", strokeWidth: 1, textColor: "#202020" },
  content: { text: "" },
});
function drawing(id: string, points: {x:number;y:number;pressure:number}[], x: number, y: number, width: number, height: number, rotation: number, inkWidth: number): BoardFabricObject {
  return {
    id, orderKey: id, kind: "drawing", revision: 1,
    geometry: {x,y,width,height,rotation},
    style: { fill: "transparent", textColor: "#18181b" },
    content: { text: "" },
    boardContent: { version: 1, type: "drawing", strokes: [{ id: "ink", tool: "pen", color: "#2563eb", width: inkWidth, opacity: .6, points }] },
  };
}
const pressure = .6;
const sparse = Array.from({length:80}, (_, index) => drawing(
  "far-" + index,
  Array.from({length:64}, (_, i) => ({x:i*2,y:20+Math.cos(i/5),pressure})),
  600+index*25, 100+index*78, 126, 20, index%13*9, 7,
));
const rotated = drawing("hit-rotated", [{x:0,y:0,pressure},{x:32,y:0,pressure}], 128, 95, 64, 1, 90, 20);
const boundary = drawing("hit-thick", [{x:0,y:0,pressure},{x:56,y:0,pressure}], 170, 165, 56, 1, 0, 30);
const eraserPath = Array.from({length:30}, (_, index) => ({x:118+index*4,y:150}));
const trial = {
  state,
  eraser: () => drawingEraserTargets([...sparse,rotated,boundary],eraserPath,12),
  cache: () => {
    const children = Array.from({length:120}, (_,i) => new Rect({ left: 15+i%6*9, top: 40+i*1.1, width: 38, height: 3, fill: "#2563eb", strokeWidth: 0 }));
    const group = new Group(children,{objectCaching:true});
    group.set({width:40,height:80});
    for (const child of children) {
      const getCenter = child.getRelativeCenterPoint.bind(child);
      child.getRelativeCenterPoint = () => { state.cacheCenters++; return getCenter(); };
    }
    state.cacheCenters = 0;
    preserveDrawingInkCache(group);
    const dimensions = Array.from({length:25},(_,i)=>{
      group.set({scaleX: .5+i*.08, scaleY:.7+i*.065});
      return group._getCacheCanvasDimensions();
    });
    group.dispose();
    return dimensions;
  },
};

const initialDrawing = drawing("wide-ink",[{x:0,y:0,pressure},{x:270,y:30,pressure}],365,380,270,30,0,56);
function App() {
  const [objects,setObjects] = useState<readonly BoardFabricObject[]>(() => {
    if (round === 103) return [rotated, boundary];
    if (round === 105) return Array.from({length:1000},(_, i)=>shape(i));
    return round === 106 ? [initialDrawing] : [];
  });
  const [viewport,setViewport] = useState<BoardViewport>({ zoom:1, panX:0, panY:0,fitRequest:0,fitMode:"none" });
  const [selected,setSelected] = useState<readonly string[]>(round === 105 ? ["shape-0"] : []);
  Object.assign(window,{ canvasPerf: { ...trial, setZoom: (zoom:number) => setViewport(value=>({...value,zoom})) } });
  return <div style={{height:"100vh",width:"100vw"}}>
    <BoardFabricSurface objects={objects} selectedObjectIds={selected} readOnly={false} tool={round === 104 ? "draw-marker" : "select"} viewport={viewport}
      onSelectionChange={setSelected} onViewportChange={setViewport} onObjectTransform={()=>true}
      drawingAppearance={{ color:"#2563eb", opacity:.65,width:14 }}
      onDrawingComplete={input=>{
        state.commit = input;
        const bounds=drawingPointBounds(input.points);
        const points=input.points.map(point=>({...point,x:point.x-bounds.x,y:point.y-bounds.y}));
        const object = drawing("stroke",points,bounds.x,bounds.y,bounds.width,bounds.height,0,input.appearance.width);
        if (object.boardContent?.type !== "drawing") return;
        object.boardContent={...object.boardContent,strokes:[{...object.boardContent.strokes[0]!,...input.appearance,tool:input.tool}]};
        setObjects([object]);
      }} />
  </div>;
}
createRoot(document.getElementById("root")!).render(<App />);
