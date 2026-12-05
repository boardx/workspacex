"use client";
import { canonicalBlueprintCopy, localizeBlueprintCopy } from "@/lib/i18n/blueprint-copy";

import { useI18n } from "@/lib/i18n/provider";

import * as React from "react";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { SKILLS } from "@/lib/mock/skill";
import type { FacetSaveFn } from "./facet-content-editor";

/**
 * 「Skill 绑定」结构化编辑器（第 2 项，分组四）——替换该项此前的 `FacetTextEditor`。
 *
 * ⚠ 逐项对照 `apps/web/components/tpl/designer-panels.tsx` 的 `SkillPanel` 与
 * `apps/web/lib/mock/tpl.ts` 的 `SKILL_PANEL`：
 * - 每行是「绑在哪个环节 + Skill 名 + 一句说明」，Skill **绑在环节上而不是绑在人上**
 *   （原型 intro 逐字如此），因此 `seg` 是每行的第一个字段。
 * - `degraded`（组织层已降级）**不是蓝本可编辑的字段**——它是组织层 Skill 治理的
 *   投影（某个 Skill 满意度跌破阈值被组织降级），蓝本编辑器只能如实显示、不能
 *   在这里"改成没降级"。因此本编辑器把它渲染成只读徽标 + 顶部的阻断发布警告条，
 *   与原型的 `degradeWarning` 语义一致；用户能做的是解绑或换一个 Skill。
 * - 顶部警告条只在真的存在降级绑定时出现——原型是硬编码一条文案，这里改成按
 *   实际数据条件渲染，这不是"自行设计"，而是把原型的静态示意接上真实数据。
 *
 * ⚠ 2026-08-19（完整差距审计发现）：`SKILL_PANEL.genericNote`（"其余 4 个为全程
 * 可用的通用 skill"）此前整句没有渲染——原型把它放在列表下方、"＋ 绑定 Skill"
 * 按钮上方，作为固定说明；本编辑器现在原样渲染在同一位置。它是静态说明文字，
 * 不是可编辑字段（原型也没给它配控件）。
 */

export interface SkillBindingDraft {
  readonly seg: string;
  readonly name: string;
  readonly desc: string;
  /** 组织层治理结果的投影，蓝本侧只读——见文件头注。 */
  readonly degraded: boolean;
}

export interface SkillContentValue {
  readonly skills: readonly SkillBindingDraft[];
}

export const GENERIC_NOTE = "其余 4 个为全程可用的通用 skill";

/**
 * 「从已有 Skill 选择」下拉的选项来源——`lib/mock/skill.ts` 的 `SKILLS`
 * （Skill 库原型的真实清单，语义上最贴近"组织里已存在、可被蓝本绑定的 Skill"）。
 * 仍保留"自定义…"选项，手填不受限制。
 */
const CUSTOM_SKILL_OPTION = "__custom__";
const AVAILABLE_SKILL_OPTIONS = [
  ...SKILLS.map((s) => ({ value: s.name, label: s.name })),
  { value: CUSTOM_SKILL_OPTION, label: canonicalBlueprintCopy("blueprintFlow.customOptionEllipsis") },
];

function emptyBinding(): SkillBindingDraft {
  return { seg: "", name: "", desc: "", degraded: false };
}

function emptyValue(): SkillContentValue {
  return { skills: [] };
}

export function parseSkillContent(content: string): SkillContentValue {
  if (content.trim() === "") return emptyValue();
  try {
    const parsed: unknown = JSON.parse(content);
    if (typeof parsed !== "object" || parsed === null) return emptyValue();
    const p = parsed as Partial<SkillContentValue>;
    if (!Array.isArray(p.skills)) return emptyValue();
    return {
      skills: p.skills.map((s: Partial<SkillBindingDraft>) => ({
        seg: typeof s?.seg === "string" ? s.seg : "",
        name: typeof s?.name === "string" ? s.name : "",
        desc: typeof s?.desc === "string" ? s.desc : "",
        degraded: typeof s?.degraded === "boolean" ? s.degraded : false,
      })),
    };
  } catch {
    return emptyValue();
  }
}

export function serializeSkillContent(value: SkillContentValue): string {
  return value.skills.length === 0 ? "" : JSON.stringify(value);
}

