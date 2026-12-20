/**
 * AIDT Cloud Multi-User Team Collaboration, Invitation/Accept, Admin Member Editing,
 * and Cross-Member Live Data Sharing Engine.
 */

import type { CloudWorkshop } from "./cloud-aidt-store";

export type AidtMemberRole = "admin" | "member" | "viewer";
export type AidtShareMode = "team" | "link_read" | "link_edit";
export type AidtInvitationStatus = "pending" | "accepted" | "declined" | "revoked";

export interface AidtActorContext {
  readonly userId: string;
  readonly name: string;
  readonly email: string;
}

export interface AidtTeamMember {
  id: string;
  userId: string;
  name: string;
  email: string;
  role: AidtMemberRole;
  joinedAt: string;
  addedBy: string;
}

export interface AidtInvitation {
  id: string;
  token: string;
  inviteCode: string;
  workshopId: string;
  workshopTitle: string;
  teamName: string;
  email: string;
  name: string;
  role: AidtMemberRole;
  status: AidtInvitationStatus;
  invitedBy: string;
  invitedByName: string;
  createdAt: string;
  respondedAt: string | null;
}

export interface AidtSharePolicy {
  mode: AidtShareMode;
  shareCode: string;
  updatedAt: string;
  updatedBy: string;
}

export interface AidtCollabEvent {
  id: string;
  type:
    | "invite_sent"
    | "invite_accepted"
    | "invite_declined"
    | "invite_revoked"
    | "member_updated"
    | "member_removed"
    | "share_updated"
    | "data_updated";
  actorName: string;
  summary: string;
  timestamp: string;
}

export interface AidtWorkshopCollabRecord {
  workshopId: string;
  revision: number;
  members: AidtTeamMember[];
  invitations: AidtInvitation[];
  sharePolicy: AidtSharePolicy;
  activityFeed: AidtCollabEvent[];
}

export interface AidtCollabSnapshot {
  workshopId: string;
  workshopTitle: string;
  teamName: string;
  revision: number;
  myRole: AidtMemberRole | "none";
  canManageTeam: boolean;
  canEditData: boolean;
  members: AidtTeamMember[];
  invitations: AidtInvitation[];
  sharePolicy: AidtSharePolicy;
  activityFeed: AidtCollabEvent[];
}

export class AidtCollabError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const DEFAULT_ACTOR: AidtActorContext = {
  userId: "aidt-host-owner",
  name: "小组管理员",
  email: "owner@workspacex.local",
};

function randomCode(len: number): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let out = "";
  for (let i = 0; i < len; i += 1) {
    out += alphabet[Math.floor(Math.random() * alphabet.length)] ?? "A";
  }
  return out;
}

function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function syncWorkshopMembersString(ws: CloudWorkshop, members: readonly AidtTeamMember[]): void {
  const names = members.map((m) => m.name.trim()).filter(Boolean);
  ws.members = names.join("、");
}

export function resolveAidtActorFromHeaders(
  headers: Headers,
  fallback?: Partial<AidtActorContext>,
): AidtActorContext {
  const rawId = headers.get("x-aidt-actor-id")?.trim() || fallback?.userId?.trim() || "";
  const rawEmail = headers.get("x-aidt-actor-email")?.trim() || fallback?.email?.trim() || "";
  const rawName = headers.get("x-aidt-actor-name")?.trim() || fallback?.name?.trim() || "";

  if (!rawId && !rawEmail && !rawName) {
    return DEFAULT_ACTOR;
  }
  const email = rawEmail ? normalizeEmail(rawEmail) : `${rawId || "member"}@workspacex.local`;
  const userId = rawId || `user-${email}`;
  const name = rawName || email.split("@")[0] || "协作成员";
  return { userId, name, email };
}

class AidtCloudCollabService {
  private readonly records = new Map<string, AidtWorkshopCollabRecord>();

