"use client";

import { InterviewOutputContext } from "../lib/aidt-interview-output-command";
import * as React from "react";
import { Maximize2, Pencil, Printer } from "lucide-react";
import { AIDT_SHEET_SUBTITLES, type AidtSheetCode, type AidtSheetTemplate } from "@repo/contracts/aidt-sheet-templates";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { ApiError } from "@/lib/api-client";
import { researchPrintBodyWidth } from "@/lib/research-print-preview";
import { readAidtOutputEdits, saveAidtOutputEdits, type AidtOutputEditTarget } from "../lib/aidt-output-edits";
import type { AidtOutputDocument } from "../lib/aidt-output-documents";
import { useAidtSheetTemplate } from "../lib/aidt-sheet-template";
import { previewAidtPdf } from "../lib/aidt-print-preview";
import { snapshotAidtSheetForPrint } from "../lib/aidt-sheet-print-snapshot";
import { AidtOutputSheet } from "./aidt-output-sheet";

type Props = {
  document: AidtOutputDocument;
  target: AidtOutputEditTarget;
  token: string;
  canEdit: boolean;
};
type Edits = Awaited<ReturnType<typeof readAidtOutputEdits>>;
const printLabel = "导出 PDF / 打印";

function TemplateOutput({ code, ...props }: Props & { code: AidtSheetCode }) {
  const result = useAidtSheetTemplate(code);
  if (result.status === "loading") return <p role="status">正在读取已发布的画布模板…</p>;
  const error = result.status === "error" && <div role="alert">未能读取已发布的画布模板。 <Button size="xs" variant="outline" onClick={result.retry}>重试</Button></div>;
  if (!result.template) return error;
  return <>{error}<OutputWithActions {...props} template={result.template} subtitle={AIDT_SHEET_SUBTITLES[code]}
    templateReady={result.status === "ready" && !result.refreshing} retryTemplate={result.status === "error" ? result.retry : undefined} /></>;
}

export function AidtOutputActions(props: Props) {
  if (Object.hasOwn(AIDT_SHEET_SUBTITLES, props.document.code)) {
    return <TemplateOutput {...props} code={props.document.code as AidtSheetCode} />;
  }
  return <OutputWithActions {...props} />;
}

