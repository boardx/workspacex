"use client";
import { useI18n } from "@/lib/i18n/provider";

import * as React from "react";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { research as C } from "@repo/contracts";
import { Button } from "@/components/ui/button";
import { WorkflowActionButton, WorkflowActionBar } from "./research-workflow-actions";
import { Input } from "@/components/ui/input";
import { prepareResearchOutline, researchPlanTitle, researchQuestionsForTitle } from "@/lib/guided-research-markdown";
import type { GuidedResearchRuntime } from "@/lib/guided-research-api";

type Outline = GuidedResearchRuntime["outline"];
export function ResearchChaptersWorkspace({ runtime, disabled, onSave, onNext, onBack, onDirtyChange }: {
  runtime: GuidedResearchRuntime; disabled: boolean; onSave: (value: Outline) => void;
  onOptimize: (value: Outline) => void; onNext?: () => void; onBack?: () => void; onDirtyChange?: (dirty: boolean) => void;
}) {
  const { t } = useI18n();
  const language = C.guidedResearchReportFraming(runtime.brief).language;
  const [chapters, setChapters] = React.useState(runtime.outline);
  const [selectedId, setSelectedId] = React.useState(() => runtime.outline.filter(chapter => chapter.enabled).sort((a, b) => a.order - b.order)[0]?.id);
  const focusId = React.useRef<string | null>(null);
  function focusNewTitle(input: HTMLInputElement | null, id: string) {
    if (input && focusId.current === id) { focusId.current = null; input.focus(); input.select(); }
  }
  const fieldPrefix = React.useId();
  const previous = React.useRef(runtime.outline);
  React.useEffect(() => {
    if (JSON.stringify(previous.current) !== JSON.stringify(runtime.outline)) {
      previous.current = runtime.outline; setChapters(runtime.outline);
    }
  }, [runtime.outline]);
  const enabled = chapters.filter((chapter) => chapter.enabled).sort((a, b) => a.order - b.order);
  const selected = enabled.find((chapter) => chapter.id === selectedId) ?? enabled[0];
  const index = enabled.findIndex((chapter) => chapter.id === selected?.id);
  const changed = JSON.stringify(chapters) !== JSON.stringify(runtime.outline);
  const invalidTitle = enabled.some(chapter => !chapter.title.trim() || chapter.subsections?.some(sub => !sub.title.trim()));
  const titleErrorId = React.useId();
  const valid = !invalidTitle && C.GuidedResearchRuntimeDraft.safeParse({ node: "outline", value: chapters }).success;
  React.useEffect(() => { onDirtyChange?.(changed); }, [changed, onDirtyChange]);
  React.useEffect(() => () => onDirtyChange?.(false), [onDirtyChange]);
  function patch(value: Partial<Outline[number]>) {
    setChapters((items) => items.map((chapter) => chapter.id === selected?.id ? { ...chapter, ...value } : chapter));
  }
  function move(offset: number) {
    const target = enabled[index + offset];
    if (!selected || !target) return;
    if (index + offset === 0 || index + offset === enabled.length - 1) focusId.current = selected.id;
    setSelectedId(selected.id);
    const next = [...chapters].sort((a, b) => a.order - b.order);
    const from = next.findIndex((chapter) => chapter.id === selected.id), to = next.findIndex((chapter) => chapter.id === target.id);
    [next[from], next[to]] = [next[to]!, next[from]!];
    setChapters(next.map((chapter, order) => ({ ...chapter, order })));
  }
  return <section className="space-y-4" data-testid="research-chapters-workspace">
    <div className="grid grid-cols-1 items-start gap-4 rounded-xl border bg-card p-5 md:grid-cols-[minmax(12rem,1fr)_minmax(0,2fr)]">
      <nav aria-label={t("research.chapters.heading")} className="min-w-0 space-y-4">
        <h2 className="text-lg font-bold">{t("research.chapters.heading")}</h2>
        <ol className="list-none space-y-2">{enabled.map((chapter, position) => <li key={chapter.id}>
          <Button variant="ghost" aria-pressed={chapter.id === selected?.id} aria-invalid={!chapter.title.trim() || chapter.subsections?.some(sub => !sub.title.trim()) || undefined} aria-describedby={!chapter.title.trim() || chapter.subsections?.some(sub => !sub.title.trim()) ? titleErrorId : undefined} disabled={disabled} onClick={() => setSelectedId(chapter.id)} className={`h-auto w-full justify-start whitespace-normal text-left aria-invalid:text-destructive ${chapter.id === selected?.id ? "bg-muted" : ""}`}>
            <span className="min-w-0 break-words">{position + 1}. {researchPlanTitle(chapter.title)}</span>
          </Button>
          {chapter.subsections?.length ? <ol className="ml-4 mt-1 list-none space-y-1 text-sm text-muted-foreground">{chapter.subsections.map((sub, subIndex) => <li key={sub.id}>{position + 1}.{subIndex + 1} <button type="button" disabled={disabled} className="max-w-full break-words rounded text-left transition-colors hover:underline focus-visible:ring-2 focus-visible:ring-ring" onClick={() => {
            if (chapter.id === selected?.id) document.getElementById(fieldPrefix + sub.id)?.focus();
            else { focusId.current = sub.id; setSelectedId(chapter.id); }
          }}>{researchPlanTitle(sub.title)}</button></li>)}</ol> : null}
        </li>)}</ol>
        <Button variant="outline" disabled={disabled || chapters.length >= 30} onClick={() => {
          const id = crypto.randomUUID(); focusId.current = id; setChapters((items) => [...items, { id, title: t("research.chapters.newTitle"), enabled: true, order: Math.max(-1, ...items.map(item => item.order)) + 1, questions: researchQuestionsForTitle(t("research.chapters.newTitle"), language) }]); setSelectedId(id);
        }}><Plus className="mr-2 size-4" />{t("research.chapters.add")}</Button>
      </nav>
      {selected && <article className="space-y-4" data-testid="research-selected-chapter">
        <div className="flex items-center justify-between gap-3"><h3 className="font-semibold">{t("research.chapters.number", { number: index + 1 })}</h3><div className="flex gap-1">
          <Button size="icon" variant="ghost" aria-label={t("research.chapters.up")} disabled={disabled || index <= 0} onClick={() => move(-1)}><ArrowUp className="size-4" /></Button>
          <Button size="icon" variant="ghost" aria-label={t("research.chapters.down")} disabled={disabled || index >= enabled.length - 1} onClick={() => move(1)}><ArrowDown className="size-4" /></Button>
          <Button size="icon" variant="ghost" aria-label={t("research.chapters.delete")} disabled={disabled || enabled.length <= 1} onClick={() => {
            const adjacent = enabled[index + 1] ?? enabled[index - 1];
            if (adjacent) setSelectedId(adjacent.id);
            setChapters((items) => items.filter((item) => item.id !== selected.id).sort((a, b) => a.order - b.order).map((item, order) => ({ ...item, order })));
          }}><Trash2 className="size-4" /></Button>
        </div></div>
        <label className="block space-y-2 text-sm font-medium">{t("research.chapters.title")}<Input ref={input => focusNewTitle(input, selected.id)} aria-label={t("research.chapters.title")} aria-invalid={!selected.title.trim() || undefined} aria-describedby={!selected.title.trim() ? titleErrorId : undefined} value={selected.title} maxLength={200} disabled={disabled} onChange={(event) => patch({ title: event.target.value })} /></label>
        <ol className="list-none space-y-3">{selected.subsections?.map((sub, subIndex) => <li key={sub.id} className="flex items-center gap-2">
          <span className="shrink-0 text-sm text-muted-foreground">{index + 1}.{subIndex + 1}</span>
          <Input id={fieldPrefix + sub.id} ref={input => focusNewTitle(input, sub.id)} aria-label={t("research.chapters.subsection", { number: `${index + 1}.${subIndex + 1}` })} aria-invalid={!sub.title.trim() || undefined} aria-describedby={!sub.title.trim() ? titleErrorId : undefined} value={sub.title} maxLength={200} disabled={disabled} onChange={(event) => patch({ subsections: selected.subsections!.map((item) => item.id === sub.id ? { ...item, title: event.target.value } : item) })} />
          <Button size="icon" variant="ghost" aria-label={t("research.chapters.deleteSubsection", { number: `${index + 1}.${subIndex + 1}` })} disabled={disabled} onClick={() => { const remaining = selected.subsections!.filter((item) => item.id !== sub.id); focusId.current = remaining[subIndex]?.id ?? remaining[subIndex - 1]?.id ?? selected.id; patch({ subsections: remaining.length ? remaining : undefined }); }}><Trash2 className="size-4" /></Button>
        </li>)}</ol>
        <Button variant="outline" disabled={disabled || (selected.subsections?.length ?? 0) >= 8} onClick={() => {
          const id = crypto.randomUUID(); focusId.current = id;
          patch({ subsections: [...(selected.subsections ?? []), { id, title: t("research.chapters.newSubsectionTitle"), questions: researchQuestionsForTitle(t("research.chapters.newSubsectionTitle"), language) }] });
        }}><Plus className="mr-2 size-4" />{t("research.chapters.addSubsection")}</Button>
      </article>}
    </div>
    {invalidTitle && <p id={titleErrorId} role="alert" className="text-sm text-destructive">{t("research.chapters.titleRequired")}</p>}
    <WorkflowActionBar placement="footer">{onBack && <WorkflowActionButton variant="outline" disabled={disabled || changed} onClick={onBack}>{t("research.previous")}</WorkflowActionButton>}{changed && <WorkflowActionButton variant="primary" disabled={disabled || !valid} onClick={() => onSave(prepareResearchOutline(chapters, runtime.outline, language))}>{t("research.chapters.save")}</WorkflowActionButton>}{onNext && <WorkflowActionButton variant="primary" disabled={disabled || changed} onClick={onNext}>{t("research.chapters.next")}</WorkflowActionButton>}</WorkflowActionBar>
  </section>;
}
