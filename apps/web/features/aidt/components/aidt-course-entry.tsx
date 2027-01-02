"use client";

import * as React from "react";
import { project as projectContract } from "@repo/contracts";
import { ArrowUpRight, Pencil, Search, UserRoundPlus, UsersRound } from "lucide-react";
import { displayCourses } from "../../../../aidt-studio/web/projectDirectory";
import { ProjectMemberAvatarStack } from "@/components/projects/project-member-avatars";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n/provider";
import type { AidtCourseGroup } from "../lib/aidt-course-context";
import { matchesAidtGroup } from "../lib/aidt-group-search";
import { aidtHref } from "../lib/project-aidt";
import { AidtCoverPreview } from "./aidt-cover-picker";
import { AidtProjectEditDialog, type AidtProjectEditor } from "./aidt-project-edit-dialog";

function AidtProjectCard({ project, members, canManageMembers, onEdit }: AidtCourseGroup & { onEdit?: (trigger: HTMLButtonElement) => void }) {
  const { locale, t } = useI18n();
  const titleId = React.useId();
  const href = aidtHref(project.id);
  const courses = displayCourses(projectContract.readAidtCourseTags(project.tags), locale === "en");
  // The project preview may be incomplete or stale. Only enrich the authorized roster.
  const portraits = new Map(project.members?.map(member => [member.userId, member.avatarArtifactId]));
  const roster = members.map(member => ({ ...member, avatarArtifactId: portraits.get(member.userId) ?? null }));
  const names = members.map(member => member.displayName).join(locale === "en" ? ", " : "、");
  const readOnly = project.readOnlyReason === "org-disabled" ? t("aidtHost.courseEntry.orgDisabledReadOnly")
    : project.status === "archived" || project.readOnlyReason === "archived" ? t("aidtHost.courseEntry.archivedReadOnly") : null;
  const canInvite = canManageMembers && readOnly === null;
  const membersLabel = canInvite ? t("aidtHost.members.quickManage") : t("projBilingual.members.title");
  const MembersIcon = canInvite ? UserRoundPlus : UsersRound;

  return <li className="relative flex min-w-0 flex-col overflow-hidden rounded-2xl border border-border bg-card text-card-foreground shadow-sm transition-shadow hover:shadow-md [container-type:inline-size]">
    <a href={href} data-testid={`aidt-project-${project.id}`}
      className="group flex flex-1 flex-col focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
      <AidtCoverPreview variant="project" name={project.name} value={project.aidtCover ?? ""} />
      <div className="space-y-2 px-4 py-3.5">
        <div className="flex items-center justify-between gap-3">
          <h2 id={titleId} className="line-clamp-2 min-w-0 break-words text-18 font-semibold tracking-tight" title={project.name}>{project.name}</h2>
          <span className="shrink-0 text-muted-foreground transition-colors group-hover:text-card-foreground">
            <span className="sr-only">{t("aidtHost.courseEntry.enterGroup")}</span><ArrowUpRight aria-hidden size={18} />
          </span>
        </div>
        {(readOnly || courses.length > 0) && <div className="flex flex-wrap gap-1.5 text-12">
          {readOnly && <span className="rounded-control border border-border px-2 py-0.5">{readOnly}</span>}
          {courses.map(label => <span key={label} className="max-w-full break-words rounded-control bg-muted px-2 py-0.5">{label}</span>)}
        </div>}
      </div>
    </a>
    {onEdit && <Button type="button" variant="outline" size="icon" aria-describedby={titleId} title={t("projects.edit")}
      className="absolute right-3 top-3 rounded-full shadow-sm" onClick={event => onEdit(event.currentTarget)}>
      <Pencil size={14} aria-hidden /><span className="sr-only">{t("projects.edit")}</span>
    </Button>}
    <a href={`${href}?members=1`} data-testid={`aidt-group-invite-${project.id}`} aria-describedby={titleId}
      className="flex items-center gap-2.5 border-t border-border-subtle px-4 py-3.5 text-12 transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
      <ProjectMemberAvatarStack members={roster} limit={3} />
      <span className="flex-1">
        <span className="block whitespace-nowrap text-13 font-medium">{t("projects.memberCount", { count: members.length })}</span>
        <span className="block truncate text-muted-foreground [contain:inline-size]" title={names} data-testid={`aidt-group-members-${project.id}`}>{names}</span>
      </span>
      <span className="inline-flex items-center gap-1.5 font-medium" title={membersLabel}>
        <MembersIcon aria-hidden className="shrink-0" size={16} />
        <span className="[@container(max-width:336px)]:sr-only">{membersLabel}</span>
      </span>
    </a>
  </li>;
}

