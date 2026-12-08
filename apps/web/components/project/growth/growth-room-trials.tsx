"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { Locale } from "@/lib/i18n/locale";

const stations = {
  "zh-CN": ["客户入口", "首次获得价值", "复用或推荐"],
  en: ["Customer entry", "First value", "Repeat or refer"],
};

export function GrowthRoomTrials({ locale, location, onLocation }: { locale: Locale; location: string; onLocation: (value: string) => void }) {
  const [angle, setAngle] = useState(0);
  const zh = locale === "zh-CN";
  return (
    <details className="rounded-container border border-border bg-card p-4" data-testid="growth-room-spatial">
      <summary className="cursor-pointer text-14 font-medium">{zh ? "试用 3D 走查" : "Try a 3D walkthrough"}</summary>
      <p className="mt-2 text-12 text-muted-foreground">{zh ? "选择一个位置，回到交接表单记录观察。提交后，位置与材料随项目对话一起保存。" : "Choose a location and describe the observation in the handoff form. The location and evidence stay with the project conversation."}</p>
      <div className="mt-3 overflow-hidden rounded-container border border-border bg-muted/40 [perspective:560px]">
        <div className="grid min-h-36 grid-cols-3 place-items-center gap-2 p-3 motion-safe:transition-transform"
          style={{ transform: `rotateX(22deg) rotateY(${angle}deg)` }}>
          {stations[locale].map((station, index) => (
            <Button key={station} type="button" aria-pressed={location === station} variant={location === station ? "secondary" : "outline"}
              className="h-auto min-h-11 w-full whitespace-normal bg-card px-2 shadow-sm" style={{ transform: `translateZ(${index * 22}px)` }}
              onClick={() => onLocation(station)}>{station}</Button>
          ))}
        </div>
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={() => setAngle(value => Math.max(-32, value - 16))}>{zh ? "向左转" : "Rotate left"}</Button>
        <Button type="button" variant="ghost" size="sm" onClick={() => setAngle(value => Math.min(32, value + 16))}>{zh ? "向右转" : "Rotate right"}</Button>
        {location && <Button type="button" variant="ghost" size="sm" onClick={() => onLocation("")}>{zh ? "清除位置" : "Clear location"}</Button>}
      </div>
    </details>
  );
}
