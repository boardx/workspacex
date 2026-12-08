"use client";

import { useLayoutEffect, useRef, useState } from "react";
import type { DesignProject } from "@/lib/live-design-workbench";
import { PrototypeCanvas, deviceOf } from "./prototype-canvas";

export function WorkbenchCoverCanvas({ project, frame }: { project: DesignProject; frame: number }) {
  const region = useRef<HTMLDivElement>(null);
  const [preview, setPreview] = useState({ scale: 0, height: 0 });
  const device = deviceOf(project.template);

  useLayoutEffect(() => {
    const element = region.current;
    if (!element) return;
    const measure = () => {
      const { clientWidth, clientHeight } = element;
      const width = Math.max(0, clientWidth - 32);
      const height = Math.max(0, clientHeight - 20);
      const scale = device.h > device.w
        ? Math.min(width, height * 1.2) / device.w
        : Math.min(width / device.w, height / device.h);
      setPreview({ scale, height: Math.min(height, device.h * scale) });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [device.h, device.w]);

  return (
    <div ref={region} className="absolute inset-0 grid place-items-center">
      {preview.scale > 0 && (
        <div className="overflow-hidden" style={{ width: device.w * preview.scale, height: preview.height }}>
          <div style={{ zoom: preview.scale }}>
            <PrototypeCanvas
              thumbnail
              label={project.frames[frame] ?? project.name}
              frameIndex={frame}
              root={project.prototype[frame] ?? null}
              device={device}
              mode="preview"
              theme={project.theme}
              accent={project.accent}
              tokens={project.tokens}
              wireframe={project.template === "wireframe"}
            />
          </div>
        </div>
      )}
    </div>
  );
}
