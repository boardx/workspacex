"use client";

import * as React from "react";
import { useI18n } from "@/lib/i18n/provider";
import { translate, type MessageKey, type MessageParams } from "@/lib/i18n/messages";
import { describeFailure } from "@/lib/design-failure";
import type { Locale } from "@/lib/i18n/locale";
type Translator = (key: MessageKey, params?: MessageParams) => string;
type Feedback = (t: Translator, locale?: Locale) => string;
type LocalizedNotice = { tone: "success" | "error"; text: Feedback };
import { ArrowUpRight, UserPlus, AlertTriangle, Ban, Camera, ChevronDown, Copy, Mail, RotateCcw, Send } from "lucide-react";
import { AppShell } from "@/components/shell/app-shell";
import { AdminNav } from "@/components/admin/admin-nav";
import { useAuthenticatedSessionScope } from "@/lib/authenticated-session-scope";
import { useSession } from "@/components/session/session-provider";
import Link from "next/link";
import { getMemberCreditQuotas } from "@/lib/live-member-credit-quota";
import type { MemberCreditQuotaSnapshot } from "@repo/contracts/member-credit-quota";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem } from "@/components/ui/dropdown-menu";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { StateShell, type UiState } from "@/components/state/state-shell";
import { ApiError, apiUrl, getStoredSessionToken } from "@/lib/api-client";
import { useAuthedImageSrc } from "@/lib/use-authed-image-src";
import { invalidateOrgAvatar } from "@/components/shell/org-menu";
import { contractFieldIssues } from "@/lib/auth";
import { PeopleSearch, matchesPeople, selectStyle, usePeoplePage, useLatestRead, useRevokeConfirmation } from "./people-controls";
import { type OrgRole } from "@/lib/identity";
import { AssignableOrgRole, OrgRole as OrgRoleSchema } from "@repo/contracts/identity";
import { auth as authContract, orgAdmin } from "@repo/contracts";
import { SharedInviteLinksSection, type SharedLinkReveal } from "@/components/org-admin/shared-invite-links";
import { StandingToolGrantsSection } from "@/components/org-admin/standing-tool-grants";
import { KnowledgeExtractionToggleSection } from "@/components/org-admin/knowledge-extraction-toggle";
import { ModelRoutingPolicyPanel } from "@/components/shell/model-routing-policy-panel";
import { isCloudWebRuntime } from "@/lib/model-routing-policy";
import { OrganizationContent, OrganizationPageHeader, OrganizationCount } from "./organization-content";
import { cn } from "@/lib/utils";
import {
  listOrgMembers, listOrgInvites,
  setOrgMemberRole,
  updateOrganization, uploadOrgAvatar,
  inviteOrgMember, resendOrgInvite, revokeOrgInvite,
  type ListOrgMembersOut, type ListOrgInvitesOut, type UpdateOrganizationOut,
} from "@/lib/live-org-admin";

/**
 * `/org-admin/*` —— 组织管理三屏（#639 delta 起步 → #363 收拢补齐 → issue #2615 拆平）。
 *
 * ## 并入组织后台左栏（2026-09-03 人类直接反馈）
 * 原话：「在组织的菜单点击组织管理，就是进入到组织后台的菜单，所以需要把他们合并」——
 * 左上角组织菜单的「组织管理」入口（`org-menu.tsx`）此前落到这里时，`AppShell` 没有
 * `left` 栏，点进来是一个和「组织后台」（`/admin`）毫无视觉/结构关联的孤立页面，
 * 与「组织管理＝组织后台的一部分」这个心智模型不符。
 * ⇒ 这三个屏的 `AppShell` 都接上 `AdminNav`，左栏与其余 `/admin/*` 屏一致。
 *
 * ## 拆平为三个独立路由/屏、去掉团队概念（issue #2615，2026-09-03 人类两条原话裁决）
 * 原来单一的 `/org-admin`（`OrgAdminScreen`，内部一套 `Tabs` 套团队/成员/邀请/组织资料
 * 四个标签页）已经拆掉：
 *   ①「在后台的组织后台中，将组织管理下面的成员，邀请，组织资料，编程是和总览平级的
 *     功能」——不再有一层"组织管理"外壳把三者收在一个入口下，而是 `OrgMembersScreen`
 *     / `OrgInvitesScreen` / `OrgProfileScreen` 三个独立导出的屏组件，各自 `AppShell`
 *     套 `AdminNav`（`active` 分别是 `"org-members"`/`"org-invites"`/`"org-profile"`），
 *     各自落在 `/org-admin/members`/`/org-admin/invites`/`/org-admin/profile`，与
 *     `overview`（`/admin`）在 `lib/mock/admin.ts` 的同一个 `items` 数组里平级。
 *     `/org-admin` 根路由重定向到 `/org-admin/members`（见 `app/org-admin/page.tsx`）。
 *   ②「在组织中去掉团队的概念。团队的概念是在项目中的概念，在项目中分为不同的团队」
 *     ——原来的"团队"标签页（`TeamsTab`/`CreateTeamForm`/`TeamRow`，建/改名/删除团队）
 *     整体撤除，`InviteMemberForm` 里"团队"下拉同样撤除（邀请不再要求选团队）。
 *     对应的契约操作（`TeamOp`/`mutateTeam`/`listTeams`/`createTeam`/`renameTeam`/
 *     `deleteTeam`）与后端实现一并移除——`org_memberships.team_id` 这类数据库列本身
 *     不受影响（未改任何 migration/schema，这条是人类的硬约束）。
 *
 * ## 本轮范围（#363 收拢：成员/邀请列表读 + 组织资料编辑）
 * - "成员"屏：真实 `listOrgMembers`——任何组织成员可读（delta §2）。
 * - "邀请"屏：真实 `listOrgInvites`——**仅组织 admin**，权限比"成员"更紧，
 *   非 admin 会看到真实 403 映射出的「无权限」态，不是隐藏入口——隐藏会让人以为
 *   这个功能不存在，而「存在但你看不到」和「不存在」是两件事（UC-0.3 R8）。
 * - "组织资料"屏：仅组织 admin 可见（编辑动作本身就是 admin-only，非 admin 打开
 *   这个屏也读不到内容，`StateShell` 的 `denial` 态负责说清楚）。
 *
 * ⚠ 组织资料**没有独立的读端点**（contract.md 这份 delta 只定义了 `updateOrganization`
 *   一个写操作，`out` 回显新状态，但没有 `getOrganization`）——首次进入"组织资料"屏
 *   时用**不带任何字段的 `updateOrganization({orgId})`调用**当读：本仓后端实现里
 *   `sets.length === 0` 分支是纯 `SELECT`，不写库（`pg-org-profile-repository.ts`）。
 *   这不是新契约操作，是复用同一个已签核操作的"空补丁即读"形状。
 *
 * ⚠ 成员/邀请两个屏此前只有 mock 版本，挂在 `/org-admin/preview?screen=members`/
 *   `?screen=invites`（`org-admin-app.tsx` 的原型切换器，由 admin-nav.tsx 的"成员"
 *   二级导航项进入）。**没有摘除那条导航入口**——它是 ADR-023 的签核材料现行路由
 *   （`.harness/scripts/nav-reachability.config.json` 的 `org-admin` 束），删掉会打红
 *   `lint-nav-reachability.mjs`，且人类在 #700 已经裁决"不删这组入口，只标'原型·待归并'"。
 *   `components/org-admin/members-screen.tsx`/`invites-screen.tsx` 从未真的挂在
 *   `/admin/[module]` 下（那里的 `members` 键指向的是另一个文件
 *   `components/admin/members-screen.tsx`，配额/用量为主，不是本 delta 的对象，
 *   其文件头逐字写着"不改它"）——本轮的真实入口只有 `/org-admin/*` 这三条，不存在
 *   第二套"摘除"的必要。
 */

/** 三个独立屏共用——`AppShell` + `AdminNav` + 标题区的外壳。 */
function OrgAdminShell({
  active, title, actions, children,
}: {
  active: "org-members" | "org-invites" | "org-profile";
  actions?: React.ReactNode;
  title: string;
  children: React.ReactNode;
}) {
  const scope = useAuthenticatedSessionScope();
  const { session, identity } = useSession();
  const key = JSON.stringify([scope, session?.currentOrgId, session?.userId, identity?.orgRole]);
  return (
    <AppShell management previewRole={null} left={<AdminNav active={active} />}>
      <OrganizationContent key={key} testId="org-admin-screen">
        <OrganizationPageHeader title={title} actions={actions} />
        {children}
      </OrganizationContent>
    </AppShell>
  );
}

/** `/org-admin/members` —— 成员，与 `/admin`（总览）平级。 */
export function OrgMembersScreen() {
  const { t, locale } = useI18n();
  const { session, identity, status } = useSession();
  const orgId = session?.currentOrgId ?? null;
  const isGuestOrg = orgId === "guest-local-org" || session?.userId === "local-guest-user";
  const isAdmin = identity?.orgRole === "admin" && !isGuestOrg;
  return (
    <OrgAdminShell active="org-members" title={t("orgOverviewRedesign.members")}
      actions={isAdmin && <>
        <Button asChild variant="outline"><Link href="/org-admin/invites"><Mail aria-hidden className="h-4 w-4" />{t("orgPeople.inviteRecords")}</Link></Button>
        <Button asChild variant="primary"><Link href="/org-admin/invites?compose=1"><UserPlus aria-hidden className="h-4 w-4" />{t("adminMemberQuotas.invite")}</Link></Button>
      </>}>
      {isGuestOrg || (status !== "loading" && !orgId) ? (
        <div
          data-testid="org-admin-auth-required"
          className="rounded-xl border border-border bg-card p-6 text-sm text-muted-foreground space-y-3"
        >
          <p className="font-medium text-foreground">
            {locale === "en"
              ? "Organization administrator permission required"
              : "需要组织管理员权限"}
          </p>
          <p>
            {locale === "en"
              ? "Sign in with an organization administrator account to view and manage workspace members."
              : "请使用具有组织管理员权限的 WorkspaceX 账号登录后查看和管理成员。"}
          </p>
          <a
            href="/login?next=%2Forg-admin%2Fmembers"
            className="inline-flex items-center rounded-lg bg-primary px-3.5 py-2 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            {locale === "en" ? "Sign in" : "前往登录"}
          </a>
        </div>
      ) : orgId ? (
        <MembersTab orgId={orgId} isAdmin={isAdmin} currentUserId={session?.userId ?? null} />
      ) : (
        <LoadingSkeleton rows={3} />
      )}
    </OrgAdminShell>
  );
}

