"use client";
import { OperatorSessionBoundary } from "./operator-session-boundary";
import * as platformMembers from "@repo/contracts/platform-members";
import { AssignableOrgRole } from "@repo/contracts/identity";
import * as React from "react";
import Link from "next/link";
import { Dialog, DialogContent, DialogTitle, DialogDescription, DialogTrigger } from "@/components/ui/dialog";
import { Building2, RefreshCw, ShieldCheck, UserCog } from "lucide-react";
import { PlatformConfirmation, PlatformLink } from "./platform-controls";
import { PlatformMemberDirectory, memberColumns } from "./platform-member-directory";
import { AdminScreen } from "./admin-screen";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Avatar } from "@/components/ui/avatar";
import { PopoverSelect } from "@/components/org-admin/org-admin-screen";
import { useOptionalSession } from "@/components/session/session-provider";
import { ApiError } from "@/lib/api-client";
import type { OrgRole } from "@/lib/identity";
import { useI18n } from "@/lib/i18n/provider";
import { httpFailureText } from "@/lib/http-failure-text";
import {
  grantPlatformAdmin, listPlatformMembers, revokePlatformAdmin, setPlatformMemberOrgRole,
  type PlatformMemberRow, type PlatformMembershipRow,
} from "@/lib/live-platform-members";
import type { UiState } from "@/lib/ui-state";

/** Platform operators read/change organization roles; only superusers grant/revoke platform admins. */
type Failure =
  | { kind: "LAST_ADMIN" | "MEMBER_NOT_FOUND" | "NOT_PLATFORM_SUPERUSER" }
  | { kind: "http"; status: number }
  | { kind: "network" | "mismatch" };
function failureCause(error: unknown): Failure {
  if (!(error instanceof ApiError)) return { kind: "network" };
  if (error.reasonCode === "LAST_ADMIN" || error.reasonCode === "MEMBER_NOT_FOUND" || error.reasonCode === "NOT_PLATFORM_SUPERUSER") return { kind: error.reasonCode };
  return { kind: "http", status: error.status };
}
type I18n = ReturnType<typeof useI18n>;
function failureText(failure: Failure, operation: "role" | "admin" | "list", { t, locale }: I18n): string {
  switch (failure.kind) {
    case "LAST_ADMIN": return t("platformMembers.lastAdmin");
    case "MEMBER_NOT_FOUND": return t(operation === "admin" ? "platformMembers.accountMissing" : "platformMembers.membershipMissing");
    case "NOT_PLATFORM_SUPERUSER": return t(operation === "role" ? "platformMembers.roleDenied" : "platformMembers.adminDenied");
    case "http": return httpFailureText(failure.status, locale);
    case "mismatch": return t("platformMembers.invalidResponse");
    case "network": return httpFailureText(0, locale);
  }
}
type Load =
  | { kind: "loading" }
  | { kind: "ready"; members: PlatformMemberRow[] }
  | { kind: "forbidden" }
  | { kind: "failed"; failure: Failure };
type Notice =
  | { kind: "role"; name: string; org: string; previous: OrgRole; next: OrgRole }
  | { kind: "admin"; name: string; next: boolean };

export function PlatformMembersScreen(props: { state: UiState }) {
  return <OperatorSessionBoundary><MembersBody {...props} /></OperatorSessionBoundary>;
}

