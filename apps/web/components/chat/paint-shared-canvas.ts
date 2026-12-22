import { Canvas } from "fabric";
import { fitToContent, renderToCanvas } from "@repo/fabric-markdown/canvas-io";
import type { TemplateSpec } from "@repo/fabric-markdown/templates";
import { buildSharedCanvasModel } from "@/lib/canvas/shared-canvas-model";

/** Project the built-in template once. No interactive Fabric instance is mounted on the public page. */
export function paintSharedCanvas(target: HTMLCanvasElement, code: string, spec: TemplateSpec) {
  const context = target.getContext("2d");
  if (!context) throw new Error("Canvas unavailable");
  const model = buildSharedCanvasModel(code, spec);
  const canvas = new Canvas(document.createElement("canvas"), {
    width: target.width, height: target.height, enableRetinaScaling: false, backgroundColor: "white",
  });
  try {
    renderToCanvas(model, canvas);
    fitToContent(canvas, { padding: 32, maxZoom: 2 });
    canvas.renderAll();
    context.drawImage(canvas.getElement(), 0, 0);
  } finally {
    void canvas.dispose();
  }
}
