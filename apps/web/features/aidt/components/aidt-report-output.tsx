"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import { MarkdownProse } from "@/components/chat/markdown-prose";
import { AidtReportVersions } from "./aidt-report-versions";
import type { AidtReportHistoryScope } from "../lib/aidt-report-history";
import type { AidtSharedReportController } from "../lib/use-aidt-shared-stages";

export function AidtReportOutput({ text, proposalText, shared, historyScope, reportEntityId, onChange, readOnly = false }: {
  text: string | null; onChange?: (value: string) => void; readOnly?: boolean;
  proposalText?: string | null;
  shared?: AidtSharedReportController;
  historyScope?: AidtReportHistoryScope;
  reportEntityId?: string;
}) {
  const [editing, setEditing] = React.useState(false);
  const [dismissed, setDismissed] = React.useState<string | null>(null);
  const draft = proposalText?.trim();
  const showProposal = Boolean(draft && draft !== dismissed && draft !== text && draft !== shared?.serverMarkdown);
  const value = showProposal ? draft : text ?? shared?.serverMarkdown;
  const confirmed = Boolean(!showProposal && shared?.matchesServer && shared?.confirmedAtRevision);
  return <section aria-label="小组报告产物" className="space-y-3" data-testid="aidt-report-preview">
    <header className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-16 font-semibold">小组报告</h2>
      {onChange && !readOnly && !showProposal && <Button type="button" variant="outline" size="sm" onClick={() => {
        setEditing(previous => !previous); setDismissed(draft || null);
      }}>{editing ? "阅读预览" : "编辑 Markdown"}</Button>}
    </header>
    {shared?.loading && !value ? <p role="status" className="text-12">正在读取报告…</p> : (value || editing) ? <>
      <p className="text-12 text-muted-foreground" data-testid="aidt-report-save-state">
        {confirmed ? `已确认 · V${shared?.confirmedAtRevision}` : showProposal ? "AI 草稿 · 待采用" : shared?.matchesServer ? "已保存 · 待确认" : "草稿 · 未保存"}
      </p>
      {editing && !showProposal && !readOnly && onChange
        ? <textarea aria-label="报告 Markdown 正文" maxLength={100000} value={text ?? shared?.serverMarkdown ?? ""} className="min-h-96 w-full rounded-control border border-border bg-background p-3 text-13 leading-relaxed" onChange={event => onChange(event.currentTarget.value)} />
        : <article aria-label="报告正文" className="chat-markdown break-words rounded-container border border-border bg-card p-4 text-14 leading-relaxed"><MarkdownProse text={value || ""} /></article>}
    </> : <p className="text-12 text-muted-foreground">暂无报告产物。</p>}
    {historyScope && <AidtReportVersions scope={historyScope} confirmedRevision={shared?.confirmedAtRevision} reportEntityId={reportEntityId} />}
  </section>;
}