function MembersBody({ state }: { state: UiState }) {
  const i18n = useI18n();
  const { t } = i18n;
  const [load, setLoad] = React.useState<Load>({ kind: "loading" });
  const [banner, setBanner] = React.useState<Notice | null>(null);
  const session = useOptionalSession();
  const viewerUserId = session?.session?.userId ?? null;
  // 只有真正的平台超管能授予/撤销平台管理员——名册里查一下自己那一行的 `platformSuperuser`，
  // 而不是假设"能看到这块屏"就等于"能改这个角色"（平台管理员两者都是前者、都不是后者）。
  const viewerIsSuperuser =
    load.kind === "ready" && load.members.some((m) => m.userId === viewerUserId && m.platformSuperuser);

  const [revision, setRevision] = React.useState(0);
  const [writes, setWrites] = React.useState(0);
  function onWriting(start: boolean) {
    if (start) setBanner(null);
    setWrites(n => n + (start ? 1 : -1));
  }
  function reload() {
    if (writes) return;
    setBanner(null);
    setLoad({ kind: "loading" });
    setRevision(n => n + 1);
  }
  React.useEffect(() => {
    let active = true;
    void listPlatformMembers().then(out => {
      if (!active) return;
      const { members } = platformMembers.operations.listPlatformMembers.out.parse(out);
      setLoad({ kind: "ready", members });
    }).catch(err => {
      if (!active) return;
      if (err instanceof ApiError && (err.status === 403 || err.reasonCode === "NOT_PLATFORM_SUPERUSER")) {
        setLoad({ kind: "forbidden" });
        return;
      }
      setLoad({ kind: "failed", failure: failureCause(err) });
    });
    return () => { active = false; };
  }, [revision]);

  React.useEffect(() => {
    if (!banner) return;
    const timer = setTimeout(() => setBanner(null), 4000);
    return () => clearTimeout(timer);
  }, [banner]);

  // 改角色成功后就地更新那一条成员身份，不整表重拉（名册按人 × 组织展开，重拉会整屏闪）。
  const handleChanged = (userId: string, orgId: string, next: OrgRole, previous: OrgRole) => {
    setLoad((prev) => {
      if (prev.kind !== "ready") return prev;
      const members = prev.members.map((m) =>
        m.userId === userId
          ? { ...m, memberships: m.memberships.map((ms) => (ms.orgId === orgId ? { ...ms, orgRole: next } : ms)) }
          : m,
      );
      return { kind: "ready", members };
    });
    const who = load.kind === "ready" && load.members.find(m => m.userId === userId);
    if (who) {
      const org = who.memberships.find(ms => ms.orgId === orgId);
      setBanner({ kind: "role", name: who.displayName, org: org?.orgName ?? orgId, previous, next });
    }
  };

  // 授予/撤销平台管理员成功后就地更新那一行，不整表重拉——理由同 `handleChanged`。
  const handleAdminChanged = (userId: string, next: boolean) => {
    setLoad((prev) => {
      if (prev.kind !== "ready") return prev;
      const members = prev.members.map((m) => (m.userId === userId ? { ...m, platformAdmin: next } : m));
      return { kind: "ready", members };
    });
    const who = load.kind === "ready" && load.members.find(m => m.userId === userId);
    if (who) setBanner({ kind: "admin", name: who.displayName, next });
  };

  const total = load.kind === "ready" ? load.members.length : null;

  return (
    <AdminScreen
      state={state}
      moduleLabel={t("adminNavigation.item.platform")}
      title={t("adminNavigation.item.platform")}
      liveBacked
      hideOrgIdentity
      titleAside={<PlatformLink href="/platform-admin/organizations"><Building2 aria-hidden className="h-4 w-4" />{t("adminNavigation.item.organizations")}</PlatformLink>}
      intro={t("platformMembers.intro")}
      emptyHint={t("platformMembers.empty")}
      depFailure={t("platformMembers.dependency")}
      denialReason={t("platformMembers.denial")}
      successMessage={t("platformMembers.auditSuccess")}
    >
      <div className="flex flex-col gap-3" data-testid="admin-platform-members">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-13 text-muted-foreground" data-testid="admin-platform-members-count">
            {total === null ? t("platformMembers.accounts") : t("platformMembers.count", { count: total })}{t("platformMembers.excluded")}
          </span>
          {load.kind === "ready" && (
            <Button size="xs" variant="outline" className="ml-auto" disabled={writes > 0} onClick={reload} data-testid="admin-platform-members-reload">
              <RefreshCw aria-hidden className="h-3 w-3" /> {t("adminCommon.refresh")}
            </Button>
          )}
        </div>

        {banner ? (
          <div role="status" data-testid="admin-platform-members-banner" className="break-words [overflow-wrap:anywhere] rounded-md border border-success/30 bg-success/10 px-3 py-2 text-11 text-success">
            {banner.kind === "role"
              ? t("platformMembers.roleChange", { name: banner.name, org: banner.org, previous: t(`role.${banner.previous}`), next: t(`role.${banner.next}`) })
              : t(banner.next ? "platformMembers.granted" : "platformMembers.revoked", { name: banner.name })}
          </div>
        ) : null}

        {load.kind === "loading" && (
          <div role="status" aria-label={t("platformMembers.loading")} data-testid="admin-platform-members-loading" className="flex animate-pulse motion-reduce:animate-none flex-col gap-2">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="h-12 rounded-lg bg-muted" />
            ))}
          </div>
        )}

        {load.kind === "forbidden" && (
          <p role="alert" className="rounded-md border border-border bg-panel p-3 text-12 text-muted-foreground" data-testid="admin-platform-members-forbidden">
            {t("platformMembers.denial")}
          </p>
        )}

        {load.kind === "failed" && (
          <div className="flex flex-col items-start gap-2" data-testid="admin-platform-members-failed">
            <p role="alert" className="text-12 text-muted-foreground">
              {t("platformMembers.loadFailed")} {failureText(load.failure, "list", i18n)}
            </p>
            <Button size="sm" variant="outline" onClick={reload}>{t("adminCommon.retry")}</Button>
          </div>
        )}

        {load.kind === "ready" && load.members.length === 0 && (
          <p role="status" className="text-12 text-muted-foreground" data-testid="admin-platform-members-empty">{t("platformMembers.empty")}</p>
        )}

        <PlatformMemberDirectory viewerUserId={viewerUserId} members={load.kind === "ready" ? load.members : []} disabled={writes > 0}>
          {(m, matching) => (
            <PlatformMemberItem
              key={m.userId}
              member={m}
              self={m.userId === viewerUserId}
              matching={matching}
              onWriting={onWriting}
              onChanged={handleChanged}
              viewerIsSuperuser={viewerIsSuperuser}
              onAdminChanged={handleAdminChanged}
            />
          )}
        </PlatformMemberDirectory>
      </div>
    </AdminScreen>
  );
}

