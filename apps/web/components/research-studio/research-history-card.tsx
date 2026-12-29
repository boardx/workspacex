import type { MouseEvent, ReactNode } from "react";
import { ArrowRight, LibraryBig } from "lucide-react";
import { ResourceCard, ResourceCardTags } from "@/components/ui/resource-card";
import type { GuidedResearchSession } from "@/lib/guided-research-api";
import { useI18n } from "@/lib/i18n/provider";
import { cn } from "@/lib/utils";
import { guidedResearchHomePresentation } from "./guided-research-home-status";
import { researchCover } from "./research-cover";
import { WorkflowActionButton } from "./research-workflow-actions";

// The separate Studio preview keeps its original card and guest navigation.
export { StudioHistoryCard as ResearchHistoryCard } from "@/components/studio/studio-history";

export function GuidedResearchHistoryCard({ session, single, href, onNavigate, management }: {
  session: GuidedResearchSession;
  single: boolean;
  href: string;
  onNavigate: () => void;
  management: ReactNode;
}) {
  const { t, locale } = useI18n();
  const { sessionId, title, tags, brief, updatedAt, sourceCount } = session;
  const stage = guidedResearchHomePresentation(session, locale);
  const completed = session.status === "completed";
  const cover = researchCover(title, tags, sessionId);
  const goal = brief.goal.trim();
  const date = new Date(updatedAt);
  const validDate = Number.isFinite(date.getTime());
  const updated = validDate
    ? t("research.home.updatedAt", { date: date.toLocaleDateString(locale) })
    : t("research.home.unknownUpdate");
  const step = stage.step === 3 && !completed ? undefined : t("research.step.count", { step: stage.step });
  const dot = stage.attention ? "bg-warning" : completed ? "bg-success" : stage.step === 2 ? "bg-accent-foreground" : "bg-ai";
  function openProject(event: MouseEvent<HTMLAnchorElement>) {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    onNavigate();
  }

  return <ResourceCard
    testId={`research-history-${sessionId}`}
    headingLevel={2}
    className={cn(
      "group relative isolate transition-shadow hover:shadow-md focus-within:ring-2 focus-within:ring-ring",
      single && "md:flex-row md:[&>div:first-child]:w-1/3 md:[&>div:last-child]:min-w-0 md:[&>div:last-child]:px-6 md:[&>div:last-child]:pt-14",
    )}
    media={
      <>
        <div aria-hidden="true" data-testid={`research-cover-${sessionId}`}
          className={cn("aspect-[2.72] w-full bg-muted bg-cover bg-no-repeat", single && "md:aspect-auto md:h-full md:min-h-48")}
          style={{ backgroundImage: `url("${cover.src}")`, backgroundPosition: cover.position }} />
        <div data-testid={`research-stage-${sessionId}`} title={step}
          className={cn("absolute left-3 top-3 flex items-center gap-1.5 rounded-full bg-card px-2.5 py-1 text-12 font-medium shadow-sm",
            single && "md:left-1/3 md:ml-6 md:mt-1 md:bg-transparent md:px-0 md:text-13 md:shadow-none")}>
          <span aria-hidden="true" className={cn("size-1.5 rounded-full", dot)} />
          {stage.statusLabel}
          <span className="sr-only">{step}</span>
        </div>
        <div className={cn("absolute right-3 top-3 z-10 rounded-full bg-card shadow-sm [&>button]:rounded-full",
          single && "md:right-5 md:bg-transparent md:shadow-none")}>{management}</div>
      </>
    }
    title={<a href={href} onClick={openProject} className={cn("relative z-10 text-18 hover:underline", single && "md:text-24")} title={title}>{title}</a>}
    description={goal && goal !== title.trim() ? <span className="break-words text-14" title={goal}>{goal}</span> : null}
    tags={<ResourceCardTags tags={tags} />}
    actions={
      <div className="flex w-full flex-wrap items-center justify-between gap-x-2 gap-y-1 border-t border-border-subtle pt-2">
        <div className="flex flex-wrap items-center gap-x-2 text-12 text-muted-foreground">
          <span className="inline-flex items-center gap-1.5"><LibraryBig aria-hidden className="size-3.5" />{t("research.sources.count", { count: sourceCount })}</span>
          <span aria-hidden>·</span>
          {validDate ? <time dateTime={updatedAt} aria-label={updated}>
            {date.toLocaleDateString(locale, { month: "short", day: "numeric", year: date.getFullYear() === new Date().getFullYear() ? undefined : "numeric" })}
          </time> : updated}
        </div>
        {/* A transform on press would move the stretched link's containing block back to the button. */}
        <WorkflowActionButton variant={single ? "primary" : "ghost"} asChild
          className={cn("after:absolute after:inset-0 after:content-['']",
            single ? "active:!transform-none" : "px-0 text-card-foreground hover:bg-transparent group-hover:underline",
            !single && (stage.attention ? "text-warning" : !completed && "text-ai"))}
          data-testid={`${completed ? "research-view" : "research-continue"}-${sessionId}`}>
          <a href={href} title={[title, step, updated].filter(Boolean).join(" · ")} onClick={openProject}>{stage.action}<ArrowRight aria-hidden className="size-4" /></a>
        </WorkflowActionButton>
      </div>
    }>
    {stage.attentionLabel && <p className="text-12 text-warning">
      {stage.attentionLabel} · {stage.missingEvidence ? stage.evidenceLabel : stage.label}
    </p>}
  </ResourceCard>;
}
