"use client";
import { matchesAidtGroup } from "../lib/aidt-group-search";
import * as React from "react";
import { project } from "@repo/contracts";
import { AidtFormDialogContent } from "./aidt-form-dialog";
import { AidtSheetBrand } from "./aidt-sheet-brand";
import Link from "next/link";
import { ArrowRight, BookOpen, FolderKanban, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { QuickLanguageToggle } from "@/components/shell/language-switcher";
import { useOptionalSession } from "@/components/session/session-provider";
import { isAidtModuleEnabled } from "@/features/aidt/lib/aidt-module-config";
import { useI18n } from "@/lib/i18n/provider";
import { aidtHref } from "../lib/project-aidt";
import { localizeAidtStepTitle, WORKSHOP_TILES } from "./aidt-workshop-overview";
import { loadAidtCourseGroups, type AidtCourseGroup } from "../lib/aidt-course-context";
import { AidtCourseEntry } from "./aidt-course-entry";
import { AidtCoverPreview } from "./aidt-cover-picker";
import { AidtCreateProjectForm } from "@/features/aidt/components/aidt-create-project-form";
import { AidtStudioFrame } from "./aidt-studio-frame";
import { AidtDesktopProjects, useAidtSessionGeneration } from "./aidt-desktop-projects";
import { GUEST_LOCAL_OFFLINE_TOKEN } from "@/lib/guest-workspace-store";
export function AidtHome() {
  return <AidtDesktopProjects><AidtHostedHome /></AidtDesktopProjects>;
}

function AidtHostedHome() {
  const { locale, t } = useI18n();
  const context = useOptionalSession();
  const orgId = context?.session?.currentOrgId;
  const bearer = context?.session?.sessionToken;
  const userId = context?.session?.userId;
  const enabled = isAidtModuleEnabled();
  // Guest-capable routes also set a browser flag for authenticated users. Only the active identity decides.
  const isGuestLocal = bearer === GUEST_LOCAL_OFFLINE_TOKEN || !Boolean(orgId && userId && bearer);
  const hasIdentity = Boolean(orgId && userId && bearer) && !isGuestLocal;
  const orgRole = context?.identity?.orgRole ?? null;
  const sessionGeneration = useAidtSessionGeneration(bearer);
  const identity = JSON.stringify([orgId, userId, sessionGeneration, orgRole]);
  const lifecycle = React.useRef({ identity, generation: 0 });
  if (lifecycle.current.identity !== identity) lifecycle.current = { identity, generation: lifecycle.current.generation + 1 };
  const key = JSON.stringify([identity, lifecycle.current.generation]);
  const [load, setLoad] = React.useState<{ key: string; projects: readonly AidtCourseGroup[] | null; error: boolean; partial?: boolean } | null>(null);
  const [revision, setRevision] = React.useState(0);
  const [creationScope, setCreationScope] = React.useState<string | null>(null);
  const [selection, select] = React.useState<{ scope: string; destination: number } | null>(null);
  const destination = selection?.scope === key ? selection.destination : null;
  const [groupQuery, setGroupQuery] = React.useState("");
  const groupSearch = React.useRef<HTMLInputElement>(null);
  React.useEffect(() => { setCreationScope(null); select(null); setGroupQuery(""); }, [key]);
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
  const canCreate = hasIdentity && (orgRole === "consultant" || orgRole === "lead" || orgRole === "admin");
  const destinationStep = typeof destination === "number" ? WORKSHOP_TILES.find(step => step.id === destination) : undefined;
  const destinationStepTitle = destinationStep ? localizeAidtStepTitle(destinationStep.id, destinationStep.title, locale, t) : "";
  if (!enabled) return <section role="status" data-testid="aidt-home-disabled">{t("aidtHost.home.moduleDisabled")}</section>;
  // In guest/local mode, open the full 7-step AIDT Studio directly without an empty group lobby wrapper.
  if (isGuestLocal) return <AidtStudioFrame />;
  return <section className="min-h-full bg-card text-card-foreground" data-testid="aidt-home">
    <header className="border-b border-border">
      <div className="mx-auto flex max-w-7xl items-center gap-3 px-4 sm:gap-6 sm:px-8 lg:px-12">
        <span className="text-20 font-bold tracking-tight">AIDT</span>
        <nav className="flex min-w-0 items-stretch gap-3 text-13 sm:gap-6 sm:text-14" aria-label={t("aidtHost.home.navAria")}>
          <Link href="/aidt" aria-current="page"
            className="flex min-h-16 items-center gap-2 border-b-2 border-primary font-semibold transition-colors hover:text-primary focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
            <FolderKanban className="hidden sm:block" aria-hidden size={17} />{t("ui.projects")}
          </Link>
          <Link href="/aidt/studio?view=academy"
            className="flex items-center gap-2 border-b-2 border-transparent font-medium text-muted-foreground transition-colors hover:text-card-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
            <BookOpen className="hidden sm:block" aria-hidden size={17} />{t("aidtHost.home.navAcademy")}
          </Link>
        </nav>
        <div className="ml-auto hidden lg:flex"><AidtSheetBrand /></div>
        <QuickLanguageToggle testId="aidt-home-language-toggle" className="ml-auto min-h-9 min-w-9 text-12 lg:ml-0" />
      </div>
    </header>
    <div className="mx-auto max-w-7xl space-y-5 px-4 py-6 sm:px-8 sm:py-8 lg:px-12" id="aidt-groups">
      <header className="flex flex-wrap items-center justify-between gap-3" data-testid="aidt-home-actions">
        <h1 className="text-24 font-semibold tracking-tight sm:text-30">{t("aidtHost.home.heroTitle")}</h1>
        {canCreate && <Button type="button" variant="primary" size="lg" className="h-10 px-4" onClick={() => setCreationScope(key)} data-testid="aidt-new">
          <Plus aria-hidden size={17} />{t("aidtHost.home.newGroupSpace")}
        </Button>}
      </header>
      {current?.partial && <p role="status">{current.projects?.length} {t("aidtHost.home.groupsPartial")}</p>}
      {!current ? <p role="status" data-testid="aidt-home-loading">{t("aidtHost.home.loadingProjects")}</p>
        : current.error ? <div role="alert" data-testid="aidt-home-error" className="space-y-3">
          <p>{t("aidtHost.home.loadFailed")}</p>
          <Button variant="outline" onClick={() => setRevision(n => n + 1)}>{t("aidtHost.home.retry")}</Button>
        </div>
        : current.projects?.length === 0 ? <div className="grid justify-items-center gap-2 px-4 py-16 text-center" data-testid="aidt-home-empty">
          <AidtCoverPreview name="AIDT" value="" variant="project" className="mb-4 max-w-40 rounded-card" />
          <h2 className="text-18 font-semibold">{t("aidtHost.home.emptyBase")}</h2>
          <p className="text-14 text-muted-foreground">{canCreate ? t("aidtHost.home.emptyCanCreate") : t("aidtHost.home.emptyMember")}</p>
        </div>
        : <AidtCourseEntry key={key} courseTags={courseTags} groups={current.projects ?? []}
          editor={orgId && userId && bearer ? {
            actor: { orgId, userId, sessionToken: bearer },
            onSaved: () => setRevision(n => n + 1),
          } : undefined}
        />}
    <Dialog open={destination !== null} onOpenChange={open => { if (!open) select(null); }}>
      <DialogContent className="max-h-[80dvh] overflow-auto">
        <DialogTitle>{t("aidtHost.home.chooseGroupTitle")}</DialogTitle>
        <DialogDescription>{t("aidtHost.home.chooseDescStep", { title: destinationStepTitle })}</DialogDescription>
        {!hasIdentity ? <p>{t("aidtHost.home.loginRequired")}</p> : !current ? <p role="status">{t("aidtHost.home.loadingGroups")}</p> : current.error
          ? <div role="alert"><p>{t("aidtHost.home.groupsLoadFailed")}</p><Button variant="outline" onClick={() => setRevision(n => n + 1)}>{t("aidtHost.home.retry")}</Button></div>
          : current.projects?.length ? <>
            <input ref={groupSearch} type="search" aria-label={t("aidtHost.home.findTargetGroupAria")} placeholder={t("aidtHost.home.searchGroupPlaceholder")} value={groupQuery} onChange={event => setGroupQuery(event.target.value)} className="w-full rounded-control border border-border bg-card px-3 py-2" />
            <p role="status" className="text-13 text-muted-foreground">{visibleGroups.length ? t("aidtHost.home.selectableGroups", { visible: visibleGroups.length, total: current.projects.length }) : t("aidtHost.home.noMatchingGroups")}</p>
            {groupQuery && <Button variant="ghost" size="sm" onClick={() => { setGroupQuery(""); groupSearch.current?.focus(); }}>{t("aidtHost.home.clearSearch")}</Button>}
            <ul aria-label={t("aidtHost.home.groupsAvailable").trim()} className="space-y-2">{visibleGroups.map(({ project: item, members }) => <li key={item.id}>
            <a className="flex items-center justify-between rounded-control border border-border px-4 py-3 transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
              href={aidtHref(item.id) + "?start=" + destination}>
              <span className="min-w-0 break-words"><strong className="block">{item.name}</strong>
                <span className="block text-12 text-muted-foreground">{[...project.readAidtCourseTags(item.tags), members.map(m => m.displayName).filter(Boolean).join(memberSeparator)].filter(Boolean).join(" · ")}</span>
                {(item.status === "archived" || item.readOnlyReason) && <span className="text-12 text-muted-foreground">{t("aidtHost.home.readOnly")}</span>}
              </span><ArrowRight className="shrink-0" aria-hidden size={16} /></a>
          </li>)}</ul></> : <p>{t("aidtHost.home.emptyBase")}</p>}
        {canCreate && <Button variant="primary" onClick={() => { select(null); setCreationScope(key); }}>{t("aidtHost.home.newGroupSpace")}</Button>}
      </DialogContent>
    </Dialog>
    {canCreate && creationScope === key && <NewProjectDialog courseTags={courseTags} onClose={refresh => {
      setCreationScope(null);
      if (refresh) setRevision(n => n + 1);
    }} />}
    </div>
  </section>;
}

function NewProjectDialog({ courseTags, onClose }: { courseTags: readonly string[]; onClose: (refresh: boolean) => void }) {
  const { locale, t } = useI18n();
  const [state, setState] = React.useState<"idle" | "pending" | "slow" | "settled">("idle");
  const pending = state === "pending" || state === "slow";
  React.useEffect(() => {
    if (state !== "pending") return;
    // A slow POST may already be committed. Offer a list refresh without allowing another POST.
    const timer = window.setTimeout(() => setState("slow"), 30_000);
    return () => window.clearTimeout(timer);
  }, [state]);
  function dismiss() {
    if (!pending) onClose(state === "settled");
  }
  return <Dialog open onOpenChange={open => { if (!open) dismiss(); }}>
    <AidtFormDialogContent title={t("aidtHost.home.newGroupTitle")} description={t("aidtHost.home.newGroupDesc")} hideClose={pending}>
      {state === "slow" && <p role="status" className="px-6 pt-3 text-13">
        {locale === "en" ? "This is taking longer than usual. Check your projects before creating another one."
          : "处理时间较长，请先查看项目列表，避免重复创建。"}
      </p>}
      <AidtCreateProjectForm courseTags={courseTags} onPendingChange={busy => setState(busy ? "pending" : "settled")}
        cancel={state === "slow"
          ? <Button variant="outline" type="button" onClick={() => onClose(true)}>{t("projectWorkbench.backList")}</Button>
          : <Button variant="outline" type="button" disabled={pending} onClick={dismiss}>{t("wb.library.cancel")}</Button>} />
    </AidtFormDialogContent>
  </Dialog>;
}
