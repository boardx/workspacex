import * as React from "react";
import { ChevronDown, Loader2, X } from "lucide-react";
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
  const paper = React.useRef<HTMLElement>(null);
  const offsets = React.useRef<Partial<Record<PaperView, number>>>({});
  React.useLayoutEffect(() => {
    if (open && paper.current) paper.current.scrollTop = offsets.current[view] ?? 0;
  }, [open, view]);

  return <section id="research-activity" ref={paper} hidden={!open} className="research-paper"
    onScroll={event => {
      if (open) offsets.current[view] = event.currentTarget.scrollTop;
    }}>
    <header className="sticky top-0 z-10 bg-card px-4 py-3 sm:px-9">
      <div className="flex items-center gap-3">
        <span className="min-w-0 truncate">{topic}</span>
        <label className="relative shrink-0">
          <select aria-label={t("research.canvas.view")} value={view}
            className="cursor-pointer appearance-none rounded-full bg-muted py-2 pl-4 pr-9 text-sm font-medium focus-visible:outline-primary"
            onChange={event => select(event.target.value as PaperView)}>
            {output && <option value="output">{t("research.canvas.output")}</option>}
            <option value="activity">{t("research.notes.activity")}</option>
            {sources > 0 && <option value="sources">{t("research.canvas.materials")} · {sources}</option>}
            {history && <option value="history">{t("research.canvas.history")}</option>}
          </select>
          <ChevronDown aria-hidden className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-primary" />
        </label>
        <button type="button" className="ml-auto rounded-full p-2 transition-colors hover:bg-muted" aria-label={t("research.canvas.close")} onClick={close}><X className="size-5" /></button>
      </div>
      {writing && <p role="status" className="mt-2 flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 aria-hidden className="size-4 motion-safe:animate-spin" />{t("research.canvas.writing")}
      </p>}
    </header>
    {children}
  </section>;
}
