"use client";

import { useEffect, useId, useState } from "react";
import { Input } from "@/components/ui/input";

const MIN_PERCENT = 10;
const MAX_PERCENT = 100;

/** The range is convenient for a preview, while the numeric field applies an exact percentage. */
export function BoardInspectorOpacity({ label, accessibleLabel, opacity, mixed = false, disabled = false, onChange }: {
  label: string;
  accessibleLabel: string;
  opacity: number;
  mixed?: boolean;
  disabled?: boolean;
  onChange: (opacity: number) => void;
}) {
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const percent = Math.round(opacity * MAX_PERCENT);
  useEffect(() => { if (disabled) setDraft(null); }, [disabled]);
  function commitDraft() {
    if (draft === null) return;
    setDraft(null);
    const next = Number(draft);
    if (disabled || !Number.isInteger(next) || next < MIN_PERCENT || next > MAX_PERCENT) return;
    if (mixed || opacity !== next / MAX_PERCENT) onChange(next / MAX_PERCENT);
  }
  return <div className="space-y-1.5">
    <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
      <label htmlFor={id} className="text-12 font-medium">{label}</label>
      {mixed && <span id={id + "-mixed"} className="text-11 text-muted-foreground">混合 · 调整后统一</span>}
    </div>
    <div className="flex min-w-0 items-center gap-2">
      <input id={id} aria-label={accessibleLabel} aria-valuetext={mixed ? "混合" : percent + "%"} aria-describedby={mixed ? id + "-mixed" : undefined}
        type="range" min={MIN_PERCENT / MAX_PERCENT} max={1} step={.01} value={opacity} disabled={disabled}
        onChange={event => { setDraft(null); onChange(Number(event.currentTarget.value)); }}
        style={{ accentColor: "hsl(var(--primary))" }} className="min-w-0 flex-1 accent-primary" />
      <div className="flex shrink-0 items-center gap-1">
        <Input aria-label={accessibleLabel + "百分比"} aria-describedby={mixed ? id + "-mixed" : undefined} type="number" min={MIN_PERCENT} max={MAX_PERCENT} step={1}
          value={draft ?? (mixed ? "" : String(percent))} placeholder={mixed ? "—" : undefined} disabled={disabled}
          onFocus={event => event.currentTarget.select()} onChange={event => setDraft(event.currentTarget.value)} onBlur={commitDraft}
          onKeyDown={event => {
            if (event.nativeEvent.isComposing || (event.key !== "Enter" && event.key !== "Escape")) return;
            if (event.key === "Escape" && draft === null) return;
            event.preventDefault();
            event.stopPropagation();
            if (event.key === "Escape") setDraft(null);
            else commitDraft();
          }}
          className="h-9 w-16 px-2 text-right text-12 tabular-nums" />
        <span aria-hidden="true" className="text-11 text-muted-foreground">%</span>
      </div>
    </div>
  </div>;
}
