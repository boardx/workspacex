"use client";

import { useRef, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Pagination, PaginationNext, PaginationPrevious, PaginationStatus } from '@/components/ui/pagination';
import { useI18n } from '@/lib/i18n/provider';
import type { WhiteboardImportReport } from '@/lib/live-whiteboard-import';

export type ImportReportSnapshot =
  | { phase: 'preflight'; data: WhiteboardImportReport }
  | { phase: 'result'; data: WhiteboardImportReport; preflight: WhiteboardImportReport };

const pageSize = 24;

function ImportReportPage<T>({ rows, label, testId, renderRow }: {
  rows: readonly T[];
  label: string;
  testId: string;
  renderRow: (row: T, index: number) => ReactNode;
}) {
  const { t } = useI18n();
  const [page, setPage] = useState(0);
  const list = useRef<HTMLUListElement>(null);
  const last = Math.max(0, Math.ceil(rows.length / pageSize) - 1);
  const current = Math.min(page, last);
  const start = current * pageSize;
  const changePage = (next: number) => {
    setPage(next);
    if (list.current) list.current.scrollTop = 0;
  };
  return <>
    <ul ref={list} data-testid={testId} aria-label={label} className="max-h-40 space-y-1 overflow-auto break-words">
      {rows.slice(start, start + pageSize).map((row, index) => renderRow(row, start + index))}
    </ul>
    {last > 0 && <Pagination aria-label={label} className="gap-1">
      <PaginationStatus role="status" className="mr-1">
        {t('englishCleanup.boardImportReportRange', { start: start + 1, end: Math.min(start + pageSize, rows.length), count: rows.length })}
      </PaginationStatus>
      <PaginationPrevious variant="ghost" disabled={current === 0} onClick={() => changePage(current - 1)}>{t('englishCleanup.boardImportReportPrevious')}</PaginationPrevious>
      <PaginationNext variant="ghost" disabled={current === last} onClick={() => changePage(current + 1)}>{t('englishCleanup.boardImportReportNext')}</PaginationNext>
      <Button type="button" size="sm" variant="ghost" disabled={current === last} data-testid={`${testId}-last`} onClick={() => changePage(last)}>{t('englishCleanup.boardImportReportLast')}</Button>
    </Pagination>}
  </>;
}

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
      <Button data-testid="board-import-report-download" size="sm" variant="outline" onClick={() => download(report, snapshot.phase)}>{t("wb.importReport.export")}</Button>
    </div>
    {snapshot.phase === 'result' && <Button data-testid="board-import-preflight-download" size="sm" variant="ghost" onClick={() => download(snapshot.preflight, 'preflight')}>
      {t('englishCleanup.boardImportDownloadPreflight')}
    </Button>}
    <p>{t("wb.importReport.summary", {
      succeeded: report.items.length - attention.length,
      downgraded: report.items.filter(item => item.outcome === 'downgraded').length,
      skipped: report.items.filter(item => item.outcome === 'skipped').length,
      failed: report.items.filter(item => item.outcome === 'failed').length,
    })}</p>
    {report.issues.length > 0 && <ImportReportPage rows={report.issues} label={t('englishCleanup.boardImportIssues')} testId="board-import-report-issues"
      renderRow={(issue, index) => <li key={`${issue.code}-${index}`}>{issue.detail}</li>} />}
    {report.items.length > 0 && <>
      <Button data-testid="board-import-report-attention" size="sm" variant={onlyIssues ? 'secondary' : 'outline'} aria-pressed={onlyIssues} onClick={() => setOnlyIssues(value => !value)}>
        {t('englishCleanup.boardImportOnlyIssues', { count: attention.length })}
      </Button>
      {onlyIssues && !rows.length && <p>{t('englishCleanup.boardImportNoItemIssues')}</p>}
      <ImportReportPage key={String(onlyIssues)} rows={rows} label={t('englishCleanup.boardImportReportItems')} testId="board-import-report-rows"
        renderRow={(item, index) => <li key={`${item.sourceId}-${index}`}>{item.sourceId} · {item.outcome}{item.reasonCode ? ` · ${item.reasonCode}` : ''}{item.detail ? ` · ${item.detail}` : ''}</li>} />
    </>}
  </section>;
}
