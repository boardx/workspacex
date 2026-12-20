"use client";

import * as React from "react";
import {
  Check,
  Copy,
  Link2,
  MailPlus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  UserCheck,
  Users,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import type {
  AidtCollabSnapshot,
  AidtInvitation,
  AidtMemberRole,
  AidtShareMode,
} from "@/lib/aidt/aidt-cloud-collab";
import type { CloudWorkshopSummary } from "@/lib/aidt/cloud-aidt-store";

export interface AidtCollabActor {
  readonly userId: string;
  readonly name: string;
  readonly email: string;
}

export interface AidtTeamCollabDrawerProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly actor: AidtCollabActor;
  readonly isEn: boolean;
  readonly initialInviteToken?: string | null;
  readonly initialShareCode?: string | null;
  readonly onWorkshopDataChanged?: (workshopId?: string) => void;
  readonly onSummaryUpdate?: (info: { memberCount: number; pendingInviteCount: number }) => void;
}

function buildActorHeaders(actor: AidtCollabActor): Record<string, string> {
  return {
    "Content-Type": "application/json",
    "x-aidt-actor-id": actor.userId,
    "x-aidt-actor-email": actor.email,
    "x-aidt-actor-name": actor.name,
  };
}

function roleLabel(role: AidtMemberRole | "none", isEn: boolean): string {
  if (role === "admin") return isEn ? "Group Admin" : "小组管理员";
  if (role === "member") return isEn ? "Member" : "协作成员";
  if (role === "viewer") return isEn ? "Viewer" : "只读观察者";
  return isEn ? "Guest" : "访客";
}

