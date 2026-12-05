"use client";
import { canonicalBlueprintCopy, localizeBlueprintCopy } from "@/lib/i18n/blueprint-copy";

import { useI18n } from "@/lib/i18n/provider";

import * as React from "react";
import { Input } from "@/components/ui/input";
import type { FacetSaveFn } from "./facet-content-editor";

/**
 * 「会前任务」结构化编辑器（第 3 项，分组二）——`design-deltas/
 * blueprint-design-facet-panels/contract.md` 的 `PreTaskContent` 字段提议
 * 落地成真实可编辑表单，替换该项此前统一使用的 `FacetTextEditor` 自由文本框。
 *
 * ⚠ 逐项对照 `apps/web/components/tpl/designer-panels.tsx` 的 `HomeworkPanel`
 * 与 `apps/web/lib/mock/tpl.ts` 的 `HOMEWORK_PANEL`：
 * - 任务卡片（`tasks[]{title,seg,forWhom,ifNot,due}`）可增删改。
 * - 「挂到具体环节」（`seg`）与「不做会怎样」（`ifNot`）是原型明确的**硬约束
 *   字段**（intro 逐字写着"每项任务必须挂到具体环节，并写清「不做会怎样」。
 *   挂不上环节的任务就是无意义的作业"），因此界面上给它们明确的必填提示——
 *   但**不做前端阻断**：这一层校验属于套用/发布时的门控，不是编辑器该拦的，
 *   编辑器只如实提示（同 F193 起「面板只负责真实读写」的既有边界）。
 * - `forWhom` 原型只有「全体」「仅组长」两种，做成单选而不是自由文本。
 * - 催办规则（`reminderRule`）在原型里是一张 AI 说明卡片，不是可编辑字段。
 */

export const PRE_TASK_AUDIENCES = ["全体", "仅组长"] as const;
export type PreTaskAudience = (typeof PRE_TASK_AUDIENCES)[number];

const REMINDER_RULE =
  "催办由 AI 做，不由引导师做：截止前 24h 未提交自动发个性化提醒（提到他本人在问卷里写的那条）；仍未提交则在概览的就绪检查里标红。";

export interface PreTaskDraft {
  readonly title: string;
  readonly seg: string;
  readonly forWhom: PreTaskAudience;
  readonly ifNot: string;
  readonly due: string;
}

export interface PreTaskContentValue {
  readonly tasks: readonly PreTaskDraft[];
}

function emptyTask(): PreTaskDraft {
  return { title: "", seg: "", forWhom: "全体", ifNot: "", due: "" };
}

function emptyValue(): PreTaskContentValue {
  return { tasks: [] };
}

export function parsePreTaskContent(content: string): PreTaskContentValue {
  if (content.trim() === "") return emptyValue();
  try {
    const parsed: unknown = JSON.parse(content);
    if (typeof parsed !== "object" || parsed === null) return emptyValue();
    const p = parsed as Partial<PreTaskContentValue>;
    if (!Array.isArray(p.tasks)) return emptyValue();
    return {
      tasks: p.tasks.map((t: Partial<PreTaskDraft>) => ({
        title: typeof t?.title === "string" ? t.title : "",
        seg: typeof t?.seg === "string" ? t.seg : "",
        forWhom: PRE_TASK_AUDIENCES.includes(t?.forWhom as never) ? (t.forWhom as PreTaskAudience) : "全体",
        ifNot: typeof t?.ifNot === "string" ? t.ifNot : "",
        due: typeof t?.due === "string" ? t.due : "",
      })),
    };
  } catch {
    return emptyValue();
  }
}

export function serializePreTaskContent(value: PreTaskContentValue): string {
  return value.tasks.length === 0 ? "" : JSON.stringify(value);
}

