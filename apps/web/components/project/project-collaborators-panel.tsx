"use client";
import * as React from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Avatar } from "@/components/ui/avatar";
import { Input } from "@/components/ui/input";
import { ProjectInviteCard } from "./project-invite-card";
import { SectionTitle } from "./parts";
import { ApiError } from "@/lib/api-client";
import { httpFailureText } from "@/lib/http-failure-text";
import { useOptionalSession } from "@/components/session/session-provider";
import { listOrgMembers } from "@/lib/live-org-admin";
import {
  listNonWorkshopMembers, addNonWorkshopMember, removeNonWorkshopMember,
  NON_WORKSHOP_MEMBER_ROLE_LABEL, NON_WORKSHOP_MEMBER_ROLES,
  type NonWorkshopMemberEntry, type NonWorkshopMemberRole,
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
export function ProjectCollaboratorsPanel({ projectId, readOnly = false }: { projectId: string; readOnly?: boolean }) {
  const session = useOptionalSession();
  const orgId = session?.session?.currentOrgId ?? null;
  const me = session?.session?.userId ?? null;

  const [members, setMembers] = React.useState<NonWorkshopMemberEntry[] | undefined>(undefined);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [orgRoster, setOrgRoster] = React.useState<Array<{ userId: string; displayName: string }>>([]);
  const [pickUser, setPickUser] = React.useState<string>("");
  const [pickRole, setPickRole] = React.useState<NonWorkshopMemberRole>("collaborator");
  const [busy, setBusy] = React.useState(false);
  const [actionError, setActionError] = React.useState<string | null>(null);

  const refresh = React.useCallback(async () => {
    setLoadError(null);
    try {
      const out = await listNonWorkshopMembers(projectId);
      setMembers(out.members);
    } catch (e) {
      setLoadError(describeFailure(e));
      setMembers(undefined);
    }
  }, [projectId]);

  React.useEffect(() => { void refresh(); }, [refresh]);

  const owners = (members ?? []).filter((m) => m.role === "owner");
  const lastOwnerId = owners.length === 1 ? owners[0]?.userId : undefined;
  const hasOwner = owners.length > 0;
  const iAmOwner = me !== null && (members ?? []).some((m) => m.userId === me && m.role === "owner");
  const canManage = !readOnly && members !== undefined && (iAmOwner || !hasOwner);

  React.useEffect(() => {
    if (!canManage || !orgId) return;
    let cancelled = false;
    listOrgMembers(orgId)
      .then((out) => { if (!cancelled) setOrgRoster(out.members.map((m) => ({ userId: m.userId, displayName: m.displayName }))); })
      .catch(() => { if (!cancelled) setOrgRoster([]); });
    return () => { cancelled = true; };
  }, [canManage, orgId]);

  async function run(action: () => Promise<unknown>) {
    if (readOnly) return;
    setBusy(true); setActionError(null);
    try {
      await action();
      await refresh();
    } catch (e) {
      setActionError(describeFailure(e));
    } finally {
      setBusy(false);
    }
  }

  const memberIds = new Set((members ?? []).map((m) => m.userId));
  const candidates = orgRoster.filter((m) => !memberIds.has(m.userId));
  const roleOptions = NON_WORKSHOP_MEMBER_ROLES.map((r) => ({ value: r, label: NON_WORKSHOP_MEMBER_ROLE_LABEL[r] }));

  const [search, setSearch] = React.useState("");
  const q = search.trim().toLowerCase();
  const visible = q === "" ? candidates : candidates.filter((c) => c.displayName.toLowerCase().includes(q));
  const nameTab = (
    <div className="flex flex-col gap-2">
      {candidates.length > SEARCH_THRESHOLD && (
        <Input value={search} onChange={(e) => setSearch(e.currentTarget.value)} placeholder="搜索组织成员…"
          aria-label="搜索组织成员" data-testid="project-invite-name-search" />
      )}
      {candidates.length > SEARCH_THRESHOLD && q !== "" && visible.length === 0 && (
        <p className="text-11 text-muted-foreground" data-testid="project-invite-name-nomatch">没有匹配的成员。</p>
      )}
      <div className="flex flex-wrap items-end gap-2" data-testid="project-collaborators-add">
              <label className="flex flex-col gap-1 text-11 text-muted-foreground">
                <span>从组织成员里指派</span>
                <Select
                  data-testid="project-collaborators-add-user"
                  value={pickUser}
                  onValueChange={setPickUser}
                  placeholder={candidates.length === 0 ? "组织里没有可指派的人" : "选择成员…"}
                  disabled={busy || candidates.length === 0}
                  options={visible.map((c) => ({ value: c.userId, label: c.displayName }))}
                />
              </label>
              <label className="flex flex-col gap-1 text-11 text-muted-foreground">
                <span>角色</span>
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
                  组织里暂时没有其他成员可指派；有新成员加入组织后就能在这里选到。
                </p>
              )}
              <Button size="sm" variant="primary" disabled={busy || pickUser === ""} data-testid="project-collaborators-add-submit"
                onClick={() => void run(async () => { await addNonWorkshopMember({ projectId, userId: pickUser, role: pickRole }); setPickUser(""); })}>
                加入
              </Button>
            </div>
    </div>
  );

  return (
    <section data-testid="project-collaborators-panel">
      <SectionTitle meta="项目只对名单上的人可见：负责人管理成员，协作者参与内容">协作者</SectionTitle>
      <Card>
        {loadError !== null ? (
          <p className="p-4 text-12 text-destructive" data-testid="project-collaborators-error">{loadError}</p>
        ) : members === undefined ? (
          <p className="p-4 text-12 text-muted-foreground" data-testid="project-collaborators-loading">读取协作者中…</p>
        ) : (
          <ul className="divide-y divide-border" data-testid="project-collaborators-list">
            {members.length === 0 && (
              <li className="px-3.5 py-3 text-12 text-muted-foreground" data-testid="project-collaborators-empty">
                还没有人。组织负责人 / 管理员可以指派第一位负责人。
              </li>
            )}
            {members.map((m) => (
              <li key={m.userId} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3.5 py-2.5" data-testid={`project-collaborator-${m.userId}`}>
                <Avatar initials={m.displayName.slice(0, 1)} size="sm" />
                <div className="min-w-[4.5rem] flex-1">
                  <div className="truncate text-12" title={m.userId}>
                    {m.displayName}
                    {m.userId === me && <span className="ml-1.5 text-11 text-muted-foreground">（你）</span>}
                  </div>
                </div>
                {canManage && m.userId !== lastOwnerId ? (
                  <Select
                    aria-label={`${m.displayName} 的项目角色（当前：${NON_WORKSHOP_MEMBER_ROLE_LABEL[m.role]}）`}
                    data-testid={`project-collaborator-role-${m.userId}`}
                    value={m.role}
                    disabled={busy}
                    onValueChange={(v) => void run(() => addNonWorkshopMember({ projectId, userId: m.userId, role: v as NonWorkshopMemberRole }))}
                    options={roleOptions}
                    className="min-w-[7rem]"
                  />
                ) : (
                  <Badge tone={m.role === "owner" ? "primary" : "outline"}>{NON_WORKSHOP_MEMBER_ROLE_LABEL[m.role]}</Badge>
                )}
                {canManage && m.userId !== lastOwnerId && (
                  <Button size="xs" variant="ghost" disabled={busy} aria-label={`将 ${m.displayName} 移出项目`} data-testid={`project-collaborator-remove-${m.userId}`}
                    onClick={() => void run(() => removeNonWorkshopMember(projectId, m.userId))}>
                    移出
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
      {canManage && <div className="mt-5"><ProjectInviteCard projectId={projectId} nameTab={nameTab} /></div>}
    </section>
  );
}

function describeFailure(e: unknown): string {
  if (e instanceof ApiError) {
    switch (e.reasonCode) {
      case "NO_PROJECT_ROLE": return "你不在这个容器的名单上，看不到协作者。";
      case "PROJECT_ROLE_INSUFFICIENT": return "只有负责人能指派或移出协作者。";
      case "ORG_ROLE_INSUFFICIENT": return "你不是这个容器的负责人；名单为空时只有组织负责人 / 管理员能指派第一位。";
      case "PROJECT_ARCHIVED": return "容器已归档，协作者名单只读。";
      case "AUTH_SERVICE_UNAVAILABLE": return "身份校验服务暂时不可用，请稍后重试。";
    }
    if (e.status === 400) return "这个容器不支持协作者名单（工作坊请用项目成员）。";
    if (e.status === 401) return "登录已失效，请重新登录。";
    return httpFailureText(e.status);
  }
  return e instanceof Error ? e.message : "操作失败，请稍后重试。";
}
