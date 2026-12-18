import { useEffect, useRef, useState } from "react";
import { ChevronLeft, Download, FilePenLine, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { reportFileTitle } from "../report/report-format";
import { printSurveyReport } from "../report/report-export";
import { GraphicView } from "./graphic-view";
import type { Draft } from "./paper";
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
          ? "rounded-md bg-muted p-4 font-medium"
          : block.kind === "note"
            ? "text-13 text-muted-foreground"
            : "whitespace-pre-line"
      }
    >
      {block.text}
    </p>
  );
}

function EditPaper({
  paper,
  close,
  save,
}: {
  paper: Paper;
  close: () => void;
  save: (paper: Paper) => void;
}) {
  const [working, setWorking] = useState(paper);
  const en = paper.english;
  const area = "w-full rounded-md border border-border bg-card p-3 text-14";
  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o) close();
      }}
    >
      <DialogContent className="max-w-2xl overflow-y-auto">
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
          {en ? "Summary" : "执行摘要"}
          <textarea
            rows={4}
            className={area}
            value={working.summary}
            onChange={(e) => setWorking({ ...working, summary: e.target.value })}
          />
        </label>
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
                (b.kind === "p" || b.kind === "callout") && (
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
        <Button
          variant="primary"
          disabled={!working.title.trim() || working.chapters.some((ch) => !ch.title.trim())}
          onClick={() => save(working)}
        >
          {en ? "Apply edits" : "保存修改"}
        </Button>
      </DialogContent>
    </Dialog>
  );
}

export function Reader({
  draft,
  stale,
  onChange,
  onCreate,
  onBack,
}: {
  draft: Draft;
  stale: boolean;
  onChange: (draft: Draft) => void;
  onCreate: () => void;
  onBack: () => void;
}) {
  const { paper, exportable } = draft;
  const en = paper.english;
  const [selected, setSelected] = useState(0);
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
      section.scrollIntoView({ block: "start" });
      setSelected(index);
    }
  };
  useEffect(() => {
    if (!article.current || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.find((e) => e.isIntersecting);
        if (visible) setSelected(Number(visible.target.getAttribute("data-index")));
      },
      { rootMargin: "-5% 0px -65% 0px" },
    );
    article.current.querySelectorAll("section").forEach((s) => observer.observe(s));
    return () => observer.disconnect();
  }, []);
  const download = async (word: boolean) => {
    if (stale || !exportable || busy || !article.current) return;
    setBusy(true);
    setFailed(false);
    try {
      if (word) {
        const { wordBlob } = await import("./word");
        const url = URL.createObjectURL(await wordBlob(paper));
        try {
          if (!article.current) return;
          const a = document.createElement("a");
          a.download = reportFileTitle(paper.title) + ".docx";
          a.href = url;
          a.click();
        } finally {
          setTimeout(() => URL.revokeObjectURL(url), 30000);
        }
      } else await printSurveyReport(article.current);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-card p-3 text-13">
        <Button
          variant="ghost"
          size="sm"
          aria-label={en ? "Back to dashboard" : "返回看板"}
          onClick={onBack}
        >
          <ChevronLeft className="size-4" aria-hidden />
        </Button>
        <strong>{paper.subtitle}</strong>
        <span className="mr-auto text-muted-foreground">{paper.scope}</span>
        <Button size="sm" variant="ghost" onClick={onCreate}>
          {en ? "New report" : "新建报告"}
        </Button>
        <Button size="sm" variant="outline" onClick={() => setEditing(true)}>
          <FilePenLine aria-hidden className="size-4" />
          {en ? "Edit report" : "编辑报告"}
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={stale || !exportable || busy}
          onClick={() => void download(true)}
        >
          <Download aria-hidden className="size-4" />
          {en ? "Export Word" : "导出 Word"}
        </Button>
        <Button
          size="sm"
          variant="primary"
          disabled={stale || !exportable || busy}
          onClick={() => void download(false)}
        >
          <Printer aria-hidden className="size-4" />
          {en ? "Print / save PDF" : "打印 / 存为 PDF"}
        </Button>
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
          <select
            className="h-10 w-full rounded-lg border border-border bg-card px-2 text-14 lg:hidden"
            aria-label={toc}
            value={selected}
            onChange={(e) => navigate(Number(e.target.value))}
          >
            {paper.chapters.map((c, i) => (
              <option key={i} value={i}>
                {number(i) + "　" + c.label}
              </option>
            ))}
          </select>
          <div className="hidden space-y-1 lg:block">
            {paper.chapters.map((c, i) => (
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
            ))}
            <p className="mt-6 border-t border-border p-3 text-12 leading-6 text-muted-foreground">
              {en
                ? "Only valid responses. No individual answers or contact details."
                : "仅统计有效答卷。图表不含个人答案原文或联系方式。"}
            </p>
          </div>
        </nav>
        <article
          ref={article}
          data-testid="survey-insight-paper"
          className="min-w-0 break-words rounded-xl border border-border bg-card p-4 text-16 leading-7 sm:p-9 xl:px-16"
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
              className="scroll-mt-16 space-y-4 pt-8 focus-visible:ring-2 focus-visible:ring-ring"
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
          save={(next) => {
            onChange({ ...draft, paper: next });
            setEditing(false);
          }}
        />
      )}
    </>
  );
}
