"use client";

import * as React from "react";
import Link from "next/link";
import { AlertTriangle, CheckCircle2, FolderPlus, ShieldAlert } from "lucide-react";
import type { KgThreadKnowledgeSummary } from "@repo/contracts/chat-knowledge-graph";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { ApiError } from "@/lib/api-client";
import { listAgentDirectory } from "@/lib/agent-directory";
import { useI18n } from "@/lib/i18n/provider";
import { createMessage, createProjectThread, getAgentPanel } from "@/lib/live-chat";
import { createProject, listProjects, type ProjectListItem } from "@/lib/live-projects";

type ProjectsLoadState =
  | { readonly status: "loading" | "failed" | "denied" }
  | { readonly status: "ready"; readonly items: readonly ProjectListItem[] };

interface SlotDraft {
  readonly projectId: string;
  readonly title: string;
  readonly note: string;
  readonly creating: boolean;
  readonly newProjectName: string;
}

interface SavedReceipt {
  readonly slot: number;
  readonly projectId: string;
  readonly projectName: string;
  readonly threadId: string;
  readonly threadTitle: string;
}

const EMPTY_SLOT: SlotDraft = {
  projectId: "",
  title: "",
  note: "",
  creating: false,
  newProjectName: "",
};

function makeUuid(): string {
  if (typeof globalThis.crypto?.randomUUID === "function") {
    return globalThis.crypto.randomUUID();
  }
  return `00000000-0000-4000-8000-${String(Date.now()).padStart(12, "0").slice(-12)}`;
}

function defaultNoteTitle(isZh: boolean, projectName: string): string {
  return isZh ? `${projectName} 快速起步纪要` : `${projectName} quick-start note`;
}

function describeAudience(project: ProjectListItem, isZh: boolean): string {
  const names = (project.members ?? [])
    .map((m) => m.displayName.trim())
    .filter((n) => n.length > 0);
  if (names.length > 0) {
    return isZh
      ? `项目内共享对话 · 当前成员（${String(names.length)} 人）：${names.join("、")}`
      : `Project-shared conversation · Current members (${String(names.length)}): ${names.join(", ")}`;
  }
  return isZh
    ? "项目内共享对话 · 该项目全体授权成员可见"
    : "Project-shared conversation · Visible to authorized members of this project";
}

