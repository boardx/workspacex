"use client";
import { RESOURCE_GRID_CLASS, RESOURCE_PAGE_CLASS, ResourcePageHeader } from "@/components/ui/resource-card";
import * as React from "react";
import { useI18n } from "@/lib/i18n/provider";
import { translate } from "@/lib/i18n/messages";
import type { Locale } from "@/lib/i18n/locale";
import Link from "next/link";
import { Search, Plus, MoreHorizontal, Pencil, AlertTriangle, Check, Link2, LayoutGrid, List as ListIcon, X, Tag as TagIcon, Brain } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { ProjectMemberAvatars } from "./project-member-avatars";
import { FolderOpen } from "lucide-react";
import { ResourceCard } from "@/components/ui/resource-card";
import { TagFilterBar } from "@/components/ui/tag-filter-bar";
import { InlineTagEditor } from "@/components/ui/inline-tag-editor";
import { aggregateTags, matchesQuery, matchesTags, searchPlaceholder } from "@/lib/tag-utils";
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "@/components/ui/menu";
import { StateShell } from "@/components/state/state-shell";
import { ApiError } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import { useSession } from "@/components/session/session-provider";
import { isAidtModuleEnabled } from "@/lib/aidt-module-config";
import { isAidtProject } from "@/lib/project-aidt";
import { CreateProjectDialog } from "@/components/project/create-project-dialog";
import {
  projectKindLabel,
  projectStatusLabel,
  PROJECT_TAGS_MAX,
  PROJECT_TAG_MAX_LENGTH,
  archiveProject,
  listProjects,
  renameProject,
  unarchiveProject,
  updateProjectTags,
  type ProjectListItem,
} from "@/lib/live-projects";
import {
  createGuestProject,
  isGuestWorkspaceSession,
  listGuestProjects,
  renameGuestProject,
  setGuestProjectStatus,
  updateGuestProjectTags,
} from "@/lib/guest-workspace-store";

const VIEW_MODE_STORAGE_KEY = "projects-view-mode";
type ViewMode = "card" | "list";

/**
 * 项目列表主体（F353 从 mock 切到真实数据 → F185 2026-08-16 delta：去掉「我在里面/
 * 我管着它」两段式分组，改扁平列表 + tags + 卡片/列表视图切换）。
 *
 * ⚠ 为什么不是「保留原型卡片，只换数据源」：契约 `ProjectListItem` 只有六个字段
 * （id/name/kind/status/readOnlyReason/tags），原型卡片（`ProjectSummary`，见
 * `lib/mock/projects.ts`）画的 `readiness`/`stageProgress`/`schedule`/`owner`/
 * `priority` 全部**没有出处**。这次按 F185 的裁决把两段式改成扁平数组，
 * 原有的「我在里面」「我管着它」分组文案随之整体去掉——不是漏画，是契约层面
 * 已经不再区分（见 `requirements/00-project/OPEN-QUESTIONS.md` 「🔁 2026-08-16 delta」）。
 *
 * 视图模式（卡片/列表）是纯前端展示偏好，存 `localStorage`，不是契约字段，不写回后端。
 * 标签筛选同理：响应体只带 `tags: string[]`，筛不筛、怎么筛是 UI 决定（usecases.md
 * UC-P2「分区是展示决定不是响应体决定」原文延续到 tags 上）。
 *
 * `orgId` 来自根级 SessionProvider 已解析的真实 current-org，不再由用户手填，也不在
 * 项目页内重复维护第二套登录状态。
 */
