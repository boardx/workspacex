"use client";
import { matchesAidtGroup } from "../lib/aidt-group-search";
import * as React from "react";
import { project } from "@repo/contracts";
import { AidtSheetBrand } from "./aidt-sheet-brand";
import Link from "next/link";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { QuickLanguageToggle } from "@/components/shell/language-switcher";
import { useOptionalSession } from "@/components/session/session-provider";
import { isAidtModuleEnabled } from "@/features/aidt/lib/aidt-module-config";
import { useI18n } from "@/lib/i18n/provider";
import { aidtHref } from "../lib/project-aidt";
import { aidtReportChatHref } from "../lib/aidt-report-task";
import { localizeAidtStepTitle, WORKSHOP_TILES, WorkshopOverview, WorkshopStepTile } from "./aidt-workshop-overview";
import styles from "./aidt-workshop.module.css";
import { loadAidtCourseGroups, type AidtCourseGroup } from "../lib/aidt-course-context";
import { AidtCourseEntry } from "./aidt-course-entry";
import { AidtCoursesPanel } from "./aidt-courses-panel";
import { AidtCreateProjectForm } from "@/features/aidt/components/aidt-create-project-form";
import { AidtStudioFrame } from "./aidt-studio-frame";
import { isGuestWorkspaceSession } from "@/lib/guest-workspace-store";
type Destination = number | "review" | "overview";
function destinationHref(projectId: string, destination: Destination) {
  if (destination === "review") return aidtHref(projectId) + "?view=review";
  if (destination === 7) return aidtReportChatHref(projectId, { tool: "report" });
  return aidtHref(projectId, destination === "overview" ? undefined : destination);
}

