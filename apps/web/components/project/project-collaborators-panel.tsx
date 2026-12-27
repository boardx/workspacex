"use client";
import * as React from "react";
import { useI18n } from "@/lib/i18n/provider";
import { translate } from "@/lib/i18n/messages";
import type { Locale } from "@/lib/i18n/locale";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Avatar } from "@/components/ui/avatar";
import { Input } from "@/components/ui/input";
import { ProjectInviteCard } from "./project-invite-card";
import { ProjectInviteMembers } from "./project-invite-members";
import { SectionTitle } from "./parts";
import { ApiError } from "@/lib/api-client";
import { httpFailureText } from "@/lib/http-failure-text";
import { useOptionalSession } from "@/components/session/session-provider";
import { listOrgMembers } from "@/lib/live-org-admin";
import {
  listNonWorkshopMembers, addNonWorkshopMember, removeNonWorkshopMember,
  NON_WORKSHOP_MEMBER_ROLES,
  type ListNonWorkshopMembersOut, type NonWorkshopMemberRole,
} from "@/lib/live-project-collaborators";

/** 候选人超过这个数才出搜索框——名单短时多一个输入框只是噪音。 */
const SEARCH_THRESHOLD = 8;

/**
 * 「协作者」面板（项目中枢 B3-T5，#4499）——研究项目 / 用户洞察两类容器的名单，两档
 * 负责人 / 协作者。与工作坊的 `ProjectMembersPanel` 同一套骨架（Card + 行 + 指派条），
 * 但走 `/collaborators` 三条契约，不共用类型：两档不是四角色。
 *
 * 读：`listNonWorkshopMembers`（名单上的人与组织 lead/admin 可读）。
 * 写（负责人）：从组织成员里指派（再指派同一人 = 改档）、移出。
 *   控件只在**自己是负责人**、或**名单里还没有负责人**（组织 lead/admin 可加第一位）时给；
 *   服务端 `decideNonWorkshopMemberAccess` 才是判定，403 如实显示。
 * 每次写成功后**重新拉一次列表**，不在本地 append / patch（本仓一贯纪律）。
 */
type PanelProps = {
  projectId: string;
  readOnly?: boolean;
  variant?: "default" | "aidt";
};

export function ProjectCollaboratorsPanel(props: PanelProps) {
  return <Collaborators key={props.projectId} {...props} />;
}

