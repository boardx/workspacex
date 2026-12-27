/**
 * 通用项目邀请（#4788）——契约 `projectInvitation.operations.*` 的真实 API 薄封装。
 * 类型全部由契约推导，不重新声明；人话文案取自契约的 `PROJECT_INVITATION_REASON_TEXT` /
 * `PROJECT_INVITATION_SEND_ERROR_TEXT`，不在前端另抄一份。
 */
import { projectInvitation } from "@repo/contracts";
import type { z } from "zod";
import { ApiError, apiRequest } from "./api-client";
import type { Locale } from "./i18n/locale";
import { translate, type MessageKey } from "./i18n/messages";
import { whiteboardProjectBilingualZhCN } from "./i18n/namespaces/whiteboard-project-bilingual";

const ops = projectInvitation.operations;

export type InvitationListItem = z.infer<typeof projectInvitation.ProjectInvitationListItem>;
export type InvitationStatus = z.infer<typeof projectInvitation.ProjectInvitationStatus>;
export type InvitationSendError = z.infer<typeof projectInvitation.ProjectInvitationSendError>;
export type CreateEmailInvitationsOut = z.infer<typeof ops.createProjectInvitations.out>;
export type EmailInvitationResult = CreateEmailInvitationsOut["invitations"][number];
export type EmailInvitationOutcome = z.infer<typeof projectInvitation.CreateEmailInvitationOutcome>;
export type AidtOrgInvitationResult = z.infer<typeof ops.inviteAidtOrgMembers.out>["invitations"][number];
export type IssueInviteLinkOut = z.infer<typeof ops.issueProjectInviteLink.out>;
export type ListInvitationsOut = z.infer<typeof ops.listProjectInvitations.out>;
export type ResendInvitationOut = z.infer<typeof ops.resendProjectInvitation.out>;
export type RevokeInvitationOut = z.infer<typeof ops.revokeProjectInvitation.out>;
export type PreviewInvitationOut = z.infer<typeof ops.previewProjectInvitation.out>;
export type InvitationNextStep = NonNullable<PreviewInvitationOut["nextStep"]>;
export type AcceptInvitationOut = z.infer<typeof ops.acceptProjectInvitation.out>;
export type ActivateInvitationIn = z.infer<typeof ops.activateProjectInvitation.in>;
export type ActivateInvitationOut = z.infer<typeof ops.activateProjectInvitation.out>;

export const MAX_EMAILS_PER_REQUEST = projectInvitation.PROJECT_INVITATION_LIMITS.emailsPerRequest;
export const INVITATION_TTL_DAYS = projectInvitation.PROJECT_INVITATION_LIMITS.ttlDays;
export const RESEND_COOLDOWN_SECONDS = projectInvitation.PROJECT_INVITATION_LIMITS.resendCooldownSeconds;
export const MAX_SENDS_PER_INVITATION = projectInvitation.PROJECT_INVITATION_LIMITS.maxSendsPerInvitation;

/** 落地页查询参数名（邮件 / 链接里是 `/projects/join?invite=<token>`）——单一声明处。 */
export const PROJECT_INVITATION_TOKEN_PARAM = "invite";

export const INVITATION_STATUS_LABEL: Record<InvitationStatus, string> = {
  pending: whiteboardProjectBilingualZhCN["projBilingual.invitePending.status.pending"],
  accepted: whiteboardProjectBilingualZhCN["projBilingual.invitePending.status.accepted"],
  expired: whiteboardProjectBilingualZhCN["projBilingual.invitePending.status.expired"],
  revoked: whiteboardProjectBilingualZhCN["projBilingual.invitePending.status.revoked"],
};

export const EMAIL_OUTCOME_LABEL: Record<EmailInvitationOutcome, string> = {
  sent: whiteboardProjectBilingualZhCN["projBilingual.inviteEmail.outcome.sent"],
  send_failed: whiteboardProjectBilingualZhCN["projBilingual.inviteEmail.outcome.send_failed"],
  already_pending: whiteboardProjectBilingualZhCN["projBilingual.inviteEmail.outcome.already_pending"],
  already_member: whiteboardProjectBilingualZhCN["projBilingual.inviteEmail.outcome.already_member"],
  invalid_email: whiteboardProjectBilingualZhCN["projBilingual.inviteEmail.outcome.invalid_email"],
};

export function sendErrorText(code: InvitationSendError | null | undefined, locale: Locale = "zh-CN"): string | null {
  if (!code) return null;
  if (locale === "en") {
    const key = `projBilingual.invSendErr.${code}` as MessageKey;
    return translate(locale, key);
  }
  return projectInvitation.PROJECT_INVITATION_SEND_ERROR_TEXT[code] ?? translate(locale, "projBilingual.invitePending.noteSendFailed");
}