export function AidtHome() {
  const { locale, t } = useI18n();
  const context = useOptionalSession();
  const orgId = context?.session?.currentOrgId;
  const bearer = context?.session?.sessionToken;
  const userId = context?.session?.userId;
  const enabled = isAidtModuleEnabled();
  const isGuestLocal = isGuestWorkspaceSession(bearer) || !Boolean(orgId && userId && bearer);
  const hasIdentity = Boolean(orgId && userId && bearer) && !isGuestLocal;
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
    if (!enabled || isGuestLocal || !hasIdentity || !orgId || !userId || !bearer) return;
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
  }, [enabled, isGuestLocal, orgId, userId, bearer, hasIdentity, key, revision]);
  React.useEffect(() => {
    const step = Number(new URLSearchParams(window.location.search).get("step"));
    if (step >= 1 && step <= 7 && Number.isInteger(step)) select({ scope: key, destination: step });
  }, [key]);
  const current = load?.key === key ? load : null;
  const visibleGroups = current?.projects?.filter(group => matchesAidtGroup(group, groupQuery)) ?? [];
  const courseTags = [...new Set((current?.projects ?? []).flatMap(group => project.readAidtCourseTags(group.project.tags)))].sort((a, b) => a.localeCompare(b, locale));
  const memberSeparator = locale === "en" ? ", " : "、";
  // Creation and course management retain their distinct server permissions.
  const canCreate = hasIdentity && (orgRole === "consultant" || orgRole === "lead" || orgRole === "admin");
  const canManageCourses = hasIdentity && (orgRole === "lead" || orgRole === "admin");
  const destinationStep = typeof destination === "number" ? WORKSHOP_TILES.find(step => step.id === destination) : undefined;
  const destinationStepTitle = destinationStep ? localizeAidtStepTitle(destinationStep.id, destinationStep.title, locale, t) : "";
  if (!enabled) return <section role="status" data-testid="aidt-home-disabled">{t("aidtHost.home.moduleDisabled")}</section>;
  // In guest/local mode, open the full 7-step AIDT Studio directly without an empty group lobby wrapper.
  if (isGuestLocal) return <AidtStudioFrame />;
  return <section className="min-h-0 flex-1 overflow-y-auto bg-card" data-testid="aidt-home">
    <header className={styles["stage-header"]}>
      <Link href="/home" className="inline-flex items-center gap-2 rounded-control text-13 font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <ArrowLeft aria-hidden className="h-4 w-4" />{t("aidtHost.home.backToWsx")}
      </Link>
      <span className="border-l border-border-subtle pl-3 text-14 font-semibold sm:pl-5">AIDT</span>
      <AidtSheetBrand />
      <nav aria-label={t("aidtHost.home.navAria")} className={styles.navigation}>
        <a href="#aidt-groups" aria-current="page">{t("aidtHost.home.navLobby")}</a>
        <button type="button" onClick={event => choose("overview", event.currentTarget)}>{t("aidtHost.home.navProjectOverview")}</button>
        <button type="button" onClick={event => choose("review", event.currentTarget)}>{t("aidtHost.home.navOutcomeReview")}</button>
        <Link href="/aidt/studio?view=academy">{t("aidtHost.home.navAcademy")}</Link>
      </nav>
      <QuickLanguageToggle testId="aidt-home-language-toggle" className="min-h-9 min-w-9 rounded-control px-2 text-12" />
    </header>
    <div className={`${styles.groups} space-y-6`} id="aidt-groups">
      <header className={styles["lobby-hero"]}>
        <p className={styles.eyebrow}>{t("aidtHost.home.eyebrow")}</p>
        <h1>{t("aidtHost.home.heroTitle")}</h1>
        {current?.projects && <span className={styles["group-count"]}><strong>{current.projects.length}</strong>{current.partial ? t("aidtHost.home.groupsPartial") : t("aidtHost.home.groupsAvailable")}</span>}
        <p>{t("aidtHost.home.heroDesc")}</p>
        <div className="pt-2">
          <Button asChild variant="primary" data-testid="aidt-open-studio">
            <Link href="/aidt/studio">
              {t("aidtHost.home.openStudio")}
              <ArrowRight aria-hidden className="ml-1.5 h-4 w-4" />
            </Link>
          </Button>
        </div>
      </header>
      <Link className={styles["academy-banner"]} href="/aidt/studio?view=academy"><strong>{t("aidtHost.home.academyBannerTitle")}</strong><span>{t("aidtHost.home.academyBannerCta")}</span></Link>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-24 font-semibold tracking-tight">{t("aidtHost.home.existingHeading")}</h2>
          {hasIdentity && (
            <span
              data-testid="aidt-role-permission-badge"
              className="rounded-full border border-border bg-muted px-2.5 py-0.5 text-11 font-medium text-muted-foreground"
            >
              {canCreate
                ? (locale === "en" ? "Teacher / Admin · Can create & invite members" : "教师 / 管理员 · 可新建小组与邀请成员")
                : (locale === "en" ? "Group Member · Read-only roster" : "普通组员 · 仅协作参与（不可修改或邀请成员）")}
            </span>
          )}
        </div>
        {canCreate && <Button variant="primary" onClick={() => setCreationScope(key)} data-testid="aidt-new">{t("aidtHost.home.newGroupSpace")}</Button>}
      </div>
    {!hasIdentity ? <p role="status">{t("aidtHost.home.loginRequired")}</p> : !current ? <p role="status" data-testid="aidt-home-loading">{t("aidtHost.home.loadingProjects")}</p> : current.error ? <div role="alert" data-testid="aidt-home-error"><p>{t("aidtHost.home.loadFailed")}</p><Button variant="outline" onClick={() => setRevision((n) => n + 1)}>{t("aidtHost.home.retry")}</Button></div> : current.projects?.length === 0 ? <p className="rounded-lg border border-dashed border-border p-6 text-13 text-muted-foreground" data-testid="aidt-home-empty">{t("aidtHost.home.emptyBase")}{locale === "en" ? " " : ""}{canCreate ? t("aidtHost.home.emptyCanCreate") : t("aidtHost.home.emptyMember")}</p> : <AidtCourseEntry key={key} courseTags={courseTags} groups={current.projects ?? []} />}
    {hasIdentity && orgId && userId && bearer && <details className="border-t border-border pt-5 text-13" data-testid="aidt-course-disclosure"><summary className="cursor-pointer rounded-md py-2 font-medium text-muted-foreground transition-colors hover:text-background-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{canManageCourses ? t("aidtHost.home.findAndManageByCourse") : t("aidtHost.home.findByCourse")}</summary><div className="mt-4"><AidtCoursesPanel key={key} actor={{ orgId, userId, sessionToken: bearer }} canManage={canManageCourses} permissionKey={orgRole} availableGroups={current?.projects ?? []} /></div></details>}
    <details className="border-t border-border pt-5 text-13" data-testid="aidt-steps-disclosure">
      <summary className="cursor-pointer rounded-md py-2 font-medium text-muted-foreground transition-colors hover:text-background-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        {t("aidtHost.home.browseSevenSteps")}
      </summary>
      <div className="mt-4">
        <WorkshopOverview testId="aidt-home-overview" action={<button type="button" className={styles.primary} onClick={event => choose("review", event.currentTarget)}>{t("aidtHost.overview.reviewCompleted")}<ArrowRight aria-hidden size={16} /></button>}>
          {WORKSHOP_TILES.map(step => <WorkshopStepTile key={step.id} step={step} onSelect={trigger => choose(step.id, trigger)}
            status={step.id === 1 ? t("aidtHost.home.tileStartAfterSelect") : step.id === 7 ? t("aidtHost.home.tileConfirmSixFirst") : t("aidtHost.home.tileConfirmPrevFirst", { prev: String(step.id - 1).padStart(2, "0") })} />)}
        </WorkshopOverview>
      </div>
    </details>
    <Dialog open={destination !== null} onOpenChange={open => { if (!open) select(null); }}>
      <DialogContent className="max-h-[80dvh] overflow-auto" onCloseAutoFocus={event => {
        event.preventDefault();
        if (creationScope !== key && selectionTrigger.current?.isConnected) selectionTrigger.current.focus();
      }}>
        <DialogTitle>{t("aidtHost.home.chooseGroupTitle")}</DialogTitle>
        <DialogDescription>{destination === "review" ? t("aidtHost.home.chooseDescReview") : destination === "overview" ? t("aidtHost.home.chooseDescOverview") : t("aidtHost.home.chooseDescStep", { title: destinationStepTitle })}</DialogDescription>
        {!hasIdentity ? <p>{t("aidtHost.home.loginRequired")}</p> : !current ? <p role="status">{t("aidtHost.home.loadingGroups")}</p> : current.error
          ? <div role="alert"><p>{t("aidtHost.home.groupsLoadFailed")}</p><Button variant="outline" onClick={() => setRevision(n => n + 1)}>{t("aidtHost.home.retry")}</Button></div>
          : current.projects?.length ? <>
            <input ref={groupSearch} type="search" aria-label={t("aidtHost.home.findTargetGroupAria")} placeholder={t("aidtHost.home.searchGroupPlaceholder")} value={groupQuery} onChange={event => setGroupQuery(event.target.value)} className="w-full rounded-control border border-border bg-card px-3 py-2" />
            <p role="status" className="text-13 text-muted-foreground">{visibleGroups.length ? t("aidtHost.home.selectableGroups", { visible: visibleGroups.length, total: current.projects.length }) : t("aidtHost.home.noMatchingGroups")}</p>
            {groupQuery && <Button variant="ghost" size="sm" onClick={() => { setGroupQuery(""); groupSearch.current?.focus(); }}>{t("aidtHost.home.clearSearch")}</Button>}
            <ul aria-label={t("aidtHost.home.groupsAvailable").trim()} className="space-y-2">{visibleGroups.map(({ project: item, members }) => <li key={item.id}>
            <a className="flex items-center justify-between rounded-control border border-border px-4 py-3 transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
              href={destinationHref(item.id, destination ?? "overview")}>
              <span className="min-w-0 break-words"><strong className="block">{item.name}</strong>
                <span className="block text-12 text-muted-foreground">{[...project.readAidtCourseTags(item.tags), members.map(m => m.displayName).filter(Boolean).join(memberSeparator)].filter(Boolean).join(" · ")}</span>
                {(item.status === "archived" || item.readOnlyReason) && <span className="text-12 text-muted-foreground">{t("aidtHost.home.readOnly")}</span>}
              </span><ArrowRight className="shrink-0" aria-hidden size={16} /></a>
          </li>)}</ul></> : <p>{t("aidtHost.home.emptyBase")}</p>}
        {canCreate && <Button variant="outline" onClick={() => { select(null); setCreationScope(key); }}>{t("aidtHost.home.newGroupSpace")}</Button>}
      </DialogContent>
    </Dialog>
    <Dialog open={canCreate && creationScope === key} onOpenChange={(open) => setCreationScope(open ? key : null)}><DialogContent className="gap-6 rounded-2xl p-6 sm:p-8"><div className="space-y-2"><DialogTitle className="text-24 tracking-tight">{t("aidtHost.home.newGroupTitle")}</DialogTitle><DialogDescription>{t("aidtHost.home.newGroupDesc")}</DialogDescription></div><AidtCreateProjectForm key={key} courseTags={courseTags} cancel={<Button variant="ghost" type="button" onClick={() => setCreationScope(null)}>{t("wb.library.cancel")}</Button>} /></DialogContent></Dialog>
    </div>
  </section>;
}
