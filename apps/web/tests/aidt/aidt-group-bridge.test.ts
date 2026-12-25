// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { listenForGroupWorkshop } from "@/features/aidt/lib/aidt-group-bridge";

let stop: () => void;
afterEach(() => { stop?.(); vi.unstubAllGlobals(); });

function setup() {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  const source = document.createElement("iframe");
  document.body.appendChild(source);
  const frame = source.contentWindow!;
  const fail = vi.fn();
  const exit = vi.fn();
  stop = listenForGroupWorkshop(() => frame, { projectId: "p1", groupId: "ws-a" }, "test-session", fail, exit);
  function post(path: string, method = "GET", origin = location.origin, sender = frame) {
    const port = { postMessage: vi.fn(), close: vi.fn() };
    window.dispatchEvent(new MessageEvent("message", {
      source: sender, origin, ports: [port as unknown as MessagePort],
      data: { type: "wsx:aidt-group", path, method },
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
