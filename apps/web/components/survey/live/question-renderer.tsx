"use client";
import * as React from "react";
import { useI18n } from "@/lib/i18n/provider";
import Image from "next/image";
import { ArrowDown, ArrowUp, LockKeyhole, Star } from "lucide-react";
import {
  surveyChoices,
  surveySelectedValues,
  validateSurveyAnswer,
  type SurveyWorkflowQuestion,
  type SurveyAnswerValue,
} from "@repo/contracts/survey-question-types";
import { displaySurveyAnswerMessage } from "@/lib/survey/display-answer-message";
import { cn } from "@/lib/utils";
import { surveyQuestionTypeLabel } from "@/lib/survey/question-display";
import { participantFieldIssues, selectionAtLimit } from "@/lib/survey/participant-fields";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import {
  QuestionMaterial,
  type SurveyUpload,
  type SurveyRemoveUpload,
} from "./question-material";

type Props = {
  question: SurveyWorkflowQuestion;
  value?: SurveyAnswerValue;
  onChange: (value: SurveyAnswerValue) => void;
  errors?: string[];
  upload?: SurveyUpload;
  onPreparationChange?: (active: boolean) => void;
  removeUpload?: SurveyRemoveUpload;
  attachmentNames?: Record<string, string>;
  shuffleSeed?: string;
  showDescription?: boolean;
  showTitle?: boolean;
  showRequiredMark?: boolean;
  participant?: boolean;
  questionNumber?: number;
  completed?: boolean;
};
const choiceStateClass = "has-[:enabled]:cursor-pointer has-[:disabled]:cursor-not-allowed has-[:disabled]:bg-disabled has-[:disabled]:text-disabled-foreground";
const choiceRowClass = cn(choiceStateClass, "flex min-h-11 min-w-0 items-center gap-3 rounded-control border border-border px-3 py-3 text-14 transition-colors has-[:enabled:not(:checked)]:hover:bg-muted has-[:checked]:border-accent-foreground has-[:checked]:bg-accent has-[:checked]:text-accent-foreground has-[:checked]:font-medium has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring");

// Size against the question container, including inside the trial device frame.
function optionLayout(q: SurveyWorkflowQuestion, participant: boolean, pictures: boolean, searchable: boolean) {
  const { config, options, type } = q;
  const single = { grid: "", numberScale: false };
  if ((config?.optionColumns ?? (pictures ? 2 : 1)) === 2) return { ...single, grid: "grid-cols-2" };
  if (!participant || pictures || config?.optionColumns || config?.other || searchable ||
      options.length < 2 || Object.values(config?.images ?? {}).some(image => image?.url.trim())) return single;
  if (type === "scale" && options.length <= 5 && options.every(label => /^\d{1,2}$/.test(label))) {
    return { grid: "grid-cols-none grid-flow-col auto-cols-fr", numberScale: true };
  }
  if (type !== "single" && type !== "multi") return single;
  const longest = Math.max(...options.map(label => label.length));
  if (options.length === 4 && longest <= 7) return { ...single, grid: "[@container(min-width:20rem)]:grid-cols-2" };
  if ((options.length === 3 || options.length === 6) && longest <= 10) return { ...single, grid: "[@container(min-width:32rem)]:grid-cols-3" };
  if (options.length % 2 === 0 && longest <= 16) return { ...single, grid: "[@container(min-width:27rem)]:grid-cols-2" };
  return single;
}

function StarChoice({ label, filled }: { label: string; filled: boolean }) {
  return (
    <>
      <span className="sr-only">{label}</span>
      <Star aria-hidden className={filled ? "size-6 fill-brand-warm text-warning" : "size-6 text-warning"} />
    </>
  );
}
const starClass = "flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-control hover:bg-muted has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring";

