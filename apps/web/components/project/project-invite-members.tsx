"use client";

import * as React from "react";
import { Link2, UsersRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/lib/i18n/provider";
import { listOrgMembers } from "@/lib/live-org-admin";
import {
  describeInvitationFailure, inviteAidtOrgMembers, listInvitations, MAX_EMAILS_PER_REQUEST, type AidtOrgInvitationResult,
} from "@/lib/live-project-invitations";
import { ProjectInviteLinkSection } from "./project-invite-link-section";
import styles from "./project-invite-members.module.css";

export function useMemberList<T>(read: (id: string) => Promise<T>, id: string) {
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

export function MemberLoadFailure({ error, retry }: { error: unknown; retry: () => void }) {
  const { locale } = useI18n();
  return <div role="alert" className="flex flex-wrap items-center gap-2 text-13 text-destructive">
    {describeInvitationFailure(error, locale)}
    <Button size="sm" variant="outline" onClick={retry}>{locale === "en" ? "Retry" : "重试"}</Button>
  </div>;
}

export function ProjectInviteMembers({ projectId, orgId, members, busy, onMembersChanged }: {
  projectId: string;
  orgId: string | null;
  members: Set<string>;
  busy: boolean;
  onMembersChanged: () => void;
}) {
  const { locale } = useI18n();
  const en = locale === "en";
  const links = useMemberList(listInvitations, projectId);
  const active = links.value?.invitations.find(item => item.kind === "link" && item.status === "pending");
  return <div className="flex min-w-0 flex-col gap-4">
    {orgId && <OrganizationPicker orgId={orgId} members={members} busy={busy} projectId={projectId} onInvited={onMembersChanged} />}
    <section className={styles.card} data-testid="aidt-invite-by-link">
    <h3><Link2 size={18} aria-hidden />{en ? "Invite by link" : "通过链接邀请"}</h3>
    <p className="text-13 leading-relaxed text-muted-foreground">
      {en ? "Signed-in invitees join the project automatically when they open the link. They also join the organization if needed."
        : "受邀人登录后打开链接即可自动加入项目，无需确认。尚未加入本组织的受邀人会同时加入本组织。"}
    </p>
    {links.error != null && <MemberLoadFailure error={links.error} retry={links.reload} />}
    {!links.value && links.loading && <p role="status">{en ? "Checking links…" : "正在检查邀请链接…"}</p>}
    {links.value && <fieldset disabled={links.loading} className="min-w-0">
      <ProjectInviteLinkSection aidt projectId={projectId} existing={active ?? null} onChanged={links.reload} />
    </fieldset>}
    </section>
  </div>;
}

function inviteFailed({ outcome }: AidtOrgInvitationResult) {
  return outcome === "unavailable";
}

type InviteReceipt = AidtOrgInvitationResult & { name: string };

function OrganizationPicker({ projectId, orgId, members, busy, onInvited }: {
  projectId: string;
  orgId: string;
  members: Set<string>;
  busy: boolean;
  onInvited: () => void;
}) {
  const { locale, t } = useI18n();
  const en = locale === "en";
  const [sending, setSending] = React.useState(false);
  const [results, setResults] = React.useState<InviteReceipt[]>([]);
  const [failure, setFailure] = React.useState<unknown>(null);
  const org = useMemberList(listOrgMembers, orgId);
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
      const { invitations } = await inviteAidtOrgMembers(projectId, picked.map(m => m.userId));
      const outcomes = new Map(invitations.map(i => [i.userId, i.outcome]));
      const items = picked.map<InviteReceipt>(({ userId, displayName, email }) => ({
        userId, name: displayName || email, outcome: outcomes.get(userId) ?? "unavailable",
      }));
      setResults(items);
      setSelected(items.filter(inviteFailed).map(m => m.userId));
      setSearch("");
      if (items.some(i => !inviteFailed(i))) onInvited();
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
    {org.error != null && <MemberLoadFailure error={org.error} retry={org.reload} />}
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
