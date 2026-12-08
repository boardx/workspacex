import { useI18n } from "@/lib/i18n/provider";
import { Check, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

/** Shared presentation only; each workflow owns its navigation and durable state. */
const workspaceWidth = "mx-auto max-w-[1440px]";
export const researchWorkspaceStyle = {
  header: "top-0 z-20 bg-background/95 backdrop-blur md:[@media(min-height:28rem)]:sticky",
  brandBar: "border-b bg-card px-4 py-1.5 lg:px-6",
  width: workspaceWidth,
  page: `${workspaceWidth} px-4 py-4 lg:px-6`,
  section: "space-y-3",
  card: "p-4 sm:p-5",
  cardBody: "space-y-3",
  heading: `${workspaceWidth} px-4 pt-3 lg:px-6`,
  main: `${workspaceWidth} min-w-0 px-4 pt-1 lg:px-6`,
  timeline: "flex flex-wrap items-center gap-y-2 lg:flex-nowrap",
  step: "flex min-w-0 flex-1 basis-1/2 items-center sm:basis-1/3 lg:basis-0",
  command: "h-auto min-w-0 max-w-full whitespace-normal justify-start gap-2 bg-transparent p-1 text-left text-sm transition-colors hover:bg-transparent",
  connector: "mx-2 hidden min-w-3 flex-1 border-t border-border lg:block",
  report: "grid min-w-0 items-start gap-6 bg-card text-card-foreground xl:grid-cols-[12rem_minmax(0,1fr)] xl:gap-x-8",
} as const;

export function ResearchWorkspaceStepIndicator({ number, active, completed, running, animateRunning = true }: {
  number: number;
  active: boolean;
  completed: boolean;
  running: boolean;
  animateRunning?: boolean;
}) {
  const { t } = useI18n();
  return <span className={cn("relative flex size-8 shrink-0 items-center justify-center rounded-full border text-base",
    active || completed || running ? "border-primary bg-primary text-primary-foreground" : "border-border bg-muted/30 text-muted-foreground",
    (active || running) && "ring-2 ring-primary ring-offset-2")}>
    {running && animateRunning ? <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden /> : running && !active ? <>{number}<span className="absolute -right-1 -top-1 size-2.5 rounded-full border-2 border-background bg-primary" /><span className="sr-only">{t("research.executionStatus.running")}</span></> : completed ? <><Check className="size-4" aria-hidden /><span className="sr-only">{t("ui.completed")}</span></> : number}
  </span>;
}
