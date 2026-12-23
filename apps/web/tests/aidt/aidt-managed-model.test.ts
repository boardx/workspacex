// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { listenForManagedAidtRequests, managedAidtRequest } from "@/features/aidt/lib/aidt-managed-model";

const studio = document.createElement("iframe");
document.body.append(studio);
const source = studio.contentWindow!;
const authorizationBinding = { userId: "u1", modelId: "workspacex-cloud", provider: "WorkspaceX" };
const cloud = {
  ...authorizationBinding, authorizationBinding, enabled: true, selectionMode: "explicit-user",
  explicitUserCloudConsent: true, explicitPrivacyOverride: false,
};
const path = "/_aidt/api/workshops/ws-001/steps/0/message";

function request(url = path, override: object = {}, extra: MessageEventInit = {}) {
  return new MessageEvent("message", {
    origin: location.origin, source, ports: [{ postMessage: vi.fn(), close: vi.fn() } as unknown as MessagePort],
    data: { type: "wsx:aidt-managed-request", path: url, body: JSON.stringify({ cloud: { ...cloud, ...override } }) },
    ...extra,
  });
}

afterEach(() => vi.unstubAllGlobals());

it("only accepts same-studio requests for the explicitly selected signed-in model", () => {
  const accept = (event: MessageEvent) => managedAidtRequest(event, source, "u1", false);
  expect(accept(request())?.path).toBe(path);
  expect(accept(request(path.replace("0/message", "5/action")))).not.toBeNull();
  expect(accept(request("/_aidt/api/workshops/ws-001/report/generate"))).not.toBeNull();
  for (const url of [`https://untrusted.invalid${path}`, path.replace("ws-001", ".."), "/api/copilotkit", path + "?redirect=1"]) {
    expect(accept(request(url))).toBeNull();
  }
  expect(accept(request(path, {}, { origin: "https://untrusted.invalid" }))).toBeNull();
  expect(accept(request(path, {}, { source: window }))).toBeNull();
  expect(accept(request(path, { explicitUserCloudConsent: false }))).toBeNull();
  expect(accept(request(path, { explicitPrivacyOverride: true }))).toBeNull();
  expect(accept(request(path, { modelId: "byok" }))).toBeNull();
  expect(managedAidtRequest(request(), source, "another-user", false)).toBeNull();
});

it("uses the bearer only on a same-origin POST without redirects, then revokes the listener", async () => {
  const fetch = vi.fn(async (_path: string, _init: RequestInit) => Response.json({ ok: true }));
  vi.stubGlobal("fetch", fetch);
  const stop = listenForManagedAidtRequests(source, "u1", "synthetic", false);
  const event = request();
  try {
    window.dispatchEvent(event);
    expect(fetch).toHaveBeenCalledWith(path, expect.objectContaining({
      method: "POST", redirect: "error", mode: "same-origin",
      headers: expect.objectContaining({ Authorization: "Bearer synthetic" }),
    }));
    expect(fetch.mock.calls[0]?.[1].body).not.toContain("synthetic");
    await vi.waitFor(() => expect(event.ports[0]?.postMessage).toHaveBeenCalledWith({
      status: 200, body: '{"ok":true}',
    }));
  } finally {
    stop();
  }
  window.dispatchEvent(request());
  expect(fetch).toHaveBeenCalledTimes(1);
});
