"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import { type DesignProject, type PrototypePatchOp } from "@/lib/live-design-workbench";
import { parsePrototypePageImport, prototypePageImportOps, PROTOTYPE_PAGE_IMPORT_MAX_BYTES } from "@/lib/prototype-page-import";
import { useDialogFocus } from "./use-dialog-focus";

const SUMMARY = "导入原型页面";

export function PrototypePageImportDialog({ project, onClose, onApply }: {
  readonly project: DesignProject;
  readonly onClose: () => void;
  readonly onApply: (ops: readonly PrototypePatchOp[], summary: string) => Promise<boolean>;
}) {
  const panel = React.useRef<HTMLDivElement>(null);
  const selection = React.useRef(0);
  const [prepared, setPrepared] = React.useState<{ name: string; count: number; projectUpdatedAt: string; ops: readonly PrototypePatchOp[] } | null>(null);
  const [error, setError] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const close = () => { if (!busy) onClose(); };
  useDialogFocus(panel, close);

  const choose = async (file: File | undefined) => {
    const attempt = ++selection.current;
    setPrepared(null);
    setError("");
    if (!file) return;
    try {
      if (file.size > PROTOTYPE_PAGE_IMPORT_MAX_BYTES) throw new Error("请选择小于 100 KB 的页面文件。");
      const pages = parsePrototypePageImport(await file.text());
      const current = project.frames.map((_, index) => ({ root: project.prototype[index] ?? undefined }));
      const ops = prototypePageImportOps(current, pages);
      if (new TextEncoder().encode(JSON.stringify({ ops, summary: SUMMARY })).length > PROTOTYPE_PAGE_IMPORT_MAX_BYTES) {
        throw new Error("此批页面超过保存大小限制。");
      }
      if (selection.current === attempt) setPrepared({ name: file.name, count: pages.length, projectUpdatedAt: project.updatedAt, ops });
    } catch (cause) {
      if (selection.current === attempt) setError(cause instanceof SyntaxError ? "文件不是有效的 JSON。" : "无法读取这套 HTML 页面。请检查格式、跳转和文件大小。");
    }
  };

  const save = async () => {
    if (!prepared || busy) return;
    if (prepared.projectUpdatedAt !== project.updatedAt) {
      setError("原型已有更新，请重新选择文件。");
      setPrepared(null);
      return;
    }
    setBusy(true);
    if (await onApply(prepared.ops, SUMMARY)) onClose();
    else { setBusy(false); setError("保存未完成，请重试。"); }
  };

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4">
      <div ref={panel} role="dialog" aria-modal="true" aria-labelledby="prototype-page-import-title" className="w-full max-w-md space-y-4 rounded-card border border-border bg-card p-5 text-card-foreground shadow-lg">
        <h2 id="prototype-page-import-title" className="text-16 font-semibold">导入原型页面</h2>
        <p className="text-13 text-muted-foreground">选择一套 HTML 页面 JSON。保存后会更新当前原型，旧版可从历史恢复。</p>
        <input type="file" accept=".json,application/json" aria-label="原型页面 JSON" disabled={busy} onChange={(event) => void choose(event.target.files?.[0])} />
        {prepared && <p className="break-all text-13">{prepared.name} · {prepared.count} 页</p>}
        {error && <p className="text-13 text-destructive" role="alert">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button variant="outline" size="sm" disabled={busy} onClick={close}>取消</Button>
          <Button variant="primary" size="sm" disabled={prepared === null || busy} onClick={() => void save()}>{busy ? "保存中…" : "保存到当前原型"}</Button>
        </div>
      </div>
    </div>
  );
}
