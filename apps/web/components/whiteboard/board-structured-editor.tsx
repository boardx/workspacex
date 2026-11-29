"use client";
import { useState } from "react";
import { parseContentObject, type CanonicalContentObject } from "@repo/whiteboard-core";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import type { BoardStructuredKind } from "./board-content-adapter";

export type StructuredContent = Extract<CanonicalContentObject, { type: BoardStructuredKind }>;
const names = { tile: "信息卡片", "web-tile": "网页卡片", table: "表格", icon: "图标", template: "模板" };

function editableDetails(content: StructuredContent) {
  switch (content.type) {
    case "tile": return { description: content.description, fields: content.fields, tags: content.tags, status: content.status, link: content.link, actions: content.actions };
    case "web-tile": return { url: content.url, description: content.description, imageUrl: content.imageUrl, siteName: content.siteName, fetchStatus: content.fetchStatus };
    case "table": return { columns: content.columns, rows: content.rows };
    case "icon": return { set: content.set, color: content.color };
    case "template": return { parameters: content.parameters };
  }
}

// Preserve updates to untouched properties. A simultaneous edit to the same
// property (including rows/columns) must be resolved instead of overwriting it.
export function mergeStructuredEdits(original: StructuredContent, updated: StructuredContent, latest: CanonicalContentObject | null) {
  if (!latest || latest.type !== original.type || updated.type !== original.type) return null;
  const next = { ...latest } as Record<string, unknown>;
  for (const [key, value] of Object.entries(updated)) {
    const previous = Reflect.get(original, key);
    if (JSON.stringify(previous) === JSON.stringify(value)) continue;
    const current = next[key];
    if (JSON.stringify(current) !== JSON.stringify(previous) && JSON.stringify(current) !== JSON.stringify(value)) return null;
    next[key] = value;
  }
  return parseContentObject(next);
}

function TextField({ label, value, onChange, testId }: { label: string; value: string; onChange: (value: string) => void; testId?: string }) {
  return <label className="grid gap-1 text-13 font-medium">{label}
    <Input data-testid={testId} value={value} onChange={event => onChange(event.target.value)}/>
  </label>;
}

