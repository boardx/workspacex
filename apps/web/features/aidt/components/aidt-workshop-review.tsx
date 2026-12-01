import * as React from "react";
import Link from "next/link";
import { ArrowLeft, Diamond } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { AidtSharedStage } from "../lib/live-aidt-stages";
import { aidtReportSourceLinks } from "../lib/aidt-report-source-links";
import { AIDT_OUTPUTS, aidtUiStageSummary } from "../lib/aidt-ui-drafts";
import { AIDT_STEPS, aidtHref } from "../lib/project-aidt";
import { aidtReportChatHref, savedGroupReport } from "../lib/aidt-report-task";
import { AidtSavedTextPrint } from "./aidt-saved-text-print";
import styles from "./aidt-workshop.module.css";

export function WorkshopStageResult({ stage, linkToStep = false }: { stage: AidtSharedStage; linkToStep?: boolean }) {
  const title = AIDT_OUTPUTS[stage.stageId]!.title;
  const links = aidtReportSourceLinks(stage);
  // Interview, definition and test worksheets recheck current access to the
  // underlying evidence before showing or printing research material.
  const requiresEvidence = [2, 3, 6].includes(stage.stageId);
  const summary = requiresEvidence ? "" : aidtUiStageSummary(stage.stageId, stage.content.draft);
  return <article className="space-y-3 rounded-xl border border-border p-4">
    <header><p className="text-12 text-muted-foreground">第 {String(stage.stageId).padStart(2, "0")} 步 · 已确认 · V{stage.revision}</p>
      <h3 className="mt-1 text-16 font-semibold">{title}</h3></header>
    {links.length > 0 && <ul aria-label="此版本关联的产物与来源" className="space-y-2">
      {links.map(link => <li key={link.id}><Link className="break-words text-14 underline underline-offset-2" href={link.href}>{link.title}</Link></li>)}
    </ul>}
    {summary && <details open={!links.length} className="text-13"><summary className="cursor-pointer">查看版本摘要</summary>
      <p className="my-3 whitespace-pre-wrap break-words">{summary}</p>
      <AidtSavedTextPrint projectId={stage.projectId} stageId={stage.stageId} label="导出摘要 PDF" draft={stage.content.draft} selectText={draft => aidtUiStageSummary(stage.stageId, draft)} />
    </details>}
    {linkToStep && <Link href={aidtHref(stage.projectId, stage.stageId)} className="text-13 underline">打开步骤</Link>}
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

export function WorkshopArtifacts({ children }: { children: React.ReactNode }) {
  return <aside className={styles["stage-artifacts"]} aria-label="本步产物">
    <h2><Diamond size={16} aria-hidden />产物</h2>{children}
  </aside>;
}

export function WorkshopReview({ projectId, stages, completed, reportConfirmed, error, retry }: {
  projectId: string; stages: Readonly<Record<number, AidtSharedStage>>;
  completed: ReadonlySet<number> | null; reportConfirmed?: boolean; error?: string; retry: () => void;
}) {
  const report = savedGroupReport(stages[6]);
  const reportReady = completed?.size === AIDT_STEPS.length && (reportConfirmed ?? Boolean(report?.confirmedAtRevision));
  return <section className="mx-auto w-full max-w-5xl flex-1 space-y-5 overflow-y-auto px-6 py-8" data-testid="aidt-workshop-review">
    <Link href={aidtHref(projectId)} className="inline-flex items-center gap-2 text-13"><ArrowLeft aria-hidden size={16} />返回工作坊总览</Link>
    <header><h1 className="text-24 font-semibold">成果回顾</h1><p className="mt-1 text-14 text-muted-foreground">查看本轮已确认的成果与来源。</p></header>
    {error ? <div role="alert"><p>{error}</p><Button variant="outline" onClick={retry}>重新读取成果</Button></div>
      : !completed ? <p role="status">正在核对完成状态…</p> : completed.size === 0 ? <p>确认步骤成果后，就能在这里回顾。</p>
      : AIDT_STEPS.map(({ id }) => completed.has(id) && stages[id] ? <WorkshopStageResult key={id} stage={stages[id]!} linkToStep /> : null)}
    {!error && reportReady && report?.confirmedAtRevision && <article className="space-y-2 rounded-xl border border-border p-4">
      <p className="text-12 text-muted-foreground">第 07 步 · 已确认 · V{report.confirmedAtRevision}</p>
      <h3 className="text-16 font-semibold">项目报告</h3>
      <Link className="text-14 underline underline-offset-2" href={aidtReportChatHref(projectId, { tool: "report" })}>阅读小组报告</Link>
    </article>}
  </section>;
}
