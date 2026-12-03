"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { aidtGuideDisplayValue } from "@repo/contracts/aidt-workshop/guide";

type Props = {
  field: { id: string; label: string; prompt: string; maxLength: number };
  proposal?: string;
  suggestedValue?: string;
  ask?: () => Promise<void>;
  disabled: boolean;
  readOnly: boolean;
  submit: (action: "propose" | "confirm", value: string) => Promise<void>;
};

export function AidtGuideTurn({ field, proposal, suggestedValue, ask, disabled, readOnly, submit }: Props) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(proposal ?? "");
  return <section aria-label="本轮任务" className="space-y-3 rounded-xl border border-border bg-card p-4">
    <p className="text-12 text-muted-foreground">{proposal ? "待核对" : "当前讨论"} · {field.label}</p>
    <p className="whitespace-pre-wrap break-words text-14">{proposal ? aidtGuideDisplayValue(field.id, proposal) : field.prompt}</p>
    {!readOnly && (editing ? <form className="space-y-2" onSubmit={event => {
      event.preventDefault();
      if (!disabled && text.trim()) void submit("propose", text.trim());
    }}>
      <label className="block text-13">小组回答<textarea autoFocus rows={3} maxLength={field.maxLength} disabled={disabled}
        value={text} onChange={event => setText(event.target.value)} className="mt-1 block w-full rounded-lg border border-border bg-background p-2" /></label>
      <Button size="sm" type="submit" disabled={disabled || !text.trim()}>提交核对</Button>
      <Button size="sm" type="button" variant="ghost" disabled={disabled} onClick={() => setEditing(false)}>取消</Button>
    </form> : <div className="flex flex-wrap gap-2">
      {proposal && <Button size="sm" disabled={disabled} onClick={() => void submit("confirm", proposal)}>确认这一项</Button>}
      <Button size="sm" variant="outline" disabled={disabled} onClick={() => { setText(proposal ?? suggestedValue ?? ""); setEditing(true); }}>{proposal ? "修改回答" : "填写这一项"}</Button>
      {ask && <Button size="sm" variant="ghost" disabled={disabled} onClick={() => void ask()}>{proposal ? "请引导师点评" : "请引导师解释"}</Button>}
    </div>)}
  </section>;
}