  private ensureRecord(ws: CloudWorkshop, actor: AidtActorContext): AidtWorkshopCollabRecord {
    let rec = this.records.get(ws.id);
    if (!rec) {
      const now = new Date().toISOString();
      const initialMembers: AidtTeamMember[] = [
        {
          id: `mem-${actor.userId}`,
          userId: actor.userId,
          name: actor.name,
          email: normalizeEmail(actor.email),
          role: "admin",
          joinedAt: ws.createdAt || now,
          addedBy: actor.name,
        },
      ];
      // Preserve any legacy plain-text member names already on the workshop
      const legacyNames = (ws.members || "")
        .split(/[,，、;；\n]+/)
        .map((s) => s.trim())
        .filter((s) => s.length > 0 && s !== actor.name);
      for (let i = 0; i < legacyNames.length; i += 1) {
        const legacyName = legacyNames[i]!;
        initialMembers.push({
          id: `mem-legacy-${i + 1}-${Date.now().toString(36)}`,
          userId: `legacy-${i + 1}`,
          name: legacyName,
          email: `member${i + 1}@team.local`,
          role: "member",
          joinedAt: ws.createdAt || now,
          addedBy: actor.name,
        });
      }
      rec = {
        workshopId: ws.id,
        revision: 1,
        members: initialMembers,
        invitations: [],
        sharePolicy: {
          mode: "team",
          shareCode: randomCode(8),
          updatedAt: now,
          updatedBy: actor.name,
        },
        activityFeed: [
          {
            id: `evt-init-${Date.now().toString(36)}`,
            type: "data_updated",
            actorName: actor.name,
            summary: `创建了工作坊「${ws.title}」并成为小组管理员`,
            timestamp: now,
          },
        ],
      };
      this.records.set(ws.id, rec);
      syncWorkshopMembersString(ws, rec.members);
    }
    return rec;
  }

  private resolveMember(
    rec: AidtWorkshopCollabRecord,
    actor: AidtActorContext,
  ): AidtTeamMember | undefined {
    const normEmail = normalizeEmail(actor.email);
    return rec.members.find(
      (m) => m.userId === actor.userId || normalizeEmail(m.email) === normEmail,
    );
  }

  private assertAdmin(rec: AidtWorkshopCollabRecord, actor: AidtActorContext): AidtTeamMember {
    const member = this.resolveMember(rec, actor);
    if (!member || member.role !== "admin") {
      throw new AidtCollabError(
        403,
        "ADMIN_REQUIRED",
        "仅 AIDT 小组管理员可执行邀请或成员编辑操作。",
      );
    }
    return member;
  }

