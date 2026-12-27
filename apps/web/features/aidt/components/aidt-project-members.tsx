"use client";

import * as React from "react";
import { Link2, RefreshCw, UsersRound } from "lucide-react";
import { operations } from "@repo/contracts/aidt-groups";
import { apiRequest, ApiError } from "@/lib/api-client";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { ProjectInvitePendingList } from "@/components/project/project-invite-pending-list";
import { ProjectInviteLinkSection } from "@/components/project/project-invite-link-section";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/lib/i18n/provider";
import { listOrgMembers } from "@/lib/live-org-admin";
import {
  addNonWorkshopMember, listNonWorkshopMembers, removeNonWorkshopMember, type NonWorkshopMemberEntry,
} from "@/lib/live-project-collaborators";
import {
  describeInvitationFailure, inviteAidtOrgMembers, listInvitations, MAX_EMAILS_PER_REQUEST, type AidtOrgInvitationResult,
} from "@/lib/live-project-invitations";
import styles from "./aidt-project-members.module.css";
import formStyles from "./aidt-projects.module.css";

type Props = {
  projectId: string;
  orgId: string;
  canManage: boolean;
  owner: boolean;
  sessionToken: string;
  onChanged: () => void;
  onProjectMembersChange?: (members: readonly NonWorkshopMemberEntry[]) => void;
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

function Invitation({ projectId, orgId, members, busy, onMembersChanged }: {
  projectId: string;
  orgId: string;
  members: Set<string>;
  busy: boolean;
  onMembersChanged: () => void;
}) {
  const { locale } = useI18n();
  const en = locale === "en";
  const links = useList(listInvitations, projectId);
  const active = links.value?.invitations.find(item => item.kind === "link" && item.status === "pending");
  const pending = links.value?.invitations.filter(item => item.kind === "email" && item.status === "pending");
  return <>
    <OrganizationPicker orgId={orgId} members={members} busy={busy} projectId={projectId} onInvited={membershipChanged => {
      links.reload();
      if (membershipChanged) onMembersChanged();
    }} />
    {!!pending?.length && <ProjectInvitePendingList projectId={projectId} items={pending} loadError={null}
      onChanged={links.reload} onRetry={links.reload} />}
    <section className={styles.card} data-testid="aidt-invite-by-link">
    <h3><Link2 size={18} aria-hidden />{en ? "Invite by link" : "通过链接邀请"}</h3>
    <p className="text-13 leading-relaxed text-muted-foreground">
      {en ? "Invitees must accept before the project appears. Accepting also joins the organization if needed."
        : "受邀人确认加入后才能看到项目。尚未加入本组织的受邀人会同时加入本组织。"}
    </p>
    {links.error != null && <LoadFailure error={links.error} retry={links.reload} />}
    {!links.value && links.loading && <p role="status">{en ? "Checking links…" : "正在检查邀请链接…"}</p>}
    {links.value && <fieldset disabled={links.loading} className="min-w-0">
      <ProjectInviteLinkSection aidt projectId={projectId} existing={active ?? null} onChanged={links.reload} />
    </fieldset>}
    </section>
  </>;
}

function inviteFailed({ outcome }: AidtOrgInvitationResult) {
  return outcome === "send_failed" || outcome === "invalid_email" || outcome === "unavailable";
}

type InviteReceipt = AidtOrgInvitationResult & { name: string };

function OrganizationPicker({ projectId, orgId, members, busy, onInvited }: {
  projectId: string;
  orgId: string;
  members: Set<string>;
  busy: boolean;
  onInvited: (membershipChanged: boolean) => void;
}) {
  const { locale, t } = useI18n();
  const en = locale === "en";
  const [sending, setSending] = React.useState(false);
  const [results, setResults] = React.useState<InviteReceipt[]>([]);
  const [failure, setFailure] = React.useState<unknown>(null);
  const org = useList(listOrgMembers, orgId);
  const [search, setSearch] = React.useState("");
  const [selected, setSelected] = React.useState<string[]>([]);
  const candidates = org.value?.members.filter(m => m.status === "active" && !members.has(m.userId)) ?? [];
  const picked = candidates.filter(m => selected.includes(m.userId));
  async function invite() {
    if (busy || sending || !picked.length || picked.length > MAX_EMAILS_PER_REQUEST) return;
    setSending(true);
    setFailure(null);
    setResults([]);
    try {
      // Account type and invitation channel are determined by the server, including for users with a bound email.
      const { invitations } = await inviteAidtOrgMembers(projectId, picked.map(m => m.userId));
      const outcomes = new Map(invitations.map(i => [i.userId, i.outcome]));
      const items = picked.map<InviteReceipt>(({ userId, displayName, email }) => ({
        userId, name: displayName || email, outcome: outcomes.get(userId) ?? "unavailable",
      }));
      setResults(items);
      setSelected(items.filter(inviteFailed).map(m => m.userId));
      setSearch("");
      onInvited(items.some(i => i.outcome === "joined" || i.outcome === "already_member"));
    } catch (err) {
      setFailure(err);
    } finally {
      setSending(false);
    }
  }
  const term = search.trim().toLowerCase();
  const visible = candidates.filter(m => !term || [m.displayName, m.email].some(s => s?.toLowerCase().includes(term)));
  const label = en ? "Search by name or email" : "搜索姓名或邮箱";
  return <section className={styles.card} data-testid="aidt-invite-from-org">
    <h3><UsersRound size={18} aria-hidden />{en ? "Invite organization members" : "邀请本组织成员"}</h3>
    <p className="text-13 leading-relaxed text-muted-foreground">{t("aidtHost.members.orgInvitation.guide")}</p>
    {results.length > 0 && <div role={results.some(inviteFailed) ? "alert" : "status"}>
      <ul className="max-h-48 space-y-1 overflow-y-auto break-words text-13">
        {results.map(result => <li key={result.userId} className={inviteFailed(result) ? "text-destructive" : undefined}>
          <span className="font-medium">{result.name || t("aidtHost.members.orgInvitation.unnamed")}</span> · {t(`aidtHost.members.orgInvitation.${result.outcome}`)}
        </li>)}
      </ul>
    </div>}
    {failure != null && <p role="alert" className="text-destructive">{describeInvitationFailure(failure, locale)}</p>}
    {org.loading && <p role="status">{en ? "Loading members…" : "正在加载组织成员…"}</p>}
    {org.error != null && <LoadFailure error={org.error} retry={org.reload} />}
    {org.value && (candidates.length === 0
      ? <p className="text-13 text-muted-foreground">{en ? "All active members have joined this project." : "暂无可添加的组织成员。"}</p>
      : <>
        <Input type="search" aria-label={label} placeholder={label} value={search} onChange={e => setSearch(e.currentTarget.value)} />
        <div className="max-h-56 overflow-y-auto">
          {visible.length === 0 && <p className="py-3 text-13 text-muted-foreground">{en ? "No matches" : "没有匹配的组织成员"}</p>}
          {visible.map(m => <label key={m.userId} className="flex cursor-pointer items-center gap-3 rounded-lg p-2 transition-colors hover:bg-muted">
            <input type="checkbox" className="h-4 w-4 shrink-0" checked={selected.includes(m.userId)} disabled={busy || sending}
              onChange={() => setSelected(ids => ids.includes(m.userId) ? ids.filter(id => id !== m.userId) : [...ids, m.userId])} />
            <span className="min-w-0 break-all text-14">{m.displayName || m.email || t("aidtHost.members.orgInvitation.unnamed")}
              {m.email && m.displayName && <span className="block text-12 text-muted-foreground">{m.email}</span>}
            </span>
          </label>)}
        </div>
        {picked.length > MAX_EMAILS_PER_REQUEST && <p role="alert">
          {en ? `Select up to ${MAX_EMAILS_PER_REQUEST} people per invitation.` : `一次最多邀请 ${MAX_EMAILS_PER_REQUEST} 人。`}
        </p>}
        <Button variant="primary" disabled={busy || sending || !picked.length || picked.length > MAX_EMAILS_PER_REQUEST} onClick={() => void invite()}>
          {en ? `Send invitations (${picked.length})` : `发送邀请（${picked.length}）`}
        </Button>
      </>)}
  </section>;
}

export function AidtProjectMembers(props: Props) {
  // Never retain a previous project's link, candidate selection or removal confirmation.
  return <ProjectRoster key={JSON.stringify([props.orgId, props.projectId, props.canManage, props.owner])} {...props} />;
}

function ProjectRoster({ projectId, orgId, canManage, owner, sessionToken, onChanged, onProjectMembersChange }: Props) {
  const [assigning, setAssigning] = React.useState(false);
  const { locale } = useI18n();
  const en = locale === "en";
  const roster = useList(listNonWorkshopMembers, projectId);
  React.useEffect(() => {
    if (roster.value) onProjectMembersChange?.(roster.value.members);
  }, [roster.value, onProjectMembersChange]);
  const [removing, setRemoving] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<unknown>(null);
  const members = roster.value?.members ?? [];
  const disabled = busy || roster.loading || roster.error != null;

  async function change(userId: string, aidtAdmin?: boolean) {
    if (disabled) return;
    setBusy(true);
    setError(null);
    try {
      if (aidtAdmin === undefined) await removeNonWorkshopMember(projectId, userId);
      else await addNonWorkshopMember({ projectId, userId, role: "collaborator", aidtAdmin });
      setRemoving(null);
      roster.reload();
      onChanged();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return <div className={styles.layout} data-testid="aidt-project-members">
    <section className={styles.card}>
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h3>{en ? "Project members" : "项目成员"}{roster.value && ` (${members.length})`}</h3>
        <div className="flex items-center gap-2">
          {canManage && <Button size="sm" variant="outline" disabled={disabled} onClick={() => { setRemoving(null); setAssigning(true); }}>
            {en ? "Assign groups" : "分配组员"}
          </Button>}
          <Button size="sm" variant="ghost" disabled={busy || roster.loading} onClick={() => { setRemoving(null); roster.reload(); }}>
            <RefreshCw size={14} aria-hidden />{en ? "Refresh" : "刷新"}
          </Button>
        </div>
      </header>
      {canManage && assigning && <GroupAssignment owner={owner} projectId={projectId} sessionToken={sessionToken} members={members}
        close={() => setAssigning(false)} refresh={roster.reload} />}
      {(busy || roster.loading) && <p role="status" className="text-13 text-muted-foreground">{en ? "Updating members…" : "正在更新成员…"}</p>}
      {roster.error != null && <LoadFailure error={roster.error} retry={roster.reload} />}
      {error != null && <p role="alert" className="text-13 text-destructive">
        {describeInvitationFailure(error, locale)}
      </p>}
      <ul className="divide-y divide-border">
        {members.map(m => <li key={m.userId} className="flex flex-wrap items-center gap-2 py-3">
          <Avatar initials={m.displayName.slice(0, 1)} />
          <span className="min-w-0 flex-1 break-all font-medium">{m.displayName}</span>
          <span className="rounded-full bg-muted px-2 py-1 text-12 text-muted-foreground">{m.role === "owner" ? (en ? "Founder" : "创始人")
            : m.aidtAdmin ? (en ? "Administrator" : "管理员") : (en ? "Member" : "成员")}</span>
          {canManage && owner && m.role !== "owner" && removing !== m.userId &&
            <Button variant="outline" size="sm" disabled={disabled} onClick={() => void change(m.userId, !m.aidtAdmin)}
              aria-label={m.aidtAdmin ? (en ? `Demote ${m.displayName} to member` : `将${m.displayName}设为成员`)
                : (en ? `Make ${m.displayName} administrator` : `将${m.displayName}设为管理员`)}>
              {m.aidtAdmin ? (en ? "Make member" : "设为成员") : (en ? "Make administrator" : "设为管理员")}
            </Button>}
          {canManage && m.role !== "owner" && (owner || !m.aidtAdmin) && (removing === m.userId
            ? <div className="flex basis-full flex-wrap items-center justify-end gap-2 text-13">
              <span className="min-w-0 flex-1 basis-48">
                {en ? "Remove from the project and their group? They will stay in the organization."
                  : "移出项目后，该成员会同时退出所属小组，仍保留组织成员身份。"}
              </span>
              <Button variant="ghost" size="sm" disabled={disabled} onClick={() => setRemoving(null)}>{en ? "Cancel" : "取消"}</Button>
              <Button variant="destructive" size="sm" disabled={disabled} onClick={() => void change(m.userId)}>{en ? "Confirm removal" : "确认移除"}</Button>
            </div>
            : <Button variant="ghost" size="sm" disabled={disabled} onClick={() => setRemoving(m.userId)}
                aria-label={en ? `Remove ${m.displayName}` : `移除 ${m.displayName}`}>{en ? "Remove" : "移除"}</Button>)}
        </li>)}
      </ul>
    </section>
    {canManage && <div className="flex min-w-0 flex-col gap-4">
      {roster.value && <Invitation projectId={projectId} orgId={orgId}
        members={new Set(members.map(m => m.userId))} busy={disabled}
        onMembersChanged={() => { roster.reload(); onChanged(); }} />}
    </div>}
  </div>;
}

// Available to founders and delegated AIDT administrators. Reuse the project roster and read fresh group revisions on demand.
function GroupAssignment({ projectId, owner, sessionToken, members, close, refresh }: Pick<Props, "projectId" | "owner" | "sessionToken"> & {
  members: readonly NonWorkshopMemberEntry[];
  close: () => void;
  refresh: () => void;
}) {
  const { locale } = useI18n();
  const en = locale === "en";
  const load = React.useCallback(async (id: string) => {
    const path = operations.list.path.replace(":projectId", encodeURIComponent(id));
    return operations.list.out.parse(await apiRequest<unknown>(path, { sessionToken })).groups;
  }, [sessionToken]);
  const groups = useList(load, projectId);
  const [selected, setSelected] = React.useState("");
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState("");
  const group = groups.value?.find(g => g.id === selected) ?? groups.value?.[0];
  const assigned = new Map(groups.value?.flatMap(g => g.memberIds.map(id => [id, g] as const)));
  const rosterIds = new Set(members.map(m => m.userId));
  const locked = new Set(members.filter(m => !owner && (m.role === "owner" || m.aidtAdmin)).map(m => m.userId));
  // A concurrent project invitation can put someone in the group before the local roster refreshes.
  const stale = group?.memberIds.some(id => !rosterIds.has(id));
  const changed = en ? "The group or its roster changed. Refresh the list." : "小组或成员分配已变更，请刷新列表后重试。";

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!group || saving || stale) return;
    // Disabled checkboxes are omitted by FormData. Preserve locked assignments explicitly.
    const selectedIds = new Set(new FormData(event.currentTarget).getAll("member"));
    const memberIds = members.filter(({ userId }) => locked.has(userId)
      ? group.memberIds.includes(userId) : selectedIds.has(userId)).map(member => member.userId);
    const op = operations.members;
    const path = op.path.replace(":projectId", encodeURIComponent(projectId)).replace(":groupId", encodeURIComponent(group.id));
    setSaving(true);
    setError("");
    try {
      op.out.parse(await apiRequest<unknown>(path, {
        method: op.method, sessionToken, body: { memberIds, previousMemberIds: group.memberIds, revision: group.revision },
      }));
      close();
    } catch (err) {
      setError(err instanceof ApiError && err.status === 409 ? changed
        : en ? "Unable to save. Check your access and retry." : "保存失败，请检查权限后重试。");
    } finally {
      setSaving(false);
    }
  }

  return <Dialog open onOpenChange={open => { if (!open && !saving) close(); }}>
    <DialogContent className="max-h-[85dvh] overflow-y-auto rounded-2xl">
      <DialogTitle>{en ? "Assign groups" : "分配组员"}</DialogTitle>
      <DialogDescription>{en ? "Each project member can belong to one group." : "每位项目成员可加入一个小组。"}</DialogDescription>
      {groups.loading ? <p role="status">{en ? "Loading groups…" : "正在加载小组…"}</p>
        : groups.error ? <LoadFailure error={groups.error} retry={groups.reload} />
        : !group ? <p>{en ? "Create a group in Groups first." : "请先在「项目小组」中新建小组。"}</p>
        : <form className={formStyles.form} onSubmit={submit}>
          <label>{en ? "Select group" : "选择小组"}
            <select className="rounded-md border border-border bg-card p-2" disabled={saving} value={group.id}
              onChange={event => { setSelected(event.target.value); setError(""); }}>
              {groups.value?.map(g => <option value={g.id} key={g.id}>{g.name}</option>)}
            </select>
          </label>
          <fieldset key={group.id} disabled={saving || stale}>
            <legend>{en ? "Project members" : "项目成员"}</legend>
            {members.map(member => {
              const other = assigned.get(member.userId);
              const unavailable = other && other !== group;
              return <label key={member.userId}>
                <input type="checkbox" name="member" value={member.userId} disabled={!!unavailable || locked.has(member.userId)} defaultChecked={other === group} />
                {member.displayName || member.userId}
                {unavailable && <small>{other.name}</small>}
              </label>;
            })}
          </fieldset>
          {(stale || error) && <div role="alert" className={formStyles.notice}>{stale ? changed : error}
            <button type="button" className={formStyles.secondary} onClick={() => { close(); refresh(); }}>{en ? "Refresh list" : "刷新列表"}</button>
          </div>}
          <div className={formStyles.actions}>
            <button className={formStyles.secondary} disabled={saving} type="button" onClick={close}>{en ? "Cancel" : "取消"}</button>
            <button className={formStyles.primary} disabled={saving || stale} type="submit">{en ? "Save" : "保存"}</button>
          </div>
        </form>}
    </DialogContent>
  </Dialog>;
}