export function projectInvitationReasonText(
  code: keyof typeof projectInvitation.PROJECT_INVITATION_REASON_TEXT,
  locale: Locale = "zh-CN",
): string {
  if (locale === "en") {
    const key = `projBilingual.invReason.${code}` as MessageKey;
    return translate(locale, key);
  }
  return projectInvitation.PROJECT_INVITATION_REASON_TEXT[code];
}

/** 失败信封 → 人话。契约错误码走契约文案；其余按 HTTP 状态兜底。不回显原始码。 */
export function describeInvitationFailure(e: unknown, locale: Locale = "zh-CN"): string {
  if (e instanceof ApiError) {
    const code = e.reasonCode;
    const table: Readonly<Record<string, string>> = projectInvitation.PROJECT_INVITATION_REASON_TEXT;
    if (code && Object.prototype.hasOwnProperty.call(table, code)) {
      return projectInvitationReasonText(code as keyof typeof projectInvitation.PROJECT_INVITATION_REASON_TEXT, locale);
    }
    if (e.status === 401) return translate(locale, "projBilingual.collab.errSessionExpired");
    if (e.status === 429) {
      const raw = e.raw as { retryAfterSeconds?: unknown } | undefined;
      const s = raw && typeof raw.retryAfterSeconds === "number" ? raw.retryAfterSeconds : null;
      return s !== null
        ? translate(locale, "projBilingual.invReason.rateLimitedSeconds", { seconds: s })
        : translate(locale, "projBilingual.invReason.rateLimited");
    }
    if (e.status >= 500) return translate(locale, "projBilingual.invReason.serverError");
    return translate(locale, "projBilingual.invReason.requestFailed");
  }
  return translate(locale, "projBilingual.invReason.operationFailed");
}

function path(template: string, projectId: string, invitationId?: string): string {
  const p = template.replace(":projectId", encodeURIComponent(projectId));
  return invitationId === undefined ? p : p.replace(":invitationId", encodeURIComponent(invitationId));
}

export function createEmailInvitations(projectId: string, emails: string[]): Promise<CreateEmailInvitationsOut> {
  return apiRequest<CreateEmailInvitationsOut>(path(ops.createProjectInvitations.path, projectId), {
    method: "POST", body: { projectId, emails },
  });
}

export async function inviteAidtOrgMembers(projectId: string, userIds: string[]) {
  const op = ops.inviteAidtOrgMembers;
  const body = op.in.parse({ projectId, userIds });
  return op.out.parse(await apiRequest<unknown>(path(op.path, projectId), { method: op.method, body }));
}

export function issueInviteLink(projectId: string): Promise<IssueInviteLinkOut> {
  return apiRequest<IssueInviteLinkOut>(path(ops.issueProjectInviteLink.path, projectId), {
    method: "POST", body: { projectId },
  });
}

export function listInvitations(projectId: string): Promise<ListInvitationsOut> {
  return apiRequest<ListInvitationsOut>(path(ops.listProjectInvitations.path, projectId), { method: "GET" });
}

export function resendInvitation(projectId: string, invitationId: string): Promise<ResendInvitationOut> {
  return apiRequest<ResendInvitationOut>(path(ops.resendProjectInvitation.path, projectId, invitationId), {
    method: "POST", body: { projectId, invitationId },
  });
}

export function revokeInvitation(projectId: string, invitationId: string): Promise<RevokeInvitationOut> {
  return apiRequest<RevokeInvitationOut>(path(ops.revokeProjectInvitation.path, projectId, invitationId), {
    method: "POST", body: { projectId, invitationId },
  });
}

export function previewInvitation(token: string): Promise<PreviewInvitationOut> {
  return apiRequest<PreviewInvitationOut>(ops.previewProjectInvitation.path, { method: "POST", body: { token } });
}

export function acceptInvitation(token: string): Promise<AcceptInvitationOut> {
  return apiRequest<AcceptInvitationOut>(ops.acceptProjectInvitation.path, { method: "POST", body: { token } });
}

/** 到期时间的人话：「10月7日 14:30」。无效输入原样返回。 */
export function formatInviteDeadline(iso: string, locale: Locale = "zh-CN"): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const hhmm = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  if (locale === "en") {
    const monthDay = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" }).format(d);
    return `${monthDay}, ${hhmm}`;
  }
  return `${d.getMonth() + 1}月${d.getDate()}日 ${hhmm}`;
}

/** 文本框里的邮箱清单 → 去重（忽略大小写）后的数组。分隔符：空白、逗号、分号、顿号。 */
export function parseEmailList(text: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of text.split(/[\s,;，；、]+/)) {
    const e = raw.trim();
    if (!e) continue;
    const k = e.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(e);
  }
  return out;
}

/** 匿名调用：显式不带 bearer（避免旧会话头污染）。 */
export function activateInvitation(input: ActivateInvitationIn, entry?: "aidt"): Promise<ActivateInvitationOut> {
  return apiRequest<ActivateInvitationOut>(ops.activateProjectInvitation.path, {
    method: "POST", body: input, sessionToken: null, ...(entry ? { query: { entry } } : {}),
  });
}
