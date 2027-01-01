"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, ArrowUpRight, CodeXml, FolderOpen, Lightbulb, Plus, UserRound } from "lucide-react";
import { CreateProjectForm } from "@/components/project/create-project-form";
import { useSession } from "@/components/session/session-provider";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { workbenchThreadPath } from "@/lib/chat-workbench/project-scope";
import { seedComposerDraft } from "@/lib/chat-workbench/use-composer-draft";
import { isGuestLocalSession } from "@/lib/guest-chat-store";
import { useI18n } from "@/lib/i18n/provider";
import { isLocalOrg } from "@/lib/identity";
import { createProject, type CreateProjectInput } from "@/lib/live-projects";
import { isLocalAccountToken } from "@/lib/local-account";
import { PERSONAL_BILLING_ENTRY } from "@/lib/navigation";
import { writableProjectOptions } from "@/lib/writable-project-options";

class ArchivedProject extends Error {}

type Destination = "personal" | "existing" | "new";
type Project = { value: string; label: string };
type ProjectOptions = { state: "loading" } | { state: "failed" } | { state: "ready"; items: Project[] };

const targets = [
  { id: "personal", label: "个人对话", en: "Personal", icon: UserRound },
  { id: "existing", label: "已有项目", en: "Existing", icon: FolderOpen },
  { id: "new", label: "新建项目", en: "New project", icon: Plus },
] as const;

const intentions = [
  {
    label: "拆解需求",
    en: "Plan",
    example: "把团队会议的结论变成可跟踪的任务",
    sample: "Turn meeting decisions into trackable tasks",
    ask: "请先明确用户和核心场景，拆出最小可行版本、第一项开发任务及可验证的验收标准。",
    prompt:
      "Identify the user and scenario, scope a first version, and specify the first development task and its acceptance criteria.",
  },
  {
    label: "设计原型",
    en: "Prototype",
    example: "做一个小团队共用的发布看板",
    sample: "Build a shared release board for a small team",
    ask: "请设计一个可交互的最小原型，说明关键界面、操作路径和验证方式。",
    prompt: "Design a minimal interactive prototype. Describe key screens, interactions and how to test it.",
  },
  {
    label: "排查问题",
    en: "Debug",
    example: "在手机上返回任务列表后，筛选条件消失了",
    sample: "Returning to the task list on mobile clears the active filters",
    ask: "请列出需要补充的信息、最短复现步骤和验证修复的测试用例。",
    prompt: "List missing details, minimal reproduction steps and tests to verify a fix.",
  },
] as const;

// listProjects is scoped by membership. Home previews are capped and would omit older projects.
function useProjectOptions(orgId: string, userId: string, enabled: boolean) {
  const [options, setOptions] = useState<ProjectOptions>({ state: "loading" });
  const [revision, retry] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    setOptions({ state: "loading" });
    void writableProjectOptions(orgId, userId)
      .then((items) => {
        if (cancelled) return;
        setOptions({ state: "ready", items });
      })
      .catch(() => {
        if (!cancelled) setOptions({ state: "failed" });
      });
    return () => {
      cancelled = true;
    };
  }, [orgId, userId, enabled, revision]);
  return { options, retry: () => retry((n) => n + 1) };
}

function useSafeSession() {
  try {
    return useSession();
  } catch {
    return null;
  }
}

export function DevelopmentStart({ variant = "header" }: { variant?: "header" | "composer" } = {}) {
  const ctx = useSafeSession();
  if (!ctx?.session || !ctx.identity || ctx.identity.org.id !== ctx.session.currentOrgId) return null;
  const { session, identity } = ctx;
  return (
    <StartDialog
      key={JSON.stringify([session.userId, identity.org.id, identity.orgRole, variant])}
      allowCreation={["consultant", "lead", "admin"].includes(identity.orgRole)}
      orgId={identity.org.id}
      userId={session.userId}
      local={isLocalOrg(identity.org) || isLocalAccountToken(session.sessionToken)}
      guest={isGuestLocalSession(session.sessionToken)}
      variant={variant}
    />
  );
}

