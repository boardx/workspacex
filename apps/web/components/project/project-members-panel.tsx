"use client";
import * as React from "react";
import { useI18n } from "@/lib/i18n/provider";
import { translate } from "@/lib/i18n/messages";
import type { Locale } from "@/lib/i18n/locale";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { SectionTitle } from "./parts";
import { ApiError } from "@/lib/api-client";
import { httpFailureText } from "@/lib/http-failure-text";
import { PROJECT_ROLES } from "@/lib/identity";
import { useOptionalSession } from "@/components/session/session-provider";
import { listOrgMembers } from "@/lib/live-org-admin";
import {
  listProjectMembers, addProjectMember, changeProjectRole, removeProjectMember,
  type ProjectMemberEntry, type ProjectMemberRole,
} from "@/lib/live-project-members";

/**
 * 「项目成员」面板（项目中枢 R3）——项目是权限容器：谁在里面、什么角色，在这里看和改。
 *
 * 读：`listProjectMembers`（所有非观察者视角可读；非工作坊两类返回 `members: null`，如实说明）。
 * 写（`canManage`）：从组织成员里直接指派（`addProjectMember` orgUser）、改角色、移出。
 *   服务端判定 `authorizeManageMembers`：本项目引导师，或组织 `lead` / `admin`；越权 403 如实显示。
 * 每次写成功后**重新拉一次列表**，不在本地 append / patch（本仓一贯纪律）。
 */
