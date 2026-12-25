/** The host owns both the access token and group scope. The embedded app only
 * sends relative workshop operations. Never proxy arbitrary URLs or headers. */
export type AidtGroupScope = { projectId: string; groupId: string };

export function listenForGroupWorkshop(
  frame: () => Window | null,
  { projectId, groupId }: AidtGroupScope,
  sessionToken: string,
  onFailure: (status: number) => void,
  onExit: () => void,
) {
  const controller = new AbortController();
  let revision: string | null = null;
  let pending = Promise.resolve();
  const handle = (event: MessageEvent) => {
    if (event.origin !== window.location.origin || !event.source || event.source !== frame()) return;
    const message = event.data;
    if (message?.type === "wsx:aidt-group-exit") {
      void pending.then(() => { if (!controller.signal.aborted) onExit(); });
      return;
    }
    const port = event.ports[0];
    if (message?.type !== "wsx:aidt-group" || !port) return;
    const { path, method, body } = message;
    // Serialize startup PATCH, step entry, edits and confirmations from this
    // frame. Other editors' revisions remain subject to the server CAS.
    pending = pending.then(async () => {
      const reply = (status: number, text: string) => port.postMessage({ status, body: text });
      try {
        const root = "/api/workshops/" + groupId;
        const allowed = (path === "/api/workshops" && method === "GET") ||
          (typeof path === "string" && (path === root || path.startsWith(root + "/")) &&
           /^\/api\/workshops\/[\w-]+(?:\/[\w-]+)*$/.test(path) && ["GET", "PUT", "POST", "PATCH"].includes(method));
        if (!allowed || (body != null && typeof body !== "string")) return reply(400, "{}");
        const response = await fetch("/aidt-cloud-bridge" + path.slice(4), {
          method, body, signal: controller.signal, cache: "no-store", redirect: "error",
          headers: {
            "Content-Type": "application/json", Authorization: "Bearer " + sessionToken,
            "x-aidt-project-id": projectId, "x-aidt-group-id": groupId,
            ...(revision !== null ? { "x-aidt-revision": revision } : {}),
          },
        });
        const text = await response.text();
        const next = response.headers.get("x-aidt-revision");
        if (response.ok && next !== null) revision = next;
        if (!response.ok && (revision === null || [401, 403, 404, 409].includes(response.status))) onFailure(response.status);
        reply(response.status, text);
      } catch {
        if (!controller.signal.aborted) onFailure(503);
        reply(503, "{}");
      } finally {
        port.close();
      }
    });
  };
  window.addEventListener("message", handle);
  return () => {
    controller.abort();
    window.removeEventListener("message", handle);
  };
}
