"use client";
import * as React from "react";
import { Plus, X } from "lucide-react";
import { useI18n } from "@/lib/i18n/provider";
import {
  SURVEY_UPLOAD_ALLOWED_EXTENSIONS,
  SURVEY_OTHER_OPTION_ID,
  surveyChoices,
  canTriggerSurveyCondition,
  type SurveyWorkflowQuestion,
} from "@repo/contracts/survey-question-types";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { InlineQuestionText } from "./inline-question-text";
import { BulkLabels, PositionEditor } from "./choice-edit-tools";
import { labelLimits, moveEntry, pastedOptionIds, unusedLabel } from "./question-choice-edit";
type Config = NonNullable<SurveyWorkflowQuestion["config"]>;
export function SurveyQuestionSettings({
  question: q,
  questions,
  onChange,
  mode = "all",
  inline = false,
  showDescription = true,
  showTools = true,
}: {
  question: SurveyWorkflowQuestion;
  questions: SurveyWorkflowQuestion[];
  onChange: (q: SurveyWorkflowQuestion) => void;
  mode?: "all" | "content" | "advanced" | "logic";
  inline?: boolean;
  showDescription?: boolean;
  showTools?: boolean;
}) {
  const { t, locale } = useI18n();
  const en = locale === "en";
  const focusOption = React.useRef<string | null>(null);
  const config = q.config ?? {};
  const focusField = React.useRef<string | null>(null);
  const newField = React.useRef<string | null>(null);
  const addField = React.useRef<HTMLButtonElement>(null);
  const [blockedSelection, setBlockedSelection] = React.useState(false);
  const conflict = (settings: Config) =>
    (settings.minSelections ?? 0) > 1 && !!settings.exclusiveOptionIds?.length;
  const patch = (next: Partial<Config>) => {
    const updated = { ...config, ...next };
    if ("minSelections" in next || "exclusiveOptionIds" in next) {
      const removing = (updated.exclusiveOptionIds?.length ?? 0) < (config.exclusiveOptionIds?.length ?? 0);
      if (!removing && conflict(updated)) {
        setBlockedSelection(true);
        return;
      }
      setBlockedSelection(false);
    }
    onChange({ ...q, config: updated });
  };
  if (mode === "logic") return <RuleSettings question={q} questions={questions} patch={patch} />;
  const choices = surveyChoices(q);
  const hasChoices = [
    "single",
    "multi",
    "dropdown",
    "image_single",
    "image_multi",
    "scale",
    "matrix_single",
    "matrix_multi",
    "matrix_scale",
    "matrix_dropdown",
    "ranking",
    "allocation",
  ].includes(q.type);
  const showContent = mode !== "advanced";
  const showAdvanced = mode === "all" || (mode === "advanced" && (
    hasChoices || ["short", "open", "multiple_text", "matrix_input", "number", "rating", "nps", "slider", "file"].includes(q.type)
  ));
  const stableOptionIds = choices.map(choice => choice.id);
  function options(labels: string[], ids: string[]) {
    onChange({
      ...q,
      options: labels,
      config: {
        ...config,
        optionIds: ids,
        jumpTo: config.jumpTo?.filter(rule => ids.includes(rule.optionId)),
        exclusiveOptionIds: config.exclusiveOptionIds?.filter((id) =>
          ids.includes(id),
        ),
        images: config.images
          ? Object.fromEntries(
              Object.entries(config.images).filter(([id]) => ids.includes(id)),
            )
          : undefined,
      },
    });
  }
  const numeric = (
    key:
      | "min"
      | "max"
      | "step"
      | "minLength"
      | "maxLength"
      | "minSelections"
      | "maxSelections"
      | "total"
      | "maxFiles"
      | "maxFileBytes",
    label: string,
  ) => (
    <label key={key} className="text-12">
      {label}
      <Input
        type="number"
        aria-label={label}
        value={config[key] ?? ""}
        onChange={(event) =>
          patch({
            [key]:
              event.target.value === ""
                ? undefined
                : Number(event.target.value),
          })
        }
      />
    </label>
  );
  function atLimit(key: keyof typeof labelLimits) {
    const max = labelLimits[key].count;
    const size = key === "choices" ? q.options.length : (config[key]?.length ?? 0);
    return max !== undefined && size >= max;
  }
  const limitNotice = (key: keyof typeof labelLimits) => atLimit(key) && (
    <span role="status" className="text-12 text-warning">
      {en ? `Limit of ${labelLimits[key].count} reached` : `已达 ${labelLimits[key].count} 项上限`}
    </span>
  );
  const fields = (key: "rows" | "fields", title: string) => (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="mr-auto text-13 font-medium">{title}</h3>
        {(config[key]?.length ?? 0) > 1 && [true, false].map(required => (
          <Button type="button" key={String(required)} variant="ghost" size="sm"
            disabled={config[key]!.every(field => (field.required ?? q.required) === required)}
            onClick={() => patch({ [key]: config[key]!.map(field => ({ ...field, required })) })}>
            {required ? (en ? "Require all" : "全部必填") : (en ? "Make all optional" : "全部选填")}
          </Button>
        ))}
      </div>
      {(config[key] ?? []).map((field, index) => (
        <div key={field.id} className="flex flex-wrap gap-2">
          <Input
            ref={input => {
              if (input && focusField.current === field.id) {
                focusField.current = null;
                input.focus();
                if (newField.current === field.id) {
                  newField.current = null;
                  input.select();
                }
              }
            }}
            className="min-w-0 flex-1"
            aria-label={t("survey.design.fieldNumber", { title, index: index + 1 })}
            value={field.label}
            onChange={(event) =>
              patch({
                [key]: config[key]!.map((item) =>
                  item.id === field.id
                    ? { ...item, label: event.target.value }
                    : item,
                ),
              })
            }
          />
          <label className="flex items-center gap-1 text-12">
            <input
              type="checkbox"
              aria-label={t("survey.design.requireField", { title, index: index + 1, name: field.label })}
              checked={field.required ?? q.required}
              onChange={(event) =>
                patch({
                  [key]: config[key]!.map((item) =>
                    item.id === field.id
                      ? { ...item, required: event.target.checked }
                      : item,
                  ),
                })
              }
            />
            {t("survey.design.rowRequired")}
          </label>
          <Button
            type="button"
            variant="outline"
            aria-label={t("survey.design.deleteField", { title, index: index + 1 })}
            onClick={() => {
              const remaining = config[key]!.filter(item => item.id !== field.id);
              focusField.current = (remaining[index] ?? remaining[index - 1])?.id ?? null;
              patch({ [key]: remaining });
              if (!remaining.length) addField.current?.focus();
            }}
          >
            {t("survey.design.delete")}
          </Button>
        </div>
      ))}
      <Button
        type="button"
        variant="outline"
        ref={addField}
        disabled={atLimit(key)}
        onClick={() => {
          const id = crypto.randomUUID();
          focusField.current = newField.current = id;
          patch({
            [key]: [
              ...(config[key] ?? []),
              {
                id,
                label: unusedLabel(t(key === "rows" ? "survey.design.newRow" : "survey.design.newField"), config[key] ?? []),
                required: q.required,
              },
            ],
          });
        }}
      >
        {t(key === "rows" ? "survey.design.addRow" : "survey.design.addField")}
      </Button>
      {limitNotice(key)}
      <BulkLabels kind={key} existing={(config[key] ?? []).map(field => field.label)}
        onApply={labels => {
          const added = labels.map(label => ({ id: crypto.randomUUID(), label, required: q.required }));
          focusField.current = added[0]?.id ?? null;
          patch({ [key]: [...(config[key] ?? []), ...added] });
        }} />
      <PositionEditor kind={key} labels={(config[key] ?? []).map(field => field.label)}
        onMove={(from, to) => {
          focusField.current = config[key]![from]!.id;
          patch({ [key]: moveEntry(config[key]!, from, to) });
        }} />
    </div>
  );
  return (
    <div className={inline ? "space-y-2" : "space-y-5"}>
      {showContent && <>
      {showDescription && <label className="block text-12">
        {!inline && t("survey.design.description")}
        {inline ? <InlineQuestionText className="min-h-7 text-12 text-muted-foreground" label={t("survey.design.description")} placeholder={t("survey.design.addDescription")} multiline value={config.description ?? ""} onChange={(description) => patch({ description })} /> : <Textarea
          aria-label={t("survey.design.description")}
          placeholder={inline ? t("survey.design.addDescription") : undefined}
          className={inline ? "min-h-8 resize-none border-transparent bg-transparent shadow-none transition-colors hover:border-border focus-visible:border-ring" : undefined}
          value={config.description ?? ""}
          onChange={(event) => patch({ description: event.target.value })}
        />}
      </label>}
      {hasChoices && (
        <div className={inline ? "space-y-1" : "space-y-2"}>
          <h3 className={inline ? "sr-only" : "text-13 font-medium"}>
            {q.type.startsWith("matrix_") ? t("survey.design.matrixOptions") : t("survey.design.options")}
          </h3>
          <div className={inline && config.optionColumns === 2 && ["single", "multi"].includes(q.type)
            ? "grid grid-cols-2 gap-x-4 gap-y-1"
            : "space-y-2"}>
          {choices.map((choice, index) => (
            <div
              ref={element => {
                if (element && focusOption.current === choice.id) {
                  focusOption.current = null;
                  const control = element.querySelector<HTMLElement>("[data-survey-inline-edit], input");
                  control?.focus();
                  if (control instanceof HTMLInputElement) control.select();
                }
              }}
              key={stableOptionIds[index] ?? `${q.id}-opt-${index + 1}`}
              className={inline ? "group/option space-y-1" : "space-y-2 rounded-md border border-border p-2"}
            >
              <div className="flex min-w-0 items-start gap-1">
                {inline && <span aria-hidden="true" className={`mt-2.5 size-4 shrink-0 border border-input ${q.type === "multi" ? "rounded-sm" : "rounded-full"}`} />}
                {inline ? <InlineQuestionText className="min-w-0 flex-1" label={t("survey.design.optionNumber", { index: index + 1 })} editLabel={t("survey.design.editOption", { index: index + 1, label: choice.label })} value={choice.label}
                  onChange={(value) => options(q.options.map((label, i) => i === index ? value : label), stableOptionIds)} /> : <Input
                  aria-label={t("survey.design.optionNumber", { index: index + 1 })}
                  className={inline ? "border-transparent bg-transparent shadow-none transition-colors hover:border-border focus-visible:border-ring" : undefined}
                  value={choice.label}
                  onChange={(event) =>
                    options(
                      q.options.map((label, i) =>
                        i === index ? event.target.value : label,
                      ),
                      stableOptionIds,
                    )
                  }
                />}
                {showTools && <Button
                  type="button" size={inline ? "icon" : "md"}
                  variant={inline ? "ghost" : "outline"}
                  className={inline ? "size-6 shrink-0 self-center [@media(hover:hover)]:invisible transition-colors group-hover/option:visible group-focus-within/option:visible" : undefined}
                  aria-label={t("survey.design.deleteOption", { index: index + 1 })}
                  onClick={() =>
                    options(
                      q.options.filter((_, i) => i !== index),
                      stableOptionIds.filter((_, i) => i !== index),
                    )
                  }
                >
                  {inline ? <X aria-hidden className="size-4" /> : t("survey.design.delete")}
                </Button>}
              </div>
              {q.type.startsWith("image_") && (
                <ImageSettings id={choice.id} config={config} patch={patch} />
              )}
            </div>
          ))}
          </div>
          {showTools && <div className={inline ? "flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1 text-muted-foreground [&>details[open]]:w-full" : "space-y-2"}>
          <Button
            type="button"
            variant={inline ? "ghost" : "outline"}
            className={inline ? "px-1 text-12 text-accent-foreground" : undefined}
            disabled={atLimit("choices")}
            onClick={() => {
              const id = crypto.randomUUID();
              focusOption.current = id;
              options([...q.options, t("survey.design.newOption")], [...stableOptionIds, id]);
            }}
          >
            {inline && <Plus aria-hidden className="size-3.5" />}{t("survey.design.addOption")}
          </Button>
          {limitNotice("choices")}
          <BulkLabels kind="choices" existing={q.options} onApply={(values, append) => {
            if (append) {
              options([...q.options, ...values], [...stableOptionIds, ...values.map(() => crypto.randomUUID())]);
            } else {
              options(values, pastedOptionIds(q, questions, values));
            }
          }} />
          <PositionEditor kind="choices" labels={q.options}
            onMove={(from, to) => options(moveEntry(q.options, from, to), moveEntry(stableOptionIds, from, to))} />
          </div>}
        </div>
      )}
      {q.type.startsWith("matrix_") && fields("rows", t("survey.design.matrixRow"))}
      {["multiple_text", "address"].includes(q.type) &&
        fields("fields", t("survey.design.field"))}
      {q.type === "cascade" && (
        <label className="block text-12">
          {t("survey.design.cascadePathsHint")}
          <Textarea
            aria-label={t("survey.design.cascadePaths")}
            value={(config.cascadePaths ?? [])
              .map((path) => path.join(" / "))
              .join("\n")}
            onChange={(event) =>
              patch({
                cascadePaths: event.target.value
                  .split("\n")
                  .filter(Boolean)
                  .map((path) => path.split("/").map((value) => value.trim())),
              })
            }
          />
        </label>
      )}
      {q.type === "description" && (
        <ImageSettings id="description" config={config} patch={patch} />
      )}
      </>}
      {showAdvanced && <details className="rounded-md border border-border p-3">
        <summary className="cursor-pointer text-13 font-medium">
          {t("survey.design.advanced")}
        </summary>
        <div className="mt-4 space-y-4">
          {hasChoices && (
            <label className="flex items-center gap-2 text-12">
              <input
                type="checkbox"
                checked={config.shuffleOptions ?? false}
                onChange={(event) =>
                  patch({ shuffleOptions: event.target.checked })
                }
              />
              {t("survey.design.shuffleOptions")}
            </label>
          )}
          {[
            "single",
            "multi",
            "dropdown",
            "image_single",
            "image_multi",
          ].includes(q.type) && (
            <label className="flex items-center gap-2 text-12">
              <input
                type="checkbox"
                checked={config.other ?? false}
                onChange={(event) => patch({ other: event.target.checked })}
              />
              {t("survey.design.includeOther")}
            </label>
          )}
          {["multi", "image_multi", "matrix_multi"].includes(q.type) && (
            <>
              <div className="grid gap-3 sm:grid-cols-2">
                {numeric("minSelections", t("survey.design.minSelections"))}
                {numeric("maxSelections", t("survey.design.maxSelections"))}
              </div>
              {(blockedSelection || conflict(config)) && (
                <div role="alert" className="space-y-2 rounded-control bg-muted p-2 text-12">
                  <p>{t("survey.design.exclusiveConflict")}</p>
                  {(config.minSelections ?? 0) > 1 && <Button type="button" variant="outline" size="sm"
                    onClick={() => patch({minSelections: 1})}>{t("survey.design.repairExclusive")}</Button>}
                </div>
              )}
              <fieldset>
                <legend className="text-12">{t("survey.design.exclusiveOptions")}</legend>
                {choices.map((choice) => (
                  <label
                    key={choice.id}
                    className="mr-3 inline-flex max-w-full items-center gap-1 break-all text-12"
                  >
                    <input
                      type="checkbox"
                      checked={
                        config.exclusiveOptionIds?.includes(choice.id) ?? false
                      }
                      onChange={(event) =>
                        patch({
                          exclusiveOptionIds: event.target.checked
                            ? [...(config.exclusiveOptionIds ?? []), choice.id]
                            : config.exclusiveOptionIds?.filter(
                                (id) => id !== choice.id,
                              ),
                        })
                      }
                    />
                    {choice.label}
                  </label>
                ))}
              </fieldset>
            </>
          )}
          {["short", "open", "multiple_text", "matrix_input"].includes(
            q.type,
          ) && (
            <div className="grid gap-3 sm:grid-cols-2">
              {numeric("minLength", t("survey.design.minLength"))}
              {numeric("maxLength", t("survey.design.maxLength"))}
            </div>
          )}
          {["number", "rating", "slider", "allocation"].includes(q.type) && (
            <div className="grid gap-3 sm:grid-cols-2">
              {numeric("min", t("survey.design.minimum"))}
              {numeric("max", t("survey.design.maximum"))}
              {numeric("step", t("survey.design.step"))}
              <label className="text-12">
                {t("survey.design.unit")}
                <Input
                  aria-label={t("survey.design.unit")}
                  value={config.unit ?? ""}
                  onChange={(event) => patch({ unit: event.target.value })}
                />
              </label>
            </div>
          )}
          {q.type === "allocation" && numeric("total", t("survey.design.allocationTotal"))}
          {["scale", "rating", "nps", "slider", "matrix_scale"].includes(
            q.type,
          ) && (
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-12">
                {t("survey.design.lowLabel")}
                <Input
                  aria-label={t("survey.design.lowLabel")}
                  value={config.lowLabel ?? ""}
                  onChange={(event) => patch({ lowLabel: event.target.value })}
                />
              </label>
              <label className="text-12">
                {t("survey.design.highLabel")}
                <Input
                  aria-label={t("survey.design.highLabel")}
                  value={config.highLabel ?? ""}
                  onChange={(event) => patch({ highLabel: event.target.value })}
                />
              </label>
            </div>
          )}
          {q.type === "file" && (
            <div className="grid gap-3 sm:grid-cols-2">
              {numeric("maxFiles", t("survey.design.maxFiles"))}
              {numeric("maxFileBytes", t("survey.design.maxFileBytes"))}
              <fieldset>
                <legend className="text-12">{t("survey.design.fileFormats")}</legend>
                {SURVEY_UPLOAD_ALLOWED_EXTENSIONS.map((extension) => (
                  <label
                    key={extension}
                    className="mr-2 inline-flex items-center gap-1 text-12"
                  >
                    <input
                      type="checkbox"
                      checked={
                        config.allowedExtensions?.includes(extension) ?? false
                      }
                      onChange={(event) =>
                        patch({
                          allowedExtensions: event.target.checked
                            ? [...(config.allowedExtensions ?? []), extension]
                            : config.allowedExtensions?.filter(
                                (value) => value !== extension,
                              ),
                        })
                      }
                    />
                    {extension}
                  </label>
                ))}
              </fieldset>
            </div>
          )}
          {mode === "all" && <RuleSettings question={q} questions={questions} patch={patch} />}
        </div>
      </details>}
    </div>
  );
}
function ImageSettings({
  id,
  config,
  patch,
}: {
  id: string;
  config: Config;
  patch: (config: Partial<Config>) => void;
}) {
  const { t } = useI18n();
  const image = config.images?.[id] ?? { url: "", alt: "" };
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      <label className="text-12">
        {t("survey.design.imageUrl")}
        <Input
          aria-label={t("survey.design.imageUrlId", { id })}
          value={image.url}
          onChange={(event) =>
            patch({
              images: {
                ...config.images,
                [id]: { ...image, url: event.target.value },
              },
            })
          }
        />
      </label>
      <label className="text-12">
        {t("survey.design.imageAlt")}
        <Input
          aria-label={t("survey.design.imageAltId", { id })}
          value={image.alt}
          onChange={(event) =>
            patch({
              images: {
                ...config.images,
                [id]: { ...image, alt: event.target.value },
              },
            })
          }
        />
      </label>
    </div>
  );
}
function RuleSettings({
  question: q,
  questions,
  patch,
}: {
  question: SurveyWorkflowQuestion;
  questions: SurveyWorkflowQuestion[];
  patch: (config: Partial<Config>) => void;
}) {
  const { t, locale } = useI18n();
  const config = q.config ?? {},
    index = questions.findIndex((item) => item.id === q.id),
    previous = questions
      .slice(0, index)
      .filter(canTriggerSurveyCondition),
    following = questions.slice(index + 1);
  const choices = surveyChoices(q);
  const available = choices.filter(choice => !config.jumpTo?.some(rule => rule.optionId === choice.id));
  const selectClass =
    "min-w-0 max-w-full rounded-md border border-border bg-background p-2 text-12";
  const defaultRule = (trigger: SurveyWorkflowQuestion) => ({
    questionId: trigger.id,
    operator: ["multi", "image_multi", "ranking"].includes(trigger.type) ? "includes" as const : "equals" as const,
    value: surveyChoices(trigger)[0]?.id ?? "",
  });
  return (
    <div className="space-y-4">
      <h3 className="text-13 font-medium">{t("survey.design.conditions")}</h3>
      {(config.visibleWhen ?? []).map((rule, index) => {
        const trigger = previous.find(item => item.id === rule.questionId);
        const answers = trigger ? surveyChoices(trigger) : [];
        if (trigger?.config?.other) answers.push({ id: SURVEY_OTHER_OPTION_ID, label: t("survey.design.other") });
        const selected = answers.find(item => item.id === rule.value || item.label === rule.value);
        const updateAnswer = (value: string) => patch({
          visibleWhen: config.visibleWhen!.map((item, i) => i === index ? { ...item, value } : item),
        });
        return (
        <div key={index} className="grid min-w-0 grid-cols-1 gap-2 rounded-lg border border-border bg-muted/30 p-3">
          <select
            aria-label={t("survey.design.conditionQuestion", { index: index + 1 })}
            className={selectClass}
            value={rule.questionId}
            onChange={(event) => {
              const trigger = previous.find(question => question.id === event.target.value);
              if (trigger) patch({
                visibleWhen: config.visibleWhen!.map((item, i) => i === index
                  ? { ...defaultRule(trigger), operator: item.operator }
                  : item),
              });
            }}
          >
            {previous.map((item) => (
              <option key={item.id} value={item.id}>
                {item.order}. {item.title}
              </option>
            ))}
          </select>
          <select
            aria-label={t("survey.design.conditionOperator", { index: index + 1 })}
            className={selectClass}
            value={rule.operator}
            onChange={(event) =>
              patch({
                visibleWhen: config.visibleWhen!.map((item, i) =>
                  i === index
                    ? {
                        ...item,
                        operator: event.target.value as typeof item.operator,
                      }
                    : item,
                ),
              })
            }
          >
            <option value="equals">{t("survey.design.equals")}</option>
            <option value="notEquals">{t("survey.design.notEquals")}</option>
            <option value="includes">{t("survey.design.includes")}</option>
          </select>
          {answers.length > 0 && (
            <select className={selectClass} value={selected?.id ?? ""}
              aria-label={t("survey.design.pickCondition", {index:index + 1})}
              onChange={event => updateAnswer(event.target.value)}>
              {!selected && <option value="" disabled>{t("survey.design.pickValidOption")}</option>}
              {answers.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
            </select>
          )}
          <label className="grid w-full min-w-0 gap-1 text-12 text-muted-foreground">
            {answers.length > 0 && t("survey.design.conditionAnswerHint")}
            <Input
              aria-label={t("survey.design.conditionAnswer", { index: index + 1 })}
              value={rule.value}
              onChange={event => updateAnswer(event.target.value)}
            />
          </label>
          <Button
            type="button"
            variant="outline"
            onClick={() =>
              patch({
                visibleWhen: config.visibleWhen!.filter((_, i) => i !== index),
              })
            }
          >
            {t("survey.design.deleteCondition")}
          </Button>
        </div>
        );
      })}
      {!previous.length && <p className="text-12 text-muted-foreground">
        {locale === "en" ? "No previous question can trigger a condition." : "前面还没有可用作显示条件的题目。"}
      </p>}
      <Button
        type="button"
        variant="outline"
        disabled={!previous.length}
        onClick={() =>
          patch({
            visibleWhen: [
              ...(config.visibleWhen ?? []),
              defaultRule(previous[0]!),
            ],
          })
        }
      >
        {t("survey.design.addCondition")}
      </Button>
      {!!q.options.length && (
        <>
          <h3 className="text-13 font-medium">{t("survey.design.jumps")}</h3>
          {["multi", "image_multi", "ranking"].includes(q.type) && (config.jumpTo?.length ?? 0) > 1 && (
            <div className="rounded-control bg-muted/50 p-2 text-12">
              <p className="text-muted-foreground">{t("survey.design.jumpPriority")}</p>
              <PositionEditor kind="jumps" labels={config.jumpTo!.map(rule => {
                const choice = choices.find(item => item.id === rule.optionId);
                const target = following.find(item => item.id === rule.targetId);
                return `${choice?.label ?? rule.optionId} → ${target?.order ?? ""}. ${target?.title ?? rule.targetId}`;
              })} onMove={(from, to) => patch({ jumpTo: moveEntry(config.jumpTo!, from, to) })} />
            </div>
          )}
          {(config.jumpTo ?? []).map((rule, index) => (
            <div key={index} className="grid min-w-0 grid-cols-1 gap-2 rounded-lg border border-border bg-muted/30 p-3">
              <span className="text-12 font-medium">{locale === "en" ? "If selected" : "如果选择"}</span>
              <select
                aria-label={t("survey.design.jumpOption", { index: index + 1 })}
                className={selectClass}
                value={rule.optionId}
                onChange={(event) =>
                  patch({
                    jumpTo: config.jumpTo!.map((item, i) =>
                      i === index
                        ? { ...item, optionId: event.target.value }
                        : item,
                    ),
                  })
                }
              >
                {choices.map((item) => (
                  <option key={item.id} value={item.id} disabled={item.id !== rule.optionId && !available.includes(item)}>
                    {item.label}
                  </option>
                ))}
              </select>
              <span className="text-12 font-medium">{locale === "en" ? "Jump to" : "跳转至"}</span>
              <select
                aria-label={t("survey.design.jumpTarget", { index: index + 1 })}
                className={selectClass}
                value={rule.targetId}
                onChange={(event) =>
                  patch({
                    jumpTo: config.jumpTo!.map((item, i) =>
                      i === index
                        ? { ...item, targetId: event.target.value }
                        : item,
                    ),
                  })
                }
              >
                {following.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.order}. {item.title}
                  </option>
                ))}
              </select>
              <Button
                type="button"
                variant="outline"
                onClick={() =>
                  patch({
                    jumpTo: config.jumpTo!.filter((_, i) => i !== index),
                  })
                }
              >
                {t("survey.design.deleteJump")}
              </Button>
            </div>
          ))}
          {!following.length && <p className="text-12 text-muted-foreground">
            {locale === "en" ? "Add a later question to create a jump." : "添加后续题目后，可设置跳转目标。"}
          </p>}
          <Button
            type="button"
            variant="outline"
            disabled={!following.length || !available.length}
            onClick={() =>
              patch({
                jumpTo: [
                  ...(config.jumpTo ?? []),
                  {
                    optionId: available[0]!.id,
                    targetId: following[0]!.id,
                  },
                ],
              })
            }
          >
            {t("survey.design.addJump")}
          </Button>
        </>
      )}
    </div>
  );
}
