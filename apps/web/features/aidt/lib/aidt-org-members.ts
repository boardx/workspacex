import { orgAdmin } from "@repo/contracts";
import { GUEST_LOCAL_ORG_ID } from "@/lib/guest-workspace-store";
import { listOrgMembers } from "@/lib/live-org-admin";
import { isLocalAccountToken } from "@/lib/local-account";

/** Only the host selects the organization and bearer. Reply once on the requesting frame's port. */
export function listenForAidtOrgMembers(
  frame: HTMLIFrameElement, orgId: string, sessionToken: string, orgName: string,
): () => void {
  const controller = new AbortController();
  const { signal } = controller;
  const pending = new Set<MessagePort>();

  const handle = async (event: MessageEvent) => {
    if (event.origin !== window.location.origin || !event.source || event.source !== frame.contentWindow ||
        event.data?.type !== "wsx:aidt-org-members") return;
    const port = event.ports[0];
    if (!port) return;
    const current = () => !signal.aborted && frame.isConnected && event.source === frame.contentWindow;
    pending.add(port);
    try {
      if (!current()) return;
      if (!orgId.trim() || orgId !== orgId.trim() || orgId === "." || orgId === ".." || orgId === GUEST_LOCAL_ORG_ID ||
          !sessionToken.trim() || isLocalAccountToken(sessionToken)) {
        port.postMessage({ error: true });
        return;
      }
      const response = await listOrgMembers(orgId, { sessionToken, signal });
      if (!current()) return;
      // Desktop Core can serve its local single-user roster at the same URL.
      const roster = orgAdmin.operations.listOrgMembers.out.parse(response);
      const seen = new Set<string>();
      const members = [];
      for (const { userId, displayName, email, status } of roster.members) {
        if (!userId.trim() || userId !== userId.trim() || userId === "local-guest-user" || userId === "guest-local-user") {
          port.postMessage({ error: true });
          return;
        }
        if (status !== "active" || seen.has(userId)) continue;
        seen.add(userId);
        // Names can be shared and email can be empty. Keep a stable in-memory selection key.
        members.push({ userId, displayName, email });
      }
      port.postMessage({ members, orgName });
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
