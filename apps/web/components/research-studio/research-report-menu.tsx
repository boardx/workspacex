"use client";
import * as React from "react";
import { Ellipsis, Eye, FileText, ListOrdered, MessageSquare, RotateCw } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { withProjectId } from "@/components/project/project-links";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { guidedResearchRoute } from "@/lib/guided-research-routes";
import type { GuidedResearchVisualStage } from "@/lib/guided-research-six-step";
import { useI18n } from "@/lib/i18n/provider";
import { ResearchLeaveGuard } from "./guided-research-six-step-shell";
import { WorkflowActionButton } from "./research-workflow-actions";

type PreviousSteps = {
  sessionId: string;
  available: readonly GuidedResearchVisualStage[];
  navigate: (stage: GuidedResearchVisualStage) => void;
};

export function ResearchReportMenu({ compact, dirty, disabled, onRegenerate, previous, assistant, children }: React.PropsWithChildren<{
  previous?: PreviousSteps;
  assistant?: { open: boolean; toggle: () => void };
  compact?: boolean;
  dirty?: boolean;
  disabled: boolean;
  onRegenerate: () => void;
}>) {
  const { t } = useI18n();
  const trigger = React.useRef<HTMLButtonElement>(null);
  const dirtyDescription = React.useId();
  const [open, setOpen] = React.useState(false);
  const requestLeave = React.useContext(ResearchLeaveGuard);
  const destination = React.useRef<GuidedResearchVisualStage>();
  const requestedFocus = React.useRef<"reading" | "assistant">();
  const label = t("research.report.more");
  return <DropdownMenu open={open} onOpenChange={setOpen}>
    <DropdownMenuTrigger asChild>
      {compact ? <button type="button" data-report-more ref={trigger} data-testid="research-report-more-actions"
        className="relative grid size-11 shrink-0 place-items-center rounded-full transition-colors hover:bg-muted focus-visible:outline-ring data-[state=open]:bg-muted"
        aria-label={label} title={label} aria-describedby={dirty ? dirtyDescription : undefined}>
        <Ellipsis className="size-5" aria-hidden />
        {dirty && <span id={dirtyDescription} className="absolute right-2 top-2 size-2 rounded-full bg-primary">
          <span className="sr-only">{t("research.plan.dirty")}</span>
        </span>}
      </button> : <WorkflowActionButton ref={trigger} variant="outline" data-testid="research-report-more-actions">{label}</WorkflowActionButton>}
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end" collisionPadding={12}
      className="research-report-menu border-0 focus-visible:ring-2 focus-visible:ring-ring max-h-[var(--radix-dropdown-menu-content-available-height)] min-w-52 overflow-y-auto rounded-2xl p-1.5 [&_[role=menuitem]]:min-h-10 [&_[role=menuitem]]:px-3 [&_[role=menuitem]]:text-sm"
      onCloseAutoFocus={event => {
        // The leave dialog must return to the stable trigger, not an unmounted item.
        const stage = destination.current;
        if (stage && previous) {
          destination.current = undefined;
          event.preventDefault();
          trigger.current?.focus({ preventScroll: true });
          requestLeave(() => previous.navigate(stage));
          return;
        }
        const focus = requestedFocus.current;
        requestedFocus.current = undefined;
        if (!focus) return;
        if (focus === "assistant") {
          const input = trigger.current?.closest(".research-split")?.querySelector<HTMLTextAreaElement>(".research-composer textarea:enabled");
          if (input) {
            event.preventDefault();
            input.focus();
          }
          return;
        }
        const section = trigger.current?.closest(".research-paper, [data-report-root]")?.querySelector<HTMLElement>("article[data-print-research-report] section[id]");
        if (!section) return;
        event.preventDefault();
        section.tabIndex = -1;
        section.focus({ preventScroll: true });
        section.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth", block: "start" });
      }}>
      <DropdownMenuItem onSelect={() => { requestedFocus.current = "reading"; }}>
        <Eye aria-hidden className="size-4" />{t("research.report.online")}
      </DropdownMenuItem>
      {assistant && <DropdownMenuItem onSelect={() => {
        if (!assistant.open) requestedFocus.current = "assistant";
        assistant.toggle();
      }}>
        <MessageSquare aria-hidden className="size-4" />{t(assistant.open ? "research.live.hideAssistant" : "research.canvas.editWithAI")}
      </DropdownMenuItem>}
      {children}
      {previous && <PreviousResearchSteps {...previous} navigate={step => {
        destination.current = step;
        setOpen(false);
      }} />}
      {children && <DropdownMenuSeparator />}
      <DropdownMenuItem disabled={disabled || dirty} onSelect={onRegenerate}>
        <RotateCw aria-hidden className="size-4" />{t("research.report.regenerate")}
      </DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>;
}

function PreviousResearchSteps({ sessionId, available, navigate }: PreviousSteps) {
  const { t } = useI18n();
  const projectId = useSearchParams()?.get("projectId");
  const steps = (["import", "plan"] as const).filter(step => available.includes(step));
  if (!steps.length) return null;
  return <>
    <DropdownMenuSeparator />
    {steps.map(step => <DropdownMenuItem key={step} asChild>
      <a href={withProjectId(guidedResearchRoute(sessionId, step), projectId)} onClick={event => {
        if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        navigate(step);
      }}>
        {step === "import" ? <FileText aria-hidden className="size-4" /> : <ListOrdered aria-hidden className="size-4" />}
        {t(step === "import" ? "research.stage.brief" : "research.stage.plan")}
      </a>
    </DropdownMenuItem>)}
  </>;
}
