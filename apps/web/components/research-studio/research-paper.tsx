import { ResearchCanvasTools } from "./research-canvas-tools";
import type { ReportDocument } from "@/lib/research-report-document";
import * as React from "react";
import { ArrowUp, Loader2, X } from "lucide-react";
import { useI18n } from "@/lib/i18n/provider";

export type PaperView = "activity" | "output" | "sources" | "history";

type Props = React.PropsWithChildren<{
  report: ReportDocument | null;
  files: React.ReactNode;
  prompt: (value: string) => void;
  topic: string;
  view: PaperView;
  select: (view: PaperView) => void;
  open: boolean;
  close: () => void;
  output: boolean;
  history: boolean;
  sources: number;
  writing: boolean;
}>;

export function ResearchPaper({ report, files, prompt, topic, view, select, open, close, output, history, sources, writing, children }: Props) {
  const { t } = useI18n();
  const views: [PaperView, string][] = [];
  if (output) views.push(["output", t("research.canvas.output")]);
  views.push(["activity", t("research.notes.activity")]);
  if (sources > 0) views.push(["sources", `${t("research.canvas.materials")} · ${sources}`]);
  if (history) views.push(["history", t("research.canvas.history")]);
  const paper = React.useRef<HTMLElement>(null);
  const [showTop, setShowTop] = React.useState(false);
  const offsets = React.useRef<Partial<Record<PaperView, number>>>({});
  React.useLayoutEffect(() => {
    if (!open || !paper.current) return;
    paper.current.scrollTop = offsets.current[view] ?? 0;
    setShowTop(paper.current.scrollTop > paper.current.clientHeight);
  }, [open, view]);

  return <section id="research-activity" ref={paper} hidden={!open} aria-label={topic} tabIndex={0} className="research-paper overscroll-contain"
    onKeyDown={event => {
      if (event.key === "Escape" && event.target === event.currentTarget) close();
    }}
    onScroll={event => {
      if (!open) return;
      const { scrollTop, clientHeight } = event.currentTarget;
      offsets.current[view] = scrollTop;
      setShowTop(scrollTop > clientHeight);
    }}>
    <header className="sticky top-0 z-10 bg-card px-2 py-3 sm:px-8">
      <div className="flex items-center gap-1 sm:gap-3">
        <span title={topic} className="min-w-0 flex-1 truncate font-medium">{topic}</span>
        <ResearchCanvasTools view={view} report={report} files={files} prompt={prompt} views={views} select={select}/>
        <label className="sr-only">
          <select aria-label={t("research.canvas.view")} value={view} tabIndex={-1}
            onChange={event => select(event.target.value as PaperView)}>
            {views.map(([key,label])=><option key={key} value={key}>{label}</option>)}
          </select>
        </label>
        {showTop && <button type="button" aria-label={t("research.canvas.top")} title={t("research.canvas.top")}
          className="grid size-11 shrink-0 place-items-center rounded-full transition-colors hover:bg-muted"
          onClick={() => {
            if (!paper.current) return;
            paper.current.scrollTop = 0;
            paper.current.focus({ preventScroll: true });
          }}><ArrowUp aria-hidden className="size-5" /></button>}
        <button type="button" title={t("research.canvas.close")} className="grid size-11 shrink-0 place-items-center rounded-full transition-colors hover:bg-muted" aria-label={t("research.canvas.close")} onClick={close}><X className="size-5" /></button>
      </div>
      {writing && <p role="status" className="mt-2 flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 aria-hidden className="size-4 motion-safe:animate-spin" />{t("research.canvas.writing")}
      </p>}
    </header>
    {children}
  </section>;
}
