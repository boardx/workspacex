import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Copy, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { reportFileTitle } from "../report/report-format";
import { pngForGraphic } from "./graphics";
import type { Graphic } from "./types";

type Action = "png" | "copy";
type Status = Action | "started" | "failed" | "copied" | "manual";

export function FigureActions({ graphic, en }: { graphic: Graphic; en: boolean }) {
  const [status, setStatus] = useState<Status>();
  const active = useRef<symbol>();
  const manual = useRef<HTMLTextAreaElement>(null);
  const text = [graphic.title, graphic.alt, graphic.source].filter(Boolean).join("\n");
  const busy = status === "png" || status === "copy";

  // The parent unmounts these actions when the report becomes restricted or the dialog closes.
  useLayoutEffect(() => {
    setStatus(undefined);
    return () => { active.current = undefined; };
  }, [graphic, en]);
  useEffect(() => {
    if (status === "manual") {
      manual.current?.focus();
      manual.current?.select();
    }
  }, [status]);

  async function run(action: Action) {
    if (active.current) return;
    const job = Symbol();
    active.current = job;
    setStatus(action);
    try {
      if (action === "copy") {
        await navigator.clipboard.writeText(text);
        if (active.current === job) setStatus("copied");
        return;
      }
      const bytes = await pngForGraphic(graphic);
      if (active.current !== job) return;
      const url = URL.createObjectURL(new Blob([bytes], { type: "image/png" }));
      try {
        const link = document.createElement("a");
        const name = graphic.title.trim() || (en ? "Chart" : "图表");
        link.download = reportFileTitle(Array.from(name).slice(0, 60).join("")) + ".png";
        link.href = url;
        link.click();
        setStatus("started");
      } finally {
        setTimeout(() => URL.revokeObjectURL(url), 30000);
      }
    } catch {
      if (active.current === job) setStatus(action === "copy" ? "manual" : "failed");
    } finally {
      if (active.current === job) active.current = undefined;
    }
  }

  return (
    <>
      <div className="flex flex-wrap gap-2 sm:ml-auto">
        <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => void run("copy")}>
          <Copy aria-hidden className="size-4" />
          {en ? "Copy chart text" : "复制图表说明"}
        </Button>
        <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => void run("png")}>
          <Download aria-hidden className="size-4" />
          {en ? "Download HD PNG" : "下载高清 PNG"}
        </Button>
      </div>
      {status === "manual" && (
        <div className="w-full space-y-2">
          <p role="status" className="text-12 text-muted-foreground">
            {en ? "Clipboard unavailable. Copy the selected text manually." : "无法访问剪贴板，请手动复制已选中的内容。"}
          </p>
          <Textarea ref={manual} readOnly rows={3} value={text} aria-label={en ? "Chart text to copy" : "待复制的图表说明"} />
        </div>
      )}
      {status === "failed" && <p role="alert" className="w-full text-12 text-destructive">
        {en ? "Could not create the PNG. Please try again." : "高清 PNG 生成失败，请重试。"}
      </p>}
      {status && status !== "failed" && status !== "manual" && (
        <p role="status" className="w-full text-12 text-muted-foreground sm:text-right">
          {status === "copy" && (en ? "Copying chart text…" : "正在复制图表说明…")}
          {status === "copied" && (en ? "Chart text copied." : "已复制图表说明。")}
          {status === "png" && (en ? "Preparing PNG…" : "正在生成高清 PNG…")}
          {status === "started" && (en ? "PNG download started." : "已开始下载高清 PNG。")}
        </p>
      )}
    </>
  );
}
