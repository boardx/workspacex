"use client";
import { useI18n } from "@/lib/i18n/provider";

import * as React from "react";
import { ChevronUp, ChevronDown, Plus, Trash2 } from "lucide-react";
import { research as C } from "@repo/contracts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { WorkflowActionButton } from "./research-workflow-actions";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { prepareResearchOutline, researchPlanTitle, researchQuestionsForTitle } from "@/lib/guided-research-markdown";
import type { GuidedResearchRuntime } from "@/lib/guided-research-api";

type Outline = GuidedResearchRuntime["outline"];
export function GuidedResearchPlanEditor({ value, persistedValue = value, language = "Chinese", disabled, onSave, onDirtyChange, onCancel }: {
  value: Outline; disabled: boolean; onSave: (value: Outline) => Promise<boolean>;
  persistedValue?: Outline;
  language?: "English" | "Chinese";
  onCancel?: () => void;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const { t } = useI18n();
  const [items, setItems] = React.useState(value);
  const [editing, setEditing] = React.useState<string | null>(null);
  const [removed, setRemoved] = React.useState<{ item: Outline[number]; position: number; before: Outline; after: Outline } | null>(null);
  const [questionsOpen, setQuestionsOpen] = React.useState(true);
  const [collapsed, setCollapsed] = React.useState<Set<string>>(() => new Set());
  const listId = React.useId();
  const helpId = React.useId();
  const initialTitle = React.useRef("");
  const selectNewTitle = React.useRef(false);
  const focusAfterEdit = React.useRef<string | null>(null);
  const [confirm, setConfirm] = React.useState(false);
  const saveButton = React.useRef<HTMLButtonElement>(null);
  const confirmingSave = React.useRef(false);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<boolean>(false);
  const failureMessage = React.useRef<HTMLParagraphElement>(null);
  React.useEffect(() => { if (error) failureMessage.current?.focus(); }, [error]);
  const planList = React.useRef<HTMLOListElement>(null);
  const focusSaved = React.useRef(false);
  const focusRow = React.useRef<number | null>(null);
  React.useLayoutEffect(() => {
    if (focusRow.current === null) return;
    const row = planList.current?.children.item(focusRow.current);
    row?.querySelector<HTMLElement>("button, input")?.focus();
    focusRow.current = null;
  }, [items]);
  React.useLayoutEffect(() => {
    if (saving || !focusSaved.current) return;
    focusSaved.current = false;
    if (document.activeElement === document.body) planList.current?.querySelector<HTMLElement>("button:not(:disabled), input:not(:disabled)")?.focus();
  }, [saving]);
  const incoming = React.useRef(value);
  React.useEffect(() => {
    if (JSON.stringify(incoming.current) !== JSON.stringify(value)) {
      incoming.current = value;
      // A recovered local draft is still editable, including its last deletion.
      if (JSON.stringify(value) !== JSON.stringify(items)) {
        setRemoved(null);
        setItems(value);
        setEditing(null);
      }
    }
  }, [items, value]);
  // A retained draft is not an acknowledgement from the server.
  const dirty = JSON.stringify(items) !== JSON.stringify(persistedValue);
  React.useEffect(() => { if (!dirty) setError(false); }, [dirty]);
  React.useEffect(() => { onDirtyChange?.(dirty); }, [dirty, onDirtyChange]);
  React.useEffect(() => () => onDirtyChange?.(false), [onDirtyChange]);
  const visible = items.filter((item) => item.enabled).sort((a, b) => a.order - b.order);
  const titles = visible.map(item => researchPlanTitle(item.title).normalize("NFKC").toLowerCase()).filter(Boolean);
  const duplicateRows = visible.flatMap((item, index) => {
    const key = researchPlanTitle(item.title).normalize("NFKC").toLowerCase();
    return key && titles.filter(title => title === key).length > 1 ? [index + 1] : [];
  });
  const changed = visible.flatMap((item, index) =>
    persistedValue.some(old => old.id === item.id && old.title === item.title) ? [] : [index + 1]);
  const [pasteError, setPasteError] = React.useState(false);
  React.useEffect(() => { setPasteError(false); }, [editing]);
  function finish(item: Outline[number], restore = false) {
    if (restore) {
      const title = initialTitle.current;
      setItems(current => current.map(entry => entry.id === item.id ? { ...entry, title } : entry));
    }
    focusAfterEdit.current = item.id;
    setEditing(null);
  }
  const ordered = () => [...items].sort((a, b) => a.order - b.order);
  function move(index: number, direction: -1 | 1) {
    const from = visible[index];
    const to = visible[index + direction];
    if (!from || !to) return;
    focusRow.current = index + direction;
    setEditing(null);
    setItems(ordered().map(item => {
      if (item.id === from.id) return { ...item, order: to.order };
      if (item.id === to.id) return { ...item, order: from.order };
      return item;
    }).sort((a, b) => a.order - b.order));
  }
  function undo() {
    if (!removed) return;
    const restored = ordered();
    restored.splice(removed.position, 0, removed.item);
    focusRow.current = restored.filter(item => item.enabled).indexOf(removed.item);
    setItems(items === removed.after ? removed.before : restored.map((item, order) => ({ ...item, order })));
    setEditing(null);
    setRemoved(null);
  }
  const valid = C.GuidedResearchRuntimeDraft.safeParse({ node: "outline", value: items }).success;
  const locked = disabled || saving;
  async function save() {
    confirmingSave.current = true;
    setConfirm(false); setSaving(true); setError(false);
    try {
      if (await onSave(prepareResearchOutline(items, persistedValue, language))) { focusSaved.current = true; setRemoved(null); setEditing(null); }
      else setError(true);
    } catch { setError(true); }
    finally { setSaving(false); }
  }
  return <section className="space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
      <span role="status">{t("research.plan.total", { count: visible.length })}{dirty && " · " + t("research.plan.dirty")}</span>
      {visible.some(item => item.questions.length && persistedValue.some(old => old.id === item.id && old.title === item.title)) &&
        <button type="button" className="ml-auto flex min-h-10 items-center gap-1 rounded-lg px-2 transition-colors hover:bg-card focus-visible:outline-ring"
          aria-expanded={questionsOpen} aria-controls={listId} onClick={() => { setQuestionsOpen(open => !open); setCollapsed(new Set()); }}>
          {t(questionsOpen ? "research.plan.hideQuestions" : "research.plan.showQuestions")}
          <ChevronDown aria-hidden className={"size-4 motion-safe:transition-transform" + (questionsOpen ? " rotate-180" : "")} />
        </button>}
      {removed && items.length < 30 && <Button variant="outline" size="sm" disabled={locked} onClick={undo}>{t("research.plan.undo")}</Button>}
    </div>
    <ol id={listId} ref={planList} aria-label={t("research.stage.plan")} className="list-none divide-y divide-border">
      {visible.map((item, index) => <li key={item.id} className="group/row flex items-start gap-1 py-1.5 sm:gap-2">
        <span className="mt-2 w-5 shrink-0 text-right text-sm tabular-nums text-muted-foreground">{index + 1}.</span>
        {editing === item.id ? <div className="min-w-0 flex-1 space-y-1.5"><Input className="min-w-0 text-base" autoFocus onFocus={event => { if (selectNewTitle.current) { event.currentTarget.select(); selectNewTitle.current = false; } }} aria-label={t("research.plan.number", { number: index + 1 })} value={item.title} aria-describedby={helpId} aria-invalid={!item.title.trim() || undefined} maxLength={200} disabled={locked}
          onPaste={event => {
            const { selectionStart, selectionEnd, maxLength } = event.currentTarget;
            if (item.title.length + event.clipboardData.getData("text/plain").length - ((selectionEnd ?? 0) - (selectionStart ?? 0)) > maxLength) {
              event.preventDefault(); setPasteError(true);
            }
          }}
          onChange={event => {
            const title = event.target.value;
            setPasteError(false);
            setItems(current => current.map(entry => entry.id === item.id ? { ...entry, title } : entry));
          }}
          onKeyDown={event => {
            if (event.nativeEvent.isComposing || event.keyCode === 229 || event.repeat) return;
            if (event.key === "Escape") {
              event.preventDefault(); event.stopPropagation(); finish(item, true);
            } else if (event.key === "Enter" && item.title.trim()) {
              event.preventDefault(); finish(item);
            }
          }} />
          <div id={helpId} className="flex flex-wrap justify-between gap-1 text-xs text-muted-foreground">
            {pasteError || !item.title.trim() ? <span role="alert" className="text-destructive">{t(pasteError ? "research.plan.longTitle" : "research.plan.titleRequired")}</span>
              : <span>{t("research.plan.keys")}</span>}
            <span className="tabular-nums">{item.title.length} / 200</span>
          </div>
          <div className="flex flex-wrap gap-1">
            <Button variant="outline" className="min-h-10 rounded-full" disabled={locked || !item.title.trim()} onClick={() => finish(item)}>{t("research.plan.doneTitle")}</Button>
            <Button variant="ghost" className="min-h-10 rounded-full" disabled={locked} onClick={() => finish(item, true)}>{t("research.plan.resetTitle")}</Button>
          </div>
        </div>
          : <div className="min-w-0 flex-1">
          <button data-plan-topic type="button" ref={element => {
            if (element && focusAfterEdit.current === item.id) { focusAfterEdit.current = null; element.focus(); }
          }} aria-label={t("research.plan.edit", { number: index + 1, title: researchPlanTitle(item.title) })} disabled={locked}
            onClick={() => { initialTitle.current = item.title; setEditing(item.id); }} className="min-h-11 w-full min-w-0 break-words rounded-xl px-2 py-1.5 text-left text-base font-medium leading-6 transition-colors hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
            {researchPlanTitle(item.title) || t("research.plan.titleRequired")}
          </button>
          {questionsOpen && item.questions.length > 0 && persistedValue.some(saved => saved.id === item.id && saved.title === item.title) &&
            <div className="flex items-start gap-1 px-2 pb-2 text-sm leading-5 text-muted-foreground">
              {collapsed.has(item.id) ? <span className="flex-1">{t("research.plan.showQuestions")}</span> :
                <ol className="min-w-0 flex-1 list-decimal space-y-1 break-words pl-5">
                  {item.questions.map((question, position) => <li key={position}>{question}</li>)}
                </ol>}
              <button type="button" className="shrink-0 rounded-md p-1.5 transition-colors hover:bg-card" aria-expanded={!collapsed.has(item.id)}
                aria-label={t("research.plan.toggleRow", { number: index + 1 })}
                onClick={() => setCollapsed(current => {
                  const next = new Set(current);
                  if (next.has(item.id)) next.delete(item.id);
                  else next.add(item.id);
                  return next;
                })}>
                <ChevronDown aria-hidden className={"size-4" + (collapsed.has(item.id) ? "" : " rotate-180")} />
              </button>
            </div>}
          </div>}
        <div className="research-plan-controls flex shrink-0 flex-col items-center sm:flex-row">
          <Button variant="ghost" size="icon" aria-label={t("research.plan.up", { number: index + 1 })} title={t("research.plan.up", { number: index + 1 })} disabled={locked || !index} onClick={() => move(index, -1)}><ChevronUp className="size-4" /></Button>
          <Button variant="ghost" size="icon" aria-label={t("research.plan.down", { number: index + 1 })} title={t("research.plan.down", { number: index + 1 })} disabled={locked || index === visible.length - 1} onClick={() => move(index, 1)}><ChevronDown className="size-4" /></Button>
        <Button variant="ghost" size="icon" className="transition-colors hover:text-destructive" aria-label={t("research.plan.remove", { number: index + 1 })} title={visible.length <= 1 ? t("research.plan.minimum") : t("research.plan.remove", { number: index + 1 })} disabled={locked || visible.length <= 1}
          onClick={() => {
            const after = ordered().filter(entry => entry.id !== item.id).map((entry, order) => ({ ...entry, order }));
            setRemoved({ item, position: ordered().indexOf(item), before: items, after });
            focusRow.current = Math.min(index, visible.length - 2);
            setEditing(null);
            setItems(after);
          }}><Trash2 className="size-4" /></Button>
        </div>
      </li>)}
    </ol>
    {duplicateRows.length > 0 && <p role="status" className="text-sm text-muted-foreground">{t("research.plan.same")} ({duplicateRows.join(", ")})</p>}
    {visible.length === 1 && <p className="text-sm text-muted-foreground">{t("research.plan.minimum")}</p>}
    {items.length >= 30 && <p className="text-sm text-muted-foreground">{t("research.plan.maximum")}</p>}
    {visible.some(item => item.id !== editing && !item.title.trim()) && <p role="alert" className="text-sm text-destructive">{t("research.plan.titleRequired")}</p>}
    <div className="flex flex-wrap justify-between gap-3">
      <Button variant="outline" disabled={locked || items.length >= 30} onClick={() => {
        const id = crypto.randomUUID();
        initialTitle.current = t("research.plan.newTitle");
        selectNewTitle.current = true;
        setItems((current) => [...current, { id, title: t("research.plan.newTitle"), enabled: true, order: Math.max(-1, ...current.map(entry => entry.order)) + 1, questions: researchQuestionsForTitle(t("research.plan.newTitle"), language) }]); setEditing(id);
      }}><Plus className="mr-2 size-4" />{t("research.plan.add")}</Button>
      {dirty && <div className="flex gap-2"><Button variant="outline" disabled={locked} onClick={() => { focusRow.current = 0; setItems(persistedValue); setRemoved(null); setEditing(null); setError(false); onCancel?.(); }}>{t("common.cancel")}</Button><WorkflowActionButton ref={saveButton} variant="primary" loading={saving} disabled={locked || !valid} onClick={() => { confirmingSave.current = false; setConfirm(true); }}>{t("research.plan.save")}</WorkflowActionButton></div>}
    </div>
    {error && <p ref={failureMessage} tabIndex={-1} role="alert" className="text-sm text-destructive">{t("research.plan.saveFailed")}</p>}
    <Dialog open={confirm} onOpenChange={setConfirm}><DialogContent className="overflow-y-auto p-4 sm:p-6" onCloseAutoFocus={event => {
      event.preventDefault();
      if (!confirmingSave.current) saveButton.current?.focus();
    }}><DialogTitle className="pr-8">{t("research.plan.confirm")}</DialogTitle><DialogDescription>{t("research.plan.confirmDescription")}</DialogDescription>
      {changed.length > 0 && <p className="text-sm">{t("research.plan.changedRows", { numbers: changed.join(", ") })}</p>}
      <ol tabIndex={0} className="max-h-[35dvh] list-decimal space-y-1 overflow-auto break-words pl-6 text-sm">
        {visible.map((item, index) => <li className={changed.includes(index + 1) ? "font-semibold" : undefined} key={item.id}>{researchPlanTitle(item.title)}</li>)}
      </ol>
      <div className="flex flex-col gap-2 sm:flex-row sm:justify-end"><Button variant="outline" onClick={() => setConfirm(false)}>{t("research.shell.keepEditing")}</Button><Button variant="primary" onClick={() => void save()}>{t("research.plan.confirmSave")}</Button></div></DialogContent></Dialog>
  </section>;
}
