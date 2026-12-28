import { orgAdmin } from "@repo/contracts";
import { GUEST_LOCAL_ORG_ID } from "@/lib/guest-workspace-store";
import { listOrgMembers } from "@/lib/live-org-admin";
import { isLocalAccountToken } from "@/lib/local-account";

function isAccountId(id: string) {
  return !!id.trim() && id === id.trim() && id !== "local-guest-user" && id !== "guest-local-user";
}

// The local roster and the signed-in actor must use the same stable, organization-scoped
// identifier. Display names are editable and not unique. This key is not a credential.
async function localActorKey(orgId: string, userId: string) {
  const bytes = new TextEncoder().encode(JSON.stringify([orgId, userId]));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), value => value.toString(16).padStart(2, "0")).join("");
}

/** Only the host selects the organization and bearer. Reply once on the requesting frame's port. */
export function listenForAidtOrgMembers(
  frame: HTMLIFrameElement, orgId: string, sessionToken: string, orgName: string,
  actor: { userId: string; name: string } | null,
): () => void {
  const controller = new AbortController();
  const { signal } = controller;
  const pending = new Set<MessagePort>();

  const handle = async (event: MessageEvent) => {
    const actorRequest = event.data?.type === "wsx:aidt-local-actor";
    if (event.origin !== window.location.origin || !event.source || event.source !== frame.contentWindow ||
        (!actorRequest && event.data?.type !== "wsx:aidt-org-members")) return;
    const port = event.ports[0];
    if (!port) return;
    const current = () => !signal.aborted && frame.isConnected && event.source === frame.contentWindow;
    pending.add(port);
    try {
      if (!current()) return;
      if (!orgId.trim() || orgId !== orgId.trim() || orgId === "." || orgId === ".." || orgId === GUEST_LOCAL_ORG_ID ||
          !sessionToken.trim() || isLocalAccountToken(sessionToken) || !actor || !isAccountId(actor.userId) ||
          (actorRequest && event.data.orgId !== orgId)) {
        port.postMessage({ error: true });
        return;
      }
      if (actorRequest) {
        const key = await localActorKey(orgId, actor.userId);
        if (current()) port.postMessage({ orgId, key, name: actor.name });
        return;
      }
      const response = await listOrgMembers(orgId, { sessionToken, signal });
      if (!current()) return;
      // Desktop Core can serve its local single-user roster at the same URL.
      const roster = orgAdmin.operations.listOrgMembers.out.parse(response);
      const seen = new Set<string>();
      const active = [];
      for (const { userId, displayName, email, status } of roster.members) {
        if (!isAccountId(userId)) {
          port.postMessage({ error: true });
          return;
        }
        if (status !== "active" || seen.has(userId)) continue;
        seen.add(userId);
        active.push({ userId, displayName, email });
      }
      const members = await Promise.all(active.map(async ({ userId, displayName, email }) => ({
        userId: await localActorKey(orgId, userId), displayName, email,
      })));
      if (current()) port.postMessage({ members, orgName });
    } catch {
      if (current()) port.postMessage({ error: true });
    } finally {
      if (pending.delete(port)) port.close();
    }
  };

  window.addEventListener("message", handle);
  return () => {
    window.removeEventListener("message", handle);
    controller.abort();
    for (const port of pending) port.close();
    pending.clear();
  };
}
