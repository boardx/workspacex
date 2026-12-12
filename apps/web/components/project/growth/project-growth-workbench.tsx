"use client";

import Link from "next/link";
import dynamic from "next/dynamic";
import { useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, BookOpen, LayoutGrid, MessageSquare, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n/provider";
import { isProjectMemberChatEnabled } from "@/lib/project-member-chat-config";
import { GrowthProjectRoom } from "./growth-project-room";
import { useProjectContentIndex } from "../project-content";
import { GROWTH_STEPS, growthChatHref, growthCopy, growthViewSub, type GrowthMode, type GrowthStep } from "./growth-worksheet";

const EmbeddedBoard = dynamic(() => import("@/components/whiteboard/live-board").then(({ LiveBoard }) => LiveBoard), { ssr: false });
const TeamDiscussion = dynamic(() => import("../project-member-chat").then(({ ProjectMemberChat }) => ProjectMemberChat), { ssr: false });

interface ProjectGrowthWorkbenchProps {
  projectId: string;
  tabHref: (tab: string, sub?: string) => string;
  mode: GrowthMode;
  step: GrowthStep;
  boardId: string | null;
  readOnly: boolean;
  hasResults: boolean;
}

export function ProjectGrowthWorkbench({ projectId, tabHref, mode, step, boardId, readOnly, hasResults }: ProjectGrowthWorkbenchProps) {
  const { locale } = useI18n();
  const c = growthCopy(locale);
  const zh = locale === "zh-CN";
  const section = c.steps[step];
  const index = useProjectContentIndex(projectId);
  const router = useRouter();
  const boardOpen = boardId !== null;
  const [stickyDraft, setStickyDraft] = useState<{ boardId: string; id: string; text: string }>();
  const [teamOpen, setTeamOpen] = useState(false);
  const [teamVisited, setTeamVisited] = useState(false);
  const boardHeading = useRef<HTMLHeadingElement>(null);
  const focusOnOpen = useRef(false);
  const teamHeading = useRef<HTMLHeadingElement>(null);
  const boardTrigger = useRef<HTMLElement | null>(null);
  const teamTrigger = useRef<HTMLElement | null>(null);
  const boardPanelId = useId(), discussionId = useId();
  const boards = index.entries.filter((entry) => entry.type === "whiteboard");
  const board = boards.find((entry) => entry.id === boardId) ?? (boardId === null ? boards[0] : undefined);
  const conversation = index.entries.find((entry) => entry.type === "conv");
  const boardsHref = tabHref("content", "whiteboard");
  const canEmbed = !readOnly && Boolean(board);
  const teamEnabled = isProjectMemberChatEnabled();
  useEffect(() => {
    if (boardOpen && canEmbed && focusOnOpen.current) {
      focusOnOpen.current = false;
      boardHeading.current?.focus({ preventScroll: true });
    }
  }, [boardOpen, canEmbed]);
  useEffect(() => {
    if (teamOpen && teamEnabled) teamHeading.current?.focus();
  }, [teamOpen, teamEnabled]);

  function openBoard(trigger: HTMLElement) {
    if (!board) return;
    boardTrigger.current = trigger;
    focusOnOpen.current = true;
    router.push(tabHref("growth", growthViewSub(mode, step, board.id)), { scroll: false });
  }

  function closeBoard() {
    setStickyDraft(undefined);
    router.push(tabHref("growth", growthViewSub(mode, step)), { scroll: false });
    boardTrigger.current?.focus();
  }

  function closeDiscussion() {
    setTeamOpen(false);
    teamTrigger.current?.focus();
  }
  const resultsHref = tabHref("results");
  const conversationHref = conversation?.href ?? tabHref("content", "conv");
  const chatHref = growthChatHref(projectId, step, mode, locale);
  const facilitating = mode === "facilitate";
  const reviewing = facilitating && step === "review";
  const mapping = step === "loop";
  const primary = readOnly
    ? { href: conversationHref, label: c.openChat }
    : reviewing
      ? { href: resultsHref, label: c.results }
      : mapping
        ? { href: boardsHref, label: c.newBoard }
        : { href: chatHref, label: c.start };

  return (
    <section aria-labelledby="growth-workbench-title" className="mx-auto flex w-full min-w-0 max-w-screen-2xl flex-col gap-4 px-3 py-4 sm:px-6" data-testid="project-growth-workbench">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="growth-workbench-title" className="flex items-center gap-2 text-18 font-semibold">
          <RotateCcw aria-hidden className="h-4 w-4 text-accent-foreground" />
          {c.title}
        </h2>
        <nav aria-label={c.modeLabel} className="flex flex-wrap gap-1">
          <Button asChild size="sm" variant={mode === "participate" ? "secondary" : "ghost"}>
            <Link aria-current={mode === "participate" ? "page" : undefined} href={tabHref("growth", growthViewSub("participate", step, boardId))} data-testid="growth-mode-participate">{c.participate}</Link>
          </Button>
          <Button asChild size="sm" variant={facilitating ? "secondary" : "ghost"}>
            <Link aria-current={facilitating ? "page" : undefined} href={tabHref("growth", growthViewSub("facilitate", step, boardId))} data-testid="growth-mode-facilitate">{c.facilitate}</Link>
          </Button>
        </nav>
      </div>

      <div className="grid grid-cols-2 gap-1 rounded-container border border-border bg-muted/40 p-1 sm:grid-cols-4" role="group" aria-label={c.stepsLabel}>
        {GROWTH_STEPS.map((key) => (
          <Button asChild key={key} variant={step === key ? "secondary" : "ghost"} className="w-full justify-center" size="sm">
            <Link aria-current={step === key ? "step" : undefined} scroll={false} href={tabHref("growth", growthViewSub(mode, key, boardId))}
              data-testid={`growth-step-${key}`}>
              {c.steps[key].label}
            </Link>
          </Button>
        ))}
      </div>

      <nav className="flex flex-wrap gap-1 min-[1200px]:hidden" aria-label={zh ? "协作快捷入口" : "Collaboration shortcuts"}>
        <Button asChild variant="ghost" size="sm"><a href="#project-digital-room">{zh ? "委托数字人" : "Assign a digital teammate"}</a></Button>
        <Button asChild variant="ghost" size="sm"><a href="#project-stage-results">{zh ? "查看各阶段交接" : "Browse stage handoffs"}</a></Button>
      </nav>
      <div className="grid min-w-0 items-start gap-4 min-[1200px]:grid-cols-[minmax(0,1fr)_22rem]" data-testid="growth-room-layout">
      <div className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-col items-start gap-2 rounded-container border border-border bg-card p-4 sm:px-5" data-testid="growth-current-question">
        <p className="text-12 font-medium text-primary">{section.label}</p>
        <h3 className="text-20 font-semibold tracking-tight sm:text-24">{section.question}</h3>
        <p className="max-w-xl text-14 leading-relaxed text-muted-foreground">
          {readOnly ? c.archive : section.contribution}
        </p>
        {facilitating && (
          <details className="max-w-xl text-13 text-muted-foreground" data-testid="growth-facilitator-note">
            <summary className="cursor-pointer font-medium text-foreground">{c.facilitation}</summary>
            <p className="mt-1">{section.facilitation}</p>
          </details>
        )}
        {mapping && canEmbed ? (
          <Button type="button" variant="primary" aria-controls={boardOpen ? boardPanelId : undefined} aria-expanded={boardOpen} data-testid="growth-primary-action"
            onClick={(event) => boardOpen ? boardHeading.current?.focus() : openBoard(event.currentTarget)}>
            {c.board}<ArrowRight aria-hidden className="h-4 w-4" />
          </Button>
        ) : (
          <Button asChild variant="primary">
            <Link href={primary.href} data-testid="growth-primary-action">
              {primary.label}<ArrowRight aria-hidden className="h-4 w-4" />
            </Link>
          </Button>
        )}
        <details className="w-full border-t border-border pt-3" data-testid="growth-worksheet">
          <summary className="cursor-pointer text-13 font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{c.worksheet}</summary>
          <dl className="mt-2 space-y-1 text-13">
            <dt className="font-medium">{section.output}</dt>
            <dd className="text-muted-foreground">{section.fields}</dd>
          </dl>
        </details>
      </div>

      {boardOpen && canEmbed && board && (
        <section id={boardPanelId} aria-labelledby={`${boardPanelId}-title`} className="flex flex-col overflow-hidden rounded-container border border-border bg-card" data-testid="growth-embedded-board">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border p-3">
            <h3 ref={boardHeading} tabIndex={-1} id={`${boardPanelId}-title`} className="text-14 font-semibold">{board.title}</h3>
            <div className="flex flex-wrap gap-1">
              <Button asChild size="sm" variant="ghost"><Link href={boardsHref}>{c.allBoards}</Link></Button>
              <Button asChild size="sm" variant="ghost"><Link href={board.href}>{c.openFullBoard}</Link></Button>
              <Button type="button" size="sm" variant="ghost" onClick={closeBoard}>{c.closeBoard}</Button>
            </div>
          </div>
          {boards.length > 1 && (
            <div className="flex flex-wrap gap-1 border-b border-border p-2" role="group" aria-label={c.boardList}>
              {boards.map((item) => (
                <Button key={item.id} asChild size="sm" variant={item.id === board.id ? "secondary" : "ghost"}>
                  <Link scroll={false} aria-current={item.id === board.id ? "page" : undefined}
                    href={tabHref("growth", growthViewSub(mode, step, item.id))}>{item.title}</Link>
                </Button>
              ))}
            </div>
          )}
          <div className="relative h-[56svh] min-h-80 overflow-hidden sm:h-[64svh]">
            <EmbeddedBoard key={board.id} boardId={board.id} stickyDraft={stickyDraft?.boardId === board.id ? stickyDraft : undefined} onExit={closeBoard} />
          </div>
        </section>
      )}
      {boardOpen && !board && index.ready && (
        <p role="status" className="text-13 text-muted-foreground" data-testid="growth-board-unavailable">{c.boardUnavailable}</p>
      )}
      {teamVisited && teamEnabled && (
        <section hidden={!teamOpen} id={discussionId} aria-labelledby={`${discussionId}-title`}
          className={`h-96 flex-col overflow-hidden rounded-container border border-border bg-card ${teamOpen ? "flex" : "hidden"}`} data-testid="growth-team-discussion">
          <div className="flex items-center justify-between border-b border-border p-3">
            <h3 ref={teamHeading} tabIndex={-1} id={`${discussionId}-title`} className="text-14 font-semibold">{c.teamChat}</h3>
            <Button type="button" size="sm" variant="ghost" onClick={closeDiscussion} data-testid="growth-team-chat-close">{c.closeTeamChat}</Button>
          </div>
          <TeamDiscussion projectId={projectId} active={teamOpen} compact />
        </section>
      )}
      <nav aria-label={zh ? "项目入口" : "Project links"} className="flex flex-wrap gap-1">
        {conversation && primary.href !== conversationHref && (
          <Button asChild variant="ghost" size="sm"><Link href={conversationHref} data-testid="growth-recent-chat"><MessageSquare aria-hidden className="h-4 w-4" />{c.continue}</Link></Button>
        )}
        {!mapping && canEmbed ? (
          <Button type="button" variant="ghost" size="sm" aria-controls={boardOpen ? boardPanelId : undefined} aria-expanded={boardOpen} data-testid="growth-board"
            onClick={(event) => boardOpen ? boardHeading.current?.focus() : openBoard(event.currentTarget)}>
            <LayoutGrid aria-hidden className="h-4 w-4" />{c.board}
          </Button>
        ) : primary.href !== boardsHref && !canEmbed && (
          <Button asChild variant="ghost" size="sm"><Link href={board?.href ?? boardsHref} data-testid="growth-board"><LayoutGrid aria-hidden className="h-4 w-4" />{board ? c.openFullBoard : c.newBoard}</Link></Button>
        )}
        {teamEnabled && (
          <Button type="button" variant="ghost" size="sm" aria-controls={teamVisited ? discussionId : undefined} aria-expanded={teamOpen} data-testid="growth-team-chat"
            onClick={(event) => {
              if (teamOpen) teamHeading.current?.focus();
              else { teamTrigger.current = event.currentTarget; setTeamVisited(true); setTeamOpen(true); }
            }}>
            {c.teamChat}
          </Button>
        )}
        {!readOnly && (mapping || reviewing) && (
          <Button asChild variant="ghost" size="sm"><Link href={chatHref} data-testid="growth-ai-chat">{c.aiChat}</Link></Button>
        )}
        <Button asChild variant="ghost" size="sm"><Link href={tabHref("brain")} data-testid="growth-evidence"><BookOpen aria-hidden className="h-4 w-4" />{c.evidence}</Link></Button>
        {primary.href !== resultsHref && <Button asChild variant="ghost" size="sm"><Link href={resultsHref} data-testid="growth-results">{c.results}</Link></Button>}
      </nav>
      </div>
      <GrowthProjectRoom projectId={projectId} step={step} readOnly={readOnly} locale={locale} board={board}
        sharedBoardHref={board ? `/projects/${encodeURIComponent(projectId)}${tabHref("growth", growthViewSub(mode, step, board.id))}` : undefined}
        onPrepareSticky={board && canEmbed ? (text, trigger) => {
          setStickyDraft({ boardId: board.id, id: crypto.randomUUID(), text });
          if (!boardOpen) openBoard(trigger);
          else boardHeading.current?.scrollIntoView({ block: "nearest" });
        } : undefined} />
      </div>
      {!hasResults && step === "review" && <p className="text-12 text-muted-foreground">{c.emptyResults}</p>}
      {index.failureCause !== null && (
        <div role="status" className="flex flex-wrap items-center gap-2 text-13 text-muted-foreground">
          {c.sourceError}
          <Button type="button" onClick={() => void index.reload()} disabled={index.loading} size="sm" variant="ghost">{c.retry}</Button>
        </div>
      )}
    </section>
  );
}
