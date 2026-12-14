"use client";
import { matchesAidtGroup } from "../lib/aidt-group-search";
import * as React from "react";
import { project } from "@repo/contracts";
import { AidtSheetBrand } from "./aidt-sheet-brand";
import Link from "next/link";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useOptionalSession } from "@/components/session/session-provider";
import { isAidtModuleEnabled } from "@/features/aidt/lib/aidt-module-config";
import { aidtHref } from "../lib/project-aidt";
import { aidtReportChatHref } from "../lib/aidt-report-task";
import { WORKSHOP_TILES, WorkshopOverview, WorkshopStepTile } from "./aidt-workshop-overview";
import styles from "./aidt-workshop.module.css";
import { loadAidtCourseGroups, type AidtCourseGroup } from "../lib/aidt-course-context";
import { AidtCourseEntry } from "./aidt-course-entry";
import { AidtCoursesPanel } from "./aidt-courses-panel";
import { AidtCreateProjectForm } from "@/features/aidt/components/aidt-create-project-form";
type Destination = number | "review" | "overview";
function destinationHref(projectId: string, destination: Destination) {
  if (destination === "review") return aidtHref(projectId) + "?view=review";
  if (destination === 7) return aidtReportChatHref(projectId, { tool: "report" });
  return aidtHref(projectId, destination === "overview" ? undefined : destination);
}

