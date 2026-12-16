"use client";
import { useI18n } from "@/lib/i18n/provider";
import { isLocale } from "@/lib/i18n/locale";
import { cn } from "@/lib/utils";

export function LanguageSwitcher({ className }: { className?: string }) {
  const { locale, setLocale, t } = useI18n();
  return (
    <select
      aria-label={t("common.language")}
      value={locale}
      data-testid="language-switcher"
      onChange={(event) => {
        if (isLocale(event.target.value)) setLocale(event.target.value);
      }}
      className={cn(
        "max-w-full rounded-control border border-border bg-card px-2 py-1 text-12 text-card-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        className,
      )}
    >
      <option value="zh-CN" lang="zh-CN">简体中文</option>
      <option value="en" lang="en">English</option>
    </select>
  );
}

export function QuickLanguageToggle({
  testId = "rail-language-toggle",
  compact = false,
  className,
}: {
  testId?: string;
  compact?: boolean;
  className?: string;
}) {
  const { locale, setLocale, t } = useI18n();
  const nextLocale = locale === "en" ? "zh-CN" : "en";
  const label = locale === "en" ? "中文" : "EN";
  const ariaLabel = t("shell.languageToggle.ariaLabel");

  return (
    <button
      type="button"
      data-testid={testId}
      aria-label={ariaLabel}
      title={ariaLabel}
      lang={nextLocale}
      onClick={() => setLocale(nextLocale)}
      className={cn(
        compact
          ? "mt-1 flex min-h-7 w-9 shrink-0 items-center justify-center rounded-control border border-border bg-card px-1.5 py-0.5 text-10 font-semibold text-muted-foreground transition-colors duration-fast hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          : "inline-flex shrink-0 items-center justify-center rounded-control border border-border bg-card px-2 py-0.5 text-11 font-semibold text-foreground transition-colors duration-fast hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        className,
      )}
    >
      {label}
    </button>
  );
}