  private pushEvent(
    rec: AidtWorkshopCollabRecord,
    type: AidtCollabEvent["type"],
    actorName: string,
    summary: string,
  ): void {
    rec.activityFeed.unshift({
      id: `evt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      type,
      actorName,
      summary,
      timestamp: new Date().toISOString(),
    });
    if (rec.activityFeed.length > 40) {
      rec.activityFeed.length = 40;
    }
    rec.revision += 1;
  }

  getSnapshot(ws: CloudWorkshop, actor: AidtActorContext): AidtCollabSnapshot {
    const rec = this.ensureRecord(ws, actor);
    const member = this.resolveMember(rec, actor);
    const myRole: AidtMemberRole | "none" = member?.role ?? "none";
    const canManageTeam = myRole === "admin";
    const canEditData =
      myRole === "admin" ||
      myRole === "member" ||
      rec.sharePolicy.mode === "link_edit";

    return {
      workshopId: ws.id,
      workshopTitle: ws.title,
      teamName: ws.teamName,
      revision: rec.revision,
      myRole,
      canManageTeam,
      canEditData,
      members: rec.members.map((m) => ({ ...m })),
      invitations: rec.invitations.map((inv) => ({ ...inv })),
      sharePolicy: { ...rec.sharePolicy },
      activityFeed: rec.activityFeed.slice(0, 20),
    };
  }

  sendInvitation(
    ws: CloudWorkshop,
    actor: AidtActorContext,
    input: { email: string; name?: string; role?: AidtMemberRole },
  ): { invitation: AidtInvitation; collab: AidtCollabSnapshot } {
    const rec = this.ensureRecord(ws, actor);
    this.assertAdmin(rec, actor);

    const email = normalizeEmail(input.email || "");
    if (!isValidEmail(email)) {
      throw new AidtCollabError(400, "INVALID_EMAIL", "请输入有效的队员邮箱地址。");
    }
    const role: AidtMemberRole =
      input.role === "admin" || input.role === "viewer" ? input.role : "member";
    const name = input.name?.trim() || email.split("@")[0] || "新队员";

    if (rec.members.some((m) => normalizeEmail(m.email) === email)) {
      throw new AidtCollabError(409, "ALREADY_MEMBER", "该邮箱已经是本小组成员。");
    }

    const existingPending = rec.invitations.find(
      (inv) => inv.status === "pending" && normalizeEmail(inv.email) === email,
    );
    if (existingPending) {
      existingPending.role = role;
      existingPending.name = name;
      existingPending.workshopTitle = ws.title;
      existingPending.teamName = ws.teamName;
      this.pushEvent(
        rec,
        "invite_sent",
        actor.name,
        `重新发送了给 ${name} (${email}) 的邀请（角色：${role}）`,
      );
      return { invitation: { ...existingPending }, collab: this.getSnapshot(ws, actor) };
    }

    const now = new Date().toISOString();
    const invitation: AidtInvitation = {
      id: `inv-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      token: `aidtinv_${Date.now().toString(36)}_${randomCode(10).toLowerCase()}`,
      inviteCode: randomCode(6),
      workshopId: ws.id,
      workshopTitle: ws.title,
      teamName: ws.teamName,
      email,
      name,
      role,
      status: "pending",
      invitedBy: actor.userId,
      invitedByName: actor.name,
      createdAt: now,
      respondedAt: null,
    };
    rec.invitations.unshift(invitation);
    this.pushEvent(
      rec,
      "invite_sent",
      actor.name,
      `邀请了 ${name} (${email}) 加入小组（邀请码 ${invitation.inviteCode}）`,
    );
    return { invitation: { ...invitation }, collab: this.getSnapshot(ws, actor) };
  }

  listMyInvitations(actor: AidtActorContext): AidtInvitation[] {
    const normEmail = normalizeEmail(actor.email);
    const out: AidtInvitation[] = [];
    for (const rec of this.records.values()) {
      for (const inv of rec.invitations) {
        if (inv.status === "pending" && normalizeEmail(inv.email) === normEmail) {
          out.push({ ...inv });
        }
      }
    }
    return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  findInvitationByTokenOrCode(tokenOrCode: string): {
    rec: AidtWorkshopCollabRecord;
    invitation: AidtInvitation;
  } | null {
    const q = tokenOrCode.trim();
    if (!q) return null;
    const upper = q.toUpperCase();
    for (const rec of this.records.values()) {
      const inv = rec.invitations.find(
        (item) => item.token === q || item.inviteCode.toUpperCase() === upper || item.id === q,
      );
      if (inv) return { rec, invitation: inv };
    }
    return null;
  }

  acceptInvitation(
    tokenOrCode: string,
    actor: AidtActorContext,
    getWorkshop: (id: string) => CloudWorkshop | null,
  ): { invitation: AidtInvitation; workshop: CloudWorkshop; collab: AidtCollabSnapshot } {
    const found = this.findInvitationByTokenOrCode(tokenOrCode);
    if (!found) {
      throw new AidtCollabError(404, "INVITATION_NOT_FOUND", "邀请链接或邀请码无效，请核对后重试。");
    }
    const { rec, invitation } = found;
    if (invitation.status === "revoked") {
      throw new AidtCollabError(410, "INVITATION_REVOKED", "该邀请已被小组管理员撤回。");
    }
    if (invitation.status === "declined") {
      throw new AidtCollabError(410, "INVITATION_DECLINED", "该邀请已被拒绝，请联系管理员重新邀请。");
    }
    const ws = getWorkshop(invitation.workshopId);
    if (!ws) {
      throw new AidtCollabError(404, "WORKSHOP_NOT_FOUND", "对应的 AIDT 工作坊已不存在。");
    }

    const existingMember = this.resolveMember(rec, actor);
    if (!existingMember) {
      rec.members.push({
        id: `mem-${actor.userId}-${Date.now().toString(36)}`,
        userId: actor.userId,
        name: actor.name || invitation.name,
        email: normalizeEmail(actor.email || invitation.email),
        role: invitation.role,
        joinedAt: new Date().toISOString(),
        addedBy: invitation.invitedByName,
      });
      syncWorkshopMembersString(ws, rec.members);
      ws.updatedAt = new Date().toISOString();
    }
    invitation.status = "accepted";
    invitation.respondedAt = new Date().toISOString();
    this.pushEvent(
      rec,
      "invite_accepted",
      actor.name,
      `${actor.name} 接受了邀请并加入小组（已同步全部工作坊数据）`,
    );

    return {
      invitation: { ...invitation },
      workshop: ws,
      collab: this.getSnapshot(ws, actor),
    };
  }

  declineInvitation(tokenOrCode: string, actor: AidtActorContext): AidtInvitation {
    const found = this.findInvitationByTokenOrCode(tokenOrCode);
    if (!found) {
      throw new AidtCollabError(404, "INVITATION_NOT_FOUND", "未找到该邀请记录。");
    }
    const { rec, invitation } = found;
    if (invitation.status !== "pending") {
      throw new AidtCollabError(409, "INVITATION_NOT_PENDING", "该邀请当前不可拒绝。");
    }
    invitation.status = "declined";
    invitation.respondedAt = new Date().toISOString();
    this.pushEvent(rec, "invite_declined", actor.name, `${actor.name} 拒绝了小组邀请`);
    return { ...invitation };
  }

  revokeInvitation(
    ws: CloudWorkshop,
    actor: AidtActorContext,
    invitationId: string,
  ): AidtCollabSnapshot {
    const rec = this.ensureRecord(ws, actor);
    this.assertAdmin(rec, actor);
    const inv = rec.invitations.find((i) => i.id === invitationId);
    if (!inv) {
      throw new AidtCollabError(404, "INVITATION_NOT_FOUND", "未找到待撤回的邀请。");
    }
    inv.status = "revoked";
    inv.respondedAt = new Date().toISOString();
    this.pushEvent(rec, "invite_revoked", actor.name, `撤回了发给 ${inv.name} (${inv.email}) 的邀请`);
    return this.getSnapshot(ws, actor);
  }

  updateMember(
    ws: CloudWorkshop,
    actor: AidtActorContext,
    memberId: string,
    patch: { name?: string; role?: AidtMemberRole },
  ): AidtCollabSnapshot {
    const rec = this.ensureRecord(ws, actor);
    this.assertAdmin(rec, actor);
    const target = rec.members.find((m) => m.id === memberId);
    if (!target) {
      throw new AidtCollabError(404, "MEMBER_NOT_FOUND", "未找到该小组成员。");
    }
    if (patch.role && target.role === "admin" && patch.role !== "admin") {
      const adminCount = rec.members.filter((m) => m.role === "admin").length;
      if (adminCount <= 1) {
        throw new AidtCollabError(
          400,
          "CANNOT_DEMOTE_LAST_ADMIN",
          "小组至少需要保留一位管理员，请先指定其他成员为管理员。",
        );
      }
    }
    const prevName = target.name;
    const prevRole = target.role;
    if (typeof patch.name === "string" && patch.name.trim()) {
      target.name = patch.name.trim();
    }
    if (patch.role === "admin" || patch.role === "member" || patch.role === "viewer") {
      target.role = patch.role;
    }
    syncWorkshopMembersString(ws, rec.members);
    ws.updatedAt = new Date().toISOString();
    this.pushEvent(
      rec,
      "member_updated",
      actor.name,
      `更新了组员「${prevName}」→ ${target.name}（角色：${prevRole} → ${target.role}）`,
    );
    return this.getSnapshot(ws, actor);
  }

  removeMember(
    ws: CloudWorkshop,
    actor: AidtActorContext,
    memberId: string,
  ): AidtCollabSnapshot {
    const rec = this.ensureRecord(ws, actor);
    this.assertAdmin(rec, actor);
    const idx = rec.members.findIndex((m) => m.id === memberId);
    if (idx < 0) {
      throw new AidtCollabError(404, "MEMBER_NOT_FOUND", "未找到该小组成员。");
    }
    const target = rec.members[idx]!;
    if (target.role === "admin") {
      const adminCount = rec.members.filter((m) => m.role === "admin").length;
      if (adminCount <= 1) {
        throw new AidtCollabError(
          400,
          "CANNOT_REMOVE_LAST_ADMIN",
          "不能移除小组最后一位管理员。",
        );
      }
    }
    rec.members.splice(idx, 1);
    syncWorkshopMembersString(ws, rec.members);
    ws.updatedAt = new Date().toISOString();
    this.pushEvent(rec, "member_removed", actor.name, `将 ${target.name} (${target.email}) 移出小组`);
    return this.getSnapshot(ws, actor);
  }

  updateSharePolicy(
    ws: CloudWorkshop,
    actor: AidtActorContext,
    input: { mode: AidtShareMode; rotateCode?: boolean },
  ): AidtCollabSnapshot {
    const rec = this.ensureRecord(ws, actor);
    this.assertAdmin(rec, actor);
    const mode: AidtShareMode =
      input.mode === "link_read" || input.mode === "link_edit" ? input.mode : "team";
    rec.sharePolicy = {
      mode,
      shareCode: input.rotateCode ? randomCode(8) : rec.sharePolicy.shareCode,
      updatedAt: new Date().toISOString(),
      updatedBy: actor.name,
    };
    const modeLabel =
      mode === "link_edit"
        ? "持链接可协同编辑"
        : mode === "link_read"
          ? "持链接可查看数据"
          : "仅小组成员可见";
    this.pushEvent(rec, "share_updated", actor.name, `将数据分享策略切换为「${modeLabel}」`);
    return this.getSnapshot(ws, actor);
  }

  accessByShareCode(
    shareCode: string,
    actor: AidtActorContext,
    getWorkshop: (id: string) => CloudWorkshop | null,
    autoJoin = false,
  ): {
    workshop: CloudWorkshop;
    collab: AidtCollabSnapshot;
    permission: "read" | "edit";
    joined: boolean;
  } {
    const code = shareCode.trim().toUpperCase();
    let matched: AidtWorkshopCollabRecord | null = null;
    for (const rec of this.records.values()) {
      if (rec.sharePolicy.shareCode.toUpperCase() === code) {
        matched = rec;
        break;
      }
    }
    if (!matched) {
      throw new AidtCollabError(404, "SHARE_LINK_NOT_FOUND", "分享链接已失效或不存在。");
    }
    const ws = getWorkshop(matched.workshopId);
    if (!ws) {
      throw new AidtCollabError(404, "WORKSHOP_NOT_FOUND", "对应的工作坊不存在。");
    }
    const existing = this.resolveMember(matched, actor);
    if (matched.sharePolicy.mode === "team" && !existing) {
      throw new AidtCollabError(
        403,
        "SHARE_LINK_DISABLED",
        "该工作坊当前设置为「仅小组成员可见」，请联系管理员发送邀请。",
      );
    }
    let joined = false;
    if (autoJoin && !existing && matched.sharePolicy.mode === "link_edit") {
      matched.members.push({
        id: `mem-${actor.userId}-${Date.now().toString(36)}`,
        userId: actor.userId,
        name: actor.name,
        email: normalizeEmail(actor.email),
        role: "member",
        joinedAt: new Date().toISOString(),
        addedBy: "分享链接加入",
      });
      syncWorkshopMembersString(ws, matched.members);
      this.pushEvent(matched, "invite_accepted", actor.name, `${actor.name} 通过协作分享链接加入小组`);
      joined = true;
    }
    const permission: "read" | "edit" =
      existing?.role === "admin" ||
      existing?.role === "member" ||
      matched.sharePolicy.mode === "link_edit"
        ? "edit"
        : "read";
    return {
      workshop: ws,
      collab: this.getSnapshot(ws, actor),
      permission,
      joined,
    };
  }

  recordDataUpdate(ws: CloudWorkshop, actor: AidtActorContext, summary: string): void {
    const rec = this.ensureRecord(ws, actor);
    this.pushEvent(rec, "data_updated", actor.name, summary);
  }

  resetForTests(): void {
    this.records.clear();
  }
}

const globalForAidtCollab = globalThis as unknown as {
  __wsxAidtCloudCollab?: AidtCloudCollabService;
};

export function getAidtCloudCollab(): AidtCloudCollabService {
  if (!globalForAidtCollab.__wsxAidtCloudCollab) {
    globalForAidtCollab.__wsxAidtCloudCollab = new AidtCloudCollabService();
  }
  return globalForAidtCollab.__wsxAidtCloudCollab;
}
