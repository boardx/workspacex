import * as React from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { AidtSharedStage } from "../lib/live-aidt-stages";
import { aidtReportSourceLinks } from "../lib/aidt-report-source-links";
import { AIDT_OUTPUTS, aidtUiStageSummary } from "../lib/aidt-ui-drafts";
import { AIDT_STEPS, aidtHref } from "../lib/project-aidt";
import { aidtReportChatHref, savedGroupReport } from "../lib/aidt-report-task";
import { workshopProgressLabel } from "./aidt-workshop-overview";
import { AidtSavedTextPrint } from "./aidt-saved-text-print";

export function WorkshopStageResult({ stage, linkToStep = false }: { stage: AidtSharedStage; linkToStep?: boolean }) {
  const Heading = linkToStep ? "h2" : "h3";
  const title = AIDT_OUTPUTS[stage.stageId]!.title;
  const links = aidtReportSourceLinks(stage);
  // Interview, definition and test worksheets recheck current access to the
  // underlying evidence before showing or printing research material.
  const requiresEvidence = [2, 3, 6].includes(stage.stageId);
  const summary = requiresEvidence ? "" : aidtUiStageSummary(stage.stageId, stage.content.draft);
  return <article className="space-y-3 rounded-xl border border-border p-4">
    <header><p className="text-12 text-muted-foreground">第 {String(stage.stageId).padStart(2, "0")} 步 · 已确认 · V{stage.revision}</p>
      <Heading className="mt-1 break-words text-16 font-semibold">{title}</Heading></header>
    {links.length > 0 && <ul aria-label="此版本关联的产物与来源" className="space-y-2">
      {links.map(link => <li key={link.id}><Link className="break-words text-14 underline underline-offset-2" href={link.href}>{link.title}</Link></li>)}
    </ul>}
    {summary && <details open={!links.length} className="text-13"><summary className="cursor-pointer">查看版本摘要</summary>
      <p className="my-3 whitespace-pre-wrap break-words">{summary}</p>
      <AidtSavedTextPrint projectId={stage.projectId} stageId={stage.stageId} label="导出摘要 PDF" draft={stage.content.draft} selectText={draft => aidtUiStageSummary(stage.stageId, draft)} />
    </details>}
    {linkToStep && <Link href={aidtHref(stage.projectId, stage.stageId)} className="text-13 underline">打开第 {String(stage.stageId).padStart(2, "0")} 步 · {AIDT_STEPS.find(step => step.id === stage.stageId)?.title}</Link>}
  </article>;
}

export function WorkshopShareStep({ href }: { href: string }) {
  const [copied, setCopied] = React.useState(false);
  const [manualLink, setManualLink] = React.useState("");
  async function copyLink() {
    const url = new URL(href, window.location.origin).href;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setManualLink("");
    } catch {
      setManualLink(url);
      setCopied(false);
    }
  }
  return <div className="ml-auto flex max-w-full flex-wrap items-center gap-2">
    <Button type="button" variant="outline" size="sm" onClick={copyLink}>分享</Button>
    {copied && <span role="status" className="text-12 text-muted-foreground">步骤链接已复制</span>}
    {manualLink && <label className="text-12">复制步骤链接 <input className="rounded-control border border-border p-1" readOnly value={manualLink} onFocus={event => event.currentTarget.select()} /></label>}
  </div>;
}

export function WorkshopReview({ projectId, stages, completed, reportConfirmed, error, retry }: {
  projectId: string; stages: Readonly<Record<number, AidtSharedStage>>;
  completed: ReadonlySet<number> | null; reportConfirmed?: boolean; error?: string; retry: () => void;
}) {
  const report = savedGroupReport(stages[6]);
  const reportReady = completed?.size === AIDT_STEPS.length && (reportConfirmed ?? Boolean(report?.confirmedAtRevision));
  const next = AIDT_STEPS.find(step => !completed?.has(step.id));
  return <section className="mx-auto min-h-0 min-w-0 w-full max-w-5xl flex-1 space-y-5 overflow-y-auto break-words px-4 py-4 sm:px-6 sm:py-8" data-testid="aidt-workshop-review">
    <Link href={aidtHref(projectId)} className="inline-flex min-h-11 items-center gap-2 rounded-control px-2 text-13 transition-colors hover:bg-muted focus-visible:ring-2"><ArrowLeft aria-hidden size={16} />返回工作坊总览</Link>
    <header className="space-y-2 border-b border-border pb-6"><p className="text-13 text-muted-foreground">{completed && !error ? workshopProgressLabel(completed.size, reportReady) : "小组成果"}</p><h1 className="text-3xl font-semibold">成果回顾</h1><p className="mt-1 text-14 text-muted-foreground">查看本轮已确认的成果与来源。</p></header>
    {error ? <div role="alert"><p>{error}</p><Button variant="outline" onClick={retry}>重新读取成果</Button></div>
      : !completed ? <p role="status">正在核对完成状态…</p> : completed.size === 0 ? <div className="space-y-3"><p>确认步骤成果后，就能在这里回顾。</p><Button asChild variant="primary"><Link href={aidtHref(projectId, 1)}>开始第 01 步</Link></Button></div>
      : <div className="grid gap-4 sm:grid-cols-2">{AIDT_STEPS.map(({ id }) => completed.has(id) && stages[id] ? <WorkshopStageResult key={id} stage={stages[id]!} linkToStep /> : null)}</div>}
    {!error && completed && completed.size > 0 && next && <Button asChild variant="outline"><Link href={aidtHref(projectId, next.id)}>继续第 {String(next.id).padStart(2, "0")} 步 · {next.title}</Link></Button>}
    {!error && completed?.size === AIDT_STEPS.length && !reportReady && <article className="space-y-2 rounded-xl border border-border p-4">
      <p className="text-12 text-muted-foreground">第 07 步 · 待确认</p><h2 className="text-16 font-semibold">项目报告</h2>
      <p className="text-13">六步成果已齐，可以核对来源并整理小组报告。</p>
      <Button asChild variant="outline"><Link href={aidtReportChatHref(projectId, { tool: "report", entityId: "group-report" })}>继续整理小组报告</Link></Button>
    </article>}
    {!error && reportReady && !report?.confirmedAtRevision && <div role="status" className="space-y-2">
      <p className="text-13">已记录报告确认状态，此次未读取到对应版本。</p>
      <Button variant="outline" size="sm" onClick={retry}>重新读取成果</Button>
    </div>}
    {!error && reportReady && report?.confirmedAtRevision && <article className="space-y-2 rounded-xl border border-border p-4">
      <p className="text-12 text-muted-foreground">第 07 步 · 已确认 · V{report.confirmedAtRevision}</p>
      <h2 className="text-16 font-semibold">项目报告</h2>
      {report.sourceStageRevisions.length > 0 && <details className="text-13">
        <summary className="cursor-pointer font-medium">核对报告引用的步骤版本</summary>
        <ol className="mt-2 grid gap-2 sm:grid-cols-2">
          {report.sourceStageRevisions.map(source => <li key={source.stageId} className="flex justify-between gap-2 rounded-md bg-muted px-3 py-2">
            <span>第 {source.stageId} 步 · {AIDT_STEPS.find(step => step.id === source.stageId)?.title}</span><strong>V{source.revision}</strong>
          </li>)}
        </ol>
      </details>}
      <Link className="inline-flex min-h-11 items-center rounded-control px-3 text-14 font-medium underline underline-offset-2 transition-colors hover:bg-muted focus-visible:ring-2" href={aidtReportChatHref(projectId, { tool: "report", entityId: "group-report" })}>阅读小组报告</Link>
    </article>}
  </section>;
}