export function MyProjectsQuickStart({
  orgId,
  threads,
  onSaved,
}: {
  orgId: string;
  threads: readonly KgThreadKnowledgeSummary[];
  onSaved: () => void;
}) {
  const { locale } = useI18n();
  const isZh = locale === "zh-CN";

  const [projectsState, setProjectsState] = React.useState<ProjectsLoadState>({ status: "loading" });
  const [reloadNonce, setReloadNonce] = React.useState(0);
  const [slots, setSlots] = React.useState<readonly [SlotDraft, SlotDraft]>([EMPTY_SLOT, EMPTY_SLOT]);
  const [mode, setMode] = React.useState<"edit" | "preview">("edit");
  const [busySlotCreate, setBusySlotCreate] = React.useState<0 | 1 | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [receipts, setReceipts] = React.useState<readonly SavedReceipt[]>([]);

  // Reset all cross-project state immediately when active org changes (I-PB-1)
  React.useEffect(() => {
    setSlots([EMPTY_SLOT, EMPTY_SLOT]);
    setMode("edit");
    setErrorMsg(null);
    setReceipts([]);
    setProjectsState({ status: "loading" });
  }, [orgId]);

  React.useEffect(() => {
    if (!orgId) {
      setProjectsState({ status: "ready", items: [] });
      return;
    }
    let active = true;
    setProjectsState({ status: "loading" });
    void listProjects(orgId).then(
      (items) => {
        if (!active) return;
        setProjectsState({ status: "ready", items });
        const writable = items.filter((p) => p.status === "active" && p.readOnlyReason === null);
        setSlots((prev) => {
          const validIds = new Set(writable.map((p) => p.id));
          const p0 = validIds.has(prev[0].projectId) ? prev[0].projectId : (writable[0]?.id ?? "");
          const p1Candidate = validIds.has(prev[1].projectId) && prev[1].projectId !== p0
            ? prev[1].projectId
            : (writable.find((p) => p.id !== p0)?.id ?? "");
          return [
            { ...prev[0], projectId: p0 },
            { ...prev[1], projectId: p1Candidate },
          ];
        });
      },
      (err: unknown) => {
        if (!active) return;
        const denied = err instanceof ApiError && (err.status === 401 || err.status === 403);
        setProjectsState({ status: denied ? "denied" : "failed" });
      },
    );
    return () => {
      active = false;
    };
  }, [orgId, reloadNonce]);

  const updateSlot = (index: 0 | 1, patch: Partial<SlotDraft>) => {
    setSlots((prev) => {
      const next: [SlotDraft, SlotDraft] = [{ ...prev[0] }, { ...prev[1] }];
      next[index] = { ...next[index], ...patch };
      return next;
    });
  };

  const writableProjects = React.useMemo(
    () =>
      projectsState.status === "ready"
        ? projectsState.items.filter((p) => p.status === "active" && p.readOnlyReason === null)
        : [],
    [projectsState],
  );

  const readOnlyProjects = React.useMemo(
    () =>
      projectsState.status === "ready"
        ? projectsState.items.filter((p) => p.status !== "active" || p.readOnlyReason !== null)
        : [],
    [projectsState],
  );

  const projectById = React.useMemo(
    () => new Map(writableProjects.map((p) => [p.id, p])),
    [writableProjects],
  );

  const savedMemoryCountByProject = React.useMemo(() => {
    const counts = new Map<string, { threads: number; claims: number }>();
    for (const th of threads) {
      if (!th.projectId || th.claims <= 0) continue;
      const cur = counts.get(th.projectId) ?? { threads: 0, claims: 0 };
      counts.set(th.projectId, { threads: cur.threads + 1, claims: cur.claims + th.claims });
    }
    return counts;
  }, [threads]);

  const populatedEntries = React.useMemo(() => {
    const out: Array<{
      readonly slot: 0 | 1;
      readonly project: ProjectListItem;
      readonly title: string;
      readonly note: string;
    }> = [];
    ([0, 1] as const).forEach((idx) => {
      const s = slots[idx];
      const proj = projectById.get(s.projectId);
      const trimmedNote = s.note.trim();
      if (!proj || trimmedNote.length === 0) return;
      const effectiveTitle = s.title.trim() || defaultNoteTitle(isZh, proj.name);
      out.push({ slot: idx, project: proj, title: effectiveTitle, note: trimmedNote });
    });
    return out;
  }, [isZh, projectById, slots]);

  const handleCreateProject = async (index: 0 | 1) => {
    const name = slots[index].newProjectName.trim();
    if (!name || !orgId || busySlotCreate !== null) return;
    setBusySlotCreate(index);
    setErrorMsg(null);
    try {
      const created = await createProject({
        orgId,
        name,
        kind: "general",
        blueprintVersionId: null,
      });
      const refreshed = await listProjects(orgId);
      setProjectsState({ status: "ready", items: refreshed });
      updateSlot(index, {
        projectId: created.id,
        creating: false,
        newProjectName: "",
      });
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : (isZh ? "创建项目失败，请稍后重试。" : "Could not create project. Please try again."),
      );
    } finally {
      setBusySlotCreate(null);
    }
  };

  const handleClearAll = () => {
    setMode("edit");
    setErrorMsg(null);
    setSlots((prev) => [
      { ...prev[0], title: "", note: "", creating: false, newProjectName: "" },
      { ...prev[1], title: "", note: "", creating: false, newProjectName: "" },
    ]);
  };

  const handleConfirmWrite = async () => {
    if (populatedEntries.length === 0 || submitting) return;
    setSubmitting(true);
    setErrorMsg(null);
    const saved: SavedReceipt[] = [];
    try {
      let fallbackDirectoryAgentId: string | undefined;
      for (const entry of populatedEntries) {
        const createdThread = await createProjectThread(entry.project.id, entry.title);
        const panel = await getAgentPanel(createdThread.threadId, entry.project.id);
        let defaultAgentId = panel.agents[0]?.id;
        if (!defaultAgentId) {
          if (!fallbackDirectoryAgentId) {
            const dir = await listAgentDirectory({ locale });
            fallbackDirectoryAgentId = (dir.find((a) => a.readiness === "ready") ?? dir[0])?.agentId;
          }
          defaultAgentId = fallbackDirectoryAgentId;
        }
        if (!defaultAgentId) {
          throw new Error(
            isZh
              ? `项目「${entry.project.name}」当前无可用助手，未能写入纪要。`
              : `No available assistant in project "${entry.project.name}".`,
          );
        }
        await createMessage(createdThread.threadId, {
          clientMessageId: makeUuid(),
          text: entry.note,
          agentId: defaultAgentId,
        });
        saved.push({
          slot: entry.slot,
          projectId: entry.project.id,
          projectName: entry.project.name,
          threadId: createdThread.threadId,
          threadTitle: entry.title,
        });
      }
      setReceipts(saved);
      setMode("edit");
      setSlots((prev) => [
        { ...prev[0], title: "", note: "" },
        { ...prev[1], title: "", note: "" },
      ]);
      onSaved();
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : (isZh ? "写入项目纪要失败，请检查项目写权限后重试。" : "Failed to save project note."),
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (projectsState.status === "loading") {
    return (
      <section className="rounded-lg border border-border bg-card p-4 text-12 text-muted-foreground" role="status">
        {isZh ? "正在读取当前组织可用项目…" : "Loading projects in current organization…"}
      </section>
    );
  }

  if (projectsState.status === "denied") {
    return (
      <section className="rounded-lg border border-border bg-card p-4 text-12 text-destructive" role="alert">
        {isZh ? "你当前没有权限读取该组织的项目列表。" : "You do not have permission to read projects in this organization."}
      </section>
    );
  }

  if (projectsState.status === "failed") {
    return (
      <section className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-card p-4 text-12" role="alert">
        <span className="text-destructive">
          {isZh ? "暂时读不到项目列表，请重试。" : "Could not load project list."}
        </span>
        <Button size="xs" variant="outline" onClick={() => setReloadNonce((n) => n + 1)}>
          {isZh ? "重试" : "Retry"}
        </Button>
      </section>
    );
  }

  return (
    <section
      className="flex flex-col gap-4 rounded-lg border border-border bg-card p-4"
      data-testid="brief-quick-seed"
      aria-labelledby="brief-quick-seed-heading"
    >
      <header className="flex flex-col gap-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="brief-quick-seed-heading" className="text-14 font-semibold">
            {isZh ? "用两段项目材料快速开始" : "Quick start with two project notes"}
          </h2>
          <Badge tone="outline">
            {isZh ? "未选项目零读取 · 提交前先预览范围" : "Zero reads on unselected · Preview before saving"}
          </Badge>
        </div>
        <p className="text-12 text-muted-foreground">
          {isZh
            ? "选择两个你负责的本机项目（或当场新建），分别粘贴一小段已获授权的会议纪要。写入前会先预览目的地与项目成员可见范围，取消不会写入任何内容。"
            : "Pick two local projects you manage (or create new ones) and paste a short authorized meeting note into each. You will preview the destination and member visibility before anything is written."}
        </p>
      </header>

      {writableProjects.length === 0 ? (
        <div
          className="flex flex-col gap-1 rounded-md border border-border-subtle bg-muted px-3 py-2.5 text-12"
          data-testid="brief-no-projects-banner"
        >
          <p className="font-medium">
            {isZh ? "当前组织还没有可写入的项目" : "No writable projects in this organization yet"}
          </p>
          <p className="text-muted-foreground">
            {isZh
              ? "下一步：直接在下方点击「新建本机项目」创建两个活跃项目（例如「星河」和「杉木」），再各粘贴一段授权纪要即可开始。"
              : "Next step: click “Create local project” below to create two active projects, then paste an authorized note into each."}
          </p>
        </div>
      ) : null}

      {receipts.length > 0 ? (
        <div
          className="flex flex-col gap-2 rounded-md border border-border-subtle bg-muted p-3 text-12"
          data-testid="brief-quick-seed-receipts"
        >
          <div className="flex items-center gap-1.5 font-medium">
            <CheckCircle2 aria-hidden className="h-4 w-4 text-primary" />
            <span>
              {isZh
                ? `已写入 ${String(receipts.length)} 个项目对话，后台记忆抽取已排队：`
                : `Saved to ${String(receipts.length)} project conversation(s); memory extraction queued:`}
            </span>
          </div>
          <ul className="flex flex-col gap-1">
            {receipts.map((r) => (
              <li key={r.threadId} className="flex flex-wrap items-center gap-2">
                <span>
                  {isZh ? `项目「${r.projectName}」 · ${r.threadTitle}` : `Project "${r.projectName}" · ${r.threadTitle}`}
                </span>
                <Link
                  href={`/chat/${encodeURIComponent(r.threadId)}?projectId=${encodeURIComponent(r.projectId)}`}
                  className="text-primary underline"
                >
                  {isZh ? "打开该项目对话查看原文" : "Open project conversation"}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {errorMsg ? (
        <p role="alert" className="text-12 text-destructive" data-testid="brief-quick-seed-error">
          {errorMsg}
        </p>
      ) : null}

      {mode === "edit" ? (
        <>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {([0, 1] as const).map((idx) => {
              const slot = slots[idx];
              const otherSelectedId = slots[idx === 0 ? 1 : 0].projectId;
              const options = [
                { value: "", label: isZh ? "未选择项目" : "No project selected" },
                ...writableProjects
                  .filter((p) => p.id !== otherSelectedId || p.id === slot.projectId)
                  .map((p) => ({ value: p.id, label: p.name })),
              ];
              const selectedProject = projectById.get(slot.projectId) ?? null;
              const memoryStats = selectedProject
                ? (savedMemoryCountByProject.get(selectedProject.id) ?? { threads: 0, claims: 0 })
                : null;

              return (
                <div
                  key={idx}
                  className="flex flex-col gap-2.5 rounded-md border border-border-subtle bg-panel p-3"
                  data-testid={`brief-quick-seed-slot-${String(idx)}`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-13 font-medium">
                      {isZh ? `材料 ${String(idx + 1)}` : `Material ${String(idx + 1)}`}
                    </span>
                    {!slot.creating ? (
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        onClick={() => updateSlot(idx, { creating: true, newProjectName: "" })}
                        data-testid={`brief-quick-seed-create-toggle-${String(idx)}`}
                      >
                        <FolderPlus aria-hidden className="mr-1 h-3.5 w-3.5" />
                        {isZh ? "新建本机项目" : "Create local project"}
                      </Button>
                    ) : null}
                  </div>

                  {slot.creating ? (
                    <div className="flex flex-wrap items-center gap-2" data-testid={`brief-quick-seed-create-form-${String(idx)}`}>
                      <Input
                        value={slot.newProjectName}
                        onChange={(ev) => updateSlot(idx, { newProjectName: ev.target.value })}
                        placeholder={isZh ? "输入新项目名称（如：星河）" : "New project name"}
                        aria-label={isZh ? `新建项目 ${String(idx + 1)} 名称` : `New project ${String(idx + 1)} name`}
                        className="min-w-0 flex-1"
                        data-testid={`brief-quick-seed-create-name-${String(idx)}`}
                      />
                      <Button
                        type="button"
                        size="xs"
                        variant="primary"
                        disabled={busySlotCreate !== null || slot.newProjectName.trim().length === 0}
                        onClick={() => void handleCreateProject(idx)}
                        data-testid={`brief-quick-seed-create-submit-${String(idx)}`}
                      >
                        {isZh ? "创建并选中" : "Create"}
                      </Button>
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        disabled={busySlotCreate !== null}
                        onClick={() => updateSlot(idx, { creating: false, newProjectName: "" })}
                        data-testid={`brief-quick-seed-create-cancel-${String(idx)}`}
                      >
                        {isZh ? "取消" : "Cancel"}
                      </Button>
                    </div>
                  ) : (
                    <Select
                      value={slot.projectId}
                      options={options}
                      onValueChange={(val) => updateSlot(idx, { projectId: val })}
                      placeholder={isZh ? "选择目标项目…" : "Select target project…"}
                      aria-label={isZh ? `选择材料 ${String(idx + 1)} 的目标项目` : `Select target project for material ${String(idx + 1)}`}
                      className="w-full"
                      data-testid={`brief-quick-seed-select-${String(idx)}`}
                    />
                  )}

                  {selectedProject ? (
                    <p className="text-11 text-muted-foreground" data-testid={`brief-quick-seed-audience-${String(idx)}`}>
                      {describeAudience(selectedProject, isZh)}
                    </p>
                  ) : null}

                  {selectedProject && memoryStats && memoryStats.claims === 0 ? (
                    <div
                      className="flex flex-col gap-1 rounded border border-border-subtle bg-card px-2.5 py-2 text-11 text-muted-foreground"
                      data-testid={`brief-empty-project-next-step-${String(idx)}`}
                    >
                      <span>
                        {isZh
                          ? `「${selectedProject.name}」还没有已记下的对话或纪要。下一步：在下方粘贴一段已获授权的纪要预览并写入，或打开项目工作台添加第一份材料。`
                          : `"${selectedProject.name}" has no saved conversation memories yet. Next step: paste an authorized note below to preview and save, or open the project workspace.`}
                      </span>
                      <Link
                        href={`/projects/${encodeURIComponent(selectedProject.id)}`}
                        className="w-fit text-primary underline"
                      >
                        {isZh ? `打开「${selectedProject.name}」项目工作台` : `Open "${selectedProject.name}" workspace`}
                      </Link>
                    </div>
                  ) : null}

                  <Input
                    value={slot.title}
                    onChange={(ev) => updateSlot(idx, { title: ev.target.value })}
                    placeholder={
                      selectedProject
                        ? defaultNoteTitle(isZh, selectedProject.name)
                        : (isZh ? "纪要对话标题（可选）" : "Conversation title (optional)")
                    }
                    aria-label={isZh ? `材料 ${String(idx + 1)} 对话标题` : `Material ${String(idx + 1)} title`}
                    disabled={!selectedProject}
                    data-testid={`brief-quick-seed-title-${String(idx)}`}
                  />

                  <Textarea
                    rows={4}
                    value={slot.note}
                    onChange={(ev) => updateSlot(idx, { note: ev.target.value })}
                    placeholder={
                      isZh
                        ? "粘贴该项目已获授权的纪要（例如：周二客户确认把验收改到周四 15:00–16:00，由我主持…）"
                        : "Paste an authorized note for this project…"
                    }
                    aria-label={isZh ? `材料 ${String(idx + 1)} 纪要正文` : `Material ${String(idx + 1)} note body`}
                    disabled={!selectedProject}
                    data-testid={`brief-quick-seed-note-${String(idx)}`}
                  />
                </div>
              );
            })}
          </div>

          {readOnlyProjects.length > 0 ? (
            <p className="text-11 text-muted-foreground" data-testid="brief-readonly-projects">
              {isZh
                ? `只读项目（不可写入新纪要）：${readOnlyProjects.map((p) => `${p.name}（${p.readOnlyReason === "org-disabled" ? "组织已停用" : "已归档"}）`).join("、")}`
                : `Read-only projects (not writable): ${readOnlyProjects.map((p) => p.name).join(", ")}`}
            </p>
          ) : null}

          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={handleClearAll}
              disabled={slots[0].note === "" && slots[1].note === "" && slots[0].title === "" && slots[1].title === ""}
              data-testid="brief-quick-seed-clear-btn"
            >
              {isZh ? "取消并清空" : "Clear"}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="primary"
              disabled={populatedEntries.length === 0}
              onClick={() => {
                setErrorMsg(null);
                setMode("preview");
              }}
              data-testid="brief-quick-seed-preview-btn"
            >
              {isZh ? "预览目的地与访问范围" : "Preview destination & access scope"}
            </Button>
          </div>
        </>
      ) : (
        <div
          className="flex flex-col gap-3 rounded-md border border-border bg-muted p-3.5"
          data-testid="brief-quick-seed-preview"
        >
          <div className="flex items-start gap-2 rounded border border-border-subtle bg-card p-2.5 text-12">
            <ShieldAlert aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
            <div className="flex flex-col gap-0.5" data-testid="brief-quick-seed-visibility-warning">
              <span className="font-medium">
                {isZh
                  ? "写入目标项目后，该项目成员可能看到此纪要"
                  : "Once saved to the target project, members of that project may see this note"}
              </span>
              <span className="text-11 text-muted-foreground">
                {isZh
                  ? "请逐项核对下方的目标项目、新建对话位置与可见成员范围；未选中的项目不会被读取或写入。"
                  : "Verify each target project, conversation destination, and member audience below. Unselected projects are neither read nor modified."}
              </span>
            </div>
          </div>

          <ul className="flex flex-col gap-2.5">
            {populatedEntries.map((entry) => (
              <li
                key={entry.slot}
                className="flex flex-col gap-1.5 rounded border border-border-subtle bg-card p-3 text-12"
                data-testid={`brief-quick-seed-preview-card-${String(entry.slot)}`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold">
                    {isZh
                      ? `目的地：项目「${entry.project.name}」 → 新建项目对话「${entry.title}」`
                      : `Destination: Project "${entry.project.name}" → New conversation "${entry.title}"`}
                  </span>
                  <Badge tone="outline">
                    {isZh ? `${String(entry.note.length)} 字` : `${String(entry.note.length)} chars`}
                  </Badge>
                </div>
                <p className="flex items-center gap-1 text-11 text-muted-foreground">
                  <AlertTriangle aria-hidden className="h-3.5 w-3.5 shrink-0 text-warning" />
                  <span>{describeAudience(entry.project, isZh)}</span>
                </p>
                <p className="whitespace-pre-wrap rounded bg-muted px-2.5 py-2 text-12">
                  {entry.note}
                </p>
              </li>
            ))}
          </ul>

          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={submitting}
              onClick={handleClearAll}
              data-testid="brief-quick-seed-cancel-btn"
            >
              {isZh ? "取消写入" : "Cancel without saving"}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={submitting}
              onClick={() => setMode("edit")}
              data-testid="brief-quick-seed-back-btn"
            >
              {isZh ? "返回修改" : "Back to edit"}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="primary"
              disabled={submitting}
              onClick={() => void handleConfirmWrite()}
              data-testid="brief-quick-seed-confirm-btn"
            >
              {submitting
                ? (isZh ? "正在写入…" : "Saving…")
                : (isZh ? "确认写入目标项目" : "Confirm & save to target projects")}
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
