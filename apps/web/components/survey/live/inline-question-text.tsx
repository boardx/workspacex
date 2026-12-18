"use client";

import * as React from "react";
import { useI18n } from "@/lib/i18n/provider";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

export const InlineEditContext = React.createContext<((action: "start" | "finish" | "cancel") => void) | null>(null);

/** Reading and editing share the same footprint; only the clicked field opens. */
export function InlineQuestionText({ value, label, editLabel = label, placeholder, multiline = false, disabled = false, className = "", onSelect, onChange }: {
  value: string;
  label: string;
  editLabel?: string;
  placeholder?: string;
  multiline?: boolean;
  disabled?: boolean;
  className?: string;
  onSelect?: () => void;
  onChange: (value: string) => void;
}) {
  const { t } = useI18n();
  const history = React.useContext(InlineEditContext);
  const original = React.useRef(value);
  const [editing, setEditing] = React.useState(false);
  const ref = React.useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  const readingRef = React.useRef<HTMLButtonElement>(null);
  const returnFocus = React.useRef(false);
  const composingRef = React.useRef(false);
  React.useLayoutEffect(() => {
    if (editing) {
      if (ref.current && document.activeElement !== ref.current) {
        ref.current.focus();
      }
    } else if (returnFocus.current) {
      returnFocus.current = false;
      readingRef.current?.focus();
    }
  }, [editing]);
  React.useLayoutEffect(() => {
    if (editing && multiline && ref.current) {
      ref.current.style.height = "auto";
      ref.current.style.height = `${ref.current.scrollHeight + 2}px`;
    }
  }, [editing, multiline, value]);
  React.useLayoutEffect(() => {
    if (!editing || !multiline || disabled || !ref.current || typeof ResizeObserver === "undefined") return;
    const field = ref.current;
    let width = field.getBoundingClientRect().width;
    const observer = new ResizeObserver(() => {
      const nextWidth = field.getBoundingClientRect().width;
      // Height changes also notify the observer; only width changes need resizing.
      if (nextWidth === width) return;
      width = nextWidth;
      field.style.height = "auto";
      field.style.height = `${field.scrollHeight + 2}px`;
    });
    observer.observe(field);
    return () => observer.disconnect();
  }, [editing, multiline, disabled]);
  const fieldClass = cn("min-h-9 w-full border-transparent bg-transparent px-2 py-1 shadow-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-0", className);
  if (editing) {
    const props = {
      ref, value, disabled, "aria-label": label, className: fieldClass,
      onCompositionStart: () => { composingRef.current = true; },
      onCompositionEnd: () => { composingRef.current = false; },
      onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => onChange(event.target.value),
      onBlur: () => {
        if (composingRef.current) return;
        history?.("finish");
        setEditing(false);
      },
      onKeyDown: (event: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
        if (composingRef.current || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
        if (event.key === "Escape" || (event.key === "Enter" && (!multiline || !event.shiftKey || event.ctrlKey || event.metaKey))) {
          event.preventDefault();
          if (event.key === "Escape") {
            event.stopPropagation();
            if (history) history("cancel");
            else if (value !== original.current) onChange(original.current);
          } else history?.("finish");
          returnFocus.current = true;
          setEditing(false);
        }
      },
    };
    return multiline ? <Textarea {...props} rows={1} /> : <Input {...props} />;
  }
  return <button ref={readingRef} type="button" data-survey-inline-edit disabled={disabled} aria-label={editLabel}
    className={cn("min-h-9 w-full whitespace-pre-wrap break-words rounded-control border border-transparent px-2 py-1 text-left transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", !value && "text-muted-foreground", className)}
    onClick={() => {
      onSelect?.();
      original.current = value;
      history?.("start");
      setEditing(true);
    }}>
    {value || placeholder || t("survey.design.untitledQuestion")}
  </button>;
}