export function AidtHome() {
  const context = useOptionalSession();
  const orgId = context?.session?.currentOrgId;
  const bearer = context?.session?.sessionToken;
  const userId = context?.session?.userId;
  const enabled = isAidtModuleEnabled();
  const hasIdentity = Boolean(orgId && userId && bearer);
  const orgRole = context?.identity?.orgRole ?? null;
  const identity = JSON.stringify([orgId, userId, bearer, orgRole]);
  const lifecycle = React.useRef({ identity, generation: 0 });
  if (lifecycle.current.identity !== identity) lifecycle.current = { identity, generation: lifecycle.current.generation + 1 };
  const key = JSON.stringify([identity, lifecycle.current.generation]);
  const [load, setLoad] = React.useState<{ key: string; projects: readonly AidtCourseGroup[] | null; error: boolean; partial?: boolean } | null>(null);
  const [revision, setRevision] = React.useState(0);
  const [creationScope, setCreationScope] = React.useState<string | null>(null);
  const [selection, select] = React.useState<{ scope: string; destination: Destination } | null>(null);
  const destination = selection?.scope === key ? selection.destination : null;
  const [groupQuery, setGroupQuery] = React.useState("");
  const groupSearch = React.useRef<HTMLInputElement>(null);
  const selectionTrigger = React.useRef<HTMLButtonElement | null>(null);
  function choose(destination: Destination, trigger: HTMLButtonElement) {
    setGroupQuery("");
    selectionTrigger.current = trigger;
    select({ scope: key, destination });
  }
  React.useEffect(() => { setCreationScope(null); select(null); }, [key]);
  React.useEffect(() => {
    if (!enabled || !hasIdentity || !orgId || !userId || !bearer) return;
    let active = true;
    const cancellation = new AbortController();
    setLoad(null);
    void loadAidtCourseGroups({ orgId, userId, sessionToken: bearer, signal: cancellation.signal }, projects => {
      if (active && !cancellation.signal.aborted) setLoad({ key, projects, error: false, partial: true });
    }).then((projects) => {
      if (active && !cancellation.signal.aborted) setLoad({ key, projects, error: false });
    })
      .catch(() => { if (active) setLoad({ key, projects: null, error: true }); });
    return () => { active = false; cancellation.abort(); };
  }, [enabled, orgId, userId, bearer, hasIdentity, key, revision]);
  React.useEffect(() => {
    const step = Number(new URLSearchParams(window.location.search).get("step"));
    if (step >= 1 && step <= 7 && Number.isInteger(step)) select({ scope: key, destination: step });
  }, [key]);
  const current = load?.key === key ? load : null;
  const visibleGroups = current?.projects?.filter(group => matchesAidtGroup(group, groupQuery)) ?? [];
  const courseTags = [...new Set((current?.projects ?? []).flatMap(group => project.readAidtCourseTags(group.project.tags)))].sort((a, b) => a.localeCompare(b, "zh-CN"));
  // Creation and course management retain their distinct server permissions.
  const canCreate = hasIdentity && (orgRole === "consultant" || orgRole === "lead" || orgRole === "admin");
  const canManageCourses = hasIdentity && (orgRole === "lead" || orgRole === "admin");
  if (!enabled) return <section role="status" data-testid="aidt-home-disabled">教学模块尚未启用。</section>;
  return <section className="min-h-0 flex-1 overflow-y-auto bg-card" data-testid="aidt-home">
    <header className={styles["stage-header"]}>
      <Link href="/home" className="inline-flex items-center gap-2 rounded-control text-13 font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <ArrowLeft aria-hidden className="h-4 w-4" />返回 WorkspaceX
      </Link>
      <span className="border-l border-border-subtle pl-3 text-14 font-semibold sm:pl-5">AIDT</span>
      <AidtSheetBrand />
      <nav aria-label="工作坊导航" className={styles.navigation}>
        <a href="#aidt-groups" aria-current="page">小组大厅</a>
        <button type="button" onClick={event => choose("overview", event.currentTarget)}>项目总览</button>
        <button type="button" onClick={event => choose("review", event.currentTarget)}>成果回顾</button>
        <Link href="/aidt/studio?view=academy">📚 学习中心</Link>
      </nav>
    </header>
    <div className={`${styles.groups} space-y-6`} id="aidt-groups">
      <header className={styles["lobby-hero"]}>
        <p className={styles.eyebrow}>AIDT · 七步工作坊</p>
        <h1>小组与项目工作台</h1>
        {current?.projects && <span className={styles["group-count"]}><strong>{current.projects.length}</strong>{current.partial ? "个小组已就绪，继续加载中…" : "可进入的小组"}</span>}
        <p>选择学习小组，继续本组的设计任务、查看成果或整理项目报告。</p>
        <div className="pt-2">
          <Button asChild variant="primary" data-testid="aidt-open-studio">
            <Link href="/aidt/studio">
              打开完整 AIDT Studio
              <ArrowRight aria-hidden className="ml-1.5 h-4 w-4" />
            </Link>
          </Button>
        </div>
      </header>
      <Link className={styles["academy-banner"]} href="/aidt/studio?view=academy"><strong>📚 设计思维学习中心</strong><span>开始学习 →</span></Link>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-24 font-semibold tracking-tight">已有小组与项目</h2>
        {canCreate && <Button variant="primary" onClick={() => setCreationScope(key)} data-testid="aidt-new">新建小组空间</Button>}
      </div>
    {!hasIdentity ? <p role="status">请先登录并选择组织。</p> : !current ? <p role="status" data-testid="aidt-home-loading">正在加载 AIDT 项目…</p> : current.error ? <div role="alert" data-testid="aidt-home-error"><p>项目加载失败，不能确定当前项目列表。</p><Button variant="outline" onClick={() => setRevision((n) => n + 1)}>重试</Button></div> : current.projects?.length === 0 ? <p className="rounded-lg border border-dashed border-border p-6 text-13 text-muted-foreground" data-testid="aidt-home-empty">还没有可进入的小组空间。{canCreate ? "请为每个学习小组分别创建空间，再添加组员。" : "请老师或空间负责人将你加入相应小组；加入后会出现在这里。"}</p> : <AidtCourseEntry key={key} courseTags={courseTags} groups={current.projects ?? []} />}
    {hasIdentity && orgId && userId && bearer && <details className="border-t border-border pt-5 text-13" data-testid="aidt-course-disclosure"><summary className="cursor-pointer rounded-md py-2 font-medium text-muted-foreground transition-colors hover:text-background-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">按课程查找{canManageCourses ? "与管理" : ""}</summary><div className="mt-4"><AidtCoursesPanel key={key} actor={{ orgId, userId, sessionToken: bearer }} canManage={canManageCourses} permissionKey={orgRole} availableGroups={current?.projects ?? []} /></div></details>}
    <details open><summary className="cursor-pointer">浏览七步工作坊</summary>
    <WorkshopOverview testId="aidt-home-overview" action={<button type="button" className={styles.primary} onClick={event => choose("review", event.currentTarget)}>回顾成果<ArrowRight aria-hidden size={16} /></button>}>
      {WORKSHOP_TILES.map(step => <WorkshopStepTile key={step.id} step={step} onSelect={trigger => choose(step.id, trigger)}
        status={step.id === 1 ? "选择小组后开始" : step.id === 7 ? "需确认前六步成果" : `需先确认第 ${String(step.id - 1).padStart(2, "0")} 步`} />)}
    </WorkshopOverview>
    </details>
    <Dialog open={destination !== null} onOpenChange={open => { if (!open) select(null); }}>
      <DialogContent className="max-h-[80dvh] overflow-auto" onCloseAutoFocus={event => {
        event.preventDefault();
        if (creationScope !== key && selectionTrigger.current?.isConnected) selectionTrigger.current.focus();
      }}>
        <DialogTitle>选择小组</DialogTitle>
        <DialogDescription>{destination === "review" ? "查看小组已确认的成果。" : destination === "overview" ? "打开小组工作坊总览。" : `进入「${WORKSHOP_TILES.find(step => step.id === destination)?.title ?? ""}」，查看本组进度。`}</DialogDescription>
        {!hasIdentity ? <p>请先登录并选择组织。</p> : !current ? <p role="status">正在加载小组…</p> : current.error
          ? <div role="alert"><p>小组加载失败。</p><Button variant="outline" onClick={() => setRevision(n => n + 1)}>重试</Button></div>
          : current.projects?.length ? <>
            <input ref={groupSearch} type="search" aria-label="查找目标小组" placeholder="搜索小组、课程或成员" value={groupQuery} onChange={event => setGroupQuery(event.target.value)} className="w-full rounded-control border border-border bg-card px-3 py-2" />
            <p role="status" className="text-13 text-muted-foreground">{visibleGroups.length ? `可选择 ${visibleGroups.length} / ${current.projects.length} 个小组` : "没有匹配的小组，请调整搜索内容。"}</p>
            {groupQuery && <Button variant="ghost" size="sm" onClick={() => { setGroupQuery(""); groupSearch.current?.focus(); }}>清除搜索</Button>}
            <ul aria-label="可进入的小组" className="space-y-2">{visibleGroups.map(({ project: item, members }) => <li key={item.id}>
            <a className="flex items-center justify-between rounded-control border border-border px-4 py-3 transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
              href={destinationHref(item.id, destination ?? "overview")}>
              <span className="min-w-0 break-words"><strong className="block">{item.name}</strong>
                <span className="block text-12 text-muted-foreground">{[...project.readAidtCourseTags(item.tags), members.map(m => m.displayName).filter(Boolean).join("、")].filter(Boolean).join(" · ")}</span>
                {(item.status === "archived" || item.readOnlyReason) && <span className="text-12 text-muted-foreground">只读</span>}
              </span><ArrowRight className="shrink-0" aria-hidden size={16} /></a>
          </li>)}</ul></> : <p>还没有可进入的小组空间。</p>}
        {canCreate && <Button variant="outline" onClick={() => { select(null); setCreationScope(key); }}>新建小组空间</Button>}
      </DialogContent>
    </Dialog>
    <Dialog open={canCreate && creationScope === key} onOpenChange={(open) => setCreationScope(open ? key : null)}><DialogContent className="gap-6 rounded-2xl p-6 sm:p-8"><div className="space-y-2"><DialogTitle className="text-24 tracking-tight">新建小组</DialogTitle><DialogDescription>先给小组起个名字，研究主题稍后一起讨论。</DialogDescription></div><AidtCreateProjectForm key={key} courseTags={courseTags} cancel={<Button variant="ghost" type="button" onClick={() => setCreationScope(null)}>取消</Button>} /></DialogContent></Dialog>
    </div>
  </section>;
}