function OutputWithActions({ document: doc, target, token, canEdit, template, subtitle, templateReady = true, retryTemplate }: Props & {
  template?: AidtSheetTemplate; subtitle?: string; templateReady?: boolean; retryTemplate?: () => void;
}) {
  const [saved, setSaved] = React.useState<Edits>();
  const [changes, setChanges] = React.useState<Record<string, string>>({});
  const [mode, setMode] = React.useState<"edit" | "view" | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [message, setMessage] = React.useState("");
  const [conflicts, setConflicts] = React.useState<string[]>([]);
  const [attempt, retry] = React.useReducer(n => n + 1, 0);
  const [zoom, setZoom] = React.useState(100);
  const sheet = React.useRef<HTMLElement>(null);
  const life = React.useRef<AbortController | null>(null);
  const scope = JSON.stringify([target, token]);
  React.useEffect(() => {
    const request = new AbortController();
    life.current = request;
    setSaved(undefined); setMessage("");
    void readAidtOutputEdits(target, token, request.signal).then(value => {
      if (!request.signal.aborted) setSaved(value);
    }).catch(() => {
      if (!request.signal.aborted) setMessage("未能读取已保存的产物，请重试。");
    });
    return () => request.abort();
  }, [scope, attempt]); // target and token are represented in scope

  const values = { ...doc.values, ...saved?.fields };
  const dirty = Object.keys(changes).length > 0;
  const [printing, setPrinting] = React.useState(false);
  const printScope = JSON.stringify([scope, saved?.revision, template, templateReady, doc.values]);
  const activePrint = React.useRef(printScope);
  activePrint.current = printScope;
  async function refresh(signal: AbortSignal) {
    try {
      const latest = await readAidtOutputEdits(target, token, signal);
      if (signal.aborted) return;
      setSaved(latest);
      return latest;
    } catch {
      if (!signal.aborted) {
        setSaved(undefined); setMode(null);
        setMessage("无法读取当前产物。请核对来源和访问权限后重试。");
      }
    }
  }
  async function open(next: "edit" | "view") {
    const signal = life.current?.signal;
    if (!signal || !await refresh(signal)) return;
    setMode(next); setChanges({}); setConflicts([]); setMessage(""); setZoom(100);
  }
  function close() {
    if (busy || (dirty && !window.confirm("放弃本次尚未保存的编辑？"))) return;
    setMode(null); setChanges({}); setConflicts([]);
  }
  function edit(key: string, text: string) {
    setChanges(old => {
      const next = { ...old, [key]: text };
      if (text === (values[key] ?? "")) delete next[key];
      return next;
    });
  }
  async function save() {
    const signal = life.current?.signal;
    if (!saved || !canEdit || !templateReady || !dirty || busy || !signal || signal.aborted) return;
    setBusy(true); setMessage("");
    const fields = { ...saved.fields, ...changes };
    for (const key of Object.keys(fields)) {
      if (fields[key] === (doc.values[key] ?? "")) delete fields[key];
    }
    try {
      const result = await saveAidtOutputEdits(target, { expectedRevision: saved.revision, fields }, token, signal);
      if (!signal.aborted) {
        setSaved(result); setChanges({}); setConflicts([]); setMode(null); setMessage("已保存编辑。");
      }
    } catch {
      if (signal.aborted) return;
      try {
        const latest = await readAidtOutputEdits(target, token, signal);
        if (signal.aborted) return;
        if (latest.revision !== saved.revision) {
          setConflicts(Object.keys(changes).filter(key => latest.fields[key] !== saved.fields[key]));
          setSaved(latest); setMessage("其他成员已更新这份产物。请核对最新内容后再保存。");
        } else setMessage("保存失败，输入仍保留。请核对后重试。");
      } catch (error) {
        if (signal.aborted) return;
        if (error instanceof ApiError && [401, 403, 404, 410].includes(error.status)) {
          setSaved(undefined); setMode(null); setChanges({}); setConflicts([]);
          setMessage("当前已无法访问这份产物。请核对来源和访问权限。");
        } else setMessage("未能核对最新版本，输入仍保留。请稍后重试。");
      }
    } finally { if (!signal.aborted) setBusy(false); }
  }
  async function print() {
    const element = sheet.current, signal = life.current?.signal;
    if (!element || !saved || !templateReady || !signal || signal.aborted || printing) return;
    if (element.querySelector('[data-aidt-media-state="loading"],[data-aidt-media-state="error"]')) {
      setMessage("图片或原型尚未完整载入，请核对后再导出。"); return;
    }
    const isCurrent = () => !signal.aborted && activePrint.current === printScope && sheet.current === element;
    const checkRevision = async () => {
      const latest = await refresh(signal);
      if (!latest) return false;
      if (latest.revision === saved.revision) return isCurrent();
      setMessage("其他成员已更新这份产物。请核对最新内容后重新导出。");
      return false;
    };
    setMessage(""); setPrinting(true);
    try {
      if (!await checkRevision()) return;
      const defaultPaper = template?.size ?? "A4";
      const snapshot = snapshotAidtSheetForPrint(element, researchPrintBodyWidth(defaultPaper, Boolean(template)));
      const nativeDocuments = await doc.printNativePages?.(snapshot, signal);
      if (!isCurrent()) return;
      await previewAidtPdf(snapshot, `${doc.title} · V${target.sourceRevision}`,
        { defaultPaper, orientation: template ? "landscape" : "portrait", nativeDocuments, isCurrent, beforePrint: checkRevision });
    } catch { if (isCurrent()) setMessage("未能打开完整打印预览，请重试。"); }
    finally { if (!signal.aborted) setPrinting(false); }
  }
  const sheetProps = { document: doc, values, template, subtitle, version: target.sourceRevision, editRevision: saved?.revision ?? 0 };
  const finding = doc.code === "2-2";
  const handlers = React.useContext(InterviewOutputContext);
  React.useLayoutEffect(() => {
    if (!handlers) return;
    handlers.set(doc.code, action => {
      if (!saved || !templateReady || printing) throw new Error("产物尚未就绪，请稍后重试。");
      if (action === "view") void open("view");
      else void print();
    });
    return () => { handlers.delete(doc.code); };
  });
  const controls = <div role="group" aria-label={doc.title + "操作"} className="flex flex-wrap justify-end gap-1">
      {canEdit && <Button type="button" size="xs" variant="outline" disabled={!saved || !templateReady} onClick={() => open("edit")}><Pencil aria-hidden className="size-3.5" />编辑</Button>}
      <Button type="button" size="xs" variant="outline" disabled={!saved} onClick={() => open("view")}><Maximize2 aria-hidden className="size-3.5" />放大</Button>
      <Button type="button" size="xs" variant="outline" disabled={!saved || !templateReady || printing} onClick={() => void print()}><Printer aria-hidden className="size-3.5" />{printLabel}</Button>
    </div>;
  return <section data-output-id={doc.id} data-testid={finding ? "aidt-interview-finding" : doc.code === "2-1" ? "aidt-interview-question-list" : undefined} className="min-w-0 space-y-2">
    {doc.code === "2-1" ? <header className="flex flex-wrap items-center justify-between gap-3 py-3">
      <h3 className="font-semibold">{doc.title}</h3>{controls}
    </header> : controls}
    {saved && <AidtOutputSheet {...sheetProps} paperRef={sheet} />}
    {saved && doc.details}
    {!mode && <>{message && <p role="status" className="text-13">{message}</p>}
      {!saved && (message ? <Button size="xs" variant="outline" onClick={retry}>重试</Button> : <p role="status" className="text-13">正在读取产物…</p>)}</>}
    <Dialog open={Boolean(mode)} onOpenChange={value => { if (!value) close(); }}>
      <DialogContent aria-describedby={undefined} className="max-h-[95dvh] max-w-6xl gap-3 p-3 sm:p-5">
        <DialogTitle className="pr-10">{doc.title}</DialogTitle>
        <div className="flex flex-wrap items-center gap-2">
          {mode === "view" && canEdit && <Button size="sm" disabled={!templateReady} variant="outline" onClick={() => open("edit")}>编辑</Button>}
          {mode === "edit" && <Button variant="primary" size="sm" disabled={busy || !dirty || !canEdit || !templateReady} onClick={() => void save()}>{busy ? "正在保存…" : "保存编辑"}</Button>}
          <label className="flex items-center gap-1 text-13">缩放 <select className="rounded-control border border-border bg-card px-2 py-1" value={zoom} onChange={e => setZoom(Number(e.currentTarget.value))}>
            {[75, 100, 125, 150, 200].map(n => <option key={n} value={n}>{n}%</option>)}
          </select></label>
        </div>
        {!templateReady && <p role="status">{retryTemplate ? <>模板暂时无法读取。 <Button size="xs" variant="outline" onClick={retryTemplate}>重试</Button></> : "正在核对已发布的画布模板…"}</p>}
        {message && <p role="status" className="text-13">{message}</p>}
        {conflicts.map(key => <p key={key} className="break-words text-13">{template?.sections.find(s => s.key === key)?.name ?? doc.labels?.[key] ?? key} · 最新内容为「{values[key] || "空白"}」</p>)}
        <div className="min-h-0 overflow-auto rounded-control bg-muted p-2 sm:p-4">
          <div style={{ width: `${zoom}%`, minWidth: mode === "view" ? 480 * zoom / 100 : undefined }}>
            <div style={{ zoom: zoom / 100 }}>
              <AidtOutputSheet {...sheetProps} values={{...values, ...changes}} onEdit={mode === "edit" && canEdit && !busy ? edit : undefined} />
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  </section>;
}
