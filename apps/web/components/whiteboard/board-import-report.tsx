"use client";

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n/provider';
import type { WhiteboardImportReport } from '@/lib/live-whiteboard-import';

export type ImportReportSnapshot =
  | { phase: 'preflight'; data: WhiteboardImportReport }
  | { phase: 'result'; data: WhiteboardImportReport; preflight: WhiteboardImportReport };

export function BoardImportReport({ snapshot }: { snapshot: ImportReportSnapshot }) {
  const { t } = useI18n();
  const [onlyIssues, setOnlyIssues] = useState(false);
  const report = snapshot.data;
  const attention = report.items.filter(item => item.outcome !== 'success');
  const rows = onlyIssues ? attention : report.items;

  function download(data: WhiteboardImportReport, phase: ImportReportSnapshot['phase']) {
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `whiteboard-import-${data.importId}-${phase}.json`;
    try { anchor.click(); }
    finally { URL.revokeObjectURL(url); }
  }

  return <section data-testid="board-import-report" className="space-y-2 border-t pt-3 text-12">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="font-semibold">{t(snapshot.phase === 'preflight' ? 'englishCleanup.boardImportPreflightReport' : 'englishCleanup.boardImportFinalReport')}</h3>
      <Button data-testid="board-import-report-download" size="sm" variant="outline" onClick={() => download(report, snapshot.phase)}>导出报告</Button>
    </div>
    {snapshot.phase === 'result' && <Button data-testid="board-import-preflight-download" size="sm" variant="ghost" onClick={() => download(snapshot.preflight, 'preflight')}>
      {t('englishCleanup.boardImportDownloadPreflight')}
    </Button>}
    <p>成功 {report.items.length - attention.length} · 降级 {report.items.filter(item => item.outcome === 'downgraded').length} · 跳过 {report.items.filter(item => item.outcome === 'skipped').length} · 失败 {report.items.filter(item => item.outcome === 'failed').length}</p>
    {report.issues.length > 0 && <ul data-testid="board-import-report-issues" aria-label={t('englishCleanup.boardImportIssues')} className="max-h-36 space-y-1 overflow-auto break-words">
      {report.issues.map((issue, index) => <li key={`${issue.code}-${index}`}>{issue.detail}</li>)}
    </ul>}
    {report.items.length > 0 && <>
      <Button data-testid="board-import-report-attention" size="sm" variant={onlyIssues ? 'secondary' : 'outline'} aria-pressed={onlyIssues} onClick={() => setOnlyIssues(value => !value)}>
        {t('englishCleanup.boardImportOnlyIssues', { count: attention.length })}
      </Button>
      {onlyIssues && !rows.length && <p>{t('englishCleanup.boardImportNoItemIssues')}</p>}
      <ul data-testid="board-import-report-rows" className="max-h-40 overflow-auto break-words">
        {rows.map((item, index) => <li key={`${item.sourceId}-${index}`}>{item.sourceId} · {item.outcome}{item.reasonCode ? ` · ${item.reasonCode}` : ''}{item.detail ? ` · ${item.detail}` : ''}</li>)}
      </ul>
    </>}
  </section>;
}
