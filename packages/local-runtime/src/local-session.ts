/**
 * Desktop auto sign-in: the runtime owns the local account (secrets.json), so it signs in
 * itself and hands the issued session to the desktop UI.
 *
 * ⚠ Wire format is declared in ONE place -- `apps/web/lib/local-session-handoff.ts`
 * (`#wsx-local-session=<base64url(JSON LoginOut)>`); this file only produces it. The
 * round-trip test in `test/local-session.test.ts` decodes with the web parser so the two
 * cannot drift silently.
 */
export const LOCAL_SESSION_HASH_KEY = "wsx-local-session";

export interface SignInLocalOptions {
  /**
   * D-PB-01 Option A: Desktop local mode defaults to the standard local workspace organization
   * (`我的本地工作区`, supporting multiple local projects, kanban, and seeded local models), while
   * keeping `personal-local` available as the cloud-account local isolation sandbox.
   */
  readonly targetOrg?: "standard-workspace" | "personal-local";
}

export async function signInLocal(
  apiUrl: string,
  login: { email: string; password: string },
  options?: SignInLocalOptions,
): Promise<unknown> {
  const res = await fetch(`${apiUrl}/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(login),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`local sign-in failed: HTTP ${res.status}`);
  const session = (await res.json()) as { sessionToken?: string; orgs?: string[] };
  if (typeof session.sessionToken !== "string" || !Array.isArray(session.orgs) || session.orgs.length === 0) {
    throw new Error("local sign-in returned an invalid session");
  }

  const targetMode = options?.targetOrg ?? "standard-workspace";
  const authorization = { authorization: `Bearer ${session.sessionToken}` };
  const local = await fetch(`${apiUrl}/identity/local-org`, {
    headers: authorization,
    signal: AbortSignal.timeout(10_000),
  });

  let personalLocalOrgId: string | null = null;
  if (local.ok) {
    const { org } = (await local.json()) as { org?: { id?: string } };
    if (typeof org?.id === "string") {
      personalLocalOrgId = org.id;
    }
  } else if (targetMode === "personal-local") {
    throw new Error(`local organization lookup failed: HTTP ${local.status}`);
  }

  const desiredOrgId =
    targetMode === "personal-local"
      ? personalLocalOrgId
      : (session.orgs.find((id) => id !== personalLocalOrgId) ?? session.orgs[0] ?? null);

  if (typeof desiredOrgId !== "string" || !session.orgs.includes(desiredOrgId)) {
    throw new Error("local organization is missing from the session");
  }
  if (session.orgs[0] === desiredOrgId) return session;

  const switched = await fetch(`${apiUrl}/auth/switch-org`, {
    method: "POST",
    headers: { ...authorization, "content-type": "application/json" },
    body: JSON.stringify({ toOrgId: desiredOrgId }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!switched.ok) throw new Error(`local organization switch failed: HTTP ${switched.status}`);
  const { org: active } = (await switched.json()) as { org?: { id?: string } };
  if (active?.id !== desiredOrgId) {
    throw new Error("the active session did not switch to the local organization");
  }
  return { ...session, orgs: [desiredOrgId, ...session.orgs.filter((id) => id !== desiredOrgId)] };
}

export function localSessionUrl(webUrl: string, loginOut: unknown): string {
  const b64 = Buffer.from(JSON.stringify(loginOut), "utf8").toString("base64url");
  return `${webUrl}/login#${LOCAL_SESSION_HASH_KEY}=${b64}`;
}
