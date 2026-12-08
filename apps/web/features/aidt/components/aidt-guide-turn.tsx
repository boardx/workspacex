"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { AIDT_GUIDE_MESSAGE_LIMIT, aidtGuideDisplayValue, type AidtGuideField } from "@repo/contracts/aidt-workshop/guide";

type Props = {
  composerAvailable?: boolean;
  draftKey?: string;
  field: AidtGuideField;
  proposal?: string;
  suggestedValue?: string;
  ask?: () => Promise<void>;
  disabled: boolean;
  readOnly: boolean;
  submit: (action: "propose" | "confirm", value: string) => Promise<boolean | void>;
};

export function AidtGuideTurn({ composerAvailable, draftKey, field, proposal, suggestedValue, ask, disabled, readOnly, submit }: Props) {
  const [restored] = useState(() => {
    try { return !readOnly && draftKey ? sessionStorage.getItem(draftKey) : null; } catch { return null; }
  });
  const [editing, setEditing] = useState(restored !== null);
  const [text, setText] = useState(restored ?? proposal ?? "");
  function remember(value: string | null) {
    if (!draftKey) return;
    try {
      if (value === null) sessionStorage.removeItem(draftKey);
      else sessionStorage.setItem(draftKey, value);
    } catch { /* The editor remains usable if browser storage is unavailable. */ }
  }
  function change(value: string) { setText(value); remember(value); }
  const maxLength = Math.min(field.maxLength, AIDT_GUIDE_MESSAGE_LIMIT);
  const valid = Boolean(text.trim()) && text.trim().length <= maxLength && (!field.choices || Object.hasOwn(field.choices, text));
  const coachButton = ask && <Button type="button" size="sm" variant="ghost" disabled={disabled} onClick={() => void ask()}>{proposal ? "请引导师点评" : "请引导师解释"}</Button>;
  if (!proposal && !editing && !field.choices && !suggestedValue && (composerAvailable || readOnly)) return null;
  if (!proposal && !editing && !field.choices && !readOnly) {
    return <details aria-label="本轮任务" className="text-13 text-muted-foreground">
      <summary className="cursor-pointer">{field.prompt}</summary>
      <Button size="sm" variant="outline" disabled={disabled} onClick={() => { setText(suggestedValue ?? ""); setEditing(true); }}>填写这一项</Button>
      {coachButton}
    </details>;
  }
  return <section aria-label="本轮任务" className="space-y-3 rounded-xl border border-border bg-card p-4">
    <p className="text-12 text-muted-foreground">{proposal ? "待核对" : "当前讨论"} · {field.label}</p>
    <p className="whitespace-pre-wrap break-words text-14">{proposal ? aidtGuideDisplayValue(field.id, proposal) : field.prompt}</p>
    {!readOnly && (editing ? <form className="space-y-2" onSubmit={event => {
      event.preventDefault();
      if (!disabled && valid) void submit("propose", text.trim()).then(saved => { if (saved) remember(null); });
    }}>
      <label className="block text-13">小组回答{field.choices ? <select autoFocus value={text} disabled={disabled}
        onChange={event => change(event.target.value)} className="mt-1 block w-full rounded-lg border border-border bg-background p-2">
        <option value="">请选择</option>
        {Object.entries(field.choices).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select> : <textarea autoFocus rows={3} maxLength={maxLength} disabled={disabled}
        value={text} onChange={event => change(event.target.value)} className="mt-1 block w-full rounded-lg border border-border bg-background p-2" />}</label>
      {!field.choices && <p className="text-12 text-muted-foreground">已填写 {text.length} / {maxLength} 字</p>}
      <Button variant="primary" size="sm" type="submit" disabled={disabled || !valid}>提交核对</Button>
      {coachButton}
      <Button size="sm" type="button" variant="ghost" disabled={disabled} onClick={() => { remember(null); setEditing(false); }}>取消</Button>
    </form> : <div className="flex flex-wrap gap-2">
      {proposal && <Button variant="primary" size="sm" disabled={disabled} onClick={() => void submit("confirm", proposal)}>确认这一项</Button>}
      <Button size="sm" variant="outline" disabled={disabled} onClick={() => { setText(proposal ?? suggestedValue ?? ""); setEditing(true); }}>{proposal ? "修改回答" : "填写这一项"}</Button>
      {coachButton}
    </div>)}
  </section>;
}