// A search term can change while most of the rows remain in view.
const PlatformMemberItem = React.memo(function PlatformMemberItem({
  member, self, matching, onChanged, viewerIsSuperuser, onAdminChanged, onWriting,
}: {
  self: boolean;
  viewerIsSuperuser: boolean;
  matching: PlatformMembershipRow[];
  member: PlatformMemberRow;
  onWriting: (start: boolean) => void;
  onChanged: (userId: string, orgId: string, next: OrgRole, previous: OrgRole) => void;
  onAdminChanged: (userId: string, next: boolean) => void;
}) {
  const { t, locale } = useI18n();
  return (
    <li className={`grid min-w-0 items-center gap-x-3 gap-y-2 px-4 py-4 text-13 sm:grid-cols-2 ${memberColumns}`} data-testid={`admin-platform-member-${member.userId}`}>
        <div className="flex min-w-0 items-center gap-3">
          <Avatar initials={Array.from(member.displayName)[0] ?? ""} size="md" />
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <Dialog>
              <DialogTrigger asChild>
                <Button variant="ghost" className="h-auto justify-start whitespace-normal p-0 text-left text-14 font-semibold transition-colors duration-fast hover:text-brand-ink [overflow-wrap:anywhere]"
                  data-testid={`admin-platform-member-${member.userId}-name`}>{member.displayName}</Button>
              </DialogTrigger>
              <DialogContent className="overflow-y-auto [overflow-wrap:anywhere]">
                <DialogTitle>{t("platformMembers.permissions")}</DialogTitle>
                <DialogDescription>{[...new Set([member.displayName, member.email, member.userId])].filter(Boolean).join(" · ")}</DialogDescription>
                <p className="text-13">{t("platformMembers.identity")} · <strong>
                  {t(member.platformSuperuser ? "platformMembers.superuser" : member.platformAdmin ? "platformMembers.admin" : "platformMembers.ordinary")}
                </strong></p>
                <p className="text-13">
                  {t(member.emailVerified ? "platformMembers.verified" : "platformMembers.unverified")}
                  <span aria-hidden> · </span>
                  <time dateTime={member.createdAt}>{t("platformMembers.registered", { date: new Date(member.createdAt).toLocaleString(locale) })}</time>
                </p>
                <h3 className="text-13 font-semibold">{t("platformMembers.orgLabel")}</h3>
                {member.memberships.length > 0 ? <ul className="divide-y divide-border">
                  {member.memberships.map(ms => <li key={ms.orgId} className="flex flex-wrap items-center justify-between gap-2 py-2 text-13">
                    <div className="min-w-0">
                      <OrganizationLink membership={ms} />
                      <span className="text-12 text-muted-foreground">{ms.orgId}</span>
                    </div>
                    <Badge tone="neutral">{t(`role.${ms.orgRole}`)}</Badge>
                  </li>)}
                </ul> : <p className="text-13 text-muted-foreground">{t("platformMembers.noOrg")}</p>}
              </DialogContent>
            </Dialog>
            {member.displayName !== member.email && <span className="break-all text-12 text-muted-foreground">{member.email}</span>}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1 sm:justify-end xl:justify-start">
        {self && <Badge tone="outline">{t("orgPeople.self")}</Badge>}
        {member.platformSuperuser && (
          <Badge tone="primary" data-testid={`admin-platform-member-${member.userId}-superuser`}>
            <ShieldCheck aria-hidden className="mr-1 h-3 w-3" />
            {t("platformMembers.superuser")}
          </Badge>
        )}
        {!member.platformSuperuser && (member.platformAdmin
          ? <Badge tone="ai" data-testid={`admin-platform-member-${member.userId}-admin-badge`}><UserCog aria-hidden className="h-3 w-3"/>{t("platformMembers.admin")}</Badge>
          : <span className="text-12 text-muted-foreground">{t("platformMembers.ordinary")}</span>)}
        {member.emailVerified
          ? <Badge tone="neutral">{t("platformMembers.verified")}</Badge>
          : <Badge tone="warning">{t("platformMembers.unverified")}</Badge>}
        </div>
      {member.memberships.length === 0 ? (
        <p className="text-12 text-muted-foreground sm:col-span-2 xl:col-span-1" data-testid={`admin-platform-member-${member.userId}-no-org`}>
          {t("platformMembers.noOrg")}
        </p>
      ) : (
        <ul className="flex min-w-0 flex-col gap-2 sm:col-span-2 xl:col-span-1">
          {matching.map((ms) => (
            <MembershipRow key={ms.orgId} member={member} onWriting={onWriting} membership={ms} onChanged={onChanged} />
          ))}
        </ul>
      )}
      <span className="text-12 tabular-nums text-muted-foreground">{t("platformMembers.registered", { date: new Date(member.createdAt).toLocaleDateString(locale === "en" ? "en-US" : "zh-CN") })}</span>
      {viewerIsSuperuser && !member.platformSuperuser &&
        <PlatformAdminAction onWriting={onWriting} member={member} onAdminChanged={onAdminChanged} />}
    </li>
  );
});

