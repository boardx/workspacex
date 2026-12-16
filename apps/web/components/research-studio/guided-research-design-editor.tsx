"use client";
import { useI18n } from "@/lib/i18n/provider";
import { researchDirectionFields as directionFields, researchOutlineFields as outlineFields } from "@/lib/research-design-labels";
import * as React from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { GuidedResearchRuntimeDraft as Draft } from "@/lib/guided-research-api";
type DirectionDraft = Extract<Draft, { node: "directions" }>;
type OutlineDraft = Extract<Draft, { node: "outline" }>;

const lines = (value: string) => value === "" ? [] : value.split("\n");
function TextField({ label, value, disabled, onChange, list = false }: { label: string; value: string; disabled: boolean; onChange: (value: string) => void; list?: boolean }) {
  const { t } = useI18n();
  const id = React.useId();
  const invalid = list && value !== "" && (lines(value).length > 12 || lines(value).some((item) => item.length === 0 || item.length > 1000));
  return <div className="space-y-1.5"><label htmlFor={id} className="text-12 font-medium">{label}{list && <span className="ml-1 font-normal text-muted-foreground">{t("studioSuite.research.design.onePerLine")}</span>}</label><Textarea id={id} aria-label={label} aria-invalid={invalid || undefined} aria-describedby={invalid ? `${id}-error` : undefined} rows={3} maxLength={list ? 12012 : 2000} value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)} />{invalid && <p id={`${id}-error`} role="alert" className="text-12 text-destructive">{t("studioSuite.research.design.listValidation")}</p>}</div>;
}
export function ResearchDirectionsEditor({ draft, disabled, onChange }: { draft: DirectionDraft; disabled: boolean; onChange: (draft: DirectionDraft) => void }) {
  const { t } = useI18n();
  const patch = (index: number, value: Partial<DirectionDraft["value"][number]>) => onChange({ ...draft, value: draft.value.map((item, position) => position === index ? { ...item, ...value } : item) });
  return <div className="space-y-3" data-testid="research-directions">
    <Button variant="outline" disabled={disabled || draft.value.length >= 20} onClick={() => onChange({ ...draft, value: [...draft.value, { id: crypto.randomUUID(), title: t("studioSuite.research.design.newDirection"), description: t("studioSuite.research.design.newDirectionDesc"), enabled: true, order: draft.value.length, decisionQuestions: [], hypotheses: [], comparisonDimensions: [], evidenceNeeds: [] }] })}>{t("studioSuite.research.flow.addDirection")}</Button>
    {draft.value.map((item, index) => <section key={item.id} className="space-y-3 rounded-lg border border-border bg-card p-4" aria-label={t("studioSuite.research.design.directionSectionAria", { index: index + 1 })}>
      <div className="flex items-center justify-between gap-3"><label className="flex gap-2 text-12"><input type="checkbox" checked={item.enabled} disabled={disabled} onChange={(event) => patch(index, { enabled: event.target.checked })} />{t("studioSuite.research.design.includeInResearch")}</label><Button variant="ghost" disabled={disabled || draft.value.length <= 1} onClick={() => onChange({ ...draft, value: draft.value.filter((entry) => entry.id !== item.id) })}>{t("studioSuite.research.design.deleteDirection")}</Button></div>
      <Input aria-label={t("studioSuite.research.design.directionLabel")} value={item.title} disabled={disabled} onChange={(event) => patch(index, { title: event.target.value })} />
      <Textarea aria-label={t("studioSuite.research.design.directionDescLabel")} value={item.description} rows={2} disabled={disabled} onChange={(event) => patch(index, { description: event.target.value })} />
      <details className="border-t border-border pt-3"><summary className="cursor-pointer text-12 font-medium">{t("studioSuite.research.design.designDetailsSummary")}<span className="ml-2 text-muted-foreground">{t("studioSuite.research.design.editable")}</span></summary><div className="mt-4 grid gap-4 lg:grid-cols-2">{(Object.keys(directionFields) as (keyof typeof directionFields)[]).map((field) => <TextField key={field} label={t(`research.design.${field}`)} list value={(item[field] ?? []).join("\n")} disabled={disabled} onChange={(value) => patch(index, { [field]: lines(value) })} />)}</div></details>
    </section>)}
  </div>;
}
export function ResearchOutlineEditor({ draft, disabled, onChange }: { draft: OutlineDraft; disabled: boolean; onChange: (draft: OutlineDraft) => void }) {
  const { t } = useI18n();
  const patch = (index: number, value: Partial<OutlineDraft["value"][number]>) => onChange({ ...draft, value: draft.value.map((item, position) => position === index ? { ...item, ...value } : item) });
  return <div className="space-y-3" data-testid="research-outline">
    <Button variant="outline" disabled={disabled || draft.value.length >= 30} onClick={() => onChange({ ...draft, value: [...draft.value, { id: crypto.randomUUID(), title: t("studioSuite.research.design.newChapter"), questions: [t("studioSuite.research.design.newChapterQuestion")], enabled: true, order: draft.value.length, objective: t("studioSuite.research.design.newChapterObjective"), analysisApproach: t("studioSuite.research.design.newChapterApproach"), expectedOutput: t("studioSuite.research.design.newChapterOutput"), subsections: [{ id: crypto.randomUUID(), title: t("studioSuite.research.design.newSubsectionDefaultTitle"), questions: [t("studioSuite.research.design.newSubsectionDefaultQuestion")] }] }] })}>{t("studioSuite.research.flow.addSection")}</Button>
    {draft.value.map((item, index) => <section key={item.id} className="space-y-3 rounded-lg border border-border bg-card p-4" aria-label={t("studioSuite.research.design.chapterSectionAria", { index: index + 1 })}>
      <div className="flex items-center justify-between gap-3"><label className="flex gap-2 text-12"><input type="checkbox" checked={item.enabled} disabled={disabled} onChange={(event) => patch(index, { enabled: event.target.checked })} />{t("studioSuite.research.design.includeInReport")}</label><Button variant="ghost" disabled={disabled || draft.value.length <= 1} onClick={() => onChange({ ...draft, value: draft.value.filter((entry) => entry.id !== item.id) })}>{t("studioSuite.research.design.deleteChapter")}</Button></div>
      <Input aria-label={t("studioSuite.research.design.chapterTitleLabel")} disabled={disabled} value={item.title} onChange={(event) => patch(index, { title: event.target.value })} />
      <Textarea aria-label={t("studioSuite.research.design.chapterQuestionsLabel")} disabled={disabled} value={item.questions.join("\n")} onChange={(event) => patch(index, { questions: lines(event.target.value) })} />
      <details className="border-t border-border pt-3"><summary className="cursor-pointer text-12 font-medium">{t("studioSuite.research.design.subsectionsSummary", { count: item.subsections?.length ?? 0 })}</summary><div className="mt-4 space-y-4">
        <div className="grid gap-4 lg:grid-cols-2">{(Object.keys(outlineFields) as (keyof typeof outlineFields)[]).map((field) => <TextField key={field} label={t(`research.design.${field}`)} value={item[field] ?? ""} disabled={disabled} onChange={(value) => patch(index, { [field]: value === "" ? undefined : value })} />)}</div>
        <div className="space-y-3"><h3 className="text-12 font-semibold">{t("studioSuite.research.design.subsectionsHeading")}</h3>{item.subsections?.map((subsection, position) => <div key={subsection.id} className="space-y-3 rounded-md border border-border bg-muted/20 p-3" aria-label={t("studioSuite.research.design.subsectionAria", { index: position + 1 })}>
          <div className="flex items-center gap-2"><Input aria-label={t("studioSuite.research.design.subsectionTitleLabel")} value={subsection.title} disabled={disabled} onChange={(event) => patch(index, { subsections: item.subsections!.map((entry, i) => i === position ? { ...entry, title: event.target.value } : entry) })} /><Button variant="ghost" disabled={disabled} onClick={() => { const remaining = item.subsections!.filter((entry) => entry.id !== subsection.id); patch(index, { subsections: remaining.length ? remaining : undefined }); }}>{t("studioSuite.research.design.deleteSubsection")}</Button></div>
          <TextField label={t("studioSuite.research.design.subsectionQuestionsLabel")} list value={subsection.questions.join("\n")} disabled={disabled} onChange={(value) => patch(index, { subsections: item.subsections!.map((entry, i) => i === position ? { ...entry, questions: lines(value) } : entry) })} />
        </div>)}<Button variant="outline" disabled={disabled || (item.subsections?.length ?? 0) >= 8} onClick={() => patch(index, { subsections: [...(item.subsections ?? []), { id: crypto.randomUUID(), title: t("studioSuite.research.design.newSubsection"), questions: [t("studioSuite.research.design.newSubsectionQuestion")] }] })}>{t("studioSuite.research.design.addSubsection")}</Button></div>
      </div></details>
    </section>)}
  </div>;
}
export function ResearchDesignPreview({ draft }: { draft: DirectionDraft | OutlineDraft }) {
  const { t } = useI18n();
  const joiner = t("studioSuite.research.design.questionJoiner");
  return <ul className="space-y-3">{draft.value.map((item) => <li key={item.id} className="space-y-2"><strong>{item.title}</strong>{"description" in item ? <><p>{item.description}</p>{(Object.keys(directionFields) as (keyof typeof directionFields)[]).map((field) => item[field]?.length ? <div key={field}><span className="font-medium">{t("research.design.fieldLabel", { field: t(`research.design.${field}`) })}</span><ul className="list-disc pl-4">{item[field]!.map((text, index) => <li key={index}>{text}</li>)}</ul></div> : null)}</> : <><p>{item.questions.join(joiner)}</p>{(Object.keys(outlineFields) as (keyof typeof outlineFields)[]).map((field) => item[field] ? <p key={field}><span className="font-medium">{t("research.design.fieldLabel", { field: t(`research.design.${field}`) })}</span>{item[field]}</p> : null)}{item.subsections?.map((section) => <div key={section.id} className="border-l border-border pl-3"><strong>{section.title}</strong><p>{section.questions.join(joiner)}</p></div>)}</>}</li>)}</ul>;
}