/** `/org-admin/invites` —— 邀请，与 `/admin`（总览）平级。 */
export function OrgInvitesScreen() {
  const { t, locale } = useI18n();
  const { session, identity, status } = useSession();
  const orgId = session?.currentOrgId ?? null;
  const isGuestOrg = orgId === "guest-local-org" || session?.userId === "local-guest-user";
  const isAdmin = identity?.orgRole === "admin" && !isGuestOrg;
  return (
    <OrgAdminShell active="org-invites" title={t("orgMembers.invitations")}>
      {isGuestOrg || (status !== "loading" && !orgId) ? (
        <div
          data-testid="org-admin-invites-auth-required"
          className="rounded-xl border border-border bg-card p-6 text-sm text-muted-foreground space-y-3"
        >
          <p className="font-medium text-foreground">
            {locale === "en"
              ? "Organization administrator permission required"
              : "需要组织管理员权限"}
          </p>
          <p>
            {locale === "en"
              ? "Sign in with an organization administrator account to manage organization invitations."
              : "请使用具有组织管理员权限的 WorkspaceX 账号登录后管理组织邀请。"}
          </p>
          <a
            href="/login?next=%2Forg-admin%2Finvites"
            className="inline-flex items-center rounded-lg bg-primary px-3.5 py-2 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            {locale === "en" ? "Sign in" : "前往登录"}
          </a>
        </div>
      ) : orgId ? (
        <InvitesTab orgId={orgId} isAdmin={isAdmin} />
      ) : (
        <LoadingSkeleton rows={3} />
      )}
    </OrgAdminShell>
  );
}

/** `/org-admin/profile` —— 组织资料，与 `/admin`（总览）平级；仅组织 admin 能读到内容。 */
export function OrgProfileScreen() {
  const { t, locale } = useI18n();
  const isZh = locale === "zh-CN";
  const { session, identity } = useSession();
  const orgId = session?.currentOrgId ?? null;
  const isAdmin = identity?.orgRole === "admin";
  return (
    <OrgAdminShell active="org-profile" title={t("adminNavigation.item.org-profile")}>
      {orgId ? <OrgProfileTab orgId={orgId} /> : <LoadingSkeleton rows={4} />}
      {/* issue #3068 —— 「以后都允许」此前无任何撤销路径，卡片文案却承诺"下次弹出改选
          拒绝以撤销"（那个弹层再也不会出现）。这里是那句文案现在指向的真实入口；
          放在组织资料屏而不是新开导航项的理由见该组件头注。 */}
      <StandingToolGrantsSection />
      {/* issue #4178 —— 记忆抽取从部署启动参数改成组织落库、admin 可来回切换；
          同样挂在组织资料屏（见该组件头注）。 */}
      <KnowledgeExtractionToggleSection isAdmin={isAdmin} />
      {/* v0.3.42 —— 模型路由策略统一收口到组织后台配置（浏览端隐藏策略 A） */}
      {isAdmin ? (
        <section
          data-testid="org-admin-model-routing-policy"
          className="mt-6 rounded-xl border border-border bg-card p-5 shadow-sm"
        >
          <div className="mb-4">
            <h2 className="text-16 font-semibold text-card-foreground">
              {isCloudWebRuntime()
                ? isZh
                  ? "AI 模型路由策略（B / C / D 云端方案）"
                  : "AI Model Routing Policy (Cloud Plans B / C / D)"
                : isZh
                  ? "AI 模型路由策略（A / B / C / D 方案）"
                  : "AI Model Routing Policy (Plans A / B / C / D)"}
            </h2>
            <p className="mt-1 text-12 text-muted-foreground">
              {isCloudWebRuntime()
                ? isZh
                  ? "浏览端仅支持云端与私有网关模型路由（离线本地策略 A 仅桌面客户端可用），由组织管理员统一配置。"
                  : "Browser mode supports cloud and BYOK routing only (offline Plan A is Desktop-only)."
                : isZh
                  ? "由组织管理员统一配置本地与云端模型路由方案，普通成员无需在对话页手动切换。"
                  : "Configured centrally by organization admins for local and cloud model routing."}
            </p>
          </div>
          <ModelRoutingPolicyPanel />
        </section>
      ) : null}
    </OrgAdminShell>
  );
}

function LoadingSkeleton({ rows }: { rows: number }) {
  return (
    <div data-testid="loading" className="flex animate-pulse flex-col gap-2 pt-3">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="h-10 rounded-lg bg-muted" />
      ))}
    </div>
  );
}

/**
 * 成员/邀请/组织资料三个屏共用——按数据类型（成员/邀请/组织资料）给出不同的
 * 404/403 提示文案。
 */
function describeFailureFor(failure: unknown, notFoundHint: string, forbiddenHint: string, t: Translator = (key, params) => translate("zh-CN", key, params)): string {
  if (failure instanceof ApiError) {
    if (failure.status === 401) return t("orgMembers.yourSessionHasExpiredHTTP401SignInAgain");
    if (failure.status === 403) return t("orgMembers.httpForbidden", { hint: forbiddenHint });
    if (failure.status === 404) return t("orgMembers.httpNotFound", { hint: notFoundHint });
    return t(failure.status >= 500 ? "common.http.server" : "orgMembers.theOperationFailedTryAgainLater");
  }
  return t("orgMembers.couldNotLoadTryAgainLater");
}

/* ═══════════════════════════════ 成员（#363，真实数据） ═══════════════════════════════ */

/**
 * member-role-management delta（组织级）—— 「组织角色」下拉，只在 `isAdmin` 时渲染成可操作控件；
 * 非 admin 看到的仍是只读徽章（角色本身对全员可见，`listOrgMembers` 就带着它——这里不是
 * 「藏信息」，是「藏写入口」）。
 *
 * 控件复用 `PopoverSelect`（同 `ReviewerFunctionPicker`，F06 的理由：原生 `<select>` 的弹层
 * 不在页面 DOM 事件系统内，自动化驱动不了）。选项集合与邀请表单的 `ORG_ROLE_OPTIONS`
 * 同一份——四种组织角色只在契约 `identity.OrgRole` 声明一次，这里不再抄。
 *
 * 失败文案按契约 `setOrgMemberRole.err` 逐码翻译：`LAST_ADMIN` 是这块屏唯一需要用户
 * 改变动作顺序的码（先提一个新 admin），必须说清楚，不能只显示码。
 */
function describeRoleChangeFailure(failure: unknown, t: Translator): string {
  if (failure instanceof ApiError) {
    switch (failure.reasonCode) {
      case "LAST_ADMIN":
        return t("orgMembers.thisIsTheOrganizationSLastAdministratorAssignAnother");
      case "MEMBER_NOT_FOUND":
        return t("orgMembers.thisPersonIsNoLongerAMemberRefreshThe");
      case "PROJECT_ROLE_INSUFFICIENT":
      case "NO_ORG_MEMBERSHIP":
        return t("orgMembers.onlyOrganizationAdministratorsCanChangeMemberRoles");
      default:
        return t(failure.status >= 500 ? "common.http.server" : "orgMembers.theOperationFailedTryAgainLater");
    }
  }
  return t("orgMembers.theOperationFailedTryAgainLater");
}

const invalidRoleReceipt = Symbol("invalidRoleReceipt");

function OrgRolePicker({
  orgId, userId, name, current, onChanged, onWriting,
}: {
  orgId: string;
  userId: string;
  name: string;
  current: OrgRole;
  onWriting: (busy: boolean) => void;
  onChanged: (userId: string, next: OrgRole, previous: OrgRole) => void;
}) {
  const { t } = useI18n();
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<unknown>(null);

  const handleSelect = async (id: string) => {
    const next = id as OrgRole;
    if (busy || next === current) return;
    setBusy(true);
    onWriting(true);
    setError(null);
    try {
      const out = await setOrgMemberRole(orgId, userId, next);
      if (!orgAdmin.operations.setOrgMemberRole.out.safeParse(out).success || out.userId !== userId || out.orgRole !== next) {
        setError(invalidRoleReceipt);
        return;
      }
      onChanged(userId, out.orgRole, out.previousOrgRole);
    } catch (err) {
      setError(err);
    } finally {
      onWriting(false);
      setBusy(false);
    }
  };

  return (
    <div className="flex min-w-0 basis-full flex-col items-start gap-1.5 sm:basis-auto" aria-busy={busy}>
      <div className="w-full sm:w-32">
        <PopoverSelect
          value={current}
          options={orgRoleOptions(t)}
          onSelect={(id) => void handleSelect(id)}
          disabled={busy}
          testid={`org-admin-member-${userId}-org-role`}
          ariaLabel={t("orgPeople.roleFor", { name })}
          fallbackLabel={t(`role.${current}`)}
          describedBy={error !== null ? `role-error-${userId}` : undefined}
        />
      </div>
      {busy && <span role="status" className="text-12 text-muted-foreground">{t("platformMembers.savingRole")}</span>}
      {error !== null && (
        <span role="alert" id={`role-error-${userId}`} className="break-words text-12 text-destructive" data-testid={`org-admin-member-${userId}-org-role-error`}>
          {error === invalidRoleReceipt ? t("platformMembers.invalidResponse") : describeRoleChangeFailure(error, t)}
        </span>
      )}
    </div>
  );
}

/** 导出供测试直接渲染，不必连 `useSession` 一起 mock 出整个 `OrgAdminScreen`。 */
function MemberCredits({member,orgId}:{member:MemberCreditQuotaSnapshot["members"][number] | undefined;orgId:string}) {
  const { t, locale } = useI18n();
  if (!member) return <><span>—</span><span>—</span></>;
  return <>
    <span className="min-w-0 break-words text-12 tabular-nums">
      <span className="xl:sr-only">{t("orgPeople.credits")} </span>
      {member.usedCredits.toLocaleString(locale)} / {member.monthlyLimit.toLocaleString(locale)}
      {member.heldCredits > 0 && <span className="block text-muted-foreground">{t("orgPeople.held", { count: member.heldCredits.toLocaleString(locale) })}</span>}
      {member.usedCredits + member.heldCredits >= member.monthlyLimit && <span className="block text-warning">{t("orgPeople.limitReached")}</span>}
    </span>
    <Link className="flex items-center gap-1 py-1 text-12 font-medium text-accent-foreground transition-colors duration-fast hover:underline"
      aria-label={t("orgPeople.personalCredits", { name: member.displayName || member.email })}
      href={{pathname:"/admin/members",query:{org:orgId,member:member.userId}}}>
      {t("orgPeople.adjust")}<ArrowUpRight aria-hidden className="h-3.5 w-3.5" />
    </Link>
  </>;
}

