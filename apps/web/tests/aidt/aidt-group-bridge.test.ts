// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { listenForGroupWorkshop } from "@/features/aidt/lib/aidt-group-bridge";

let stop: () => void;
afterEach(() => { stop?.(); vi.unstubAllGlobals(); });

function setup(hasGroupEngine = false, getCloud?: Parameters<typeof listenForGroupWorkshop>[5]) {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  const source = document.createElement("iframe");
  document.body.appendChild(source);
  const frame = source.contentWindow!;
  const fail = vi.fn();
  const exit = vi.fn();
  stop = listenForGroupWorkshop(() => frame, { projectId: "p1", groupId: "ws-a", hasGroupEngine }, "test-session", fail, exit, getCloud);
  function post(path: string, method = "GET", origin = location.origin, sender = frame, body?: string) {
    const port = { postMessage: vi.fn(), close: vi.fn() };
    window.dispatchEvent(new MessageEvent("message", {
      source: sender, origin, ports: [port as unknown as MessagePort],
      data: { type: "wsx:aidt-group", path, method, body },
    }));
    return port;
  }
  return { fetch, post, fail, exit };
}

it("pins the project and serializes an initial read, step entry and save using the last successful revision", async () => {
  const { fetch, post, fail } = setup();
  fetch.mockImplementation(async () => new Response("{}", { headers: { "x-aidt-revision": "7" } }));
  const read = post("/api/workshops");
  post("/api/workshops/ws-a/steps/0/enter", "POST");
  const write = post("/api/workshops/ws-a/report", "PUT");
  await vi.waitFor(() => expect(write.close).toHaveBeenCalledOnce());
  expect(read.postMessage).toHaveBeenCalledWith({ status: 200, body: "{}" });
  expect(fetch.mock.calls[0]?.[1].headers["x-aidt-revision"]).toBeUndefined();
  expect(fetch.mock.calls[1]?.[1].headers["x-aidt-revision"]).toBe("7");
  expect(fetch.mock.calls[2]?.[0]).toBe("/aidt-cloud-bridge/workshops/ws-a/report");
  expect(fetch.mock.calls[2]?.[1].headers).toMatchObject({
    "x-aidt-revision": "7", "x-aidt-group-id": "ws-a", "x-aidt-project-id": "p1", Authorization: "Bearer test-session",
  });
  expect(fail).not.toHaveBeenCalled();
});

it("does not proxy foreign frames, other groups, encoded traversal, or mutations on the lobby", async () => {
  const { fetch, post } = setup();
  post("/api/workshops", "GET", "https://invalid.example");
  post("/api/workshops", "GET", location.origin, window);
  post("/api/workshops", "POST");
  post("/api/workshops/ws-b");
  post("/api/workshops/ws-a/%2e%2e/ws-b");
  post("/api/workshops/ws-a/../ws-b", "PUT");
  const port = post("/api/workshops/ws-a", "DELETE");
  await vi.waitFor(() => expect(port.postMessage).toHaveBeenCalledWith({ status: 400, body: "{}" }));
  expect(fetch).not.toHaveBeenCalled();
});

it("keeps the old revision on conflict so a retry cannot overwrite another member's changes", async () => {
  const { post, fetch, fail } = setup();
  fetch.mockResolvedValueOnce(new Response("{}", { headers: { "x-aidt-revision": "1" } }))
    .mockImplementation(async () => new Response("{}", { status: 409, headers: { "x-aidt-revision": "2" } }));
  post("/api/workshops");
  post("/api/workshops/ws-a/report", "PUT");
  const retry = post("/api/workshops/ws-a/report", "PUT");
  await vi.waitFor(() => expect(retry.close).toHaveBeenCalledOnce());
  expect(fail).toHaveBeenCalledWith(409);
  expect(fetch.mock.calls[2]?.[1].headers["x-aidt-revision"]).toBe("1");
});

