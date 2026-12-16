'use client';
import { useI18n } from "@/lib/i18n/provider";
import { WHITEBOARD_IMPORT_LIMITS } from '@repo/contracts/whiteboard-import';
import { useId,useLayoutEffect,useRef,useState } from 'react';
import { Button } from '@/components/ui/button';
import { encodeBoardBytes, decodeBoardBytes } from './board-portable-bytes';
import { BoardImportReport, type ImportReportSnapshot } from './board-import-report';
import { exportPortableBoard,importPortableBoard,executeWhiteboardImport,preflightWhiteboardImport,uploadWhiteboardImport } from '@/lib/live-whiteboard-import';

const uuid=()=>crypto.randomUUID();
const hex=(bytes:ArrayBuffer)=>[...new Uint8Array(bytes)].map(value=>value.toString(16).padStart(2,'0')).join('');

const extensions = { miro: ['.json', '.csv', '.zip'], mural: ['.json', '.csv', '.zip'], workspacex: ['.json'] };
type ImportSource = keyof typeof extensions;
const importGuide = {
  miro: 'englishCleanup.boardMenuImportMiroGuide',
  mural: 'englishCleanup.boardMenuImportMuralGuide',
  workspacex: 'englishCleanup.boardMenuImportPortableGuide',
} as const satisfies Record<ImportSource, string>;

type ImportI18n = ReturnType<typeof useI18n>;
type ImportStatus = string | ((i18n: ImportI18n) => string);

function unsupportedFile(source: ImportSource, file: File, { t, locale }: ImportI18n) {
  if (extensions[source].some(extension => file.name.toLowerCase().endsWith(extension))) return '';
  if (/\.rtb$/i.test(file.name) && source !== 'workspacex') return t("englishCleanup.boardMenuUnsupportedRtb");
  return t("englishCleanup.boardMenuImportFileTypes", { extensions: extensions[source].join(locale === 'en' ? ', ' : '、') });
}

