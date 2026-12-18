import * as React from "react";
import { ArrowUp, ChevronDown, Loader2, X } from "lucide-react";
import { useI18n } from "@/lib/i18n/provider";

export type PaperView = "activity" | "output" | "sources" | "history";

type Props = React.PropsWithChildren<{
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

export function ResearchPaper({ topic, view, select, open, close, output, history, sources, writing, children }: Props) {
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
    <header className="sticky top-0 z-10 border-b border-border bg-card px-2 py-2 sm:px-6">
      <div className="flex items-center gap-1 sm:gap-3">
        <span title={topic} className="min-w-0 flex-1 truncate font-medium">{topic}</span>
        <div role="group" aria-label={t("research.canvas.view")} className="hidden shrink-0 items-center gap-1 xl:flex">
          {views.map(([key, label]) => <button key={key} type="button" aria-pressed={view === key}
            onClick={() => select(key)}
            className="min-h-11 rounded-full px-3 text-sm text-muted-foreground transition-colors hover:bg-muted aria-pressed:bg-muted aria-pressed:font-medium aria-pressed:text-foreground">
            {label}
          </button>)}
        </div>
        <label className="relative shrink-0 xl:hidden">
          <select aria-label={t("research.canvas.view")} value={view}
            className="min-h-11 cursor-pointer appearance-none rounded-full bg-muted py-2 pl-4 pr-9 text-sm font-medium focus-visible:outline-primary"
            onChange={event => select(event.target.value as PaperView)}>
            {views.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
          <ChevronDown aria-hidden className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-primary" />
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