type MembersTabProps = { orgId: string; isAdmin: boolean; currentUserId?: string | null };

export function MembersTab(props: MembersTabProps) {
  return <MembersTabContent key={JSON.stringify([props.orgId, props.currentUserId, props.isAdmin])} {...props} />;
}
function MembersTabContent({ orgId, isAdmin, currentUserId }: MembersTabProps) {
  const { t, locale } = useI18n();
  const [state, setState] = React.useState<UiState>("loading");
  const [failureMessage, setFailureMessage] = React.useState<unknown>(null);
  const [out, setOut] = React.useState<ListOrgMembersOut | null>(null);
  const [query, setQuery] = React.useState("");
  const memberSearch = React.useRef<HTMLInputElement>(null);
  const showCredits = isAdmin && !!currentUserId && out !== null && state === "default";
  const [creditFailed, setCreditFailed] = React.useState(false);
  const [retry, retryCredits] = React.useReducer((n: number) => n + 1, 0);
  const [sort, setSort] = React.useState("default");
  const [selfOnly, setSelfOnly] = React.useState(false);
  const [credits, setCredits] = React.useState<MemberCreditQuotaSnapshot | null>(null);
  // Credit data is supplementary. It must never prevent the roster from loading.
  React.useEffect(() => {
    setCreditFailed(false);
    setCredits(null);
    if (!showCredits) return;
    let active = true;
    void getMemberCreditQuotas(orgId).then(snapshot => {
      if (active && snapshot?.enterprise) setCredits(snapshot);
    }).catch(() => { if (active) setCreditFailed(true); });
    return () => { active = false; };
  }, [orgId, showCredits, retry]);
  const quotaById = React.useMemo(() => new Map(credits?.members.map(m => [m.userId, m])), [credits]);
  const [roleFilter, setRoleFilter] = React.useState("all");
  const [statusFilter, setStatusFilter] = React.useState("all");

  const startRead = useLatestRead();
  const load = React.useCallback(async () => {
    const isCurrent = startRead();
    setState("loading");
    setFailureMessage(null);
    try {
      const result = await listOrgMembers(orgId);
      if (!isCurrent()) return;
      setOut({ ...result, members: result.members.map(m => ({
        ...m, displayName: m.displayName.trim() || m.email || m.userId,
      })) });
      setState(result.members.length === 0 ? "empty" : "default");
    } catch (err) {
      if (!isCurrent()) return;
      setOut(null);
      setFailureMessage(err);
      setState(err instanceof ApiError && err.status === 403 ? "denied" : "dep-failed");
    }

  }, [orgId, startRead]);

  React.useEffect(() => {
    void load();
  }, [load]);

  const [roleWrites, setRoleWrites] = React.useState(0);
  function onWriting(start: boolean) {
    if (start) setRoleBanner(null);
    setRoleWrites(previous => previous + (start ? 1 : -1));
  }
  const [roleBanner, setRoleBanner] = React.useState<{ who: string; next: OrgRole; previous: OrgRole } | null>(null);
  React.useEffect(() => {
    if (!roleBanner) return;
    const t = setTimeout(() => setRoleBanner(null), 4000);
    return () => clearTimeout(t);
  }, [roleBanner]);

  // 改角色成功后就地更新那一行，不整表重拉——服务端回传的 `orgRole` 就是落库后的值，
  // 重拉只会让整块名单闪一次骨架屏。
  const handleOrgRoleChanged = (userId: string, next: OrgRole, previous: OrgRole) => {
    setOut((prev) =>
      prev === null ? prev : { members: prev.members.map((m) => (m.userId === userId ? { ...m, orgRole: next } : m)) },
    );
    const who = out?.members.find((m) => m.userId === userId)?.displayName ?? userId;
    setRoleBanner({ who, next, previous });
  };


  const matches = matchesPeople(query);
  const other = locale === "en" ? "zh-CN" : "en";
  const filteredMembers = (out?.members ?? []).filter(m =>
    matches(m.displayName, m.email, m.userId, t(`role.${m.orgRole}`), translate(other, `role.${m.orgRole}`),
      t(m.status === "suspended" ? "orgMembers.suspended" : "orgPeople.active"),
      translate(other, m.status === "suspended" ? "orgMembers.suspended" : "orgPeople.active")) &&
    (!selfOnly || m.userId === currentUserId) &&
    (roleFilter === "all" || m.orgRole === roleFilter) &&
    (statusFilter === "all" || m.status === statusFilter),
  );
  if (sort === "name") filteredMembers.sort((a, b) => a.displayName.localeCompare(b.displayName, locale, { numeric: true }));
  if (sort === "earliest") filteredMembers.sort((a, b) => Date.parse(a.joinedAt) - Date.parse(b.joinedAt));
  if (sort === "recent") filteredMembers.sort((a, b) => Date.parse(b.joinedAt) - Date.parse(a.joinedAt));
  const { target, visibleRows, pagination } = usePeoplePage(filteredMembers, [query, roleFilter, statusFilter, sort, String(selfOnly)]);
  // Legacy roles are readable and filterable. Only assignable roles may be written.
  const roles = OrgRoleSchema.options.filter(role => role === roleFilter || AssignableOrgRole.safeParse(role).success || out?.members.some(m => m.orgRole === role));
  return (
    <div className="flex flex-col gap-3 pt-3">
      {/*
        只有一个人的时候，多人版的说明是错的（#3872 R1 实测）。
        本地版装完就是一个人：名单上只有自己，而这段却写着「任何组织成员均可查看这份名单；
        管理员可在此直接调整每个人的组织角色」——「每个人」指的是他自己。
        写给一群人的话用在一个人身上，读起来像这个产品不知道自己被装在哪。
      */}
      <p className="text-11 text-muted-foreground" data-testid="org-admin-members-intro">
        {out !== null && out.members.length === 1
          ? t("orgMembers.youAreTheOnlyPersonInThisWorkspaceInvite")
          : t(isAdmin ? "orgMembers.membersIntroAdmin" : "orgMembers.membersIntro")}
      </p>
      {roleBanner ? (
        <div
          role="status"
          data-testid="org-admin-member-role-banner"
          className="rounded-md border border-success/30 bg-success/10 px-3 py-2 text-11 text-success"
        >
          {t("orgMembers.organizationRoleUpdated")}{t("orgMembers.roleChange", { name: roleBanner.who, previous: t(`role.${roleBanner.previous}`), next: t(`role.${roleBanner.next}`) })}
        </div>
      ) : null}
      {out && <>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
          <OrganizationCount label={t("orgMembers.members")} value={out.members.length} />
          <OrganizationCount label={t("role.admin")} value={out.members.filter(m => m.orgRole === "admin").length} />
          <OrganizationCount label={t("orgMembers.suspended")} value={out.members.filter(m => m.status === "suspended").length} />
          <Button type="button" size="sm" variant="ghost" className="ml-auto" disabled={state === "loading" || roleWrites > 0} onClick={() => void load()}>
            <RotateCcw className="size-3.5" aria-hidden />{t("orgPeople.refreshMembers")}
          </Button>
        </div>
        <div className="flex flex-wrap gap-3">
          <PeopleSearch input={memberSearch} label={t("orgPeople.searchMembers")} hint={t("orgPeople.searchHint")} value={query} onChange={setQuery} />
          <select className={selectStyle} aria-label={t("orgMembers.organizationRole")} value={roleFilter} onChange={e => setRoleFilter(e.target.value)}>
            <option value="all">{t("orgPeople.allRoles")}</option>{roles.map(role => <option key={role} value={role}>{t(`role.${role}`)}</option>)}
          </select>
          <select className={selectStyle} aria-label={t("orgPeople.status")} value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
            <option value="all">{t("orgPeople.allStatuses")}</option><option value="active">{t("orgPeople.active")}</option><option value="suspended">{t("orgMembers.suspended")}</option>
          </select>
          <select className={selectStyle} aria-label={t("orgPeople.sortMembers")} value={sort} onChange={e => setSort(e.currentTarget.value)}>
            <option value="default">{t("orgPeople.original")}</option>
            <option value="name">{t("orgPeople.byName")}</option>
            <option value="recent">{t("orgPeople.recent")}</option>
            <option value="earliest">{t("orgPeople.earliest")}</option>
          </select>
          {currentUserId && <label className="flex items-center gap-2 text-13">
            <input type="checkbox" checked={selfOnly} onChange={e => setSelfOnly(e.currentTarget.checked)} />{t("orgPeople.thisAccount")}
          </label>}
          {(query || roleFilter !== "all" || statusFilter !== "all" || selfOnly || sort !== "default") && (
            <Button type="button" variant="ghost" size="sm" onClick={() => { setQuery(""); setRoleFilter("all"); setStatusFilter("all"); setSort("default"); setSelfOnly(false); memberSearch.current?.focus(); }}>
              {t("orgPeople.reset")}
            </Button>
          )}
        </div>
        {(query.trim() || roleFilter !== "all" || statusFilter !== "all" || selfOnly) && <p role="status" className="text-12 tabular-nums text-muted-foreground">
          {t("orgPeople.moreResults", { count: filteredMembers.length, total: out.members.length })}
        </p>}
        {creditFailed && <div role="status" className="flex flex-wrap items-center gap-2 text-12 text-muted-foreground">
          {t("orgPeople.creditUnavailable")}
          <Button type="button" size="sm" variant="outline" onClick={retryCredits}>{t("orgPeople.retryCredits")}</Button>
        </div>}
      </>}
      <StateShell
        state={state}
        emptyHint={t("orgMembers.thisOrganizationHasNoOtherMembers")}
        denial={{ layer: "organization", reason: t("orgMembers.memberListForbidden") }}
        depFailure={{ what: failureMessage !== null ? describeFailureFor(failureMessage, t("orgMembers.organizationUnavailable"), t("orgMembers.memberListForbidden"), t) : t("orgMembers.theMemberListIsTemporarilyUnavailable"), retry: load }}
      >
        <div className="overflow-x-auto rounded-xl border border-border bg-card">
        <div className={`hidden gap-4 border-b border-border bg-muted/30 px-5 py-3 text-12 text-muted-foreground xl:grid ${credits ? "grid-cols-[minmax(140px,1fr)_125px_70px_126px_150px_110px]" : "grid-cols-[minmax(160px,1fr)_140px_96px_135px]"}`} aria-hidden="true"><span>{t("orgMembers.members")}</span><span>{t("orgMembers.organizationRole")}</span><span>{t("orgPeople.status")}</span><span>{t("orgMembers.joined")}</span>{credits && <><span>{t("orgPeople.credits")}</span><span>{t("orgControlsRedesign.actions")}</span></>}</div>
        <ul ref={target} tabIndex={-1} aria-label={t("orgMembers.members")} className="flex flex-col divide-y divide-border focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring" data-testid="org-admin-member-list">
          {visibleRows.map((m) => (
            <li key={m.userId} className={`flex flex-wrap items-center gap-4 px-5 py-4 transition-colors duration-fast hover:bg-muted/20 xl:grid ${credits ? "xl:grid-cols-[minmax(140px,1fr)_125px_70px_126px_150px_110px]" : "xl:grid-cols-[minmax(160px,1fr)_140px_96px_135px]"}`} data-testid={`org-admin-member-${m.userId}`}>
              <div className="flex min-w-0 items-center gap-3"><Avatar initials={Array.from(m.displayName)[0] ?? ""} size="sm" />
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="break-words text-13 font-medium" data-testid={`org-admin-member-${m.userId}-name`}>
                    {m.displayName}
                    {m.userId === currentUserId && <Badge tone="outline" className="ml-2">{t("orgPeople.self")}</Badge>}
                  </span>
                  {m.displayName !== m.email && <span className="break-all text-12 text-muted-foreground">{m.email}</span>}
                </div>
              </div>
              {isAdmin && m.userId !== currentUserId ? (
                <OrgRolePicker orgId={orgId} userId={m.userId} name={m.displayName || m.email} current={m.orgRole} onChanged={handleOrgRoleChanged} onWriting={onWriting} />
              ) : (
                <Badge tone={m.orgRole === "admin" ? "primary" : "neutral"} className="ml-1 justify-self-start">
                  {t(`role.${m.orgRole}`)}
                </Badge>
              )}
              <span><Badge tone={m.status === "suspended" ? "outline" : "success"}>{m.status === "suspended" ? t("orgMembers.suspended") : t("orgPeople.active")}</Badge></span>
              {/* F15 复核：同上，加入日期在窄屏也让位——basis-full 独占一行，
                  sm 起再回到行尾 ml-auto 贴右对齐。 */}
              <span
                className="text-12 text-muted-foreground"
                data-testid={`org-admin-member-${m.userId}-joined`}
              >
                {new Date(m.joinedAt).toLocaleDateString(locale)} <span className="xl:hidden">{t("orgMembers.joined")}</span></span>
              {credits && <MemberCredits member={quotaById.get(m.userId)} orgId={orgId} />}
            </li>
          ))}
          {filteredMembers.length === 0 && <li className="p-8 text-center text-13 text-muted-foreground"><span>{t("orgPeople.noMatches")}</span><p className="mt-1">{t("orgPeople.tryClear")}</p></li>}
        </ul>
        </div>
        {pagination}
      </StateShell>
    </div>
  );
}

