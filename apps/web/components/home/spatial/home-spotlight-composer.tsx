"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  Check,
  ChevronDown,
  FolderOpen,
  Plus,
  Sparkles,
  UserRound,
} from "lucide-react";
import { FirstAiExamples } from "@/components/chat/first-ai-examples";
import { CreateProjectForm } from "@/components/project/create-project-form";
import { useSession } from "@/components/session/session-provider";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { workbenchThreadPath } from "@/lib/chat-workbench/project-scope";
import { seedComposerDraft } from "@/lib/chat-workbench/use-composer-draft";
import { useI18n } from "@/lib/i18n/provider";
import { isLocalOrg } from "@/lib/identity";
import { createProject, type CreateProjectInput } from "@/lib/live-projects";
import { isLocalAccountToken } from "@/lib/local-account";
import { writableProjectOptions } from "@/lib/writable-project-options";
import { cn } from "@/lib/utils";

class ArchivedProjectError extends Error {}

export interface SpotlightProjectOption {
  readonly value: string;
  readonly label: string;
}

type ProjectLoadState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "failed" }
  | { status: "ready"; items: SpotlightProjectOption[] };

function useSafeSession() {
  try {
    return useSession();
  } catch {
    return null;
  }
}

interface HomeSpotlightComposerProps {
  readonly zh: boolean;
  readonly orgId: string;
  readonly userId: string;
  readonly value: string;
  readonly onChange: (next: string) => void;
  readonly openDraft: (prompt: string, projectId?: string | null) => void;
  readonly showExamples: boolean;
  readonly blockedHref: string | null;
}

/**
 * Apple Spotlight-Grade Unified AI Command Stage (Wave 2 — Refs #8988).
 *
 * - Position #1 hero focus surface (`L2` elevation) with concise placeholder + physical `/` keycap.
 * - Single unified Project Destination dropdown (`个人对话` / existing projects / `+ 新建项目`)
 *   that preserves whatever draft the user has already typed — zero competing second AI goal forms.
 * - Houses the SOLE `variant="action"` (`bg-action`) primary CTA on `/home`.
 */
