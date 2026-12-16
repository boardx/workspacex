import "./research-canvas.css";
import * as React from "react";
import { useSearchParams } from "next/navigation";
import { withProjectId } from "@/components/project/project-links";
import { useI18n } from "@/lib/i18n/provider";
import { ArrowLeft, Search } from "lucide-react";
import { researchWorkspaceStyle as workspace, ResearchWorkspaceStepIndicator } from "./research-workspace-style";
import { ResearchFloatingAssistant } from "./research-floating-assistant";
import { Button } from "@/components/ui/button";
import { WorkflowActionButton } from "./research-workflow-actions";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { GUIDED_RESEARCH_STEPS, canonicalResearchStage, type GuidedResearchVisualStage } from "@/lib/guided-research-six-step";
import { guidedResearchRoute, RESEARCH_STAGE_NODES } from "@/lib/guided-research-routes";

export const ResearchLeaveGuard = React.createContext<(action: () => void) => void>((action) => action());

export function GuidedResearchSixStepShell({
  current,
  running,
  completed: researchCompleted = false,
  completedStages,
  researchName,
  available,
  onBack,
  onNavigate,
  onHistoryNavigate,
  main: content,
  assistant,
  assistantOpen: controlledAssistantOpen,
  onAssistantOpenChange,
  sessionId,
  hasUnsavedChanges = false,
}: {
  current: GuidedResearchVisualStage;
  running?: GuidedResearchVisualStage;
  completed?: boolean;
  completedStages?: readonly GuidedResearchVisualStage[];
  researchName?: string;
  available: readonly GuidedResearchVisualStage[];
  onBack?: () => void;
  onNavigate: (stage: GuidedResearchVisualStage, historyEntry?: "existing") => void;
  onHistoryNavigate?: (stage: GuidedResearchVisualStage) => void;
  main: React.ReactNode;
  assistant?: React.ReactNode;
  assistantOpen?: boolean;
  onAssistantOpenChange?: (open: boolean) => void;
  sessionId?: string;
  hasUnsavedChanges?: boolean;
}) {
  const { t } = useI18n();
  const projectId = useSearchParams()?.get("projectId");
  const currentScreen = canonicalResearchStage(current);
  const runningScreen = running && canonicalResearchStage(running);
  const availableScreens = React.useMemo(() => Array.from(new Set(available.map(canonicalResearchStage))), [available]);
  const completedScreens = completedStages?.map(canonicalResearchStage);
  const furthestIndex = Math.max(...availableScreens.map((stage) => GUIDED_RESEARCH_STEPS.findIndex((item) => item.id === stage)), 0);
  const [internalAssistantOpen, setInternalAssistantOpen] = React.useState(false);
  const assistantOpen = controlledAssistantOpen ?? internalAssistantOpen;
  const setAssistantOpen = onAssistantOpenChange ?? setInternalAssistantOpen;
  const [leaveAction, setLeaveAction] = React.useState<(() => void) | null>(null);
  const leaveTrigger = React.useRef<HTMLElement | null>(null);
  const requestLeave = React.useCallback((action: () => void) => {
    if (hasUnsavedChanges) {
      leaveTrigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setLeaveAction(() => action);
    }
    else action();
  }, [hasUnsavedChanges]);
  const replayKey = React.useRef<string>();
  React.useEffect(() => {
    if (!sessionId || !onHistoryNavigate) return;
    const navigation = (window as Window & { navigation?: {
      currentEntry?: { key: string };
      traverseTo: (key: string) => { finished: Promise<unknown> };
    } }).navigation;
    const entry = { href: window.location.href, state: window.history.state, key: navigation?.currentEntry?.key };
    function guardTraversal(navigate: () => void) {
      const destination = navigation?.currentEntry?.key;
      const restore = () => window.history.pushState(entry.state, "", entry.href);
      if (destination && entry.key && destination !== entry.key && navigation) {
        const restored = navigation.traverseTo(entry.key).finished.catch(restore);
        requestLeave(() => {
          void restored.then(() => {
            replayKey.current = destination;
            void navigation.traverseTo(destination).finished.catch(() => { replayKey.current = undefined; navigate(); });
          });
        });
      } else {
        restore();
        requestLeave(navigate);
      }
    }
    const restoreRoute = () => {
      const replay = replayKey.current !== undefined && replayKey.current === navigation?.currentEntry?.key;
      if (replay) replayKey.current = undefined;
      if (window.location.pathname === "/research") {
        if (hasUnsavedChanges && !replay) {
          guardTraversal(() => onBack?.());
        } else onBack?.();
        return;
      }
      const match = /^\/research\/([^/]+)\/([^/]+)\/?$/.exec(window.location.pathname);
      if (!match || match[1] !== encodeURIComponent(sessionId) || !Object.hasOwn(RESEARCH_STAGE_NODES, match[2]!)) return;
      const stage = canonicalResearchStage(match[2] as GuidedResearchVisualStage);
      if (!availableScreens.includes(stage) || stage === currentScreen) return;
      if (hasUnsavedChanges && !replay) {
        guardTraversal(() => onNavigate(stage));
      } else if (replay) onNavigate(stage, "existing");
      else onHistoryNavigate(stage);
    };
    window.addEventListener("popstate", restoreRoute);
    return () => window.removeEventListener("popstate", restoreRoute);
  }, [availableScreens, currentScreen, current, projectId, hasUnsavedChanges, onBack, onHistoryNavigate, onNavigate, requestLeave, sessionId]);
  React.useEffect(() => {
    if (!hasUnsavedChanges) return;
    const preventUnload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", preventUnload);
    return () => window.removeEventListener("beforeunload", preventUnload);
  }, [hasUnsavedChanges]);
  const headerRef = React.useRef<HTMLElement>(null);
  React.useLayoutEffect(() => {
    const header = headerRef.current;
    if (!header || typeof ResizeObserver === "undefined") return;
    const measure = () => {
      const height = getComputedStyle(header).position === "sticky" ? header.getBoundingClientRect().height : 0;
      header.parentElement?.style.setProperty("--research-anchor-header", `${height}px`);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(header);
    measure();
    return () => observer.disconnect();
  }, []);
  const main = <ResearchLeaveGuard.Provider value={requestLeave}>{content}</ResearchLeaveGuard.Provider>;
  return (
    <div data-canvas={currentScreen === "report" || undefined} className="min-h-dvh min-w-0 bg-muted/20" data-testid="guided-research-six-step-shell" data-layout="deep-research-desktop" data-reference-layout="prototype-desktop">
      <header ref={headerRef} className={currentScreen === "report" ? "border-b bg-card" : workspace.header} data-testid="research-workspace-header">
        <div className={cn(workspace.brandBar, currentScreen === "report" && "hidden")}><div className={cn(workspace.width, "flex items-center gap-3")}><Search className="size-9 rounded-lg bg-primary p-2 text-primary-foreground" /><span className="text-xl font-bold">Deep Research</span>{current !== "import" && <span className="hidden rounded bg-muted px-3 py-1 text-sm text-muted-foreground sm:block">{t("research.shell.platform")}</span>}</div></div>
        <div className={cn(workspace.heading, currentScreen === "report" && "flex flex-wrap items-center gap-x-5 gap-y-2 py-2")}>
          {onBack && <WorkflowActionButton variant="outline" className={currentScreen === "report" ? "shrink-0" : "mb-4"} data-testid="research-flow-back" icon={<ArrowLeft className="size-4" aria-hidden />} onClick={() => requestLeave(onBack)}>{t("research.shell.back")}</WorkflowActionButton>}
          <h1 className={currentScreen === "report" ? "min-w-0 flex-1 truncate text-lg font-medium" : "min-w-0 break-words text-2xl font-bold tracking-tight"}>{researchName?.trim() || t("research.home.create")}</h1>
          <details className={currentScreen === "report" ? "research-navigation" : "contents"} open={currentScreen !== "report"}><summary className={currentScreen === "report" ? "cursor-pointer text-sm" : "hidden"}>{t("research.shell.steps")}</summary><nav aria-label={t("research.shell.steps")} data-testid="research-flow-progress" data-reference-variant="monochrome-stepper" className={currentScreen === "report" ? "min-w-0 basis-full lg:ml-auto lg:basis-1/2" : "mt-3 pb-3"}>
          <ol className={cn(workspace.timeline, currentScreen === "report" && "max-sm:grid max-sm:grid-cols-3 max-sm:gap-1 max-sm:[&>li]:min-w-0 max-sm:[&>li]:justify-center max-sm:[&>li>span[aria-hidden]]:hidden")}>
            {GUIDED_RESEARCH_STEPS.map((step, index) => {
              const unlocked = availableScreens.includes(step.id);
              const active = step.id === currentScreen;
              const executing = step.id === runningScreen;
              const completed = !executing && unlocked && (researchCompleted || (completedScreens ? completedScreens.includes(step.id) : index < furthestIndex));
              const stepContent = <><span className={currentScreen === "report" ? "scale-75 max-sm:sr-only" : "contents"}><ResearchWorkspaceStepIndicator number={index + 1} active={active} completed={completed} running={executing} animateRunning={false} /></span><span className="min-w-0 whitespace-normal break-words">{t(step.id === "import" ? "research.stage.brief" : step.id === "plan" ? "research.stage.plan" : "research.stage.report")}</span></>;
              return <li key={step.id} className={workspace.step}>
                {!unlocked ? <span data-testid={`research-step-${step.id}`} aria-current={active ? "step" : undefined} aria-disabled="true" className="inline-flex min-h-6 min-w-0 max-w-full items-center gap-2 p-1 text-sm text-muted-foreground">{stepContent}</span> :
                <Button
                  asChild={Boolean(sessionId && unlocked)}
                  variant="ghost"
                  size="sm"
                  className={cn(workspace.command, "text-background-foreground", (active || executing) && "font-bold", currentScreen === "report" && "rounded-full aria-[current=step]:bg-muted max-sm:text-xs")}
                  aria-busy={executing || undefined}
                  aria-current={active ? "step" : undefined}
                  onClick={(event) => {
                    if (sessionId && (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)) return;
                    event.preventDefault();
                    if (!active) requestLeave(() => onNavigate(step.id));
                  }}
                >
                  {sessionId && unlocked ? <a role="button" href={withProjectId(guidedResearchRoute(sessionId, step.id), projectId)} onKeyDown={(event) => {
                    if (event.key === " ") {
                      event.preventDefault();
                      if (!event.repeat) event.currentTarget.click();
                    }
                  }}>{stepContent}</a> : stepContent}
                </Button>}
                {index < GUIDED_RESEARCH_STEPS.length - 1 && <span className={workspace.connector} aria-hidden />}
              </li>;
            })}
          </ol>
          </nav></details>
        </div>
      </header>
      <main className={cn(workspace.main, assistant ? "pb-24 md:pb-8" : "pb-8")} data-reference-region="work-canvas" data-testid="guided-research-six-step-main">{main}</main>
      <Dialog open={Boolean(leaveAction)} onOpenChange={(open) => { if (!open) setLeaveAction(null); }}><DialogContent onCloseAutoFocus={(event) => {
        if (leaveTrigger.current?.isConnected) {
          event.preventDefault();
          leaveTrigger.current.focus();
        }
      }}><DialogTitle>{t("research.shell.unsaved")}</DialogTitle><DialogDescription>{t("research.shell.leaveDescription")}</DialogDescription><div className="flex justify-end gap-3"><Button variant="outline" onClick={() => setLeaveAction(null)}>{t("research.shell.keepEditing")}</Button><Button variant="primary" onClick={() => { const action = leaveAction; leaveTrigger.current = null; setLeaveAction(null); action?.(); }}>{t("research.shell.discard")}</Button></div></DialogContent></Dialog>
      {assistant && <div className={currentScreen === "report" ? "max-md:flex max-md:justify-end max-md:px-4 max-md:pb-4 max-md:[&>div]:relative max-md:[&>div]:inset-auto" : "contents"}><ResearchFloatingAssistant open={assistantOpen} onOpenChange={setAssistantOpen}>{assistant}</ResearchFloatingAssistant></div>}
    </div>
  );
}
