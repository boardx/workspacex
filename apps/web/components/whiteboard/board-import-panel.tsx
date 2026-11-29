'use client';
import { useI18n } from "@/lib/i18n/provider";
import { WHITEBOARD_IMPORT_LIMITS } from '@repo/contracts/whiteboard-import';
import { useId,useLayoutEffect,useRef,useState } from 'react';
import { Button } from '@/components/ui/button';
import { exportPortableBoard,importPortableBoard,executeWhiteboardImport,preflightWhiteboardImport,uploadWhiteboardImport,type WhiteboardImportReport } from '@/lib/live-whiteboard-import';

const uuid=()=>crypto.randomUUID();
const hex=(bytes:ArrayBuffer)=>[...new Uint8Array(bytes)].map(value=>value.toString(16).padStart(2,'0')).join('');
const base64=(value:ArrayBuffer)=>{const bytes=new Uint8Array(value);let body='';for(let index=0;index<bytes.length;index+=8192)body+=String.fromCharCode(...bytes.subarray(index,index+8192));return btoa(body);};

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
  const [report,setReport]=useState<WhiteboardImportReport|null>(null);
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
      let decoded: string;
      try {
        decoded = atob(result.contentBase64);
      } catch {
        decoded = '';
      }
      if (!decoded || decoded.length !== result.sizeBytes) {
        setError({ exportIntegrity: true });
        setStatus(() => ({ t }: ImportI18n) => t('englishCleanup.boardMenuExportFailed'));
        return;
      }
      const buffer = new ArrayBuffer(decoded.length);
      const bytes = new Uint8Array(buffer);
      for (let index = 0; index < decoded.length; index++) bytes[index] = decoded.charCodeAt(index);
      if (hex(await crypto.subtle.digest('SHA-256', buffer)) !== result.sha256) {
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
    setStatus('正在上传并校验文件…');const bytes=await file.arrayBuffer(),sha256=hex(await crypto.subtle.digest('SHA-256',bytes));
    if(source==='workspacex'){const result=await importPortableBoard(boardId,{requestId:ids.execute,expectedEpoch:ids.epoch,file:{sha256,sizeBytes:bytes.byteLength,contentBase64:base64(bytes)}});setReport(null);setStatus(`导入完成 · ${result.objectCount} 个对象 · ${result.assetCount} 张图片`);return;}
    const mime=file.name.toLowerCase().endsWith('.zip')?'application/zip':file.name.toLowerCase().endsWith('.csv')?'text/csv':'application/json';
    const uploaded=await uploadWhiteboardImport(boardId,{requestId:ids.upload,source,fileName:file.name,mimeType:mime,sizeBytes:bytes.byteLength,sha256,contentBase64:base64(bytes)});
    setStatus('正在预检对象与附件…');const checked=await preflightWhiteboardImport(boardId,uploaded.importId,ids.preflight);setReport(checked);
    if(!checked.executable){setStatus('预检完成，当前文件无法导入，请查看报告');return;}
    setStatus('正在写入白板…');const completed=await executeWhiteboardImport(boardId,uploaded.importId,ids.execute,ids.epoch);setReport(completed.report);setStatus(`导入完成 · ${completed.report.counts.accepted} 个对象`);
  }catch(cause){if(cause&&typeof cause==='object'&&'reasonCode' in cause&&['STALE_HEAD','STALE_EPOCH'].includes(String(cause.reasonCode)))attempt.current=null;restoreRetryFocus.current=submitHadFocus;setError(cause instanceof Error?cause.message:'导入失败');setStatus('导入失败');}finally{setBusy(false);}}
  return <aside data-testid="board-import-panel" className="absolute right-4 top-4 z-50 max-h-[calc(100dvh-2rem)] w-[min(28rem,calc(100%-2rem))] overflow-y-auto space-y-3 rounded-container border border-border bg-card p-4 shadow-lg">
    <div className="flex items-center justify-between"><h2 className="text-16 font-semibold">导入 / 导出白板</h2><Button variant="ghost" onClick={onClose}>关闭</Button></div>
    <label className="block text-12">来源<select data-testid="board-import-source" className="ml-2 rounded-control border p-2" disabled={busy} value={source} onChange={event=>{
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
    }}><option value="miro">Miro</option><option value="mural">Mural</option><option value="workspacex">WorkSpaceX 可移植包 / JSON</option></select></label>
    <Button data-testid="board-portable-export" disabled={busy} variant="outline" onClick={() => void downloadPortableBoard()}>导出含图片的可移植包</Button>
    <p id={fileGuideId} className="text-12 text-muted-foreground">{i18n.t(importGuide[source], { limit: WHITEBOARD_IMPORT_LIMITS.objects })}</p>
    <input ref={pickerRef} data-testid="board-import-file" aria-label="选择导出文件" aria-describedby={fileGuideId} type="file" disabled={busy} accept={extensions[source].join(',')} onChange={event=>{
      setFile(event.target.files?.[0]??null);
      resetFeedback();
    }}/>
    <Button ref={submitButton} data-testid="board-import-submit" disabled={busy||!file||Boolean(unsupported)} onClick={()=>void run()}>{busy?'处理中…':'预检并导入'}</Button>
    <p role="status" data-testid="board-import-progress" className="text-12 text-muted-foreground">{(typeof status === 'function' ? status(i18n) : status) || (file ? file.name : i18n.t("englishCleanup.boardMenuChooseFile"))}</p>{(unsupported||error)&&<p role="alert" className="text-12 text-destructive">{unsupported || (typeof error === "string" ? error : i18n.t("exportIntegrity" in error ? "englishCleanup.boardMenuExportIntegrity" : "englishCleanup.boardMenuExportFailed"))}</p>}
    {report&&<div data-testid="board-import-report" className="space-y-2 border-t pt-3 text-12"><div className="flex items-center justify-between"><strong>导入报告</strong><Button data-testid="board-import-report-download" size="sm" variant="outline" onClick={()=>{const url=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:'application/json'})),anchor=document.createElement('a');anchor.href=url;anchor.download=`whiteboard-import-${report.importId}.json`;anchor.click();URL.revokeObjectURL(url);}}>导出报告</Button></div><p>成功 {report.items.filter(item=>item.outcome==='success').length} · 降级 {report.items.filter(item=>item.outcome==='downgraded').length} · 跳过 {report.items.filter(item=>item.outcome==='skipped').length} · 失败 {report.items.filter(item=>item.outcome==='failed').length}</p>{report.issues.length > 0 && <ul data-testid="board-import-report-issues" aria-label={i18n.t("englishCleanup.boardImportIssues")} className="max-h-36 space-y-1 overflow-auto break-words">
      {report.issues.map((issue, index) => <li key={`${issue.code}-${index}`}>{issue.detail}</li>)}
    </ul>}<ul className="max-h-40 overflow-auto">{report.items.map((item,index)=><li key={`${item.sourceId}-${index}`}>{item.sourceId} · {item.outcome}{item.reasonCode?` · ${item.reasonCode}`:''}{item.detail?` · ${item.detail}`:''}</li>)}</ul></div>}
  </aside>;
}
