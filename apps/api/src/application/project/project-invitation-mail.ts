/**
 * Project invitation email body (Chinese, plain text -- `TransactionalMailTransport` currently only
 * accepts `subject` + `text`).
 *
 * Composed in the use-case layer before passing to the port (ports contain no business copy; see
 * `transactional-mail-ports.ts`). Accept link `${APP_PUBLIC_URL}/projects/join?invite=<token>`: uses
 * query param `invite` to stay distinct from workshop invite links' `t`, so the shared landing page
 * can route them without conflict.
 */

export interface InvitationMailInput {
  readonly aidt?: boolean;
  readonly projectName: string;
  readonly inviterName: string;
  readonly appPublicUrl: string;
  readonly token: string;
  readonly expiresAt: Date;
}

/** Strip control characters (especially newlines) -- the name enters the email subject and must not allow header injection. */
function singleLine(s: string): string {
  return s.replace(/[\u0000-\u001f\u007f]+/g, " ").trim();
}

export function buildInviteUrl(appPublicUrl: string, token: string): string {
  return `${appPublicUrl.replace(/\/+$/, "")}/projects/join?invite=${encodeURIComponent(token)}`;
}

/** Formatted as "YYYY-MM-DD HH:mm (Beijing Time)" in Chinese locale. Computed manually as UTC+8 without relying on runtime ICU / timezone config. */
export function formatBeijingTime(d: Date): string {
  const t = new Date(d.getTime() + 8 * 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${t.getUTCFullYear()}年${t.getUTCMonth() + 1}月${t.getUTCDate()}日 ${pad(t.getUTCHours())}:${pad(t.getUTCMinutes())}（北京时间）`;
}

export function buildInvitationMail(input: InvitationMailInput): { subject: string; text: string } {
  const project = singleLine(input.projectName);
  const inviter = singleLine(input.inviterName);
  const url = buildInviteUrl(input.appPublicUrl, input.token) + (input.aidt ? "&entry=aidt" : "");
  return {
    subject: `${inviter} 邀请你加入项目「${project}」`,
    text: [
      `${inviter} 邀请你加入 WorkSpaceX 项目「${project}」。`,
      "",
      "点击下面的链接接受邀请：",
      url,
      "",
      `这条邀请将在 ${formatBeijingTime(input.expiresAt)} 过期，并且只能用于收到这封邮件的邮箱。`,
      "如果你不认识邀请人，可以直接忽略这封邮件。",
    ].join("\n"),
  };
}

/** In-app notification copy for "added to project" (sent best-effort after `addNonWorkshopMember`). */
export function buildMemberAddedNotice(input: { projectName: string; inviterName: string; role: "owner" | "collaborator" }): {
  title: string;
  body: string;
} {
  const project = singleLine(input.projectName);
  const inviter = singleLine(input.inviterName);
  const roleText = input.role === "owner" ? "负责人" : "协作者";
  return {
    title: `你已被加入项目「${project}」`,
    body: `${inviter} 把你加入了项目「${project}」，你的身份是${roleText}。`,
  };
}
