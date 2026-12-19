"use client";
import * as React from "react";
import { Download, ArrowLeft, ArrowRight } from "lucide-react";
import { useI18n } from "@/lib/i18n/provider";
import {
  researchReferenceUrl,
  researchReportCharacterCount,
  type ReportDocument,
} from "@/lib/research-report-document";
import { cleanInlineCitationsForMarkdown as clean } from "@/lib/research-source-insights";
import { chapterBody } from "./guided-research-report-document";
import type { Format } from "./research-canvas-tools";

type Sections = ReportDocument["sections"];
function AudioSummary({ text }: { text: string }) {
  const { t, locale } = useI18n();
  const [rate, setRate] = React.useState(1);
  const [state, setState] = React.useState<"idle" | "playing" | "paused" | "speechError" | "done">("idle");
  const active = React.useRef<SpeechSynthesisUtterance | null>(null);
  function cancel() {
    if (!active.current) return;
    active.current = null;
    window.speechSynthesis.cancel();
    if (window.speechSynthesis.paused) window.speechSynthesis.resume();
  }
  React.useEffect(() => () => cancel(), []);
  function play() {
    const engine = window.speechSynthesis;
    if (engine.speaking || engine.pending || engine.paused) {
      setState("speechError");
      return;
    }
    try {
      const speech = new SpeechSynthesisUtterance(text);
      speech.rate = rate;
      speech.lang = locale;
      active.current = speech;
      function finish(result: "speechError" | "done") {
        if (active.current !== speech) return;
        active.current = null;
        setState(result);
      }
      speech.onend = () => finish("done");
      speech.onerror = () => finish("speechError");
      setState("playing");
      engine.speak(speech);
    } catch {
      active.current = null;
      setState("speechError");
    }
  }
  const busy = state === "playing" || state === "paused";
  return (
    <>
      <p>{text}</p>
      <label>
        {t("research.canvas.speed")}{" "}
        <select value={rate} disabled={busy} onChange={(e) => setRate(Number(e.target.value))}>
          {[0.75, 1, 1.25, 1.5, 2].map((v) => (
            <option key={v} value={v}>
              {v}×
            </option>
          ))}
        </select>
      </label>
      <div className="flex gap-2">
        {!busy ? (
          <button onClick={play}>{t("research.canvas.play")}</button>
        ) : (
          <>
            <button
              onClick={() => {
                if (state === "playing") {
                  window.speechSynthesis.pause();
                  setState("paused");
                } else {
                  window.speechSynthesis.resume();
                  setState("playing");
                }
              }}
            >
              {t(state === "playing" ? "research.canvas.pause" : "research.canvas.resume")}
            </button>
            <button
              onClick={() => {
                cancel();
                setState("idle");
              }}
            >
              {t("research.canvas.stop")}
            </button>
          </>
        )}
      </div>
      <output>{state === "idle" ? "" : t(`research.canvas.${state}`)}</output>
    </>
  );
}

function Chart({ sections }: { sections: Sections }) {
  const { t, locale } = useI18n();
  const [sorted, setSorted] = React.useState(false);
  const rows = React.useMemo(
    () => sections.map((s, i) => ({ ...s, i, count: researchReportCharacterCount(chapterBody(s.body, s.title)) })),
    [sections],
  );
  const total = rows.reduce((n, r) => n + r.count, 0);

  return (
    <>
      <p>
        {t("research.canvas.length")} · {total.toLocaleString(locale)}
      </p>
      <button aria-pressed={sorted} onClick={() => setSorted(!sorted)}>
        {t(sorted ? "research.canvas.order" : "research.canvas.rank")}
      </button>
      {(sorted ? [...rows].sort((a, b) => b.count - a.count) : rows).map((s) => (
        <div key={s.sectionId}>
          <strong>
            {s.i + 1}. {s.title}
          </strong>
          <p>
            {s.count.toLocaleString(locale)} · {((100 * s.count) / (total || 1)).toFixed(1)}%
          </p>
          <meter className="block w-full" aria-label={s.title} value={s.count} max={total || 1} />
        </div>
      ))}
    </>
  );
}

