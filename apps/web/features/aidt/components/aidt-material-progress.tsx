"use client";

import { useId, useState } from "react";
import { aidtGuideDisplayValue, type AidtGuideField, type AidtGuideState } from "@repo/contracts/aidt-workshop/guide";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import styles from "./aidt-workshop.module.css";

export function AidtMaterialProgress({ state, fields, showUpcoming = false, edit, disabled }: { edit?: (field: AidtGuideField, value: string, revision: number) => Promise<void>; disabled?: boolean; showUpcoming?: boolean; state: AidtGuideState; fields: readonly AidtGuideField[] }) {
  const [opened, setOpened] = useState<string | null>(null);
  const [editor, setEditor] = useState<{field: AidtGuideField; value: string; revision: number} | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const detailId = useId();
  const current = state.currentField?.id;
  const visible = fields.filter((field, index) => (showUpcoming && index < 3) || field.id === current || state.confirmed[field.id] || state.round?.missing.includes(field.id));
  const selected = visible.find(field => field.id === opened);
  if (!visible.length) return null;
  return <section aria-label="本步材料进度">
    <ul className={styles["problem-progress"]}>
      {visible.map(field => {
        const saved = Boolean(state.confirmed[field.id]);
        return <li key={field.id} data-complete={saved} aria-current={field.id === current ? "step" : undefined}>
          <button type="button" aria-expanded={opened === field.id} aria-controls={detailId}
            disabled={field.id === current && !!edit && disabled}
            aria-haspopup={field.id === current && edit ? "dialog" : undefined}
            onClick={() => {
              if (field.id === current && edit) {
                setOpened(null);
                setError("");
                setEditor({field, value: state.proposal?.value ?? state.suggestedValue ?? "", revision: state.revision});
              } else setOpened(opened === field.id ? null : field.id);
            }}>
            {saved ? "✓" : "○"} {field.label}
          </button>
        </li>;
      })}
    </ul>
    <div id={detailId} aria-live="polite">{selected && <p className="whitespace-pre-wrap px-4 py-2">
      {state.confirmed[selected.id] ? aidtGuideDisplayValue(selected.id, state.confirmed[selected.id]!) : selected.prompt}
    </p>}</div>
    {editor && <Dialog open onOpenChange={open => { if (!open && !saving) setEditor(null); }}><DialogContent>
      <DialogTitle>编辑「{editor.field.label}」</DialogTitle>
      <DialogDescription>{editor.field.prompt}</DialogDescription>
      <form className="space-y-4" onSubmit={async event => {
        event.preventDefault();
        if (!edit || disabled || saving || !editor.value.trim()) return;
        setSaving(true);
        try {
          await edit(editor.field, editor.value.trim(), editor.revision);
          setEditor(null);
        } catch { setError("保存失败，请保留输入并核对当前任务后重试。"); }
        finally { setSaving(false); }
      }}>
        {editor.field.choices ? <select autoFocus aria-label={editor.field.label} value={editor.value}
          onChange={event => setEditor({...editor, value: event.target.value})}>
          <option value="">请选择</option>{Object.entries(editor.field.choices).map(([id,label]) => <option key={id} value={id}>{label}</option>)}
        </select> : <textarea autoFocus aria-label={editor.field.label} rows={3} maxLength={editor.field.maxLength}
          className="w-full rounded-lg border border-border bg-background p-3" value={editor.value}
          onChange={event => setEditor({...editor, value: event.target.value})}/>}
        {error && <p role="alert">{error}</p>}
        <DialogFooter><Button type="button" variant="outline" disabled={saving} onClick={() => setEditor(null)}>取消</Button>
          <Button type="submit" disabled={disabled || saving || !editor.value.trim()}>确定</Button></DialogFooter>
      </form>
    </DialogContent></Dialog>}
  </section>;
}
