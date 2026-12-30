"use client";
import { useI18n } from "@/lib/i18n/provider";
import * as React from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Brain, Compass, FileSearch, Layers, Sparkles, Wand2 } from "lucide-react";
import { useOptionalSession } from "@/components/session/session-provider";
import { useOrgAvatarUrl } from "@/components/shell/org-menu";
import { apiUrl } from "@/lib/api-client";
import { useAuthedImageSrc } from "@/lib/use-authed-image-src";
import { BANNER_PRESET_CATALOG, isValidBannerColor, readableTextOn } from "@/lib/home-config-catalog";
import type { BannerPreset } from "@/lib/live-home-config";
import { CONSULTING_ENTRY } from "@/lib/navigation";
import { cn } from "@/lib/utils";

/**
 * 首页横幅（Apple HIG 10 轮视觉与后台配置全适配升级）：
 * - 首页与后台配置屏（`/org-admin/home-config`）的实时预览共用同一组件，预览即所见；
 * - 完全适配组织后台配置：自定义横幅图（imageUrl）、8 套主题预设（preset）、自定义十六进制色（color）及主题 token（themeColors）；
 * - 当组织上传品牌横幅图或使用默认 ocean 预设时，采用通透的 Apple 浅色磨砂画廊质感，彻底消除黑底白框割裂感；
 * - 当组织后台选择深色预设或自定义深/浅底色时，文字、Spotlight 命令栏与快捷胶囊均按 WCAG 对比度自动适配。
 */
export interface HomeBannerProps {
  readonly orgId?: string | null;
  readonly title: string;
  readonly greeting: string;
  readonly headline: string;
  readonly tagline: string;
  readonly preset: BannerPreset;
  readonly color: string | null;
  readonly imageUrl: string | null;
  readonly className?: string;
  readonly showComposer?: boolean;
}

const TEXT_ON_DARK = "rgb(255 255 255)";
const TEXT_ON_LIGHT = "rgb(23 23 26)";

const ROTATING_PROMPTS_ZH = [
  "帮我调研 2026 年 AI 教育行业趋势并生成带引用的深度报告…",
  "启动一次 AIDT 设计思维工作坊，生成用户画像卡与原型草图…",
  "整理当前项目的现场痛点与红线，输出可打印的 A3 咨询画布…",
  "调用数字专家团队，为我的新产品制定 90 天落地路线图…",
];

const ROTATING_PROMPTS_EN = [
  "Research 2026 AI education trends and generate a cited deep report…",
  "Launch an AIDT 7-Step Studio to craft user personas and prototypes…",
  "Synthesize field evidence and redlines into an A3 consulting canvas…",
  "Summon digital experts to build a 90-day product launch roadmap…",
];