function Page({ report }: { report: ReportDocument }) {
  const { t, locale } = useI18n();
  const [failed, setFailed] = React.useState(false);
  const h = report.headings ?? {
    summary: t("research.sources.summary"),
    introduction: t("research.canvas.intro"),
    conclusion: t("research.canvas.end"),
    references: t("research.canvas.refs"),
  };
  const parts = [
    { title: h.summary, body: report.summary },
    { title: h.introduction, body: report.introduction },
    ...report.sections,
    { title: h.conclusion, body: report.conclusion },
  ].filter((s) => s.body?.trim());
  function save() {
    try {
      const page = document.implementation.createHTMLDocument(report.title);
      page.documentElement.lang = locale;
      page.head.insertAdjacentHTML(
        "afterbegin",
        '<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:2rem auto;padding:0 5%;max-width:800px;font:17px/1.8 system-ui;overflow-wrap:anywhere}p{white-space:pre-wrap}a{color:#185abc}h2{break-after:avoid}@media print{nav{display:none}}</style>',
      );
      function add<K extends keyof HTMLElementTagNameMap>(
        tag: K,
        text: string,
        parent: HTMLElement = page.body,
      ) {
        const el = page.createElement(tag);
        el.textContent = text;
        parent.append(el);
        return el;
      }
      add("h1", report.title);
      const list = add("ol", "", add("nav", ""));
      function heading(title: string, id: string) {
        add("a", title, add("li", "", list)).setAttribute("href", "#" + id);
        add("h2", title).id = id;
      }
      parts.forEach((s, i) => {
        heading(s.title, "part-" + i);
        add("p", s.body ?? "");
      });
      if (report.references.length) heading(h.references, "refs");
      report.references.forEach((r) => {
        const row = add("p", "[" + r.number + "] " + r.title + " ");
        const url = researchReferenceUrl(r.url);
        if (url) add("a", r.url, row).href = r.url;
        else row.append(r.url);
      });
      const link = document.createElement("a");
      link.href = URL.createObjectURL(
        new Blob(["<!doctype html>", page.documentElement.outerHTML], { type: "text/html;charset=utf-8" }),
      );
      window.setTimeout(() => URL.revokeObjectURL(link.href), 30000);
      link.download =
        (report.title
          .replace(/[\\/:*?"<>|]/g, "-")
          .trim()
          .slice(0, 90) || "report") + ".html";
      link.click();
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }
  return (
    <>
      <h3>{report.title}</h3>
      <p>{report.summary}</p>
      <ol className="list-decimal pl-6">
        {parts.map((s, i) => (
          <li key={i}>{s.title}</li>
        ))}
      </ol>
      <button onClick={save}>
        <Download />
        {t("research.canvas.download")}
      </button>
      {failed && <p role="alert">{t("research.canvas.saveError")}</p>}
    </>
  );
}

function Study({ sections, quiz, cards }: { sections: Sections; quiz: boolean; cards: boolean }) {
  const { t, locale } = useI18n();
  const [index, setIndex] = React.useState(0);
  const [answers, setAnswers] = React.useState<Record<number, string>>({});
  const [large, setLarge] = React.useState(false);
  const [revealed, setRevealed] = React.useState(false);
  const current = sections[index];
  const answered = Object.keys(answers).length;
  const clue = quiz && current ? Array.from(current.body.replace(/^ {0,3}#{1,6}\s+.*$/gm, "").trim()) : [];
  const answer = answers[index];
  const correct = sections.filter((s, i) => s.sectionId === answers[i]).length;
  function move(i: number) {
    setIndex(i);
    setRevealed(false);
  }
  function reset() {
    move(0);
    setAnswers({});
    setLarge(false);
  }
  if (!current) return <p>{t("research.canvas.none")}</p>;
  return (
    <div
      className="canvas-study"
      onKeyDown={(e) => {
        if (e.target instanceof HTMLSelectElement || e.altKey || e.ctrlKey || e.metaKey) return;
        if (e.key === "ArrowLeft" && index > 0) move(index - 1);
        if (e.key === "ArrowRight" && index + 1 < sections.length) move(index + 1);
      }}
    >
      <div className="flex items-center justify-between gap-2">
        <button aria-label={t("research.canvas.prev")} disabled={!index} onClick={() => move(index - 1)}>
          <ArrowLeft />
        </button>
        <output>
          {index + 1} / {sections.length}
        </output>
        <button
          aria-label={t("research.canvas.next")}
          disabled={index + 1 === sections.length}
          onClick={() => move(index + 1)}
        >
          <ArrowRight />
        </button>
      </div>
      <progress
        className="w-full"
        aria-label={t(quiz ? "research.canvas.answered" : "research.canvas.progress")}
        value={quiz ? answered : index + 1}
        max={sections.length}
      />
      {quiz ? (
        <>
          <p>{t("research.canvas.match")}</p>
          <blockquote>
            {clue.slice(0, 150).join("")}
            {clue.length > 150 ? "…" : ""}
          </blockquote>
          {[...sections]
            .sort((a, b) => a.title.localeCompare(b.title, locale))
            .map((s) => (
              <button
                key={s.sectionId}
                aria-pressed={answer === s.sectionId}
                onClick={() => setAnswers({ ...answers, [index]: s.sectionId })}
              >
                {sections.indexOf(s) + 1}. {s.title}
              </button>
            ))}
          <output>
            {answer && t(answer === current.sectionId ? "research.canvas.correct" : "research.canvas.again")}{" "}
            {t("research.canvas.answered")} {answered} / {sections.length} · {t("research.canvas.score")} {correct} / {sections.length}
          </output>
          {answer && (
            <button onClick={() => setRevealed(!revealed)} aria-expanded={revealed}>
              {t(revealed ? "research.canvas.foldSolution" : "research.canvas.solution")}
            </button>
          )}
          {revealed && <p>{current.title}</p>}
        </>
      ) : (
        <>
          <select
            className="w-full"
            aria-label={t("research.canvas.contents")}
            value={index}
            onChange={(e) => move(Number(e.target.value))}
          >
            {sections.map((s, i) => (
              <option key={s.sectionId} value={i}>
                {i + 1}. {s.title}
              </option>
            ))}
          </select>
          <h3>{current.title}</h3>
          {cards && (
            <button aria-expanded={revealed} onClick={() => setRevealed(!revealed)}>
              {t(revealed ? "research.canvas.hide" : "research.canvas.flip")}
            </button>
          )}
          {(!cards || revealed) && (
            <>
              <button aria-pressed={large} onClick={() => setLarge(!large)}>
                {t("research.canvas.large")}
              </button>
              <p className="whitespace-pre-wrap" style={{ fontSize: large ? "1.25rem" : undefined }}>
                {current.body}
              </p>
            </>
          )}
        </>
      )}
      <button onClick={reset}>{t("research.canvas.reset")}</button>
    </div>
  );
}

export function Material({ report: original, format }: { report: ReportDocument; format: Format }) {
  const report = React.useMemo(() => ({
    ...original,
    summary: clean(original.summary),
    introduction: clean(original.introduction ?? ""),
    conclusion: clean(original.conclusion ?? ""),
    sections: original.sections.map(s => ({ ...s, body: clean(chapterBody(s.body, s.title)) })),
  }), [original]);
  if (format === "page") return <Page report={report} />;
  if (format === "chart") return <Chart sections={original.sections} />;
  if (format === "audio") return <AudioSummary key={report.summary} text={report.summary} />;
  const sections = report.sections.filter((s) => s.body.trim());
  return (
    <Study
      key={JSON.stringify(sections.map((s) => s.sectionId))}
      sections={sections}
      quiz={format === "quiz"}
      cards={format === "cards"}
    />
  );
}
