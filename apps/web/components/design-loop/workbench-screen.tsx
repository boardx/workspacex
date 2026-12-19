"use client";
import Link from "next/link";
import { ManagementContext } from "@/components/admin/management-context";
import { RESOURCE_GRID_CLASS, RESOURCE_PAGE_CLASS, ResourcePageHeader } from "@/components/ui/resource-card";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@/components/ui/menu";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from "@/components/ui/dialog";
import * as React from "react";
import { TagInput, commitDraft } from "@/components/ui/tag-input";
import { Plus, Search, Pencil, Trash2, Check, Loader2, ShieldAlert, PlugZap, X, MoreHorizontal, ArrowUpRight, LayoutGrid, List } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ResourceCard, ResourceCardTags } from "@/components/ui/resource-card";
import { TagFilterBar } from "@/components/ui/tag-filter-bar";
import { matchesQuery, searchPlaceholder } from "@/lib/tag-utils";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import type { UiState } from "@/lib/ui-state";
import { useI18n } from "@/lib/i18n/provider";
import { projectTemplateDisplayLabel } from "@/lib/design-display-labels";
import { describeFailure } from "@/lib/design-failure";
import { humanTime } from "@/lib/human-time";
import { LinkBadge } from "./badges";
import { useDialogFocus } from "./use-dialog-focus";
import { RefImagePicker } from "./ref-image-picker";
import { WorkbenchCover } from "./workbench-cover";
import {
  createProject as apiCreateProject,
  deleteProject as apiDeleteProject,
  intakeQuestions,
  uploadRefImage,
  listMyProjects,
  DESIGN_PROJECT_MAX_TAGS,
  DESIGN_WORKBENCH_STARTERS,
  DESIGN_PROJECT_TAG_MAX_CHARS,
  updateProject as apiUpdateProject,
  PROJECT_TEMPLATE_OPTIONS,
  type DesignProject,
  type IntakeAnswer,
  type ProjectTemplate,
} from "@/lib/live-design-workbench";
import type { designWorkbench } from "@repo/contracts";

type IntakeQuestion = designWorkbench.IntakeQuestion;

/**
 * UC-17.8 B4.5 —— PM 设计工作台首页，**真栈**（契约 `designWorkbench`：
 * `listMyProjects`/`createProject`/`updateProject`/`deleteProject`）。切自
 * 原型 mock store（已于 B6.1 删除）的本地 mock，同 `inbox-screen.tsx`（B3.4）的成例。
 *
 * ## 这一屏刻意的几个设计取舍
 *
 *   · 服务端按首词和所选标签返回我的全部匹配项目，后续搜索词在该集合内逐一匹配名称或标签。
 *   · **"生成中过渡"改为等待 `createProject` 真实返回**（backlog B4.5 原文）：不再是
 *     固定 1.1s 的 `window.setTimeout` 假过渡，`generating` 态持续到 `createProject`
 *     真正 resolve/reject——失败时退回弹窗并提示错误，不静默吞掉。
 *   · **编辑/删除都是乐观本地更新之后校验，不做——用真实返回值替换本地行**：编辑成功后
 *     用服务端返回的 `project` 覆盖列表里那一条（而不是本地拼 patch），删除成功后才从
 *     列表移除；失败都保留原列表 + 提示，不假装已经生效。
 */
// These keys project only the closed canonical starters; click payloads remain untouched.
const STARTER_DISPLAY_KEYS = {
  "对话助手": { label: "workbenchHome.starter.chat.label", prompt: "workbenchHome.starter.chat.prompt" },
  "数据看板": { label: "workbenchHome.starter.dashboard.label", prompt: "workbenchHome.starter.dashboard.prompt" },
  "表单流程": { label: "workbenchHome.starter.form.label", prompt: "workbenchHome.starter.form.prompt" },
} as const;
type ActionError = { kind: "create" | "save" | "delete"; error: unknown };
const ACTION_ERROR_KEYS = {
  create: "workbenchHome.createFailed", save: "workbenchHome.saveFailed", delete: "workbenchHome.deleteFailed",
} as const;

/**
 * 迭代 33：这三处（工作台首页 / 草稿列表 / 收件箱）原来各抄了一份
 * 「reasonCode 取不到就拼 HTTP 状态、再不行 String(err)」。迭代 27 只把详情页那一份
 * 换成了人话表，而这三屏恰恰是用户**第一眼**看到的地方。同一事实不得声明在两处：
 * 统一走 `lib/design-failure.ts`，并由 `lint-user-facing-error-text` 机械挡住回潮。
 */

type Load =
  | { kind: "loading" }
  | { kind: "ready"; items: DesignProject[] }
  | { kind: "failed"; reason: { error: unknown } };

const SEARCH_DEBOUNCE_MS = 300;
const PROJECTS_PER_BATCH = 18;
const EMPTY_PROJECTS: readonly DesignProject[] = [];
const VIEW_STORAGE_KEY = "workbench:design-project-view";

const LOCAL_3D_TEMPLATE = "local-3d";

function openLocal3D(name: string) {
  const params = new URLSearchParams({
    name,
    from: window.location.pathname === "/platform-admin/design-workbench" ? "admin" : "studio",
  });
  window.location.assign(`/studio/design-workbench/local-3d#${params.toString()}`);
}

