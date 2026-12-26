"use client";
import { AidtCoverPreview } from "./aidt-cover-picker";
import { matchesAidtGroup } from "../lib/aidt-group-search";
import * as React from "react";
import { project as projectContract } from "@repo/contracts";
import { useI18n } from "@/lib/i18n/provider";

import type { AidtCourseGroup } from "../lib/aidt-course-context";
import { aidtHref } from "../lib/project-aidt";

/** Project membership is real. Course enrollment is not inferred or created here. */
export function AidtCourseEntry({ groups, courseTags }: { groups: readonly AidtCourseGroup[]; courseTags: readonly string[] }) {
  const { locale, t } = useI18n();
  const [filter, setFilter] = React.useState("");
  const [query, setQuery] = React.useState("");
  const search = query.trim().toLocaleLowerCase();
  const searching = Boolean(search || filter);
  const memberSeparator = locale === "en" ? ", " : "、";
  const visible = groups.filter(({ project, members }) => {
    const labels = projectContract.readAidtCourseTags(project.tags);
    if (!matchesAidtGroup({ project, members }, query)) return false;
    return !filter || (filter === "untagged" ? labels.length === 0 : labels.includes(filter.slice(4)));
  });
  return <section className="space-y-4">
    <div className="flex flex-wrap items-end gap-3"><input aria-label={t("aidtHost.home.searchGroupPlaceholder")} placeholder={t("aidtHost.home.searchGroupPlaceholder")} type="search" value={query} onChange={e => setQuery(e.target.value)} className="max-w-full rounded-control border border-border bg-card px-3 py-2" />
    <label className="inline-flex items-center gap-2 text-13 font-medium">{t("aidtHost.courseEntry.filterByCourse")}
      <select value={filter} onChange={event => setFilter(event.target.value)} className="rounded-control border border-border bg-card px-3 py-2">
        <option value="">{t("aidtHost.courseEntry.allCourses")}</option><option value="untagged">{t("aidtHost.courseEntry.untaggedCourse")}</option>
        {courseTags.map(label => <option key={label} value={`tag:${label}`}>{label}</option>)}
      </select>
    </label>
    {searching && <button type="button" className="rounded-control px-3 py-2 text-13 underline" onClick={() => { setQuery(""); setFilter(""); }}>{t("aidtHost.courseEntry.clearFilter")}</button>}
    </div>
    <p role="status" className="text-13 text-muted-foreground">{visible.length
      ? t("aidtHost.courseEntry.showingCount", { count: visible.length })
      : search ? t("aidtHost.courseEntry.noMatchQuery", { query: query.trim() }) : t("aidtHost.courseEntry.noGroupsInCourse")}</p>
    <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-label={t("aidtHost.courseEntry.myGroupsAria")} data-testid="aidt-course-group-list">
    {visible.map(({ project, members }) => <li key={project.id} className="min-w-0">
      <div className="flex h-full min-h-44 flex-col gap-4 rounded-2xl border border-border bg-card p-6 text-card-foreground shadow-sm transition-all hover:border-primary">
        <a href={aidtHref(project.id)} data-testid={`aidt-project-${project.id}`} className="flex flex-1 flex-col gap-3 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          {project.aidtCover && <AidtCoverPreview name={project.name} value={project.aidtCover} className="aspect-video w-full overflow-hidden rounded-lg" />}
          <h3 className="break-words text-20 font-semibold tracking-tight">{project.name}</h3>
          {projectContract.readAidtCourseTags(project.tags).map(label => <span key={label} className="max-w-full self-start break-words rounded-full bg-muted px-2 py-1 text-12">{label}</span>)}
          <p className="break-words text-12 text-muted-foreground" data-testid={`aidt-group-members-${project.id}`}>{t("aidtHost.courseEntry.membersPrefix", { names: members.map(member => member.displayName).join(memberSeparator) })}</p>
          <p className="mt-auto flex items-center justify-between text-13 text-muted-foreground">{project.readOnlyReason === "org-disabled" ? t("aidtHost.courseEntry.orgDisabledReadOnly") : project.status === "archived" || project.readOnlyReason === "archived" ? t("aidtHost.courseEntry.archivedReadOnly") : t("aidtHost.courseEntry.enterGroup")}<span aria-hidden>↗</span></p>
        </a>
        <div className="flex items-center justify-between border-t border-border-subtle pt-3">
          <a href={`${aidtHref(project.id)}?members=1`} data-testid={`aidt-group-invite-${project.id}`} className="inline-flex items-center gap-1 rounded-control px-2 py-1 text-12 font-medium text-card-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            {t("aidtHost.members.quickManage")}
          </a>
        </div>
      </div>
    </li>)}
  </ul></section>;
}
