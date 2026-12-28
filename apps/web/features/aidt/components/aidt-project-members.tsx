"use client";

import * as React from "react";
import { RefreshCw } from "lucide-react";
import { operations } from "@repo/contracts/aidt-groups";
import { apiRequest, ApiError } from "@/lib/api-client";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { ProjectInviteMembers, MemberLoadFailure, useMemberList } from "@/components/project/project-invite-members";
import inviteStyles from "@/components/project/project-invite-members.module.css";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n/provider";
import {
  addNonWorkshopMember, listNonWorkshopMembers, removeNonWorkshopMember, type NonWorkshopMemberEntry,
} from "@/lib/live-project-collaborators";
import { describeInvitationFailure } from "@/lib/live-project-invitations";
import styles from "./aidt-project-members.module.css";
import formStyles from "./aidt-projects.module.css";

type Props = {
  projectId: string;
  orgId: string;
  userId: string;
  readOnlyLabel?: string;
  onRefreshProject?: () => void;
  projectMembers?: readonly NonWorkshopMemberEntry[];
  refreshing?: boolean;
  canManage: boolean;
  owner: boolean;
  sessionToken: string;
  onChanged: () => void;
  onProjectMembersChange?: (members: readonly NonWorkshopMemberEntry[]) => void;
};

export function AidtProjectMembers(props: Props) {
  // Never retain a previous project's link, candidate selection or removal confirmation.
  return <ProjectRoster key={JSON.stringify([props.orgId, props.projectId, props.userId, props.canManage, props.owner])} {...props} />;
}

function ProjectRoster({ projectId, orgId, userId, readOnlyLabel, canManage, owner, sessionToken, onChanged, onProjectMembersChange, onRefreshProject, projectMembers, refreshing }: Props) {
  const [assigning, setAssigning] = React.useState(false);
  const [updatedGroup, setUpdatedGroup] = React.useState("");
  const { locale } = useI18n();
  const en = locale === "en";
  const roster = useMemberList(listNonWorkshopMembers, projectId);
  React.useEffect(() => {
    if (roster.value) onProjectMembersChange?.(roster.value.members);
  }, [roster.value, onProjectMembersChange]);
  const [removing, setRemoving] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<unknown>(null);
  // The workspace reconciles roster mutations and explicit access checks into this same list.
  const members = roster.value ? projectMembers ?? roster.value.members : [];
  const loading = roster.loading || !!refreshing;
  const disabled = busy || loading || roster.error != null;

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
    <section className={inviteStyles.card}>
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h3>{en ? "Project members" : "项目成员"}{roster.value && ` (${members.length})`}</h3>
        <div className="flex items-center gap-2">
          {canManage && <Button size="sm" variant="outline" disabled={disabled} onClick={() => { setRemoving(null); setUpdatedGroup(""); setAssigning(true); }}>
            {en ? "Assign groups" : "分配组员"}
          </Button>}
          <Button size="sm" variant="ghost" disabled={busy || loading} onClick={() => {
            setRemoving(null);
            if (onRefreshProject && roster.error == null) onRefreshProject();
            else roster.reload();
          }}>
            <RefreshCw size={14} aria-hidden />{en ? "Refresh" : "刷新"}
          </Button>
        </div>
      </header>
      {!canManage && roster.value && <p className="text-13 leading-relaxed text-muted-foreground">
        {readOnlyLabel
          ? (en ? `${readOnlyLabel}. Invitations and group editing are unavailable.` : `${readOnlyLabel}，暂时无法邀请成员或编辑小组。`)
          : (en ? "Only the project founder and project administrators can invite members or assign groups. Refresh after your role changes."
            : "仅项目创始人和项目管理员可邀请成员、分配组员。请联系创始人设置管理员，授权后点击刷新。")}
      </p>}
      {canManage && assigning && <GroupAssignment owner={owner} projectId={projectId} sessionToken={sessionToken} members={members}
        close={() => setAssigning(false)} refresh={roster.reload} onSaved={name => { setUpdatedGroup(name); onChanged(); }} />}
      {updatedGroup && <p role="status" className="break-words text-13 text-muted-foreground">
        {en ? `Updated the members of “${updatedGroup}”.` : `已更新「${updatedGroup}」的组员。`}
      </p>}
      {(busy || loading) && <p role="status" className="text-13 text-muted-foreground">{en ? "Updating members…" : "正在更新成员…"}</p>}
      {roster.error != null && <MemberLoadFailure error={roster.error} retry={roster.reload} />}
      {error != null && <p role="alert" className="text-13 text-destructive">
        {describeInvitationFailure(error, locale)}
      </p>}
      <ul className="divide-y divide-border">
        {members.map(m => <li key={m.userId} className="flex flex-wrap items-center gap-2 py-3">
          <Avatar initials={m.displayName.slice(0, 1)} />
          <div className="min-w-0 flex-1 break-all font-medium">
            <span>{m.displayName}</span>
            {m.userId === userId && <span className="ml-2 inline-block rounded-control border border-border px-1.5 text-12 text-muted-foreground">{en ? "You" : "我"}</span>}
          </div>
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
    {canManage && roster.value && <ProjectInviteMembers projectId={projectId} orgId={orgId}
      members={new Set(members.map(m => m.userId))} busy={disabled}
      onMembersChanged={() => { roster.reload(); onChanged(); }} />}
  </div>;
}

// Available to founders and delegated AIDT administrators. Reuse the project roster and read fresh group revisions on demand.
function GroupAssignment({ projectId, owner, sessionToken, members, close, refresh, onSaved }: Pick<Props, "projectId" | "owner" | "sessionToken"> & {
  members: readonly NonWorkshopMemberEntry[];
  close: () => void;
  refresh: () => void;
  onSaved: (name: string) => void;
}) {
  const { locale, t } = useI18n();
  const en = locale === "en";
  const load = React.useCallback(async (id: string) => {
    const path = operations.list.path.replace(":projectId", encodeURIComponent(id));
    return operations.list.out.parse(await apiRequest<unknown>(path, { sessionToken })).groups;
  }, [sessionToken]);
  const groups = useMemberList(load, projectId);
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
      const { group: saved } = op.out.parse(await apiRequest<unknown>(path, {
        method: op.method, sessionToken, body: { memberIds, previousMemberIds: group.memberIds, revision: group.revision },
      }));
      if (saved.id !== group.id || memberIds.length !== saved.memberIds.length || memberIds.some(id => !saved.memberIds.includes(id))) {
        setError(changed);
        return;
      }
      onSaved(saved.name);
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
      <DialogDescription>{en ? "Each person can belong to one group. " : "每位项目成员可加入一个小组。"}
        {t("aidtHost.members.groupInvitation.guide")}</DialogDescription>
      {groups.loading ? <p role="status">{en ? "Loading groups…" : "正在加载小组…"}</p>
        : groups.error ? <MemberLoadFailure error={groups.error} retry={groups.reload} />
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
