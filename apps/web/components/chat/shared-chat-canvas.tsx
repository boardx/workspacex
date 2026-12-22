"use client";
import * as React from "react";
import { ZoomIn, ZoomOut } from "lucide-react";
import { extractMermaidBlocks } from "@repo/fabric-markdown/markdown";
import { getBuiltinTemplate, type TemplateSpec } from "@repo/fabric-markdown/templates";
import { builtinKeyByDisplayName } from "@repo/contracts/canvas";
import { checkCanvasFence, isCanvasFenceLang } from "@/lib/canvas/canvas-fence";
import { useI18n } from "@/lib/i18n/provider";
import { ChatCodeFence } from "./chat-code-fence";

function sharedTemplate(key: string) {
  return getBuiltinTemplate(builtinKeyByDisplayName(key) ?? key);
}

/** A public snapshot contains the fence, never a thread ID, saved board or organization layout. */
export function renderSharedCanvas(source: string) {
  const [block] = extractMermaidBlocks(source);
  if (!block?.closed || block.start !== 0 || !isCanvasFenceLang(block.lang)) return null;
  const check = checkCanvasFence(block.code, block.lang, sharedTemplate);
  const spec = check.ok && sharedTemplate(check.key);
  if (!spec) return null;
  return <SharedCanvas code={block.code} spec={spec} lang={block.lang} />;
}

function SharedCanvas({ code, spec, lang }: { code: string; spec: TemplateSpec; lang: string }) {
  const { t } = useI18n();
  const surface = React.useRef<HTMLCanvasElement>(null);
  const [zoomed, setZoomed] = React.useState(false);
  const [status, setStatus] = React.useState<"waiting" | "ready" | "failed">("waiting");

  React.useEffect(() => {
    const target = surface.current;
    if (!target) return;
    let cancelled = false;
    const paint = async () => {
      try {
        const { paintSharedCanvas } = await import("./paint-shared-canvas");
        if (cancelled) return;
        paintSharedCanvas(target, code, spec);
        setStatus("ready");
      } catch {
        if (!cancelled) setStatus("failed");
      }
    };
    // Long conversations can have many boards. Load Fabric only near the viewport.
    const observer = typeof IntersectionObserver === "undefined" ? null : new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      observer?.disconnect();
      void paint();
    }, { rootMargin: "400px" });
    if (observer) observer.observe(target);
    else void paint();
    return () => { cancelled = true; observer?.disconnect(); };
  }, [code, spec]);

  if (status === "failed") {
    return <ChatCodeFence><code className={`language-${lang}`}>{code}</code></ChatCodeFence>;
  }
  const ZoomIcon = zoomed ? ZoomOut : ZoomIn;
  return (
    <div className="overflow-hidden rounded-md border border-border-subtle bg-card"
      data-testid="shared-chat-canvas" data-template-key={spec.key} data-ready={status === "ready"}>
      <div className="flex items-center justify-between gap-2 border-b border-border-subtle px-3 py-2 text-12">
        <span className="font-medium">{spec.title}</span>
        <button type="button" data-testid="shared-canvas-zoom" aria-pressed={zoomed}
          className="flex shrink-0 items-center gap-1 rounded-sm px-1.5 py-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          onClick={() => setZoomed(value => !value)}>
          <ZoomIcon className="h-4 w-4" aria-hidden />
          {t(zoomed ? "chatShare.fitCanvas" : "chatShare.zoomCanvas")}
        </button>
      </div>
      <div className={zoomed ? "max-h-[70dvh] overflow-auto" : undefined} tabIndex={zoomed ? 0 : undefined}>
        <canvas ref={surface} role="img" aria-label={spec.title} className={zoomed ? "block max-w-none" : "block h-auto w-full"}
          width={1920} height={1080} />
      </div>
      <details className="border-t border-border-subtle px-3 py-2 text-12">
        <summary className="cursor-pointer text-muted-foreground">{t("chatShare.canvasText")}</summary>
        <div className="mt-2 whitespace-pre-wrap [overflow-wrap:anywhere]">{code}</div>
      </details>
    </div>
  );
}
