/**
 * Desktop auto sign-in: the runtime owns the local account (secrets.json), so it signs in
 * itself and hands the issued session to the web UI through the login page's URL fragment.
 *
 * ⚠ Wire format is declared in ONE place -- `apps/web/lib/local-session-handoff.ts`
 * (`#wsx-local-session=<base64url(JSON LoginOut)>`); this file only produces it. The
 * round-trip test in `test/local-session.test.ts` decodes with the web parser so the two
 * cannot drift silently.
 */
export const LOCAL_SESSION_HASH_KEY = "wsx-local-session";

export async function signInLocal(apiUrl: string, login: { email: string; password: string }): Promise<unknown> {
  const res = await fetch(`${apiUrl}/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(login),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`local sign-in failed: HTTP ${res.status}`);
  const session = await res.json() as { sessionToken?: string; orgs?: string[] };
  if (typeof session.sessionToken !== "string" || !Array.isArray(session.orgs)) {
    throw new Error("local sign-in returned an invalid session");
  }

  // Cloud login can prefer a team workspace. Desktop local mode should open the account's own
  // personal-local organization, and the bearer session and URL handoff must agree on its id.
  const authorization = { authorization: `Bearer ${session.sessionToken}` };
  const local = await fetch(`${apiUrl}/identity/local-org`, {
    headers: authorization,
    signal: AbortSignal.timeout(10_000),
  });
  if (!local.ok) throw new Error(`local organization lookup failed: HTTP ${local.status}`);
  const { org } = await local.json() as { org?: { id?: string } };
  if (typeof org?.id !== "string" || !session.orgs.includes(org.id)) {
    throw new Error("local organization is missing from the session");
  }
  if (session.orgs[0] === org.id) return session;

  const switched = await fetch(`${apiUrl}/auth/switch-org`, {
    method: "POST",
    headers: { ...authorization, "content-type": "application/json" },
    body: JSON.stringify({ toOrgId: org.id }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!switched.ok) throw new Error(`local organization switch failed: HTTP ${switched.status}`);
  const { org: active } = await switched.json() as { org?: { id?: string } };
  if (active?.id !== org.id) throw new Error("the active session did not switch to the local organization");
  return { ...session, orgs: [org.id, ...session.orgs.filter((id) => id !== org.id)] };
}

export function localSessionUrl(webUrl: string, loginOut: unknown): string {
  const b64 = Buffer.from(JSON.stringify(loginOut), "utf8").toString("base64url");
  return `${webUrl}/login#${LOCAL_SESSION_HASH_KEY}=${b64}`;
}
