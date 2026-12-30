"use client";
import { useI18n } from "@/lib/i18n/provider";
import { navigationLabel } from "@/lib/i18n/navigation";
import * as React from "react";
import Link from "next/link";
import { ArrowRight, BookOpenCheck, Building2 } from "lucide-react";
import { useOptionalSession } from "@/components/session/session-provider";
import { useOrgAvatarUrl } from "@/components/shell/org-menu";
import { Button } from "@/components/ui/button";
import { apiUrl } from "@/lib/api-client";
import { formatRelativeTime } from "@/lib/home-format";
import { useAuthedImageSrc } from "@/lib/use-authed-image-src";
import { BANNER_PRESET_CATALOG, isValidBannerColor, readableTextOn } from "@/lib/home-config-catalog";
import type { BannerPreset } from "@/lib/live-home-config";
import { cn } from "@/lib/utils";
import type { PrimaryHomeAction } from "./home-primary-work";

/**
 * 组织首页首屏横幅（Refs #8867 / #8871，ANTIGRAVITY-HANDOFF.md §2.1–2.3、§3）：
 * - 首页（`HomeScreen`）与后台配置屏（`/org-admin/home-config`）实时预览共用同一组件；
 * - 背景严格沿用「上传图片 > 有效自定义色 > 预设背景」优先级，图片加载失败自动回落配色；
 * - 仅在默认浅暖预设（无上传图、无自定义色、`ocean`）右侧独立留白栏放置装饰性交汇图形（`brand-crossing.svg`），
 *   与左侧文字分栏排布、永不压字，并通过 `alt=""` + `aria-hidden="true"` 从读屏顺序排除；
 * - 首屏只突出一个有真实去处的主行动点：优先最近更新的进行中研究，否则回退首个已启用快捷入口；
 *   未自定义主题时采用 `action` 玫粉，自定义 `themeColors` 时由 `homeThemeStyle` 局部覆盖，同屏有错误告警时退回深墨中性 `primary`。
 */
export interface HomeBannerProps {
  readonly orgId?: string | null;
  readonly title: string;
  readonly orgTagline?: string | null;
  readonly greeting: string;
  readonly headline: string;
  readonly tagline: string;
  readonly preset: BannerPreset;
  readonly color: string | null;
  readonly imageUrl: string | null;
  readonly primaryAction?: PrimaryHomeAction;
  readonly suppressBrandAction?: boolean;
  readonly hideGreeting?: boolean;
  readonly className?: string;
  readonly showComposer?: boolean;
}

const TEXT_ON_DARK = "rgb(255 255 255)";
const TEXT_ON_LIGHT = "rgb(23 23 26)";

