"use client";

import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { LayoutTemplate } from "lucide-react";
import { useI18n } from "@/lib/i18n/provider";
import type { DesignProject } from "@/lib/live-design-workbench";

const WorkbenchCoverCanvas = dynamic(() => import("./workbench-cover-canvas").then((module) => module.WorkbenchCoverCanvas), { ssr: false });

export function WorkbenchCover({ project }: { project: DesignProject }) {
  const { t } = useI18n();
  const ref = useRef<HTMLDivElement>(null);
  const [nearViewport, setNearViewport] = useState(false);
  const frame = project.prototype?.findIndex((root) => root != null) ?? -1;
  const hasPreview = frame >= 0;

  useEffect(() => {
    const element = ref.current;
    if (!hasPreview || !element) return;
    if (!("IntersectionObserver" in window)) { setNearViewport(true); return; }
    const observer = new IntersectionObserver(([entry]) => {
      setNearViewport(entry?.isIntersecting ?? false);
    }, { rootMargin: "160px" });
    observer.observe(element);
    return () => observer.disconnect();
  }, [hasPreview]);

  return (
    <div ref={ref} className="relative flex aspect-[2/1] items-center justify-center overflow-hidden bg-muted" data-testid={`workbench-cover-${project.id}`}>
      {hasPreview ? (
        <div className="pointer-events-none absolute inset-0 select-none" inert aria-hidden>
          {nearViewport && <WorkbenchCoverCanvas project={project} frame={frame} />}
        </div>
      ) : (
        <span className="flex items-center gap-2 text-12 text-muted-foreground">
          <LayoutTemplate aria-hidden className="size-4" />
          {t("workbenchHome.noPreview")}
        </span>
      )}
    </div>
  );
}
