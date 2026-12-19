import { SURVEY_REPORT_SHARE_MIN_SAMPLE as minimum } from "@repo/contracts/survey-report";
import type { Measure } from "./analysis";

export function FocusCoverage({ item, valid, en }: { item: Measure; valid: number; en: boolean }) {
  if (item.base < minimum || !valid) return null;
  const coverage = ((item.base / valid) * 100).toFixed(1) + "%";
  const skipped = valid - item.visible;
  const unresolved = item.visible - item.base;
  const method = item.options.length
    ? item.multiple
      ? en ? "Multiple selections may total more than 100%." : "按作答人数计算多选比例，合计可能超过 100%。"
      : en ? "Compare the distribution of choices." : "比较各选项的选择比例。"
    : item.score
      ? en ? `Quantitative summary · ${item.score}` : `量化统计 · ${item.score}`
      : en ? "Coverage only. Answer text is excluded." : "仅统计作答覆盖情况，不解读回答原文。";
  return (
    <div className="space-y-1 text-12 leading-5 text-muted-foreground" aria-live="polite">
      <p className="tabular-nums">{en
        ? `Valid answers ${item.base} of ${valid} valid responses (${coverage}) · Skipped by logic ${skipped} · Shown without a valid answer ${unresolved}`
        : `有效作答覆盖率 ${coverage}（${item.base} / ${valid} 份有效答卷）· 逻辑跳过 ${skipped} · 展示未有效作答 ${unresolved}`}</p>
      <p>{method} {en
        ? `Focus questions need at least ${minimum} valid answers.`
        : `重点题需至少 ${minimum} 份有效作答。`}</p>
    </div>
  );
}
