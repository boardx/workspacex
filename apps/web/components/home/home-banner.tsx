"use client";
import { useI18n } from "@/lib/i18n/provider";
import * as React from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Compass, Cpu, FileSearch, Layers, Sparkles } from "lucide-react";
import { useOptionalSession } from "@/components/session/session-provider";
import { useOrgAvatarUrl } from "@/components/shell/org-menu";
import { apiUrl } from "@/lib/api-client";
import { useAuthedImageSrc } from "@/lib/use-authed-image-src";
import { BANNER_PRESET_CATALOG, isValidBannerColor, readableTextOn } from "@/lib/home-config-catalog";
import type { BannerPreset } from "@/lib/live-home-config";
import { cn } from "@/lib/utils";

/**
 * 首页横幅：首页与后台配置屏的「实时预览」共用同一个组件，预览看到的就是成员看到的。
 * 背景优先级：上传图片 > 自定义色 > 默认科技感 AI 神经矩阵主视觉（叠加预设底色兜底）。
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
}

// 自定义底色上的字色：按对比度在浅/深两档里选（不依赖主题 token，主题切换也不变）。
const TEXT_ON_DARK = "rgb(255 255 255)";
const TEXT_ON_LIGHT = "rgb(23 23 26)";

export function HomeBanner({ orgId, title, greeting, headline, tagline, preset, color, imageUrl, className }: HomeBannerProps) {
  const { t, locale } = useI18n();
  const router = useRouter();
  const isZh = locale === "zh-CN";
  const [prompt, setPrompt] = React.useState("");
  const session = useOptionalSession();
  const logoUrl = useOrgAvatarUrl(orgId ?? session?.identity?.org.id ?? "", session?.identity?.org.avatarUrl ?? null, session?.identity?.orgRole === "admin");
  const { src: logo } = useAuthedImageSrc(logoUrl ? apiUrl(logoUrl) : null);
  const { src } = useAuthedImageSrc(imageUrl === null ? null : apiUrl(imageUrl));
  const customColor = preset === "custom" && color !== null && isValidBannerColor(color) ? color : null;
  const presetMeta = preset === "custom" ? BANNER_PRESET_CATALOG.ocean : BANNER_PRESET_CATALOG[preset];
  const hasImage = src !== null;
  const useDefaultAiArtwork = !hasImage && customColor === null;

  let style: React.CSSProperties | undefined;
  let textClass = "text-inverse-foreground";
  if (!hasImage && customColor !== null) {
    style = { backgroundColor: customColor, color: readableTextOn(customColor) === "light" ? TEXT_ON_DARK : TEXT_ON_LIGHT };
    textClass = "";
  }

  const handleLaunchChat = (event: React.FormEvent) => {
    event.preventDefault();
    const trimmed = prompt.trim();
    if (trimmed.length > 0) {
      router.push(`/chat?q=${encodeURIComponent(trimmed)}`);
    } else {
      router.push("/chat");
    }
  };

  const quickChips = isZh
    ? [
        { label: "深度调研行业趋势", href: "/research/new", icon: FileSearch },
        { label: "启动 AIDT 七步工作坊", href: "/aidt/studio", icon: Compass },
        { label: "构建项目大脑", href: "/project/new?mode=consulting", icon: Layers },
      ]
    : [
        { label: "Deep research a topic", href: "/research/new", icon: FileSearch },
        { label: "Launch AIDT 7-Step Studio", href: "/aidt/studio", icon: Compass },
        { label: "Build a Project Brain", href: "/project/new?mode=consulting", icon: Layers },
      ];

  return (
    <section
      aria-label={t("ui.organizationHomeBanner")}
      data-testid="home-banner"
      data-banner-source={hasImage ? "image" : customColor !== null ? "custom" : "preset"}
      style={style}
      className={cn(
        "relative overflow-hidden rounded-container border border-border/30 px-5 py-7 shadow-lg sm:px-8 sm:py-9",
        !hasImage && customColor === null && presetMeta.className,
        textClass,
        className,
      )}
    >
      {hasImage ? (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element -- 鉴权拉取得到的 Blob URL，不是可优化的静态资源 */}
          <img src={src} alt="" className="absolute inset-0 h-full w-full object-cover" data-testid="home-banner-image" />
          <div aria-hidden className="absolute inset-0 bg-gradient-to-r from-inverse/80 via-inverse/45 to-transparent" />
        </>
      ) : useDefaultAiArtwork ? (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element -- 首页默认科技感 AI 神经矩阵主视觉 */}
          <img
            src="/images/home/home-hero-ai-matrix.jpg"
            alt=""
            className="absolute inset-0 h-full w-full object-cover object-right"
            data-testid="home-banner-ai-artwork"
          />
          <div aria-hidden className="absolute inset-0 bg-gradient-to-r from-inverse/95 via-inverse/75 to-inverse/20" />
        </>
      ) : null}

      <div className={cn("relative z-10 flex flex-col gap-5", (hasImage || useDefaultAiArtwork) && "text-inverse-foreground")}>
        <div className="flex items-start gap-3 sm:gap-4">
          {/* eslint-disable-next-line @next/next/no-img-element -- authenticated organization logo */}
          {logo ? <img src={logo} alt={t("ui.organizationLogo")} className="size-11 shrink-0 rounded-control bg-card p-1 object-contain shadow-sm sm:size-12" /> : null}
          <div className="min-w-0 max-w-2xl">
            <div className="inline-flex items-center gap-1.5 rounded-full border border-inverse-foreground/20 bg-inverse/50 px-3 py-1 text-11 font-medium backdrop-blur-md">
              <Sparkles aria-hidden className="h-3.5 w-3.5 text-primary" />
              <span data-testid="home-greeting">{greeting}</span>
            </div>
            <h1 className="mt-3 break-words text-24 font-semibold leading-tight tracking-tight sm:text-30">{title}</h1>
            <p className="mt-2 break-words text-14 font-medium leading-snug text-inverse-foreground/90">{headline}</p>
            {tagline.length > 0 ? <p className="mt-1 max-w-xl text-13 leading-relaxed text-inverse-foreground/75">{tagline}</p> : null}
          </div>
        </div>

        <form
          onSubmit={handleLaunchChat}
          data-testid="home-ai-command-bar"
          className="flex max-w-2xl flex-col gap-2 rounded-2xl border border-inverse-foreground/20 bg-inverse/65 p-2 shadow-lg backdrop-blur-md sm:flex-row sm:items-center"
        >
          <input
            type="text"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder={
              isZh
                ? "向 WorkspaceX AI 下达目标、分析文档或调用数字专家…"
                : "Describe a goal, analyze documents, or invoke a digital expert…"
            }
            aria-label={isZh ? "向 AI 下达指令" : "Ask WorkspaceX AI"}
            className="min-w-0 flex-1 rounded-lg bg-transparent px-3 py-2 text-13 text-inverse-foreground placeholder:text-inverse-foreground/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
          <button
            type="submit"
            className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-12 font-semibold text-primary-foreground transition-colors duration-fast hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span>{isZh ? "开始 AI 协作" : "Launch AI"}</span>
            <ArrowRight aria-hidden className="h-3.5 w-3.5" />
          </button>
        </form>

        <div className="flex flex-wrap items-center gap-2">
          {quickChips.map(({ label, href, icon: ChipIcon }) => (
            <button
              key={href}
              type="button"
              onClick={() => router.push(href)}
              className="inline-flex items-center gap-1.5 rounded-full border border-inverse-foreground/20 bg-inverse/50 px-3 py-1.5 text-11 font-medium text-inverse-foreground/90 backdrop-blur-sm transition-colors duration-fast hover:border-inverse-foreground/45 hover:bg-inverse/75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <ChipIcon aria-hidden className="h-3.5 w-3.5 text-primary" />
              <span>{label}</span>
            </button>
          ))}
          <span className="ml-auto hidden items-center gap-1.5 text-11 text-inverse-foreground/70 lg:inline-flex">
            <Cpu aria-hidden className="h-3.5 w-3.5 text-primary" />
            {isZh ? "本地 + 云端混合多模态智能引擎" : "Local + Cloud Hybrid Multimodal AI Engine"}
          </span>
        </div>
      </div>
    </section>
  );
}