const authorized = {
  modelId: "workspacex-cloud", provider: "WorkspaceX", preset: "hybrid-cn",
  authorizationBinding: { userId: "user-1" }, explicitUserCloudConsent: true,
};

it.each(["template", "cloud"])("forwards %s storyboard images with fresh revision and explicit consent only", async mode => {
  const cloud = mode === "cloud" ? authorized : null;
  const { fetch, post, fail } = setup(false, () => cloud);
  let revision = 0;
  fetch.mockImplementation(async () => new Response("{}", { headers: { "x-aidt-revision": String(++revision) } }));
  post("/api/workshops");
  const root = "/api/workshops/ws-a/steps/4/";
  const data = { ...(cloud ? { cloud } : {}), storyboardId: "v1", explicitImageConsent: true };
  post(root + "generate-storyboard-frame", "POST", undefined, undefined, JSON.stringify({ ...data, frameIndex: 0, asyncJob: true }));
  const next = post(root + "generate-storyboard-frame", "POST", undefined, undefined,
    JSON.stringify({ ...data, frameIndex: 1, asyncJob: true }));
  await vi.waitFor(() => expect(next.close).toHaveBeenCalledOnce());
  expect(fetch.mock.calls[2]?.[1].headers).toMatchObject({ "x-aidt-revision": "2", "x-aidt-execution": mode });
  expect(JSON.parse(fetch.mock.calls[2]?.[1].body)).toEqual({ ...data, frameIndex: 1 });
  expect(fail).not.toHaveBeenCalled();
});

it("pins local execution and rejects unapproved cloud requests", async () => {
  const { fetch, post } = setup(true);
  fetch.mockImplementation(async () => new Response("{}"));
  post("/api/workshops/ws-a/steps/4/generate-storyboard-frame", "POST", undefined, undefined,
    JSON.stringify({ engine: { model: "installed" }, asyncJob: true }));
  const bad = post("/api/workshops/ws-a/steps/0/message", "POST", undefined, undefined, JSON.stringify({ cloud: authorized }));
  await vi.waitFor(() => expect(bad.close).toHaveBeenCalled());
  expect(bad.postMessage).toHaveBeenCalledWith(expect.objectContaining({ status: 403 }));
  expect(fetch).toHaveBeenCalledOnce();
  expect(fetch.mock.calls[0]?.[1].headers["x-aidt-execution"]).toBe("local");
  expect(JSON.parse(fetch.mock.calls[0]?.[1].body)).toEqual({ engine: { model: "installed" } });
});

it("uses the approved binding for a cloud turn and omits it from a fast report", async () => {
  const { fetch, post } = setup(false, () => authorized);
  fetch.mockImplementation(async () => new Response("{}"));
  post("/api/workshops/ws-a/steps/0/message", "POST", undefined, undefined,
    JSON.stringify({ cloud: { ...authorized, explicitPrivacyOverride: true }, message: "design" }));
  const report = post("/api/workshops/ws-a/report/generate", "POST", undefined, undefined,
    JSON.stringify({ cloud: authorized, useLocalModel: false }));
  await vi.waitFor(() => expect(report.close).toHaveBeenCalled());
  expect(fetch.mock.calls[0]?.[1].headers["x-aidt-execution"]).toBe("cloud");
  expect(JSON.parse(fetch.mock.calls[0]?.[1].body).cloud).toEqual(authorized);
  expect(fetch.mock.calls[1]?.[1].headers["x-aidt-execution"]).toBe("template");
  expect(JSON.parse(fetch.mock.calls[1]?.[1].body)).toEqual({ useLocalModel: false });
});

it("rejects a queued turn after consent has changed", async () => {
  let current: typeof authorized | null = authorized;
  const { fetch, post } = setup(false, () => current);
  const sent = post("/api/workshops/ws-a/steps/1/action", "POST", undefined, undefined, JSON.stringify({ cloud: authorized }));
  current = null;
  await vi.waitFor(() => expect(sent.close).toHaveBeenCalled());
  expect(fetch).not.toHaveBeenCalled();
});