function OrganizationLink({ membership, testId }: { membership: PlatformMembershipRow; testId?: string }) {
  return <Link prefetch={false} data-testid={testId}
    className="block max-w-full break-words text-13 text-brand-ink transition-colors duration-fast hover:underline [overflow-wrap:anywhere]"
    href={`/platform-admin/organizations?organization=${encodeURIComponent(membership.orgId)}`}>
    {membership.orgName}
  </Link>;
}

function PlatformAdminAction({
  member, onAdminChanged, onWriting,
}: {
  member: PlatformMemberRow;
  onWriting: (start: boolean) => void;
  onAdminChanged: (userId: string, next: boolean) => void;
}) {
  const i18n = useI18n();
  const { t } = i18n;
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<Failure | null>(null);
  const testid = `admin-platform-member-${member.userId}-admin`;
  const [confirm, setConfirm] = React.useState(false);

  const actionLabel = t(member.platformAdmin
    ? (busy ? "platformMembers.revoking" : "platformMembers.revoke")
    : (busy ? "platformMembers.granting" : "platformMembers.grant"));

  const toggle = async () => {
    if (busy) return;
    onWriting(true);
    setBusy(true);
    setError(null);
    try {
      const out = member.platformAdmin
        ? await revokePlatformAdmin(member.userId)
        : await grantPlatformAdmin(member.userId);
      const action = member.platformAdmin ? platformMembers.operations.revokePlatformAdmin : platformMembers.operations.grantPlatformAdmin;
      if (!action.out.safeParse(out).success || out.userId !== member.userId) {
        setError({ kind: "mismatch" });
        return;
      }
      onAdminChanged(member.userId, out.platformAdmin);
    } catch (err) {
      setError(failureCause(err));
    } finally {
      onWriting(false);
      setBusy(false);
    }
  };

  return (
    <span className="flex max-w-full flex-wrap items-center gap-1 sm:justify-end xl:justify-start">
        <Button
          size="sm"
          variant="ghost"
          disabled={busy}
          onClick={() => setConfirm(true)}
          data-testid={`${testid}-toggle`}
          aria-label={t("platformMembers.target", { action: actionLabel, name: member.displayName, email: member.email })}
          aria-describedby={error ? `${testid}-error` : undefined}
          className="h-auto whitespace-normal px-0 py-1 text-left text-brand-ink"
        >
          {actionLabel}
        </Button>
      {confirm && <PlatformConfirmation title={actionLabel} context={member.displayName + " · " + member.email}
        cancel={() => setConfirm(false)} confirm={t("platformMembers.confirm")}
        submit={() => { setConfirm(false); void toggle(); }}>
        <p>{t(member.platformAdmin ? "platformMembers.admin" : "platformMembers.ordinary")} → {t(member.platformAdmin ? "platformMembers.ordinary" : "platformMembers.admin")}</p>
        <p className="rounded-control bg-warning-tint p-3 text-warning-tint-foreground">{t("platformMembers.platformNote")}</p>
      </PlatformConfirmation>}
      {error && (
        <span role="alert" className="text-12 text-destructive" id={`${testid}-error`} data-testid={`${testid}-error`}>
          {failureText(error, "admin", i18n)}
        </span>
      )}
    </span>
  );
}

