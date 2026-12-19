"use client";
import * as React from "react";
import {
  ChevronDown,
  Copy,
  Link2,
  PanelsTopLeft,
  ChartColumn,
  Layers,
  Podcast,
  FileQuestion,
  Presentation,
} from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { useI18n } from "@/lib/i18n/provider";
import type { ReportDocument } from "@/lib/research-report-document";
import type { PaperView } from "./research-paper";

import { chapterBody, reportSectionHeadings } from "./guided-research-report-document";
import { Material } from "./research-material";
const formats = {
  page: PanelsTopLeft,
  chart: ChartColumn,
  quiz: FileQuestion,
  cards: Layers,
  audio: Podcast,
  slides: Presentation,
};
export type Format = keyof typeof formats;
type Props = {
  report: ReportDocument | null;
  files: React.ReactNode;
  view: PaperView;
  views: [PaperView, string][];
  select: (view: PaperView) => void;
  prompt: (value: string) => void;
};

function outline(report: ReportDocument, labels: Record<string, string>) {
  const h = report.headings ?? labels;
  return [
    ...(report.summary ? [{ id: "summary", title: h.summary }] : []),
    ...(report.introduction ? [{ id: "introduction", title: h.introduction }] : []),
    ...report.sections.flatMap((section, i) => [
      { id: "section-" + i, title: section.title },
      ...reportSectionHeadings(chapterBody(section.body, section.title)).map(heading => ({
        id: `section-${i}-subsection-${heading.index}`,
        title: heading.title,
      })),
    ]),
    ...(report.conclusion ? [{ id: "conclusion", title: h.conclusion }] : []),
    ...(report.references.length ? [{ id: "references", title: h.references }] : []),
  ];
}

