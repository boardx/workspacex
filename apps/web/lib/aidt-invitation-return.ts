import type { ActivateInvitationOut } from "./live-project-invitations";

const VERIFY_KEY = "wsx:aidt:verification";

// A verification email may open a new tab in this browser. Never persist the link,
// credentials, email or an arbitrary redirect URL. Normal authentication still applies.
export function rememberAidtVerification({ userId, orgId, projectId }: ActivateInvitationOut) {
  try {
    localStorage.setItem(VERIFY_KEY, JSON.stringify({ userId, orgId, projectId, expiresAt: Date.now() + 86_400_000 }));
  } catch { /* The verification screen also has an explicit sign-in link. */ }
}

export function takeAidtVerification(session: { userId: string; orgs: string[] }): string | undefined {
  try {
    const pending = JSON.parse(localStorage.getItem(VERIFY_KEY) ?? "null");
    if (!pending) return;
    if (pending.expiresAt <= Date.now()) { localStorage.removeItem(VERIFY_KEY); return; }
    if (pending.userId !== session.userId || pending.orgId !== session.orgs[0]) return;
    localStorage.removeItem(VERIFY_KEY);
    if (typeof pending.projectId === "string" && /^[a-zA-Z0-9_-]+$/.test(pending.projectId)) {
      return "/aidt/" + encodeURIComponent(pending.projectId);
    }
  } catch { /* Storage is optional. */ }
}
