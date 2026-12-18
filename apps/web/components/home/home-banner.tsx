"use client";
import { useI18n } from "@/lib/i18n/provider";
import * as React from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Brain, Compass, Cpu, FileSearch, Layers, Sparkles, Wand2 } from "lucide-react";
import { useOptionalSession } from "@/components/session/session-provider";
import { useOrgAvatarUrl } from "@/components/shell/org-menu";
import { apiUrl } from "@/lib/api-client";
import { useAuthedImageSrc } from "@/lib/use-authed-image-src";
import { BANNER_PRESET_CATALOG, isValidBannerColor, readableTextOn } from "@/lib/home-config-catalog";
import type { BannerPreset } from "@/lib/live-home-config";
import { cn } from "@/lib/utils";

/**
 * 首页横幅（UB-43 动画与视觉全面升级）：
 * - 首页与后台配置屏的「实时预览」共用同一个组件，预览即所见。
 * - 当组织上传自定义横幅图时，不再用灰蒙渐变覆盖导致发脏，而是在右侧独立玻璃画框中完整清晰展示；
 * - 默认态呈现深空极光 + 旋转神经星环 + 扫光光束 + 动态提示词轮播的未来感 AI 指挥台。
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

const TEXT_ON_DARK = "rgb(255 255 255)";
const TEXT_ON_LIGHT = "rgb(23 23 26)";

const ROTATING_PROMPTS_ZH = [
  "帮我调研 2026 年 AI 教育行业趋势并生成带引用的深度报告…",
  "启动一次 AIDT 设计思维工作坊，生成用户画像卡与原型草图…",
  "基于右侧上传的 PDF 与图片 OCR 转录内容，提炼核心决策矩阵…",
  "调用数字专家团队，为我的新产品制定 90 天落地路线图…",
];

const ROTATING_PROMPTS_EN = [
  "Research 2026 AI education trends and generate a cited deep report…",
  "Launch an AIDT 7-Step Studio to craft user personas and prototypes…",
  "Analyze uploaded PDFs and OCR images into a weighted decision matrix…",
  "Summon digital experts to build a 90-day product launch roadmap…",
];

export function HomeBanner({ orgId, title, greeting, headline, tagline, preset, color, imageUrl, className }: HomeBannerProps) {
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
  const presetMeta = preset === "custom" ? BANNER_PRESET_CATALOG.ocean : BANNER_PRESET_CATALOG[preset];
  const hasImage = src !== null;
  const useDefaultAiArtwork = !hasImage && customColor === null;

  React.useEffect(() => {
    const timer = window.setInterval(() => {
      setPromptIdx((prev) => (prev + 1) % ROTATING_PROMPTS_ZH.length);
    }, 4200);
    return () => window.clearInterval(timer);
  }, []);

  let style: React.CSSProperties | undefined;
  let textClass = "text-inverse-foreground";
  if (!hasImage && customColor !== null) {
    style = { backgroundColor: customColor, color: readableTextOn(customColor) === "light" ? TEXT_ON_DARK : TEXT_ON_LIGHT };
    textClass = "";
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
        { label: "启动 AIDT 七步工作坊", href: "/aidt/studio", icon: Compass },
        { label: "构建项目大脑", href: "/project/new?mode=consulting", icon: Layers },
        { label: "知识图谱与组织大脑", href: "/brain", icon: Brain },
        { label: "自由 AI 对话", href: "/chat", icon: Wand2 },
      ]
    : [
        { label: "Deep research a topic", href: "/research/new", icon: FileSearch },
        { label: "Launch AIDT 7-Step Studio", href: "/aidt/studio", icon: Compass },
        { label: "Build a Project Brain", href: "/project/new?mode=consulting", icon: Layers },
        { label: "Knowledge & Org Brain", href: "/brain", icon: Brain },
        { label: "Start AI Chat", href: "/chat", icon: Wand2 },
      ];

  return (
    <section
      aria-label={t("ui.organizationHomeBanner")}
      data-testid="home-banner"
      data-banner-source={hasImage ? "image" : customColor !== null ? "custom" : "preset"}
      style={style}
      className={cn(
        "wx-home-fade-up relative overflow-hidden rounded-container border border-border/40 px-5 py-7 shadow-xl sm:px-8 sm:py-9",
        (hasImage || useDefaultAiArtwork) && "bg-inverse text-inverse-foreground",
        !hasImage && customColor === null && presetMeta.className,
        textClass,
        className,
      )}
    >
      {/* Animated ambient aurora + fine tech grid + moving light beam */}
      {(hasImage || useDefaultAiArtwork) && (
        <>
          <div aria-hidden className="wx-home-tech-grid pointer-events-none absolute inset-0 opacity-70" />
          <div
            aria-hidden
            className="wx-home-aurora-1 pointer-events-none absolute -left-20 -top-24 h-72 w-72 rounded-full bg-primary/35 blur-3xl"
          />
          <div
            aria-hidden
            className="wx-home-aurora-2 pointer-events-none absolute -bottom-24 right-10 h-80 w-80 rounded-full bg-info/25 blur-3xl"
          />
          <div
            aria-hidden
            className="wx-home-beam pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-inverse-foreground/10 to-transparent"
          />
        </>
      )}

      {/* Default AI neural artwork subtly blended into deep stage */}
      {useDefaultAiArtwork && (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element -- 首页默认科技感 AI 神经矩阵主视觉 */}
          <img
            src="/images/home/home-hero-ai-matrix.jpg"
            alt=""
            className="pointer-events-none absolute inset-0 h-full w-full object-cover object-right opacity-25 mix-blend-screen"
            data-testid="home-banner-ai-artwork"
          />
          <div aria-hidden className="pointer-events-none absolute inset-0 bg-gradient-to-r from-inverse/90 via-inverse/75 to-inverse/45" />
        </>
      )}

      <div className="relative z-10 grid items-center gap-6 lg:grid-cols-12">
        {/* Left: Brand identity + animated AI command dock */}
        <div className={cn("flex min-w-0 flex-col gap-5", hasImage ? "lg:col-span-7" : "lg:col-span-8")}>
          <div className="flex items-start gap-3.5 sm:gap-4">
            {logo ? (
              /* eslint-disable-next-line @next/next/no-img-element -- authenticated organization logo */
              <img
                src={logo}
                alt={t("ui.organizationLogo")}
                className="size-12 shrink-0 rounded-xl bg-card p-1.5 object-contain shadow-md ring-1 ring-inverse-foreground/15 sm:size-14"
              />
            ) : null}
            <div className="min-w-0">
              <div className="inline-flex items-center gap-2 rounded-full border border-inverse-foreground/15 bg-inverse-foreground/10 px-3 py-1 text-11 font-medium backdrop-blur-md">
                <span className="relative flex h-2 w-2" aria-hidden>
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-success opacity-75" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-success" />
                </span>
                <Sparkles aria-hidden className="h-3 w-3 text-primary" />
                <span data-testid="home-greeting">{greeting}</span>
              </div>
              <h1 className="mt-3 break-words text-24 font-semibold leading-tight tracking-tight sm:text-30">{title}</h1>
              <p className="mt-2 break-words text-14 font-medium leading-snug text-inverse-foreground/90">{headline}</p>
              {tagline.length > 0 ? (
                <p className="mt-1 max-w-xl text-13 leading-relaxed text-inverse-foreground/70">{tagline}</p>
              ) : null}
            </div>
          </div>

          <form
            onSubmit={handleLaunchChat}
            data-testid="home-ai-command-bar"
            className="group flex flex-col gap-2 rounded-2xl border border-inverse-foreground/20 bg-inverse/70 p-2 shadow-lg backdrop-blur-xl transition-all duration-base focus-within:border-primary/70 focus-within:shadow-xl sm:flex-row sm:items-center"
          >
            <input
              type="text"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder={activePlaceholder}
              aria-label={isZh ? "向 AI 下达指令" : "Ask WorkspaceX AI"}
              className="min-w-0 flex-1 rounded-xl bg-transparent px-3.5 py-2.5 text-13 text-inverse-foreground placeholder:text-inverse-foreground/55 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
            <button
              type="submit"
              className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-primary px-4 py-2.5 text-12 font-semibold text-primary-foreground shadow-sm transition-all duration-fast hover:bg-primary/90 hover:shadow-md active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span>{isZh ? "开始 AI 协作" : "Launch AI"}</span>
              <ArrowRight aria-hidden className="h-3.5 w-3.5 transition-transform duration-fast group-hover:translate-x-0.5" />
            </button>
          </form>

          <div className="flex flex-wrap items-center gap-2">
            {quickChips.map(({ label, href, icon: ChipIcon }) => (
              <button
                key={href}
                type="button"
                onClick={() => router.push(href)}
                className="inline-flex items-center gap-1.5 rounded-full border border-inverse-foreground/15 bg-inverse-foreground/10 px-3 py-1.5 text-11 font-medium text-inverse-foreground/90 backdrop-blur-sm transition-all duration-fast hover:-translate-y-0.5 hover:border-primary/60 hover:bg-inverse-foreground/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <ChipIcon aria-hidden className="h-3.5 w-3.5 text-primary" />
                <span>{label}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Right: Crisp floating org banner showcase OR animated AI Neural Orbital Core */}
        <div className={cn("hidden lg:flex lg:items-center lg:justify-end", hasImage ? "lg:col-span-5" : "lg:col-span-4")}>
          {hasImage ? (
            <div className="wx-home-float relative w-full overflow-hidden rounded-2xl border border-inverse-foreground/20 bg-card/95 p-3 shadow-2xl backdrop-blur-md">
              {/* eslint-disable-next-line @next/next/no-img-element -- 鉴权拉取得到的组织专属横幅，清晰展示不发灰 */}
              <img
                src={src}
                alt=""
                className="max-h-48 w-full rounded-xl object-contain"
                data-testid="home-banner-image"
              />
              <div className="mt-2 flex items-center justify-between px-1 text-10 text-muted-foreground">
                <span className="inline-flex items-center gap-1 font-medium">
                  <Cpu aria-hidden className="h-3 w-3 text-primary" />
                  {isZh ? "本地 + 云端混合多模态智能引擎" : "Local + Cloud Hybrid AI Engine"}
                </span>
                <span className="rounded-full bg-success/15 px-2 py-0.5 font-medium text-success">
                  {isZh ? "实时就绪" : "Ready"}
                </span>
              </div>
            </div>
          ) : (
            <div className="wx-home-float relative flex h-52 w-52 items-center justify-center" aria-hidden>
              {/* Outer spinning dashed orbit */}
              <div className="wx-home-orbit absolute inset-0 rounded-full border border-dashed border-primary/45">
                <span className="absolute -top-1.5 left-1/2 h-3 w-3 -translate-x-1/2 rounded-full bg-primary shadow-md" />
              </div>
              {/* Middle reverse-spinning ring */}
              <div className="wx-home-orbit-rev absolute inset-5 rounded-full border border-info/40">
                <span className="absolute -bottom-1 left-1/2 h-2.5 w-2.5 -translate-x-1/2 rounded-full bg-info shadow-md" />
                <span className="absolute left-0 top-1/2 h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-success" />
              </div>
              {/* Inner glowing AI core */}
              <div className="relative flex h-24 w-24 flex-col items-center justify-center rounded-2xl border border-inverse-foreground/20 bg-inverse/80 shadow-2xl backdrop-blur-xl">
                <Brain className="h-9 w-9 text-primary" />
                <span className="mt-1 text-10 font-semibold tracking-wider text-inverse-foreground/90">AI CORE</span>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