/** Project membership is real. Course enrollment is not inferred or created here. */
export function AidtCourseEntry({ groups, courseTags, editor }: {
  groups: readonly AidtCourseGroup[];
  courseTags: readonly string[];
  editor?: AidtProjectEditor;
}) {
  const { t } = useI18n();
  const [editing, setEditing] = React.useState<{ id: string; trigger: HTMLButtonElement } | null>(null);
  // canLink comes from the full project roster's owner role, never from the organization role.
  const canEdit = (group: AidtCourseGroup) => group.canLink && group.project.status === "active" && group.project.readOnlyReason === null;
  const target = editing && groups.find(group => group.project.id === editing.id && canEdit(group));
  const [filter, setFilter] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState("");
  const [query, setQuery] = React.useState("");
  const search = query.trim();
  const searchInput = React.useRef<HTMLInputElement>(null);
  const hasArchived = groups.some(({ project }) => project.status === "archived");
  const status = hasArchived ? statusFilter : "";
  const visible = groups.filter(({ project, members }) => {
    if (status && project.status !== status) return false;
    if (!matchesAidtGroup({ project, members }, query)) return false;
    const labels = projectContract.readAidtCourseTags(project.tags);
    return !filter || (filter === "untagged" ? labels.length === 0 : labels.includes(filter.slice(4)));
  });
  return <section className="space-y-5">
    <div role="group" aria-label={t("projects.filters")} className="flex flex-wrap items-center gap-3 text-14">
      <div className="relative w-full sm:w-80">
        <Search aria-hidden size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
        <input ref={searchInput} aria-label={t("aidtHost.home.searchGroupPlaceholder")} placeholder={t("aidtHost.home.searchGroupPlaceholder")}
          type="search" value={query} onChange={event => setQuery(event.target.value)}
          className="h-10 w-full rounded-control border border-border bg-card pl-9 pr-3 placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring max-[360px]:placeholder:text-12" />
      </div>
      <label className="min-w-0">
        <span className="sr-only">{t("aidtHost.courseEntry.filterByCourse")}</span>
        <select value={filter} onChange={event => setFilter(event.target.value)} className="h-10 max-w-full rounded-control border border-border bg-card px-3 focus-visible:ring-2 focus-visible:ring-ring sm:max-w-60">
          <option value="">{t("aidtHost.courseEntry.allCourses")}</option>
          <option value="untagged">{t("aidtHost.courseEntry.untaggedCourse")}</option>
          {courseTags.map(label => <option key={label} value={`tag:${label}`}>{label}</option>)}
        </select>
      </label>
      {hasArchived && <select aria-label={t("projects.statusFilter")} value={status} onChange={event => setStatusFilter(event.target.value)}
        className="h-10 rounded-control border border-border bg-card px-3 focus-visible:ring-2 focus-visible:ring-ring">
        <option value="">{t("workbenchHome.allStatuses")}</option>
        <option value="active">{t("projects.status.active")}</option>
        <option value="archived">{t("projects.status.archived")}</option>
      </select>}
      {(search || filter || status) && <Button variant="ghost" type="button" onClick={() => { setQuery(""); setFilter(""); setStatusFilter(""); searchInput.current?.focus(); }}>{t("aidtHost.courseEntry.clearFilter")}</Button>}
      <p role="status" className="ml-auto min-w-0 break-words text-13 text-muted-foreground">{visible.length
        ? t("aidtHost.courseEntry.showingCount", { count: visible.length })
        : search ? t("aidtHost.courseEntry.noMatchQuery", { query: search })
        : status ? t("projects.noMatches") : t("aidtHost.courseEntry.noGroupsInCourse")}</p>
    </div>
    <ul className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3" aria-label={t("aidtHost.courseEntry.myGroupsAria")} data-testid="aidt-course-group-list">
      {visible.map(group => <AidtProjectCard key={group.project.id} {...group}
        onEdit={editor && canEdit(group) ? trigger => setEditing({ id: group.project.id, trigger }) : undefined} />)}
    </ul>
    {editor && target && editing && <AidtProjectEditDialog {...editor} item={target.project} courseTags={courseTags}
      trigger={editing.trigger} onClose={() => setEditing(null)} />}
  </section>;
}
