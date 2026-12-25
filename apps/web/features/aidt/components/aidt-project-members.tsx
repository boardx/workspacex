"use client";

import * as React from "react";
import { Link2, RefreshCw, UsersRound } from "lucide-react";
import { ProjectInviteLinkSection } from "@/components/project/project-invite-link-section";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/lib/i18n/provider";
import { listOrgMembers } from "@/lib/live-org-admin";
import {
  addNonWorkshopMember, listNonWorkshopMembers, removeNonWorkshopMember,
} from "@/lib/live-project-collaborators";
import { describeInvitationFailure, listInvitations } from "@/lib/live-project-invitations";
import styles from "./aidt-project-members.module.css";

type Props = {
  projectId: string;
  orgId: string;
  canManage: boolean;
  onChanged: () => void;
};

function useList<T>(read: (id: string) => Promise<T>, id: string) {
  const [value, setValue] = React.useState<T>();
  const [error, setError] = React.useState<unknown>(null);
  const [revision, reload] = React.useReducer((n: number) => n + 1, 0);
  const [loading, setLoading] = React.useState(true);
  React.useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    void read(id).then(
      data => { if (active) setValue(data); },
      err => { if (active) setError(err); },
    ).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [read, id, revision]);
  return { value, loading, error, reload };
}

function LoadFailure({ error, retry }: { error: unknown; retry: () => void }) {
  const { locale } = useI18n();
  return <div role="alert" className="flex flex-wrap items-center gap-2 text-13 text-destructive">
    {describeInvitationFailure(error, locale)}
    <Button size="sm" variant="outline" onClick={retry}>{locale === "en" ? "Retry" : "重试"}</Button>
  </div>;
}

function Invitation({ projectId }: { projectId: string }) {
  const { locale } = useI18n();
  const en = locale === "en";
  const links = useList(listInvitations, projectId);
  const active = links.value?.invitations.find(item => item.kind === "link" && item.status === "pending");
  return <section className={styles.card} data-testid="aidt-invite-by-link">
    <h3><Link2 size={18} aria-hidden />{en ? "Invite by link" : "通过链接邀请"}</h3>
    <p className="text-13 leading-relaxed text-muted-foreground">
      {en ? "After signing in or registering, invitees join this organization first, then this AIDT project. Existing members join the project directly."
        : "受邀人登录或注册后，会先加入本组织，再自动加入当前 AIDT 项目。已有组织成员直接加入项目。"}
    </p>
    {links.error != null && <LoadFailure error={links.error} retry={links.reload} />}
    {!links.value && links.loading && <p role="status">{en ? "Checking links…" : "正在检查邀请链接…"}</p>}
    {links.value && <fieldset disabled={links.loading} className="min-w-0">
      <ProjectInviteLinkSection aidt projectId={projectId} existing={active ?? null} onChanged={links.reload} />
    </fieldset>}
  </section>;
}

function OrganizationPicker({ orgId, members, busy, add }: {
  orgId: string;
  members: Set<string>;
  busy: boolean;
  add: (ids: string[]) => Promise<string[]>;
}) {
  const en = useI18n().locale === "en";
  const org = useList(listOrgMembers, orgId);
  const [search, setSearch] = React.useState("");
  const [selected, setSelected] = React.useState<string[]>([]);
  const candidates = org.value?.members.filter(m => m.status === "active" && !members.has(m.userId)) ?? [];
  const picked = candidates.filter(m => selected.includes(m.userId)).map(m => m.userId);
  const term = search.trim().toLowerCase();
  const visible = candidates.filter(m => [m.displayName, m.email].some(s => s.toLowerCase().includes(term)));
  const label = en ? "Search by name or email" : "搜索姓名或邮箱";
  return <section className={styles.card} data-testid="aidt-invite-from-org">
    <h3><UsersRound size={18} aria-hidden />{en ? "Add organization members" : "添加本组织成员"}</h3>
    {org.loading && <p role="status">{en ? "Loading members…" : "正在加载组织成员…"}</p>}
    {org.error != null && <LoadFailure error={org.error} retry={org.reload} />}
    {org.value && (candidates.length === 0
      ? <p className="text-13 text-muted-foreground">{en ? "All active members have joined this project." : "暂无可添加的组织成员。"}</p>
      : <>
        <Input type="search" aria-label={label} placeholder={label} value={search} onChange={e => setSearch(e.currentTarget.value)} />
        <div className="max-h-56 overflow-y-auto">
          {visible.length === 0 && <p className="py-3 text-13 text-muted-foreground">{en ? "No matches" : "没有匹配的组织成员"}</p>}
          {visible.map(m => <label key={m.userId} className="flex cursor-pointer items-center gap-3 rounded-lg p-2 transition-colors hover:bg-muted">
            <input type="checkbox" className="h-4 w-4 shrink-0" checked={picked.includes(m.userId)} disabled={busy}
              onChange={() => setSelected(ids => ids.includes(m.userId) ? ids.filter(id => id !== m.userId) : [...ids, m.userId])} />
            <span className="min-w-0 break-all text-14">{m.displayName}
              <span className="block text-12 text-muted-foreground">{m.email}</span>
            </span>
          </label>)}
        </div>
        <Button variant="primary" disabled={busy || !picked.length} onClick={async () => {
          const failed = await add(picked);
          setSelected(failed);
          if (!failed.length) setSearch("");
        }}>{en ? `Add to project (${picked.length})` : `加入项目（${picked.length}）`}</Button>
      </>)}
  </section>;
}