export function BoardStructuredEditor({ initial, onClose, onSave, disabled }: {
  initial: StructuredContent;
  onClose: () => void;
  onSave: (value: StructuredContent) => string | null;
  disabled: boolean;
}) {
  const [draft, setDraft] = useState(initial);
  const [raw, setRaw] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [rowId, setRowId] = useState("");
  const row = draft.type === "table" ? draft.rows.find(item => item.id === rowId) ?? draft.rows[0] : undefined;
  const advanced = raw !== null;

  function readDraft(): StructuredContent {
    let patch: Record<string, unknown> = {};
    if (raw !== null) {
      const value: unknown = JSON.parse(raw);
      if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error();
      const allowed = editableDetails(draft);
      if (Object.keys(value).some(key => !Object.hasOwn(allowed, key))) throw new Error();
      patch = value as Record<string, unknown>;
    }
    return parseContentObject({ ...draft, ...patch }) as StructuredContent;
  }
  function save() {
    try {
      const failure = onSave(readDraft());
      if (failure) setError(failure);
      else onClose();
    } catch {
      setError(advanced ? "请检查 JSON 格式和字段值，再保存。" : "字段值无效。请检查网址、颜色或文字长度后重试。");
    }
  }
  function toggleAdvanced() {
    setError("");
    if (!advanced) { setRaw(JSON.stringify(editableDetails(draft), null, 2)); return; }
    try {
      setDraft(readDraft());
      setRaw(null);
    } catch { setError("请先修正 JSON 格式和字段值，再返回常用字段。"); }
  }

  return <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
    <DialogContent closeTestId="board-structured-close">
      <DialogTitle>编辑{names[draft.type]}</DialogTitle>
      <DialogDescription className="sr-only">编辑对象属性，保存后更新白板。</DialogDescription>
      <div className="grid min-h-0 gap-3 overflow-y-auto p-1">
        <TextField testId="board-structured-title" label={draft.type === "icon" || draft.type === "template" ? "名称" : "标题"}
          value={draft.type === "icon" || draft.type === "template" ? draft.name : draft.title ?? ""}
          onChange={value => setDraft(draft.type === "icon" || draft.type === "template" ? { ...draft, name: value } : { ...draft, title: value })}/>
        {!advanced && <>
          {(draft.type === "tile" || draft.type === "web-tile") && <label className="grid gap-1 text-13 font-medium">说明
            <Textarea aria-label="说明" value={draft.description} onChange={event => setDraft({ ...draft, description: event.target.value })}/>
          </label>}
          {draft.type === "tile" && <>
            <TextField label="状态" value={draft.status ?? ""} onChange={value => setDraft({ ...draft, status: value || null })}/>
            <TextField label="链接" value={draft.link ?? ""} onChange={value => setDraft({ ...draft, link: value || null })}/>
            {draft.fields.map((field, index) => <TextField key={field.key} label={field.label || field.key} value={field.value}
              onChange={value => setDraft({ ...draft, fields: draft.fields.map((item, i) => i === index ? { ...item, value } : item) })}/>)}
          </>}
          {draft.type === "web-tile" && <>
            <TextField label="网址" value={draft.url} onChange={url => setDraft({ ...draft, url })}/>
            <TextField label="网站名称" value={draft.siteName ?? ""} onChange={siteName => setDraft({ ...draft, siteName: siteName || null })}/>
          </>}
          {draft.type === "icon" && <>
            <TextField label="图标集" value={draft.set} onChange={set => setDraft({ ...draft, set })}/>
            <label className="grid gap-1 text-13 font-medium">图标颜色
              <Input type="color" value={draft.color.slice(0, 7)} onChange={event => setDraft({ ...draft, color: event.target.value + draft.color.slice(7) })}/>
            </label>
          </>}
          {draft.type === "table" && <>
            {draft.rows.length > 1 && <label className="grid gap-1 text-13 font-medium">编辑行
              <select value={row?.id} onChange={event => setRowId(event.target.value)}>{draft.rows.map((item, i) => <option key={item.id} value={item.id}>第 {i + 1} 行</option>)}</select>
            </label>}
            {draft.columns.map((column, i) => <fieldset key={column.id} className="grid gap-2 rounded-md border p-2">
              <legend className="px-1 text-12">第 {i + 1} 列</legend>
              <TextField label={`第 ${i + 1} 列名称`} value={column.name} onChange={name => setDraft({ ...draft, columns: draft.columns.map(item => item.id === column.id ? { ...item, name } : item) })}/>
              {row && <TextField label={`${column.name || `第 ${i + 1} 列`}的值`} value={row.cells[column.id] ?? ""}
                onChange={value => setDraft({ ...draft, rows: draft.rows.map(item => item.id === row.id ? { ...item, cells: { ...item.cells, [column.id]: value } } : item) })}/>}
            </fieldset>)}
          </>}
        </>}
        <Button variant="ghost" className="justify-self-start" aria-expanded={advanced} onClick={toggleAdvanced}>{advanced ? "返回常用字段" : "高级 JSON 字段"}</Button>
        <label hidden={!advanced} className="text-13">结构字段 JSON
          <Textarea data-testid="board-structured-details" aria-label="结构字段 JSON" rows={8} value={raw ?? ""}
            onChange={event => { setError(""); setRaw(event.target.value); }}/>
        </label>
        {error && <p role="alert" className="text-13 text-destructive">{error}</p>}
      </div>
      <div className="flex justify-end gap-2"><Button onClick={onClose}>取消</Button><Button variant="primary" disabled={disabled} data-testid="board-structured-save" onClick={save}>保存字段</Button></div>
    </DialogContent>
  </Dialog>;
}