export function ProjectMembersPanel({ projectId, canManage }: { projectId: string; canManage: boolean }) {
  const { locale, t } = useI18n();
  const session = useOptionalSession();
  const orgId = session?.session?.currentOrgId ?? null;

  const [members, setMembers] = React.useState<ProjectMemberEntry[] | null | undefined>(undefined);
  const [loadErrorCause, setLoadErrorCause] = React.useState<unknown>(null);
  const [orgRoster, setOrgRoster] = React.useState<Array<{ userId: string; displayName: string }>>([]);
  const [pickUser, setPickUser] = React.useState<string>("");
  const [pickRole, setPickRole] = React.useState<ProjectMemberRole>("member");
  const [busy, setBusy] = React.useState(false);
  const [actionErrorCause, setActionErrorCause] = React.useState<unknown>(null);

  const refresh = React.useCallback(async () => {
    setLoadErrorCause(null);
    try {
      const out = await listProjectMembers(projectId);
      setMembers(out.members);
    } catch (e) {
      setLoadErrorCause(() => e);
      setMembers(undefined);
    }
  }, [projectId]);

  React.useEffect(() => { void refresh(); }, [refresh]);

  React.useEffect(() => {
    if (!canManage || !orgId) return;
    let cancelled = false;
    listOrgMembers(orgId)
      .then((out) => { if (!cancelled) setOrgRoster(out.members.map((m) => ({ userId: m.userId, displayName: m.displayName }))); })
      .catch(() => { if (!cancelled) setOrgRoster([]); });
    return () => { cancelled = true; };
  }, [canManage, orgId]);

  async function run(action: () => Promise<unknown>) {
    setBusy(true); setActionErrorCause(null);
    try {
      await action();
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
  const roleOptions = PROJECT_ROLES.map((r) => ({ value: r, label: t(`projectWorkbench.role.${r}`) }));

  return (
    <section data-testid="project-members-panel">
      <SectionTitle meta={t("projBilingual.members.meta")}>{t("projBilingual.members.title")}</SectionTitle>
      <Card>
        {loadError !== null ? (
          <p className="p-4 text-11 text-destructive" data-testid="project-members-error">{loadError}</p>
        ) : members === undefined ? (
          <p className="p-4 text-11 text-muted-foreground" data-testid="project-members-loading">{t("projBilingual.members.loading")}</p>
        ) : members === null ? (
          <p className="p-4 text-11 text-muted-foreground" data-testid="project-members-null">
            {t("projBilingual.members.nonWorkshopHint")}
          </p>
        ) : (
          <ul className="divide-y divide-border" data-testid="project-members-list">
            {members.length === 0 && (
              <li className="px-3.5 py-3 text-11 text-muted-foreground" data-testid="project-members-empty">{t("projBilingual.members.empty")}</li>
            )}
            {members.map((m) => (
              <li key={m.userId} className="flex items-center gap-3 px-3.5 py-2.5" data-testid={`project-member-${m.userId}`}>
                <div className="min-w-0 flex-1">
                  <div className="text-12">{m.displayName}</div>
                  <div className="font-mono text-10 text-muted-foreground">{m.userId}</div>
                </div>
                {m.isHost && <Badge tone="primary">{t("projBilingual.members.hostBadge")}</Badge>}
                {canManage ? (
                  <Select
                    data-testid={`project-member-role-${m.userId}`}
                    value={m.projectRole}
                    disabled={busy}
                    onValueChange={(v) => void run(() => changeProjectRole({ projectId, userId: m.userId, projectRole: v as ProjectMemberRole, isHost: m.isHost }))}
                    options={roleOptions}
                    className="min-w-[8rem]"
                  />
                ) : (
                  <Badge tone="outline">{t(`projectWorkbench.role.${m.projectRole}`)}</Badge>
                )}
                {canManage && (
                  <Button size="xs" variant="ghost" disabled={busy} data-testid={`project-member-remove-${m.userId}`}
                    onClick={() => void run(() => removeProjectMember(projectId, m.userId))}>
                    {t("projBilingual.collab.remove")}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}

        {canManage && members !== null && (
          <div className="flex flex-wrap items-end gap-2 border-t border-border p-3" data-testid="project-members-add">
            <label className="flex flex-col gap-1 text-10 text-muted-foreground">
              <span>{t("projBilingual.collab.assignFromOrg")}</span>
              <Select
                data-testid="project-members-add-user"
                value={pickUser}
                onValueChange={setPickUser}
                placeholder={candidates.length === 0 ? t("projBilingual.collab.noCandidates") : t("projBilingual.collab.selectMember")}
                disabled={busy || candidates.length === 0}
                options={candidates.map((c) => ({ value: c.userId, label: c.displayName }))}
              />
            </label>
            <label className="flex flex-col gap-1 text-10 text-muted-foreground">
              <span>{t("projBilingual.collab.roleLabel")}</span>
              <Select
                data-testid="project-members-add-role"
                value={pickRole}
                onValueChange={(v) => setPickRole(v as ProjectMemberRole)}
                options={roleOptions}
                className="min-w-[8rem]"
              />
            </label>
            <Button size="sm" variant="primary" disabled={busy || pickUser === ""} data-testid="project-members-add-submit"
              onClick={() => void run(async () => { await addProjectMember({ projectId, userId: pickUser, projectRole: pickRole }); setPickUser(""); })}>
              {t("projBilingual.members.addSubmit")}
            </Button>
          </div>
        )}
        {actionError !== null && (
          <p className="border-t border-border px-3.5 py-2 text-11 text-destructive" data-testid="project-members-action-error">{actionError}</p>
        )}
      </Card>
    </section>
  );
}

function describeFailure(e: unknown, locale: Locale): string {
  if (e instanceof ApiError) {
    switch (e.reasonCode) {
      case "NO_PROJECT_ROLE": return translate(locale, "projBilingual.members.errNoRole");
      case "PROJECT_ROLE_INSUFFICIENT": return translate(locale, "projBilingual.members.errRoleInsufficient");
      case "ORG_ROLE_INSUFFICIENT": return translate(locale, "projBilingual.members.errOrgInsufficient");
      case "PROJECT_ARCHIVED": return translate(locale, "projBilingual.members.errArchived");
      case "AUTH_SERVICE_UNAVAILABLE": return translate(locale, "projBilingual.aiSettings.errAuthUnavailable");
    }
    if (e.status === 400) return translate(locale, "projBilingual.members.errAlreadyMember");
    if (e.status === 401) return translate(locale, "projBilingual.collab.errSessionExpired");
    return httpFailureText(e.status, locale);
  }
  return e instanceof Error ? e.message : translate(locale, "projBilingual.aiSettings.errFailed");
}
