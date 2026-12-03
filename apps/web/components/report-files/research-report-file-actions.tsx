"use client";
import { useI18n } from "@/lib/i18n/provider";
import { useEffect, useState } from 'react';
import { getReportFileSource, type ReportFileSource } from '@/lib/report-files-api';
import { Button } from "@/components/ui/button";
import { ReportFileActions } from './report-file-actions';
export function ResearchReportFileActions({ sessionId, reportVersion, disabled = false }: { sessionId: string; reportVersion: number; disabled?: boolean }) {
  const { t } = useI18n();
  const [binding, setBinding] = useState<{source: ReportFileSource; existingPdfId?: string} | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState(false);
  useEffect(() => {
    setBinding(null); setError(false);
    if (disabled) return;
    const controller = new AbortController();
    void getReportFileSource({ kind: 'research', id: sessionId }, controller.signal).then(source => {
      if (!controller.signal.aborted && source.reportVersion === reportVersion) setBinding({existingPdfId: source.existingPdfId, source: { kind: source.kind, id: source.id, reportVersion: source.reportVersion, reportHash: source.reportHash } });
      else if (!controller.signal.aborted) setError(true);
    }).catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, [sessionId, reportVersion, disabled, attempt]);
  if (disabled) return null;
  if (!binding || binding.source.id !== sessionId || binding.source.reportVersion !== reportVersion) return <div><p role={error ? 'alert' : 'status'} className="text-12 text-muted-foreground">{t(error ? 'reportFiles.bindingUnavailable' : 'reportFiles.syncing')}</p>{error && <Button variant="outline" onClick={() => { setError(false); setAttempt(value => value + 1); }}>{t('reportFiles.retryBinding')}</Button>}</div>;
  return <ReportFileActions key={`${binding.source.id}:${binding.source.reportVersion}:${binding.source.reportHash}`} source={binding.source} existingPdfId={binding.existingPdfId} />;
}
