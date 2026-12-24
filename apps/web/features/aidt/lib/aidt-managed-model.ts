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

// Match the longest studio polling deadline. Only the iframe may read /api/jobs:
// the engine removes a completed result on the first read.
const JOB_WATCH_TIMEOUT_MS = 1_800_000;

function startedJob(text: string): string | null {
  try {
    const result = JSON.parse(text);
    const id = result?.jobId;
    return result?.ok !== false && !result?.error && result?.status !== "error" &&
      typeof id === "string" && /^[\w-]{1,128}$/.test(id) ? id : null;
  } catch {
    return null;
  }
}

export function listenForManagedAidtRequests(
  studio: Window, userId: string, sessionToken: string, allowPrivate: boolean,
) {
  const abort = new AbortController();
  let pending = 0;
  const jobs = new Map<string, number>();
  let stopPlan: (() => void) | undefined;
  const stopIfIdle = () => {
    if (pending || jobs.size) return;
    stopPlan?.();
    stopPlan = undefined;
  };
  const settleJob = (id: string) => {
    const timer = jobs.get(id);
    if (timer === undefined) return;
    window.clearTimeout(timer);
    jobs.delete(id);
    stopIfIdle();
  };
  const onMessage = async (event: MessageEvent) => {
    if (event.data?.type === "wsx:aidt-managed-job-settled") {
      if (event.source === studio && event.origin === window.location.origin && typeof event.data.jobId === "string") {
        settleJob(event.data.jobId);
      }
      return;
    }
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
      const text = await response.text();
      if (abort.signal.aborted) return;
      const jobId = response.ok ? startedJob(text) : null;
      reply.postMessage({ status: response.status, body: text });
      if (jobId && !jobs.has(jobId)) {
        jobs.set(jobId, window.setTimeout(() => settleJob(jobId), JOB_WATCH_TIMEOUT_MS));
      }
    } catch {
      reply.postMessage({ status: 502, body: JSON.stringify({ error: "AIDT_GATEWAY_UNAVAILABLE" }) });
    } finally {
      pending--;
      stopIfIdle();
      reply.close();
    }
  };
  const dispose = () => {
    window.removeEventListener("message", onMessage);
    window.removeEventListener("pagehide", dispose);
    for (const timer of jobs.values()) window.clearTimeout(timer);
    jobs.clear();
    stopPlan?.();
    stopPlan = undefined;
    abort.abort();
  };
  window.addEventListener("message", onMessage);
  window.addEventListener("pagehide", dispose);
  return dispose;
}