export function ProjectsScreen() {
  const { t, locale } = useI18n();
  const { session, identity } = useSession();
  const isGuest = isGuestWorkspaceSession(session?.sessionToken);
  const canRename = isGuest || identity?.orgRole === "lead" || identity?.orgRole === "admin";
  if (!session) throw new Error("ProjectsScreen requires an authenticated session");
  const orgId = session.currentOrgId;

  const [projects, setProjects] = React.useState<ProjectListItem[] | null>(null);
  const [listError, setListError] = React.useState<boolean>(false);
  const [listBusy, setListBusy] = React.useState(false);
  const [guestFallback, setGuestFallback] = React.useState(false);
  const [guestProjectName, setGuestProjectName] = React.useState("");

  const [createOpen, setCreateOpen] = React.useState(false);
  // 受控弹窗没有 DialogTrigger：自己记住是谁打开的，关闭后把键盘焦点还给它（否则焦点落回 <body>，键盘用户要重新从头 Tab）。
  const createTriggerRef = React.useRef<HTMLElement | null>(null);
  const openCreate = () => {
    createTriggerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setCreateOpen(true);
  };
  const [query, setQuery] = React.useState("");
  const [activeTags, setActiveTags] = React.useState<readonly string[]>([]);
  const [status, setStatus] = React.useState<ProjectListItem["status"]>("active");
  const selectStatus = (next: ProjectListItem["status"]) => {
    if (next === status) return;
    setActiveTags([]);
    setStatus(next);
  };

  const [viewMode, setViewMode] = React.useState<ViewMode>("card");
  React.useEffect(() => {
    const stored = window.localStorage.getItem(VIEW_MODE_STORAGE_KEY);
    if (stored === "card" || stored === "list") setViewMode(stored);
  }, []);
  const setView = (mode: ViewMode) => {
    setViewMode(mode);
    window.localStorage.setItem(VIEW_MODE_STORAGE_KEY, mode);
  };

  const refresh = React.useCallback(async (org: string) => {
    if (org === "") return;
    setListBusy(true);
    setListError(false);
    try {
      const out = await listProjects(org);
      setGuestFallback(false);
      setProjects(isAidtModuleEnabled() ? out.filter((project) => !isAidtProject(project)) : out);
    } catch {
      if (isGuest) {
        setGuestFallback(true);
        setListError(false);
        setProjects(listGuestProjects());
      } else {
        setListError(true);
        setProjects(null);
      }
    } finally {
      setListBusy(false);
    }
  }, [isGuest]);

  // current-org changes only through the signed switch operation; each change reloads this list.
  React.useEffect(() => {
    setProjects(null);
    void refresh(orgId);
  }, [orgId, refresh]);

  // The service orders the accessible list by last update. Filtering preserves that order.
  const scopedProjects = React.useMemo(() => projects?.filter((project) => project.status === status) ?? [], [projects, status]);
  const tagOptions = React.useMemo(
    () => [...aggregateTags(scopedProjects).entries()].map(([tag, count]) => ({ tag, count })),
    [scopedProjects],
  );

  /** 当前是不是处在「被筛选」的状态——决定空列表该说哪句话。 */
  const filtering = query.trim() !== "" || activeTags.length > 0;

  const visible = React.useMemo(() => {
    const q = query.trim();
    return scopedProjects
      .filter((p) => matchesQuery(q, [p.name], p.tags))
      .filter((p) => matchesTags(p.tags, activeTags));
  }, [scopedProjects, query, activeTags]);


  return (
    <div className={`${RESOURCE_PAGE_CLASS} flex flex-col gap-6`} data-testid="projects-screen">
      <ResourcePageHeader title={t("ui.projects")} description={t("projects.description")} action={status === "active" ? (
        <Button variant="primary" data-testid="projects-new" onClick={openCreate}>
          <Plus aria-hidden className="size-4" />{t("projects.new")}
        </Button>
      ) : undefined} />

      <section aria-label={t("projects.filters")} className="space-y-3 border-b border-border-subtle pb-3">
        <div className="flex flex-wrap justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center rounded-md border border-border p-0.5" role="group" aria-label={t("projects.statusFilter")}>
              <Button size="sm" variant={status === "active" ? "primary" : "ghost"} aria-pressed={status === "active"} data-testid="projects-status-active" onClick={() => selectStatus("active")}>
                {t("projects.activeList")}
              </Button>
              <Button size="sm" variant={status === "archived" ? "primary" : "ghost"} aria-pressed={status === "archived"} data-testid="projects-status-archived" onClick={() => selectStatus("archived")}>
                {t("projects.archivedList")}
              </Button>
            </div>
            <Button
              size="sm"
              variant="outline"
              data-testid="projects-refresh"
              onClick={() => refresh(orgId)}
              disabled={listBusy}
            >
              {listBusy ? t("ui.loading") : t("common.refresh")}
            </Button>
            <div className="flex items-center rounded-md border border-border p-0.5" role="group" aria-label={t("projects.viewSwitch")}>
              <Button
                size="icon"
                variant={viewMode === "card" ? "primary" : "ghost"}
                aria-pressed={viewMode === "card"}
                data-testid="projects-view-toggle-card"
                onClick={() => setView("card")}
                className="h-7 w-7"
              >
                <LayoutGrid aria-hidden className="h-3.5 w-3.5" />
                <span className="sr-only">{t("projects.cardView")}</span>
              </Button>
              <Button
                size="icon"
                variant={viewMode === "list" ? "primary" : "ghost"}
                aria-pressed={viewMode === "list"}
                data-testid="projects-view-toggle-list"
                onClick={() => setView("list")}
                className="h-7 w-7"
              >
                <ListIcon aria-hidden className="h-3.5 w-3.5" />
                <span className="sr-only">{t("projects.listView")}</span>
              </Button>
            </div>
          </div>
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <div className="relative min-w-0 flex-1 sm:flex-none">
              <Search aria-hidden className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={searchPlaceholder(t("ui.projects"), locale)}
                aria-label={t("projects.search")}
                data-testid="projects-search"
                className="h-9 w-full pl-7 sm:w-56"
              />
            </div>
          </div>
        </div>

        {tagOptions.length > 0 ? (
          <div data-testid="projects-tag-filters">
            <TagFilterBar tags={tagOptions} selected={activeTags} onChange={setActiveTags} prefix="projects" business={t("ui.projects")} />
          </div>
        ) : null}
      </section>

      {listError ? (
        <div data-testid="projects-list-error">
          <StateShell
            state="dep-failed"
            depFailure={{ what: t("projects.listUnavailable"), retry: () => void refresh(orgId) }}
          >{null}</StateShell>
        </div>
      ) : null}

      {projects === null && listError ? null : projects === null ? (
        <div
          data-testid="projects-list-empty-state"
          className="rounded-lg border border-dashed border-border py-10 text-center text-12 text-muted-foreground"
        >
          {listBusy ? t("ui.loading") : t("projects.noOrganizationProjects")}
        </div>
      ) : visible.length === 0 ? (
        /*
          两种「什么都没有」必须分开说（#3872 R1）。

          改之前这里只有两个字：「空列表」。它同时被用在「你还没有建过项目」和
          「搜索/标签筛掉了全部」两种处境上——而这两种处境下用户该做的事完全相反：
          前者要建一个，后者要把筛选条件去掉。把它们合并成同一句话，等于什么都没说。
          而且「空列表」是开发者的词，不是产品的词；新用户装完应用第一眼看到的就是它。
        */
        <div
          data-testid="projects-list-empty"
          className="rounded-lg border border-dashed border-border px-6 py-10 text-center"
        >
          {filtering ? (
            <>
              <p className="text-13 text-card-foreground">{t("projects.noMatches")}</p>
              <p className="mt-1 text-12 text-muted-foreground">
                {t("projects.filteredCount", { count: scopedProjects.length })}
              </p>
              <Button
                size="sm"
                variant="outline"
                className="mt-3"
                data-testid="projects-empty-clear-filters"
                onClick={() => { setQuery(""); setActiveTags([]); }}
              >
                {t("projects.clearFilters")}
              </Button>
            </>
          ) : status === "archived" ? (
            <p className="text-13 text-card-foreground">{t("projects.emptyArchived")}</p>
          ) : (
            <>
              <p className="text-13 text-card-foreground">{t("projects.emptyTitle")}</p>
              <p className="mt-1 text-12 leading-relaxed text-muted-foreground">
                {t("projects.emptyDescription")}
                <br />
                {t("projects.chatAlternative")}
              </p>
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                <Button variant="primary" onClick={openCreate} data-testid="projects-empty-create"><Plus aria-hidden className="size-4" />{t("projects.new")}</Button>
                <Button variant="outline" asChild><Link href="/chat">{t("projects.goToChat")}</Link></Button>
              </div>
            </>
          )}
        </div>
      ) : viewMode === "card" ? (
        <ul className={RESOURCE_GRID_CLASS} data-testid="projects-list">
          {visible.map((p) => (
            <ProjectRealCard key={p.id} project={p} orgId={orgId} canRename={canRename} guestMode={guestFallback} layout="card" onChanged={() => void refresh(orgId)} />
          ))}
        </ul>
      ) : (
        <ul className="flex flex-col gap-2" data-testid="projects-list">
          {visible.map((p) => (
            <ProjectRealCard key={p.id} project={p} orgId={orgId} canRename={canRename} guestMode={guestFallback} layout="list" onChanged={() => void refresh(orgId)} />
          ))}
        </ul>
      )}

      {guestFallback ? (
        <Dialog
          open={createOpen}
          onOpenChange={(next) => {
            setCreateOpen(next);
            if (!next) setGuestProjectName("");
          }}
        >
          <DialogContent
            data-testid="project-new"
            data-mode="guest-local"
            onCloseAutoFocus={(event) => { event.preventDefault(); createTriggerRef.current?.focus(); }}
          >
            <DialogTitle data-testid="project-new-title">{t("projects.new")}</DialogTitle>
            <DialogDescription>{t("projects.createDescription")}</DialogDescription>
            <form
              className="space-y-3"
              onSubmit={(event) => {
                event.preventDefault();
                const trimmed = guestProjectName.trim();
                if (!trimmed) return;
                createGuestProject({ name: trimmed });
                setGuestProjectName("");
                setCreateOpen(false);
                setProjects(listGuestProjects());
              }}
            >
              <label className="block space-y-1 text-13">
                <span>{t("projects.name")}</span>
                <Input
                  autoFocus
                  data-testid="project-new-name"
                  value={guestProjectName}
                  onChange={(event) => setGuestProjectName(event.target.value)}
                />
              </label>
              <DialogFooter>
                <Button type="button" size="sm" variant="ghost" data-testid="project-new-cancel" onClick={() => setCreateOpen(false)}>
                  {t("common.cancel")}
                </Button>
                <Button type="submit" size="sm" variant="primary" data-testid="project-new-create" disabled={!guestProjectName.trim()}>
                  {t("projects.new")}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      ) : (
        /* #4743：新建项目走弹窗（同系统其它创建弹窗），不再跳独立页 */
        <CreateProjectDialog
          open={createOpen}
          onOpenChange={setCreateOpen}
          onCloseAutoFocus={(event) => { event.preventDefault(); createTriggerRef.current?.focus(); }}
        />
      )}
    </div>
  );
}