/* ═══════════════════════════════ 邀请（#363，仅 admin） ═══════════════════════════════ */

/** 与 `admin/member-invites-panel.tsx`（`/admin` 成员与配额屏的待处理邀请摘要）共用——
 *  邀请状态的文案单源，别在第二处再抄一份。 */
const INVITE_STATUS_KEYS = { pending: "orgMembers.pendingAcceptance", "awaiting-review": "invitation.needsResend", revoked: "orgMembers.revoked", used: "orgMembers.used", "send-failed": "orgMembers.sendFailed" } as const;
export const INVITE_STATUS_LABEL: Record<string, string> = Object.fromEntries(Object.entries(INVITE_STATUS_KEYS).map(([status, key]) => [status, translate("zh-CN", key)]));
export function inviteStatusLabel(status: string, t: Translator) {
  const key = Object.prototype.hasOwnProperty.call(INVITE_STATUS_KEYS, status) ? INVITE_STATUS_KEYS[status as keyof typeof INVITE_STATUS_KEYS] : undefined;
  return key ? t(key) : status;
}

/**
 * 邀请相关写操作的错误码 → 人话。撑开 `describeFailureFor` 覆盖不到的邀请专属语义
 * （错误码全部来自契约 `inviteOrgMember`/`resendOrgInvite`/`revokeOrgInvite`/
 * `reviewAdminInvite` 的 `err` 声明，不是这里发明的）。
 */
function describeInviteFailure(failure: unknown, t: Translator, locale: Locale = "zh-CN"): string {
  if (failure instanceof ApiError) {
    switch (failure.reasonCode) {
      case "INVITE_ALREADY_MEMBER":
        return t("orgMembers.thisEmailAlreadyBelongsToAnOrganizationMemberNo");
      case "INVITE_DUPLICATE":
        return t("orgMembers.thisEmailHasAnUnfinishedInvitationWithADifferent");
      case "QUOTA_EXHAUSTED":
        return t("orgMembers.theOrganizationHasNoMemberCapacityLeftNoInvitation");
      case "MAIL_UNAVAILABLE":
        return t("orgMembers.emailIsUnavailableTheInvitationIsRecordedAsSend");
      case "RATE_LIMITED":
        return t("orgMembers.resendLimit", { seconds: authContract.AUTH_POLICY.resendCooldownSeconds, count: authContract.AUTH_POLICY.resendDailyMax });
      case "INVITE_SELF_REVIEW_FORBIDDEN":
        return t("orgMembers.youCannotReviewYourOwnInvitationAnotherAdministratorMust");
      case "VERSION_CHANGED":
        return t("orgMembers.theInvitationChangedWasUsedOrWasRevokedThe");
      case "INVITE_NOT_FOUND":
        return t("orgMembers.theInvitationDoesNotExistOrIsUnavailableTo");
      case "PROJECT_ROLE_INSUFFICIENT":
        return t("orgMembers.onlyOrganizationAdministratorsCanPerformThisActionHTTP403");
      case "NO_ORG_MEMBERSHIP":
        return t("orgMembers.youAreNotAMemberOfThisOrganizationHTTP");
    }
    if (failure.status === 401) return t("orgMembers.yourSessionHasExpiredHTTP401SignInAgain");
    if (failure.status === 403) return t("orgMembers.youCannotPerformThisActionHTTP403");
    return describeFailure(failure, locale);
  }
  return describeFailure(failure, locale);
}

/**
 * 弹层单选——同 `top-bar.tsx` 的 `OrgSwitcher` 模式（#860 把裸原生 select 换掉的
 * 同一处置）：Button 触发 + role=listbox 弹层，外点/Escape 关闭。
 */