function Collaborators({ projectId, readOnly = false, variant = "default" }: PanelProps) {
  const { locale, t } = useI18n();
  const session = useOptionalSession();
  const orgId = session?.session?.currentOrgId ?? null;
  const me = session?.session?.userId ?? null;

  const [roster, setRoster] = React.useState<ListNonWorkshopMembersOut>();
  const members = roster?.members;
  // The general project settings route can also be opened directly for an AIDT project.
  const aidt = variant === "aidt" || roster?.aidt === true;
  const [loadErrorCause, setLoadErrorCause] = React.useState<unknown>(null);
  const [orgRoster, setOrgRoster] = React.useState<Array<{ userId: string; displayName: string }>>([]);
  const [pickUser, setPickUser] = React.useState<string>("");
  const [pickRole, setPickRole] = React.useState<NonWorkshopMemberRole>("collaborator");
  const [busy, setBusy] = React.useState(false);
  const [actionErrorCause, setActionErrorCause] = React.useState<unknown>(null);

  const refresh = React.useCallback(async () => {
    setLoadErrorCause(null);
    try {
      const out = await listNonWorkshopMembers(projectId);
      setRoster(out);
    } catch (e) {
      setLoadErrorCause(() => e);
      setRoster(undefined);
    }
  }, [projectId]);

  React.useEffect(() => { void refresh(); }, [refresh]);

  const owners = (members ?? []).filter((m) => m.role === "owner");
  const lastOwnerId = owners.length === 1 ? owners[0]?.userId : undefined;
  const hasOwner = owners.length > 0;
  const self = members?.find(m => m.userId === me);
  const canManage = !readOnly && members !== undefined && (self?.role === "owner" || (!aidt && !hasOwner));
  const canInvite = canManage || (!readOnly && aidt && !!self?.aidtAdmin);

  React.useEffect(() => {
    if (!canManage || !orgId || aidt) return;
    let cancelled = false;
    listOrgMembers(orgId)
      .then((out) => { if (!cancelled) setOrgRoster(out.members.map((m) => ({ userId: m.userId, displayName: m.displayName }))); })
      .catch(() => { if (!cancelled) setOrgRoster([]); });
    return () => { cancelled = true; };
  }, [canManage, orgId, aidt]);

  async function run(action?: () => Promise<unknown>) {
    if (readOnly) return;
    setBusy(true); setActionErrorCause(null);
    try {
      if (action) await action();
      await refresh();
    } catch (e) {
      setActionErrorCause(() => e);
    } finally {
      setBusy(false);
    }
  }

  const loadError = loadErrorCause === null ? null : describeFailure(loadErrorCause, locale);
  const actionError = actionErrorCause === null ? null : describeFailure(actionErrorCause, locale);
  const memberIds = new Set((members ?? []).map((m) => m.userId));
  const candidates = orgRoster.filter((m) => !memberIds.has(m.userId));
  const roleLabel = (r: NonWorkshopMemberRole) =>
    aidt ? t(`aidtHost.members.role.${r}`) : t(`projBilingual.collab.role.${r}`);
  const roleOptions = NON_WORKSHOP_MEMBER_ROLES.map((r) => ({ value: r, label: roleLabel(r) }));

  const [search, setSearch] = React.useState("");
  const q = search.trim().toLowerCase();
  const visible = q === "" ? candidates : candidates.filter((c) => c.displayName.toLowerCase().includes(q));
  const nameTab = (
    <div className="flex flex-col gap-2">
      {candidates.length > SEARCH_THRESHOLD && (
        <Input value={search} onChange={(e) => setSearch(e.currentTarget.value)} placeholder={t("projBilingual.collab.searchPlaceholder")}
          aria-label={t("projBilingual.collab.searchAria")} data-testid="project-invite-name-search" />
      )}
      {candidates.length > SEARCH_THRESHOLD && q !== "" && visible.length === 0 && (
        <p className="text-11 text-muted-foreground" data-testid="project-invite-name-nomatch">{t("projBilingual.collab.noMatch")}</p>
      )}
      <div className="flex flex-wrap items-end gap-2" data-testid="project-collaborators-add">
              <label className="flex flex-col gap-1 text-11 text-muted-foreground">
                <span>{t("projBilingual.collab.assignFromOrg")}</span>
                <Select
                  data-testid="project-collaborators-add-user"
                  value={pickUser}
                  onValueChange={setPickUser}
                  placeholder={candidates.length === 0 ? t("projBilingual.collab.noCandidates") : t("projBilingual.collab.selectMember")}
                  disabled={busy || candidates.length === 0}
                  options={visible.map((c) => ({ value: c.userId, label: c.displayName }))}
                />
              </label>
              <label className="flex flex-col gap-1 text-11 text-muted-foreground">
                <span>{t("projBilingual.collab.roleLabel")}</span>
                <Select
                  data-testid="project-collaborators-add-role"
                  value={pickRole}
                  onValueChange={(v) => setPickRole(v as NonWorkshopMemberRole)}
                  options={roleOptions}
                  className="min-w-[8rem]"
                />
              </label>
              {candidates.length === 0 && (
                <p className="basis-full text-11 text-muted-foreground" data-testid="project-collaborators-add-hint">
                  {t("projBilingual.collab.noCandidatesHint")}
                </p>
              )}
              <Button size="sm" variant="primary" disabled={busy || pickUser === ""} data-testid="project-collaborators-add-submit"
                onClick={() => void run(async () => { await addNonWorkshopMember({ projectId, userId: pickUser, role: pickRole }); setPickUser(""); })}>
                {t("projBilingual.collab.add")}
              </Button>
            </div>
    </div>
  );

  return (
    <section data-testid="project-collaborators-panel">
      {aidt && members !== undefined && (
        <div
          role="status"
          data-testid={canInvite ? "aidt-member-admin-banner" : "aidt-member-readonly-notice"}
          className={`mb-3 rounded-xl border px-3.5 py-2.5 text-12 leading-relaxed ${
            canInvite
              ? "border-primary/25 bg-primary/5 text-foreground"
              : "border-border bg-muted/60 text-muted-foreground"
          }`}
        >
          {canManage ? t("aidtHost.members.adminBanner") : canInvite ? t("aidtHost.members.delegateBanner") : t("aidtHost.members.memberReadonlyBanner")}
        </div>
      )}
      <SectionTitle meta={t("projBilingual.collab.meta")}>{t("projBilingual.collab.title")}</SectionTitle>
      <Card>
        {loadError !== null ? (
          <p className="p-4 text-12 text-destructive" data-testid="project-collaborators-error">{loadError}</p>
        ) : members === undefined ? (
          <p className="p-4 text-12 text-muted-foreground" data-testid="project-collaborators-loading">{t("projBilingual.collab.loading")}</p>
        ) : (
          <ul className="divide-y divide-border" data-testid="project-collaborators-list">
            {members.length === 0 && (
              <li className="px-3.5 py-3 text-12 text-muted-foreground" data-testid="project-collaborators-empty">
                {t("projBilingual.collab.empty")}
              </li>
            )}
            {members.map((m) => (
              <li key={m.userId} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3.5 py-2.5" data-testid={`project-collaborator-${m.userId}`}>
                <Avatar initials={m.displayName.slice(0, 1)} size="sm" />
                <div className="min-w-[4.5rem] flex-1">
                  <div className="truncate text-12" title={m.userId}>
                    {m.displayName}
                    {m.userId === me && <span className="ml-1.5 text-11 text-muted-foreground">{t("projBilingual.collab.youSuffix")}</span>}
                  </div>
                </div>
                {canManage && m.userId !== lastOwnerId ? (
                  <Select
                    aria-label={t("projBilingual.collab.memberRoleAria", { name: m.displayName, role: roleLabel(m.role) })}
                    data-testid={`project-collaborator-role-${m.userId}`}
                    value={m.role}
                    disabled={busy}
                    onValueChange={(v) => void run(() => addNonWorkshopMember({ projectId, userId: m.userId, role: v as NonWorkshopMemberRole }))}
                    options={roleOptions}
                    className="min-w-[7rem]"
                  />
                ) : (
                  <Badge tone={m.role === "owner" ? "primary" : "outline"}>{roleLabel(m.role)}</Badge>
                )}
                {canManage && m.userId !== lastOwnerId && (
                  <Button size="xs" variant="ghost" disabled={busy} aria-label={t("projBilingual.collab.removeAria", { name: m.displayName })} data-testid={`project-collaborator-remove-${m.userId}`}
                    onClick={() => void run(() => removeNonWorkshopMember(projectId, m.userId))}>
                    {t("projBilingual.collab.remove")}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}


        {actionError !== null && (
          <p className="border-t border-border px-3.5 py-2 text-12 text-destructive" data-testid="project-collaborators-action-error">{actionError}</p>
        )}
      </Card>
      {canInvite && (
        <div className="mt-5 space-y-3">
          {aidt && canManage && (
            <p className="rounded-lg border border-border-subtle bg-muted/40 px-3 py-2 text-11 leading-relaxed text-muted-foreground" data-testid="aidt-invite-role-guide">
              {t("aidtHost.members.inviteRoleGuide")}
            </p>
          )}
          {aidt ? <ProjectInviteMembers key={orgId} projectId={projectId} orgId={orgId} members={memberIds}
            busy={busy} onMembersChanged={() => void run()} />
            : <ProjectInviteCard projectId={projectId} nameTab={nameTab} />}
        </div>
      )}
    </section>
  );
}

function describeFailure(e: unknown, locale: Locale): string {
  if (e instanceof ApiError) {
    switch (e.reasonCode) {
      case "NO_PROJECT_ROLE": return translate(locale, "projBilingual.collab.errNoRole");
      case "PROJECT_ROLE_INSUFFICIENT": return translate(locale, "projBilingual.collab.errRoleInsufficient");
      case "ORG_ROLE_INSUFFICIENT": return translate(locale, "projBilingual.collab.errOrgInsufficient");
      case "PROJECT_ARCHIVED": return translate(locale, "projBilingual.collab.errArchived");
      case "AUTH_SERVICE_UNAVAILABLE": return translate(locale, "projBilingual.aiSettings.errAuthUnavailable");
    }
    if (e.status === 400) return translate(locale, "projBilingual.collab.errKindMismatch");
    if (e.status === 401) return translate(locale, "projBilingual.collab.errSessionExpired");
    return httpFailureText(e.status, locale);
  }
  return e instanceof Error ? e.message : translate(locale, "projBilingual.aiSettings.errFailed");
}