export function SkillPanelEditor({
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

  const [value, setValue] = React.useState<SkillContentValue>(() => parseSkillContent(content));
  const [revision, setRevision] = React.useState(itemRevision);
  const [status, setStatus] = React.useState<"idle" | "saving" | "saved" | "error">("idle");
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    setValue(parseSkillContent(content));
    setRevision(itemRevision);
    setStatus("idle");
    setError(null);
  }, [designFacetKey, content, itemRevision]);

  async function persist(next: SkillContentValue): Promise<void> {
    setStatus("saving");
    setError(null);
    try {
      const out = await onSave(designFacetKey, serializeSkillContent(next), revision);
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

  function addBinding(): void {
    const next = { skills: [...value.skills, emptyBinding()] };
    setValue(next);
    void persist(next);
  }

  function removeBinding(index: number): void {
    const next = { skills: value.skills.filter((_, i) => i !== index) };
    setValue(next);
    void persist(next);
  }

  function updateBinding(index: number, patch: Partial<SkillBindingDraft>): void {
    setValue((v) => ({ skills: v.skills.map((s, i) => (i === index ? { ...s, ...patch } : s)) }));
  }

  function commitBinding(index: number, patch: Partial<SkillBindingDraft>): void {
    const next = { skills: value.skills.map((s, i) => (i === index ? { ...s, ...patch } : s)) };
    setValue(next);
    void persist(next);
  }

  const degradedList = value.skills.filter((s) => s.degraded);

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

      {degradedList.length > 0 && (
        <div
          className="mb-3 flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/5 p-2.5"
          data-testid="bp-skill-degrade-warning"
        >
          <span aria-hidden className="mt-0.5 shrink-0 text-destructive">
            ⚠
          </span>
          <p className="text-11 leading-relaxed text-destructive">
            {degradedList.length}{blueprintI18n("blueprintFlow.skillsHaveBeenDowngradedAtOrganizationLevel")}{degradedList.map((s) => `「${s.name}」`).join("、")}{blueprintI18n("blueprintFlow.replaceOrUnbindThemBeforePublicationOrTheirSegmentsWill")}</p>
        </div>
      )}

      <div className="mb-4 rounded-lg border border-border p-4" data-testid="bp-skill-list">
        <h3 className="mb-2 text-13 font-semibold">{blueprintI18n("blueprintFlow.boundSkills")}{value.skills.length}{blueprintI18n("blueprintFlow.grayIndicatesDowngradedOrganizationAssetsThatNeedReplacement")}</h3>
        {value.skills.length === 0 ? (
          <p className="text-11 text-muted-foreground" data-testid="bp-skill-empty">{blueprintI18n("blueprintFlow.noBoundSkillsYetSelectBindSkillToAddOne")}</p>
        ) : (
          <ul className="flex flex-col divide-y divide-border rounded-md border border-border">
            {value.skills.map((s, i) => (
              <li
                key={i}
                className={s.degraded ? "flex flex-col gap-1 bg-muted/40 p-2.5" : "flex flex-col gap-1 p-2.5"}
                data-testid={`bp-skill-row-${i}`}
              >
                <div className="flex items-center gap-1.5">
                  <Input
                    type="text"
                    className="w-14 shrink-0 text-center text-11"
                    value={s.seg}
                    onChange={(e) => updateBinding(i, { seg: e.target.value })}
                    onBlur={() => void persist(value)}
                    placeholder="03"
                    aria-label={blueprintI18n("blueprintFlow.boundSegment")}
                    data-testid={`bp-skill-seg-${i}`}
                  />
                  <Input
                    type="text"
                    className={
                      s.degraded
                        ? "flex-1 text-12 font-medium text-muted-foreground"
                        : "flex-1 text-12 font-medium"
                    }
                    value={s.name}
                    onChange={(e) => updateBinding(i, { name: e.target.value })}
                    onBlur={() => void persist(value)}
                    placeholder={blueprintI18n("blueprintFlow.skillNameEGVoiceToStickyNotes")}
                    data-testid={`bp-skill-name-${i}`}
                  />
                  <Select
                    options={AVAILABLE_SKILL_OPTIONS.map((option) => ({ ...option, label: option.value === CUSTOM_SKILL_OPTION ? blueprintI18n("blueprintFlow.customOptionEllipsis") : option.label }))}
                    value={SKILLS.some((sk) => sk.name === s.name) ? s.name : undefined}
                    onValueChange={(v) => {
                      if (v === CUSTOM_SKILL_OPTION) return; // 选“自定义…”：不改名字，让用户手填输入框
                      commitBinding(i, { name: v });
                    }}
                    placeholder={blueprintI18n("blueprintFlow.selectAnExistingSkill")}
                    className="h-7 w-36 shrink-0 text-11"
                    data-testid={`bp-skill-pick-${i}`}
                  />
                  {s.degraded && (
                    <span
                      className="shrink-0 rounded border border-destructive/40 px-1.5 py-0.5 text-10 text-destructive"
                      data-testid={`bp-skill-degraded-${i}`}
                    >{blueprintI18n("blueprintFlow.downgradedReplacementNeeded")}</span>
                  )}
                  <button
                    type="button"
                    onClick={() => removeBinding(i)}
                    className="shrink-0 rounded border border-border px-1 text-11 text-destructive"
                    aria-label={blueprintI18n("blueprintFlow.unbindSkill")}
                    data-testid={`bp-skill-remove-${i}`}
                  >
                    ✕
                  </button>
                </div>
                <Input
                  type="text"
                  className="w-full border-dashed text-11 text-muted-foreground"
                  value={s.desc}
                  onChange={(e) => updateBinding(i, { desc: e.target.value })}
                  onBlur={() => void persist(value)}
                  placeholder={blueprintI18n("blueprintFlow.shortDescriptionEGSpeechBecomesStickyNotesInThe")}
                  data-testid={`bp-skill-desc-${i}`}
                />
              </li>
            ))}
          </ul>
        )}
        <p className="mt-2 text-11 text-muted-foreground" data-testid="bp-skill-generic-note">
          {localizeBlueprintCopy(blueprintI18n, GENERIC_NOTE)}
        </p>
        <button
          type="button"
          onClick={addBinding}
          className="mt-2 rounded-md border border-border px-2 py-1 text-11 transition-colors hover:bg-muted"
          data-testid="bp-skill-add"
        >{blueprintI18n("blueprintFlow.bindSkill")}</button>
      </div>

      {error !== null && (
        <p role="alert" className="text-11 text-destructive" data-testid={`bp-facet-error-${designFacetKey}`}>
          {localizeBlueprintCopy(blueprintI18n, error)}
        </p>
      )}
    </div>
  );
}
