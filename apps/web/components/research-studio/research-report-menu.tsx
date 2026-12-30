"use client";
import * as React from "react";
import { ChevronDown, Ellipsis, Eye, FileText, ListOrdered, MessageSquare, RotateCw } from "lucide-react";
import type { GuidedResearchRuntime } from "@/lib/guided-research-api";
import { research as C } from "@repo/contracts";
import { useOptionalSession } from "@/components/session/session-provider";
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

// The plan disclosure owns navigation during execution. After publication the
// report's More menu provides those same destinations.
export function ResearchReportPlan({ sessionId, outline, coverage, previous, running, onShowReport }: {
  sessionId: string;
  coverage: GuidedResearchRuntime["coverage"];
  outline: GuidedResearchRuntime["outline"];
  previous?: PreviousSteps;
  running: boolean;
  onShowReport: () => void;
}) {
  const { t } = useI18n();
  const projectId = useSearchParams()?.get("projectId");
  const requestLeave = React.useContext(ResearchLeaveGuard);
  const account = useOptionalSession()?.session;
  const key = account && "research.planOpen." + JSON.stringify([account.userId, account.currentOrgId, sessionId]);
  const plan = React.useRef<HTMLDetailsElement>(null);
  React.useLayoutEffect(() => {
    if (!plan.current || !key) return;
    try { plan.current.open = localStorage.getItem(key) === "true"; } catch { /* Private browsing. */ }
  }, [key]);
  const sections = outline.filter(item => item.enabled);
  const evidence = new Map(coverage?.map(item => [item.questionId, item]));
  const questions = C.guidedResearchReportQuestions(sections).map(question => {
    const item = evidence.get(question.id);
    return { ...question, status: item?.sectionId === question.sectionId ? item.status : undefined };
  });
  const answered = questions.filter(question => question.status === "answered").length;
  const count = questions.some(question => question.status)
    ? t("research.reader.answered", { answered, total: questions.length })
    : t(running ? "research.reader.questionTotal" : "research.reader.questions", { total: questions.length });
  return <details ref={plan} onToggle={event => {
      if (!key) return;
      try {
        if (event.currentTarget.open) localStorage.setItem(key, "true");
        else localStorage.removeItem(key);
      } catch { /* Preferences are optional. */ }
    }} data-report-plan={previous ? "active" : "final"} className="text-sm text-muted-foreground"
    onKeyDown={event => {
      if (event.key !== "Escape" || !event.currentTarget.open) return;
      event.currentTarget.open = false;
      event.currentTarget.querySelector("summary")?.focus();
    }}>
    <summary title={previous && t("research.shell.steps")} className="flex min-h-10 cursor-pointer list-none items-center gap-2 rounded-lg font-medium transition-colors hover:text-foreground">
      <span>{t("research.stage.plan")} · {sections.length}</span>
      {!!questions.length && <span className="text-xs font-normal tabular-nums">{count}</span>}
      <ChevronDown aria-hidden className="size-4 motion-safe:transition-transform" />
    </summary>
    <div className="research-plan-review overflow-y-auto overscroll-contain">
    {previous && <nav aria-label={t("research.shell.steps")} data-testid="research-flow-progress">
      <ol className="flex flex-wrap gap-1">
        {(["import", "plan"] as const).filter(step => previous.available.includes(step)).map(step => <li key={step}>
          <a role="button" className="inline-flex min-h-10 items-center rounded-full px-3 text-foreground transition-colors hover:bg-muted"
            href={withProjectId(guidedResearchRoute(previous.sessionId, step), projectId)}
            onClick={event => {
              if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
              event.preventDefault();
              requestLeave(() => previous.navigate(step));
            }}
            onKeyDown={event => {
              if (event.key !== " ") return;
              event.preventDefault();
              if (!event.repeat) event.currentTarget.click();
            }}>
            {t(step === "import" ? "research.stage.brief" : "research.stage.plan")}
          </a>
        </li>)}
        <li><button type="button" className="min-h-10 rounded-full bg-muted px-3 font-medium text-foreground"
          aria-controls="research-activity" aria-current="step" aria-busy={running || undefined} onClick={onShowReport}>
          <span className="sr-only">{t("research.stage.report")} · </span>{t("research.notes.activity")}
        </button></li>
      </ol>
    </nav>}
    <ol className="mt-4 list-decimal space-y-3 break-words border-l pl-6 leading-6">{sections.sort((a, b) => a.order - b.order).map(item =>
      <li key={item.id}><span className="font-medium text-foreground">{item.title}</span>
        <ol className="mt-1 space-y-2">
          {questions.filter(q => q.sectionId === item.id).map((q, index) =>
            <li key={q.id} className="flex items-baseline gap-2">
              <span className="min-w-0 flex-1"><span className="mr-2 tabular-nums">{index + 1}.</span>{q.question}</span>
              <span className="shrink-0 text-xs">
                {t(q.status === "answered" ? "research.reader.supported" : q.status === "weak" ? "research.reader.weak"
                  : q.status === "missing" ? "research.reader.missing" : "research.reader.unconfirmed")}
              </span>
            </li>)}
        </ol>
      </li>)}</ol>
    </div>
  </details>;
}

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