export function AidtProjectMembers(props: Props) {
  // Never retain a previous project's link, candidate selection or removal confirmation.
  return <ProjectRoster key={JSON.stringify([props.orgId, props.projectId, props.canManage])} {...props} />;
}

function ProjectRoster({ projectId, orgId, canManage, onChanged }: Props) {
  const { locale } = useI18n();
  const en = locale === "en";
  const roster = useList(listNonWorkshopMembers, projectId);
  const [removing, setRemoving] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<unknown>(null);
  const [failedCount, setFailedCount] = React.useState(0);
  const members = roster.value?.members ?? [];
  const disabled = busy || roster.loading || roster.error != null;

  async function change(ids: string[], action: "add" | "remove") {
    setBusy(true);
    setError(null);
    const failed: string[] = [];
    // The API writes one membership per call. Keep failed selections available for retry.
    for (const userId of ids) {
      try {
        if (action === "add") await addNonWorkshopMember({ projectId, userId, role: "collaborator" });
        else await removeNonWorkshopMember(projectId, userId);
      } catch (err) {
        failed.push(userId);
        setError(err);
      }
    }
    setFailedCount(failed.length);
    setBusy(false);
    if (failed.length < ids.length) {
      setRemoving(null);
      roster.reload();
      onChanged();
    }
    return failed;
  }

  return <div className={styles.layout} data-testid="aidt-project-members">
    <section className={styles.card}>
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h3>{en ? "Project members" : "项目成员"}{roster.value && ` (${members.length})`}</h3>
        <Button size="sm" variant="ghost" disabled={busy || roster.loading} onClick={() => { setRemoving(null); roster.reload(); }}>
          <RefreshCw size={14} aria-hidden />{en ? "Refresh" : "刷新"}
        </Button>
      </header>
      {(busy || roster.loading) && <p role="status" className="text-13 text-muted-foreground">{en ? "Updating members…" : "正在更新成员…"}</p>}
      {roster.error != null && <LoadFailure error={roster.error} retry={roster.reload} />}
      {error != null && <p role="alert" className="text-13 text-destructive">
        {en ? `Failed to update ${failedCount} member(s). ` : `${failedCount} 位成员更新失败。`}{describeInvitationFailure(error, locale)}
      </p>}
      <ul className="divide-y divide-border">
        {members.map(m => <li key={m.userId} className="flex flex-wrap items-center gap-2 py-3">
          <Avatar initials={m.displayName.slice(0, 1)} />
          <span className="min-w-0 flex-1 break-all font-medium">{m.displayName}</span>
          <span className="rounded-full bg-muted px-2 py-1 text-12 text-muted-foreground">{m.role === "owner" ? (en ? "Owner" : "项目负责人") : (en ? "Member" : "项目成员")}</span>
          {canManage && m.role !== "owner" && (removing === m.userId
            ? <div className="flex basis-full flex-wrap items-center justify-end gap-2 text-13">
              <span className="min-w-0 flex-1 basis-48">
                {en ? "Remove from the project and their group? They will stay in the organization."
                  : "移出项目后，该成员会同时退出所属小组，仍保留组织成员身份。"}
              </span>
              <Button variant="ghost" size="sm" disabled={disabled} onClick={() => setRemoving(null)}>{en ? "Cancel" : "取消"}</Button>
              <Button variant="destructive" size="sm" disabled={disabled} onClick={() => void change([m.userId], "remove")}>{en ? "Confirm removal" : "确认移除"}</Button>
            </div>
            : <Button variant="ghost" size="sm" disabled={disabled} onClick={() => setRemoving(m.userId)}
                aria-label={en ? `Remove ${m.displayName}` : `移除 ${m.displayName}`}>{en ? "Remove" : "移除"}</Button>)}
        </li>)}
      </ul>
    </section>
    {canManage && <div className="flex min-w-0 flex-col gap-4">
      {roster.value && <OrganizationPicker orgId={orgId} members={new Set(members.map(m => m.userId))}
        busy={disabled} add={ids => change(ids, "add")} />}
      <Invitation projectId={projectId} />
    </div>}
  </div>;
}