export function BoardImportPanel({boardId,expectedEpoch,onClose}:{boardId:string;expectedEpoch:number;onClose:()=>void}){
  const i18n = useI18n();
  const attempt=useRef<{file:File;source:string;epoch:number;upload:string;preflight:string;execute:string}|null>(null);
  const [source,setSource]=useState<ImportSource>('miro');
  const pickerRef = useRef<HTMLInputElement>(null);
  const fileGuideId = useId();
  const submitButton = useRef<HTMLButtonElement>(null);
  const restoreRetryFocus = useRef(false);
  const [file,setFile]=useState<File|null>(null);
  const [busy,setBusy]=useState(false),[error,setError]=useState<string | { exportFailed: true } | { exportIntegrity: true }>('');
  const [report,setReport]=useState<ImportReportSnapshot|null>(null);
  const [status,setStatus]=useState<ImportStatus>('');
  const unsupported = file ? unsupportedFile(source, file, i18n) : '';
  useLayoutEffect(() => {
    if (busy || !restoreRetryFocus.current) return;
    restoreRetryFocus.current = false;
    if (document.activeElement === document.body) submitButton.current?.focus({ preventScroll: true });
  }, [busy]);
  function resetFeedback() {
    setReport(null);
    setError('');
    setStatus('');
  }
  async function downloadPortableBoard() {
    if (busy) return;
    setBusy(true);
    setError('');
    setStatus(() => ({ t }: ImportI18n) => t('englishCleanup.boardMenuExportBusy'));
    try {
      const result = await exportPortableBoard(boardId);
      let bytes: Awaited<ReturnType<typeof decodeBoardBytes>>;
      try {
        bytes = await decodeBoardBytes(result.contentBase64);
      } catch {
        setError({ exportIntegrity: true });
        setStatus(() => ({ t }: ImportI18n) => t('englishCleanup.boardMenuExportFailed'));
        return;
      }
      if (!bytes.length || bytes.byteLength !== result.sizeBytes || hex(await crypto.subtle.digest('SHA-256', bytes)) !== result.sha256) {
        setError({ exportIntegrity: true });
        setStatus(() => ({ t }: ImportI18n) => t('englishCleanup.boardMenuExportFailed'));
        return;
      }
      const url = URL.createObjectURL(new Blob([bytes], { type: result.mime }));
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = result.fileName;
      anchor.click();
      URL.revokeObjectURL(url);
      setStatus(() => ({ t }: ImportI18n) => t('englishCleanup.boardMenuExported', { name: result.fileName }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : { exportFailed: true });
      setStatus(() => ({ t }: ImportI18n) => t('englishCleanup.boardMenuExportFailed'));
    } finally {
      setBusy(false);
    }
  }
  async function run(){if(!file||unsupported||busy)return;if(!attempt.current||attempt.current.file!==file||attempt.current.source!==source)attempt.current={file,source,epoch:expectedEpoch,upload:uuid(),preflight:uuid(),execute:uuid()};const ids=attempt.current;const submitHadFocus=document.activeElement===submitButton.current;setBusy(true);setError('');try{
    setStatus(() => ({ t }: ImportI18n) => t('wb.import.uploading'));const bytes=await file.arrayBuffer();
    const [digest, contentBase64] = await Promise.all([crypto.subtle.digest('SHA-256', bytes), encodeBoardBytes(bytes)]);
    const sha256 = hex(digest);
    if(source==='workspacex'){const result=await importPortableBoard(boardId,{requestId:ids.execute,expectedEpoch:ids.epoch,file:{sha256,sizeBytes:bytes.byteLength,contentBase64}});setReport(null);setStatus(() => ({ t }: ImportI18n) => t('wb.import.donePortable', { objects: result.objectCount, assets: result.assetCount }));return;}
    const mime=file.name.toLowerCase().endsWith('.zip')?'application/zip':file.name.toLowerCase().endsWith('.csv')?'text/csv':'application/json';
    const uploaded=await uploadWhiteboardImport(boardId,{requestId:ids.upload,source,fileName:file.name,mimeType:mime,sizeBytes:bytes.byteLength,sha256,contentBase64});
    setStatus(() => ({ t }: ImportI18n) => t('wb.import.preflighting'));const checked=await preflightWhiteboardImport(boardId,uploaded.importId,ids.preflight);setReport({ phase: 'preflight', data: checked });
    if(!checked.executable){setStatus(() => ({ t }: ImportI18n) => t('wb.import.preflightBlocked'));return;}
    setStatus(() => ({ t }: ImportI18n) => t('wb.import.writing'));const completed=await executeWhiteboardImport(boardId,uploaded.importId,ids.execute,ids.epoch);setReport({ phase: 'result', data: completed.report, preflight: checked });setStatus(() => ({ t }: ImportI18n) => t('wb.import.doneObjects', { count: completed.report.counts.accepted }));
  }catch(cause){if(cause&&typeof cause==='object'&&'reasonCode' in cause&&['STALE_HEAD','STALE_EPOCH'].includes(String(cause.reasonCode)))attempt.current=null;restoreRetryFocus.current=submitHadFocus;setError(cause instanceof Error?cause.message:i18n.t('wb.import.failed'));setStatus(() => ({ t }: ImportI18n) => t('wb.import.failed'));}finally{setBusy(false);}}
  return <aside data-testid="board-import-panel" className="absolute right-4 top-4 z-50 max-h-[calc(100dvh-2rem)] w-[min(28rem,calc(100%-2rem))] overflow-y-auto space-y-3 rounded-container border border-border bg-card p-4 shadow-lg">
    <div className="flex items-center justify-between"><h2 className="text-16 font-semibold">{i18n.t("wb.import.title")}</h2><Button variant="ghost" onClick={onClose}>{i18n.t("wb.import.close")}</Button></div>
    <label className="block text-12">{i18n.t("wb.import.source")}<select data-testid="board-import-source" className="ml-2 rounded-control border p-2" disabled={busy} value={source} onChange={event=>{
      const next = event.target.value as ImportSource;
      setSource(next);
      resetFeedback();
      if (!file) return;
      const reason = unsupportedFile(next, file, i18n);
      if (reason) {
        setFile(null);
        if (pickerRef.current) pickerRef.current.value = '';
        setStatus(() => (language: ImportI18n) => language.t("englishCleanup.boardMenuClearedFile", { name: file.name, reason: unsupportedFile(next, file, language) }));
      }
    }}><option value="miro">Miro</option><option value="mural">Mural</option><option value="workspacex">{i18n.t("wb.import.portableOption")}</option></select></label>
    <Button data-testid="board-portable-export" disabled={busy} variant="outline" onClick={() => void downloadPortableBoard()}>{i18n.t("wb.import.exportPortable")}</Button>
    <p id={fileGuideId} className="text-12 text-muted-foreground">{i18n.t(importGuide[source], { limit: WHITEBOARD_IMPORT_LIMITS.objects })}</p>
    <input ref={pickerRef} data-testid="board-import-file" aria-label={i18n.t("wb.import.chooseFileAria")} aria-describedby={fileGuideId} type="file" disabled={busy} accept={extensions[source].join(',')} onChange={event=>{
      setFile(event.target.files?.[0]??null);
      resetFeedback();
    }}/>
    <Button ref={submitButton} data-testid="board-import-submit" disabled={busy||!file||Boolean(unsupported)} onClick={()=>void run()}>{busy?i18n.t("wb.organize.busy"):i18n.t("wb.import.submit")}</Button>
    <p role="status" data-testid="board-import-progress" className="text-12 text-muted-foreground">{(typeof status === 'function' ? status(i18n) : status) || (file ? file.name : i18n.t("englishCleanup.boardMenuChooseFile"))}</p>{(unsupported||error)&&<p role="alert" className="text-12 text-destructive">{unsupported || (typeof error === "string" ? error : i18n.t("exportIntegrity" in error ? "englishCleanup.boardMenuExportIntegrity" : "englishCleanup.boardMenuExportFailed"))}</p>}
    {report && <BoardImportReport key={report.data.importId} snapshot={report} />}
  </aside>;
}