export function DesignWorkbenchHome({
  state = "default",
  onOpenProject,
}: {
  state?: UiState;
  /** 迭代 16（#3773 R7）：`justCreated` = 这一次是刚建出来的，调用方据它决定是否自动开画。 */
  onOpenProject?: (id: string, justCreated?: boolean) => void;
}) {
  const managed = React.useContext(ManagementContext);
  const { locale, t } = useI18n();
  const [queryInput, setQueryInput] = React.useState("");
  const [query, setQuery] = React.useState("");
  const searchInput = React.useRef<HTMLInputElement>(null);
  const terms = React.useMemo(() => query.split(/\s+/u).filter(Boolean), [query]);
  const firstTerm = terms[0];
  const [load, setLoad] = React.useState<Load>({ kind: "loading" });
  /** 手上已经有结果、但正在按新的筛选条件重取——这时保留旧结果，别把屏清空。 */
  const [refreshing, setRefreshing] = React.useState(false);
  const [refreshError, setRefreshError] = React.useState<{ error: unknown } | null>(null);
  const inFlight = React.useRef<AbortController | null>(null);
  const [revision, invalidateProjects] = React.useReducer((current: number) => current + 1, 0);
  const [dialog, setDialog] = React.useState<
    | null
    | { mode: "create"; template: ProjectTemplate; brief?: { readonly name: string; readonly problem: string } }
    | { mode: "edit"; project: DesignProject }
  >(null);
  const [generating, setGenerating] = React.useState<string | null>(null);
  const [actionError, setActionError] = React.useState<ActionError | null>(null);
  /** 迭代 23：项目建好了但有参考图没传上去——见 `handleCreate` 头注，这不能静默。 */
  const [partial, setPartial] = React.useState<null | { projectId: string; name: string; failed: number }>(null);
  const [busyId, setBusyId] = React.useState<string | null>(null);
  /**
   * 迭代 39（UIUX 第 18 轮）：删除项目**没有二次确认，也没有撤销**——卡片右下角那个
   * 垃圾桶图标挨着「编辑」，点错一下，一个做了两周的设计项目（对话、原型、验收标准、
   * 参考图）当场消失，屏上连一句话都不出。草稿列表在第 11 轮已经补过同一道门，
   * 这一屏是漏网的那个。记的是「要删哪一个」，不是一个布尔——一次只确认一件事。
   */
  const [confirmDelete, setConfirmDelete] = React.useState<DesignProject | null>(null);
  const returnDeleteFocus = React.useRef<HTMLElement | null>(null);
  const cancelDeleteButton = React.useRef<HTMLButtonElement>(null);
  /**
   * 迭代 13（delta §4）：选中的过滤标签（交集）。
   *
   * `vocabulary` 是 chip 列表的取值来源，只在**没有选任何标签**的那次加载时刷新——
   * 因为过滤后的结果里当然只剩被选中的那些标签，拿它当词表会让 chip 一点就只剩自己，
   * 用户再也点不到第二个。词表是「我所有项目上出现过的标签」，不是「当前结果里的」。
   */
  const [selectedTags, setSelectedTags] = React.useState<readonly string[]>([]);
  const [vocabulary, setVocabulary] = React.useState<readonly string[]>([]);
  const [category, setCategory] = React.useState("all");
  const [statusFilter, setStatusFilter] = React.useState("all");
  const [order, setOrder] = React.useState("recent");
  const [layout, setLayout] = React.useState<"grid" | "list">("grid");
  const [limit, setLimit] = React.useState(PROJECTS_PER_BATCH);

  React.useEffect(() => {
    try {
      if (window.localStorage.getItem(VIEW_STORAGE_KEY) === "list") setLayout("list");
    } catch { /* The view still works when browser storage is unavailable. */ }
  }, []);

  function chooseLayout(next: "grid" | "list") {
    setLayout(next);
    try {
      window.localStorage.setItem(VIEW_STORAGE_KEY, next);
    } catch { /* The selection still applies in this tab. */ }
  }

  React.useEffect(() => setLimit(PROJECTS_PER_BATCH), [query, selectedTags, category, statusFilter, order]);

  React.useEffect(() => {
    const t = window.setTimeout(() => setQuery(queryInput.trim()), SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(t);
  }, [queryInput]);

  const reload = React.useCallback(async () => {
    /*
     * 迭代 39：原来每次 reload 都先把列表整屏换成六块骨架——搜索是 300ms 防抖后自动
     * 触发的，于是打字的人看到的是「我的项目一闪没了、又回来」。**已经有结果时保留结果**，
     * 只在上面挂一条「正在筛…」；真正空手的那一次（首屏、重试）才给骨架。
     */
    inFlight.current?.abort();
    const controller = new AbortController();
    inFlight.current = controller;
    setLoad((prev) => (prev.kind === "ready" ? prev : { kind: "loading" }));
    setRefreshing(true);
    setRefreshError(null);
    try {
      const out = await listMyProjects(firstTerm, selectedTags, controller.signal);
      if (controller.signal.aborted) return;
      setLoad({ kind: "ready", items: [...out.items] });
      if (!firstTerm && selectedTags.length === 0) {
        setVocabulary([...new Set(out.items.flatMap((p) => p.tags))].sort((a, b) => a.localeCompare(b, "zh-CN")));
      }
    } catch (err) {
      if (controller.signal.aborted) return;
      setLoad((prev) => prev.kind === "ready" ? prev : { kind: "failed", reason: { error: err } });
      setRefreshError({ error: err });
    } finally {
      if (!controller.signal.aborted) setRefreshing(false);
    }
  }, [firstTerm, selectedTags]);

  React.useEffect(() => {
    if (state !== "default") return;
    void reload();
    return () => inFlight.current?.abort();
  }, [reload, revision, state]);

  const loaded = load.kind === "ready" ? load.items : EMPTY_PROJECTS;
  const items = React.useMemo(() => {
    const matches = loaded.filter((project) =>
      (category === "all" || project.template === category) &&
      (statusFilter === "all" || project.pushed === (statusFilter === "pushed")) &&
      (terms.length < 2 || terms.every(term => matchesQuery(term, [project.name], project.tags))));
    return order === "name"
      ? [...matches].sort((a, b) => a.name.localeCompare(b.name, locale, { numeric: true }))
      : matches;
  }, [loaded, category, statusFilter, terms, order, locale]);
  const knownTags = React.useMemo(() => {
    const counts = new Map<string, number>();
    for (const project of loaded) for (const tag of project.tags) counts.set(tag, (counts.get(tag) ?? 0) + 1);
    return new Map([...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], locale)));
  }, [loaded, locale]);

  if (state === "loading") {
    return (
      <div className={`${RESOURCE_PAGE_CLASS} ${RESOURCE_GRID_CLASS}`} data-testid="loading">
        {[0, 1, 2, 3, 4, 5].map((n) => (
          <div key={n} className="h-32 motion-safe:animate-pulse rounded-card bg-muted" />
        ))}
      </div>
    );
  }
  if (state === "denied") {
    return (
      <div className="flex flex-col items-center gap-2 p-16 text-center" data-testid="denied">
        <ShieldAlert aria-hidden className="h-8 w-8 text-muted-foreground" />
        <p className="text-14 font-medium">{t("workbenchHome.deniedTitle")}</p>
        <p className="max-w-sm text-12 text-muted-foreground">{t("workbenchHome.deniedBody")}</p>
      </div>
    );
  }
  if (state === "dep-failed" || (state === "default" && load.kind === "failed")) {
    const reason = state === "default" && load.kind === "failed" ? load.reason : null;
    return (
      <div className="flex flex-col items-center gap-2 p-16 text-center" data-testid="dep-failed">
        <PlugZap aria-hidden className="h-8 w-8 text-muted-foreground" />
        <p className="text-14 font-medium">{t("workbenchHome.loadFailed")}</p>
        <p className="max-w-sm text-12 text-muted-foreground">
          {reason !== null
            ? t("workbenchHome.loadFailedReason", { reason: describeFailure(reason.error, locale) })
            : t("workbenchHome.loadFailedBody")}
        </p>
        <div className="mt-1 flex flex-wrap justify-center gap-2">
          <Button size="sm" variant="outline" onClick={() => void reload()} data-testid="workbench-retry">{t("workbenchHome.retry")}</Button>
          <Button size="sm" variant="primary" onClick={() => setDialog({ mode: "create", template: "mobile" })} data-testid="workbench-new">
            <Plus aria-hidden className="h-3.5 w-3.5" /> {t("workbenchHome.newDesign")}
          </Button>
        </div>
        {dialog?.mode === "create" && (
          <ProjectDialog
            initial={{ template: dialog.template }}
            editing={false}
            localOnly
            busy={false}
            knownTags={new Map()}
            onClose={() => setDialog(null)}
          />
        )}
      </div>
    );
  }

  const filtering = query !== "" || selectedTags.length > 0 || category !== "all" || statusFilter !== "all";
  const clearSearch = () => { setQueryInput(""); setQuery(""); searchInput.current?.focus(); };
  const clearFilters = () => { clearSearch(); setSelectedTags([]); setCategory("all"); setStatusFilter("all"); };

  /**
   * 迭代 23：`brief` 是空工作台上「拿这个开头」那几张卡片预填进去的一句话。
   * 预填的是**新建弹窗的输入**，不是直接建一个项目——用户还能改名字、改类别、改那句话，
   * 也还要走同一条澄清问答。一键体验不等于替他按下确定。
   */
  const startCreate = (template: ProjectTemplate, brief?: { readonly name: string; readonly problem: string }) =>
    setDialog({ mode: "create", template, ...(brief === undefined ? {} : { brief }) });

  /**
   * 迭代 23：参考图在**新建时**就能带上——契约的 `createProject` 不收字节（同它不收
   * `criteria`/`frames` 的理由），所以落地形态是"先建、再传、最后才跳转"。对用户不可见：
   * 他在一个弹窗里填完名字、写完想做什么、贴上截图，按一次确定。
   *
   * ⚠ **上传失败不静默**：项目已经建出来了，但图没传上去。这时跳转过去等于让他以为
   *   "AI 会照着我那张图画"——而模型根本看不到那张图。所以失败就留在工作台把话说清，
   *   并给一个直接打开那个项目的出口（项目是真的存在的，不能让人以为白填了一遍）。
   */
  const handleCreate = async (input: { name: string; template: ProjectTemplate; problem: string; tags: readonly string[]; intake?: readonly IntakeAnswer[]; refFiles?: readonly File[] }) => {
    setDialog(null);
    setActionError(null);
    setGenerating(input.name);
    try {
      const { project } = await apiCreateProject({
        name: input.name,
        template: input.template,
        problem: input.problem === "" ? undefined : input.problem,
        // 迭代 13：跳过的题不在数组里；空数组不发，省得服务端多判一次。
        ...(input.intake !== undefined && input.intake.length > 0 ? { intake: input.intake } : {}),
        // 同上：没打标签就不发这个键（`createProject.in` 是 .strict()，但空数组是合法的，
        // 不发只是少一次无意义的往返内容）。
        ...(input.tags.length > 0 ? { tags: [...input.tags] } : {}),
      });
      let withImages = project;
      let failed = 0;
      for (const file of input.refFiles ?? []) {
        try {
          const out = await uploadRefImage(project.id, file);
          withImages = out.project;
        } catch {
          // 逐张算，不是一张失败就放弃剩下的——三张里有一张超了 4MB，另外两张仍该传上去。
          failed += 1;
        }
      }
      setLoad((prev) => (prev.kind === "ready" ? { ...prev, items: [withImages, ...prev.items] } : prev));
      setGenerating(null);
      if (failed > 0) {
        setPartial({ projectId: project.id, name: project.name, failed });
        return;
      }
      onOpenProject?.(project.id, true);
    } catch (err) {
      setGenerating(null);
      setActionError({ kind: "create", error: err });
    }
  };

  const handleSave = async (projectId: string, input: { name: string; template: ProjectTemplate; problem: string; tags: readonly string[] }) => {
    setBusyId(projectId);
    try {
      // ⚠ 标签**总是**发：编辑弹窗里清空标签框就是"把标签全删掉"，不发这个键会让
      //   PATCH 的语义变成"保持原值"，于是删不掉最后一个标签。
      const { project } = await apiUpdateProject(projectId, { ...input, tags: [...input.tags] });
      setLoad((prev) =>
        prev.kind === "ready" ? { ...prev, items: prev.items.map((p) => (p.id === projectId ? project : p)) } : prev,
      );
      setDialog(null);
      invalidateProjects();
    } catch (err) {
      setActionError({ kind: "save", error: err });
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (projectId: string) => {
    setConfirmDelete(null);
    setBusyId(projectId);
    try {
      await apiDeleteProject(projectId);
      setLoad((prev) => (prev.kind === "ready" ? { ...prev, items: prev.items.filter((p) => p.id !== projectId) } : prev));
      invalidateProjects();
    } catch (err) {
      setActionError({ kind: "delete", error: err });
    } finally {
      setBusyId(null);
    }
  };

  if (generating !== null) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-4 p-16" data-testid="workbench-generating">
        <Loader2 aria-hidden className="h-8 w-8 animate-spin text-primary" />
        <p className="text-14 font-medium">{t("workbenchHome.generating", { name: generating })}</p>
        <div className="grid w-full max-w-md grid-cols-3 gap-2">
          {[0, 1, 2].map((n) => (
            <div key={n} className="h-24 animate-pulse rounded-card bg-muted" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className={`${managed ? "mx-auto w-full max-w-screen-2xl px-4 py-5 sm:px-6 lg:px-9 lg:py-8" : RESOURCE_PAGE_CLASS} flex min-h-full flex-col`} data-testid="design-workbench">
      <ResourcePageHeader title={t("workbenchHome.title")} description={t("workbenchHome.intro")} action={
        <div className="flex flex-wrap items-center gap-2">
          {managed && <Link className="rounded-control border px-3 py-2 text-13 transition-colors duration-fast hover:bg-muted" href="/platform-admin/inbox">
            {t("adminNavigation.item.inbox")}
          </Link>}
          <Button variant="primary" size="md" onClick={() => startCreate("mobile")} data-testid="workbench-new">
          <Plus aria-hidden className="size-4" />{t("workbenchHome.newDesign")}
          </Button>
        </div>
      } />

      {/*
        * 迭代 39：这条提示原来 3 秒后自己消失（三处各挂一个 `setTimeout`，且卸载时都不清）。
        * 3 秒读不完一句话，更读不完「没能删除这个项目（…）」之后该怎么办；而且失败的那一刻
        * 用户的眼睛多半还在他点的那个按钮上。改成留在屏上，由他自己关掉。
        */}
      {actionError !== null && (
        <div className="mx-6 mt-3 flex items-start gap-2 rounded-card bg-destructive px-3 py-1.5 text-12 text-destructive-foreground" data-testid="workbench-action-error" role="alert">
          <span className="min-w-0 flex-1">{t(ACTION_ERROR_KEYS[actionError.kind], { reason: describeFailure(actionError.error, locale) })}</span>
          <button
            type="button"
            onClick={() => setActionError(null)}
            data-testid="workbench-action-error-dismiss"
            className="shrink-0 underline underline-offset-2"
          >
            {t("workbenchHome.dismiss")}
          </button>
        </div>
      )}

      <Dialog open={confirmDelete !== null} onOpenChange={(open) => { if (!open) setConfirmDelete(null); }}>
        <DialogContent role="alertdialog" hideClose data-testid="workbench-delete-confirm"
          onOpenAutoFocus={(event) => { event.preventDefault(); cancelDeleteButton.current?.focus(); }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            const target = returnDeleteFocus.current;
            if (target instanceof HTMLButtonElement && target.isConnected && !target.disabled) target.focus();
            else document.getElementById("workbench-design-search")?.focus();
            returnDeleteFocus.current = null;
          }}>
          <DialogTitle>{t("workbenchHome.deleteTitle")}</DialogTitle>
          <DialogDescription>{t("workbenchHome.deleteBody", { name: confirmDelete?.name ?? "" })}</DialogDescription>
          <DialogFooter>
            <Button ref={cancelDeleteButton} variant="outline" size="md" data-testid="workbench-delete-cancel" onClick={() => setConfirmDelete(null)}>
              {t("workbenchHome.cancelDelete")}
            </Button>
            <Button variant="destructive" size="md" data-testid="workbench-delete-yes"
              onClick={() => { if (confirmDelete) void handleDelete(confirmDelete.id); }}>
              {t("workbenchHome.delete")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {refreshError !== null && load.kind === "ready" && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-control border border-warning/40 bg-warning/10 p-3 text-12"
          role="alert" data-testid="workbench-refresh-error">
          <p>{t("workbenchHome.refreshFailed", { reason: describeFailure(refreshError.error, locale) })}</p>
          <Button variant="outline" size="sm" onClick={() => void reload()} data-testid="workbench-retry-refresh">{t("workbenchHome.retry")}</Button>
        </div>
      )}

      {partial !== null && (
        <div className="mx-6 mt-3 flex flex-wrap items-center gap-2 rounded-card border border-warning/40 bg-warning/10 px-3 py-1.5 text-12" data-testid="workbench-partial-create" role="alert">
          <span>
            {t("workbenchHome.partialCreate", { name: partial.name, count: partial.failed })}
          </span>
          <Button variant="outline" size="sm" data-testid="workbench-partial-open"
            onClick={() => { const id = partial.projectId; setPartial(null); onOpenProject?.(id, true); }}>
            {t("workbenchHome.openProject")}
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setPartial(null)}>{t("workbenchHome.dismiss")}</Button>
        </div>
      )}

      {/*
       * 迭代 13（delta §3.6）：三张模板卡片已删。理由不是"占地方"——「类别」在新建对话框里
       * 已经是一个下拉，两处入口做同一件事；更要紧的是它让**挑模板成了流程第一步**：
       * 用户还没说清要做什么，就先被要求选一个设备形态。而设备形态本该是澄清完之后的结论。
       * 主入口现在是下面那个「新建设计」按钮，走问答流程。
       */}

      {/* 我的设计项目 */}
      <div className="flex flex-wrap items-center justify-between gap-3 py-4">
        <h2 className="text-14 font-semibold">
          {t("workbenchHome.myProjects")}
          <span className="ml-2 text-12 font-normal tabular-nums text-muted-foreground" data-testid="workbench-count" aria-live="polite">
            {t("workbenchHome.resultCount", { count: items.length })}
          </span>
          {refreshing && load.kind === "ready" && (
            <span className="ml-2 text-11 font-normal text-muted-foreground" data-testid="workbench-refreshing" role="status">
              {t("workbenchHome.refreshing")}
            </span>
          )}
        </h2>
        <div className="flex w-full min-w-0 flex-wrap items-center gap-3 sm:w-auto">
          <div className="relative min-w-48 flex-1 sm:flex-none">
            <Search aria-hidden className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              ref={searchInput}
              value={queryInput}
              onChange={(e) => setQueryInput(e.target.value)}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing) return;
                if (event.key === "Enter") setQuery(queryInput.trim());
                if (event.key === "Escape") clearSearch();
              }}
              placeholder={searchPlaceholder(t("workbenchHome.searchBusiness"), locale)}
              aria-label={t("workbenchHome.searchAria")}
              id="workbench-design-search"
              data-testid="workbench-search"
              className="h-9 w-full pl-7 pr-8 text-13 sm:w-64"
            />
            {/* 清空搜索原来只有「全选再删」一条路，而清空是这里最常用的下一步。 */}
            {queryInput !== "" && (
              <button
                type="button"
                onClick={clearSearch}
                aria-label={t("workbenchHome.clearSearch")}
                data-testid="workbench-search-clear"
                className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-control p-0.5 text-muted-foreground transition-colors duration-fast hover:text-background-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <X aria-hidden className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          <Select data-testid="workbench-category-filter" aria-label={t("workbenchHome.category")}
            className="h-9 min-w-0" value={category} onValueChange={setCategory}
            options={[{ value: "all", label: t("workbenchHome.allCategories") },
              ...PROJECT_TEMPLATE_OPTIONS.map((value) => ({ value, label: projectTemplateDisplayLabel(value, locale) }))]} />
          <Select data-testid="workbench-status-filter" aria-label={t("workbenchHome.statusFilter")}
            className="h-9 min-w-0" value={statusFilter} onValueChange={setStatusFilter}
            options={[{ value: "all", label: t("workbenchHome.allStatuses") },
              { value: "pushed", label: t("workbenchHome.pushed") },
              { value: "draft", label: t("workbenchHome.notPushed") }]} />
          <Select data-testid="workbench-sort" aria-label={t("workbenchHome.order")}
            className="h-9 min-w-0" value={order} onValueChange={setOrder}
            options={[{ value: "recent", label: t("workbenchHome.recentOrder") }, { value: "name", label: t("workbenchHome.nameOrder") }]} />
          <div role="group" aria-label={t("workbenchHome.viewMode")} className="flex items-center gap-1 rounded-control border border-border p-0.5">
            <Button type="button" variant={layout === "grid" ? "secondary" : "ghost"} size="icon"
              aria-label={t("workbenchHome.gridView")} aria-pressed={layout === "grid"} data-testid="workbench-view-grid" onClick={() => chooseLayout("grid")}>
              <LayoutGrid aria-hidden className="size-4" />
            </Button>
            <Button type="button" variant={layout === "list" ? "secondary" : "ghost"} size="icon"
              aria-label={t("workbenchHome.listView")} aria-pressed={layout === "list"} data-testid="workbench-view-list" onClick={() => chooseLayout("list")}>
              <List aria-hidden className="size-4" />
            </Button>
          </div>
        </div>
      </div>

      {(vocabulary.length > 0 || (filtering && items.length > 0)) && (
        <div className="flex flex-wrap items-center gap-2 pb-4" data-testid="workbench-tag-filter">
          {vocabulary.length > 0 && (
            <TagFilterBar
              tags={vocabulary.map((tag) => ({ tag }))}
              selected={selectedTags}
              onChange={setSelectedTags}
              prefix="workbench"
              business={t("workbenchHome.business")}
              match="all"
            />
          )}
          {filtering && items.length > 0 && <Button variant="ghost" size="sm" data-testid="workbench-clear-filters" onClick={clearFilters}>
            <X aria-hidden className="size-3.5" />{t("workbenchHome.clearFilters")}
          </Button>}
        </div>
      )}

      {load.kind === "loading" ? (
        <div className={RESOURCE_GRID_CLASS} data-testid="loading" aria-busy="true">
          {[0, 1, 2].map((index) => <div key={index} className="h-64 motion-safe:animate-pulse rounded-card bg-muted" />)}
        </div>
      ) : items.length === 0 ? (
        filtering ? (
          /*
           * 迭代 23：**筛空不等于没有**。此前搜索或选标签之后一条都不剩时，屏上照样说
           * 「还没有设计项目。」——用户刚打了两个字，就被告知自己的项目全没了。
           * （过滤在服务端做，前端拿不到"总共有几条"，但"现在有筛选条件"它是知道的，
           *   这就够说出正确的那句话了。）
           */
          <div className="flex flex-1 flex-col items-center justify-center gap-2 p-16 text-center" data-testid="empty-filtered">
            <p className="text-14 font-medium">{t("workbenchHome.filteredEmpty")}</p>
            <p className="text-12 text-muted-foreground">
              {t("workbenchHome.filteredHint")}
            </p>
            <Button variant="outline" size="sm" className="mt-1" data-testid="empty-clear-filter"
              onClick={clearFilters}>
              {t("workbenchHome.clearFilters")}
            </Button>
          </div>
        ) : (
          /*
           * 迭代 23：真空态给的是**能点的下一步**，不是一句指向不存在的东西的话
           * （原文：「从上面挑一个模板开始」——模板卡片在迭代 13 就删了）。
           *
           * 三条起手 brief 直接复用契约里的 `DESIGN_WORKBENCH_STARTERS`——详情页空画布上
           * 用的就是这三条，不在这里另写一份（同一事实不得声明在两处）。点一下把它预填进
           * 新建弹窗，用户仍然能改、仍然走澄清问答：一键体验不等于替他按下确定。
           */
          <div className="flex flex-1 flex-col items-center justify-center gap-3 p-16 text-center" data-testid="empty">
            <p className="text-14 font-medium">{t("workbenchHome.empty")}</p>
            <p className="max-w-sm text-12 text-muted-foreground">
              {t("workbenchHome.emptyBody")}
            </p>
            <div className="mt-1 flex flex-wrap items-stretch justify-center gap-2" data-testid="empty-starters">
              {DESIGN_WORKBENCH_STARTERS.map((st) => (
                <button
                  key={st.label}
                  type="button"
                  data-testid={`empty-starter-${st.label}`}
                  onClick={() => startCreate("mobile", { name: st.label, problem: st.prompt })}
                  className="flex w-52 flex-col gap-1 rounded-card border border-border bg-card p-3 text-left transition-colors duration-fast hover:border-primary"
                >
                  <span className="text-12 font-medium">{locale === "en" && Object.hasOwn(STARTER_DISPLAY_KEYS, st.label) ? t(STARTER_DISPLAY_KEYS[st.label as keyof typeof STARTER_DISPLAY_KEYS].label) : st.label}</span>
                  <span className="line-clamp-3 text-10 text-muted-foreground">{locale === "en" && Object.hasOwn(STARTER_DISPLAY_KEYS, st.label) ? t(STARTER_DISPLAY_KEYS[st.label as keyof typeof STARTER_DISPLAY_KEYS].prompt) : st.prompt}</span>
                </button>
              ))}
            </div>
          </div>
        )
      ) : (
        <>
          <div className={layout === "grid" ? RESOURCE_GRID_CLASS : "grid gap-2"} data-testid="workbench-grid" data-layout={layout} aria-busy={refreshing}>
            {items.slice(0, limit).map((p) => (
              <ProjectCard
                key={p.id}
                project={p}
                layout={layout}
                busy={busyId === p.id}
                onOpen={() => onOpenProject?.(p.id)}
                onEdit={() => setDialog({ mode: "edit", project: p })}
                onDelete={() => {
                  returnDeleteFocus.current = document.getElementById(`design-project-menu-${p.id}`);
                  setActionError(null);
                  setConfirmDelete(p);
                }}
              />
            ))}
          </div>
          {limit < items.length && (
            <Button variant="outline" size="md" className="mx-auto mt-4" data-testid="workbench-load-more"
              onClick={() => setLimit((previous) => previous + PROJECTS_PER_BATCH)}>
              {t("workbenchHome.showMore", { count: items.length - limit })}
            </Button>
          )}
        </>
      )}

      {dialog !== null && (
        <ProjectDialog
          initial={dialog.mode === "edit"
            ? { name: dialog.project.name, template: dialog.project.template, problem: dialog.project.problem, tags: dialog.project.tags }
            /* 迭代 23：空工作台的起手卡片预填进来的那一句（没点卡片就是空的，与此前逐字相同）。 */
            : { template: dialog.template, ...(dialog.brief ?? {}) }}
          editing={dialog.mode === "edit"}
          busy={dialog.mode === "edit" ? busyId === dialog.project.id : false}
          knownTags={knownTags}
          onClose={() => setDialog(null)}
          onCreate={(input) => void handleCreate(input)}
          onSave={(input) => {
            if (dialog.mode === "edit") void handleSave(dialog.project.id, input);
          }}
        />
      )}
    </div>
  );
}

