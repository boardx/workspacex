"use client";
import * as React from "react";
import { project } from "@repo/contracts";
import Image from "next/image";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { QuickLanguageToggle } from "@/components/shell/language-switcher";
import { ArrowLeft } from "lucide-react";
import { useOptionalSession, type SessionInfo } from "@/components/session/session-provider";
import { ApiError } from "@/lib/api-client";
import { useI18n } from "@/lib/i18n/provider";
import { findProject, getProjectOverview, type ProjectListItem, type ProjectOverview } from "@/lib/live-projects";
import { aidtStep, isAidtProject } from "@/features/aidt/lib/project-aidt";
import { AidtEntityHistory } from "./aidt-entity-history";
import { AidtEntityId } from "@repo/contracts/aidt-stages";
import { AidtProjectOrgAccess } from "./aidt-project-org-access";
import { AidtProjectGroups, type AidtGroupFilters } from "./aidt-project-groups";
import { AidtDesktopProjects, useAidtSessionGeneration } from "./aidt-desktop-projects";
import { isAidtModuleEnabled } from "@/features/aidt/lib/aidt-module-config";
import { readAidtProjectMembership, resolveAidtMembership, type AidtProjectMembership } from "@/features/aidt/lib/aidt-project-membership";
import { ProjectAidt } from "@/features/aidt/components/project-aidt";
import { GuideSnapshotContext, type GuideSnapshots } from "../lib/aidt-guide-cache";
import styles from "./aidt-workshop.module.css";

type WorkspaceProps = { projectId: string; hasGroupEngine?: boolean };

export function AidtProjectWorkspace(props: WorkspaceProps) {
  const session = useOptionalSession()?.session;
  const generation = useAidtSessionGeneration(session?.sessionToken);
  const scope = JSON.stringify([session?.currentOrgId, session?.userId, generation, props.projectId]);
  return <AidtDesktopProjects projectId={props.projectId}>
    <AidtHostedWorkspace key={scope} scope={scope} session={session} {...props} />
  </AidtDesktopProjects>;
}