/**
 * 真实项目卡——只画契约有出处的字段（id/name/kind/status/readOnlyReason/tags）。
 * 没有「准备度」「环节进度」这些原型字段，因为契约根本不提供它们。
 *
 * ⋯ 菜单提供项目改名、复制链接、归档与恢复。
 * F185：加标签编辑（增/删，整体替换语义）；`layout` 控制卡片/列表两种密度，
 * 同一份逻辑与 testid，不另外维护第二份组件。
 * F09：⋯ 菜单改走 `components/ui/menu.tsx`（Radix DropdownMenu 别名）——此前是手写
 * `open` state（且此前**没有**外点关闭/Esc 关闭，Radix 原生补上了这个此前缺失的行为）。
 * 归档二次确认子态（`confirming`）用 `onSelect` preventDefault 承接，不让 Radix
 * 「选中即自动关闭」抢走本组件自己的 confirming/busy/error 状态机（F01 当初把这个
 * 文件判定为高风险暂缓，F09 验证过 Radix 受控 `open` + preventDefault 能干净承接）。
 */
function ProjectRealCard({
  project, orgId, canRename, guestMode = false, layout, onChanged,
}: { project: ProjectListItem; orgId: string; canRename: boolean; guestMode?: boolean; layout: "card" | "list"; onChanged: () => void }) {
  const { t, locale } = useI18n();
  const enterHref = guestMode
    ? `/projects/${project.id}?org=${encodeURIComponent(orgId)}&guest=1`
    : `/projects/${project.id}?org=${encodeURIComponent(orgId)}`;
  const brainHref = `/project/${project.id}/brain?guest=1`;
  const archived = project.status === "archived";

  const [open, setOpen] = React.useState(false);
  const [confirming, setConfirming] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<{ cause: unknown } | null>(null);

  const [editing, setEditing] = React.useState(false);
  const [name, setName] = React.useState(project.name);
  const [savingName, setSavingName] = React.useState(false);
  const [nameError, setNameError] = React.useState<{ cause: unknown } | null>(null);
  const editable = canRename && !archived && project.readOnlyReason === null;

  async function saveName(event: React.FormEvent) {
    event.preventDefault();
    const nextName = name.trim();
    if (!editable || savingName || !nextName || nextName === project.name) return;
    setSavingName(true);
    setNameError(null);
    try {
      if (guestMode) renameGuestProject(project.id, nextName);
      else await renameProject(project.id, nextName);
      setEditing(false);
      onChanged();
    } catch (cause) {
      setNameError({ cause });
    } finally {
      setSavingName(false);
    }
  }

  const close = () => { setOpen(false); setConfirming(false); };

  const [copied, setCopied] = React.useState(false);
  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/projects/${project.id}`);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);            // 剪贴板不可用（非安全上下文等）：不假装成功
    }
  };

  const submit = async () => {
    if (busy) return;               // 提交进行中不发第二个请求
    setBusy(true);
    setError(null);
    try {
      if (guestMode) setGuestProjectStatus(project.id, archived ? "active" : "archived");
      else if (archived) await unarchiveProject(project.id);
      else await archiveProject(project.id);
      close();
      onChanged();                  // 刷新列表：readOnlyReason/status 由后端说了算
    } catch (e) {
      setError({ cause: e });
    } finally {
      setBusy(false);
    }
  };

  return (
    <li>
      <ResourceCard
        testId={`projects-card-${project.id}`}
        headingLevel={2}
        className={layout === "card" ? "hover:border-primary/40 hover:shadow-md" : undefined}
        leading={layout === "card" && <span className="flex size-10 items-center justify-center rounded-lg bg-accent text-accent-foreground"><FolderOpen aria-hidden className="size-5" /></span>}
        meta={layout === "card" && !!project.members?.length && <ProjectMemberAvatars members={project.members} />}
        layout={layout === "list" ? "list" : "grid"}
        title={project.name}
        titleTestId={`projects-card-${project.id}-name`}
        subtitle={projectKindLabel(project.kind, locale)}
        badges={
          <>
        <Badge tone={project.status === "active" ? "primary" : "outline"} data-testid={`projects-card-${project.id}-status`}>
          {projectStatusLabel(project.status, locale)}
        </Badge>
        {project.readOnlyReason !== null ? (
          <Badge tone="outline" data-testid={`projects-card-${project.id}-readonly`}>
            {t("projects.readOnly", { reason: project.readOnlyReason === "archived" ? projectStatusLabel("archived", locale) : t("projects.organizationDisabled") })}
          </Badge>
        ) : null}
          </>
        }
        menu={
        <Menu
          open={open}
          onOpenChange={(next) => {
            setOpen(next);
            setConfirming(false);
            setError(null);
          }}
        >
          <MenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              aria-label={t("projects.more")}
              data-testid={`projects-card-${project.id}-more`}
            >
              <MoreHorizontal aria-hidden className="h-4 w-4" />
            </Button>
          </MenuTrigger>
          <MenuContent align="end" sideOffset={4} data-testid={`projects-more-menu-${project.id}`} className="w-64">
            {confirming ? (
              <div className="flex flex-col gap-2 p-2" data-testid={`projects-archive-confirm-${project.id}`}>
                <p className="text-12 font-medium">
                  {archived ? t("projects.confirmRestoreQuestion") : t("projects.confirmArchiveQuestion")}
                </p>
                <div className="rounded-md border border-warning/30 bg-warning/5 p-2">
                  {archived ? (
                    <p className="text-11 text-muted-foreground">{t("projects.restoreEffect")}</p>
                  ) : (
                    <>
                      <p className="text-11 font-medium text-warning-foreground">{t("projects.archiveEffects")}</p>
                      {/* 这几条都来自 F124（已 passing）真实验证过的归档语义，不是文案想象 */}
                      <ul className="mt-1 flex list-disc flex-col gap-0.5 pl-4 text-11 text-muted-foreground">
                        <li>{t("projects.archiveReadOnly")}</li>
                        <li>{t("projects.archiveKeepContent")}</li>
                        <li>{t("projects.archiveKeepSnapshots")}</li>
                        <li>{t("projects.archiveContext")}</li>
                      </ul>
                    </>
                  )}
                </div>
                {error !== null ? (
                  <p className="text-11 text-destructive" data-testid={`projects-archive-error-${project.id}`}>
                    {describeProjectMutationError(error.cause, locale)}
                  </p>
                ) : null}
                <div className="flex justify-end gap-1.5">
                  <Button
                    variant="ghost"
                    size="sm"
                    data-testid={`projects-archive-cancel-${project.id}`}
                    onClick={close}
                    disabled={busy}
                  >
                    {t("common.cancel")}
                  </Button>
                  <Button
                    variant={archived ? "primary" : "destructive"}
                    size="sm"
                    data-testid={`projects-archive-submit-${project.id}`}
                    onClick={() => void submit()}
                    disabled={busy}
                  >
                    {busy ? t("ui.submitting") : archived ? t("projects.confirmRestore") : t("projects.confirmArchive")}
                  </Button>
                </div>
              </div>
            ) : (
              <>
                <MenuItem
                  data-testid={`projects-more-${project.id}-copy-link`}
                  onSelect={(event) => { event.preventDefault(); void copyLink(); }}
                >
                  {copied ? <Check aria-hidden className="h-3.5 w-3.5" /> : <Link2 aria-hidden className="h-3.5 w-3.5" />}
                  {copied ? t("projects.linkCopied") : t("projects.copyLink")}
                </MenuItem>
                {editable && (
                  <MenuItem onSelect={() => {
                    setName(project.name);
                    setNameError(null);
                    setEditing(true);
                  }} data-testid={`projects-more-${project.id}-edit`}>
                    <Pencil aria-hidden className="h-3.5 w-3.5" />
                    {t("projects.edit")}
                  </MenuItem>
                )}
                <MenuSeparator />
                {/* onSelect preventDefault：点「归档/恢复」要切到本组件的 confirming
                    子态，不能让 Radix「选中即关闭」抢先把菜单关掉。 */}
                <MenuItem
                  data-testid={`projects-more-${project.id}-archive`}
                  onSelect={(event) => { event.preventDefault(); setConfirming(true); setError(null); }}
                  className={cn(archived ? "text-card-foreground" : "text-destructive data-[highlighted]:text-destructive")}
                >
                  <AlertTriangle aria-hidden className="h-3.5 w-3.5" />
                  {archived ? t("projects.restore") : t("projects.archive")}
                </MenuItem>
              </>
            )}
          </MenuContent>
        </Menu>
        }
        tags={<TagsEditor project={project} guestMode={guestMode} onChanged={onChanged} />}
        actions={
          <>
            <Button asChild variant="primary" size="sm">
              <Link href={enterHref} data-testid={`projects-card-${project.id}-enter`}>{t("projects.enter")}</Link>
            </Button>
            {guestMode ? (
              <Button asChild variant="outline" size="sm">
                <Link href={brainHref} data-testid={`projects-card-${project.id}-brain`}>
                  <Brain aria-hidden className="size-3.5" />
                  {t("brain.heading")}
                </Link>
              </Button>
            ) : null}
          </>
        }
      />
      <Dialog open={editing && editable} onOpenChange={(next) => { if (!savingName) setEditing(next); }}>
        <DialogContent>
          <DialogTitle>{t("projects.edit")}</DialogTitle>
          <DialogDescription>{t("projects.editDescription")}</DialogDescription>
          <form className="space-y-3" onSubmit={(event) => void saveName(event)}>
            <label className="block space-y-1">
              <span>{t("projects.name")}</span>
              <Input autoFocus value={name} disabled={savingName} onChange={(event) => setName(event.target.value)} />
            </label>
            {nameError && <p role="alert">{describeProjectMutationError(nameError.cause, locale)}</p>}
            <DialogFooter>
              <Button type="button" variant="outline" disabled={savingName} onClick={() => setEditing(false)}>{t("common.cancel")}</Button>
              <Button type="submit" variant="primary" disabled={savingName || !name.trim() || name.trim() === project.name}>{t("common.save")}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </li>
  );
}

/**
 * F185（2026-08-16 delta）——标签的增/删。整体替换语义：每次操作都把当前完整标签集合
 * 发给 `updateProjectTags`，不是本地乐观拼接后假装成功——提交中禁用输入，失败就地显示，
 * 成功后靠 `onChanged`（父级 `refresh`）刷新，不在本地直接改 `project.tags`。
 */
function TagsEditor({ project, guestMode = false, onChanged }: { project: ProjectListItem; guestMode?: boolean; onChanged: () => void }) {
  const { locale } = useI18n();
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<{ cause: unknown } | null>(null);

  // 整体替换语义：每次操作都把当前完整标签集合发给 `updateProjectTags`，不是本地乐观拼接后假装成功——
  // 提交中禁用，失败就地显示，成功后靠 `onChanged`（父级 `refresh`）刷新。
  const submitTags = async (nextTags: readonly string[]) => {
    setBusy(true);
    setError(null);
    try {
      if (guestMode) updateGuestProjectTags(project.id, nextTags);
      else await updateProjectTags(project.id, nextTags);
      onChanged();
    } catch (e) {
      setError({ cause: e });
    } finally {
      setBusy(false);
    }
  };

  return (
    <InlineTagEditor
      tags={project.tags}
      onChange={(next) => void submitTags(next)}
      busy={busy}
      error={error === null ? null : describeProjectMutationError(error.cause, locale)}
      compact
      maxTags={PROJECT_TAGS_MAX}
      maxTagLength={PROJECT_TAG_MAX_LENGTH}
      testidPrefix={`projects-card-${project.id}`}
    />
  );
}

/**
 * 归档/解归档的失败文案。
 *
 * ⚠ U-2⑵「有进行中环节时拒绝归档」后端**已拦截但没有错误码**，抛的是裸 400
 *   （`KNOWN_CONTRACT_GAPS.P7`，见 issue #999）。此时 `reasonCode` 为空，
 *   我们**只说「操作失败」，绝不替它编一个原因**——编一个未证实的原因比不说更糟
 *   （coord-main 2026-08-12 裁决 (a)）。补码后这里才能显示具体原因。
 */
function describeProjectMutationError(e: unknown, locale: Locale): string {
  if (e instanceof ApiError) return e.reasonCode ?? translate(locale, "projects.operationFailed", { status: e.status });
  if (e instanceof Error) return e.message;
  return translate(locale, "projects.unknownError");
}