/**
 * 一条「人 × 组织」的成员身份：组织名 + 该组织里的角色下拉。
 * 控件复用 `PopoverSelect`（同组织级 `OrgRolePicker`，F06 的理由）。
 */
function MembershipRow({
  member, membership, onChanged, onWriting,
}: {
  member: PlatformMemberRow;
  onWriting: (start: boolean) => void;
  membership: PlatformMembershipRow;
  onChanged: (userId: string, orgId: string, next: OrgRole, previous: OrgRole) => void;
}) {
  const i18n = useI18n();
  const { t, locale } = i18n;
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<Failure | null>(null);
  const [proposed, setProposed] = React.useState<OrgRole | null>(null);
  const { userId } = member;
  const testid = `admin-platform-member-${userId}-org-${membership.orgId}`;

  const handleSelect = async (next: OrgRole) => {
    setProposed(null);
    if (next === membership.orgRole) return;
    if (busy) return;
    onWriting(true);
    setBusy(true);
    setError(null);
    try {
      const out = await setPlatformMemberOrgRole(userId, membership.orgId, next);
      if (!platformMembers.operations.setPlatformMemberOrgRole.out.safeParse(out).success ||
          out.userId !== userId || out.orgId !== membership.orgId || out.orgRole !== next) {
        setError({ kind: "mismatch" });
        return;
      }
      onChanged(userId, membership.orgId, out.orgRole, out.previousOrgRole);
    } catch (err) {
      setError(failureCause(err));
    } finally {
      onWriting(false);
      setBusy(false);
    }
  };

  return (
    <li className="flex flex-wrap items-center gap-2" data-testid={testid}>
      <div className="min-w-0 flex-1">
      <OrganizationLink membership={membership} testId={`${testid}-name`} />
      <span className="text-10 text-muted-foreground">{t("platformMembers.joined", { date: new Date(membership.joinedAt).toLocaleDateString(locale === "en" ? "en-US" : "zh-CN") })}</span>
      </div>
      <div className="w-32 max-w-full">
        <PopoverSelect
          value={membership.orgRole}
          fallbackLabel={t(`role.${membership.orgRole}`)}
          describedBy={error ? `${testid}-role-error` : undefined}
          options={AssignableOrgRole.options.map((id) => ({ id, label: t(`role.${id}`) }))}
          onSelect={(id) => { if (id !== membership.orgRole) setProposed(AssignableOrgRole.parse(id)); }}
          disabled={busy}
          testid={`${testid}-role`}
          ariaLabel={t("platformMembers.target", {
            action: t("platformMembers.roleLabel", { name: membership.orgName }), name: member.displayName, email: member.email,
          })}
        />
      </div>
      {proposed && <PlatformConfirmation title={t("platformMembers.changeRole")} context={member.displayName + " · " + member.email}
        confirm={t("platformMembers.confirm")} cancel={() => setProposed(null)} submit={() => void handleSelect(proposed)}>
        <p className="font-semibold">{membership.orgName} · {membership.orgId}</p>
        <p>{t(`role.${membership.orgRole}`)} → {t(`role.${proposed}`)}</p>
        <p className="rounded-control bg-warning-tint p-3 text-warning-tint-foreground">{t("platformMembers.scopeNote")}</p>
      </PlatformConfirmation>}
      {busy && <span role="status" className="text-12 text-muted-foreground">{t("platformMembers.savingRole")}</span>}
      {error && (
        <span role="alert" className="basis-full text-12 text-destructive" id={`${testid}-role-error`} data-testid={`${testid}-role-error`}>
          {failureText(error, "role", i18n)}
        </span>
      )}
    </li>
  );
}