export function HomeBanner({
  orgId,
  title,
  orgTagline,
  greeting,
  headline,
  tagline,
  preset,
  color,
  imageUrl,
  primaryAction,
  suppressBrandAction = false,
  hideGreeting = false,
  className,
}: HomeBannerProps) {
  const { t, locale } = useI18n();
  const session = useOptionalSession();
  const logoUrl = useOrgAvatarUrl(
    orgId ?? session?.identity?.org.id ?? "",
    session?.identity?.org.avatarUrl ?? null,
    session?.identity?.orgRole === "admin",
  );
  const { src: logo } = useAuthedImageSrc(logoUrl ? apiUrl(logoUrl) : null);
  const { src } = useAuthedImageSrc(imageUrl === null ? null : apiUrl(imageUrl));

  const customColor = preset === "custom" && color !== null && isValidBannerColor(color) ? color : null;
  const effectivePreset = preset === "custom" ? "ocean" : preset;
  const presetMeta = BANNER_PRESET_CATALOG[effectivePreset];
  const hasImage = src !== null;
  const isDefaultBrandSurface = !hasImage && customColor === null && effectivePreset === "ocean";
  const isCustomLight = !hasImage && customColor !== null && readableTextOn(customColor) === "dark";
  const isLightSurface = hasImage || isDefaultBrandSurface || isCustomLight;

  let style: React.CSSProperties | undefined;
  let surfaceClass = "bg-brand-surface text-brand-surface-foreground border-border-subtle";

  if (hasImage) {
    surfaceClass = "bg-card text-card-foreground border-border";
  } else if (customColor !== null) {
    style = {
      backgroundColor: customColor,
      color: readableTextOn(customColor) === "light" ? TEXT_ON_DARK : TEXT_ON_LIGHT,
    };
    surfaceClass = isCustomLight ? "border-border" : "border-inverse-foreground/20";
  } else if (!isDefaultBrandSurface) {
    surfaceClass = cn(presetMeta.className, "text-inverse-foreground border-inverse-foreground/15");
  }

  const ctaVariant = suppressBrandAction ? "primary" : "action";
  const ctaRingClass = !isDefaultBrandSurface && !hasImage ? "ring-2 ring-background/85" : undefined;
  const activeResearch = primaryAction?.kind === "research" ? primaryAction : null;
  const activeQuick = primaryAction?.kind === "quick-action" ? primaryAction : null;
  const researchUpdatedLabel = activeResearch
    ? formatRelativeTime(activeResearch.item.updatedAt, Date.now(), locale)
    : null;

  return (
    <section
      aria-label={t("ui.organizationHomeBanner")}
      data-testid="home-banner"
      data-banner-source={hasImage ? "image" : customColor !== null ? "custom" : "preset"}
      data-banner-surface={isLightSurface ? "light" : "dark"}
      style={style}
      className={cn(
        "relative flex min-w-0 overflow-hidden rounded-container border px-6 py-6 shadow-sm transition-colors duration-base sm:px-8 sm:py-8",
        surfaceClass,
        className,
      )}
    >
      {hasImage ? (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element -- 组织后台上传的自定义横幅背景图，配浅色可读遮罩 */}
          <img
            src={src}
            alt=""
            data-testid="home-banner-image"
            className="pointer-events-none absolute inset-0 h-full w-full object-cover object-center"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-gradient-to-r from-background/95 via-background/85 to-background/35"
          />
        </>
      ) : null}

      <div className="relative z-10 flex w-full min-w-0 items-stretch justify-between gap-6">
        <div className="flex min-w-0 flex-1 flex-col justify-between gap-5">
          <div className="flex min-w-0 flex-col gap-3">
            {/* 组织身份行（Logo + 组织名 + 一句话简介；独立渲染时一并承载问候语） */}
            <div className="flex flex-wrap items-center gap-2.5">
              {logo ? (
                /* eslint-disable-next-line @next/next/no-img-element -- 鉴权读取的组织头像 */
                <img
                  src={logo}
                  alt={t("ui.organizationLogo")}
                  className={cn(
                    "size-9 shrink-0 rounded-control bg-card p-1 object-contain shadow-sm",
                    isLightSurface ? "border border-border" : "ring-1 ring-inverse-foreground/25",
                  )}
                />
              ) : (
                <span
                  aria-hidden="true"
                  className={cn(
                    "flex size-7 shrink-0 items-center justify-center rounded-control",
                    isDefaultBrandSurface
                      ? "bg-warning-tint text-warning-tint-foreground"
                      : isLightSurface
                        ? "bg-muted text-muted-foreground"
                        : "bg-inverse-foreground/15 text-inverse-foreground",
                  )}
                >
                  <Building2 className="h-3.5 w-3.5" />
                </span>
              )}
              <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
                <span
                  data-testid="home-org-title"
                  className={cn(
                    "break-words text-13 font-semibold",
                    isDefaultBrandSurface
                      ? "text-warning-tint-foreground"
                      : isLightSurface
                        ? "text-card-foreground"
                        : "text-inverse-foreground",
                  )}
                >
                  {title}
                </span>
                {orgTagline && orgTagline.trim().length > 0 ? (
                  <span
                    className={cn(
                      "break-words text-12",
                      isLightSurface ? "text-muted-foreground" : "text-inverse-foreground/80",
                    )}
                  >
                    · {orgTagline}
                  </span>
                ) : null}
                {!hideGreeting ? (
                  <span
                    data-testid="home-greeting"
                    className={cn(
                      "text-12 font-medium",
                      isLightSurface ? "text-muted-foreground" : "text-inverse-foreground/85",
                    )}
                  >
                    · {greeting}
                  </span>
                ) : null}
              </div>
            </div>

            {/* 组织横幅主标题与副标题（始终来自后台配置或默认多语言文案，保障实时预览所见即所得） */}
            <div className="min-w-0 space-y-1.5">
              <h2
                className={cn(
                  "break-words font-semibold tracking-tight",
                  activeResearch ? "text-18 sm:text-20" : "text-24 sm:text-30",
                )}
              >
                {headline}
              </h2>
              {tagline.length > 0 ? (
                <p
                  className={cn(
                    "max-w-xl break-words text-14 leading-relaxed",
                    isLightSurface ? "text-muted-foreground" : "text-inverse-foreground/80",
                  )}
                >
                  {tagline}
                </p>
              ) : null}
            </div>
          </div>

          {/* 首屏可继续工作主卡 / 加载态 / 回退主行动点 */}
          {primaryAction?.kind === "loading" ? (
            <div
              data-testid="home-primary-loading"
              aria-label={t("ui.loading")}
              className={cn(
                "flex max-w-xl flex-col gap-3 rounded-card border p-4 animate-pulse motion-reduce:animate-none",
                isLightSurface ? "border-border bg-card/85" : "border-inverse-foreground/20 bg-inverse/35",
              )}
            >
              <div className="h-3.5 w-36 rounded-control bg-muted" />
              <div className="h-5 w-3/4 rounded-control bg-muted" />
              <div className="h-9 w-32 rounded-control bg-muted" />
            </div>
          ) : activeResearch !== null ? (
            <div
              data-testid="home-primary-research"
              className={cn(
                "flex max-w-xl min-w-0 flex-col gap-3 rounded-card border p-4 shadow-sm",
                isLightSurface
                  ? "border-border bg-card/95 text-card-foreground"
                  : "border-inverse-foreground/25 bg-card text-card-foreground",
              )}
            >
              <div className="flex flex-wrap items-center gap-2 text-12 text-muted-foreground">
                <span className="inline-flex items-center gap-1.5 font-medium text-card-foreground">
                  <BookOpenCheck aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-brand-ink" />
                  <span>{t("ui.deepResearch")}</span>
                </span>
                <span aria-hidden="true">·</span>
                <span>{t(`home.researchStage.${activeResearch.item.stage}`)}</span>
                <span aria-hidden="true">·</span>
                <span>{t("home.progress", { progress: activeResearch.item.progress })}</span>
                {researchUpdatedLabel !== null ? (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{researchUpdatedLabel}</span>
                  </>
                ) : null}
              </div>

              <h3 className="break-words text-18 font-semibold leading-snug tracking-tight text-card-foreground sm:text-20">
                {activeResearch.item.title}
              </h3>

              <div
                className="h-1.5 w-full overflow-hidden rounded-pill bg-muted"
                role="progressbar"
                aria-label={activeResearch.item.title}
                aria-valuenow={activeResearch.item.progress}
                aria-valuemin={0}
                aria-valuemax={100}
              >
                <div
                  className="h-full rounded-pill bg-action transition-all duration-base motion-reduce:transition-none"
                  style={{ width: `${String(activeResearch.item.progress)}%` }}
                />
              </div>

              <div className="pt-0.5">
                <Button asChild variant={ctaVariant} size="lg" className={ctaRingClass}>
                  <Link href={activeResearch.href} data-testid="home-primary-cta">
                    <span>{t("home.continueResearch")}</span>
                    <ArrowRight aria-hidden="true" className="h-4 w-4" />
                  </Link>
                </Button>
              </div>
            </div>
          ) : activeQuick !== null ? (
            <div className="pt-1">
              <Button asChild variant={ctaVariant} size="lg" className={ctaRingClass}>
                <Link href={activeQuick.href} data-testid="home-primary-cta">
                  <activeQuick.item.icon aria-hidden="true" className="h-4 w-4" />
                  <span>{navigationLabel(activeQuick.item.key, activeQuick.item.label, t)}</span>
                  <ArrowRight aria-hidden="true" className="h-4 w-4" />
                </Link>
              </Button>
            </div>
          ) : null}
        </div>

        {/* 右侧独立留白栏：仅在默认浅暖背景展示交汇装饰图形，放大裁切让交点可见，物理分栏确保永不覆盖文字 */}
        {isDefaultBrandSurface ? (
          <div
            aria-hidden="true"
            data-testid="home-banner-crossing"
            className="pointer-events-none relative -my-6 -mr-6 hidden shrink-0 select-none items-center justify-end self-stretch sm:-my-8 sm:-mr-8 md:flex md:w-44 lg:w-48 xl:w-64"
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- 品牌交汇装饰图形（ANTIGRAVITY-HANDOFF.md §2.1 & 提案第 15 页放大裁切规范），从读屏顺序排除 */}
            <img
              src="/images/home/brand-crossing.svg"
              alt=""
              className="h-72 w-72 max-w-none translate-x-8 -rotate-6 object-contain dark:opacity-90 lg:h-80 lg:w-80 xl:h-96 xl:w-96"
            />
          </div>
        ) : null}
      </div>
    </section>
  );
}
