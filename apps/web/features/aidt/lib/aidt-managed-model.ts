import { watchManagedAidtPlan } from "./aidt-managed-plan";

// The desktop host keeps its session secret. The embedded studio can request
// only its own model-bearing mutations, never a URL or header of its choice.
const actionPath = /^\/_aidt\/api\/workshops\/[\w-]+\/(?:steps\/[0-5]\/(?:message|action|voice-duplex)|report\/generate)$/;

export function managedAidtRequest(
  event: MessageEvent, studio: Window, userId: string, allowPrivate: boolean,
) {
  if (event.origin !== window.location.origin || event.source !== studio ||
    event.data?.type !== "wsx:aidt-managed-request" || !event.ports[0]) return null;
  const { path, body } = event.data;
  if (typeof path !== "string" || !actionPath.test(path) || typeof body !== "string") return null;
  try {
    const { cloud } = JSON.parse(body);
    const binding = cloud?.authorizationBinding;
    if (cloud?.enabled !== true || cloud.selectionMode !== "explicit-user" ||
      cloud.explicitUserCloudConsent !== true || cloud.modelId !== "workspacex-cloud" ||
      cloud.provider !== "WorkspaceX" || binding?.userId !== userId ||
      binding.modelId !== cloud.modelId || binding.provider !== cloud.provider ||
      binding.endpoint || (cloud.explicitPrivacyOverride && !allowPrivate)) return null;
    return { path, body, reply: event.ports[0] };
  } catch {
    return null;
  }
}

export function listenForManagedAidtRequests(
  studio: Window, userId: string, sessionToken: string, allowPrivate: boolean,
) {
  const abort = new AbortController();
  let pending = 0;
  let stopPlan: (() => void) | undefined;
  const onMessage = async (event: MessageEvent) => {
    const request = managedAidtRequest(event, studio, userId, allowPrivate);
    if (!request) return;
    const { path, body, reply } = request;
    pending++;
    stopPlan ??= watchManagedAidtPlan(sessionToken);
    try {
      const response = await fetch(path, {
        method: "POST", body, redirect: "error", mode: "same-origin", credentials: "omit",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${sessionToken}` },
        signal: abort.signal,
      });
      reply.postMessage({ status: response.status, body: await response.text() });
    } catch {
      reply.postMessage({ status: 502, body: JSON.stringify({ error: "AIDT_GATEWAY_UNAVAILABLE" }) });
    } finally {
      if (--pending === 0) {
        stopPlan?.();
        stopPlan = undefined;
      }
      reply.close();
    }
  };
  const dispose = () => {
    window.removeEventListener("message", onMessage);
    window.removeEventListener("pagehide", dispose);
    stopPlan?.();
    stopPlan = undefined;
    abort.abort();
  };
  window.addEventListener("message", onMessage);
  window.addEventListener("pagehide", dispose);
  return dispose;
}