export function ResearchCanvasTools({ report, files, view, views, select, prompt }: Props) {
  const { t } = useI18n();
  const [menu, setMenu] = React.useState("");
  const idPrefix = React.useId();
  const [query, setQuery] = React.useState("");
  const [request, setRequest] = React.useState("");
  const [manual, setManual] = React.useState("");
  const [copying, setCopying] = React.useState(false);
  const labels = React.useMemo(() => ({
    summary: t("research.sources.summary"),
    introduction: t("research.canvas.intro"),
    conclusion: t("research.canvas.end"),
    references: t("research.canvas.refs"),
  }), [t]);
  const browsing = menu === "contents";
  const entries = React.useMemo(
    () => browsing && report ? outline(report, labels) : [],
    [browsing, report, labels],
  );
  const matches = entries.filter((entry) => entry.title.toLowerCase().includes(query.trim().toLowerCase()));
  const citations =
    report?.references.map((r) => ["[" + r.number + "]", r.title, r.url].join(" ")).join("\n") ?? "";
  function restore(key: string) {
    root.current
      ?.querySelector<HTMLButtonElement>(".canvas-" + key + ">button")
      ?.focus({ preventScroll: true });
  }
  React.useEffect(() => {
    if (menu !== "contents") setQuery("");
    if (menu) setNotice("");
  }, [menu]);
  const [format, setFormat] = React.useState<Format>();
  const [notice, setNotice] = React.useState("");
  const root = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    if (!menu) return;
    function close(e: Event) {
      if (!root.current?.contains(e.target as Node)) setMenu("");
    }
    document.addEventListener("pointerdown", close);
    document.addEventListener("focusin", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("focusin", close);
    };
  }, [menu]);
  React.useEffect(() => {
    if (!notice) return;
    const id = window.setTimeout(() => setNotice(""), 2500);
    return () => window.clearTimeout(id);
  }, [notice]);
  function dropdown(key: "contents" | "share" | "create", children: React.ReactNode) {
    return (
      <div
        className={"canvas-" + key}
        onKeyDown={(event) => {
          if (event.key === "Escape" && query) {
            setQuery("");
            return;
          }
          if (
            event.key === "ArrowDown" ||
            event.key === "ArrowUp" ||
            event.key === "Home" ||
            event.key === "End"
          ) {
            if (event.target instanceof HTMLInputElement && event.key !== "ArrowDown") return;
            event.preventDefault();
            const parent = event.currentTarget;
            setMenu(key);
            const direction = event.key;
            requestAnimationFrame(() => {
              const options = Array.from(
                parent.querySelectorAll<HTMLElement>(
                  ".canvas-pop button:enabled,.canvas-pop input,.canvas-pop a[href]",
                ),
              ).filter((el) => el.getClientRects().length);
              const i = options.indexOf(document.activeElement as HTMLElement);
              const n = options.length;
              options[
                direction === "Home"
                  ? 0
                  : direction === "End"
                    ? n - 1
                    : direction === "ArrowDown"
                      ? (i + 1) % n
                      : i <= 0
                        ? n - 1
                        : i - 1
              ]?.focus();
            });
          }
          if (event.key === "Escape") {
            setMenu("");
            event.currentTarget.querySelector("button")?.focus();
          }
        }}
      >
        <button
          type="button"
          data-testid={"canvas-" + key}
          aria-controls={idPrefix + key}
          aria-expanded={menu === key}
          onClick={() => setMenu(menu === key ? "" : key)}
        >
          {t(`research.canvas.${key}`)}
          <ChevronDown />
        </button>
        <div
          id={idPrefix + key}
          role="region"
          aria-label={t(`research.canvas.${key}`)}
          hidden={menu !== key}
          className="canvas-pop"
        >
          {children}
        </div>
      </div>
    );
  }
  function jump(view: PaperView, id?: string) {
    setMenu("");
    select(view);
    requestAnimationFrame(() => {
      const paper = root.current?.closest(".research-paper") as HTMLElement | null;
      paper?.focus({ preventScroll: true });
      if (id === "top" && paper) paper.scrollTop = 0;
      else if (id)
        paper?.querySelector<HTMLElement>("#research-report-" + id)?.scrollIntoView({ block: "start" });
    });
  }
  async function copy(value: string) {
    if (copying || !value.trim()) return;
    setCopying(true);
    setMenu("");
    restore("share");
    try {
      await navigator.clipboard.writeText(value);
      setNotice(t("research.canvas.copied"));
    } catch {
      setManual(value);
    } finally {
      setCopying(false);
    }
  }
  return (
    <div className="canvas-tools" ref={root}>
      {dropdown(
        "contents",
        <>
          <div role="group" aria-label={t("research.canvas.view")}>
            {views.map(([v, label]) => (
              <button key={v} aria-pressed={v === view} onClick={() => jump(v)}>
                {label}
              </button>
            ))}
          </div>
          {report && (
            <>
              <hr />
              <button className="canvas-title" onClick={() => jump("output", "top")}>
                {report.title}
              </button>
              <input
                type="search"
                className="canvas-search"
                value={query}
                placeholder={t("research.canvas.find")}
                aria-label={t("research.canvas.find")}
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.nativeEvent.isComposing && matches[0])
                    jump("output", matches[0].id);
                }}
              />
              {!matches.length && <p role="status">{t("research.canvas.none")}</p>}
              {matches.map((entry) => (
                <button className="canvas-chapter" data-subsection={entry.id.includes("-subsection-")} key={entry.id} onClick={() => jump("output", entry.id)}>
                  {entry.title}
                </button>
              ))}
            </>
          )}
        </>,
      )}
      {report &&
        dropdown(
          "share",
          <>
            <p>{t("research.canvas.access")}</p>
            <button disabled={copying} onClick={() => copy(location.origin + location.pathname)}>
              <Link2 />
              {t("research.canvas.link")}
            </button>
            <button
              disabled={copying}
              onClick={() =>
                copy(
                  [
                    report.title,
                    report.summary,
                    report.introduction,
                    ...report.sections.flatMap((s) => [s.title, s.body]),
                    report.conclusion,
                    citations,
                  ]
                    .filter(Boolean)
                    .join("\n\n"),
                )
              }
            >
              <Copy />
              {t("research.canvas.copy")}
            </button>
            {report.summary && (
              <button disabled={copying} onClick={() => copy(report.summary)}>
                <Copy />
                {t("research.canvas.abstract")}
              </button>
            )}
            {citations && (
              <button disabled={copying} onClick={() => copy(citations)}>
                <Copy />
                {t("research.canvas.bib")}
              </button>
            )}
            <div data-formats>{files}</div>
          </>,
        )}
      {report &&
        dropdown(
          "create",
          <>
            {(Object.keys(formats) as Format[]).map((key) => {
              const Icon = formats[key];
              return (
                <button
                  key={key}
                  disabled={
                    key === "audio"
                      ? typeof window === "undefined" ||
                        !window.speechSynthesis ||
                        !window.SpeechSynthesisUtterance ||
                        !report.summary.trim()
                      : key !== "page" && !report.sections.some((s) => s.body.trim())
                  }
                  onClick={() => {
                    setMenu("");
                    setFormat(key);
                  }}
                >
                  <Icon />
                  {t(`research.canvas.${key}`)}
                </button>
              );
            })}
            <form
              onSubmit={(event) => {
                event.preventDefault();
                if (request.trim()) {
                  prompt(request.trim());
                  setRequest("");
                  setMenu("");
                }
              }}
            >
              <fieldset>
                <legend>{t("research.canvas.custom")}</legend>
                <input
                  name="request"
                  value={request}
                  placeholder={t("research.canvas.example")}
                  aria-label={t("research.canvas.custom")}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && e.nativeEvent.isComposing) e.preventDefault();
                  }}
                  onChange={(e) => setRequest(e.target.value)}
                />
              </fieldset>
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={!request}
                  onClick={(e) => {
                    setRequest("");
                    e.currentTarget.form?.querySelector("input")?.focus();
                  }}
                >
                  {t("research.canvas.clear")}
                </button>
                <button type="submit" disabled={!request.trim()}>
                  {t("research.canvas.insert")}
                </button>
              </div>
            </form>
          </>,
        )}
      {manual && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) setManual("");
          }}
        >
          <DialogContent>
            <DialogTitle>{t("research.canvas.failed")}</DialogTitle>
            <textarea
              className="h-48 w-full"
              readOnly
              aria-label={t("research.canvas.copy")}
              value={manual}
              onFocus={(e) => e.target.select()}
            />
          </DialogContent>
        </Dialog>
      )}
      {notice && <output>{notice}</output>}
      {format && report && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) {
              setFormat(undefined);
              requestAnimationFrame(() => restore("create"));
            }
          }}
        >
          <DialogContent className="canvas-material max-h-[80dvh] overflow-auto break-words">
            <DialogTitle>{t(`research.canvas.${format}`)}</DialogTitle>
            <Material report={report} format={format} />
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
