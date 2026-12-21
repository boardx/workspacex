import { useEffect, useRef, useState } from "react";
import { matchesChapter, manuscript } from "./manuscript";
import { Undo2, Redo2, ChevronLeft, Download, FilePenLine, Printer, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { reportFileTitle } from "../report/report-format";
import { printSurveyReport } from "../report/report-export";
import { GraphicView } from "./graphic-view";
import { objectiveBlock, type Draft } from "./paper";
import type { Block, Paper } from "./types";

type ReportFormat = "docx" | "pdf" | "md";
const formatNames = { docx: "Word", pdf: "PDF", md: "Markdown" };

function Content({ block, en, canShare }: { block: Block; en: boolean; canShare: boolean }) {
  if (block.kind === "graphic") return <GraphicView graphic={block} en={en} canShare={canShare} />;
  if (block.kind === "table")
    return (
      <figure className="space-y-2">
        <h3 className="text-14 font-semibold">{block.title}</h3>
        <div tabIndex={0} role="region" aria-label={block.title}
          className="overflow-auto rounded-control border border-border focus-visible:ring-2 focus-visible:ring-ring">
          <table aria-label={block.title} className="w-full min-w-[450px] table-fixed border-collapse text-left text-13">
            <thead>
              <tr>
                {block.headers.map((h, i) => (
                  <th scope="col"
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
  const [beforeReset, setBeforeReset] = useState<{ working: Paper; goal: string }>();
  const editor = useRef<HTMLDivElement>(null);
  function locateMissing() {
    const field = editor.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
    if (!field) return;
    const chapter = field.closest("details");
    if (chapter) chapter.open = true;
    field.focus();
    field.scrollIntoView?.({ block: "center" });
  }
  function apply() {
    if (!changed || discard || invalid) return;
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
  const missing = [
    !working.title.trim() && (en ? "Title" : "报告标题"),
    !working.audience.trim() && (en ? "Audience" : "阅读对象"),
    !working.summary.trim() && (en ? "Summary" : "执行摘要"),
    ...working.chapters.map((c, i) => !c.title.trim() && (c.label || (en ? "Chapter " + (i + 1) : "第 " + (i + 1) + " 章"))),
  ].filter(Boolean);
  const invalid = missing.length > 0;
  const changed =
    goal.trim() !== objective.trim() ||
    working.title !== paper.title || working.audience !== paper.audience || working.summary !== paper.summary ||
    working.chapters.some((chapter, i) => {
      const original = paper.chapters[i]!;
      if (chapter === original) return false;
      if (chapter.title !== original.title) return true;
      return chapter.blocks.some((block, j) => {
        const before = original.blocks[j]!;
        return "text" in block && "text" in before && block.text !== before.text;
      });
    });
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
        ref={editor}
        className="max-w-2xl overflow-y-auto"
        onChangeCapture={() => { if (beforeReset) setBeforeReset(undefined); }}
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
            !discard
          ) {
            e.preventDefault();
            if (invalid) locateMissing();
            else apply();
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
            required aria-invalid={!working.title.trim() || undefined}
            onChange={(e) => setWorking({ ...working, title: e.target.value })}
          />
        </label>
        <label className="grid gap-2 text-13">
          {en ? "Audience" : "阅读对象"}
          <Input
            maxLength={80}
            value={working.audience}
            required aria-invalid={!working.audience.trim() || undefined}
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
            required aria-invalid={!working.summary.trim() || undefined}
            onChange={(e) => setWorking({ ...working, summary: e.target.value })}
          />
        </label>
        <div className="flex flex-wrap items-center justify-between gap-2 text-12 text-muted-foreground">
          <span>{en ? "Ctrl / ⌘ + Enter to apply" : "Ctrl / ⌘ + Enter 保存"}</span>
          <Button
            size="sm"
            variant="ghost"
            disabled={!changed && !beforeReset}
            onClick={() => {
              if (beforeReset) {
                setWorking(beforeReset.working);
                setGoal(beforeReset.goal);
                setBeforeReset(undefined);
                return;
              }
              setBeforeReset({ working, goal });
              setWorking(paper);
              setGoal(objective);
              setDiscard(false);
            }}
          >
            {beforeReset ? (en ? "Undo reset" : "撤销重置") : (en ? "Reset edits" : "重置本次修改")}
          </Button>
        </div>
        {working.chapters.map((c, i) => (
          <details key={i} className="rounded-md border border-border p-3">
            <summary className="cursor-pointer text-14 font-medium">
              {c.label}
              {!c.title.trim() && <span className="ml-2 text-12 text-destructive">{en ? "Title required" : "请填写章节标题"}</span>}
            </summary>
            <Input
              className="mt-2"
              aria-label={c.label}
              value={c.title}
              required aria-invalid={!c.title.trim() || undefined}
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
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="min-w-0 break-words text-13 text-destructive" role="alert">
              {en ? "Required fields missing (" + missing.length + "). Complete " + missing[0] + " first."
                : "有 " + missing.length + " 个必填项未填，请先补全「" + missing[0] + "」。"}
            </p>
            <Button size="sm" variant="outline" onClick={locateMissing}>
              {en ? "Go to first missing field" : "定位首个未填项"}
            </Button>
          </div>
        )}
        <Button variant="primary" disabled={invalid || !changed} onClick={apply}>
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
  onExportingChange,
  stale,
  undo,
  redo,
  onChange,
  onCreate,
  onBack,
}: {
  draft: Draft;
  onExportingChange?: (busy: boolean) => void;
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
  const chapterSearch = useRef<HTMLInputElement>(null);
  const chapterList = useRef<HTMLDivElement>(null);
  const [cursor, setCursor] = useState<number>();
  const matches = paper.chapters.map((c, i) => (matchesChapter(c, query) ? i : -1)).filter((i) => i >= 0);
  const candidate = cursor !== undefined && matches.includes(cursor) ? cursor : undefined;
  const [editing, setEditing] = useState(false);
  const [preparing, setPreparing] = useState<ReportFormat>();
  const busy = preparing !== undefined;
  const [failed, setFailed] = useState<{ format: ReportFormat; draft: Draft }>();
  useEffect(() => {
    if (!busy || !onExportingChange) return;
    onExportingChange(true);
    return () => onExportingChange(false);
  }, [busy, onExportingChange]);
  const article = useRef<HTMLElement>(null);
  const toc = en ? "Contents" : "报告目录";
  const number = (i: number) => String(i + 1).padStart(2, "0");
  const navigate = (index: number) => {
    const section = article.current?.querySelectorAll("section")[index];
    if (section) {
      setCursor(undefined);
      section.focus({ preventScroll: true });
      section.scrollIntoView?.({ block: "start" });
      setSelected(index);
    }
  };
  function clearChapterSearch() {
    setQuery("");
    setCursor(undefined);
    chapterSearch.current?.focus();
  }
  function chapterKey(event: React.KeyboardEvent, chapter?: number) {
    if (event.defaultPrevented || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229 ||
        event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    if (event.key === "Escape" && query) {
      event.preventDefault();
      event.stopPropagation();
      clearChapterSearch();
      return;
    }
    if (!matches.length) return;
    const currentIndex = chapter ?? candidate;
    if (event.key === "Enter") {
      event.preventDefault();
      if (!event.repeat) navigate(currentIndex ?? matches[0]!);
      return;
    }
    const position = currentIndex === undefined ? -1 : matches.indexOf(currentIndex);
    const last = matches.length - 1;
    const target = event.key === "Home" ? 0 : event.key === "End" ? last
      : event.key === "ArrowDown" ? Math.min(position + 1, last)
      : event.key === "ArrowUp" ? (position < 0 ? last : Math.max(0, position - 1)) : undefined;
    if (target === undefined) return;
    event.preventDefault();
    const button = chapterList.current?.querySelectorAll("button")[target];
    if (chapter !== undefined) button?.focus();
    else setCursor(matches[target]);
    button?.scrollIntoView?.({ block: "nearest" });
  }
  useEffect(() => {
    // Each generated report owns a new cover. Edits and their history retain it.
    setSelected(0);
    setQuery("");
    setCursor(undefined);
  }, [paper.cover, paper.kind, paper.scope]);
  useEffect(() => {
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
  }, [paper.chapters.length]);
  const current = useRef<Draft | undefined>(undefined);
  useEffect(() => {
    current.current = stale ? undefined : draft;
  }, [draft, stale]);
  const download = async (format: ReportFormat) => {
    if (stale || !exportable || busy || !article.current) return;
    setPreparing(format);
    setFailed(undefined);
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
      if (current.current === draft) setFailed({ format, draft });
    } finally {
      setPreparing(undefined);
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
            disabled={busy}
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
        <p role="status" className="flex items-start gap-2 rounded-control bg-warning-tint px-3 py-2 text-13 leading-5 text-warning-tint-foreground">
          <ShieldAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
          {en
            ? "Results changed. Your edits are still here. Copy your notes, then create a new report to export current results."
            : "统计结果已更新，当前编辑内容已保留。请先复制需要保留的文字，再点「新建报告」重新生成后导出。"}
        </p>
      )}
      {!stale && !exportable && (
        <p role="status" className="flex items-start gap-2 rounded-control bg-warning-tint px-3 py-2 text-13 leading-5 text-warning-tint-foreground">
          <ShieldAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
          {en
            ? "Small results in this report prevent exporting. Internal review only."
            : "报告中含有低于披露门槛的分组、选项或日期，仅供内部查看，已停用导出。"}
        </p>
      )}
      {failed && failed.draft === draft && !stale && exportable && (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-13 text-destructive">
          {failed.format === "pdf"
            ? (en ? "Unable to prepare the print preview." : "无法准备 PDF 打印预览。")
            : (en ? `Unable to create the ${formatNames[failed.format]} file.` : `无法生成 ${formatNames[failed.format]} 文件。`)}
          <Button size="sm" variant="outline" onClick={() => void download(failed.format)}>
            {(en ? "Retry " : "重试导出 ") + formatNames[failed.format]}
          </Button>
        </div>
      )}
      {preparing && <p role="status" className="text-13 text-muted-foreground">{en
        ? `Preparing ${formatNames[preparing]}… Keep this page open.`
        : `正在准备 ${formatNames[preparing]}，请保持当前页面打开。`}</p>}
      <div className="mx-auto grid max-w-6xl items-start gap-4 lg:grid-cols-[13rem_minmax(0,1fr)] lg:gap-8">
        <nav aria-label={toc} className="top-0 z-10 min-w-0 bg-background py-2 lg:top-4 [@media(min-height:36rem)]:sticky">
          <div className="mb-3 hidden items-center justify-between px-2 lg:flex">
            <h2 className="text-16 font-semibold">{toc}</h2>
            <span className="text-12 tabular-nums text-muted-foreground">
              {number(selected)} / {paper.chapters.length}
            </span>
          </div>
          <Input
            ref={chapterSearch}
            type="search"
            className="mb-2"
            value={query}
            aria-label={en ? "Search chapters" : "搜索报告章节"}
            placeholder={en ? "Search text and tables" : "搜索正文与表格"}
            onChange={e => { setQuery(e.target.value); setCursor(undefined); }}
            onBlur={() => setCursor(undefined)}
            onKeyDown={e => chapterKey(e)}
          />
          {!query.trim() && candidate === undefined && (
            <p className="mb-2 hidden px-2 text-12 text-muted-foreground lg:block">
              {en ? "↑ ↓ Select · Enter to jump" : "↑ ↓ 选择章节 · 回车跳转"}
            </p>
          )}
          {query.trim() && !matches.length ? (
            <div className="mb-2 flex flex-wrap items-center justify-between gap-1">
              <p role="status" className="text-12 text-muted-foreground">{en ? "No matching chapters" : "没有匹配的章节"}</p>
              <Button type="button" variant="ghost" size="sm" onClick={clearChapterSearch}>
                {en ? "Clear search" : "清除搜索"}
              </Button>
            </div>
          ) : (query.trim() || candidate !== undefined) && (
            <p className="mb-2 break-words text-12 text-muted-foreground" role="status">
              {candidate !== undefined
                ? `${matches.indexOf(candidate) + 1} / ${matches.length} · ${paper.chapters[candidate]!.label}`
                : en ? matches.length + " matching chapters" : "匹配 " + matches.length + " 个章节"}
            </p>
          )}
          <select
            className="h-11 w-full rounded-control border border-border bg-card px-2 text-14 disabled:hidden lg:hidden"
            aria-label={toc}
            disabled={!matches.length}
            value={candidate ?? (matches.includes(selected) ? selected : "")}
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
          <div className="mt-2 flex items-center justify-between gap-1 max-lg:[&>button]:min-h-10 max-lg:[&>button]:min-w-10">
            <Button
              size="sm"
              variant="ghost"
              className={!matches.length ? "hidden" : undefined}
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
              className={!matches.length ? "hidden" : undefined}
              aria-label={en ? "Next chapter" : "下一章"}
              disabled={!matches.some((i) => i > selected)}
              onClick={() => navigate(matches.find((i) => i > selected)!)}
            >
              →
            </Button>
          </div>
          <div ref={chapterList} className="hidden max-h-[60vh] space-y-1 overflow-y-auto [overflow-wrap:anywhere] lg:block">
            {paper.chapters.map(
              (c, i) =>
                matches.includes(i) && (
                  <button
                    key={i}
                    type="button"
                    onClick={() => navigate(i)}
                    onKeyDown={event => chapterKey(event, i)}
                    aria-current={i === selected ? "location" : undefined}
                    className={
                      i === (candidate ?? selected)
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
          <h1 className="mb-2 mt-5 text-balance text-24 font-semibold leading-snug sm:text-30">{paper.title}</h1>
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
              className="mt-8 scroll-mt-56 space-y-4 border-t border-border pt-6 focus-visible:ring-2 focus-visible:ring-ring lg:scroll-mt-16"
            >
              <div style={{ breakInside: "avoid", breakAfter: "avoid" }}>
                <p className="text-13 font-semibold text-accent-foreground">
                  {number(i) + "　/　" + chapter.label}
                </p>
                <h2 className="mt-1 text-balance text-20 font-semibold leading-snug">{chapter.title}</h2>
              </div>
              {chapter.blocks.map((block, j) => (
                <Content key={j} block={block} en={en} canShare={exportable && !stale && !busy} />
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
