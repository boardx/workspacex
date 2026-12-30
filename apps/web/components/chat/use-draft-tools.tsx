"use client";
import * as React from "react";
import { Eye, Keyboard, RefreshCw, Trash2 } from "lucide-react";
import { useI18n } from "@/lib/i18n/provider";
import { localizedTaskTemplates } from "@/lib/i18n/chat-task-copy";
import { ComposerIconButton } from "./chat-composer-icon-button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";

const shortcutKey = "wsx:chat:modifier-to-send";
type Props = {
  value: string;
  editor: React.RefObject<HTMLTextAreaElement | null>;
  set: (text: string) => void;
  disabled: boolean;
};

export function useDraftTools({ value, set, editor, disabled }: Props) {
  const { locale, t } = useI18n();
  const templates = localizedTaskTemplates(locale);
  const [modifier, setModifier] = React.useState(false);
  const [dialog, show] = React.useState<"preview" | "example" | null>(null);
  const [removed, save] = React.useState("");
  const [restored, announce] = React.useState(Boolean(value));
  const [focused, focus] = React.useState(false);
  const [area, region] = React.useState("");
  const [range, period] = React.useState("");
  const [example, choose] = React.useState(0);
  const [selected, select] = React.useState(false);
  const research = templates[0]!.goal;
  const hint = t(modifier ? "chatEntry.modifier" : "chatComposer.shortcuts");
  React.useEffect(() => {
    try { setModifier(localStorage.getItem(shortcutKey) === "yes"); } catch { /* keep default */ }
  }, []);
  React.useEffect(() => {
    if (!restored) return;
    const timer = window.setTimeout(() => announce(false), 3000);
    return () => window.clearTimeout(timer);
  }, [restored]);
  React.useEffect(() => {
    if (!removed) return;
    if (value) { save(""); return; }
    const timer = window.setTimeout(() => save(""), 6000);
    return () => window.clearTimeout(timer);
  }, [removed, value]);
  React.useEffect(() => {
    if (value !== research) { select(false); return; }
    if (selected || restored || !editor.current) return;
    const target = locale === "zh-CN" ? "当前" : "current";
    const pos = research.indexOf(target);
    if (pos < 0) return;
    const frame = requestAnimationFrame(() => {
      if (editor.current?.value !== research) return;
      editor.current.setSelectionRange(pos, pos + target.length);
      select(true);
    });
    return () => cancelAnimationFrame(frame);
  }, [editor, locale, restored, research, selected, value]);

  function applyTemplate() {
    const extras = [area.trim(), range.trim()].filter(Boolean).join(" · ");
    const goal = [templates[example]!.goal, extras].filter(Boolean).join("\n");
    const edited = value.trim() && !templates.some(item => item.goal === value);
    set(edited ? value + "\n" + goal : goal);
    show(null);
    region(""); period("");
    requestAnimationFrame(() => editor.current?.focus());
  }
  const menu = <>
    <ComposerIconButton menuItem label={t("chatEntry.examples")} disabled={disabled} data-testid="draft-example" onClick={() => show("example")}><RefreshCw className="h-4 w-4" /></ComposerIconButton>
    <ComposerIconButton menuItem label={hint} data-testid="draft-keys" pressed={modifier} onClick={() => {
      setModifier(!modifier);
      try { localStorage.setItem(shortcutKey, modifier ? "no" : "yes"); } catch { /* active in this panel */ }
      editor.current?.focus();
    }}><Keyboard className="h-4 w-4" /></ComposerIconButton>
    {value.includes("\n") && <ComposerIconButton menuItem label={t("chatEntry.previewDraft")} data-testid="draft-preview" onClick={() => show("preview")}><Eye className="h-4 w-4" /></ComposerIconButton>}
    {value && <ComposerIconButton menuItem disabled={disabled} label={t("chatEntry.clearDraft")} data-testid="draft-clear" onClick={() => {
      save(value); set(""); editor.current?.focus();
    }}><Trash2 className="h-4 w-4" /></ComposerIconButton>}
  </>;
  const field = "w-full rounded-lg border border-border bg-card p-2 text-14";
  const detail = <>
    <Dialog open={dialog !== null} onOpenChange={(open) => { if (!open) show(null); }}>
      <DialogContent className="max-h-[80dvh] overflow-y-auto" onCloseAutoFocus={(event) => { event.preventDefault(); editor.current?.focus(); }}>
        <DialogTitle>{t(dialog === "preview" ? "chatEntry.previewDraft" : "chatEntry.examples")}</DialogTitle>
        {dialog === "preview" ? <pre data-testid="draft-text" className="whitespace-pre-wrap break-words text-14">{value}</pre> :
          <>
            <select className={field} aria-label={t("chatEntry.examples")} value={example} onChange={e => choose(Number(e.target.value))}>
              {templates.map((item, i) => <option key={item.id} value={i}>{item.label}</option>)}
            </select>
            <p className="text-14">{templates[example]!.goal}</p>
            <label>{t("chatEntry.area")}<input className={field} data-testid="draft-area" value={area} onChange={e => region(e.target.value)} /></label>
            <label>{t("chatEntry.range")}<input className={field} data-testid="draft-range" value={range} onChange={e => period(e.target.value)} /></label>
            <button className="rounded-lg bg-primary p-2 text-primary-foreground" type="button" disabled={disabled} data-testid="draft-apply" onClick={applyTemplate}>
              {t(value.trim() && !templates.some(item => item.goal === value) ? "chatEntry.appendSample" : "chatEntry.useSample")}
            </button>
          </>}
      </DialogContent>
    </Dialog>
    <div role="status" className="px-5 pb-2 text-12 text-muted-foreground empty:hidden">
      {removed && !value ? <button type="button" data-testid="draft-undo" className="underline" onClick={() => { set(removed); save(""); editor.current?.focus(); }}>{t("chatEntry.undoClear")}</button>
        : restored && value ? t("chatEntry.restored") : focused && !value ? <span className="hidden sm:inline">{hint}</span> : null}
    </div>
  </>;
  return { modifier, hint, focus, menu, detail };
}