function ProjectCard({
  project, layout, busy, onOpen, onEdit, onDelete,
}: {
  project: DesignProject;
  layout: "grid" | "list";
  busy: boolean;
  onOpen: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const { locale, t } = useI18n();
  return (
    <ResourceCard
      testId={`project-card-${project.id}`}
      title={project.name}
      /* 「2026/9/23」是机器时间：他要判断的是「这是不是我刚才那个」。同 `human-time.ts` 单源。 */
      subtitle={projectTemplateDisplayLabel(project.template, locale)}
      layout={layout}
      density={layout === "list" ? "compact" : "comfortable"}
      media={layout === "grid" ? <WorkbenchCover project={project} /> : undefined}
      description={layout === "grid" ? project.problem || undefined : undefined}
      meta={<time dateTime={project.updatedAt} title={new Date(project.updatedAt).toLocaleString(locale)}>
        {t("workbenchHome.updated", { time: humanTime(project.updatedAt, Date.now(), locale) })}
      </time>}
      badges={
        <>
          {project.linkedFeedbackId !== null && <LinkBadge text={t("inbox.fromFeedback")} testid={`project-link-${project.id}`} />}
          {project.pushed ? (
            <Badge tone="success"><Check aria-hidden className="mr-0.5 h-3 w-3" />{t("workbenchHome.pushed")}</Badge>
          ) : (
            <Badge tone="warning">{t("workbenchHome.notPushed")}</Badge>
          )}
        </>
      }
      menu={
        <Menu>
          <MenuTrigger asChild>
            <Button variant="ghost" size="icon" aria-label={t("workbenchHome.moreActions", { name: project.name })} disabled={busy} id={`design-project-menu-${project.id}`} data-testid={`project-more-${project.id}`}>
              {busy ? <Loader2 aria-hidden className="h-4 w-4 animate-spin" /> : <MoreHorizontal aria-hidden className="h-4 w-4" />}
            </Button>
          </MenuTrigger>
          <MenuContent align="end" sideOffset={4} className="w-44" data-testid={`project-menu-${project.id}`}>
            <MenuItem onSelect={onEdit} data-testid={`project-edit-${project.id}`}>
              <Pencil aria-hidden className="h-3.5 w-3.5" />{t("workbenchHome.editNameTags")}
            </MenuItem>
            <MenuItem onSelect={onDelete} data-testid={`project-delete-${project.id}`} className="text-destructive data-[highlighted]:text-destructive">
              <Trash2 aria-hidden className="h-3.5 w-3.5" />{t("workbenchHome.deleteDesign")}
            </MenuItem>
          </MenuContent>
        </Menu>
      }
      tags={project.tags.length > 0 ? <ResourceCardTags tags={project.tags} testId={`project-tags-${project.id}`} /> : undefined}
      /* design-delta `novice-workbench-list`：首屏可操作控件有预算（人类签核），每张卡只留「打开」+「⋯」两个控件，
           所以标题是纯文字，「打开」由这颗主按钮承担（沿用 `project-open-*` testid，屏幕阅读器读到项目名）。 */
      actions={
        <Button variant="outline" size="sm" onClick={onOpen} disabled={busy} data-testid={`project-open-${project.id}`}>
          {t("workbenchHome.openDesign")} <ArrowUpRight aria-hidden className="size-3.5" /><span className="sr-only">{t("workbenchHome.namedProject", { name: project.name })}</span>
        </Button>
      }
    />
  );
}

function ProjectDialog({
  initial, editing, localOnly = false, busy, knownTags, onClose, onCreate, onSave,
}: {
  initial: { name?: string; template: ProjectTemplate; problem?: string; tags?: readonly string[] };
  /** `标签 → 有多少个设计在用`，由调用方从真实项目列表聚合——本弹窗不持有标签清单。 */
  knownTags: ReadonlyMap<string, number>;
  editing: boolean;
  localOnly?: boolean;
  busy: boolean;
  onClose: () => void;
  onCreate?: (input: { name: string; template: ProjectTemplate; problem: string; tags: readonly string[]; intake?: readonly IntakeAnswer[]; refFiles?: readonly File[] }) => void;
  /** 编辑走 `updateProject`（.strict()，没有 intake）——所以这里的入参**不含** intake，类型上就不给带。 */
  onSave?: (input: { name: string; template: ProjectTemplate; problem: string; tags: readonly string[] }) => void;
}) {
  const { locale, t } = useI18n();
  const templateOptions = localOnly ? [] : PROJECT_TEMPLATE_OPTIONS.map((value) => ({ value, label: projectTemplateDisplayLabel(value, locale) }));
  const local3DOption = { value: LOCAL_3D_TEMPLATE, label: t("workbenchHome.local3DCategory") };
  const categoryOptions = editing ? templateOptions : [...templateOptions, local3DOption];
  const [name, setName] = React.useState(initial.name ?? "");
  const [template, setTemplate] = React.useState<ProjectTemplate>(initial.template);
  const [local3DSelected, setLocal3DSelected] = React.useState(false);
  const local3D = !editing && (localOnly || local3DSelected);
  const [problem, setProblem] = React.useState(initial.problem ?? "");
  /**
   * 标签用**全仓共用的** `TagInput`（2026-09-09 人类指令「统一体验」）。
   *
   * 迭代 13 这里原本是逗号分隔的纯文本框，理由写在当时的注释里：「chip 交互的常见 bug
   * 是最后一个没按回车就丢了」。那个担心是真的，所以换成 chip 的同时把它堵死——
   * 草稿由本组件持有，提交前一律走 `commitDraft` 并进去（见 `submitTags()`）。
   * 只换控件不堵这个洞，等于拿一个 bug 换另一个。
   */
  const [tags, setTags] = React.useState<readonly string[]>(initial.tags ?? []);
  const [tagDraft, setTagDraft] = React.useState("");
  /**
   * 迭代 23：新建时就能挂参考图。只在内存里攥着 `File`，项目建好之后由 `handleCreate`
   * 统一上传（见那边的头注：上传失败不静默）。**编辑走另一条路**——已有项目的参考图
   * 在详情页的 `RefImageStrip` 上增删，那里每个动作都是即时的 API 调用。
   */
  const [refFiles, setRefFiles] = React.useState<readonly File[]>([]);
  const submitTags = (): readonly string[] =>
    commitDraft(tags, tagDraft, { maxTags: DESIGN_PROJECT_MAX_TAGS, maxTagLength: DESIGN_PROJECT_TAG_MAX_CHARS });
  /**
   * 名称可以不填（#4331 U1）：普通用户只会写「我想做什么」，此前必须先起名字才能点创建——
   * 评测集里这是新建流程唯一卡住人的一步。没起名时拿「想做什么」的第一句当默认名，
   * 进去以后随时能改；API 不变（仍然收到一个非空 name）。
   */
  const effectiveName = name.trim() || (local3D ? t("workbenchHome.local3DDefaultName") : defaultProjectName(problem));
  const canSubmit = effectiveName !== "" && !busy;

  /*
   * 迭代 13（delta §3）：新建从「填表」改成「问答」。三步：
   *   brief（写一句想做什么）→ questions（逐条回答，都能跳过）→ review（可编辑的指导原则）
   * 编辑既有项目仍是原来那张表——那时上下文早就有了，再问一遍是打扰。
   */
  const [step, setStep] = React.useState<"brief" | "questions" | "review">("brief");
  const [questions, setQuestions] = React.useState<readonly IntakeQuestion[]>([]);
  const [answers, setAnswers] = React.useState<Record<string, string>>({});
  const [asking, setAsking] = React.useState(false);
  const [fallbackQs, setFallbackQs] = React.useState(false);

  const answered = () =>
    questions
      /*
       * 迭代 17：**把维度一起交上去**。
       *
       * 维度就在 `q.dimension` 里，此前被丢掉了，于是服务端无从分辨哪一条属于
       * 「成功长什么样」那一维——它退而求其次把全部答案都当成验收标准，
       * 「谁会用这个东西」这种背景句就这样进了验收口径。
       */
      .map((q) => ({ question: q.text, answer: (answers[q.text] ?? "").trim(), dimension: q.dimension }))
      // 跳过的题**不进数组**，不是给一个空串——"没答"和"答了空"是两件事。
      .filter((a) => a.answer !== "");

  /**
   * 迭代 39：这里原来**只有 `finally`，没有 `catch`**——`intakeQuestions` 失败时转圈停下、
   * 停在原地，一个字都不出。用户会再点一次，再什么也没有。而这一步是新建流程的正门。
   * 失败要说，并且指出那条不靠它也能走完的路（「跳过，直接创建」就在旁边）。
   */
  const [askError, setAskError] = React.useState<{ error: unknown } | null>(null);
  const ask = async () => {
    setAsking(true);
    setAskError(null);
    briefRef.current = problem;
    try {
      const out = await intakeQuestions(problem.trim() === "" ? name.trim() : problem.trim());
      setQuestions(out.questions);
      setFallbackQs(out.fallback);
      setStep("questions");
    } catch (err) {
      setAskError({ error: err });
    } finally {
      setAsking(false);
    }
  };

  /**
   * 「想做什么」那一段的原文——把答案拼进去之前的样子。
   *
   * ⚠ 有了「上一步」之后这个记忆是必须的：`toReview` 是**在 `problem` 上追加**答案，
   * 而回到问答再点一次「下一步」就会在已经拼过的文本上再拼一遍，越走越长。
   * 每次都从这段原文重拼，走多少个来回结果都一样。
   */
  const briefRef = React.useRef<string>(initial.problem ?? "");
  /** 上一次由本函数拼出来的那版——用来分辨「用户在确认页改过」和「还是我拼的那版」。 */
  const generatedRef = React.useRef<string | null>(null);

  const toReview = () => {
    const a = answered();
    const lines = [briefRef.current.trim(), ...(a.length > 0 ? ["", ...a.map((x) => `- ${x.question}：${x.answer}`)] : [])];
    const next = lines.join("\n").trim();
    // 用户在确认页自己改过的那版不覆盖——他改的是最终要落库的那段字。
    const edited = generatedRef.current !== null && problem.trim() !== generatedRef.current.trim();
    if (!edited) {
      generatedRef.current = next;
      setProblem(next);
    }
    setStep("review");
  };

  /**
   * 迭代 39：填到一半点到遮罩 / 按了 Esc ⇒ **一个字不剩**。新建这张表里有名字、一整段
   * 「想做什么」、标签、参考图，还可能已经答过一轮问题——这是这一屏上最贵的一次输入。
   * 改过就先问一句（同第 16 轮「从对话导入」那道门的理由）。
   */
  const [confirmDiscard, setConfirmDiscard] = React.useState(false);
  const dirty =
    name.trim() !== (initial.name ?? "").trim()
    || problem.trim() !== (initial.problem ?? "").trim()
    || tags.length !== (initial.tags ?? []).length
    || tagDraft.trim() !== ""
    || refFiles.length > 0
    || Object.values(answers).some((a) => a.trim() !== "");
  const requestClose = () => {
    if (dirty) {
      setConfirmDiscard(true);
      return;
    }
    onClose();
  };

  /** B6.5：焦点进弹窗 / Esc 关闭 / 关闭后焦点回到「新建设计」或模板卡（见 `use-dialog-focus.ts`）。 */
  const panelRef = React.useRef<HTMLDivElement>(null);
  useDialogFocus(panelRef, requestClose);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" data-testid="project-dialog">
      <div className="absolute inset-0 bg-inverse/40" onClick={requestClose} aria-hidden />
      <div ref={panelRef} tabIndex={-1} role="dialog" aria-modal="true" aria-label={t(editing ? "workbenchHome.editDesign" : "workbenchHome.newDesign")} className="relative flex w-full max-w-md flex-col gap-3 rounded-card border border-border bg-card p-5 shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <h3 className="text-16 font-semibold">
          {t(editing ? "workbenchHome.editDesign" : step === "brief" ? "workbenchHome.newDesign" : step === "questions" ? "workbenchHome.questionsTitle" : "workbenchHome.reviewTitle")}
        </h3>

        {(editing || step === "brief") && (
          <>
            <div className="flex flex-col gap-1">
              <span className="text-11 font-medium text-muted-foreground">{t("workbenchHome.category")}</span>
              <Select
                options={categoryOptions}
                placeholder={t("workbenchHome.selectCategory")}
                aria-label={t("workbenchHome.category")}
                value={local3D ? LOCAL_3D_TEMPLATE : template}
                onValueChange={(value) => {
                  const selected = PROJECT_TEMPLATE_OPTIONS.find((option) => option === value);
                  setLocal3DSelected(value === LOCAL_3D_TEMPLATE);
                  if (selected !== undefined) setTemplate(selected);
                }}
                data-testid="project-dialog-template"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="project-name" className="text-11 font-medium text-muted-foreground">{t("workbenchHome.name")}</label>
              <Input id="project-name" value={name} onChange={(e) => setName(e.target.value)} placeholder={t("workbenchHome.namePlaceholder")} data-testid="project-dialog-name" />
              {name.trim() === "" && (effectiveName === ""
                ? <p className="text-10 text-muted-foreground" data-testid="err-name">{t("workbenchHome.nameOptional")}</p>
                : <p className="text-10 text-muted-foreground" data-testid="name-default">{t("workbenchHome.defaultName", { name: effectiveName })}</p>)}
            </div>
            {local3D ? (
              <p className="text-11 text-muted-foreground" data-testid="project-dialog-local-3d-note">
                {t("workbenchHome.local3DNote")}
              </p>
            ) : (
              <>
                <div className="flex flex-col gap-1">
                  <label htmlFor="project-problem" className="text-11 font-medium text-muted-foreground">
                    {t(editing ? "workbenchHome.background" : "workbenchHome.brief")}
                  </label>
                  <Textarea
                    id="project-problem" value={problem} onChange={(e) => setProblem(e.target.value)} rows={3}
                    placeholder={t(editing ? "workbenchHome.backgroundPlaceholder" : "workbenchHome.briefPlaceholder")}
                    data-testid="project-dialog-problem"
                  />
                </div>
                {!editing && <RefImagePicker files={refFiles} onChange={setRefFiles} disabled={busy} />}
              </>
            )}
          </>
        )}

        {!editing && step === "questions" && (
          <div className="flex max-h-[50vh] flex-col gap-3 overflow-y-auto" data-testid="intake-questions">
            {fallbackQs && (
              <p className="text-11 text-muted-foreground" data-testid="intake-fallback-notice">
                {t("workbenchHome.fallbackQuestions")}
              </p>
            )}
            {questions.map((q) => (
              <div key={q.text} className="flex flex-col gap-1">
                <label className="text-12 font-medium">{q.text}</label>
                <Textarea
                  rows={2}
                  value={answers[q.text] ?? ""}
                  onChange={(e) => setAnswers((a) => ({ ...a, [q.text]: e.target.value }))}
                  placeholder={q.hint ?? t("workbenchHome.answerPlaceholder")}
                  data-testid={`intake-answer-${q.dimension}`}
                />
              </div>
            ))}
          </div>
        )}

        {!editing && step === "review" && (
          <div className="flex flex-col gap-1">
            <label htmlFor="project-guideline" className="text-11 font-medium text-muted-foreground">
              {t("workbenchHome.principles")}
            </label>
            <Textarea
              id="project-guideline" rows={8} value={problem}
              onChange={(e) => setProblem(e.target.value)}
              data-testid="intake-guideline"
            />
          </div>
        )}

        {!local3D && (editing || step === "brief" || step === "review") && (
          <div className="flex flex-col gap-1">
            <span className="text-11 font-medium text-muted-foreground">
              {t("workbenchHome.tagsMax", { count: DESIGN_PROJECT_MAX_TAGS })}
            </span>
            <TagInput
              value={tags}
              onChange={setTags}
              knownTags={knownTags}
              noteFor={(n) => t("workbenchHome.tagUsage", { count: n })}
              maxTags={DESIGN_PROJECT_MAX_TAGS}
              maxTagLength={DESIGN_PROJECT_TAG_MAX_CHARS}
              draft={tagDraft}
              onDraftChange={setTagDraft}
              testIdPrefix="project-tags"
              emptyHint={t("workbenchHome.tagHint")}
            />
          </div>
        )}

        {askError !== null && (
          <p className="text-11 text-destructive" role="alert" data-testid="project-dialog-ask-error">{t("workbenchHome.askFailed", { reason: describeFailure(askError.error, locale) })}</p>
        )}

        {confirmDiscard && (
          <div className="flex flex-col gap-2 rounded-control border border-border bg-panel p-2" data-testid="project-dialog-discard" role="alertdialog" aria-label={t("workbenchHome.discardTitle")}>
            <p className="text-11">{t("workbenchHome.discardBody")}</p>
            <div className="flex justify-end gap-2">
              <Button variant="outline" size="sm" data-testid="project-dialog-discard-keep" onClick={() => setConfirmDiscard(false)}>{t("workbenchHome.keepEditing")}</Button>
              <Button variant="destructive" size="sm" data-testid="project-dialog-discard-yes" onClick={onClose}>{t("workbenchHome.discard")}</Button>
            </div>
          </div>
        )}

        <div className="flex justify-end gap-2">
          {/*
            * 问答与确认这两步原来都**回不去**：名字打错一个字，只能取消重来（连带丢掉
            * 已经答过的几道题）。回上一步不该收费成重开一次。
            */}
          {!editing && step !== "brief" && (
            <Button variant="ghost" size="sm" data-testid="intake-back"
              onClick={() => setStep(step === "review" ? "questions" : "brief")}>
              {t("workbenchHome.back")}
            </Button>
          )}
          <Button variant="ghost" size="sm" onClick={requestClose}>{t("workbenchHome.cancel")}</Button>
          {local3D && (
            <Button variant="primary" size="sm" data-testid="project-dialog-open-3d" onClick={() => openLocal3D(effectiveName.slice(0, 200))}>
              {t("workbenchHome.local3DOpen")}
            </Button>
          )}
          {!local3D && !editing && step === "brief" && (
            <>
              {/* 整段跳过：引导是帮忙不是关卡，跳过之后不再拦（delta §3.3 / 取舍 ④=A）。 */}
              <Button variant="ghost" size="sm" disabled={!canSubmit} data-testid="intake-skip-all"
                onClick={() => onCreate?.({ name: effectiveName, template, problem: problem.trim(), tags: submitTags(), refFiles })}>
                {t("workbenchHome.skip")}
              </Button>
              <Button variant="primary" size="sm" disabled={!canSubmit || asking} data-testid="intake-ask"
                onClick={() => void ask()}>
                {asking && <Loader2 aria-hidden className="h-3.5 w-3.5 animate-spin" />}
                {t("workbenchHome.ask")}
              </Button>
            </>
          )}
          {!editing && step === "questions" && (
            <Button variant="primary" size="sm" data-testid="intake-next" onClick={toReview}>{t("workbenchHome.next")}</Button>
          )}
          {(editing || step === "review") && (
            <Button
              variant="primary"
              size="sm"
              disabled={!canSubmit}
              data-testid="project-dialog-submit"
              onClick={() =>
                editing
                  // ⚠ 编辑走 `updateProject`，它的入参是 .strict() 且**没有** intake——
                  // 把空数组也捎上会被服务端判 400（e2e 实测，2026-09-08）。
                  ? onSave?.({ name: effectiveName, template, problem: problem.trim(), tags: submitTags() })
                  : onCreate?.({ name: effectiveName, template, problem: problem.trim(), tags: submitTags(), intake: answered(), refFiles })
              }
            >
              {busy && <Loader2 aria-hidden className="h-3.5 w-3.5 animate-spin" />}
              {t(editing ? "workbenchHome.save" : "workbenchHome.create")}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * 没起名时的默认名：「想做什么」的第一句，最多 20 个字（按码点截，不切坏 emoji）。
 * 这只是界面给的默认值——用户看得见、随时能改；不是服务端的命名规则，不重复任何领域逻辑。
 */
export function defaultProjectName(problem: string): string {
  const first = problem.trim().split(/[\n。！？!?；;]/)[0]?.trim() ?? "";
  const chars = Array.from(first);
  return chars.length <= 20 ? first : `${chars.slice(0, 20).join("")}…`;
}
