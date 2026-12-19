import { useEffect, useRef, useState } from "react";
import { matchesChapter, manuscript } from "./manuscript";
import { Undo2, Redo2, ChevronLeft, Download, FilePenLine, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { reportFileTitle } from "../report/report-format";
import { printSurveyReport } from "../report/report-export";
import { GraphicView } from "./graphic-view";
import { objectiveBlock, type Draft } from "./paper";
import type { Block, Paper } from "./types";

function Content({ block, en }: { block: Block; en: boolean }) {
  if (block.kind === "graphic") return <GraphicView graphic={block} en={en} />;
  if (block.kind === "table")
    return (
      <figure className="space-y-2">
        <h3 className="text-14 font-semibold">{block.title}</h3>
        <div className="overflow-auto">
          <table className="w-full min-w-[450px] table-fixed border-collapse text-left text-13">
            <thead>
              <tr>
                {block.headers.map((h, i) => (
                  <th
                    className="bg-muted p-2 font-semibold"
                    style={{ width: block.widths[i] ? block.widths[i] + "%" : undefined }}
                    key={i}
                  >
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row, i) => (
                <tr className="border-b border-border" key={i}>
                  {row.map((v, j) => (
                    <td key={j} className="break-words p-2 align-top tabular-nums">
                      {v}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <figcaption className="text-12 text-muted-foreground">{block.source}</figcaption>
      </figure>
    );
  return (
    <p
      className={
        block.kind === "callout"
          ? "whitespace-pre-line rounded-md bg-muted p-4 font-medium"
          : block.kind === "note"
            ? "whitespace-pre-line text-13 text-muted-foreground"
            : "whitespace-pre-line"
      }
    >
      {block.text}
    </p>
  );
}

function EditPaper({
  paper,
  objective,
  close,
  save,
}: {
  paper: Paper;
  objective: string;
  close: () => void;
  save: (paper: Paper, objective: string) => void;
}) {
  const [working, setWorking] = useState(paper);
  const [goal, setGoal] = useState(objective);
  function apply() {
    const chapters = working.chapters.map((c, i) => {
      if (i !== 0) return c;
      const rest = c.blocks.filter((b) => !("purpose" in b && b.purpose === "objective"));
      return { ...c, blocks: goal.trim() ? [objectiveBlock(goal.trim(), working.english), ...rest] : rest };
    });
    save({ ...working, chapters }, goal.trim());
  }
  const en = paper.english;
  const [discard, setDiscard] = useState(false);
  const lastField = useRef<HTMLElement | null>(null);
  const invalid =
    !working.title.trim() ||
    !working.audience.trim() ||
    !working.summary.trim() ||
    working.chapters.some((c) => !c.title.trim());
  const changed =
    goal !== objective || (working !== paper && JSON.stringify(working) !== JSON.stringify(paper));
  const area = "w-full rounded-md border border-border bg-card p-3 text-14";
  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o) {
          if (changed) setDiscard(true);
          else close();
        }
      }}
    >
      <DialogContent
        className="max-w-2xl overflow-y-auto"
        onFocusCapture={({ target }) => {
          if (target instanceof HTMLElement && target.matches("input, textarea, summary")) {
            lastField.current = target;
          }
        }}
        onKeyDown={(e) => {
          if (
            (e.ctrlKey || e.metaKey) &&
            e.key === "Enter" &&
            !e.nativeEvent.isComposing &&
            !invalid &&
            !discard
          ) {
            e.preventDefault();
            apply();
          }
        }}
      >
        <DialogTitle>{en ? "Edit report" : "编辑报告"}</DialogTitle>
        <DialogDescription>
          {en
            ? "Edit narrative and headings. Figures and evidence stay tied to the original sample."
            : "可修改标题、摘要和章节解读。图表及样本口径保持不变。"}
        </DialogDescription>
        <label className="grid gap-2 text-13">
          {en ? "Title" : "报告标题"}
          <Input
            maxLength={240}
            value={working.title}
            onChange={(e) => setWorking({ ...working, title: e.target.value })}
          />
        </label>
        <label className="grid gap-2 text-13">
          {en ? "Audience" : "阅读对象"}
          <Input
            maxLength={80}
            value={working.audience}
            onChange={(e) => setWorking({ ...working, audience: e.target.value })}
          />
        </label>
        <label className="grid gap-2 text-13">
          {en ? "Research objective (optional)" : "研究目标（选填）"}
          <Input value={goal} maxLength={240} onChange={(e) => setGoal(e.target.value)} />
        </label>
        <label className="grid gap-2 text-13">
          {en ? "Summary" : "执行摘要"}
          <textarea
            rows={4}
            className={area}
            value={working.summary}
            onChange={(e) => setWorking({ ...working, summary: e.target.value })}
          />
        </label>
        <div className="flex flex-wrap items-center justify-between gap-2 text-12 text-muted-foreground">
          <span>{en ? "Ctrl / ⌘ + Enter to apply" : "Ctrl / ⌘ + Enter 保存"}</span>
          <Button
            size="sm"
            variant="ghost"
            disabled={!changed}
            onClick={() => {
              setWorking(paper);
              setGoal(objective);
              setDiscard(false);
            }}
          >
            {en ? "Reset edits" : "重置本次修改"}
          </Button>
        </div>
        {working.chapters.map((c, i) => (
          <details key={i} className="rounded-md border border-border p-3">
            <summary className="cursor-pointer text-14 font-medium">{c.label}</summary>
            <Input
              className="mt-2"
              aria-label={c.label}
              value={c.title}
              onChange={(e) =>
                setWorking({
                  ...working,
                  chapters: working.chapters.map((ch, j) =>
                    j === i ? { ...ch, title: e.target.value } : ch,
                  ),
                })
              }
            />
            {c.blocks.map(
              (b, j) =>
                (b.kind === "p" || b.kind === "callout") &&
                b.purpose !== "objective" && (
                  <textarea
                    key={j}
                    aria-label={c.label + " " + (j + 1)}
                    className={area + " mt-2"}
                    rows={4}
                    value={b.text}
                    onChange={(e) => {
                      const chapters = working.chapters.slice();
                      chapters[i] = {
                        ...c,
                        blocks: c.blocks.map((old, k) => (j === k ? { ...b, text: e.target.value } : old)),
                      };
                      setWorking({ ...working, chapters });
                    }}
                  />
                ),
            )}
          </details>
        ))}
        {invalid && (
          <p className="text-13 text-destructive" role="alert">
            {en
              ? "Fill in the title, audience, summary and chapter titles."
              : "请填写报告标题、阅读对象、执行摘要和所有章节标题。"}
          </p>
        )}
        <Button variant="primary" disabled={invalid} onClick={() => apply()}>
          {en ? "Apply edits" : "保存修改"}
        </Button>
        <Dialog open={discard} onOpenChange={setDiscard}>
          <DialogContent
            role="alertdialog"
            hideClose
            onCloseAutoFocus={(event) => {
              if (!lastField.current?.isConnected) return;
              event.preventDefault();
              lastField.current.focus();
            }}
          >
            <DialogTitle>{en ? "Discard unsaved edits?" : "放弃未保存的修改？"}</DialogTitle>
            <DialogDescription>
              {en ? "Discarding restores the report as it was before editing." : "放弃后，报告将恢复到本次编辑前的内容。"}
            </DialogDescription>
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="primary" onClick={() => setDiscard(false)}>
                {en ? "Continue editing" : "继续编辑"}
              </Button>
              <Button variant="outline" onClick={close}>
                {en ? "Discard edits" : "放弃修改"}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      </DialogContent>
    </Dialog>
  );
}

export function Reader({
  draft,
  stale,
  undo,
  redo,
  onChange,
  onCreate,
  onBack,
}: {
  draft: Draft;
  stale: boolean;
  undo?: () => void;
  redo?: () => void;
  onChange: (draft: Draft) => void;
  onCreate: () => void;
  onBack: () => void;
}) {
  const { paper, exportable } = draft;
  const en = paper.english;
  const [selected, setSelected] = useState(0);
  const [query, setQuery] = useState("");
  const matches = paper.chapters.map((c, i) => (matchesChapter(c, query) ? i : -1)).filter((i) => i >= 0);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const article = useRef<HTMLElement>(null);
  const toc = en ? "Contents" : "报告目录";
  const number = (i: number) => String(i + 1).padStart(2, "0");
  const navigate = (index: number) => {
    const section = article.current?.querySelectorAll("section")[index];
    if (section) {
      section.focus({ preventScroll: true });
      section.scrollIntoView?.({ block: "start" });
      setSelected(index);
    }
  };
  useEffect(() => {
    setSelected(0);
    setQuery("");
    if (!article.current || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        // Two adjacent chapters can enter together during a jump. Prefer the
        // destination while it is still at the top of the reading area.
        const intersecting = entries.filter((e) => e.isIntersecting);
        const visible = intersecting.find((e) => e.target === document.activeElement) ?? intersecting.at(-1);
        if (visible) setSelected(Number(visible.target.getAttribute("data-index")));
      },
      { rootMargin: "-5% 0px -65% 0px" },
    );
    article.current.querySelectorAll("section").forEach((s) => observer.observe(s));
    return () => observer.disconnect();
  }, [paper.chapters]);
  const current = useRef<Draft | undefined>(undefined);
  useEffect(() => {
    current.current = stale ? undefined : draft;
  }, [draft, stale]);
  const download = async (format: "docx" | "pdf" | "md") => {
    if (stale || !exportable || busy || !article.current) return;
    setBusy(true);
    setFailed(false);
    try {
      if (format !== "pdf") {
        const blob =
          format === "md"
            ? new Blob([manuscript(paper)], { type: "text/markdown;charset=utf-8" })
            : await (await import("./word")).wordBlob(paper);
        if (current.current !== draft) return;
        const url = URL.createObjectURL(blob);
        try {
          if (!article.current) return;
          const a = document.createElement("a");
          a.download = reportFileTitle(paper.title) + "." + format;
          a.href = url;
          a.click();
        } finally {
          setTimeout(() => URL.revokeObjectURL(url), 30000);
        }
      } else
        await printSurveyReport(
          article.current,
          undefined,
          () => !!article.current && current.current === draft,
        );
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-card p-3 text-13">
        <div className="flex w-full min-w-0 flex-wrap items-center gap-2 lg:mr-auto lg:w-auto">
          <Button
            variant="ghost"
            size="sm"
            aria-label={en ? "Back to dashboard" : "返回看板"}
            onClick={onBack}
          >
            <ChevronLeft className="size-4" aria-hidden />
          </Button>
          <strong>{paper.subtitle}</strong>
          <span className="text-muted-foreground">{paper.scope}</span>
        </div>
        <div className="flex w-full flex-wrap items-center justify-between gap-1 sm:w-auto sm:gap-2">
          <Button
            size="sm"
            variant="ghost"
            disabled={!undo || busy}
            aria-label={en ? "Undo report change" : "撤销报告修改"}
            onClick={undo}
          >
            <Undo2 className="size-4" aria-hidden />
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={!redo || busy}
            aria-label={en ? "Redo report change" : "重做报告修改"}
            onClick={redo}
          >
            <Redo2 className="size-4" aria-hidden />
          </Button>
          <Button size="sm" variant="ghost" disabled={busy} onClick={onCreate}>
            {en ? "New report" : "新建报告"}
          </Button>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => setEditing(true)}>
            <FilePenLine aria-hidden className="size-4" />
            {en ? "Edit report" : "编辑报告"}
          </Button>
        </div>
        <div className="grid w-full grid-cols-3 gap-1 sm:flex sm:w-auto sm:gap-2">
          <Button
            size="sm"
            variant="outline"
            aria-label={en ? "Export Word" : "导出 Word"}
            disabled={stale || !exportable || busy}
            onClick={() => void download("docx")}
          >
            <Download aria-hidden className="hidden size-4 sm:block" />
            <span className="sm:hidden">Word</span>
            <span className="hidden sm:inline">{en ? "Export Word" : "导出 Word"}</span>
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={stale || !exportable || busy}
            aria-label={en ? "Export Markdown" : "导出 Markdown"}
            onClick={() => void download("md")}
          >
            <span className="sm:hidden">Markdown</span>
            <span className="hidden sm:inline">{en ? "Export Markdown" : "导出 Markdown"}</span>
          </Button>
          <Button
            size="sm"
            variant="primary"
            disabled={stale || !exportable || busy}
            aria-label={en ? "Print / save PDF" : "打印 / 存为 PDF"}
            onClick={() => void download("pdf")}
          >
            <Printer aria-hidden className="size-4" />
            <span className="sm:hidden">PDF</span>
            <span className="hidden sm:inline">{en ? "Print / save PDF" : "打印 / 存为 PDF"}</span>
          </Button>
        </div>
      </div>
      {stale && (
        <p role="status" className="text-13 text-warning">
          {en
            ? "Results changed. Your edits are still here. Copy your notes, then create a new report to export current results."
            : "统计结果已更新，当前编辑内容已保留。请先复制需要保留的文字，再点「新建报告」重新生成后导出。"}
        </p>
      )}
      {!stale && !exportable && (
        <p role="status" className="text-13 text-warning">
          {en
            ? "Small results in this report prevent exporting. Internal review only."
            : "报告中含有低于披露门槛的分组、选项或日期，仅供内部查看，已停用导出。"}
        </p>
      )}
      {failed && (
        <p role="alert" className="text-13 text-destructive">
          {en ? "Export failed. Please retry." : "导出失败，请重试。"}
        </p>
      )}
      {busy && <p role="status">{en ? "Preparing charts…" : "正在准备图表…"}</p>}
      <div className="mx-auto grid max-w-6xl items-start gap-4 lg:grid-cols-[13rem_minmax(0,1fr)] lg:gap-8">
        <nav aria-label={toc} className="sticky top-0 z-10 min-w-0 bg-background py-2 lg:top-4">
          <h2 className="mb-3 hidden px-3 text-16 font-semibold lg:block">{toc}</h2>
          <Input
            type="search"
            className="mb-2"
            value={query}
            aria-label={en ? "Search chapters" : "搜索报告章节"}
            placeholder={en ? "Search text and tables" : "搜索正文与表格"}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              if (e.key === "Escape") setQuery("");
              if (e.key === "Enter" && matches.length) navigate(matches[0]!);
            }}
          />
          {query.trim() && (
            <p className="mb-2 text-12 text-muted-foreground" role="status">
              {en ? matches.length + " matching chapters" : "匹配 " + matches.length + " 个章节"}
            </p>
          )}
          <select
            className="h-10 w-full rounded-lg border border-border bg-card px-2 text-14 lg:hidden"
            aria-label={toc}
            disabled={!matches.length}
            value={matches.includes(selected) ? selected : ""}
            onChange={(e) => navigate(Number(e.target.value))}
          >
            {!matches.includes(selected) && (
              <option value="" disabled>
                {en ? "Choose a chapter" : "选择章节"}
              </option>
            )}
            {paper.chapters.map(
              (c, i) =>
                matches.includes(i) && (
                  <option key={i} value={i}>
                    {number(i) + "　" + c.label}
                  </option>
                ),
            )}
          </select>
          <div className="mt-2 flex items-center justify-between gap-1">
            <Button
              size="sm"
              variant="ghost"
              aria-label={en ? "Previous chapter" : "上一章"}
              disabled={!matches.some((i) => i < selected)}
              onClick={() => navigate(matches.filter((i) => i < selected).at(-1)!)}
            >
              ←
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setSelected(0);
                article.current?.focus({ preventScroll: true });
                article.current?.scrollIntoView?.({ block: "start" });
              }}
            >
              {en ? "Cover" : "回到封面"}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              aria-label={en ? "Next chapter" : "下一章"}
              disabled={!matches.some((i) => i > selected)}
              onClick={() => navigate(matches.find((i) => i > selected)!)}
            >
              →
            </Button>
          </div>
          <div className="hidden max-h-[60vh] space-y-1 overflow-y-auto lg:block">
            {paper.chapters.map(
              (c, i) =>
                matches.includes(i) && (
                  <button
                    key={i}
                    type="button"
                    onClick={() => navigate(i)}
                    aria-current={i === selected ? "location" : undefined}
                    className={
                      i === selected
                        ? "w-full rounded-lg bg-accent px-3 py-3 text-left text-13 font-medium text-accent-foreground"
                        : "w-full rounded-lg px-3 py-3 text-left text-13 text-muted-foreground transition-colors hover:bg-muted"
                    }
                  >
                    {number(i) + "　" + c.label}
                  </button>
                ),
            )}
            <p className="mt-6 border-t border-border p-3 text-12 leading-6 text-muted-foreground">
              {en
                ? "Only valid responses. No individual answers or contact details."
                : "仅统计有效答卷。图表不含个人答案原文或联系方式。"}
            </p>
          </div>
        </nav>
        <article
          ref={article}
          tabIndex={-1}
          data-testid="survey-insight-paper"
          className="min-w-0 scroll-mt-48 break-words rounded-xl lg:scroll-mt-4 border border-border bg-card p-4 text-16 leading-7 sm:p-9 xl:px-16"
        >
          <div className="flex flex-wrap items-center gap-3 border-b border-border pb-3 text-12 text-muted-foreground">
            <strong className="text-accent-foreground">WorkSpaceX</strong>
            <span> {paper.subtitle} </span>
            <span className="ml-auto"> {paper.date}</span>
          </div>
          <h1 className="mb-2 mt-5 text-24 font-semibold leading-snug sm:text-30">{paper.title}</h1>
          <p className="mb-4 text-13 text-muted-foreground">{paper.audience + "　 /　 " + paper.scope}</p>
          <GraphicView graphic={paper.cover} en={en} />
          <p className="mt-5 whitespace-pre-line border-l-4 border-accent-foreground pl-4 font-medium">
            {paper.summary}
          </p>
          {paper.chapters.map((chapter, i) => (
            <section
              key={i}
              data-index={i}
              tabIndex={-1}
              className="scroll-mt-48 lg:scroll-mt-16 space-y-4 pt-8 focus-visible:ring-2 focus-visible:ring-ring"
            >
              <div style={{ breakInside: "avoid", breakAfter: "avoid" }}>
                <p className="text-13 font-semibold text-accent-foreground">
                  {number(i) + "　/　" + chapter.label}
                </p>
                <h2 className="mt-1 text-20 font-semibold">{chapter.title}</h2>
              </div>
              {chapter.blocks.map((block, j) => (
                <Content key={j} block={block} en={en} />
              ))}
            </section>
          ))}
        </article>
      </div>
      {editing && (
        <EditPaper
          paper={paper}
          close={() => setEditing(false)}
          objective={draft.options.objective ?? ""}
          save={(next, objective) => {
            onChange({
              ...draft,
              paper: next,
              options: { ...draft.options, title: next.title, audience: next.audience, objective },
            });
            setEditing(false);
          }}
        />
      )}
    </>
  );
}
