"use client";

import { MarkdownProse } from "@/components/chat/markdown-prose";
import { AidtReportVersions } from "./aidt-report-versions";
import type { AidtReportHistoryScope } from "../lib/aidt-report-history";
import type { AidtSharedReportController } from "../lib/use-aidt-shared-stages";

export function AidtReportOutput({ shared, historyScope, reportEntityId }: {
  shared: Pick<AidtSharedReportController, "serverMarkdown" | "confirmedAtRevision">;
  historyScope?: AidtReportHistoryScope;
  reportEntityId?: string;
}) {
  if (!shared.serverMarkdown || !shared.confirmedAtRevision) return null;
  return <section aria-label="小组报告产物" className="space-y-3" data-testid="aidt-report-preview">
    <h2 className="text-16 font-semibold">小组报告</h2>
    <p className="text-12 text-muted-foreground" data-testid="aidt-report-save-state">已确认 · V{shared.confirmedAtRevision}</p>
    <article aria-label="报告正文" className="chat-markdown break-words rounded-container border border-border bg-card p-4 text-14 leading-relaxed">
      <MarkdownProse text={shared.serverMarkdown} />
    </article>
    {historyScope && <AidtReportVersions scope={historyScope} confirmedRevision={shared.confirmedAtRevision} reportEntityId={reportEntityId} />}
  </section>;
}