export function HomeSpotlightComposer({
  zh,
  orgId,
  userId,
  value,
  onChange,
  openDraft,
  showExamples,
  blockedHref,
}: HomeSpotlightComposerProps): JSX.Element {
  const { t } = useI18n();
  const router = useRouter();
  const ctx = useSafeSession();
  const inputRef = React.useRef<HTMLInputElement>(null);

  const [selectedProject, setSelectedProject] = React.useState<SpotlightProjectOption | null>(null);
  const [menuOpen, setMenuOpen] = React.useState(false);
  const [projectsState, setProjectsState] = React.useState<ProjectLoadState>({ status: "idle" });
  const [createOpen, setCreateOpen] = React.useState(false);
  const [creating, setCreating] = React.useState(false);
  const [createConflictHref, setCreateConflictHref] = React.useState<string | null>(null);
  const mountedRef = React.useRef(true);

  React.useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Reset selected project when account or organization switches.
  React.useEffect(() => {
    setSelectedProject(null);
    setProjectsState({ status: "idle" });
    setCreateOpen(false);
    setCreateConflictHref(null);
  }, [orgId, userId]);

  const identityMatches =
    Boolean(ctx?.session && ctx?.identity) &&
    ctx?.identity?.org.id === ctx?.session?.currentOrgId &&
    ctx?.identity?.org.id === orgId &&
    ctx?.session?.userId === userId;
  const isLocal = Boolean(
    ctx?.identity && ctx?.session && (isLocalOrg(ctx.identity.org) || isLocalAccountToken(ctx.session.sessionToken)),
  );
  const canSelectProject = identityMatches && !isLocal;
  const canCreateProject =
    canSelectProject && Boolean(ctx?.identity && ["consultant", "lead", "admin"].includes(ctx.identity.orgRole));

  const loadProjects = React.useCallback(() => {
    if (!canSelectProject) return;
    setProjectsState({ status: "loading" });
    void writableProjectOptions(orgId, userId)
      .then((items) => {
        if (!mountedRef.current) return;
        setProjectsState({ status: "ready", items });
      })
      .catch(() => {
        if (!mountedRef.current) return;
        setProjectsState({ status: "failed" });
      });
  }, [canSelectProject, orgId, userId]);

  // Global "/" shortcut focuses the Spotlight composer when no other input is active.
  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      e.preventDefault();
      inputRef.current?.focus();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  async function handleCreateProject(input: CreateProjectInput) {
    setCreating(true);
    setCreateConflictHref(null);
    try {
      const result = await createProject(input);
      if (!mountedRef.current) return null;
      if (result.status === "archived") throw new ArchivedProjectError();
      const option: SpotlightProjectOption = { value: result.id, label: input.name.trim() };
      setSelectedProject(option);
      setProjectsState((prev) =>
        prev.status === "ready"
          ? { status: "ready", items: [option, ...prev.items.filter((p) => p.value !== option.value)] }
          : { status: "ready", items: [option] },
      );

      const draftText = value.trim();
      if (draftText) {
        const href = workbenchThreadPath(null, result.id);
        if (!seedComposerDraft({ orgId, userId, projectId: result.id, threadId: null }, draftText)) {
          setCreateConflictHref(href);
          setCreating(false);
          return null;
        }
        setCreating(false);
        setCreateOpen(false);
        router.push(href);
        return result;
      }

      setCreating(false);
      setCreateOpen(false);
      return result;
    } catch (error) {
      if (mountedRef.current) setCreating(false);
      throw error;
    }
  }

  const submitLabel = zh ? "在 AI 对话中打开草稿" : "Open draft in AI chat";

  return (
    <section
      aria-label={zh ? "AI 工作启动台" : "AI workspace launcher"}
      className="flex flex-col gap-3"
    >
      {/* L2 Elevated VisionOS Glass Spotlight Bar (compact single-row on desktop so gallery sits above fold) */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          openDraft(value.trim(), selectedProject?.value ?? null);
        }}
        className="group flex flex-col gap-2.5 rounded-card border border-border bg-card/90 p-2.5 shadow-sm backdrop-blur-md transition-all duration-fast focus-within:border-control-outline focus-within:bg-card focus-within:shadow-lg sm:flex-row sm:items-center sm:gap-2 sm:pl-3 sm:pr-2.5"
      >
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-control bg-ai-tint text-ai-tint-foreground">
            <Sparkles size={15} aria-hidden="true" />
          </span>
          <input
            ref={inputRef}
            data-testid="live-input"
            aria-label={zh ? "AI 对话草稿" : "AI chat draft"}
            maxLength={1900}
            value={value}
            placeholder={zh ? "写下你想和 AI 推进的事…" : "What would you like to work on with AI?"}
            onChange={(e) => onChange(e.target.value)}
            className="min-w-0 flex-1 rounded-control bg-transparent px-1 py-1 text-14 text-card-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:text-16"
          />
          {!value && (
            <kbd
              aria-hidden="true"
              className="hidden h-6 min-w-6 shrink-0 items-center justify-center rounded-control border border-border bg-muted/60 px-1.5 font-mono text-11 font-medium text-muted-foreground md:inline-flex"
            >
              /
            </kbd>
          )}
        </div>

        <div className="flex shrink-0 items-center justify-between gap-2 border-t border-border-subtle pt-2 sm:border-l sm:border-t-0 sm:pl-2.5 sm:pt-0">
          {/* Unified Project Destination Selector (preserves typed Spotlight draft!) */}
          <div className="flex min-w-0 items-center gap-2">
            {canSelectProject ? (
              <DropdownMenu
                open={menuOpen}
                onOpenChange={(next) => {
                  setMenuOpen(next);
                  if (next && projectsState.status !== "ready" && projectsState.status !== "loading") {
                    loadProjects();
                  }
                }}
              >
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    data-testid="composer-destination"
                    aria-label={zh ? "选择对话归属" : "Choose destination"}
                    className="inline-flex h-8 max-w-48 items-center gap-1.5 rounded-control border border-border-subtle bg-muted/60 px-2.5 text-12 font-medium text-card-foreground transition-colors duration-fast hover:border-control-outline hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {selectedProject ? (
                      <FolderOpen size={14} aria-hidden="true" className="shrink-0 text-muted-foreground" />
                    ) : (
                      <UserRound size={14} aria-hidden="true" className="shrink-0 text-muted-foreground" />
                    )}
                    <span className="truncate">
                      {selectedProject ? selectedProject.label : zh ? "个人对话" : "Personal chat"}
                    </span>
                    <ChevronDown size={13} aria-hidden="true" className="shrink-0 text-muted-foreground" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="w-64">
                  <DropdownMenuLabel>{zh ? "对话归属" : "Destination"}</DropdownMenuLabel>
                  <DropdownMenuItem
                    data-testid="destination-personal"
                    onSelect={() => setSelectedProject(null)}
                    className="justify-between"
                  >
                    <span className="flex items-center gap-2">
                      <UserRound size={14} aria-hidden="true" className="text-muted-foreground" />
                      <span>{zh ? "个人对话" : "Personal chat"}</span>
                    </span>
                    {selectedProject === null && <Check size={14} aria-hidden="true" />}
                  </DropdownMenuItem>

                  <DropdownMenuSeparator />
                  <DropdownMenuLabel>{zh ? "已有项目" : "Existing projects"}</DropdownMenuLabel>

                  {projectsState.status === "loading" && (
                    <div className="px-2 py-1.5 text-12 text-muted-foreground" role="status">
                      {t("ui.loading")}
                    </div>
                  )}
                  {projectsState.status === "failed" && (
                    <DropdownMenuItem
                      onSelect={(e) => {
                        e.preventDefault();
                        loadProjects();
                      }}
                    >
                      {zh ? "加载失败，点击重试" : "Failed to load. Retry"}
                    </DropdownMenuItem>
                  )}
                  {projectsState.status === "ready" && projectsState.items.length === 0 && (
                    <div className="px-2 py-1.5 text-12 text-muted-foreground">
                      {zh ? "暂无可用项目" : "No writable projects"}
                    </div>
                  )}
                  {projectsState.status === "ready" &&
                    projectsState.items.map((proj) => {
                      const active = selectedProject?.value === proj.value;
                      return (
                        <DropdownMenuItem
                          key={proj.value}
                          data-testid={`destination-project-${proj.value}`}
                          onSelect={() => setSelectedProject(proj)}
                          className="justify-between"
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            <FolderOpen size={14} aria-hidden="true" className="shrink-0 text-muted-foreground" />
                            <span className="truncate">{proj.label}</span>
                          </span>
                          {active && <Check size={14} aria-hidden="true" className="shrink-0" />}
                        </DropdownMenuItem>
                      );
                    })}

                  {canCreateProject && (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        data-testid="destination-new-project"
                        onSelect={() => {
                          setCreateConflictHref(null);
                          setCreateOpen(true);
                        }}
                      >
                        <Plus size={14} aria-hidden="true" className="text-muted-foreground" />
                        <span>{zh ? "新建项目" : "New project"}</span>
                      </DropdownMenuItem>
                    </>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            ) : (
              <span
                data-testid="composer-destination"
                className="inline-flex h-8 items-center gap-1.5 rounded-control bg-muted/55 px-2.5 text-12 font-medium text-muted-foreground"
              >
                <UserRound size={14} aria-hidden="true" />
                <span>{zh ? "个人对话" : "Personal chat"}</span>
              </span>
            )}
          </div>

          {/* SOLE Brand Action CTA on /home */}
          <Button
            type="submit"
            variant="action"
            size="md"
            data-testid="live-draft"
            aria-label={submitLabel}
            title={submitLabel}
            className="h-9 rounded-pill px-4 text-13 font-medium"
          >
            <span>{zh ? "开始对话" : "Start chat"}</span>
            <ArrowRight size={14} aria-hidden="true" />
          </Button>
        </div>
      </form>

      {/* Draft Conflict Protection Alert */}
      {blockedHref && (
        <p
          role="alert"
          className="flex flex-wrap items-center gap-2 rounded-control border border-border bg-muted/60 px-3 py-2 text-12 text-card-foreground"
        >
          <span>{zh ? "已有未发送的草稿，已保留原文。" : "An existing draft was kept."}</span>
          <Link
            href={blockedHref}
            prefetch={false}
            className="font-medium text-brand-ink underline underline-offset-4 transition-colors duration-fast hover:text-card-foreground"
          >
            {zh ? "查看草稿" : "View draft"}
          </Link>
        </p>
      )}

      {/* First-Time User Starter Chips */}
      {showExamples && !value && !blockedHref && <FirstAiExamples home onChoose={(prompt) => openDraft(prompt, selectedProject?.value ?? null)} />}

      {/* Lightweight New-Project Dialog (preserves typed Spotlight draft!) */}
      <Dialog
        open={createOpen}
        onOpenChange={(next) => {
          if (creating) return;
          setCreateOpen(next);
          if (!next) setCreateConflictHref(null);
        }}
      >
        <DialogContent data-testid="spotlight-create-project-dialog" className="max-w-md p-6" hideClose={creating}>
          <DialogHeader>
            <DialogTitle>{zh ? "新建项目" : "New project"}</DialogTitle>
            <DialogDescription>
              {value.trim()
                ? zh
                  ? "创建后会保留你刚输入的草稿并直接打开项目对话。"
                  : "Your current draft will be carried straight into the new project's chat."
                : zh
                  ? "创建一个新的工作项目，随后可在此直接向 AI 发起协作。"
                  : "Create a new workspace project to start collaborating with AI."}
            </DialogDescription>
          </DialogHeader>

          {value.trim() && (
            <div className="rounded-control border border-border-subtle bg-muted/50 px-3 py-2 text-12 text-muted-foreground">
              <span className="font-medium text-card-foreground">{zh ? "将带入草稿：" : "Draft to carry: "}</span>
              <span className="line-clamp-2">{value.trim()}</span>
            </div>
          )}

          {createConflictHref && (
            <p role="alert" className="rounded-control bg-muted px-3 py-2 text-12 text-card-foreground">
              {zh ? "该项目已有未发送草稿，原文已保留。" : "This project already has a draft."}{" "}
              <Link href={createConflictHref} prefetch={false} className="font-medium text-brand-ink underline">
                {zh ? "查看原草稿" : "Open existing draft"}
              </Link>
            </p>
          )}

          <CreateProjectForm
            cancel={
              <Button type="button" variant="ghost" disabled={creating} onClick={() => setCreateOpen(false)}>
                {t("common.cancel")}
              </Button>
            }
            createProjectAction={handleCreateProject}
            errorMessage={(error) =>
              error instanceof ArchivedProjectError
                ? zh
                  ? "同名项目已归档，请换一个项目名。"
                  : "A project with that name was archived. Choose another name."
                : undefined
            }
            submitLabel={
              value.trim()
                ? zh
                  ? "创建并带入草稿"
                  : "Create and open draft"
                : zh
                  ? "创建并选中项目"
                  : "Create and select"
            }
          />
        </DialogContent>
      </Dialog>
    </section>
  );
}