export function SurveyQuestionRenderer({
  question: q,
  value,
  onChange,
  errors = [],
  upload,
  onPreparationChange,
  removeUpload,
  attachmentNames,
  shuffleSeed = "preview",
  showDescription = true,
  showTitle = true,
  showRequiredMark = true,
  participant = false,
  questionNumber,
  completed,
}: Props) {
  const { t, locale } = useI18n();
  const config = q.config ?? {};
  const choices = surveyChoices(q);
  const scalar = typeof value === "string" ? value : "";
  const record =
    value && !Array.isArray(value) && typeof value === "object" ? value : {};
  const selected = value !== undefined && ["single", "multi", "image_single", "image_multi", "scale", "dropdown"].includes(q.type)
    ? surveySelectedValues(q, value) : [];
  const en = locale === "en";
  const patch = (key: string, next: string | string[]) =>
    onChange({ ...record, [key]: next });
  const [dragged, setDragged] = React.useState<string>();
  const [moved, setMoved] = React.useState<string>();
  const priority = (id: string) => {
    let hash = 2166136261;
    for (const char of `${shuffleSeed}:${q.id}:${id}`)
      hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
    return hash >>> 0;
  };
  const orderedChoices = config.shuffleOptions
    ? [...choices].sort(
        (a, b) => priority(a.id) - priority(b.id) || a.id.localeCompare(b.id),
      )
    : choices;
  const [query, setQuery] = React.useState("");
  const searchInput = React.useRef<HTMLInputElement>(null);
  const searchable = participant && choices.length >= 10 &&
    ["single", "multi", "image_single", "image_multi", "dropdown"].includes(q.type);
  const normalize = (text: string) => text.normalize("NFKC").trim().replace(/\s+/g, " ").toLocaleLowerCase();
  const term = searchable ? normalize(query) : "";
  const matches = term ? new Set(orderedChoices.filter(item => normalize(item.label).includes(term)).map(item => item.id)) : null;
  const visibleChoices = matches
    ? orderedChoices.filter(item => matches.has(item.id) || selected.includes(item.id))
    : orderedChoices;
  const partErrors = new Map<string, string>();
  if (participant && errors.length) {
    for (const [id, issue] of participantFieldIssues(q, value)) {
      partErrors.set(id, issue.missing
        ? t("survey.answer.dynamic.required", { label: issue.label })
        : displaySurveyAnswerMessage(q, issue.message, t));
    }
  }
  const localMessages = new Set(partErrors.values());
  const messages = errors.filter(message => !localMessages.has(message));
  const textEntry = participant && ["short", "open"].includes(q.type);
  const maxLength = config.maxLength ?? 20000;
  const showLimit = textEntry && ((config.minLength ?? 0) > 0 || maxLength <= 1000 || scalar.length >= maxLength - 100);
  const describedBy = [
    showDescription && config.description && `description-${q.id}`,
    textEntry && `limit-${q.id}`,
    messages.length && `error-${q.id}`,
  ].filter(Boolean).join(" ");
  const inputAttributes = participant ? {
    "aria-invalid": errors.length ? true : undefined,
    "aria-required": q.required || undefined,
    "aria-describedby": describedBy || undefined,
  } : {};
  function partAttributes(id: string) {
    return partErrors.has(id) ? { "aria-invalid": true, "aria-describedby": `part-error-${q.id}-${id}` } : {};
  }
  function partError(id: string) {
    return partErrors.has(id) && (
      <span id={`part-error-${q.id}-${id}`} className="mt-1 block text-12 text-destructive">{partErrors.get(id)}</span>
    );
  }
  function choiceStatus(items: string[]) {
    if (!participant) return null;
    const limited = config.maxSelections !== undefined && items.length >= config.maxSelections &&
      !items.some(id => config.exclusiveOptionIds?.includes(id));
    return (
      <p className="text-13 text-muted-foreground" aria-live="polite">
        {[
          q.type !== "matrix_multi" && (en ? "Multiple choice" : "多选题"),
          t("survey.public.choiceCount", { count: items.length }),
          config.minSelections && t("survey.public.choiceMin", { count: config.minSelections }),
          config.maxSelections && t("survey.public.choiceMax", { count: config.maxSelections }),
          limited && t("survey.public.choiceLimit"),
        ].filter(Boolean).join(" · ")}
      </p>
    );
  }
  function starStatus(score: number, total: number) {
    if (!participant) return null;
    return (
      <span className="text-12 tabular-nums text-muted-foreground" aria-live="polite">
        {score > 0
          ? (en ? `${score} out of ${total}` : `${score} / ${total} 分`)
          : (en ? `Not rated · ${total} stars` : `未评分 · 满分 ${total} 分`)}
      </span>
    );
  }
  const label = q.title || t("survey.design.untitledQuestion");
  const controlClass =
    "w-full rounded-md border border-input bg-background p-2 text-13";
  function select(id: string, multi: boolean) {
    let next: string | string[] = id;
    if (multi) {
      const exclusive = config.exclusiveOptionIds ?? [];
      next = selected.includes(id)
        ? selected.filter((item) => item !== id)
        : exclusive.includes(id)
          ? [id]
          : [...selected.filter((item) => !exclusive.includes(item)), id];
    }
    onChange(
      config.other
        ? {
            selected: next,
            other:
              (Array.isArray(next)
                ? next.includes("__other__")
                : next === "__other__") && typeof record.other === "string"
                ? record.other
                : "",
          }
        : next,
    );
  }
  function reorder(id: string, target: number, row?: HTMLElement | null) {
    const current =
      Array.isArray(value) && value.length
        ? [...value]
        : orderedChoices.map((choice) => choice.id);
    const index = current.indexOf(id);
    if (index < 0 || target < 0 || target >= current.length || target === index) return;
    setMoved(id);
    current.splice(index, 1);
    current.splice(target, 0, id);
    onChange(current);
    if (row) requestAnimationFrame(() => row.focus());
  }
  let control: React.ReactNode;
  if (q.type === "description" || q.type === "page_break")
    return (
      <section
        aria-label={label}
        className="space-y-2 border-b border-border py-3"
      >
        <h2 className={showTitle ? "text-18 font-semibold" : "sr-only"}>{label}</h2>
        {config.images?.description?.url.trim() && (
          <Image
            unoptimized
            width={600}
            height={320}
            src={config.images.description.url}
            alt={config.images.description.alt}
            className="max-h-80 max-w-full object-contain"
          />
        )}
        {showDescription && config.description && (
          <p className="whitespace-pre-wrap text-13">{config.description}</p>
        )}
      </section>
    );
  if (
    ["single", "multi", "image_single", "image_multi", "scale"].includes(q.type)
  ) {
    const multi = q.type === "multi" || q.type === "image_multi";
    const pictures = q.type === "image_single" || q.type === "image_multi";
    const { grid, numberScale } = optionLayout(q, participant, pictures, searchable);
    control = (
      <div className="space-y-2 [container-type:inline-size]">
        {multi && choiceStatus(selected)}
        <div className={cn("grid grid-cols-1 gap-2", grid)}>
          {visibleChoices.map((choice) => (
            <label
              key={choice.id}
              className={cn(choiceRowClass, pictures && "flex-wrap content-start gap-2 p-2",
                participant && "py-2 transition-colors",
                numberScale && "relative px-0 text-center tabular-nums has-[:checked]:bg-accent-foreground has-[:checked]:text-accent")}
            >
              {config.images?.[choice.id]?.url.trim() && (
                <Image
                  unoptimized
                  width={600}
                  height={320}
                  src={config.images[choice.id]!.url}
                  alt={config.images[choice.id]!.alt}
                  className={pictures ? "aspect-video max-h-40 w-full rounded-control object-contain" : "max-h-24 max-w-[40%] rounded-control object-contain"}
                />
              )}
              <input
                className={numberScale
                  ? "absolute inset-0 size-full cursor-pointer appearance-none rounded-control forced-colors:checked:outline"
                  : "size-4 shrink-0 accent-accent-foreground"}
                type={multi ? "checkbox" : "radio"}
                name={q.id}
                value={choice.id}
                disabled={participant && multi && selectionAtLimit(q, selected, choice.id)}
                checked={selected.includes(choice.id)}
                onChange={() => select(choice.id, multi)}
              />
              <span className="min-w-0 flex-1 break-words">
                {choice.label}
              </span>
            </label>
          ))}
        </div>
        {config.other && (
          <>
            <label className={choiceRowClass}>
              <input
                type={multi ? "checkbox" : "radio"}
                name={q.id}
                checked={selected.includes("__other__")}
                disabled={participant && multi && selectionAtLimit(q, selected, "__other__")}
                onChange={() => select("__other__", multi)}
              />
              {t("survey.design.other")}
            </label>
            {selected.includes("__other__") && (
              <Input
                aria-label={t("survey.design.otherDetails", { title: label })}
                value={typeof record.other === "string" ? record.other : ""}
                onChange={(event) => patch("other", event.target.value)}
              />
            )}
          </>
        )}
      </div>
    );
  } else if (q.type === "dropdown") {
    control = (
      <select
        aria-label={label}
        {...inputAttributes}
        className={controlClass}
        value={selected[0] ?? ""}
        onChange={(event) => select(event.target.value, false)}
      >
        <option value="">{t("survey.design.choose")}</option>
        {visibleChoices.map((choice) => (
          <option key={choice.id} value={choice.id}>
            {choice.label}
          </option>
        ))}
        {config.other && <option value="__other__">{t("survey.design.other")}</option>}
      </select>
    );
    if (config.other && selected.includes("__other__"))
      control = (
        <div className="space-y-2">
          {control}
          <Input
            aria-label={t("survey.design.otherDetails", { title: label })}
            value={typeof record.other === "string" ? record.other : ""}
            onChange={(event) => patch("other", event.target.value)}
          />
        </div>
      );
  } else if (q.type.startsWith("matrix_")) {
    const stars = q.type === "matrix_scale" && choices.length <= 5 &&
      choices.every((choice, index) => choice.label === String(index + 1));
    control = (
      <div className="space-y-4">
        {(config.rows ?? []).map((row) => (
          <fieldset
            key={row.id}
            id={`answer-${q.id}-${row.id}`}
            {...partAttributes(row.id)}
            tabIndex={-1}
            className={stars ? "min-w-0 border-b border-border pb-2" : "min-w-0 rounded-md border border-border p-4"}
          >
            <legend className="px-1 text-13">
              {row.label}
              {(row.required ?? q.required) ? " *" : ""}
            </legend>
            {q.type === "matrix_multi" && choiceStatus(Array.isArray(record[row.id]) ? record[row.id] as string[] : [])}
            {q.type === "matrix_input" ? (
              <Input
                minLength={config.minLength}
                maxLength={config.maxLength}
                {...partAttributes(row.id)}
                aria-label={t("survey.design.fieldLabel", { title: label, field: row.label })}
                value={
                  typeof record[row.id] === "string"
                    ? (record[row.id] as string)
                    : ""
                }
                onChange={(event) => patch(row.id, event.target.value)}
              />
            ) : q.type === "matrix_dropdown" ? (
              <select
                {...partAttributes(row.id)}
                aria-label={t("survey.design.fieldLabel", { title: label, field: row.label })}
                className={controlClass}
                value={
                  typeof record[row.id] === "string"
                    ? (record[row.id] as string)
                    : ""
                }
                onChange={(event) => patch(row.id, event.target.value)}
              >
                <option value="">{t("survey.design.choose")}</option>
                {choices.map((choice) => (
                  <option key={choice.id} value={choice.id}>
                    {choice.label}
                  </option>
                ))}
              </select>
            ) : (
              <div className={stars ? "flex flex-wrap justify-between" : "flex flex-wrap gap-3"}>
                {choices.map((choice, index) => (
                  <label
                    key={choice.id}
                    className={stars ? starClass : cn(choiceStateClass, "flex min-h-9 items-center gap-2 rounded-control text-13")}
                  >
                    <input
                      className={stars ? "sr-only" : "size-4 accent-accent-foreground"}
                      type={q.type === "matrix_multi" ? "checkbox" : "radio"}
                      name={`${q.id}-${row.id}`}
                      disabled={participant && q.type === "matrix_multi" && Array.isArray(record[row.id]) &&
                        selectionAtLimit(q, record[row.id] as string[], choice.id)}
                      checked={
                        q.type === "matrix_multi"
                          ? Array.isArray(record[row.id]) &&
                            (record[row.id] as string[]).includes(choice.id)
                          : record[row.id] === choice.id
                      }
                      onChange={(event) => {
                        const current = Array.isArray(record[row.id])
                          ? (record[row.id] as string[])
                          : [];
                        patch(
                          row.id,
                          q.type === "matrix_multi"
                            ? event.target.checked
                              ? config.exclusiveOptionIds?.includes(choice.id)
                                ? [choice.id]
                                : [
                                    ...current.filter(
                                      (id) =>
                                        !config.exclusiveOptionIds?.includes(
                                          id,
                                        ),
                                    ),
                                    choice.id,
                                  ]
                              : current.filter((id) => id !== choice.id)
                            : choice.id,
                        );
                      }}
                    />
                    {stars ? <StarChoice label={choice.label} filled={choices.findIndex(c => c.id === record[row.id]) >= index} /> : choice.label}
                  </label>
                ))}
              </div>
            )}
            {stars && starStatus(choices.findIndex(choice => choice.id === record[row.id]) + 1, choices.length)}
            {participant && !(row.required ?? q.required) && record[row.id] &&
              (q.type === "matrix_single" || q.type === "matrix_scale") && (
                <Button type="button" variant="ghost" size="sm" className="mt-2 text-muted-foreground"
                  aria-label={en ? `Clear row: ${row.label}` : `清除此行，${row.label}`}
                  onClick={() => {
                    const next = { ...record };
                    delete next[row.id];
                    onChange(next);
                    document.getElementById(`answer-${q.id}-${row.id}`)?.focus();
                  }}>{t("survey.public.clearChoice")}</Button>
              )}
            {partError(row.id)}
          </fieldset>
        ))}
      </div>
    );
  } else if (q.type === "multiple_text" || q.type === "address") {
    control = (
      <div className="grid gap-3 sm:grid-cols-2">
        {(config.fields ?? []).map((field) => (
          <label key={field.id} className="text-13">
            {field.label}
            {(field.required ?? q.required) ? " *" : ""}
            <Input
              id={`answer-${q.id}-${field.id}`}
              {...partAttributes(field.id)}
              minLength={config.minLength}
              maxLength={config.maxLength}
              aria-label={t("survey.design.fieldLabel", { title: label, field: field.label })}
              value={
                typeof record[field.id] === "string"
                  ? (record[field.id] as string)
                  : ""
              }
              onChange={(event) => patch(field.id, event.target.value)}
            />
            {partError(field.id)}
          </label>
        ))}
      </div>
    );
  } else if (q.type === "cascade") {
    const path = Array.isArray(value) ? value : [];
    const paths = config.cascadePaths ?? [];
    const levels = Math.max(0, ...paths.map((item) => item.length));
    control = (
      <div className="grid gap-3 sm:grid-cols-2">
        {Array.from({ length: levels }, (_, level) => {
          const options = [
            ...new Set(
              paths
                .filter((item) =>
                  path
                    .slice(0, level)
                    .every((part, index) => item[index] === part),
                )
                .map((item) => item[level])
                .filter(Boolean),
            ),
          ];
          return (
            <label key={level} className="text-13">
              {t("survey.design.level", { index: level + 1 })}
              <select
                className={controlClass}
                aria-label={t("survey.design.levelLabel", { title: label, index: level + 1 })}
                disabled={level > path.length || !options.length}
                value={path[level] ?? ""}
                onChange={(event) =>
                  onChange([
                    ...path.slice(0, level),
                    ...(event.target.value ? [event.target.value] : []),
                  ])
                }
              >
                <option value="">{t("survey.design.choose")}</option>
                {options.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </label>
          );
        })}
      </div>
    );
  } else if (q.type === "rating" || q.type === "nps") {
    const nps = q.type === "nps";
    const minimum = config.min ?? (q.type === "nps" ? 0 : 1),
      maximum = config.max ?? (q.type === "nps" ? 10 : 5);
    const step = config.step && config.step > 0 ? config.step : 1;
    const count = Math.max(
      0,
      Math.floor((maximum - minimum) / step + 1e-8) + 1,
    );
    const stars = !nps && minimum === 1 && step === 1 && count > 0 && count <= 5;
    const ratings = count > 101 ? [] : Array.from({ length: count }, (_, index) =>
      Number((minimum + index * step).toFixed(10)),
    );
    const score = stars ? ratings.find(number => String(number) === scalar) ?? 0 : 0;
    control = (
      <div className={nps ? "space-y-2 [container-type:inline-size]" : "space-y-2"}>
        {count > 101 ? (
          <Input
            type="number"
            aria-label={label}
            min={minimum}
            max={maximum}
            step={step}
            value={scalar}
            onChange={(event) => onChange(event.target.value)}
          />
        ) : (
          <div className={nps ? "grid grid-cols-6 gap-1.5 [@container(min-width:31rem)]:grid-cols-11" : "flex flex-wrap gap-2"}>
            {ratings.map((number) => (
              <label
                key={number}
                className={nps
                  ? "relative flex min-h-11 items-center justify-center rounded-control border border-border text-14 tabular-nums hover:bg-muted has-[:checked]:border-primary has-[:checked]:bg-primary has-[:checked]:font-semibold has-[:checked]:text-primary-foreground"
                  : stars ? starClass : "flex items-center gap-1 rounded-md border border-border p-2 text-13"}
              >
                <input
                  type="radio"
                  className={nps ? "absolute inset-0 size-full cursor-pointer appearance-none rounded-control focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 forced-colors:checked:outline" : stars ? "sr-only" : undefined}
                  name={q.id}
                  checked={scalar === String(number)}
                  onChange={() => onChange(String(number))}
                />
                {stars ? <StarChoice label={t("survey.design.stars", { count: number })} filled={score >= number} />
                  : q.type === "rating" ? t("survey.design.stars", { count: number }) : number}
              </label>
            ))}
          </div>
        )}
        <div className="flex flex-wrap justify-between gap-2 text-12 text-muted-foreground">
          {config.lowLabel && <span>{config.lowLabel}</span>}
          {stars && starStatus(score, count)}
          {config.highLabel && <span className="ml-auto">{config.highLabel}</span>}
        </div>
      </div>
    );
  } else if (q.type === "slider") {
    control = (
      <div className="space-y-2">
        <input
          className="w-full"
          type="range"
          aria-label={label}
          aria-valuetext={scalar ? `${scalar}${config.unit ?? ""}` : t("survey.design.sliderUnset")}
          min={config.min ?? 0}
          max={config.max ?? 100}
          step={config.step ?? (participant ? "any" : 1)}
          value={scalar || config.min || 0}
          onChange={(event) => onChange(event.target.value)}
          onPointerUp={(event) => onChange(event.currentTarget.value)}
          onKeyUp={(event) => {
            if (
              [
                "ArrowLeft",
                "ArrowRight",
                "ArrowUp",
                "ArrowDown",
                "Home",
                "End",
              ].includes(event.key)
            )
              onChange(event.currentTarget.value);
          }}
        />
        {participant && (
          <label className="flex flex-wrap items-center gap-2 text-13">
            {t("survey.public.exactLabel")}
            <Input type="number" className="w-32" {...inputAttributes} aria-label={t("survey.public.exact", { title: label })}
              min={config.min ?? 0} max={config.max ?? 100} step={config.step ?? "any"} value={scalar}
              onChange={event => onChange(event.target.value)} />
          </label>
        )}
        <p className="text-13" aria-live="polite">
          {scalar === ""
            ? t("survey.design.sliderUnset")
            : `${scalar}${config.unit ?? ""}`}
        </p>
        <div className="flex justify-between gap-3 text-12">
          <span>{config.lowLabel || `${config.min ?? 0}${config.unit ?? ""}`}</span>
          <span>{config.highLabel || `${config.max ?? 100}${config.unit ?? ""}`}</span>
        </div>
      </div>
    );
  } else if (q.type === "ranking") {
    const ids =
      Array.isArray(value) && value.length
        ? value
        : orderedChoices.map((choice) => choice.id);
    control = (
      <div className="space-y-2">
        <p className="text-12 text-muted-foreground">
          {t("survey.design.rankingHint")}
          {participant && (en ? " Home and End move the focused item to the first or last position." : " 按 Home 置顶，按 End 置底。")}
        </p>
        <span className="sr-only" aria-live="polite">
          {moved && Array.isArray(value) && value.includes(moved) &&
            t("survey.design.rankingPosition", { label: choices.find(choice => choice.id === moved)?.label ?? "", index: value.indexOf(moved) + 1 })}
        </span>
        <ol className="space-y-2">
          {ids.map((id, index) => (
            <li
              key={id}
              draggable
              tabIndex={0}
              aria-label={t("survey.design.rankingPosition", { label: choices.find((choice) => choice.id === id)?.label ?? "", index: index + 1 })}
              className={`flex flex-wrap items-center gap-2 rounded-control border p-2 text-13 focus-visible:ring-2 focus-visible:ring-ring ${Array.isArray(value) ? "border-accent-foreground bg-accent" : "border-border"}`}
              onDragStart={() => setDragged(id)}
              onDragEnd={() => setDragged(undefined)}
              onDragOver={(event) => event.preventDefault()}
              onDrop={(event) => {
                event.preventDefault();
                if (dragged) reorder(dragged, index);
                setDragged(undefined);
              }}
              onKeyDown={(event) => {
                if (event.target !== event.currentTarget || event.altKey || event.ctrlKey || event.metaKey) return;
                const targets: Record<string, number> = { ArrowUp: index - 1, ArrowDown: index + 1, Home: 0, End: ids.length - 1 };
                const target = targets[event.key];
                if (typeof target === "number") {
                  event.preventDefault();
                  reorder(id, target, event.currentTarget);
                }
              }}
            >
              <span className="min-w-0 flex-1 break-words">
                {index + 1}. {choices.find((choice) => choice.id === id)?.label}
              </span>
              {participant && ids.length >= 4 && (
                <select className="h-9 rounded-control border border-input bg-background px-2 text-13"
                  aria-label={t("survey.public.rankTarget", { label: choices.find(choice => choice.id === id)?.label ?? "" })}
                  value={index + 1} onChange={e => reorder(id, Number(e.target.value) - 1)}>
                  {ids.map((_, i) => (
                    <option key={i} value={i + 1}>{t("survey.public.rankPosition", { rank: i + 1 })}</option>
                  ))}
                </select>
              )}
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-label={t("survey.design.moveUpLabel", { label: choices.find((choice) => choice.id === id)?.label ?? "" })}
                disabled={!index}
                onClick={(event) => reorder(id, index - 1, event.currentTarget.closest("li"))}
              >
                <ArrowUp className="size-4" aria-hidden />
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-label={t("survey.design.moveDownLabel", { label: choices.find((choice) => choice.id === id)?.label ?? "" })}
                disabled={index === ids.length - 1}
                onClick={(event) => reorder(id, index + 1, event.currentTarget.closest("li"))}
              >
                <ArrowDown className="size-4" aria-hidden />
              </Button>
            </li>
          ))}
        </ol>
        <Button type="button" variant="primary" onClick={() => onChange(ids)}>
          {t("survey.design.confirmOrder")}
        </Button>
        {participant && Array.isArray(value) && ids.some((id, index) => orderedChoices[index]?.id !== id) && (
          <Button type="button" variant="ghost" onClick={() => {
            setMoved(undefined);
            onChange(orderedChoices.map(choice => choice.id));
          }}>{en ? "Restore initial order" : "恢复初始顺序"}</Button>
        )}
        {!Array.isArray(value) && <p className="text-12">{t("survey.design.orderUnconfirmed")}</p>}
      </div>
    );
  } else if (q.type === "allocation") {
    const total = Object.values(record).reduce(
      (sum, item) =>
        sum +
        (typeof item === "string" && Number.isFinite(Number(item))
          ? Number(item)
          : 0),
      0,
    );
    const allocated = Number(total.toPrecision(15));
    const remaining = Number(((config.total ?? 100) - allocated).toPrecision(15));
    const empty = choices.filter(choice => !String(record[choice.id] ?? "").trim());
    const last = participant && config.total !== undefined && empty.length === 1 ? empty[0] : undefined;
    const candidate = last ? { ...record, [last.id]: String(Number(remaining.toPrecision(15))) } : undefined;
    const invalid = candidate && validateSurveyAnswer(q, candidate).length > 0;
    // Leave filled entries untouched. Only offer exact, representable shares accepted by the contract.
    const share = remaining / empty.length;
    const split = participant && config.total !== undefined && empty.length > 1 && remaining > 0 &&
      Number.isFinite(share) && Number(share.toFixed(8)) === share
      ? { ...record, ...Object.fromEntries(empty.map(choice => [choice.id, String(share)])) }
      : undefined;
    const formatter = new Intl.NumberFormat(locale, { maximumSignificantDigits: 15 });
    const quantity = (amount: number) => `${formatter.format(amount)}${config.unit ?? ""}`;
    control = (
      <div className="space-y-3">
        {choices.map((choice) => (
          <label key={choice.id} className="block text-13">
            {choice.label}
            <Input
              type="number"
              min={Math.max(0, config.min ?? 0)}
              max={config.max}
              step={config.step ?? "any"}
              aria-label={t("survey.design.fieldLabel", { title: label, field: choice.label })}
              value={
                typeof record[choice.id] === "string"
                  ? (record[choice.id] as string)
                  : ""
              }
              onChange={(event) => patch(choice.id, event.target.value)}
            />
          </label>
        ))}
        <p aria-live="polite" className="text-13">
          {t(remaining < 0 ? "survey.design.allocationOver" : "survey.design.allocationStatus", { total: quantity(allocated), remaining: quantity(Math.abs(remaining)) })}
        </p>
        {split && !validateSurveyAnswer(q, split).length && (
          <Button type="button" variant="outline" className="h-auto max-w-full whitespace-normal"
            onClick={() => onChange(split)}>
            {en ? `Split remaining amount across ${empty.length} blank fields` : `将余额均分到 ${empty.length} 个空项`}
          </Button>
        )}
        {last && candidate && (
          <div className="space-y-1">
            <Button type="button" variant="outline" className="h-auto max-w-full whitespace-normal"
              disabled={invalid} onClick={() => onChange(candidate)}>
              {t("survey.public.fillBalance", { label: last.label })}
            </Button>
            {invalid && <p className="text-12 text-muted-foreground">{t("survey.public.invalidBalance")}</p>}
          </div>
        )}
      </div>
    );
  } else if (q.type === "file" || q.type === "signature") {
    control = (
      <QuestionMaterial
        onPreparationChange={onPreparationChange}
        questionId={q.id}
        signature={q.type === "signature"}
        value={Array.isArray(value) ? value : []}
        onChange={onChange}
        upload={upload}
        removeUpload={removeUpload}
        attachmentNames={attachmentNames}
        maxFiles={config.maxFiles ?? (q.type === "signature" ? 1 : 3)}
        maxBytes={config.maxFileBytes}
        accept={config.allowedExtensions
          ?.map((extension) => `.${extension}`)
          .join(",")}
      />
    );
  } else if (q.type === "open") {
    control = (
      <Textarea
        aria-label={label}
        {...inputAttributes}
        value={scalar}
        minLength={config.minLength}
        maxLength={maxLength}
        onChange={(event) => onChange(event.target.value)}
      />
    );
  } else {
    // Numeric presets keep the typed string so partially filled and invalid decimals are never silently cleared by the browser.
    const decimal = config.preset === "amount" || config.preset === "percentage";
    const type = decimal ? "text" : config.preset === "url" ? "url" :
      (
        {
          number: "number",
          date: "date",
          time: "time",
          datetime: "datetime-local",
          email: "email",
          phone: "tel",
        } as Record<string, string>
      )[q.type] ?? "text";
    control = (
      <div className="flex min-w-0 items-center gap-2">
        {config.preset === "amount" && ["元", "CNY"].includes(config.unit ?? "") && <span aria-hidden>¥</span>}
        <Input
          className="min-w-0 flex-1"
          aria-label={label}
          {...inputAttributes}
          inputMode={decimal || type === "number" ? "decimal" : type === "url" ? "url" : undefined}
          placeholder={config.preset === "amount" ? "0.00" : config.preset === "percentage"
            ? t("survey.public.percentageHint") : type === "url" ? "https://example.com" : undefined}
          type={type}
          value={scalar}
          min={config.min}
          max={config.max}
          step={config.step ?? (type === "number" ? "any" : undefined)}
          minLength={textEntry ? config.minLength : undefined}
          maxLength={textEntry ? maxLength : config.maxLength}
          onChange={(event) => onChange(event.target.value)}
        />
        {config.unit && <span className="max-w-[40%] break-words text-13">{config.unit}</span>}
      </div>
    );
  }
  return (
    <fieldset
      id={`answer-${q.id}`}
      tabIndex={-1}
      aria-invalid={errors.length ? true : undefined}
      aria-describedby={messages.length ? `error-${q.id}` : undefined}
      className={cn("min-w-0 space-y-3", participant && "scroll-mt-36")}
    >
      <legend id={participant ? `answer-title-${q.id}` : undefined} className={cn(
        !showTitle ? "sr-only" : participant ? "break-words text-16 font-semibold" : "mb-3 break-words text-14 font-medium",
        questionNumber !== undefined && "w-full [@container(min-width:27rem)]:pr-10",
      )}>
        {questionNumber === undefined ? <>
          {label}
          {q.required && showRequiredMark ? " *" : ""}
          {participant && (q.type === "single" || q.type === "image_single") && (
            <span aria-hidden="true" className="ml-2 inline-block text-12 font-normal text-muted-foreground">{en ? "Single choice" : "单选题"}</span>
          )}
        </> : (
          <span className="flex flex-wrap items-center gap-y-1.5 [@container(min-width:27rem)]:inline">
            <span aria-hidden="true" className={cn(
              "mr-2 inline-flex min-w-7 justify-center rounded-control px-1.5 align-middle text-13 font-semibold leading-6 tabular-nums",
              errors.length ? "bg-destructive text-destructive-foreground"
                : completed ? "bg-accent-foreground text-accent" : "bg-accent text-accent-foreground",
            )}>
              {String(questionNumber).padStart(2, "0")}
            </span>
            <span className="order-last min-w-0 basis-full leading-snug [overflow-wrap:anywhere]">{label}</span>
            {q.required && showRequiredMark && <>{" "}<span className="order-2 ml-1 text-destructive">*</span></>}
            {q.type === "single" || q.type === "image_single" ? (
              <span aria-hidden="true" className="inline-block text-12 font-normal text-muted-foreground [@container(min-width:27rem)]:ml-2">{en ? "Single choice" : "单选题"}</span>
            ) : (
              <span aria-hidden="true" className="text-12 font-normal text-muted-foreground [@container(min-width:27rem)]:hidden">
                {surveyQuestionTypeLabel(q.config?.preset ?? q.type, t)}
              </span>
            )}
          </span>
        )}
      </legend>
      {showDescription && config.description && (
        <p id={`description-${q.id}`} className="whitespace-pre-wrap break-words text-13 leading-relaxed text-muted-foreground">
          {config.description}
        </p>
      )}
      {searchable && (
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <Input ref={searchInput} type="search" autoComplete="off" className="min-w-0"
              aria-label={t("survey.public.searchChoices", { title: label })}
              placeholder={t("survey.public.searchChoices", { title: label })}
              value={query} onChange={e => setQuery(e.target.value)}
              onKeyDown={event => {
                if (event.key === "Escape" && query && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  event.stopPropagation();
                  setQuery("");
                }
              }} />
            {query && (
              <Button type="button" size="sm" variant="ghost" onClick={() => { setQuery(""); searchInput.current?.focus(); }}>
                {t("survey.public.clearSearch")}
              </Button>
            )}
          </div>
          {matches && (
            <p role="status" className="text-13 text-muted-foreground">
              {matches.size ? (en ? `Matching options: ${matches.size}` : `匹配 ${matches.size} 项`) : t("survey.public.noChoices")}
              {visibleChoices.length > matches.size && (en ? " · Other selections are still shown" : " · 同时保留已选项")}
            </p>
          )}
        </div>
      )}
      {control}
      {textEntry && (
        <p id={`limit-${q.id}`} className="text-12 tabular-nums text-muted-foreground">
          {config.minLength && scalar.trim().length < config.minLength
            ? (en ? `Minimum ${config.minLength} characters, excluding surrounding spaces · ` : `至少 ${config.minLength} 字（不计首尾空格） · `) : null}
          {en ? `${scalar.length} characters entered` : `已输入 ${scalar.length} 字`}
          {showLimit && (en ? ` · ${Math.max(0, maxLength - scalar.length)} characters left` : ` · 还可输入 ${Math.max(0, maxLength - scalar.length)} 字`)}
        </p>
      )}
      {(config.preset === "payment" || config.preset === "amount") && (
        <p className="flex items-start gap-2 text-12 text-muted-foreground">
          <LockKeyhole aria-hidden className="mt-0.5 size-3.5 shrink-0" />
          {t("survey.public.noPayment")}
        </p>
      )}
      {["scale", "matrix_scale"].includes(q.type) && (config.lowLabel || config.highLabel) && (
        <div className="flex justify-between gap-3 text-12 text-muted-foreground">
          <span>{config.lowLabel}</span><span>{config.highLabel}</span>
        </div>
      )}
      {messages.length > 0 && (
        <ul id={`error-${q.id}`} className="space-y-1 text-12 text-destructive">
          {messages.map((message, index) => (
            <li key={index}>{message}</li>
          ))}
        </ul>
      )}
    </fieldset>
  );
}
