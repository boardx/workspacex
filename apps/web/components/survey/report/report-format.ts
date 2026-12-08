import type { Locale } from "@/lib/i18n/locale";
export const reportNumber = (value: number, locale: Locale = "zh-CN") =>
  new Intl.NumberFormat(locale, value !== 0 && Math.abs(value) < 0.005
    ? { maximumSignificantDigits: 2 } : { maximumFractionDigits: 2 }).format(value);

export const REPORT_COLORS = ["#237c74", "#548bc1", "#b58b46", "#8c78ad", "#ce7663"];

/** Canonical fallback identity; live legends may format its display text. */
export const SURVEY_CHART_DEFAULT_SERIES = "数据";

export function reportFileTitle(title: string): string {
  return title.replace(/[\\/:*?"<>|]/g, "-").replace(/[\r\n]+/g, " ").trim() || "调研报告";
}