export function AidtTeamCollabDrawer({
  open,
  onClose,
  actor,
  isEn,
  initialInviteToken,
  initialShareCode,
  onWorkshopDataChanged,
  onSummaryUpdate,
}: AidtTeamCollabDrawerProps): JSX.Element | null {
  const [tab, setTab] = React.useState<"members" | "invites" | "share">(
    initialInviteToken ? "invites" : initialShareCode ? "share" : "members",
  );
  const [workshops, setWorkshops] = React.useState<CloudWorkshopSummary[]>([]);
  const [selectedWorkshopId, setSelectedWorkshopId] = React.useState<string>("");
  const [collab, setCollab] = React.useState<AidtCollabSnapshot | null>(null);
  const [myInvites, setMyInvites] = React.useState<AidtInvitation[]>([]);
  const [loading, setLoading] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  // Invite form state
  const [inviteEmail, setInviteEmail] = React.useState("");
  const [inviteName, setInviteName] = React.useState("");
  const [inviteRole, setInviteRole] = React.useState<AidtMemberRole>("member");
  const [joinCodeInput, setJoinCodeInput] = React.useState(initialInviteToken ?? "");
  const [copiedKey, setCopiedKey] = React.useState<string | null>(null);

  // Inline member edit state
  const [editingMemberId, setEditingMemberId] = React.useState<string | null>(null);
  const [editName, setEditName] = React.useState("");
  const [editRole, setEditRole] = React.useState<AidtMemberRole>("member");

  const headers = React.useMemo(() => buildActorHeaders(actor), [actor]);

  const loadAll = React.useCallback(
    async (preferredWorkshopId?: string) => {
      setLoading(true);
      setErrorMsg(null);
      try {
        const [wsRes, myInvRes] = await Promise.all([
          fetch("/api/aidt-cloud/workshops", { headers, cache: "no-store" }),
          fetch("/api/aidt-cloud/invitations/mine", { headers, cache: "no-store" }),
        ]);
        const wsJson = (await wsRes.json().catch(() => ({}))) as {
          workshops?: CloudWorkshopSummary[];
          active?: { id?: string };
        };
        const myInvJson = (await myInvRes.json().catch(() => ({}))) as {
          invitations?: AidtInvitation[];
        };
        const list = Array.isArray(wsJson.workshops) ? wsJson.workshops : [];
        const pendingMine = Array.isArray(myInvJson.invitations) ? myInvJson.invitations : [];
        setWorkshops(list);
        setMyInvites(pendingMine);

        const targetId =
          preferredWorkshopId ||
          selectedWorkshopId ||
          wsJson.active?.id ||
          list[0]?.id ||
          "";
        if (targetId) {
          setSelectedWorkshopId(targetId);
          const collabRes = await fetch(
            `/api/aidt-cloud/workshops/${encodeURIComponent(targetId)}/collab`,
            { headers, cache: "no-store" },
          );
          const collabJson = (await collabRes.json().catch(() => ({}))) as {
            collab?: AidtCollabSnapshot;
          };
          if (collabJson.collab) {
            setCollab(collabJson.collab);
            onSummaryUpdate?.({
              memberCount: collabJson.collab.members.length,
              pendingInviteCount: pendingMine.length,
            });
          }
        }
      } catch {
        setErrorMsg(isEn ? "Failed to load team collaboration data." : "加载小组协作数据失败，请重试。");
      } finally {
        setLoading(false);
      }
    },
    [headers, isEn, onSummaryUpdate, selectedWorkshopId],
  );

  React.useEffect(() => {
    if (open) {
      void loadAll();
    }
  }, [open, loadAll]);

  React.useEffect(() => {
    if (initialInviteToken) {
      setJoinCodeInput(initialInviteToken);
      setTab("invites");
    } else if (initialShareCode) {
      setTab("share");
    }
  }, [initialInviteToken, initialShareCode]);

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Fallback ignored in headless environments
    }
    setCopiedKey(key);
    setNotice(isEn ? "Copied to clipboard." : "已复制到剪贴板，可直接发给队员。");
    window.setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800);
  };

  const handleSendInvite = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedWorkshopId || !inviteEmail.trim() || busy) return;
    setBusy(true);
    setErrorMsg(null);
    setNotice(null);
    try {
      const res = await fetch(
        `/api/aidt-cloud/workshops/${encodeURIComponent(selectedWorkshopId)}/invitations`,
        {
          method: "POST",
          headers,
          body: JSON.stringify({
            email: inviteEmail.trim(),
            name: inviteName.trim() || undefined,
            role: inviteRole,
          }),
        },
      );
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        invitation?: AidtInvitation;
        collab?: AidtCollabSnapshot;
      };
      if (!res.ok || !data.ok) {
        setErrorMsg(data.error || (isEn ? "Failed to send invite." : "发送邀请失败。"));
        return;
      }
      if (data.collab) setCollab(data.collab);
      setInviteEmail("");
      setInviteName("");
      setNotice(
        isEn
          ? `Invitation created (code ${data.invitation?.inviteCode ?? ""}).`
          : `邀请已发出！加入码：${data.invitation?.inviteCode ?? ""}，可复制链接发送给队员。`,
      );
    } finally {
      setBusy(false);
    }
  };

  const handleAcceptInvite = async (tokenOrCode: string) => {
    const clean = tokenOrCode.trim();
    if (!clean || busy) return;
    setBusy(true);
    setErrorMsg(null);
    setNotice(null);
    try {
      const res = await fetch(
        `/api/aidt-cloud/invitations/${encodeURIComponent(clean)}/accept`,
        {
          method: "POST",
          headers,
          body: JSON.stringify({
            userId: actor.userId,
            name: actor.name,
            email: actor.email,
          }),
        },
      );
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        workshop?: { id: string; title: string };
        collab?: AidtCollabSnapshot;
      };
      if (!res.ok || !data.ok) {
        setErrorMsg(data.error || (isEn ? "Unable to accept invitation." : "接受邀请失败。"));
        return;
      }
      setJoinCodeInput("");
      if (data.collab) setCollab(data.collab);
      if (data.workshop?.id) {
        setSelectedWorkshopId(data.workshop.id);
      }
      setNotice(
        isEn
          ? `Joined "${data.workshop?.title ?? "Workshop"}" and synced team data!`
          : `已成功接受邀请并加入「${data.workshop?.title ?? "工作坊"}」，全部共享数据已同步！`,
      );
      await loadAll(data.workshop?.id);
      onWorkshopDataChanged?.(data.workshop?.id);
      setTab("members");
    } finally {
      setBusy(false);
    }
  };

  const handleDeclineInvite = async (tokenOrCode: string) => {
    if (busy) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch(
        `/api/aidt-cloud/invitations/${encodeURIComponent(tokenOrCode)}/decline`,
        { method: "POST", headers, body: JSON.stringify({}) },
      );
      if (res.ok) {
        setNotice(isEn ? "Invitation declined." : "已拒绝该邀请。");
        await loadAll();
      }
    } finally {
      setBusy(false);
    }
  };

  const handleRevokeInvite = async (invitationId: string) => {
    if (!selectedWorkshopId || busy) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch(
        `/api/aidt-cloud/workshops/${encodeURIComponent(selectedWorkshopId)}/invitations/${encodeURIComponent(invitationId)}`,
        { method: "DELETE", headers },
      );
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        collab?: AidtCollabSnapshot;
      };
      if (!res.ok || !data.ok) {
        setErrorMsg(data.error || (isEn ? "Failed to revoke invitation." : "撤回邀请失败。"));
        return;
      }
      if (data.collab) setCollab(data.collab);
      setNotice(isEn ? "Invitation revoked." : "已撤回该邀请。");
    } finally {
      setBusy(false);
    }
  };

  const handleSaveMemberEdit = async (memberId: string) => {
    if (!selectedWorkshopId || busy) return;
    setBusy(true);
    setErrorMsg(null);
    setNotice(null);
    try {
      const res = await fetch(
        `/api/aidt-cloud/workshops/${encodeURIComponent(selectedWorkshopId)}/members/${encodeURIComponent(memberId)}`,
        {
          method: "PATCH",
          headers,
          body: JSON.stringify({ name: editName.trim(), role: editRole }),
        },
      );
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        collab?: AidtCollabSnapshot;
      };
      if (!res.ok || !data.ok) {
        setErrorMsg(data.error || (isEn ? "Failed to update member." : "更新组员失败。"));
        return;
      }
      if (data.collab) setCollab(data.collab);
      setEditingMemberId(null);
      setNotice(isEn ? "Member updated." : "组员信息与权限已更新。");
      onWorkshopDataChanged?.(selectedWorkshopId);
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveMember = async (memberId: string) => {
    if (!selectedWorkshopId || busy) return;
    setBusy(true);
    setErrorMsg(null);
    setNotice(null);
    try {
      const res = await fetch(
        `/api/aidt-cloud/workshops/${encodeURIComponent(selectedWorkshopId)}/members/${encodeURIComponent(memberId)}`,
        { method: "DELETE", headers },
      );
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        collab?: AidtCollabSnapshot;
      };
      if (!res.ok || !data.ok) {
        setErrorMsg(data.error || (isEn ? "Failed to remove member." : "移除组员失败。"));
        return;
      }
      if (data.collab) setCollab(data.collab);
      setNotice(isEn ? "Member removed from team." : "已将该组员移出小组。");
      onWorkshopDataChanged?.(selectedWorkshopId);
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateShareMode = async (mode: AidtShareMode, rotateCode = false) => {
    if (!selectedWorkshopId || busy) return;
    setBusy(true);
    setErrorMsg(null);
    setNotice(null);
    try {
      const res = await fetch(
        `/api/aidt-cloud/workshops/${encodeURIComponent(selectedWorkshopId)}/share`,
        {
          method: "PATCH",
          headers,
          body: JSON.stringify({ mode, rotateCode }),
        },
      );
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        collab?: AidtCollabSnapshot;
      };
      if (!res.ok || !data.ok) {
        setErrorMsg(data.error || (isEn ? "Failed to update share settings." : "更新分享设置失败。"));
        return;
      }
      if (data.collab) setCollab(data.collab);
      setNotice(isEn ? "Data sharing settings updated." : "数据分享权限已更新，链接即时生效。");
    } finally {
      setBusy(false);
    }
  };

  const handleJoinByShareCode = async (code: string) => {
    if (!code.trim() || busy) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch(
        `/api/aidt-cloud/share/${encodeURIComponent(code.trim())}?join=1`,
        { headers, cache: "no-store" },
      );
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        workshop?: { id: string; title: string };
        collab?: AidtCollabSnapshot;
      };
      if (!res.ok || !data.ok) {
        setErrorMsg(data.error || (isEn ? "Unable to open shared workshop." : "无法打开该共享链接。"));
        return;
      }
      if (data.collab) setCollab(data.collab);
      if (data.workshop?.id) setSelectedWorkshopId(data.workshop.id);
      setNotice(
        isEn
          ? `Loaded shared workshop "${data.workshop?.title ?? ""}".`
          : `已加载共享工作坊「${data.workshop?.title ?? ""}」的最新云端数据！`,
      );
      onWorkshopDataChanged?.(data.workshop?.id);
    } finally {
      setBusy(false);
    }
  };

  if (!open) return null;

  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const shareUrl = collab?.sharePolicy.shareCode
    ? `${origin}/aidt?share=${encodeURIComponent(collab.sharePolicy.shareCode)}`
    : "";

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isEn ? "AIDT Team Collaboration & Data Sharing" : "AIDT 小组协作与数据分享"}
      data-testid="aidt-team-collab-drawer"
      className="fixed inset-0 z-50 flex justify-end bg-foreground/20 backdrop-blur-[1px]"
    >
      <div className="flex h-full w-full max-w-[460px] flex-col border-l border-border bg-card shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <div className="flex items-center gap-2">
            <Users aria-hidden className="h-4 w-4 text-primary" />
            <h2 className="text-14 font-semibold text-foreground">
              {isEn ? "AIDT Team & Data Sharing" : "AIDT 小组协作与数据分享"}
            </h2>
            {collab ? (
              <Badge tone={collab.canManageTeam ? "primary" : "neutral"}>
                {roleLabel(collab.myRole, isEn)}
              </Badge>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            data-testid="aidt-collab-close-btn"
            className="rounded-control p-1 text-muted-foreground transition-colors duration-fast hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Workshop selector + refresh */}
        <div className="flex items-center gap-2 border-b border-border bg-muted/30 px-4 py-2">
          <select
            aria-label={isEn ? "Select workshop" : "选择工作坊"}
            data-testid="aidt-collab-workshop-select"
            value={selectedWorkshopId}
            onChange={(e) => void loadAll(e.target.value)}
            className="min-w-0 flex-1 rounded-control border border-border bg-background px-2.5 py-1.5 text-12 text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {workshops.map((w) => (
              <option key={w.id} value={w.id}>
                {w.title}（{w.teamName}）
              </option>
            ))}
          </select>
          <Button
            type="button"
            size="xs"
            variant="outline"
            disabled={loading}
            data-testid="aidt-collab-refresh-btn"
            onClick={() => void loadAll(selectedWorkshopId)}
          >
            <RefreshCw aria-hidden className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          </Button>
        </div>

        {/* Deep-link share banner if opened via ?share=CODE */}
        {initialShareCode ? (
          <div className="flex items-center justify-between gap-2 border-b border-border bg-primary/5 px-4 py-2 text-12">
            <span className="text-foreground">
              {isEn
                ? `Shared link detected (${initialShareCode})`
                : `检测到工作坊分享码：${initialShareCode}`}
            </span>
            <Button
              type="button"
              size="xs"
              variant="primary"
              disabled={busy}
              data-testid="aidt-open-shared-link-btn"
              onClick={() => void handleJoinByShareCode(initialShareCode)}
            >
              {isEn ? "Open Shared Data" : "打开共享数据"}
            </Button>
          </div>
        ) : null}

        {/* Tabs */}
        <div className="grid grid-cols-3 gap-1 border-b border-border px-4 py-2">
          {(
            [
              {
                id: "members" as const,
                label: isEn
                  ? `Members (${collab?.members.length ?? 0})`
                  : `小组成员 (${collab?.members.length ?? 0})`,
              },
              {
                id: "invites" as const,
                label: isEn
                  ? `Invites${myInvites.length > 0 ? ` (${myInvites.length})` : ""}`
                  : `邀请与接受${myInvites.length > 0 ? ` (${myInvites.length})` : ""}`,
              },
              {
                id: "share" as const,
                label: isEn ? "Share & Sync" : "数据分享",
              },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              data-testid={`aidt-collab-tab-${item.id}`}
              onClick={() => setTab(item.id)}
              className={`rounded-control px-2 py-1.5 text-12 font-medium transition-colors duration-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                tab === item.id
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {/* Status banners */}
        {notice ? (
          <div
            role="status"
            data-testid="aidt-collab-notice"
            className="mx-4 mt-3 rounded-control border border-primary/30 bg-primary/5 px-3 py-2 text-12 text-foreground"
          >
            {notice}
          </div>
        ) : null}
        {errorMsg ? (
          <div
            role="alert"
            data-testid="aidt-collab-error"
            className="mx-4 mt-3 rounded-control border border-destructive/40 bg-destructive/10 px-3 py-2 text-12 text-destructive"
          >
            {errorMsg}
          </div>
        ) : null}

        {/* Body */}
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-3">
          {tab === "members" ? (
            <div className="space-y-2.5" data-testid="aidt-collab-members-panel">
              <div className="flex items-center justify-between">
                <span className="text-12 font-medium text-muted-foreground">
                  {collab?.canManageTeam
                    ? isEn
                      ? "As Group Admin, you can edit names, roles, or remove members."
                      : "你是小组管理员，可直接编辑组员姓名、调整角色或移除成员。"
                    : isEn
                      ? "Current team roster (contact Group Admin to modify roles)."
                      : "当前小组成员列表（仅小组管理员可编辑成员权限）。"}
                </span>
              </div>

              {(collab?.members ?? []).map((member) => {
                const isEditing = editingMemberId === member.id;
                return (
                  <div
                    key={member.id}
                    data-testid={`aidt-member-row-${member.id}`}
                    className="rounded-card border border-border bg-background p-3"
                  >
                    {isEditing ? (
                      <div className="space-y-2">
                        <div className="grid grid-cols-2 gap-2">
                          <input
                            type="text"
                            value={editName}
                            onChange={(e) => setEditName(e.target.value)}
                            data-testid="aidt-edit-member-name-input"
                            placeholder={isEn ? "Member name" : "组员姓名"}
                            className="rounded-control border border-border bg-card px-2.5 py-1.5 text-12 text-foreground"
                          />
                          <select
                            value={editRole}
                            onChange={(e) => setEditRole(e.target.value as AidtMemberRole)}
                            data-testid="aidt-edit-member-role-select"
                            className="rounded-control border border-border bg-card px-2.5 py-1.5 text-12 text-foreground"
                          >
                            <option value="admin">{roleLabel("admin", isEn)}</option>
                            <option value="member">{roleLabel("member", isEn)}</option>
                            <option value="viewer">{roleLabel("viewer", isEn)}</option>
                          </select>
                        </div>
                        <div className="flex justify-end gap-2">
                          <Button
                            type="button"
                            size="xs"
                            variant="ghost"
                            onClick={() => setEditingMemberId(null)}
                          >
                            {isEn ? "Cancel" : "取消"}
                          </Button>
                          <Button
                            type="button"
                            size="xs"
                            variant="primary"
                            disabled={busy}
                            data-testid="aidt-save-member-edit-btn"
                            onClick={() => void handleSaveMemberEdit(member.id)}
                          >
                            {isEn ? "Save" : "保存修改"}
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate text-13 font-medium text-foreground">
                              {member.name}
                            </span>
                            <Badge tone={member.role === "admin" ? "primary" : "neutral"}>
                              {roleLabel(member.role, isEn)}
                            </Badge>
                          </div>
                          <p className="truncate text-11 text-muted-foreground">{member.email}</p>
                        </div>
                        {collab?.canManageTeam ? (
                          <div className="flex shrink-0 items-center gap-1">
                            <Button
                              type="button"
                              size="xs"
                              variant="outline"
                              data-testid={`aidt-edit-member-btn-${member.id}`}
                              onClick={() => {
                                setEditingMemberId(member.id);
                                setEditName(member.name);
                                setEditRole(member.role);
                              }}
                            >
                              {isEn ? "Edit" : "编辑"}
                            </Button>
                            <Button
                              type="button"
                              size="xs"
                              variant="ghost"
                              disabled={busy}
                              data-testid={`aidt-remove-member-btn-${member.id}`}
                              onClick={() => void handleRemoveMember(member.id)}
                            >
                              <Trash2 className="h-3.5 w-3.5 text-destructive" />
                            </Button>
                          </div>
                        ) : null}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : null}

          {tab === "invites" ? (
            <div className="space-y-4" data-testid="aidt-collab-invites-panel">
              {/* Incoming pending invitations for current user */}
              {myInvites.length > 0 ? (
                <div className="space-y-2 rounded-card border border-primary/30 bg-primary/5 p-3">
                  <div className="flex items-center gap-1.5 text-12 font-semibold text-foreground">
                    <UserCheck className="h-4 w-4 text-primary" />
                    <span>
                      {isEn
                        ? `Pending Invitations for You (${myInvites.length})`
                        : `发给你的待接受邀请 (${myInvites.length})`}
                    </span>
                  </div>
                  {myInvites.map((inv) => (
                    <div
                      key={inv.id}
                      data-testid={`aidt-my-invite-${inv.inviteCode}`}
                      className="flex items-center justify-between gap-2 rounded-control border border-border bg-card p-2.5"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-12 font-medium text-foreground">
                          {inv.workshopTitle} · {inv.teamName}
                        </p>
                        <p className="text-11 text-muted-foreground">
                          {isEn
                            ? `Invited by ${inv.invitedByName} as ${roleLabel(inv.role, true)}`
                            : `${inv.invitedByName} 邀请你以「${roleLabel(inv.role, false)}」加入`}
                        </p>
                      </div>
                      <div className="flex shrink-0 gap-1">
                        <Button
                          type="button"
                          size="xs"
                          variant="primary"
                          disabled={busy}
                          data-testid={`aidt-accept-invite-btn-${inv.inviteCode}`}
                          onClick={() => void handleAcceptInvite(inv.token)}
                        >
                          {isEn ? "Accept" : "接受"}
                        </Button>
                        <Button
                          type="button"
                          size="xs"
                          variant="ghost"
                          disabled={busy}
                          data-testid={`aidt-decline-invite-btn-${inv.inviteCode}`}
                          onClick={() => void handleDeclineInvite(inv.token)}
                        >
                          {isEn ? "Decline" : "拒绝"}
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              ) : null}

              {/* Join by Invite Code / Token */}
              <div className="space-y-2 rounded-card border border-border bg-background p-3">
                <p className="text-12 font-semibold text-foreground">
                  {isEn ? "Accept by Invite Code or Token" : "输入 6 位邀请码 / 邀请令牌接受加入"}
                </p>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={joinCodeInput}
                    onChange={(e) => setJoinCodeInput(e.target.value)}
                    data-testid="aidt-join-code-input"
                    placeholder={isEn ? "Enter 6-char code or token…" : "输入 6 位加入码或邀请令牌…"}
                    className="min-w-0 flex-1 rounded-control border border-border bg-card px-2.5 py-1.5 text-12 text-foreground"
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="primary"
                    disabled={busy || !joinCodeInput.trim()}
                    data-testid="aidt-join-code-accept-btn"
                    onClick={() => void handleAcceptInvite(joinCodeInput)}
                  >
                    {isEn ? "Accept & Sync" : "接受并同步"}
                  </Button>
                </div>
              </div>

              {/* Admin Send New Invitation */}
              {collab?.canManageTeam ? (
                <form
                  onSubmit={(e) => void handleSendInvite(e)}
                  className="space-y-2.5 rounded-card border border-border bg-background p-3"
                >
                  <div className="flex items-center gap-1.5 text-12 font-semibold text-foreground">
                    <MailPlus className="h-4 w-4 text-primary" />
                    <span>{isEn ? "Invite a Teammate" : "邀请新队员加入小组"}</span>
                  </div>
                  <input
                    type="email"
                    required
                    value={inviteEmail}
                    onChange={(e) => setInviteEmail(e.target.value)}
                    data-testid="aidt-invite-email-input"
                    placeholder={isEn ? "Teammate email (e.g. bob@team.com)" : "队员邮箱（例如 bob@team.com）"}
                    className="w-full rounded-control border border-border bg-card px-2.5 py-1.5 text-12 text-foreground"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={inviteName}
                      onChange={(e) => setInviteName(e.target.value)}
                      data-testid="aidt-invite-name-input"
                      placeholder={isEn ? "Name (optional)" : "队员姓名（可选）"}
                      className="rounded-control border border-border bg-card px-2.5 py-1.5 text-12 text-foreground"
                    />
                    <select
                      value={inviteRole}
                      onChange={(e) => setInviteRole(e.target.value as AidtMemberRole)}
                      data-testid="aidt-invite-role-select"
                      className="rounded-control border border-border bg-card px-2.5 py-1.5 text-12 text-foreground"
                    >
                      <option value="member">{roleLabel("member", isEn)}</option>
                      <option value="admin">{roleLabel("admin", isEn)}</option>
                      <option value="viewer">{roleLabel("viewer", isEn)}</option>
                    </select>
                  </div>
                  <Button
                    type="submit"
                    size="sm"
                    variant="primary"
                    disabled={busy || !inviteEmail.trim()}
                    data-testid="aidt-send-invite-btn"
                    className="w-full"
                  >
                    {isEn ? "Send Invitation & Generate Code" : "发送邀请并生成加入链接"}
                  </Button>
                </form>
              ) : null}

              {/* Sent Invitations History */}
              {(collab?.invitations ?? []).length > 0 ? (
                <div className="space-y-2">
                  <p className="text-11 font-medium text-muted-foreground">
                    {isEn ? "Sent Invitations" : "已发出的邀请"}
                  </p>
                  {(collab?.invitations ?? []).map((inv) => {
                    const invUrl = `${origin}/aidt?invite=${encodeURIComponent(inv.token)}`;
                    return (
                      <div
                        key={inv.id}
                        data-testid={`aidt-sent-invite-${inv.inviteCode}`}
                        className="flex items-center justify-between gap-2 rounded-control border border-border bg-background p-2.5"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate text-12 font-medium text-foreground">
                              {inv.name}
                            </span>
                            <Badge tone={inv.status === "accepted" ? "primary" : "neutral"}>
                              {inv.status === "pending"
                                ? isEn
                                  ? "Pending"
                                  : "待接受"
                                : inv.status === "accepted"
                                  ? isEn
                                    ? "Accepted"
                                    : "已接受"
                                  : inv.status === "revoked"
                                    ? isEn
                                      ? "Revoked"
                                      : "已撤回"
                                    : isEn
                                      ? "Declined"
                                      : "已拒绝"}
                            </Badge>
                          </div>
                          <p className="truncate text-11 text-muted-foreground">
                            {inv.email} · {isEn ? "Code" : "加入码"}: {inv.inviteCode}
                          </p>
                        </div>
                        {inv.status === "pending" ? (
                          <div className="flex shrink-0 gap-1">
                            <Button
                              type="button"
                              size="xs"
                              variant="outline"
                              onClick={() => void handleCopy(inv.id, invUrl)}
                            >
                              {copiedKey === inv.id ? (
                                <Check className="h-3.5 w-3.5" />
                              ) : (
                                <Copy className="h-3.5 w-3.5" />
                              )}
                            </Button>
                            {collab?.canManageTeam ? (
                              <Button
                                type="button"
                                size="xs"
                                variant="ghost"
                                disabled={busy}
                                data-testid={`aidt-revoke-invite-btn-${inv.inviteCode}`}
                                onClick={() => void handleRevokeInvite(inv.id)}
                              >
                                <Trash2 className="h-3.5 w-3.5 text-destructive" />
                              </Button>
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              ) : null}
            </div>
          ) : null}

          {tab === "share" ? (
            <div className="space-y-4" data-testid="aidt-collab-share-panel">
              <div className="space-y-2.5 rounded-card border border-border bg-background p-3">
                <div className="flex items-center gap-1.5 text-12 font-semibold text-foreground">
                  <Link2 className="h-4 w-4 text-primary" />
                  <span>{isEn ? "Cross-Member Cloud Data Sharing" : "跨队员云端数据分享"}</span>
                </div>
                <p className="text-11 text-muted-foreground">
                  {isEn
                    ? "All workshop steps, interviews, personas, prototypes, and reports sync automatically on the cloud."
                    : "工作坊 6 步数据、访谈记录、用户画像、原型与最终报告均实时保存在云端，队员加入或打开分享链接即可即时查看/协同。"}
                </p>

                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { id: "team" as const, label: isEn ? "Team Only" : "仅小组成员" },
                      { id: "link_read" as const, label: isEn ? "Link View" : "持链接查看" },
                      { id: "link_edit" as const, label: isEn ? "Link Edit" : "持链接协同" },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={!collab?.canManageTeam || busy}
                      data-testid={`aidt-share-mode-${opt.id}`}
                      onClick={() => void handleUpdateShareMode(opt.id)}
                      className={`rounded-control border px-2 py-1.5 text-11 font-medium transition-colors duration-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                        collab?.sharePolicy.mode === opt.id
                          ? "border-primary bg-primary/10 text-primary"
                          : "border-border bg-card text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                {shareUrl ? (
                  <div className="flex items-center gap-2 pt-1">
                    <input
                      type="text"
                      readOnly
                      value={shareUrl}
                      data-testid="aidt-share-url-input"
                      className="min-w-0 flex-1 rounded-control border border-border bg-card px-2.5 py-1.5 text-11 text-muted-foreground"
                    />
                    <Button
                      type="button"
                      size="xs"
                      variant="primary"
                      data-testid="aidt-copy-share-url-btn"
                      onClick={() => void handleCopy("share-url", shareUrl)}
                    >
                      {copiedKey === "share-url" ? (
                        <Check className="h-3.5 w-3.5" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      <span className="ml-1">{isEn ? "Copy" : "复制链接"}</span>
                    </Button>
                  </div>
                ) : null}
              </div>

              {/* Activity Feed */}
              <div className="space-y-2">
                <div className="flex items-center gap-1.5 text-12 font-semibold text-foreground">
                  <ShieldCheck className="h-4 w-4 text-primary" />
                  <span>
                    {isEn
                      ? `Live Collaboration Activity (rev.${collab?.revision ?? 1})`
                      : `实时协作与数据同步动态（版本 v${collab?.revision ?? 1}）`}
                  </span>
                </div>
                <div className="space-y-1.5" data-testid="aidt-collab-activity-feed">
                  {(collab?.activityFeed ?? []).map((evt) => (
                    <div
                      key={evt.id}
                      className="rounded-control border border-border-subtle bg-background px-3 py-2 text-11"
                    >
                      <span className="font-medium text-foreground">{evt.actorName}</span>{" "}
                      <span className="text-muted-foreground">{evt.summary}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