export function PreTasksPanelEditor({
  designFacetKey,
  content,
  itemRevision,
  onSave,
}: {
  readonly designFacetKey: string;
  readonly content: string;
  readonly itemRevision: string;
  readonly onSave: FacetSaveFn;
}) {
 const { t: blueprintI18n } = useI18n();

  const [value, setValue] = React.useState<PreTaskContentValue>(() => parsePreTaskContent(content));
  const [revision, setRevision] = React.useState(itemRevision);
  const [status, setStatus] = React.useState<"idle" | "saving" | "saved" | "error">("idle");
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    setValue(parsePreTaskContent(content));
    setRevision(itemRevision);
    setStatus("idle");
    setError(null);
  }, [designFacetKey, content, itemRevision]);

  async function persist(next: PreTaskContentValue): Promise<void> {
    setStatus("saving");
    setError(null);
    try {
      const out = await onSave(designFacetKey, serializePreTaskContent(next), revision);
      setRevision(out.itemRevision);
      setStatus("saved");
    } catch (e) {
      setStatus("error");
      const reasonCode = (e as { reasonCode?: unknown } | null)?.reasonCode;
      setError(
        reasonCode === "VERSION_CHANGED"
          ? canonicalBlueprintCopy("blueprintFlow.thisItemWasChangedElsewhereYourInputWasNotSaved")
          : e instanceof Error
            ? e.message
            : canonicalBlueprintCopy("blueprintFlow.saveFailedTryAgain"),
      );
    }
  }

  function addTask(): void {
    const next = { tasks: [...value.tasks, emptyTask()] };
    setValue(next);
    void persist(next);
  }

  function removeTask(index: number): void {
    const next = { tasks: value.tasks.filter((_, i) => i !== index) };
    setValue(next);
    void persist(next);
  }

  function updateTask(index: number, patch: Partial<PreTaskDraft>): void {
    setValue((v) => ({ tasks: v.tasks.map((t, i) => (i === index ? { ...t, ...patch } : t)) }));
  }

  function setAudience(index: number, audience: PreTaskAudience): void {
    const next = { tasks: value.tasks.map((t, i) => (i === index ? { ...t, forWhom: audience } : t)) };
    setValue(next);
    void persist(next);
  }

  return (
    <div data-testid={`bp-facet-editor-${designFacetKey}`}>
      <div className="mb-2 flex items-center gap-1.5">
        {status !== "idle" && (
          <span className={status === "error" ? "text-11 text-destructive" : "text-11 text-muted-foreground"} data-testid="bp-facet-save-status">
            {status === "saving" ? blueprintI18n("chatInteractions.saving") : status === "saved" ? blueprintI18n("blueprintFlow.savedNotice") : blueprintI18n("profile.saveError")}
          </span>
        )}
        <button data-confirm-action=""
          type="button"
          onClick={() => void persist(value)}
          disabled={status === "saving"}
          className="rounded-md border border-border px-2 py-1 text-11 transition-colors hover:bg-muted"
          data-testid="bp-facet-save-button"
        >{blueprintI18n("aboutMemory.save")}</button>
      </div>

      <div className="mb-4 rounded-lg border border-border p-4" data-testid="bp-hw-list">
        <h3 className="mb-2 text-13 font-semibold">{blueprintI18n("blueprintFlow.tasks")}</h3>
        {value.tasks.length === 0 ? (
          <p className="text-11 text-muted-foreground" data-testid="bp-hw-empty">{blueprintI18n("blueprintFlow.noPreSessionTasksYetSelectTaskToAddOne")}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {value.tasks.map((t, i) => (
              <li key={i} className="rounded-md border border-border p-2.5" data-testid={`bp-hw-task-${i}`}>
                <div className="mb-1 flex items-center gap-1.5">
                  <Input
                    type="text"
                    className="flex-1 text-12 font-medium"
                    value={t.title}
                    onChange={(e) => updateTask(i, { title: e.target.value })}
                    onBlur={() => void persist(value)}
                    placeholder={blueprintI18n("blueprintFlow.taskTitleEGBring2FailuresYouExperienced")}
                    data-testid={`bp-hw-title-${i}`}
                  />
                  <Input
                    type="text"
                    className="w-24 shrink-0 text-11"
                    value={t.seg}
                    onChange={(e) => updateTask(i, { seg: e.target.value })}
                    onBlur={() => void persist(value)}
                    placeholder={blueprintI18n("blueprintFlow.attachToSegment03")}
                    aria-label={blueprintI18n("blueprintFlow.targetSegmentRequired")}
                    data-testid={`bp-hw-seg-${i}`}
                  />
                  <button
                    type="button"
                    onClick={() => removeTask(i)}
                    className="shrink-0 rounded-md border border-border px-2 py-1 text-11 text-destructive transition-colors hover:bg-muted"
                    data-testid={`bp-hw-remove-${i}`}
                  >{blueprintI18n("adminLimitPolicy.delete")}</button>
                </div>
                <div className="mb-1 flex items-center gap-1.5">
                  {PRE_TASK_AUDIENCES.map((a) => (
                    <button
                      key={a}
                      type="button"
                      onClick={() => setAudience(i, a)}
                      className={
                        t.forWhom === a
                          ? "rounded border border-primary px-1.5 py-0.5 text-11 text-primary transition-colors"
                          : "rounded border border-border px-1.5 py-0.5 text-11 text-muted-foreground transition-colors hover:bg-muted"
                      }
                      data-testid={`bp-hw-audience-${i}-${a}`}
                    >
                      {localizeBlueprintCopy(blueprintI18n, a)}
                    </button>
                  ))}
                </div>
                <Input
                  type="text"
                  className="mb-1 w-full text-11 text-destructive"
                  value={t.ifNot}
                  onChange={(e) => updateTask(i, { ifNot: e.target.value })}
                  onBlur={() => void persist(value)}
                  placeholder={blueprintI18n("blueprintFlow.consequenceOfSkippingRequiredRemoveTasksWithoutAClearConsequence")}
                  data-testid={`bp-hw-ifnot-${i}`}
                />
                <Input
                  type="text"
                  className="w-full border-dashed text-11 text-muted-foreground"
                  value={t.due}
                  onChange={(e) => updateTask(i, { due: e.target.value })}
                  onBlur={() => void persist(value)}
                  placeholder={blueprintI18n("blueprintFlow.deadlineEG2DaysBeforeStartTextOrVoice")}
                  data-testid={`bp-hw-due-${i}`}
                />
              </li>
            ))}
          </ul>
        )}
        <button
          type="button"
          onClick={addTask}
          className="mt-2 rounded-md border border-border px-2 py-1 text-11 transition-colors hover:bg-muted"
          data-testid="bp-hw-add"
        >{blueprintI18n("blueprintFlow.task")}</button>
      </div>

      <div
        className="mb-4 flex items-start gap-2 rounded-md border border-ai-tint bg-ai-tint p-2.5"
        data-testid="bp-hw-reminder"
      >
        <span aria-hidden className="mt-0.5 shrink-0 text-ai-tint-foreground">
          ✨
        </span>
        <div>
          <p className="text-11 font-medium text-ai-tint-foreground">{blueprintI18n("blueprintFlow.aIHandlesReminders")}</p>
          <p className="mt-0.5 text-11 text-muted-foreground">{localizeBlueprintCopy(blueprintI18n, REMINDER_RULE)}</p>
        </div>
      </div>

      {error !== null && (
        <p role="alert" className="text-11 text-destructive" data-testid={`bp-facet-error-${designFacetKey}`}>
          {localizeBlueprintCopy(blueprintI18n, error)}
        </p>
      )}
    </div>
  );
}
