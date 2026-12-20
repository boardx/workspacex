import Image from "next/image";
import type { CSSProperties, ReactNode } from "react";
import type { SurveyAppearance } from "@repo/contracts/survey-runtime";
import type { MessageKey } from "@/lib/i18n/messages";
import { useI18n } from "@/lib/i18n/provider";
import { cn } from "@/lib/utils";
import { hasCitrusCover } from "./survey-citrus";

type Theme = SurveyAppearance["theme"];

export const defaultAppearance: SurveyAppearance = { theme: "brand", plain: false };

export function initialAppearance(title?: string): SurveyAppearance {
  return hasCitrusCover(title) ? { theme: "citrus", plain: false } : defaultAppearance;
}

// Keep palette channels in the same HSL format as the scoped application tokens.
function theme(name: MessageKey, art: string, channels: string, tint: string, ground: string) {
  return {
    name, art, channels, tint,
    ink: `hsl(${channels})`, soft: `hsl(${tint})`, bg: `hsl(${ground})`,
  };
}

export const surveyThemes = {
  brand: theme("survey.appearance.theme.brand", "/images/survey-brand.svg", "340 38% 39%", "335 38% 94%", "0 13% 95%"),
  team: theme("survey.appearance.theme.team", "/images/survey-team.svg", "172 66% 25%", "155 38% 91%", "150 29% 95%"),
  business: theme("survey.appearance.theme.business", "/images/survey-business.svg", "216 63% 36%", "212 75% 94%", "215 50% 95%"),
  citrus: theme("survey.appearance.theme.citrus", "/images/survey-citrus.svg", "23 69% 36%", "37 100% 93%", "39 58% 95%"),
  education: theme("survey.appearance.theme.education", "/images/survey-education.svg", "261 42% 45%", "260 100% 96%", "260 37% 97%"),
  health: theme("survey.appearance.theme.health", "/images/survey-health.svg", "192 86% 26%", "185 55% 92%", "193 43% 96%"),
  travel: theme("survey.appearance.theme.travel", "/images/survey-travel.svg", "201 73% 30%", "203 79% 94%", "200 47% 96%"),
  event: theme("survey.appearance.theme.event", "/images/survey-event.svg", "342 49% 41%", "354 78% 95%", "353 53% 97%"),
  tech: theme("survey.appearance.theme.tech", "/images/survey-tech.svg", "239 40% 44%", "231 90% 96%", "232 50% 97%"),
  retail: theme("survey.appearance.theme.retail", "/images/survey-retail.svg", "12 56% 37%", "25 100% 95%", "27 47% 96%"),
  ecology: theme("survey.appearance.theme.ecology", "/images/survey-ecology.svg", "127 29% 30%", "78 53% 92%", "82 36% 96%"),
  minimal: theme("survey.appearance.theme.minimal", "/images/survey-minimal.svg", "218 7% 22%", "240 6% 93%", "240 5% 96%"),
} satisfies Record<Theme, ReturnType<typeof theme>>;

// Scope tokens to the questionnaire, never to the surrounding studio or portal.
export function appearanceStyle(appearance?: SurveyAppearance): CSSProperties | undefined {
  if (!appearance) return;
  const colors = surveyThemes[appearance.theme];
  return {
    "--accent": colors.tint,
    "--accent-foreground": colors.channels,
    "--primary": colors.channels,
    "--primary-foreground": "0 0% 100%",
    "--ring": colors.channels,
    backgroundColor: appearance.plain ? "hsl(var(--muted))" : colors.bg,
  } as CSSProperties;
}

export function SurveyLogo({ logo }: { logo?: SurveyAppearance["logo"] }) {
  const { t } = useI18n();
  if (!logo) return null;
  return (
    <div className={cn("mb-3 flex min-w-0", logo.position === "center" ? "justify-center" :
      logo.position === "right" ? "justify-end" : "justify-start")}>
      <Image src={logo.src} alt={t("survey.appearance.logoAlt")} unoptimized width={280} height={logo.height}
        style={{ height: logo.height, objectPosition: logo.position }}
        className={cn("w-auto max-w-[min(80%,17.5rem)] object-contain",
          logo.backing && "box-content rounded-control bg-white px-2.5 py-1.5")} />
    </div>
  );
}

export function coverBackground(appearance?: SurveyAppearance) {
  return appearance?.plain
    ? "border-b border-t-4 border-b-border border-t-accent-foreground bg-card"
    : "bg-accent";
}

// The art gets its own column, so it cannot obscure a multi-line title or a right-aligned logo.
export function CoverBody({ appearance, children }: { appearance: SurveyAppearance; children: ReactNode }) {
  const { theme, plain } = appearance;
  const landscape = ["team", "business", "travel", "ecology", "minimal"].includes(theme);
  return (
    <div className="flex min-w-0 items-center gap-2">
      <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">{children}</div>
      {!plain && (
        <Image unoptimized alt="" aria-hidden src={surveyThemes[theme].art} width={360} height={210}
          className={cn("pointer-events-none h-auto w-1/3 max-w-56 shrink-0 select-none self-end",
            landscape ? "-mb-5 -mr-5 sm:-mb-6 sm:-mr-9" : "max-w-48")} />
      )}
    </div>
  );
}