export function HomeBanner({ orgId, title, greeting, headline, tagline, preset, color, imageUrl, className, showComposer = true }: HomeBannerProps) {
  const { t, locale } = useI18n();
  const router = useRouter();
  const isZh = locale === "zh-CN";
  const [prompt, setPrompt] = React.useState("");
  const [promptIdx, setPromptIdx] = React.useState(0);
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
  const isDefaultLightPreset = !hasImage && customColor === null && effectivePreset === "ocean";
  const isCustomLight = !hasImage && customColor !== null && readableTextOn(customColor) === "dark";
  const isLightSurface = hasImage || isDefaultLightPreset || isCustomLight;

  React.useEffect(() => {
    if (!showComposer) return;
    const timer = window.setInterval(() => {
      setPromptIdx((prev) => (prev + 1) % ROTATING_PROMPTS_ZH.length);
    }, 4500);
    return () => window.clearInterval(timer);
  }, [showComposer]);

  let style: React.CSSProperties | undefined;
  let surfaceClass = "bg-gradient-to-br from-card via-background to-muted/70 text-card-foreground border-border/80";

  if (!hasImage && customColor !== null) {
    style = {
      backgroundColor: customColor,
      color: readableTextOn(customColor) === "light" ? TEXT_ON_DARK : TEXT_ON_LIGHT,
    };
    surfaceClass = isCustomLight ? "border-border/60" : "border-inverse-foreground/15";
  } else if (!hasImage && !isDefaultLightPreset) {
    surfaceClass = cn(presetMeta.className, "text-inverse-foreground border-inverse-foreground/15");
  }

  const activePlaceholder = isZh ? ROTATING_PROMPTS_ZH[promptIdx] : ROTATING_PROMPTS_EN[promptIdx];

  const handleLaunchChat = (event: React.FormEvent) => {
    event.preventDefault();
    const trimmed = prompt.trim();
    const seed = trimmed.length > 0 ? trimmed : (activePlaceholder ?? "").replace(/…$/, "");
    if (seed.length > 0) {
      router.push(`/chat?prefill=${encodeURIComponent(seed)}`);
    } else {
      router.push("/chat");
    }
  };

  const quickChips = isZh
    ? [
        { label: "深度调研行业趋势", href: "/research/new", icon: FileSearch },
        { label: "启动 AIDT 工作坊", href: "/aidt/studio", icon: Compass },
        { label: "AI 转型咨询工作台", href: CONSULTING_ENTRY.href, icon: Layers },
        { label: "知识图谱与组织大脑", href: "/brain", icon: Brain },
        { label: "自由 AI 对话", href: "/chat", icon: Wand2 },
      ]
    : [
        { label: "Deep Research", href: "/research/new", icon: FileSearch },
        { label: "AIDT 7-Step Studio", href: "/aidt/studio", icon: Compass },
        { label: "AI Consulting Board", href: CONSULTING_ENTRY.href, icon: Layers },
        { label: "Knowledge & Brain", href: "/brain", icon: Brain },
        { label: "Start AI Chat", href: "/chat", icon: Wand2 },
      ];

  return (
    <section
      aria-label={t("ui.organizationHomeBanner")}
      data-testid="home-banner"
      data-banner-source={hasImage ? "image" : customColor !== null ? "custom" : "preset"}
      data-banner-surface={isLightSurface ? "light" : "dark"}
      style={style}
      className={cn(
        "wx-home-fade-up relative overflow-hidden rounded-container border px-6 py-7 shadow-sm transition-all duration-base sm:px-9 sm:py-9",
        surfaceClass,
        className,
      )}
    >
      {/* Full-bleed custom org background image with Apple frosted light readability scrim */}
      {hasImage ? (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element -- 组织后台上传的自定义首页背景图，铺满整个横幅并配浅色磨砂可读遮罩 */}
          <img
            src={src}
            alt=""
            data-testid="home-banner-image"
            className="pointer-events-none absolute inset-0 h-full w-full object-cover object-center"
          />
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 bg-gradient-to-r from-background/95 via-background/80 to-background/30 backdrop-blur-[1px]"
          />
        </>
      ) : (
        <>
          {/* Subtle Apple studio ambient glow (adapts gracefully to light vs colored surfaces) */}
          <div
            aria-hidden
            className={cn(
              "pointer-events-none absolute -left-24 -top-28 h-72 w-72 rounded-full blur-3xl",
              isLightSurface ? "bg-primary/10" : "bg-primary/25",
            )}
          />
          <div
            aria-hidden
            className={cn(
              "pointer-events-none absolute -bottom-28 right-8 h-72 w-72 rounded-full blur-3xl",
              isLightSurface ? "bg-info/10" : "bg-info/20",
            )}
          />
        </>
      )}

      <div className="relative z-10 grid items-center gap-7 lg:grid-cols-12">
        {/* Left: Refined org identity + Spotlight AI command dock */}
        <div className={cn("flex min-w-0 flex-col gap-5", hasImage ? "lg:col-span-7" : "lg:col-span-8")}>
          <div className="flex items-start gap-4">
            {logo ? (
              /* eslint-disable-next-line @next/next/no-img-element -- authenticated organization logo */
              <img
                src={logo}
                alt={t("ui.organizationLogo")}
                className={cn(
                  "size-12 shrink-0 rounded-2xl bg-card p-1.5 object-contain shadow-sm sm:size-14",
                  isLightSurface ? "border border-border/80" : "ring-1 ring-inverse-foreground/20",
                )}
              />
            ) : null}
            <div className="min-w-0">
              <div
                className={cn(
                  "inline-flex items-center gap-2 rounded-full border px-3 py-1 text-11 font-medium",
                  isLightSurface
                    ? "border-border/80 bg-background/85 text-muted-foreground shadow-sm"
                    : "border-inverse-foreground/20 bg-inverse-foreground/10 text-inverse-foreground backdrop-blur-md",
                )}
              >
                <span className="relative flex h-2 w-2" aria-hidden>
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-success opacity-75" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-success" />
                </span>
                <Sparkles aria-hidden className="h-3 w-3 text-primary" />
                <span data-testid="home-greeting">{greeting}</span>
              </div>
              <h1 className="mt-3 break-words text-24 font-semibold leading-tight tracking-tight sm:text-30">
                {title}
              </h1>
              <p
                className={cn(
                  "mt-2 break-words text-14 font-medium leading-snug",
                  isLightSurface ? "text-card-foreground/85" : "text-inverse-foreground/95",
                )}
              >
                {headline}
              </p>
              {tagline.length > 0 ? (
                <p
                  className={cn(
                    "mt-1 max-w-xl text-13 leading-relaxed",
                    isLightSurface ? "text-muted-foreground" : "text-inverse-foreground/75",
                  )}
                >
                  {tagline}
                </p>
              ) : null}
            </div>
          </div>

          {/* Apple Spotlight-style AI Command Bar */}
          {showComposer && <form
            onSubmit={handleLaunchChat}
            data-testid="home-ai-command-bar"
            className={cn(
              "group flex flex-col gap-2 rounded-2xl border p-1.5 transition-all duration-base sm:flex-row sm:items-center",
              isLightSurface
                ? "border-border bg-background/95 shadow-sm focus-within:border-primary/60 focus-within:ring-2 focus-within:ring-primary/15"
                : "border-inverse-foreground/25 bg-inverse/65 shadow-lg backdrop-blur-xl focus-within:border-inverse-foreground/50",
            )}
          >
            <input
              type="text"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder={activePlaceholder}
              aria-label={isZh ? "向 AI 下达指令" : "Ask WorkspaceX AI"}
              className={cn(
                "min-w-0 flex-1 rounded-xl bg-transparent px-3.5 py-2.5 text-13 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                isLightSurface
                  ? "text-card-foreground placeholder:text-muted-foreground/80"
                  : "text-inverse-foreground placeholder:text-inverse-foreground/60",
              )}
            />
            <button
              type="submit"
              className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-primary px-4 py-2.5 text-12 font-semibold text-primary-foreground shadow-sm transition-all duration-fast hover:bg-primary/90 hover:shadow-md active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span>{isZh ? "开始 AI 协作" : "Launch AI"}</span>
              <ArrowRight aria-hidden className="h-3.5 w-3.5 transition-transform duration-fast group-hover:translate-x-0.5" />
            </button>
          </form>}

          {/* Compact adaptive quick-launch pills */}
          <div className="flex flex-wrap items-center gap-1.5">
            {quickChips.map(({ label, href, icon: ChipIcon }) => (
              <button
                key={href}
                type="button"
                onClick={() => router.push(href)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-11 font-medium transition-all duration-fast hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  isLightSurface
                    ? "border-border/80 bg-background/85 text-card-foreground hover:border-primary/50 hover:bg-muted/70"
                    : "border-inverse-foreground/20 bg-inverse-foreground/10 text-inverse-foreground/95 backdrop-blur-sm hover:bg-inverse-foreground/20",
                )}
              >
                <ChipIcon aria-hidden className="h-3.5 w-3.5 text-primary" />
                <span>{label}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Right: Serene default visual when no custom background image is uploaded */}
        {!hasImage ? (
          <div className="hidden lg:col-span-4 lg:flex lg:items-center lg:justify-end">
            <div className="relative flex h-48 w-48 items-center justify-center" aria-hidden>
              <div
                className={cn(
                  "wx-home-orbit absolute inset-0 rounded-full border border-dashed",
                  isLightSurface ? "border-primary/35" : "border-inverse-foreground/35",
                )}
              >
                <span className="absolute -top-1.5 left-1/2 h-2.5 w-2.5 -translate-x-1/2 rounded-full bg-primary shadow-sm" />
              </div>
              <div
                className={cn(
                  "wx-home-orbit-rev absolute inset-5 rounded-full border",
                  isLightSurface ? "border-info/30" : "border-inverse-foreground/25",
                )}
              >
                <span className="absolute -bottom-1 left-1/2 h-2 w-2 -translate-x-1/2 rounded-full bg-info shadow-sm" />
              </div>
              <div
                className={cn(
                  "relative flex h-24 w-24 flex-col items-center justify-center rounded-2xl border shadow-sm backdrop-blur-md",
                  isLightSurface
                    ? "border-border/80 bg-card/90 text-card-foreground"
                    : "border-inverse-foreground/20 bg-inverse/70 text-inverse-foreground",
                )}
              >
                <Brain className="h-8 w-8 text-primary" />
                <span className="mt-1 text-10 font-semibold tracking-wider opacity-80">AI STUDIO</span>
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </section>
  );
}
