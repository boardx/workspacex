import { watchManagedAidtPlan } from "./aidt-managed-plan";

type AuthorizedCloud = {
  readonly modelId: string;
  readonly provider: string;
  readonly preset: string;
  readonly authorizationBinding: { readonly userId: string };
};

const modelRoute = /^\/api\/workshops\/[\w-]+\/(?:steps\/[0-5]\/(?:message|action|voice-duplex|generate-image|generate-storyboard-frame|generate-ppt-slide|forma-options|generate-3d)|report\/generate)$/;

/** The host owns both the access token and group scope. The embedded app only
 * sends relative workshop operations. Never proxy arbitrary URLs or headers. */
export type AidtGroupScope = { projectId: string; groupId: string; hasGroupEngine?: boolean };

export function listenForGroupWorkshop(
  frame: () => Window | null,
  { projectId, groupId, hasGroupEngine }: AidtGroupScope,
  sessionToken: string,
  onFailure: (status: number) => void,
  onExit: () => void,
  getCloud: () => AuthorizedCloud | null = () => null,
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
    const selection = getCloud();
    // Serialize startup PATCH, step entry, edits and confirmations from this
    // frame. Other editors' revisions remain subject to the server CAS.
    pending = pending.then(async () => {
      const reply = (status: number, text: string) => port.postMessage({ status, body: text });
      let stopPlan: (() => void) | undefined;
      try {
        const root = "/api/workshops/" + groupId;
        const allowed = (path === "/api/workshops" && method === "GET") ||
          (typeof path === "string" && (path === root || path.startsWith(root + "/")) &&
           /^\/api\/workshops\/[\w-]+(?:\/[\w-]+)*$/.test(path) && ["GET", "PUT", "POST", "PATCH"].includes(method));
        if (!allowed || (body != null && typeof body !== "string")) return reply(400, "{}");
        if (controller.signal.aborted) return;
        let execution = hasGroupEngine ? "local" : "template";
        let payload = body;
        if (method === "POST" && modelRoute.test(path)) {
          let parsed;
          try { parsed = JSON.parse(body ?? "{}"); } catch { return reply(400, "{}"); }
          if (!parsed || Array.isArray(parsed) || typeof parsed !== "object") return reply(400, "{}");
          // The host, not the iframe or the persisted workshop, grants cloud permission.
          // A queued input must never move to a new model or silently become a template.
          if (path.endsWith("/report/generate") && parsed.useLocalModel === false) {
            execution = "template";
            delete parsed.cloud;
          } else if (selection || parsed.cloud) {
            if (!selection || selection !== getCloud() || selection.preset === "local-only" ||
                parsed.cloud?.modelId !== selection.modelId || parsed.cloud.provider !== selection.provider ||
                parsed.cloud.authorizationBinding?.userId !== selection.authorizationBinding.userId) {
              return reply(403, JSON.stringify({ error: "cloud_execution_blocked", message: "CLOUD_AUTH_REQUIRED" }));
            }
            execution = "cloud";
            parsed.cloud = selection;
            if (hasGroupEngine && selection.modelId === "workspacex-cloud") stopPlan = watchManagedAidtPlan(sessionToken);
          }
          // Group saves must finish in this request so the server can compare revisions.
          delete parsed.asyncJob;
          payload = JSON.stringify(parsed);
        }
        const response = await fetch("/aidt-cloud-bridge" + path.slice(4), {
          method, body: payload, signal: controller.signal, cache: "no-store", redirect: "error",
          headers: {
            "Content-Type": "application/json", Authorization: "Bearer " + sessionToken,
            "x-aidt-execution": execution,
            "x-aidt-project-id": projectId, "x-aidt-group-id": groupId,
            ...(revision !== null ? { "x-aidt-revision": revision } : {}),
          },
        });
        const text = await response.text();
        const next = response.headers.get("x-aidt-revision");
        if (response.ok && next !== null) revision = next;
        if (!response.ok && (revision === null || [401, 403, 404, 409].includes(response.status)) &&
            !text.includes("cloud_execution_blocked")) onFailure(response.status);
        reply(response.status, text);
      } catch {
        if (!controller.signal.aborted) onFailure(503);
        reply(503, "{}");
      } finally {
        stopPlan?.();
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