function StartDialog({
  orgId,
  userId,
  local,
  guest,
  allowCreation,
  variant = "header",
}: {
  orgId: string;
  userId: string;
  local: boolean;
  guest: boolean;
  allowCreation: boolean;
  variant?: "header" | "composer";
}) {
  const { locale, t } = useI18n();
  const zh = locale === "zh-CN";
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [target, choose] = useState<Destination>("personal");
  const [selection, pick] = useState("");
  const [intent, setIntent] = useState(0);
  const [goal, setGoal] = useState("");
  const [copyStatus, setCopyStatus] = useState<"copied" | "failed" | null>(null);
  const [busy, setBusy] = useState(false);
  const [conflict, setConflict] = useState<string | null>(null);
  const current = useRef(true);
  useEffect(() => {
    current.current = true;
    return () => {
      current.current = false;
    };
  }, []);
  const { options, retry } = useProjectOptions(orgId, userId, open && target === "existing");
  const selected = options.state === "ready" ? options.items.find((p) => p.value === selection) : undefined;
  const step = intentions[intent]!;
  const example = zh ? step.example : step.sample;
  const title =
    variant === "composer"
      ? zh
        ? "在项目中发起"
        : "Start in project"
      : zh
        ? "开始开发"
        : "Start building";
  const ready = !!goal.trim() && (target === "personal" || !!selected);
  const canCreate = target === "new" && !local && allowCreation;
  const projectsPath = guest ? "/projects?guest=1" : "/projects";

  const prompt = goal.trim() + "\n\n" + (zh ? step.ask : step.prompt);
  async function copyNewDraft() {
    try {
      await navigator.clipboard.writeText(prompt);
      setCopyStatus("copied");
    } catch {
      setCopyStatus("failed");
    }
  }

  function handoff(projectId: string | null) {
    const href = workbenchThreadPath(null, projectId);
    if (!seedComposerDraft({ orgId, userId, projectId, threadId: null }, prompt)) {
      setCopyStatus(null);
      setConflict(href);
      return false;
    }
    return true;
  }
  function openDraft() {
    if (!ready || busy) return;
    const projectId = target === "personal" ? null : selected!.value;
    if (handoff(projectId)) {
      setOpen(false);
      setGoal("");
      pick("");
      router.push(workbenchThreadPath(null, projectId));
    }
  }

  async function create(input: CreateProjectInput) {
    setBusy(true);
    try {
      const result = await createProject(input);
      // A switch of organization or user invalidates navigation as well as draft creation.
      if (!current.current) return null;
      // The creation API can replay a previously archived project of the same name.
      if (result.status === "archived") throw new ArchivedProject();
      if (goal.trim() && !handoff(result.id)) {
        // Creation succeeded: never allow retry to create a second copy of this project.
        choose("existing");
        pick(result.id);
        setBusy(false);
        return null;
      }
      setBusy(false);
      setOpen(false);
      setGoal("");
      choose("personal");
      return result;
    } catch (error) {
      if (current.current) setBusy(false);
      throw error;
    }
  }

  const goalField = (
    <div className="flex flex-col gap-2">
      <div className="flex min-h-7 flex-wrap items-center justify-between gap-2">
        <label htmlFor="home-dev-goal" className="text-13 font-medium">
          {zh ? "你想实现什么？" : "What do you want to build?"}
          {canCreate && <span className="ml-1 text-12 text-muted-foreground">{zh ? "可选" : "Optional"}</span>}
        </label>
        {!goal.trim() && (
          <Button
            type="button"
            size="xs"
            variant="ghost"
            disabled={busy}
            data-testid="start-example"
            onClick={() => {
              setGoal(example);
              setCopyStatus(null);
            }}
          >
            <Lightbulb size={14} aria-hidden />
            {zh ? "用个示例" : "Try an example"}
          </Button>
        )}
      </div>
      <Textarea
        id="home-dev-goal"
        data-testid="start-goal"
        value={goal}
        onChange={(event) => {
          setGoal(event.target.value);
          setCopyStatus(null);
        }}
        disabled={busy}
        maxLength={1600}
        rows={3}
        placeholder={(zh ? "例如，" : "For example, ") + example}
      />
      <div role="group" aria-label={zh ? "希望 AI 怎么帮忙" : "How should AI help?"} className="flex flex-wrap gap-1">
        {intentions.map((item, index) => (
          <Button
            type="button"
            key={item.en}
            variant={intent === index ? "secondary" : "ghost"}
            className="h-8 px-2.5 text-12"
            aria-pressed={intent === index}
            disabled={busy}
            onClick={() => {
              setIntent(index);
              setCopyStatus(null);
            }}
          >
            {zh ? item.label : item.en}
          </Button>
        ))}
      </div>
      <p className="text-12 leading-relaxed text-muted-foreground">{zh ? step.ask : step.prompt}</p>
    </div>
  );
  return (
    <div className={variant === "composer" ? "inline-flex min-w-0 items-center" : "mr-auto flex min-w-0 items-center gap-2"}>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (busy) return;
          if (!next) {
            setConflict(null);
            pick("");
          }
          setOpen(next);
        }}
      >
        <DialogTrigger asChild>
          {variant === "composer" ? (
            <button
              type="button"
              data-testid="composer-project-trigger"
              className="inline-flex h-7 items-center gap-1.5 rounded-pill border border-border bg-muted/50 px-2.5 text-12 font-medium text-muted-foreground transition-colors duration-fast hover:border-control-outline hover:bg-muted hover:text-card-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <FolderOpen size={13} aria-hidden />
              <span>{zh ? "指定项目 / 新建" : "Target project"}</span>
            </button>
          ) : (
            <Button data-testid="start-development" variant="primary" className="px-3">
              <CodeXml size={17} aria-hidden />
              {title}
            </Button>
          )}
        </DialogTrigger>
        <DialogContent
          data-testid="development-dialog"
          className="max-w-lg overflow-y-auto p-4 sm:p-6"
          hideClose={busy}
          onOpenAutoFocus={(event) => {
            const input = document.getElementById("home-dev-goal");
            if (input && target === "personal") {
              event.preventDefault();
              input.focus();
            }
          }}
        >
          <div className="space-y-1 pr-6">
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>
              {zh
                ? "先准备一份可编辑的 AI 对话草稿，由你确认发送。"
                : "Prepare an editable chat draft. You decide when to send it."}
            </DialogDescription>
          </div>
          {!local && (
            <div
              role="group"
              aria-label={zh ? "工作位置" : "Destination"}
              className={`grid gap-1 rounded-control bg-muted p-1 ${allowCreation ? "grid-cols-3" : "grid-cols-2"}`}
            >
              {targets
                .filter(({ id }) => allowCreation || id !== "new")
                .map(({ id, label, en, icon: Icon }) => (
                  <Button
                    type="button"
                    key={id}
                    size="sm"
                    variant={target === id ? "outline" : "ghost"}
                    className="h-9 min-w-0 px-1 text-12"
                    disabled={busy}
                    data-testid={"start-" + id}
                    aria-pressed={target === id}
                    onClick={() => {
                      if (target !== id) {
                        choose(id);
                        setConflict(null);
                        pick("");
                      }
                    }}
                  >
                    <Icon size={14} className="hidden sm:inline" aria-hidden />
                    {zh ? label : en}
                  </Button>
                ))}
            </div>
          )}
          {target === "existing" && (
            <div className="flex min-w-0 flex-col gap-2">
              {options.state === "loading" ? (
                <p role="status">{t("ui.loading")}</p>
              ) : options.state === "failed" ? (
                <div role="alert" className="text-13">
                  {zh ? "无法读取可用项目。" : "Could not load projects. "}
                  <Button variant="outline" size="sm" onClick={retry}>
                    {zh ? "重试" : "Retry"}
                  </Button>
                </div>
              ) : options.items.length ? (
                <Select
                  data-testid="start-project-picker"
                  className="h-10 min-w-0 max-w-full"
                  aria-label={zh ? "选择项目" : "Select a project"}
                  placeholder={zh ? "选择你参与的通用项目" : "Choose a project you belong to"}
                  options={options.items}
                  value={selection}
                  onValueChange={(id) => {
                    pick(id);
                    setConflict(null);
                  }}
                />
              ) : (
                <p className="text-13 text-muted-foreground" role="status">
                  {zh
                    ? "还没有可用的通用项目，可以先用个人对话。"
                    : "No writable general projects. You can start in personal chat."}
                </p>
              )}
            </div>
          )}
          {conflict && (
            <p className="rounded-control bg-muted p-3 text-13" role="alert" data-testid="start-conflict">
              {zh ? "这个对话已有草稿，原文已保留。" : "Your existing draft is safe. "}
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="mx-1"
                disabled={!goal.trim()}
                onClick={copyNewDraft}
              >
                {copyStatus === "copied" ? (zh ? "已复制" : "Copied") : zh ? "复制新草稿" : "Copy new draft"}
              </Button>
              <Link href={conflict} prefetch={false} className="font-medium text-primary underline">
                {zh ? "查看原草稿" : "Open existing draft"}
              </Link>
              {copyStatus === "failed" && (
                <span className="block">
                  {zh ? "请手动复制下方内容后再打开原草稿。" : "Copy the text below before opening the original draft."}
                </span>
              )}
            </p>
          )}
          {canCreate ? (
            <CreateProjectForm
              cancel={
                <Button type="button" variant="ghost" disabled={busy} onClick={() => setOpen(false)}>
                  {t("common.cancel")}
                </Button>
              }
              createProjectAction={create}
              errorMessage={(error) =>
                error instanceof ArchivedProject
                  ? zh
                    ? "同名项目已归档，请换一个项目名。"
                    : "A project with that name was archived. Choose another name."
                  : undefined
              }
              {...(goal.trim() ? { createdHref: (id: string) => workbenchThreadPath(null, id) } : {})}
              renderFields={(nameField) => (
                <>
                  {nameField}
                  {goalField}
                </>
              )}
              submitLabel={
                goal.trim() ? (zh ? "创建项目并打开草稿" : "Create and open draft") : zh ? "创建项目" : "Create project"
              }
            />
          ) : (
            <>
              {goalField}
              <Button
                data-testid="start-open-draft"
                variant="primary"
                className="h-10"
                disabled={!ready || !!conflict}
                onClick={openDraft}
              >
                {zh ? "在 AI 对话中打开草稿" : "Open draft in AI chat"}
                <ArrowRight size={16} aria-hidden />
              </Button>
            </>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-12 text-muted-foreground">
            <Link
              className="inline-flex min-h-7 items-center gap-1 underline-offset-4 transition-colors duration-fast hover:text-foreground hover:underline"
              href={projectsPath}
              prefetch={false}
            >
              <FolderOpen size={14} aria-hidden />
              {zh ? "查看全部项目" : "All projects"}
            </Link>
            {!local && (
              <Link
                href={PERSONAL_BILLING_ENTRY.href}
                prefetch={false}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={zh ? "查看额度与订阅，在新标签页打开" : "Credits and subscription, opens in a new tab"}
                className="inline-flex min-h-7 items-center gap-1 underline-offset-4 transition-colors duration-fast hover:text-foreground hover:underline"
                data-testid="start-billing"
              >
                {t("ui.creditsAndSubscription")}
                <ArrowUpRight size={14} aria-hidden />
              </Link>
            )}
          </div>
        </DialogContent>
      </Dialog>
      {variant === "header" && (
        <Link
          href={projectsPath}
          prefetch={false}
          className="hidden h-9 items-center gap-1.5 rounded-control px-2 text-13 text-muted-foreground transition-colors duration-fast hover:bg-muted hover:text-foreground sm:inline-flex"
        >
          <FolderOpen size={15} aria-hidden />
          {zh ? "我的项目" : "My projects"}
        </Link>
      )}
    </div>
  );
}