function AidtHostedWorkspace({ projectId, hasGroupEngine, scope: key, session }: WorkspaceProps & {
  scope: string; session?: SessionInfo | null;
}) {
  const { t } = useI18n();
  const search = useSearchParams();
  const orgId = session?.currentOrgId;
  const bearer = session?.sessionToken;
  const userId = session?.userId;
  const enabled = isAidtModuleEnabled();
  const hasIdentity = Boolean(orgId && userId && bearer);
  const [guideSnapshots] = React.useState<GuideSnapshots>(() => new Map());
  const [load, setLoad] = React.useState<{ key: string; membership?: AidtProjectMembership | null; project: ProjectListItem | null; overview: ProjectOverview | null; error: "denied" | "failed" | null; refreshing?: boolean } | null>(null);
  const onProjectMembersChange = React.useCallback((members: AidtProjectMembership["members"]) => {
    if (!userId) return;
    setLoad(previous => {
      if (previous?.key !== key || !previous.membership || previous.membership.members === members) return previous;
      // Reuse the same membership rules on fresh collaborator lists, including removal and demotion.
      try {
        const membership = resolveAidtMembership(members, userId);
        return membership ? { ...previous, membership } : { key, project: null, overview: null, error: "denied" };
      } catch {
        return { key, project: null, overview: null, error: "failed" };
      }
    });
  }, [key, userId]);
  const [revision, setRevision] = React.useState(0);
  // Keep only filter input while membership is checked. The keyed workspace
  // discards it on identity/project changes, and the next load consumes it once.
  const [refreshFilters, setRefreshFilters] = React.useState<AidtGroupFilters>();
  React.useEffect(() => { if (load) setRefreshFilters(undefined); }, [load]);
  function refreshProject(filters?: AidtGroupFilters) {
    setRefreshFilters(filters);
    // Only an explicit roster refresh may keep the one-time invite link mounted.
    // Identity and project changes replace the keyed workspace entirely.
    const keepRoster = search.get("members") === "1";
    setLoad(previous => keepRoster && previous?.key === key && !previous.error ? { ...previous, refreshing: true } : null);
    setRevision(n => n + 1);
  }
  React.useEffect(() => {
    if (!enabled || !hasIdentity || !orgId || !userId || !bearer) return;
    let active = true;
    const cancellation = new AbortController();
    setLoad(previous => previous?.refreshing && previous.key === key ? previous : null);
    // Overview is the existing membership guard; a list entry alone never grants access.
    void Promise.all([findProject(orgId, projectId), getProjectOverview(projectId)]).then(async ([project, overview]) => {
      if (!active) return;
      if ((project && project.id !== projectId) || overview.projectId !== projectId) throw new Error("AIDT_PROJECT_SCOPE_MISMATCH");
      // Overview permits some organization management observers. The real group roster
      // must also include this actor before any teaching content is mounted.
      let membership: AidtProjectMembership | null = null;
      if (isAidtProject(project)) {
        membership = await readAidtProjectMembership(projectId, userId, bearer, cancellation.signal).catch(() => { throw new Error("AIDT_MEMBERSHIP_LOOKUP_FAILED"); });
        if (!active) return;
        if (!membership) { setLoad({ key, project: null, overview: null, error: "denied" }); return; }
      }
      if (active) setLoad({ key, project, overview, membership, error: null });
    }).catch((e: unknown) => {
      if (active) setLoad({ key, project: null, overview: null, error: e instanceof ApiError && e.status === 403 ? "denied" : "failed" });
    });
    return () => { active = false; cancellation.abort(); };
  }, [enabled, orgId, userId, bearer, hasIdentity, projectId, key, revision]);
  const current = load?.key === key ? load : null;
  const step = search.get("step");
  const rawEntityId = search.get("entity");
  const entity = AidtEntityId.safeParse(rawEntityId);
  if (rawEntityId !== null && (!entity.success || !step || !/^[1-6]$/.test(step))) {
    return <p role="alert">{t("aidtHost.workspace.invalidArtifactLink")}</p>;
  }
  if (!enabled) return <section role="status" data-testid="aidt-workspace-disabled">{t("aidtHost.home.moduleDisabled")}</section>;
  const revisionParam = search.get("entityRevision");
  if (revisionParam !== null && current?.error === null && isAidtProject(current.project) && bearer) {
    const selectedStep = aidtStep(step ? `aidt-${step}` : null);
    const revision = /^\d{1,10}$/.test(revisionParam) ? Number(revisionParam) : 0;
    if (!entity.success || !selectedStep || revision < 1 || revision > 2147483647) return <p role="alert">{t("aidtHost.workspace.invalidRevisionLink")}</p>;
    return <AidtEntityHistory key={JSON.stringify([key, selectedStep.id, entity.data, revision])}
      projectId={projectId} step={selectedStep} entityId={entity.data} revision={revision} token={bearer} timestamp={search.get("timestamp")} sourceId={search.get("sourceId")} />;
  }
  if (!step && !["overview", "review"].includes(search.get("view") ?? "") &&
      current?.project && isAidtProject(current.project) && current.overview && orgId && userId && bearer) {
    const readOnlyLabel = current.project.readOnlyReason === "org-disabled" ? t("aidtHost.courseEntry.orgDisabledReadOnly")
      : current.overview.status === "archived" || current.project.status === "archived" || current.project.readOnlyReason === "archived"
        ? t("aidtHost.courseEntry.archivedReadOnly") : undefined;
    return <AidtProjectGroups hasGroupEngine={hasGroupEngine} key={JSON.stringify([key, current.membership?.role, search.get("group"), search.get("members")])} projectId={projectId} projectName={current.project.name}
      projectTags={project.readAidtCourseTags(current.project.tags)}
      projectMembers={current.membership?.members ?? []} onProjectMembersChange={onProjectMembersChange}
      orgId={orgId} userId={userId} sessionToken={bearer}
      owner={current.membership?.role === "owner"} admin={current.membership?.role === "admin"}
      initialFilters={refreshFilters} onRefreshProject={refreshProject} refreshing={current.refreshing} readOnlyLabel={readOnlyLabel}
      readOnly={current.overview.status !== "active" || current.project.status !== "active" || current.project.readOnlyReason !== null} />;
  }
  return <div className="flex h-full min-h-0 flex-col bg-card" data-testid="aidt-project-workspace">
    {(!step || !current?.project || !isAidtProject(current.project)) && <header className={`${styles["stage-header"]} justify-between`}>
      <div className="flex min-w-0 items-center gap-3">
        <Image src="/aidt/design-thinking-school.png" width={760} height={250} alt={t("aidtHost.brandAlt")} className="hidden h-auto w-24 md:block" />
        <span className="text-14 font-semibold">{t("aidtHost.workspace.workshopTitle")}</span>
        <Link href="/aidt" aria-label={t("aidtHost.workspace.backToGroupSpace")} className="shrink-0 rounded-control p-2 text-muted-foreground transition-colors hover:bg-muted hover:text-background-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><ArrowLeft aria-hidden className="h-4 w-4" /></Link>
        {current?.error === null && <span className="truncate text-14 font-medium">{current.overview?.name}</span>}
      </div>
      <nav aria-label={t("aidtHost.home.navAria")} className={styles.navigation}><Link href="/aidt">{t("aidtHost.home.navLobby")}</Link><Link aria-current={!step && search.get("view") !== "review" ? "page" : undefined} href={`/aidt/${encodeURIComponent(projectId)}?view=overview`}>{t("aidtHost.home.navProjectOverview")}</Link><Link aria-current={!step && search.get("view") === "review" ? "page" : undefined} href={`/aidt/${encodeURIComponent(projectId)}?view=review`}>{t("aidtHost.home.navOutcomeReview")}</Link></nav>
      <div className="flex shrink-0 items-center gap-2">
        <QuickLanguageToggle testId="aidt-project-language-toggle" className="min-h-9 min-w-9 rounded-control px-2 text-12" />
      </div>
    </header>}
    {!session || !hasIdentity ? <p role="status" className="p-4">{t("aidtHost.home.loginRequired")}</p> : !current ? <p role="status" data-testid="aidt-project-loading" className="p-4">{t("aidtHost.workspace.loadingProject")}</p> : current.error === "denied" ? <AidtProjectOrgAccess key={JSON.stringify([key, session.orgIds])} projectId={projectId} session={session} /> : current.error === "failed" ? <div role="alert" className="p-4" data-testid="aidt-project-error"><p>{t("aidtHost.workspace.readProjectFailed")}</p><Button variant="outline" onClick={() => setRevision((n) => n + 1)}>{t("aidtHost.home.retry")}</Button></div> : !isAidtProject(current.project) ? <p role="alert" data-testid="aidt-profile-required" className="p-4">{t("aidtHost.workspace.notAidtSpace")}</p> : <GuideSnapshotContext.Provider value={guideSnapshots}><ProjectAidt key={entity.success ? `${step}:${entity.data}` : "stage"} activeEntityId={entity.success ? entity.data : undefined} projectId={projectId} projectName={current.overview?.name} sub={step ? `aidt-${step}` : "aidt"} canWrite={current.overview?.status === "active" && current.project?.readOnlyReason === null} /></GuideSnapshotContext.Provider>}
  </div>;
}
