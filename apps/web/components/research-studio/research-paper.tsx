import { ResearchCanvasTools } from "./research-canvas-tools";
import type { ReportDocument } from "@/lib/research-report-document";
import * as React from "react";
import { ArrowLeft, ArrowUp, Loader2, PanelLeftClose, PanelLeftOpen, X } from "lucide-react";
import { useI18n } from "@/lib/i18n/provider";

export type PaperView = "activity" | "output" | "sources" | "history";

type Props = React.PropsWithChildren<{
  report: ReportDocument | null;
  files: React.ReactNode;
  more?: React.ReactNode;
  editor?: { title: string; back: () => void };
  prompt: (value: string) => void;
  topic: string;
  timeRange?: string;
  focused?: boolean;
  toggleFocus?: () => void;
  view: PaperView;
  select: (view: PaperView) => void;
  open: boolean;
  close: () => void;
  output: boolean;
  history: boolean;
  sources: number;
  writing: boolean;
}>;

export function ResearchPaper({ report, files, more, editor, prompt, topic, timeRange, focused, toggleFocus, view, select, open, close, output, history, sources, writing, children }: Props) {
  const { t } = useI18n();
  const views: [PaperView, string][] = [];
  if (output) views.push(["output", t("research.canvas.output")]);
  views.push(["activity", t("research.notes.activity")]);
  if (sources > 0) views.push(["sources", `${t("research.canvas.materials")} · ${sources}`]);
  if (history) views.push(["history", t("research.canvas.history")]);
  const paper = React.useRef<HTMLElement>(null);
  const editing = Boolean(editor);
  const focusLabel = t(focused ? "research.reader.restore" : "research.reader.reading");
  const FocusIcon = focused ? PanelLeftOpen : PanelLeftClose;
  const wasEditing = React.useRef(false);
  const [showTop, setShowTop] = React.useState(false);
  const offsets = React.useRef<Partial<Record<PaperView, number>>>({});
  React.useLayoutEffect(() => {
    if (!open || !paper.current) return;
    const panel = paper.current;
    panel.scrollTop = editing ? 0 : offsets.current[view] ?? 0;
    setShowTop(panel.scrollTop > panel.clientHeight);
    const returning = wasEditing.current && !editing;
    wasEditing.current = editing;
    if (!editing && !returning) return;
    const frame = requestAnimationFrame(() => {
      const target = editing ? panel.querySelector<HTMLElement>("[data-report-editor]:not([hidden]) :is(textarea,input):enabled")
        : panel.querySelector<HTMLElement>("[data-report-more]");
      (target ?? panel).focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [open, view, editing]);

  return <section id="research-activity" ref={paper} hidden={!open} aria-label={topic} tabIndex={0} className="research-paper overscroll-contain"
    onKeyDown={event => {
      if (event.key === "Escape" && event.target === event.currentTarget) (editor?.back ?? close)();
    }}
    onScroll={event => {
      if (!open) return;
      const { scrollTop, clientHeight } = event.currentTarget;
      if (!editing) offsets.current[view] = scrollTop;
      setShowTop(scrollTop > clientHeight);
    }}>
    <header className="sticky top-0 z-10 bg-card px-2 py-2 sm:px-8 sm:py-3">
      <div className={editor ? "flex items-center gap-1 sm:gap-3" : "research-paper-tools flex items-center gap-1 sm:gap-3"}>
        {editor ? <>
          <button type="button" className="flex min-h-11 shrink-0 items-center gap-2 rounded-full px-3 text-sm transition-colors hover:bg-muted" onClick={editor.back}>
            <ArrowLeft aria-hidden className="size-4" />{t("research.canvas.backToReport")}
          </button>
          <h2 className="min-w-0 truncate font-medium">{editor.title}</h2>
        </> : <>
          <span className="flex min-w-0 flex-1 items-center gap-2 font-medium">
            {toggleFocus && <button type="button" aria-label={focusLabel} title={focusLabel}
              onClick={toggleFocus} className="grid size-11 shrink-0 place-items-center rounded-full transition-colors hover:bg-muted">
              <FocusIcon className="size-5" aria-hidden />
            </button>}
            <span className="min-w-0 truncate" title={topic}>{topic}</span>
            {timeRange?.trim() && <span className="max-w-[45%] shrink-0 truncate text-xs text-muted-foreground" title={timeRange}>{timeRange}</span>}
          </span>
          <ResearchCanvasTools view={view} report={report} files={files} prompt={prompt} views={views} select={select}/>
          {more}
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
        </>}
      </div>
      {writing && <p role="status" className="mt-2 flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 aria-hidden className="size-4 motion-safe:animate-spin" />{t("research.canvas.writing")}
      </p>}
    </header>
    {children}
  </section>;
}
