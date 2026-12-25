import type { ActivateInvitationOut } from "./live-project-invitations";

const VERIFY_KEY = "wsx:aidt:verification";
const LOGIN_KEY = "wsx:aidt:join-after-login";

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

// Only continue an explicit "Sign in and join" in this tab, never automatically
// accept a bare URL opened by an already authenticated user.
async function inviteFingerprint(token: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return Array.from(new Uint8Array(bytes)).join(".");
}

export async function rememberAidtJoin(token: string) {
  try {
    const fingerprint = await inviteFingerprint(token);
    sessionStorage.setItem(LOGIN_KEY, JSON.stringify({ fingerprint, expiresAt: Date.now() + 900_000 }));
  } catch { /* Without session storage, joining still works with confirmation. */ }
}

export async function takeAidtJoin(token: string): Promise<boolean> {
  try {
    const pending = JSON.parse(sessionStorage.getItem(LOGIN_KEY) ?? "null");
    if (!pending) return false;
    sessionStorage.removeItem(LOGIN_KEY);
    return pending.expiresAt > Date.now() && pending.fingerprint === await inviteFingerprint(token);
  } catch { return false; }
}