// export 供 shared-invite-links.tsx 复用——同一份弹层单选实现不许出现第二份副本。
export function PopoverSelect({
  value, options, onSelect, disabled, testid, ariaLabel, fallbackLabel, describedBy,
}: {
  value: string;
  options: ReadonlyArray<{ id: string; label: string }>;
  onSelect: (id: string) => void;
  disabled?: boolean;
  testid: string;
  ariaLabel: string;
  fallbackLabel?: string;
  describedBy?: string;
}) {
  const { t } = useI18n();
  const [open, setOpen] = React.useState(false);
  const currentLabel = options.find((o) => o.id === value)?.label ?? fallbackLabel ?? value;

  // Portalled, collision-aware content escapes the members table's scroll clipping.
  // aria-disabled preserves trigger focus while a role update is pending (#1930).
  return (
    <DropdownMenu open={open} onOpenChange={(next) => { if (!disabled || !next) setOpen(next); }} modal={false}>
      <DropdownMenuTrigger asChild>
        <Button
          type="button" size="xs" variant="outline" data-testid={testid}
          aria-disabled={disabled}
          aria-describedby={describedBy}
          aria-label={t("orgMembers.currentSelection", { label: ariaLabel, value: currentLabel })}
          onPointerDown={(event) => { if (disabled) event.preventDefault(); }}
          className={cn(
            "h-8 w-full justify-between gap-1 rounded-md pl-2.5 pr-2 text-12 font-normal",
            disabled && "cursor-not-allowed bg-disabled text-disabled-foreground",
          )}
        >
          <span className="truncate">{currentLabel}</span>
          <ChevronDown aria-hidden className="h-3 w-3 shrink-0 text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start" sideOffset={4} collisionPadding={8}
        aria-label={ariaLabel} data-testid={`${testid}-listbox`}
        className="max-h-[min(14rem,var(--radix-dropdown-menu-content-available-height))] min-w-40 w-[var(--radix-dropdown-menu-trigger-width)] overflow-y-auto"
      >
        <DropdownMenuRadioGroup value={value} onValueChange={(id) => { if (!disabled) onSelect(id); }}>
          {options.map((option) => (
            <DropdownMenuRadioItem
              key={option.id} value={option.id} data-testid={`${testid}-option-${option.id}`}
              className="text-12 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring transition-colors"
            >
              {option.label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** 一次性激活链接的展示载荷（invite-link-and-reads delta ①）。导出给
 *  `admin/member-invites-panel.tsx` 复用重发流程——不重新拼一份链接展示逻辑。 */
export type OneTimeLink = {
  readonly email: string;
  readonly url: string;
  /** invited = 新签发；resent = 重发（旧链接已作废）；approved = 双人复核批准后签发（D2 裁决 A）。 */
  readonly kind: "invited" | "resent" | "approved";
};

/**
 * 一次性激活链接展示块（coord-main 2026-08-11 裁决 A）。
 *
 * 四态：展示中（默认）/ 已复制反馈 / 复制失败降级（提示手动全选）/ 关闭后消失。
 * ⚠ 链接**只在这一次响应里存在**——刷新列表、重新进页都拿不回来（服务端列表恒不含
 *   token），所以文案必须把「只显示这一次」说死，关闭要二次意图（按钮文案本身承担）。
 */
export function OneTimeActivationLink({ link, onDismiss }: { link: OneTimeLink; onDismiss: () => void }) {
  const { t } = useI18n();
  const [copyState, setCopyState] = React.useState<"idle" | "copied" | "failed">("idle");
  const inputRef = React.useRef<HTMLInputElement>(null);

  async function copy() {
    try {
      await navigator.clipboard.writeText(link.url);
      setCopyState("copied");
      window.setTimeout(() => setCopyState((s) => (s === "copied" ? "idle" : s)), 2500);
    } catch {
      // 剪贴板权限被拒/非安全上下文：降级为选中文本，让用户手动 Cmd/Ctrl+C。
      setCopyState("failed");
      inputRef.current?.select();
    }
  }

  return (
    <div
      className="flex flex-col gap-2 rounded-lg border border-primary/40 bg-primary/5 p-3"
      data-testid="org-admin-invite-link-block"
      role="region"
      aria-label={t("orgMembers.oneTimeActivationLink")}
    >
      <p className="text-12 font-medium">
        {link.kind === "resent"
          ? t("orgMembers.resentLink", { email: link.email })
          : link.kind === "approved"
            ? t("orgMembers.approvedLink", { email: link.email })
            : t("orgMembers.inviteeLink", { email: link.email })}
      </p>
      <div className="flex items-center gap-1.5">
        <Input
          ref={inputRef}
          readOnly
          value={link.url}
          onFocus={(e) => e.currentTarget.select()}
          className="h-8 flex-1 font-mono text-11"
          aria-label={t("orgMembers.activationLinkShownOnlyOnce")}
          data-testid="org-admin-invite-link-url"
        />
        <Button type="button" size="xs" variant="primary" onClick={() => void copy()} data-testid="org-admin-invite-link-copy">
          <Copy aria-hidden className="h-3 w-3" />
          {copyState === "copied" ? t("orgMembers.copied") : t("orgMembers.copy")}
        </Button>
      </div>
      {copyState === "copied" && (
        <p role="status" className="text-10 text-success" data-testid="org-admin-invite-link-copied">
          {t("orgMembers.copiedToTheClipboardSendItToTheInvitee")}</p>
      )}
      {copyState === "failed" && (
        <p role="alert" className="text-10 text-destructive" data-testid="org-admin-invite-link-copy-failed">
          {t("orgMembers.automaticCopyingWasBlockedTheLinkIsSelectedPress")}</p>
      )}
      <p className="text-10 text-warning" data-testid="org-admin-invite-link-once-note">
        {t("orgMembers.thisLinkIsShownOnlyOnceCopyItAnd")}{link.kind === "resent" ? t("orgMembers.thePreviousLinkHasAlsoBeenRevoked") : ""}
        {t("orgMembers.closingRefreshingOrLeavingThisPagePermanentlyHidesThe")}</p>
      <div>
        <Button type="button" size="xs" variant="ghost" onClick={onDismiss} data-testid="org-admin-invite-link-dismiss">
          {t("orgMembers.iHaveSentItClose")}</Button>
      </div>
    </div>
  );
}

/**
 * issue #2615（裁决②：组织里没有团队概念）后，`inviteOrgMember` 契约的 `teamId` 字段
 * 仍然存在（后端 `org_memberships.team_id` 列没有被移除，这是人类的硬约束——本轮只去掉
 * 前端"选团队"这个动作，不改契约/schema），前端恒传空串（controller 把空串转 null，
 * 即"不分团队"）——不再让用户选，因为已经没有团队列表可选了。
 */
const NO_TEAM = "";

const orgRoleOptions = (t: Translator): ReadonlyArray<{ id: OrgRole; label: string }> => (
  AssignableOrgRole.options
).map((r) => ({ id: r, label: t(`role.${r}`) }));

// export 仅供 `tests/ui/org-admin-invite-form-novalidate.test.tsx` 机械钉 noValidate（两次复发的 bug），别在别处 import。
export function InviteMemberForm({
  orgId, onSucceeded, onFailed, onNotice, pendingEmails, onFind,
}: {
  orgId: string;
  onSucceeded: (text: string) => void;
  onFailed: (text: string) => void;
  /** Internal screen feedback remains translatable; legacy string callbacks stay compatible. */
  onNotice?: (notice: LocalizedNotice) => void;
  pendingEmails?: readonly string[];
  onFind?: (email: string) => void;
  /** Legacy API compatibility only. Individual tokens are delivered by email. */
  onLink?: (link: OneTimeLink) => void;
}) {
  const { t, locale } = useI18n();
  const [email, setEmail] = React.useState("");
  const orgRole = "consultant" as const;
  const [submitting, setSubmitting] = React.useState(false);
  const [fieldError, setFieldError] = React.useState<Feedback | null>(null);
  const emailRef = React.useRef<HTMLInputElement>(null);
  const existing = pendingEmails?.find(value => value.toLowerCase() === email.trim().toLowerCase());
  const [blurred, setBlurred] = React.useState(false);
  const restoreEmail = React.useRef(false);
  function validateEmail(value: string): Feedback | null {
    if (!value) return t => t("orgMembers.emailIsRequired");
    if (/[,，;；]/.test(value)) return t => t("orgPeople.oneAddress");
    if (!authContract.EmailAddress.safeParse(value).success) return t => t("orgMembers.invalidEmail", { email: value });
    return null;
  }
  const error = fieldError ?? (blurred && email.trim() ? validateEmail(email.trim()) : null);
  React.useEffect(() => {
    if (submitting) return;
    if (fieldError || (restoreEmail.current && document.activeElement === document.body)) emailRef.current?.focus();
    restoreEmail.current = false;
  }, [fieldError, submitting]);

  function report(tone: "success" | "error", text: Feedback) {
    if (onNotice) onNotice({ tone, text });
    else if (tone === "success") onSucceeded(text(t, locale));
    else onFailed(text(t, locale));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting || existing || fieldError) return;
    const trimmed = email.trim();
    const validation = validateEmail(trimmed);
    if (validation) {
      setFieldError(() => validation);
      return;
    }
    restoreEmail.current = e.currentTarget.contains(document.activeElement);
    setBlurred(false);
    setFieldError(null);
    setSubmitting(true);
    try {
      const out = await inviteOrgMember({ orgId, email: trimmed, orgRole, teamId: NO_TEAM });
      setEmail("");
      if (out.status === "send-failed") {
        report("error", (t) => t("orgMembers.emailIsUnavailableTheInvitationIsRecordedAsSend"));
      } else if (out.tokenIssued === false || out.quotaReserved === 0) {
        report("success", (t) => t("orgMembers.anIdenticalInvitationAlreadyExistsNoInvitationWasCreated"));
      } else {
        report("success", (t) => t("orgMembers.invitationCreatedTheActivationLinkIsValidFor7"));
      }
    } catch (err) {
      // delta ③：契约层的邮箱 400（`ZodBodyPipe` validation_failed，path = email）
      // 映射成能看懂的字段级文案，不掉进「操作失败（HTTP 400）」的兜底。
      if (contractFieldIssues(err)?.some((i) => i.path === "email")) {
        setFieldError(() => (t: Translator) => t("orgMembers.invalidEmailServer", { email: trimmed }));
      } else if (err instanceof ApiError && (err.reasonCode === "INVITE_ALREADY_MEMBER" || err.reasonCode === "INVITE_DUPLICATE")) {
        setFieldError(() => (t: Translator, locale?: Locale) => describeInviteFailure(err, t, locale));
      } else {
        report("error", (t, locale) => describeInviteFailure(err, t, locale));
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form
      className="flex flex-col gap-3 rounded-lg border border-border bg-panel p-3"
      onSubmit={handleSubmit}
      // noValidate：关掉浏览器原生 constraint validation（英文气泡），让本组件的中文预检
      // 与服务端 `err-invite-email` 结构化文案真正执行、真正可见。
      // ⚠ 这是 PR #896 修过又在重构中丢失而复发的 bug（独立复核第 4 条判 0）——
      //   有 `apps/web/tests/ui/org-admin-invite-form-novalidate.test.tsx` 机械钉住，别再删。
      noValidate
      data-testid="org-admin-invite-form"
    >
      <div className="flex flex-wrap items-start gap-2">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <Label htmlFor="org-admin-invite-email">{t("orgMembers.inviteeEmail")}</Label>
          <Input
            id="org-admin-invite-email"
            ref={emailRef}
            autoComplete="off"
            onBlur={() => setBlurred(true)}
            onPaste={event => {
              // Single-line inputs strip line breaks, which can silently join separate addresses.
              const lines = event.clipboardData.getData("text/plain").split(/\r\n?|\n/).map(line => line.trim()).filter(Boolean);
              if (lines.length < 2) return;
              event.preventDefault();
              setFieldError(() => (t: Translator) => t("orgPeople.oneAddress"));
            }}
            autoCapitalize="none"
            spellCheck={false}
            required
            aria-describedby={error ? "err-invite-email" : existing ? "pending-email" : undefined}
            type="email"
            value={email}
            onChange={(e) => {
              setEmail(e.currentTarget.value);
              setBlurred(false);
              if (fieldError) setFieldError(null);
            }}
            placeholder="name@example.com"
            disabled={submitting}
            data-testid="org-admin-invite-email"
            aria-invalid={error !== null}
          />
          {existing && !error && <div id="pending-email" role="status" className="flex flex-wrap items-center gap-1 text-12 text-warning">
            {t("orgPeople.pendingExists")}
            <Button variant="ghost" size="sm" type="button" onClick={() => onFind?.(existing)}>{t("orgPeople.viewExisting")}</Button>
          </div>}
          {error ? (
            <p role="alert" id="err-invite-email" data-testid="err-invite-email" className="break-all text-12 text-destructive">{error(t, locale)}</p>
          ) : null}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-12 text-muted-foreground">
          {t("invitation.ordinaryMemberNote")}</p>
        <Button
          type="submit"
          size="sm"
          variant="primary"
          disabled={submitting || Boolean(existing) || Boolean(error) || email.trim().length === 0}
          data-testid="org-admin-invite-submit"
        >
          <Send aria-hidden className="h-3.5 w-3.5" />
          {submitting ? t("orgMembers.inviting") : t("orgMembers.sendInvitation")}
        </Button>
      </div>
    </form>
  );
}

function InviteRow({
  orgId, invite, onChanged, onSucceeded, onFailed, deadline, onResent, canManage,
}: {
  orgId: string;
  invite: ListOrgInvitesOut["invites"][number];
  canManage: boolean;
  deadline: number;
  onResent: (seconds: number) => void;
  onChanged: () => void;
  onSucceeded: (text: Feedback) => void;
  onFailed: (text: Feedback) => void;
}) {
  const { t, locale } = useI18n();
  const [busy, setBusy] = React.useState(false);
  const { confirming: confirmingRevoke, setConfirming: setConfirmingRevoke, trigger, cancel, onKeyDown } = useRevokeConfirmation();

  // Store deadlines in the list so they survive filtering, but only re-render
  // visible rows that are actually cooling down.
  const [clock, setClock] = React.useState(Date.now);
  const cooldown = Math.max(0, Math.ceil((deadline - clock) / 1000));
  const coolingDown = cooldown > 0;
  React.useEffect(() => {
    if (!coolingDown) return;
    setClock(Date.now());
    const timer = window.setInterval(() => setClock(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [coolingDown, deadline]);
  const resendLabel = coolingDown ? t("orgPeople.cooldown", { seconds: cooldown }) : t("orgMembers.resend");
  const canResend = canManage && ["pending", "send-failed", "awaiting-review"].includes(invite.status);
  const canRevoke = canResend;

  async function run(action: () => Promise<Feedback>) {
    setBusy(true);
    try {
      const text = await action();
      onSucceeded(text);
      onChanged();
    } catch (err) {
      onFailed((t, locale) => describeInviteFailure(err, t, locale));
      if (err instanceof ApiError && (err.reasonCode === "VERSION_CHANGED" || err.reasonCode === "MAIL_UNAVAILABLE" || err.reasonCode === "INVITE_NOT_FOUND" || err.status === 403)) onChanged();
    } finally {
      setBusy(false);
      setConfirmingRevoke(false);
    }
  }

  return (
    <li onKeyDown={onKeyDown} className="flex flex-col gap-3 px-5 py-4" data-testid={`org-admin-invite-${invite.inviteId}`}>
      <div className="grid min-w-0 items-center gap-3 xl:grid-cols-[minmax(130px,1fr)_auto_minmax(90px,1fr)_auto_minmax(130px,auto)]">
        <span className="break-all text-13 font-medium">{invite.email}</span>
        <Badge tone={invite.status === "pending" ? "warning" : invite.status === "used" ? "primary" : invite.status === "revoked" ? "outline" : "danger"}>
          {inviteStatusLabel(invite.status, t)}
        </Badge>
        <span className="break-words text-12 text-muted-foreground">{t("orgMembers.invitedBy", { name: invite.invitedBy })}</span>
        <span className="text-12 text-muted-foreground" data-testid={`org-admin-invite-${invite.inviteId}-expires`}>
          <time dateTime={invite.expiresAt}>{new Date(invite.expiresAt).toLocaleString(locale, { dateStyle: "short", timeStyle: "short" })}</time> {t("orgMembers.expires")}</span>
        <div className="flex flex-wrap items-center gap-1.5">
          {canResend && !confirmingRevoke && (
            <Button
              type="button" size="xs" variant="ghost" disabled={busy || cooldown > 0}
              aria-label={`${resendLabel} ${invite.email}`}
              onClick={() =>
                run(async () => {
                  const out = await resendOrgInvite(orgId, invite.inviteId);
                  onResent(out.cooldownSec);
                  return (t) => t("orgMembers.invitationResent", { email: invite.email, seconds: out.cooldownSec });
                })
              }
              data-testid={`org-admin-invite-${invite.inviteId}-resend`}
            >
              <RotateCcw aria-hidden className="h-3 w-3" />
              {resendLabel}</Button>
          )}
          {canRevoke && !confirmingRevoke && (
            <Button
              type="button" size="xs" variant="ghost" disabled={busy}
              ref={trigger}
              aria-label={`${t("orgMembers.revoke")} ${invite.email}`}
              className="text-destructive"
              onClick={() => setConfirmingRevoke(true)}
              data-testid={`org-admin-invite-${invite.inviteId}-revoke`}
            >
              <Ban aria-hidden className="h-3 w-3" />
              {t("orgMembers.revoke")}</Button>
          )}
        </div>
      </div>

      {confirmingRevoke && (
        <div
          className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-destructive/30 bg-destructive/5 px-2.5 py-1.5"
          data-testid={`org-admin-invite-${invite.inviteId}-revoke-confirm`}
        >
          <div className="flex min-w-0 items-center gap-1.5 break-all text-12 text-destructive">
            <AlertTriangle aria-hidden className="h-3.5 w-3.5 shrink-0" />
            <span>{t("orgMembers.revokeTheInvitationTo")}{invite.email} {t("orgMembers.itsActivationLinkWillStopWorkingImmediatelyTheInvitee")}</span>
          </div>
          <div className="flex shrink-0 gap-1.5">
            <Button
              type="button" size="xs" variant="destructive" disabled={busy}
              onClick={() =>
                run(async () => {
                  await revokeOrgInvite(orgId, invite.inviteId);
                  return (t) => t("orgMembers.invitationRevoked", { email: invite.email });
                })
              }
              data-testid={`org-admin-invite-${invite.inviteId}-revoke-confirm-yes`}
            >
              {busy ? t("orgMembers.revoking") : t("orgMembers.confirmRevocation")}
            </Button>
            <Button
              type="button" size="xs" variant="ghost" disabled={busy}
              ref={cancel}
              onClick={() => setConfirmingRevoke(false)}
              data-testid={`org-admin-invite-${invite.inviteId}-revoke-confirm-no`}
            >
              {t("orgMembers.cancel")}</Button>
          </div>
        </div>
      )}
    </li>
  );
}

function InvitesTab({ orgId, isAdmin }: { orgId: string; isAdmin: boolean }) {
  // E-mail invitations no longer return bearer links. Keep only the shared
  // reveal in this tenant/user-scoped subtree, including across list refreshes.
  const [sharedLinkReveal, setSharedLinkReveal] = React.useState<SharedLinkReveal | null>(null);
  const { t, locale } = useI18n();
  const { session } = useSession();
  const [state, setState] = React.useState<UiState>("loading");
  const [failureMessage, setFailureMessage] = React.useState<unknown>(null);
  const [out, setOut] = React.useState<ListOrgInvitesOut | null>(null);
  const [banner, setBanner] = React.useState<LocalizedNotice | null>(null);
  const [inviteTab, setInviteTab] = React.useState("email");
  const [deadlines, setDeadlines] = React.useState<Record<string, number>>({});
  const startRead = useLatestRead();
  const load = React.useCallback(async () => {
    const isCurrent = startRead();
    setState("loading");
    setFailureMessage(null);
    try {
      const result = await listOrgInvites(orgId);
      if (!isCurrent()) return;
      setOut(result);
      setState(result.invites.length === 0 ? "empty" : "default");
    } catch (err) {
      if (!isCurrent()) return;
      setOut(null);
      if (err instanceof ApiError && (err.status === 403 || err.status === 401)) {
        setFailureMessage(err);
        setSharedLinkReveal(null);
        setBanner(null);
        setState("denied");
        return;
      }
      setFailureMessage(err);
      setState("dep-failed");
    }
  }, [orgId, startRead]);

  React.useEffect(() => {
    void load();
  }, [load]);

  React.useEffect(() => {
    if (!banner || banner.tone === "error") return;
    const t = setTimeout(() => setBanner(null), 8000);
    return () => clearTimeout(t);
  }, [banner]);

  const inviteSearch = React.useRef<HTMLInputElement>(null);
  const [inviteSort, setInviteSort] = React.useState("default");
  const [inviteQuery, setInviteQuery] = React.useState("");
  const [inviteStatus, setInviteStatus] = React.useState("all");
  const [mine, setMine] = React.useState(false);
  const matches = matchesPeople(inviteQuery);
  const needsAttention = (i: ListOrgInvitesOut["invites"][number]) => i.status === "send-failed" || i.status === "awaiting-review";
  const attentionCount = out?.invites.filter(needsAttention).length ?? 0;
  const filteredInvites = (out?.invites ?? []).filter(inv =>
    matches(inv.email, inv.invitedBy, inviteStatusLabel(inv.status, t)) &&
    (!mine || inv.invitedByUserId === session?.userId) &&
    (inviteStatus === "all" || inv.status === inviteStatus ||
      (inviteStatus === "attention" && needsAttention(inv))),
  );
  if (inviteSort === "latest") filteredInvites.sort((a, b) => Date.parse(b.expiresAt) - Date.parse(a.expiresAt));
  if (inviteSort === "expiry") filteredInvites.sort((a, b) => Date.parse(a.expiresAt) - Date.parse(b.expiresAt));
  const { target, visibleRows, pagination } = usePeoplePage(filteredInvites, [inviteQuery, inviteStatus, String(mine), inviteSort]);
  const canManage = isAdmin && state !== "denied";
  React.useEffect(() => {
    if (canManage && new URLSearchParams(window.location.search).get("compose") === "1") {
      document.getElementById("org-admin-invite-email")?.focus();
    }
  }, [canManage]);
  const view = canManage ? inviteTab : "email";
  return (
    <div className="flex flex-col gap-3 pt-3">
      {out && view === "email" && <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
        <OrganizationCount label={t("orgMembers.invitations")} value={out.invites.length} />
        <OrganizationCount label={t("orgMembers.pendingAcceptance")} value={out.invites.filter(i => i.status === "pending").length} />
        <OrganizationCount label={t("orgMembers.used")} value={out.invites.filter(i => i.status === "used").length} />
        {attentionCount > 0 && <Button type="button" size="sm" variant="outline" data-testid="invite-attention"
          aria-pressed={inviteStatus === "attention"}
          onClick={() => {
            setInviteStatus(inviteStatus === "attention" ? "all" : "attention");
            setInviteQuery("");
            setMine(false);
            inviteSearch.current?.focus();
          }}>
          <AlertTriangle aria-hidden className="size-4 text-warning" />
          {t("orgPeople.actionNeeded")} {attentionCount}
        </Button>}
        <Button type="button" size="sm" variant="ghost" className="ml-auto" disabled={state === "loading"} onClick={() => void load()}>
          <RotateCcw className="size-3.5" aria-hidden />{t("orgPeople.refreshInvites")}
        </Button>
      </div>}
      <Tabs value={view} onValueChange={setInviteTab}>
        {canManage && <TabsList className="flex w-full flex-wrap gap-2">
          <TabsTrigger value="email" onClick={()=>setInviteTab("email")}>{t("orgPeople.emailInvites")}</TabsTrigger>
          <TabsTrigger value="shared" onClick={()=>setInviteTab("shared")} data-testid="org-shared-tab">{t("orgSharedInvites.title")}</TabsTrigger>
        </TabsList>}
        <TabsContent forceMount hidden={view !== "email"} value="email" className={view === "email" ? "flex flex-col gap-4" : "hidden"}>
      {out && out.invites.length > 0 && <div className="flex flex-wrap items-center gap-3">
        <PeopleSearch input={inviteSearch} label={t("orgPeople.searchInvites")} hint={t("orgPeople.inviteHint")} value={inviteQuery} onChange={setInviteQuery} />
        <select className={selectStyle} aria-label={t("orgPeople.status")} value={inviteStatus} onChange={e => setInviteStatus(e.target.value)}>
          <option value="all">{t("orgPeople.allStatuses")}</option>
          <option value="attention">{t("orgPeople.actionNeeded")}</option>
          {Object.entries(INVITE_STATUS_KEYS).map(([status, key]) => <option key={status} value={status}>{t(key)}</option>)}
        </select>
        <select className={selectStyle} aria-label={t("orgPeople.sortInvites")} value={inviteSort} onChange={e => setInviteSort(e.currentTarget.value)}>
          <option value="default">{t("orgPeople.original")}</option>
          <option value="expiry">{t("orgPeople.soonest")}</option>
          <option value="latest">{t("orgPeople.lastExpiry")}</option>
        </select>
        {session?.userId && <label className="flex items-center gap-2 text-13">
          <input type="checkbox" checked={mine} onChange={e => setMine(e.target.checked)} />{t("orgPeople.mine")}
        </label>}
        {(inviteQuery || inviteStatus !== "all" || mine || inviteSort !== "default") && (
          <Button type="button" variant="ghost" size="sm" onClick={() => { setInviteQuery(""); setInviteStatus("all"); setMine(false); setInviteSort("default"); inviteSearch.current?.focus(); }}>
            {t("orgPeople.reset")}
          </Button>
        )}
      </div>}
      {out && (inviteQuery.trim() || inviteStatus !== "all" || mine) && (
        <p role="status" className="text-12 tabular-nums text-muted-foreground" data-testid="invite-matches">
          {t("orgPeople.bindingMatches", { count: filteredInvites.length })}
        </p>
      )}
      <p className="text-11 text-muted-foreground">
        {t("orgMembers.sentInvitationsAndTheirStatusOnlyOrganizationAdministratorsCan")}</p>

      {/* 表单跟随标签页同一权限判定：非 admin 会在下方 StateShell 看到真实 403 的无权限态，
          这里就不再渲染一个必然失败的表单（发起邀请后端仅 admin 可做）。 */}
      {canManage && (
        <InviteMemberForm
          orgId={orgId}
          pendingEmails={out?.invites.filter(i => i.status === "pending").map(i => i.email)}
          onFind={email => { setInviteQuery(email); setInviteStatus("pending"); setMine(false); inviteSearch.current?.focus(); }}
          onSucceeded={(text) => {
            setBanner({ tone: "success", text: () => text });
            void load();
          }}
          onFailed={(text) => setBanner({ tone: "error", text: () => text })}
          onNotice={(notice) => { setBanner(notice); void load(); }}
        />
      )}


      {banner ? (
        <div
          role={banner.tone === "error" ? "alert" : "status"}
          data-testid="org-admin-invite-banner"
          className={
            banner.tone === "success"
              ? "rounded-md border border-success/30 bg-success/10 px-3 py-2 text-11 text-success"
              : "rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-11 text-destructive"
          }
        >
          {banner.text(t, locale)}
          {banner.tone === "error" && <Button size="xs" variant="ghost" className="ml-2"
            onClick={() => { setBanner(null); document.getElementById("org-admin-invite-email")?.focus(); }}>
            {t("common.close")}
          </Button>}
        </div>
      ) : null}

      <StateShell
        state={state}
        emptyHint={t("orgMembers.noInvitationsHaveBeenSentYet")}
        depFailure={{ what: failureMessage !== null ? describeFailureFor(failureMessage, t("orgMembers.organizationUnavailable"), t("orgMembers.inviteListForbidden"), t) : t("orgMembers.theInvitationListIsTemporarilyUnavailable"), retry: load }}
        denial={{ layer: "organization", reason: t(failureMessage instanceof ApiError && failureMessage.status === 401 ? "common.http.auth" : "orgMembers.onlyOrganizationAdministratorsCanViewInvitationsYouAreNot") }}
      >
        <ul ref={target} tabIndex={-1} aria-label={t("orgMembers.invitations")} className="flex flex-col divide-y divide-border rounded-xl border border-border bg-card focus-visible:ring-2 focus-visible:ring-ring" data-testid="org-admin-invite-list">
          {visibleRows.map((inv) => (
            <InviteRow
              key={inv.inviteId}
              orgId={orgId}
              invite={inv}
              canManage={canManage}
              deadline={deadlines[inv.inviteId] ?? 0}
              onResent={seconds => {
                const now = Date.now();
                setDeadlines(previous => ({ ...previous, [inv.inviteId]: now + seconds * 1000 }));
              }}
              onChanged={() => void load()}
              onSucceeded={(text) => setBanner({ tone: "success", text })}
              onFailed={(text) => setBanner({ tone: "error", text })}
            />
          ))}
          {filteredInvites.length === 0 && <li className="p-8 text-center text-13 text-muted-foreground">{t("orgPeople.noMatches")}</li>}
        </ul>
        {pagination}
      </StateShell>
        </TabsContent>
        <TabsContent forceMount hidden={view !== "shared"} value="shared">
      {canManage && (
        <SharedInviteLinksSection
          orgId={orgId}
          currentUserId={session?.userId ?? null}
          reveal={sharedLinkReveal}
          onReveal={setSharedLinkReveal}
        />
      )}
        </TabsContent>
      </Tabs>
      {!isAdmin && state !== "denied" && (
        <p className="text-10 text-muted-foreground">{t("orgMembers.youAreNotAnOrganizationAdministratorIfContentAppears")}</p>
      )}
    </div>
  );
}

/* ═══════════════════════════════ 组织资料（#363，仅 admin） ═══════════════════════════════ */

const profileDescription = (value?: string | null) => value?.trim() ? value : "";
const DESCRIPTION_MAX = orgAdmin.operations.updateOrganization.in.shape.description.unwrap().maxLength!;
const avatarSchema = orgAdmin.operations.uploadOrgAvatar.in.shape;

/*
 * 组织头像的受鉴权拉取（原 useAuthedImageSrc）已提升到 `lib/use-authed-image-src.ts`
 * 共享——左上角组织菜单（`components/shell/org-menu.tsx`）也要拉同一类受鉴权图片，
 * 同一份实现不许出现第二份副本。理由与 D9 实测见该文件头注释。
 */

function OrgProfileTab({ orgId }: { orgId: string }) {
  const { t } = useI18n();
  const { updateOrgName } = useSession();
  const [state, setState] = React.useState<UiState>("loading");
  const [failureMessage, setFailureMessage] = React.useState<Feedback | null>(null);
  const [profile, setProfile] = React.useState<UpdateOrganizationOut | null>(null);
  const [name, setName] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [invalidFields, setInvalidFields] = React.useState<Record<string, Feedback>>({});
  const [saving, setSaving] = React.useState(false);
  const [saveError, setSaveError] = React.useState<Feedback | null>(null);
  const [avatarUploading, setAvatarUploading] = React.useState(false);
  const [avatarError, setAvatarError] = React.useState<Feedback | null>(null);
  const [avatarSavedNotice, setAvatarSavedNotice] = React.useState(false);
  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const nameRef = React.useRef<HTMLInputElement>(null);
  const descriptionRef = React.useRef<HTMLTextAreaElement>(null);
  const startWrite = useLatestRead();
  const writing = saving || avatarUploading;
  React.useEffect(() => {
    if (!avatarSavedNotice) return;
    const timeout = window.setTimeout(() => setAvatarSavedNotice(false), 2500);
    return () => window.clearTimeout(timeout);
  }, [avatarSavedNotice]);

  const startRead = useLatestRead();
  const load = React.useCallback(async () => {
    const isCurrent = startRead();
    setState("loading");
    setFailureMessage(null);
    try {
      // 无独立读端点，见本文件顶部注释：不带任何字段的 updateOrganization 是纯读。
      //
      // invite-link-and-reads delta ④ 之后，`resolveIdentity` 的 `org.avatarUrl` 已让
      // 全员读得到组织头像——但这条空补丁读**不退役**：本标签页是 admin 编辑器，还要
      // name/description（identity 那条只带头像），且它作为「刚上传完头像后的权威回读」
      // 不经过 session 缓存，恰好是缓存失效后的刷新路径。两条读路径服务两种角色，
      // 不是同一事实的第二份声明（URL 拼装的单一事实源在后端 avatarUrlFor）。
      const result = await updateOrganization({ orgId });
      if (!isCurrent()) return;
      setProfile(result);
      setName(result.name);
      setDescription(result.description ?? "");
      setState("default");
    } catch (err) {
      if (!isCurrent()) return;
      if (err instanceof ApiError && err.status === 403) {
        setState("denied");
        return;
      }
      setFailureMessage(() => (currentT: Translator) => describeFailureFor(err, currentT("orgProfile.notFound"), currentT("orgProfile.forbidden"), currentT));
      setState("dep-failed");
    }
  }, [orgId, startRead]);

  React.useEffect(() => {
    void load();
  }, [load]);

  const previewName = name.trim() || profile?.name || t("ui.organization");
  // Preserve formatting for any non-blank plain text. An empty description and spaces alone are equivalent.
  const draftDescription = profileDescription(description);
  const savedDescription = profileDescription(profile?.description);
  const dirty = profile !== null && (name.trim() !== profile.name || draftDescription !== savedDescription);
  const remaining = DESCRIPTION_MAX - description.length;
  function clearViolation(field: string) {
    setSaveError(null);
    if (state !== "default") setState("default");
    if (invalidFields[field]) setInvalidFields(previous => {
      const corrected = { ...previous };
      delete corrected[field];
      return corrected;
    });
  }

  React.useEffect(() => {
    if (!dirty || state === "denied") return;
    const warnBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener("beforeunload", warnBeforeUnload);
    return () => window.removeEventListener("beforeunload", warnBeforeUnload);
  }, [dirty, state]);

  function discard() {
    if (!profile || writing) return;
    setName(profile.name);
    setDescription(profile.description ?? "");
    setState("default");
    setInvalidFields({});
    setSaveError(null);
    nameRef.current?.focus();
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!profile || !dirty || writing) return;
    setSaveError(null);
    const trimmed = name.trim();
    // D4：只收当次真正违反的字段——不是无条件把两条校验文案都传给 StateShell，
    // 否则简介明明合规也会跟着弹出「简介不能超过 500 字」（实测：44/500 字也弹）。
    const violations: Record<string, Feedback> = {};
    if (trimmed.length === 0) violations.name = (currentT) => currentT("orgProfile.nameRequired");
    if (description.length > DESCRIPTION_MAX) violations.description = (currentT) => currentT("orgProfile.descriptionLimit", { max: DESCRIPTION_MAX });
    if (Object.keys(violations).length > 0) {
      setInvalidFields(violations);
      setState("invalid");
      (violations.name ? nameRef.current : descriptionRef.current)?.focus();
      return;
    }
    setSaving(true);
    setState("default");
    const isCurrent = startWrite();
    try {
      const out = await updateOrganization({
        orgId,
        ...(trimmed === profile.name ? {} : { name: trimmed }),
        ...(draftDescription === savedDescription ? {} : { description: draftDescription }),
      });
      if (!isCurrent()) return;
      setProfile(out);
      setName(out.name);
      setDescription(out.description ?? "");
      setState("success");
      // #728 D 类：改名成功后顶栏切换器要跟着刷新，不是等下一次整页 reload 才同步
      // （同一份 session-provider 机制：`updateDisplayName` 改自己姓名时的先例）。
      updateOrgName(orgId, out.name);
    } catch (err) {
      if (!isCurrent()) return;
      if (err instanceof ApiError && err.status === 403) {
        setState("denied");
        return;
      }
      // Retry the write from the retained draft. A fresh profile read would discard it.
      setSaveError(() => (currentT: Translator) => describeFailureFor(err, currentT("orgProfile.notFound"), currentT("orgProfile.forbidden"), currentT));
    } finally {
      setSaving(false);
    }
  }

  async function handleAvatarPick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.currentTarget.files?.[0];
    e.currentTarget.value = "";
    if (!file || writing) return;
    setAvatarError(null);
    setAvatarSavedNotice(false);
    if (!avatarSchema.sizeBytes.safeParse(file.size).success || !avatarSchema.contentType.safeParse(file.type).success) {
      setAvatarError(() => (currentT: Translator) => currentT("orgPeople.avatarInvalid"));
      return;
    }
    setAvatarUploading(true);
    const isCurrent = startWrite();
    try {
      const sessionToken = getStoredSessionToken();
      const uploaded = await uploadOrgAvatar({ orgId, file });
      if (!isCurrent() || getStoredSessionToken() !== sessionToken) return;
      const out = await updateOrganization({ orgId, avatarArtifactId: uploaded.orgAvatarArtifactId });
      if (!isCurrent()) return;
      // Preserve the text baseline: the avatar response can include edits from another admin.
      setProfile(previous => previous && { ...previous, avatarUrl: out.avatarUrl });
      // 左上角组织菜单也显示这张头像（2026-08-11 信息架构调整）——同下面 updateOrgName
      // 的道理：同一个事实两处显示，不许等整页 reload 才同步。
      invalidateOrgAvatar(orgId);
      // D5：图片本身要靠鉴权 fetch 异步拉回来才显示（见 `useAuthedImageSrc`），中间那段
      // 时间用户不该完全没反馈——补一条显式的成功提示，2.5s 后自动收起。
      setAvatarSavedNotice(true);
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 403) setState("denied");
        else if (err.reasonCode === "FILE_TOO_LARGE") setAvatarError(() => (currentT: Translator) => currentT("orgProfile.avatarTooLarge"));
        else if (err.reasonCode === "UNSUPPORTED_CONTENT_TYPE") setAvatarError(() => (currentT: Translator) => currentT("orgProfile.avatarType"));
        else setAvatarError(() => (currentT: Translator) => currentT("orgProfile.avatarFailed"));
      } else if (err instanceof DOMException && (err.name === "TimeoutError" || err.name === "AbortError")) {
        // 2026-08-11 devapp 实测：请求可能永远不返回（见 live-org-admin.ts 的硬超时）。
        // 超时必须给出明确反馈，不许停在「上传中…」。
        setAvatarError(() => (currentT: Translator) => currentT("orgProfile.avatarTimeout"));
      } else {
        setAvatarError(() => (currentT: Translator) => currentT("orgProfile.avatarFailed"));
      }
    } finally {
      setAvatarUploading(false);
    }
  }

  // ⚠ 2026-08-11 实测修复：原来写 `${apiBaseUrl()}${profile.avatarUrl}` 字符串拼接，
  //   会吃掉 `NEXT_PUBLIC_API_PATH_PREFIX`（fullstack e2e 的同源代理前缀）——
  //   avatar-file GET 打到没有前缀的路径上 404，头像在代理环境下永远显示回落态。
  //   `apiUrl()` 是本仓唯一的 URL 拼接规则（api-client.ts #654 注释），跟着它走。
  const avatarUrl = profile?.avatarUrl ? apiUrl(profile.avatarUrl) : null;
  const { src: avatarSrc } = useAuthedImageSrc(avatarUrl);

  return (
    <div className="flex flex-col gap-6">
      <StateShell
        state={state === "invalid" ? "default" : state}
        skeletonRows={4}
        depFailure={{ what: failureMessage ? failureMessage(t) : t("orgProfile.unavailable"), retry: load }}
        denial={{ layer: "organization", reason: t("orgProfile.denied") }}
        successMessage={t("state.saved")}
      >
        <div className="grid min-w-0 items-start gap-5 lg:grid-cols-[minmax(0,1.65fr)_minmax(16rem,1fr)]">
          <form className="flex flex-col gap-6 rounded-xl border border-border bg-card p-6" onSubmit={handleSave} noValidate aria-busy={writing} data-testid="org-admin-profile-form"
            onKeyDown={e => {
              if (e.defaultPrevented || e.nativeEvent.isComposing || e.keyCode === 229 || e.altKey || e.shiftKey ||
                !(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== "s") return;
              e.preventDefault();
              if (!e.repeat && dirty && !writing) e.currentTarget.requestSubmit();
            }}>
            <h2 className="border-b border-border pb-4 text-16 font-semibold">{t("orgPeople.basicSettings")}</h2>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="org-admin-name">{t("orgProfile.name")}</Label>
              <Input
                id="org-admin-name"
                ref={nameRef}
                required
                value={name}
                onBlur={e => {
                  if (!e.currentTarget.value.trim()) {
                    setInvalidFields(prev => ({ ...prev, name: currentT => currentT("orgProfile.nameRequired") }));
                  }
                }}
                disabled={saving}
                aria-describedby={invalidFields.name ? "org-name-error" : undefined}
                onChange={(e) => {
                  setName(e.currentTarget.value);
                  clearViolation("name");
                }}
                data-testid="org-admin-name-input"
                aria-invalid={Boolean(invalidFields.name)}
              />
              {invalidFields.name && (
                <p id="org-name-error" role="alert" data-testid="err-name" className="text-12 text-destructive">{invalidFields.name(t)}</p>
              )}
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="org-admin-description">{t("orgProfile.description")}</Label>
              <Textarea
                id="org-admin-description"
                ref={descriptionRef}
                value={description}
                aria-describedby={invalidFields.description ? "org-description-help org-description-error" : "org-description-help"}
                disabled={saving}
                maxLength={DESCRIPTION_MAX}
                onChange={(e) => {
                  setDescription(e.currentTarget.value);
                  clearViolation("description");
                }}
                data-testid="org-admin-description-input"
                aria-invalid={Boolean(invalidFields.description)}
              />
              {invalidFields.description && (
                <p id="org-description-error" role="alert" data-testid="err-description" className="text-12 text-destructive">{invalidFields.description(t)}</p>
              )}
              <p id="org-description-help" className="text-12 text-muted-foreground">
                {t("orgProfile.descriptionHelp", { count: description.length, max: DESCRIPTION_MAX })}
                {remaining >= 0 && remaining <= 50 && <span role="status" className="ml-2 font-medium tabular-nums text-foreground">
                  {t("orgProfile.remaining", { count: remaining })}
                </span>}
              </p>
            </div>

            {saveError && <p role="alert" className="break-words text-12 text-destructive">{saveError(t)}</p>}
            <div className="flex flex-wrap items-center justify-end gap-3 border-t border-border pt-5">
              {dirty && <>
                <span className="mr-auto text-12 text-muted-foreground">{t("orgPeople.dirty")}</span>
                <Button type="button" variant="outline" size="sm" disabled={writing} onClick={discard}>{t("orgPeople.discard")}</Button>
              </>}
              <Button
                type="submit"
                variant="primary"
                size="sm"
                disabled={writing || !dirty}
                aria-keyshortcuts="Control+s Meta+s"
                title={t("orgProfile.saveShortcut")}
                data-testid="org-admin-profile-save"
              >
                {saving ? t("common.saving") : t("common.save")}
              </Button>
            </div>
          </form>
          <aside className="flex min-w-0 flex-col gap-4">
          <div className="overflow-hidden rounded-xl border border-border bg-card">
            <h2 className="px-5 py-4 text-16 font-semibold">{t("orgPeople.preview")}</h2>
            <div className="h-24 bg-gradient-to-br from-success to-accent-foreground" aria-hidden />
          <div className="flex min-w-0 flex-col items-start gap-3 px-5 pb-5" data-testid="org-admin-avatar-block">
            {avatarSrc ? (
              // eslint-disable-next-line @next/next/no-img-element -- 组织头像来自后端 object store，非 Next 静态资源
              <img
                src={avatarSrc}
                alt={t("orgProfile.avatarAlt", { name: profile?.name ?? t("ui.organization") })}
                className="-mt-6 h-14 w-14 rounded-xl border-2 border-card object-cover"
                data-testid="org-admin-avatar-image"
              />
            ) : (
              <div className="-mt-5"><Avatar initials={Array.from(previewName)[0] ?? ""} size="lg" /></div>
            )}
            <div className="flex w-full min-w-0 flex-col gap-2">
              <h2 className="break-words text-16 font-semibold">{previewName}</h2>
              <p className="whitespace-pre-wrap break-words text-13 text-muted-foreground">{draftDescription || t("orgProfile.emptyPreview")}</p>
              <input
                ref={fileInputRef}
                type="file"
                accept={avatarSchema.contentType.options.join(",")}
                hidden
                disabled={writing}
                aria-label={t("orgProfile.changeAvatar")}
                onChange={handleAvatarPick}
                data-testid="org-admin-avatar-file-input"
              />
              <Button
                type="button"
                size="xs"
                variant="outline"
                disabled={writing}
                aria-describedby="org-avatar-help"
                onClick={() => fileInputRef.current?.click()}
                data-testid="org-admin-avatar-upload"
              >
                <Camera aria-hidden className="h-3 w-3" />
                {avatarUploading ? t("orgProfile.avatarUploading") : t("orgProfile.changeAvatar")}
              </Button>
              <p id="org-avatar-help" className="text-12 text-muted-foreground">{t("orgProfile.avatarHelp")}</p>
              {avatarSavedNotice && (
                <p role="status" data-testid="org-admin-avatar-saved" className="text-10 text-success">
                  {t(dirty ? "orgProfile.avatarSeparate" : "orgProfile.avatarSaved")}
                </p>
              )}
              {avatarError && (
                <p role="alert" data-testid="org-admin-avatar-error" className="text-10 text-destructive">
                  {avatarError(t)}
                </p>
              )}
            </div>
          </div>

          </div>
          <Button asChild variant="outline"><Link href="/org-admin/home-config">{t("adminNavigation.item.home-config")}<ArrowUpRight aria-hidden className="h-4 w-4"/></Link></Button>
          </aside>
        </div>
      </StateShell>
    </div>
  );
}
