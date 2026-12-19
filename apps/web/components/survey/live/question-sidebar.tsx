"use client";

import * as React from "react";
import { ChevronDown, GitBranch, Plus, Search } from "lucide-react";
import type { SurveyWorkflowQuestion as Question } from "@repo/contracts/survey-question-types";
import { useI18n } from "@/lib/i18n/provider";
import { type DisplayType, surveyQuestionTypeDescription, surveyQuestionTypeLabel } from "@/lib/survey/question-display";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { libraryTypes, matchesQuestionType, navigateTypes, questionTypeIcons } from "./question-library";

export function DesignerSidebar({ questions, selected, locked, disabled, full, outlineTrigger, onSelect, onPick, onAdd, onDragStart, onDragEnd }: {
  questions: Question[];
  selected?: string;
  locked: boolean;
  disabled: boolean;
  full?: boolean;
  outlineTrigger: React.ReactNode;
  onSelect: (item: Question) => void;
  onPick: () => void;
  onAdd: (type: DisplayType) => void;
  onDragStart: (event: React.DragEvent<HTMLButtonElement>, type: DisplayType) => void;
  onDragEnd: () => void;
}) {
  const { t } = useI18n();
  const [expanded, setExpanded] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const list = React.useRef<HTMLElement>(null);
  const rail = React.useRef<HTMLDivElement>(null);
  const types = query.trim() ? libraryTypes.filter(type => matchesQuestionType(type, query)) :
    expanded ? libraryTypes : libraryTypes.slice(0, 4);

  // Consecutive runs preserve canvas order, even when a chapter name is reused.
  const chapters: { name: string; items: Question[] }[] = [];
  for (const q of questions) {
    if (chapters.at(-1)?.name !== q.chapterId) chapters.push({ name: q.chapterId, items: [] });
    chapters.at(-1)!.items.push(q);
  }
  React.useEffect(() => {
    const target = list.current?.querySelector<HTMLElement>('[aria-current="true"]');
    if (!target || !list.current) return;
    const section = target.closest("details");
    if (section) section.open = true;
    const bounds = list.current.getBoundingClientRect();
    const row = target.getBoundingClientRect();
    if (row.bottom > bounds.bottom) list.current.scrollTop += row.bottom - bounds.bottom;
    if (row.top < bounds.top) list.current.scrollTop -= bounds.top - row.top;
  }, [selected, questions.length]);
  React.useEffect(() => { if (rail.current) rail.current.scrollTop = 0; }, [expanded, query]);

  return (
    <aside className="min-h-0 min-w-0 bg-card lg:flex lg:h-full lg:flex-col lg:border-r lg:border-border" aria-label={t("survey.design.outline")}>
      {outlineTrigger}
      <div data-testid="survey-designer-toolbox" className="hidden min-h-0 flex-1 flex-col lg:flex lg:h-full">
        <nav ref={list} aria-label={t("survey.design.allQuestions")}
          className="survey-scrollbar min-h-0 flex-1 space-y-3 overflow-y-auto px-3 pb-3">
          {!chapters.length && <p className="px-2 py-6 text-13 text-muted-foreground">{t("survey.design.emptyDesign")}</p>}
          {chapters.map(({ name, items }) => (
            <details open key={items[0]!.id} className="group/chapter">
              <summary className="flex min-h-9 cursor-pointer list-none items-center gap-1.5 rounded-control px-2 text-12 text-muted-foreground transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring">
                <ChevronDown aria-hidden className="size-3.5 shrink-0 -rotate-90 group-open/chapter:rotate-0" />
                <span className="truncate font-medium">{!name || name === "general" ? t("survey.design.ungrouped") : name}</span>
                <span className="ml-auto text-11 tabular-nums">{items.length}</span>
              </summary>
              {items.map(item => {
                const Icon = questionTypeIcons[item.config?.preset ?? item.type];
                const title = item.title || t("survey.design.untitledQuestion");
                return (
                  <button key={item.id} type="button" disabled={disabled} onClick={() => onSelect(item)}
                    title={title} aria-label={t("survey.design.selectQuestion", { index: item.order, title })}
                    aria-current={item.id === selected ? "true" : undefined}
                    className="flex min-h-10 w-full min-w-0 items-center gap-2 rounded-lg px-2.5 text-left text-13 transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring aria-[current=true]:bg-accent aria-[current=true]:font-medium aria-[current=true]:text-accent-foreground">
                    <span className="text-12 tabular-nums">{String(item.order).padStart(2, "0")}</span>
                    <Icon aria-hidden className="size-3.5 shrink-0" />
                    <span className="flex-1 truncate">{title}</span>
                    {!!(item.config?.jumpTo?.length || item.config?.visibleWhen?.length) &&
                      <GitBranch aria-label={t("survey.design.filterLogic")} className="size-3.5 shrink-0" />}
                    {item.required && <span className="text-12 text-accent-foreground" aria-label={t("survey.design.required")}>*</span>}
                  </button>
                );
              })}
            </details>
          ))}
        </nav>
        {!locked && (
          <div className="flex max-h-[55%] min-h-0 flex-col gap-2 border-t border-border p-3">
            <h2 className="text-12 font-medium text-muted-foreground">
              <button type="button" aria-expanded={expanded} className="flex min-h-6 w-full items-center justify-between gap-2 rounded-control px-1 transition-colors hover:bg-muted"
                onClick={() => { setExpanded(!expanded); setQuery(""); }}>
                {t("survey.design.toolbox")}<ChevronDown aria-hidden className={`size-4 ${expanded ? "" : "rotate-180"}`} />
              </button>
            </h2>
            {expanded && <div className="relative">
              <Search aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input type="search" className="h-9 pl-8 text-13" aria-label={t("survey.design.searchTypes")}
                onKeyDown={event => {
                  navigateTypes(event, rail.current);
                  if (event.key === "Enter" && !event.repeat && !event.nativeEvent.isComposing && event.keyCode !== 229 && !disabled && !full && types.length === 1) {
                    event.preventDefault();
                    onAdd(types[0]!);
                  }
                }}
                placeholder={t("survey.design.searchTypesHint")} value={query} onChange={event => setQuery(event.target.value)} />
            </div>}
            <div ref={rail} onKeyDown={event => navigateTypes(event, rail.current)} className="survey-scrollbar grid min-h-0 grid-cols-2 gap-1 overflow-y-auto">
              {!types.length && <p role="status" className="col-span-2 py-3 text-13 text-muted-foreground">{t("survey.design.noMatchingTypes")}</p>}
              {types.map(type => {
                const Icon = questionTypeIcons[type];
                return (
                  <button key={type} data-survey-kind type="button" disabled={disabled || full} draggable={!disabled && !full}
                    title={surveyQuestionTypeDescription(type, t)} data-testid={`add-question-${type}`}
                    onDragStart={event => onDragStart(event, type)} onDragEnd={onDragEnd} onClick={() => onAdd(type)}
                    className="flex min-h-8 min-w-0 cursor-grab items-center gap-1.5 rounded-control px-2 py-1 text-left text-12 transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring active:cursor-grabbing">
                    <Icon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
                    <span className="min-w-0 break-words">{surveyQuestionTypeLabel(type, t)}</span>
                  </button>
                );
              })}
            </div>
            <Button type="button" disabled={disabled || full} variant="outline" className="shrink-0 text-accent-foreground"
              onClick={onPick}><Plus aria-hidden className="size-4" />{t("survey.design.addQuestion")}</Button>
          </div>
        )}
      </div>
    </aside>
  );
}
